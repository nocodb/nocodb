import {
  Controller,
  Get,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { MigrateService } from '~/modules/jobs/jobs/export-import/migrate.service';
import { Base } from '~/models';
import { PublicApiLimiterGuard } from '~/guards/public-api-limiter.guard';
import { TenantContext } from '~/decorators/tenant-context.decorator';
import { NcContext, NcRequest } from '~/interface/config';
import { NcError } from '~/helpers/ncError';

// Only bases in these workspaces (the template gallery) may give the full
// template payload; any other shared base exports what a viewer sees.
const templateWorkspaceIds = () =>
  (process.env.NC_TEMPLATE_WORKSPACE_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

const MAX_CONCURRENT_EXPORTS = Math.max(
  1,
  +process.env.NC_PUBLIC_EXPORT_MAX_CONCURRENCY || 3,
);

const activeExports = new Map<string, number>();
let activeExportCount = 0;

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
    // `full=true` asks for the template payload; honoured only for template bases.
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

    const isFull =
      full === 'true' && templateWorkspaceIds().includes(base.fk_workspace_id);

    const clientKey = req.ip ?? req.clientIp ?? 'unknown';

    if (
      activeExportCount >= MAX_CONCURRENT_EXPORTS ||
      activeExports.get(clientKey)
    ) {
      NcError.get(context).tooManyRequests(
        'Too many exports in progress, try again later',
      );
    }

    activeExportCount++;
    activeExports.set(clientKey, 1);

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeExportCount--;
      activeExports.delete(clientKey);
    };

    const stream = this.migrateService.serializeBaseToStream({
      context,
      base,
      source,
      req,
      // public export never carries the collaborator list (avoid leaking emails)
      includeUsers: false,
      includeExtras: isFull,
      includeAutomations: isFull,
      // Same-domain shared-base copy excludes scripts too (duplicate.controller),
      // and script source can hold API keys.
      excludeScripts: true,
      includeInterfaces: isFull,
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
    // Headers go out now so the puller's connect timeout doesn't cover serialization.
    res.flushHeaders();

    // A client that goes away must not leave the server serializing the base.
    res.on('close', () => {
      release();
      if (!res.writableFinished) stream.destroy();
    });

    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500);
      }
      res.end();
    });

    stream.pipe(res);
  }
}
