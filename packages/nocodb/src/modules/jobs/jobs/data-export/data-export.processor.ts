import { Readable } from 'stream';
import { randomBytes } from 'crypto';
import path from 'path';
import iconv from 'iconv-lite';
import { Injectable, Logger } from '@nestjs/common';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { extractRolesObj, ProjectRoles } from 'nocodb-sdk';
import type { Job } from 'bull';
import type { NcContext } from '~/interface/config';

dayjs.extend(utc);
dayjs.extend(timezone);
import { type DataExportJobData } from '~/interface/Jobs';
import { elapsedTime, initTime } from '~/modules/jobs/helpers';
import { ExportService } from '~/modules/jobs/jobs/export-import/export.service';
import { createCharsetEncodeStream } from '~/modules/jobs/jobs/data-export/csv-encoding';
import { Base, Model, Permission, PresignedUrl, User, View } from '~/models';
import { NcError } from '~/helpers/catchError';
import NcPluginMgrv2 from '~/helpers/NcPluginMgrv2';
import { assertTableDataDownloadAllowed } from '~/helpers/tableDataDownloadPermission';
import { roleAllowsPermission } from '~/helpers/roleAllowsPermission';
import rolePermissions from '~/utils/acl';

function getViewTitle(view: View) {
  return view?.title;
}

@Injectable()
export class DataExportProcessor {
  private logger = new Logger(DataExportProcessor.name);

  constructor(private readonly exportService: ExportService) {}

  // Access is checked when the export is queued; it can be revoked while the job waits.
  private async assertRequesterCanStillExport(
    context: NcContext,
    { modelId, user }: Pick<DataExportJobData, 'modelId' | 'user'>,
  ) {
    let current: Record<string, any>;

    if (user?.isPublicBase) {
      // Shared-base visitor: no user id; roles come from the share, which may have been disabled.
      const base = await Base.get(context, context.base_id);
      const shareRoles =
        base?.uuid && !base.default_role ? extractRolesObj(base.roles) : null;
      current = { ...user, roles: shareRoles, base_roles: shareRoles };
    } else {
      if (!user?.id) {
        NcError.get(context).forbidden('Unauthorized access');
      }

      current = await User.getWithRoles(context, user.id, {
        baseId: context.base_id,
        workspaceId: context.workspace_id,
      });
    }

    // Same rule as @Acl('dataList'), App Users included.
    const baseRoles = extractRolesObj(current?.base_roles) ?? {};
    const canRead =
      !baseRoles[ProjectRoles.APP_USER] &&
      Object.entries(baseRoles).some(
        ([role, hasRole]) =>
          hasRole && roleAllowsPermission(rolePermissions[role], 'dataList'),
      );

    if (!canRead) {
      NcError.get(context).forbidden('You no longer have access to this base');
    }

    // The queued context carries the permission list from request time.
    await assertTableDataDownloadAllowed(context, {
      modelId,
      user: current,
      permissions: await Permission.list(context, context.base_id),
    });
  }

  async job(job: Job<DataExportJobData>) {
    const {
      context,
      options,
      modelId,
      viewId,
      user,
      exportAs,
      ncSiteUrl,
      locale,
    } = job.data;

    if (
      exportAs !== 'csv' &&
      exportAs !== 'json' &&
      exportAs !== 'excel' &&
      exportAs !== 'ics'
    )
      NcError.notImplemented(`Export as ${exportAs}`);

    if (!options?.isPublicExport) {
      await this.assertRequesterCanStillExport(context, { modelId, user });
    }

    const hrTime = initTime();

    const model = await Model.get(context, modelId);

    if (!model) NcError.tableNotFound(modelId);

    const view = await View.get(context, viewId);

    if (!view) NcError.viewNotFound(viewId);

    // date time as containing folder YYYY-MM-DD/HH
    const dateFolder = dayjs().format('YYYY-MM-DD/HH');

    const storageAdapter = await NcPluginMgrv2.storageAdapter();

    const base = await Base.get(context, model.base_id);
    const date = dayjs()
      .tz(options?.filenameTimeZone || 'Etc/UTC')
      .format('YYYY-MM-DD_HH-mm');
    const filename = `${base.title} - ${model.title} (${getViewTitle(
      view,
    )}) ${date}`;

    const fileExtension =
      exportAs === 'json'
        ? 'json'
        : exportAs === 'excel'
        ? 'xlsx'
        : exportAs === 'ics'
        ? 'ics'
        : 'csv';
    // unguessable segment: /download serves this folder without auth on default installs
    const exportToken = randomBytes(24).toString('hex');
    const destPath = `nc/uploads/data-export/${dateFolder}/${modelId}/${exportToken}/${filename}.${fileExtension}`;

    let url = null;
    let excelStats: { rows: number; truncated: boolean } | undefined;
    let excelDone: Promise<void> = Promise.resolve();

    try {
      const dataStream = new Readable({
        read() {},
      });

      // Excel outputs binary data, so only set encoding for text-based formats
      if (exportAs !== 'excel') {
        dataStream.setEncoding('utf8');
      }

      const legacyCharset =
        exportAs !== 'excel' &&
        options?.encoding &&
        options.encoding !== 'utf-8' &&
        iconv.encodingExists(options.encoding)
          ? options.encoding
          : null;

      const encodedStream = legacyCharset
        ? dataStream.pipe(
            createCharsetEncodeStream(legacyCharset, () =>
              this.logger.warn(
                `Data export ${modelId}: requested charset "${legacyCharset}" cannot represent all characters; falling back to UTF-8 to avoid data loss.`,
              ),
            ),
          )
        : dataStream;

      if (
        exportAs === 'csv' &&
        (!options?.encoding || options.encoding === 'utf-8') &&
        options.includeByteOrderMark
      ) {
        // Push UTF-8 BOM at the start (only for CSV text format)
        dataStream.push('\uFEFF');
      }

      let error = null;

      const uploadFilePromise = (storageAdapter as any)
        .fileCreateByStream(destPath, encodedStream)
        .catch((e) => {
          this.logger.error(e);
          error = e;
        });

      if (exportAs === 'json') {
        this.exportService
          .streamModelDataAsJson(context, {
            dataStream,
            baseId: model.base_id,
            modelId: model.id,
            viewId: view.id,
            ncSiteUrl: ncSiteUrl,
            includeCrossBaseColumns: true,
            filterArrJson: options.filterArrJson,
            where: options.where,
            sortArrJson: options.sortArrJson,
            locale,
          })
          .catch((e) => {
            this.logger.debug(e);
            dataStream.push(null);
            error = e;
          });
      } else if (exportAs === 'excel') {
        excelDone = this.exportService
          .streamModelDataAsExcel(context, {
            dataStream,
            baseId: model.base_id,
            modelId: model.id,
            viewId: view.id,
            ncSiteUrl: ncSiteUrl,
            includeCrossBaseColumns: true,
            filterArrJson: options.filterArrJson,
            where: options.where,
            sortArrJson: options.sortArrJson,
            locale,
            maxRows: options?.maxRows,
          })
          .then((stats) => {
            excelStats = stats;
          })
          .catch((e) => {
            this.logger.debug(e);
            dataStream.push(null);
            error = e;
          });
      } else if (exportAs === 'ics') {
        this.exportService
          .streamModelDataAsIcs(context, {
            dataStream,
            baseId: model.base_id,
            modelId: model.id,
            viewId: view.id,
            ncSiteUrl: ncSiteUrl,
            filterArrJson: options.filterArrJson,
            where: options.where,
            sortArrJson: options.sortArrJson,
            locale,
            // Public export path: restrict the ICS description to view-visible
            // columns.
            restrictToViewVisibleColumns: !!options?.isPublicExport,
          })
          .catch((e) => {
            this.logger.debug(e);
            dataStream.push(null);
            error = e;
          });
      } else {
        this.exportService
          .streamModelDataAsCsv(context, {
            dataStream,
            linkStream: null,
            baseId: model.base_id,
            modelId: model.id,
            viewId: view.id,
            ncSiteUrl: ncSiteUrl,
            delimiter: options?.delimiter,
            includeCrossBaseColumns: true,
            filterArrJson: options.filterArrJson,
            where: options.where,
            sortArrJson: options.sortArrJson,
            locale,
          })
          .catch((e) => {
            this.logger.debug(e);
            dataStream.push(null);
            error = e;
          });
      }

      url = await uploadFilePromise;

      if (error) {
        throw error;
      }

      // The upload can settle before the writer's own promise does.
      await excelDone;

      if (error) {
        throw error;
      }

      // if url is not defined, it is local attachment
      const mimetype =
        exportAs === 'json'
          ? 'application/json'
          : exportAs === 'csv'
          ? 'text/csv'
          : exportAs === 'ics'
          ? 'text/calendar'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const filenameWithExt = `${filename}.${fileExtension}`;

      if (!url) {
        url = await PresignedUrl.getSignedUrl({
          pathOrUrl: path.join(destPath.replace('nc/uploads/', '')),
          filename: filenameWithExt,
          expireSeconds: 3 * 60 * 60, // 3 hours
          preview: false,
          mimetype,
          encoding:
            exportAs === 'excel' ? undefined : options?.encoding || 'utf-8',
        });
      } else {
        url = await PresignedUrl.getSignedUrl({
          pathOrUrl: url,
          filename: filenameWithExt,
          expireSeconds: 3 * 60 * 60, // 3 hours
          preview: false,
          mimetype,
          encoding:
            exportAs === 'excel' ? undefined : options?.encoding || 'utf-8',
        });
      }

      elapsedTime(
        hrTime,
        `exported data for model ${modelId} view ${viewId} as ${exportAs}`,
        'exportData',
      );
    } catch (e) {
      throw {
        data: {
          extension_id: options?.extension_id,
          title: filename,
        },
        message: e.message,
      };
    }

    return {
      timestamp: new Date(),
      extension_id: options?.extension_id,
      type: exportAs,
      title: filename,
      url,
      // Excel only, and undefined elsewhere.
      rows: excelStats?.rows,
      truncated: excelStats?.truncated,
    };
  }
}
