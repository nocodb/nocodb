import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ViewTypes } from 'nocodb-sdk';
import type { DataExportJobData } from '~/interface/Jobs';
import { BasesService } from '~/services/bases.service';
import { PublicDatasService } from '~/services/public-datas.service';
import { PublicMetasService } from '~/services/public-metas.service';
import { Base, View } from '~/models';
import { JobTypes } from '~/interface/Jobs';
import { IJobsService } from '~/modules/jobs/jobs-service.interface';
import { TenantContext } from '~/decorators/tenant-context.decorator';
import { NcContext, NcRequest } from '~/interface/config';
import { NcError } from '~/helpers/catchError';
import { PublicApiLimiterGuard } from '~/guards/public-api-limiter.guard';
import { restrictSharedViewQueryForView } from '~/helpers/sharedViewQueryHelpers';

@Controller()
@UseGuards(PublicApiLimiterGuard)
export class PublicDataExportController {
  constructor(
    @Inject('JobsService') protected readonly jobsService: IJobsService,
    protected readonly basesService: BasesService,
    protected readonly publicDatasService: PublicDatasService,
    protected readonly publicMetasService: PublicMetasService,
  ) {}

  @Post(['/api/v2/public/export/:publicDataUuid/:exportAs'])
  @HttpCode(200)
  async exportModelData(
    @TenantContext() context: NcContext,
    @Req() req: NcRequest,
    @Param('publicDataUuid') publicDataUuid: string,
    @Param('exportAs') exportAs: 'csv' | 'json' | 'excel' | 'ics',
    @Body() options: DataExportJobData['options'],
  ) {
    const view = await View.getByUUID(context, publicDataUuid);

    if (!view) NcError.viewNotFound(publicDataUuid);
    if (view.type === ViewTypes.FORM) NcError.notFound('Not found');

    this.publicMetasService.checkViewBaseType(
      view,
      await Base.get(context, view.base_id),
    );

    if (
      !(await View.verifySharePassword(
        view,
        req.headers?.['xc-password'] as string,
      ))
    ) {
      NcError.invalidSharedViewPassword();
    }

    // check if download is allowed
    if (!view.meta?.allowCSVDownload) {
      NcError.forbidden('Download is not allowed for this view');
    }

    if (!view) NcError.viewNotFound(publicDataUuid);

    // `options` is an @Body() TS interface, not a class DTO, so nothing upstream
    // strips unknown keys — `filterArrJson` / `sortArrJson` arrive verbatim and
    // reach `datasService.dataList` in the export processor. The shared-view UI
    // legitimately sends the viewer's own filters/sorts here, so confine them to
    // the view's columns rather than dropping them.
    const exportOptions = { ...(options ?? {}) };
    await restrictSharedViewQueryForView(context, {
      view,
      query: exportOptions,
    });

    const job = await this.jobsService.add(JobTypes.DataExport, {
      context,
      options: {
        ...exportOptions,
        // includeByteOrderMark when export is triggered from controller
        includeByteOrderMark: true,
        // Anonymous export: the ICS description otherwise builds from all model
        // columns, including view-hidden ones.
        isPublicExport: true,
      },
      modelId: view.fk_model_id,
      viewId: view.id,
      user: req.user,
      exportAs,
      ncSiteUrl: req.ncSiteUrl,
      locale:
        (req.headers?.['accept-language'] || '').split(',')[0] || undefined,
    });

    return {
      id: job.id,
    };
  }
}
