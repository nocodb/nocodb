import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { MigrateService } from '~/modules/jobs/jobs/export-import/migrate.service';
import { Base } from '~/models';
import { PublicApiLimiterGuard } from '~/guards/public-api-limiter.guard';
import { TenantContext } from '~/decorators/tenant-context.decorator';
import { NcContext, NcRequest } from '~/interface/config';
import { NcError } from '~/helpers/ncError';

/**
 * Public, uuid-authorized export of a shared base as the newline-delimited JSON
 * stream consumed by the remote-import pipeline. This is the host side of
 * cross-domain template install: an installing instance pulls this stream and
 * replays it through `RemoteImportHandler`.
 *
 * Authorization mirrors `publicSharedBaseGet` — a shared base (non-null `uuid`)
 * is already fully public, so the unguessable uuid is the credential. Private
 * (`default_role`) and password-protected bases are refused.
 */
@Controller()
@UseGuards(PublicApiLimiterGuard)
export class PublicSharedBaseExportController {
  constructor(protected readonly migrateService: MigrateService) {}

  @Get([
    '/api/v1/db/public/shared-base/:sharedBaseUuid/export',
    '/api/v2/public/shared-base/:sharedBaseUuid/export',
  ])
  async exportSharedBase(
    @TenantContext() context: NcContext,
    @Req() req: NcRequest,
    @Res() res: Response,
    @Param('sharedBaseUuid') sharedBaseUuid: string,
    @Query('excludeData') excludeData?: string,
    @Query('excludeViews') excludeViews?: string,
    // `full=true` opts into the richer template payload (documents, dashboards,
    // workflows, scripts). Generic shared-base copies omit it and stay lean.
    @Query('full') full?: string,
  ) {
    const base = await Base.getByUuid(context, sharedBaseUuid);

    if (!base) {
      NcError.get(context).baseNotFound(sharedBaseUuid);
    }

    // Mirror the public shared-base meta gate: private bases are not shareable.
    if (base.default_role) {
      NcError.notFound(
        'The shared base feature is not available for private bases.',
      );
    }

    // v1: do not stream the full schema + data of a password-protected shared base.
    if (base.password) {
      NcError.get(context).forbidden(
        'Copying a password-protected shared base is not supported',
      );
    }

    const source = (await base.getSources())[0];

    if (!source) {
      NcError.get(context).noSourcesFound();
    }

    const stream = this.migrateService.serializeBaseToStream({
      context,
      base,
      source,
      req,
      // public export never carries the collaborator list (avoid leaking emails)
      includeUsers: false,
      // documents/dashboards/workflows/interfaces only on an explicit full
      // (template) export; generic shared-base copies stay lean
      includeExtras: full === 'true',
      includeAutomations: full === 'true',
      // Same-domain shared-base copy excludes scripts too (duplicate.controller),
      // and script source can hold API keys.
      excludeScripts: true,
      includeInterfaces: full === 'true',
      // emit absolute signed attachment URLs so the destination can re-host files
      rehostAttachments: full === 'true',
      // This endpoint is the cross-domain (template) surface, so always strip
      // source-instance-specific / leaky data: webhooks (author notification
      // URLs+secrets; not needed and workflows don't depend on them), comments
      // (text + author emails), permissions (source user/role grants), and
      // user-email cell values. Same-domain duplicate / migrate keep full fidelity.
      excludeSensitive: true,
      ncSiteUrl: req.ncSiteUrl,
      options: {
        excludeData: excludeData === 'true',
        excludeViews: excludeViews === 'true',
      },
    });

    res.setHeader('Content-Type', 'application/octet-stream');

    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500);
      }
      res.end();
    });

    stream.pipe(res);
  }
}
