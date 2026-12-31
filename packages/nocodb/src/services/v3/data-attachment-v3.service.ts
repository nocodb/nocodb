import path from 'path';
import { PassThrough, pipeline } from 'stream';
import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import {
  AuditV1OperationTypes,
  ncIsNull,
  OperationSource,
  UITypes,
} from 'nocodb-sdk';
import slash from 'slash';
import { getBase64FileSize } from 'src/helpers/stringHelpers';
import type { DataUpdatePayload, NcContext } from 'nocodb-sdk';
import type { AttachmentFilePathConstructed } from '~/helpers/attachmentHelpers';
import type {
  AttachmentBase64UploadParam,
  AttachmentUrlUploadParam,
} from '~/types/data-columns/attachment';
import { getFilteredAgents } from '~/utils/ssrf';
import {
  NC_ATTACHMENT_FIELD_SIZE,
  NC_ATTACHMENT_URL_MAX_REDIRECT,
} from '~/constants';
import {
  attachmentFileName,
  constructFilePath,
  normalizeFilename,
  validateNumberOfFilesInCell,
} from '~/helpers/attachmentHelpers';
import { _wherePk, getBaseModelSqlFromModelId } from '~/helpers/dbHelpers';
import { NcError } from '~/helpers/ncError';
import NcPluginMgrv2 from '~/helpers/NcPluginMgrv2';
import { reportXssInSvgContent } from '~/helpers/xssSignals';
import { JobTypes } from '~/interface/Jobs';
import { Audit, FileReference, PresignedUrl } from '~/models';
import { IJobsService } from '~/modules/jobs/jobs-service.interface';
import { DataV3Service } from '~/services/v3/data-v3.service';
import { SizeLimitedStream } from '~/services/v3/attachment-size-limited-stream';
import { extractColsMetaForAudit, generateAuditV1Payload } from '~/utils';
import { supportsThumbnails } from '~/utils/attachmentUtils';
import {
  attachmentUrlDeadline,
  sourceFetchFailed,
  streamFailure,
} from '~/utils/pluginUtils';
import { RootScopes } from '~/utils/globals';
import NocoSocket from '~/socket/NocoSocket';

const mb = 1024 * 1024;

@Injectable()
export class DataAttachmentV3Service {
  constructor(
    @Inject(forwardRef(() => 'JobsService'))
    private readonly jobsService: IJobsService,
    private readonly dataV3Service: DataV3Service,
  ) {}
  logger = new Logger(DataAttachmentV3Service.name);

  async handleUrlUploadCellUpdate(param: AttachmentUrlUploadParam) {
    const { context, modelId, column, recordId, scope, req, attachments } =
      param;

    const baseModel = await getBaseModelSqlFromModelId({
      context: context,
      modelId: modelId,
    });
    await baseModel.model.getColumns();
    const processedAttachments = [];
    const generateThumbnailAttachments = [];

    for (const attachment of attachments) {
      try {
        if (
          attachment.id &&
          (!('status' in attachment) ||
            ('status' in attachment && attachment.status !== 'uploading'))
        ) {
          processedAttachments.push(attachment);
        } else if (
          attachment.url &&
          'status' in attachment &&
          attachment.status === 'uploading'
        ) {
          // If attachment has URL, download and process it

          const downloadedAttachment = await this.downloadAndStoreAttachment(
            context,
            {
              filePath: attachment,
              url: attachment.url,
              scope,
            },
          ).catch((error) => {
            this.logger.error(
              `Failed to fetch attachment from url for ${modelId}.${column.id} record ${recordId}: ${error?.message}`,
              error?.stack,
            );
            // Keep the item, marked, so the caller can see the file was not stored.
            // Its FileReference stays `deleted` as inserted by the preparator.
            processedAttachments.push({
              id: attachment.id,
              url: attachment.url,
              status: 'failed',
              error: error?.response?.status
                ? `Download failed with HTTP ${error.response.status}`
                : 'Download failed',
            });
            return null;
          });
          if (!downloadedAttachment) continue;

          // Step 1: Create FileReference without workspace info and mark as deleted
          await FileReference.insert(
            {
              ...baseModel.context,
              workspace_id: RootScopes.ROOT,
              base_id: RootScopes.ROOT,
            },
            {
              storage: downloadedAttachment.storageName,
              // currently a placeholder
              // it will be replaced after upload success
              file_url: downloadedAttachment.url ?? downloadedAttachment.path,
              file_size: downloadedAttachment.fileSize,
              fk_user_id: req?.user?.id ?? 'anonymous',
              is_external: !(await baseModel.getSource()).isMeta(),
              deleted: true,
            },
          );
          // Step 2: update fileSize, url due to fileName, fileSize etc
          await FileReference.updateById(context, attachment.id, {
            file_url: downloadedAttachment.url ?? downloadedAttachment.path,
            file_size: downloadedAttachment.fileSize,
            deleted: false,
          });
          const processedAttachment = {
            id: attachment.id,
            url: ncIsNull(downloadedAttachment.url)
              ? undefined
              : downloadedAttachment.url,
            path: ncIsNull(downloadedAttachment.url)
              ? downloadedAttachment.path
              : undefined,
            title: downloadedAttachment.filename,
            mimetype: downloadedAttachment.mimeType,
            size: downloadedAttachment.fileSize,
            signedUrl: undefined,
          };
          processedAttachments.push(processedAttachment);
          if (
            supportsThumbnails({
              mimetype: downloadedAttachment.mimeType,
              size: downloadedAttachment.fileSize,
            })
          ) {
            generateThumbnailAttachments.push(processedAttachment);
          }
        }
      } catch (error) {
        this.logger.error(
          `Failed to store attachment from url for ${modelId}.${column.id} record ${recordId}: ${error?.message}`,
          error?.stack,
        );
        processedAttachments.push({
          id: attachment.id,
          url: attachment.url,
          status: 'failed',
          error: 'Could not be saved to storage',
        });
      }
    }
    const pkWhere = _wherePk(baseModel.model.primaryKeys, recordId, true);

    // No matching row means the write-back would be lost and the cell stays on
    // `status: 'uploading'` — the record was deleted, or the job outran the
    // insert's commit. Nothing downstream would surface that, so say so here.
    const existingRow = await baseModel.execAndParse(
      baseModel
        .dbDriver(baseModel.getTnPath(baseModel.model))
        .select(baseModel.model.primaryKeys.map((pk) => pk.column_name))
        .where(pkWhere),
      null,
      { raw: true, first: true },
    );
    if (!existingRow) {
      this.logger.error(
        `Attachment url upload write-back matched no row for ${modelId} record ${recordId}; cell left in 'uploading' state`,
      );
      return;
    }

    const prevRow = await this.readRowForBroadcast(baseModel, recordId);

    // direct update to prevent prepare noco data again
    await baseModel.execAndParse(
      baseModel
        .dbDriver(baseModel.getTnPath(baseModel.model))
        .update({
          [column.column_name]: JSON.stringify(processedAttachments),
        })
        .where(pkWhere),
      null,
      { raw: true },
    );

    if (generateThumbnailAttachments.length > 0) {
      await this.jobsService.add(JobTypes.ThumbnailGenerator, {
        context: {
          base_id: RootScopes.ROOT,
          workspace_id: RootScopes.ROOT,
        },
        attachments: generateThumbnailAttachments,
        scope,
      });
      for (const processedAttachment of generateThumbnailAttachments) {
        if (processedAttachment.url) {
          processedAttachment.signedUrl = await PresignedUrl.getSignedUrl({
            pathOrUrl: processedAttachment.url,
            filename: processedAttachment.title,
            expireSeconds: 3 * 60 * 60, // 3 hours
            preview: true,
            mimetype: processedAttachment.mimetype,
          });
        }
      }
    }

    await Audit.insert(
      await generateAuditV1Payload<DataUpdatePayload>(
        AuditV1OperationTypes.DATA_UPDATE,
        {
          context: context,
          row_id: recordId,
          fk_model_id: baseModel.model.id,
          fk_workspace_id: context.workspace_id,
          base_id: context.base_id,
          source_id: baseModel.model.source_id,
          details: {
            table_title: baseModel.model.title,
            column_meta: extractColsMetaForAudit([column], {
              [column.title]: processedAttachments,
            }),
            data: { [column.title]: processedAttachments },
            old_data: {
              [column.title]: attachments.filter(
                (attr) => !('status' in attr) || attr.status !== 'uploading',
              ),
            },
          },
          req: req ?? ({ user: context.user } as any),
        },
      ),
    );

    await this.broadcastCellUpdate(context, baseModel, recordId, prevRow);
  }

  async appendBase64AttachmentToCellData(param: AttachmentBase64UploadParam) {
    const { context, modelId, columnId, recordId, scope, attachment, req } =
      param;

    if (
      !attachment?.contentType ||
      !attachment?.file ||
      !attachment?.filename
    ) {
      NcError.get(context).invalidRequestBody(
        `Field contentType, file and filename is required`,
      );
    }

    // Calculate file size from base64 value
    const fileSize = getBase64FileSize(attachment.file);

    if (fileSize > NC_ATTACHMENT_FIELD_SIZE) {
      NcError.get(context).invalidRequestBody(
        `File is too large. Maximum allowed size is ${(
          NC_ATTACHMENT_FIELD_SIZE / mb
        ).toFixed(2)} MB`,
      );
    }

    const baseModel = await getBaseModelSqlFromModelId({
      context: context,
      modelId: modelId,
    });
    await baseModel.model.getColumns();
    const column = baseModel.model.columns.find((col) => col.id === columnId);

    // Check if column exists in model
    if (!column) {
      NcError.get(context).fieldNotFound(columnId);
    }

    // Without this, an upload aimed at any other field type writes attachment
    // JSON into that cell, or throws out of the JSON.parse below.
    if (column.uidt !== UITypes.Attachment) {
      const attachmentFields = baseModel.model.columns
        .filter((c) => c.uidt === UITypes.Attachment)
        .map((c) => `${c.title} (${c.id})`);

      NcError.get(context).invalidValueForField(
        `Field '${column.title}' is a ${column.uidt} field, not an Attachment field — only Attachment fields accept uploads. ` +
          (attachmentFields.length
            ? `Attachment fields on this table: ${attachmentFields.join(', ')}`
            : 'This table has no Attachment field — create one first.'),
      );
    }

    const pkWhere = _wherePk(baseModel.model.primaryKeys, recordId, true);

    const rowData = await baseModel.execAndParse(
      baseModel.dbDriver(baseModel.getTnPath(baseModel.model)).where(pkWhere),
      null,
      { raw: true, first: true },
    );

    if (!rowData) {
      NcError.get(context).recordNotFound(recordId);
    }

    if (!attachment.contentType || !attachment.file || !attachment.filename) {
      NcError.get(context).invalidRequestBody(
        `Field contentType, file and filename is required`,
      );
    }

    // Update the cell field using baseModel.dbDriver directly
    const currentAttachments = this.parseStoredAttachments(
      context,
      column.title,
      rowData[column.column_name],
    );
    await validateNumberOfFilesInCell(
      context,
      currentAttachments.length + 1,
      column,
    );

    const processedAttachments = [];
    const generateThumbnailAttachments = [];

    try {
      const storageAdapter = await NcPluginMgrv2.storageAdapter();
      const mimeType = attachment.contentType.split(';')[0].trim();
      reportXssInSvgContent(attachment.file, {
        mimetype: mimeType,
        fileName: attachment.filename,
        encoding: 'base64',
      });

      let filename = attachment.filename;
      filename = scope
        ? `${normalizeFilename(path.parse(filename).name)}${path.extname(
            filename,
          )}`
        : attachmentFileName(
            normalizeFilename(path.parse(filename).name),
            path.extname(filename),
          );

      const filePath = path.join(
        ...[context.workspace_id, context.base_id, modelId, column.id].filter(
          (k) => k,
        ),
      );
      const destPath = path.join('nc', scope ?? 'uploads', filePath);

      const resultAttachmentUrl = await storageAdapter.fileCreateByStream(
        slash(path.join(destPath, filename)),
        new PassThrough().end(attachment.file, 'base64'),
      );

      // Step 1: Create FileReference without workspace info and mark as deleted
      await FileReference.insert(
        {
          ...context,
          workspace_id: RootScopes.ROOT,
          base_id: RootScopes.ROOT,
        },
        {
          storage: storageAdapter.name,
          file_url:
            resultAttachmentUrl ?? path.join('download', filePath, filename),
          file_size: fileSize,
          fk_user_id: context?.user?.id ?? 'anonymous',
          is_external: !(await baseModel.getSource()).isMeta(),
          deleted: true,
        },
      );

      // Step 2: Create FileReference with workspace info and deleted: false
      const attachmentId = await FileReference.insert(context, {
        file_url:
          resultAttachmentUrl ?? path.join('download', filePath, filename),
        file_size: fileSize,
        fk_user_id: context?.user?.id ?? 'anonymous',
        source_id: baseModel.model.source_id,
        fk_model_id: modelId,
        fk_column_id: column.id,
        is_external: !(await baseModel.getSource()).isMeta(),
        deleted: false,
      });

      // Use the second (workspace-aware) FileReference ID as attachment value

      const processedAttachment = {
        id: attachmentId, // Generate a new ID for the attachment
        url: ncIsNull(resultAttachmentUrl) ? undefined : resultAttachmentUrl,
        path: ncIsNull(resultAttachmentUrl)
          ? path.join('download', filePath, filename)
          : undefined,
        title: attachment.filename,
        mimetype: mimeType,
        size: fileSize,
      };
      processedAttachments.push(processedAttachment);
      if (supportsThumbnails({ mimetype: mimeType, size: fileSize })) {
        generateThumbnailAttachments.push(processedAttachment);
      }
    } catch (error) {
      this.logger.error(`${error?.constructor?.name}: ${error?.message}`);
      NcError.get(context).unprocessableEntity(
        `Failed to process base64 attachment`,
      );
    }

    const updatedAttachments = [...currentAttachments, ...processedAttachments];

    const prevRow = await this.readRowForBroadcast(baseModel, recordId);

    await baseModel.execAndParse(
      baseModel
        .dbDriver(baseModel.getTnPath(baseModel.model))
        .update({
          [column.column_name]: JSON.stringify(updatedAttachments),
        })
        .where(pkWhere),
      null,
      { raw: true },
    );

    if (generateThumbnailAttachments.length > 0) {
      await this.jobsService.add(JobTypes.ThumbnailGenerator, {
        context: {
          base_id: RootScopes.ROOT,
          workspace_id: RootScopes.ROOT,
        },
        attachments: generateThumbnailAttachments,
        scope,
      });
    }

    await baseModel.updateLastModified({
      rowIds: [recordId],
      cookie: { user: context.user },
      baseModel,
      knex: baseModel.dbDriver,
      model: baseModel.model,
      updatedColIds: [column.id],
    });

    await Audit.insert(
      await generateAuditV1Payload<DataUpdatePayload>(
        AuditV1OperationTypes.DATA_UPDATE,
        {
          context: context,
          row_id: recordId,
          fk_model_id: baseModel.model.id,
          fk_workspace_id: context.workspace_id,
          base_id: context.base_id,
          source_id: baseModel.model.source_id,
          details: {
            table_title: baseModel.model.title,
            column_meta: extractColsMetaForAudit([column], {
              [column.title]: updatedAttachments,
            }),
            data: { [column.title]: updatedAttachments },
            old_data: {
              [column.title]: currentAttachments,
            },
          },
          req: req ?? ({ user: context.user } as any),
        },
      ),
    );

    await this.broadcastCellUpdate(context, baseModel, recordId, prevRow);

    return await this.dataV3Service.dataRead(context, {
      modelId,
      query: '',
      req: { context, user: context.user } as any,
      rowId: recordId,
    });
  }

  // A cell can hold non-attachment text, e.g. written by a v1/v2 API call or left
  // from a field type change. Refuse instead of overwriting it.
  private parseStoredAttachments(
    context: NcContext,
    columnTitle: string,
    value: unknown,
  ): unknown[] {
    if (value === null || value === undefined || value === '') return [];
    if (Array.isArray(value)) return value;

    let parsed: unknown;
    try {
      parsed = typeof value === 'string' ? JSON.parse(value) : value;
    } catch {
      parsed = undefined;
    }
    if (parsed === null) return [];
    if (Array.isArray(parsed)) return parsed;

    NcError.get(context).invalidValueForField(
      `Field '${columnTitle}' holds a value that is not a list of attachments — clear the cell before uploading to it.`,
    );
  }

  // Peers apply their own RLS, so the row is read without the uploader's. A failed
  // read only costs the broadcast, never the write.
  private async readRowForBroadcast(
    baseModel: Awaited<ReturnType<typeof getBaseModelSqlFromModelId>>,
    recordId: string,
  ): Promise<Record<string, any> | null> {
    // No socket server (CE, or realtime off): nothing to broadcast, so no reads
    if (!NocoSocket.ioServer) return null;
    try {
      const row = await baseModel.readByPk(
        recordId,
        false,
        {},
        { ignoreRls: true },
      );
      if (!row || !Object.keys(row).length) return null;
      const { __nc_rls_hidden: _, ...rest } = row;
      return rest;
    } catch (e) {
      this.logger.error(e?.message, e?.stack);
      return null;
    }
  }

  // The before-image lets the update carry change hints like any other edit.
  private async broadcastCellUpdate(
    context: NcContext,
    baseModel: Awaited<ReturnType<typeof getBaseModelSqlFromModelId>>,
    recordId: string,
    prevRow: Record<string, any> | null,
  ) {
    const row = await this.readRowForBroadcast(baseModel, recordId);
    if (!row) return;

    await NocoSocket.broadcastDataEvent(
      context,
      {
        payload: { id: recordId, action: 'update', payload: row },
        prevPayload: prevRow,
        tableId: baseModel.model.id,
      },
      context.socket_id,
    );
  }

  protected async downloadAndStoreAttachment(
    context: NcContext,
    {
      url,
      filePath,
      scope,
    }: {
      url: string;
      filePath: AttachmentFilePathConstructed;
      scope: string;
    },
  ) {
    const deadline = attachmentUrlDeadline();
    const response = await axios({
      method: 'GET',
      url: url,
      responseType: 'stream',
      // some hosts (e.g. Wikimedia) refuse axios's default User-Agent
      headers: { 'User-Agent': 'NocoDB' },
      maxRedirects: NC_ATTACHMENT_URL_MAX_REDIRECT,
      maxContentLength: NC_ATTACHMENT_FIELD_SIZE,
      ...getFilteredAgents({ url, source: OperationSource.ATTACHMENTS }),
      ...deadline,
    }).catch((e) => {
      // The caller reports the HTTP status itself.
      if (e?.response) throw e;
      sourceFetchFailed(e, deadline);
    });

    // Extract file information from response headers (axios >=1.14 widens
    // AxiosHeaderValue to string | number | boolean | string[] — content-* are
    // always a single string in HTTP responses, so coerce to string.)
    const contentType =
      (response.headers['content-type'] as string) ||
      'application/octet-stream';
    const contentDisposition = response.headers['content-disposition'] as
      | string
      | undefined;

    // Enforce the size limit mid-transfer. axios maxContentLength above is only
    // honoured when the response declares a Content-Length, so a chunked or
    // length-less (or lying) response would otherwise stream an oversized file
    // straight to storage. The limiter aborts the stream once the cap is passed.
    const sizeLimiter = new SizeLimitedStream(NC_ATTACHMENT_FIELD_SIZE);
    // `pipeline` passes a failure on either stream to the other; `.pipe` would
    // leave the storage write waiting when the download fails.
    const downloadFailure = streamFailure(sizeLimiter);
    pipeline(response.data, sizeLimiter, () => {});

    const storageAdapter = await NcPluginMgrv2.storageAdapter();
    const mimeType = contentType.split(';')[0].trim();

    // Extract filename from URL or content-disposition header
    let filename;
    let originalFileName;
    if (contentDisposition) {
      const filenameMatch = contentDisposition.match(
        /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/,
      );
      if (filenameMatch && filenameMatch[1]) {
        originalFileName = filenameMatch[1].replace(/['"]/g, '');
        filename = scope
          ? `${normalizeFilename(
              path.parse(originalFileName).name,
            )}${path.extname(originalFileName)}`
          : attachmentFileName(
              normalizeFilename(path.parse(originalFileName).name),
              path.extname(originalFileName),
            );
      }
    }
    const filePathConstructed = filename
      ? constructFilePath(context, {
          ...filePath,
          fileName: filename,
          originalFileName,
        })
      : filePath;
    const resultAttachmentUrl = await Promise.race([
      storageAdapter.fileCreateByStream(
        filePathConstructed.storageDest,
        sizeLimiter,
      ),
      downloadFailure,
    ]).catch(async (e) => {
      // Local storage keeps what was written so far.
      await storageAdapter
        .fileDelete(filePathConstructed.storageDest)
        .catch(() => {});
      if (sizeLimiter.errored) sourceFetchFailed(sizeLimiter.errored, deadline);
      throw e;
    });
    // sizeLimiter.bytesProcessed is the exact number of bytes streamed into
    // storage by the time fileCreateByStream resolves. Prefer it over the
    // Content-Length header, which can be absent (chunked), understated, or
    // outright wrong — the very conditions this limiter exists to guard against.
    const fileSize = sizeLimiter.bytesProcessed;

    return {
      storageName: storageAdapter.name,
      url: resultAttachmentUrl,
      path: path.join(
        'download',
        filePathConstructed.filePath,
        filePathConstructed.fileName,
      ),
      filename: filePathConstructed.originalFileName,
      mimeType,
      fileSize,
    };
  }
}
