import fs from 'fs';
import { promisify } from 'util';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Logger,
  Post,
  Req,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ProjectRoles, validateAndExtractSSLProp } from 'nocodb-sdk';
import { Response } from 'express';
import {
  ErrorReportReqType,
  getTestDatabaseName,
  IntegrationsType,
  OperationSource,
  OrgUserRoles,
} from 'nocodb-sdk';
import {
  hasDsnSslFilePath,
  hasSslFilePath,
  validateDbConnectionTargets,
} from '~/helpers/validateDbConnectionHost';
import {
  genericConnectionTestError,
  overridesDbTarget,
  SAVED_CONNECTION_OVERRIDE_MESSAGE,
  sourceOverridesOnly,
} from '~/helpers/dbConnectionTest';
import { validateAndNormalizeSqliteConfig } from '~/helpers/validateSqliteFilename';
import { assertCanTestSqliteConnection } from '~/helpers/sqliteConnectionTestAccess';
import { applyDbSsrfProtection } from '~/helpers/dbSsrfLookup';
import { isSsrfProtectionEnabled } from '~/utils/ssrf';
import {
  SSL_FILE_PATH_TEST_MIN_RESPONSE_MS,
  withMinResponseTime,
} from '~/helpers/withMinResponseTime';
import { GlobalGuard } from '~/guards/global/global.guard';
import { UtilsService } from '~/services/utils.service';
import { Acl } from '~/middlewares/extract-ids/extract-ids.middleware';
import { MetaApiLimiterGuard } from '~/guards/meta-api-limiter.guard';
import { VoiceSessionLimiterGuard } from '~/guards/voice-session-limiter.guard';
import { PublicApiLimiterGuard } from '~/guards/public-api-limiter.guard';
import { TelemetryService } from '~/services/telemetry.service';
import { NcRequest } from '~/interface/config';
import { Integration } from '~/models';
import { MetaTable, RootScopes } from '~/utils/globals';
import { NcBaseError, NcError } from '~/helpers/catchError';
import { deepMerge, isEE } from '~/utils';
import Noco from '~/Noco';
import { DataApiLimiterGuard } from '~/guards/data-api-limiter.guard';

@Controller()
export class UtilsController {
  private version: string;
  protected readonly logger = new Logger(UtilsController.name);

  constructor(
    protected readonly utilsService: UtilsService,
    protected readonly telemetryService: TelemetryService,
  ) {}

  @UseGuards(PublicApiLimiterGuard)
  @Get('/api/v1/version')
  async getVersion() {
    if (process.env.NC_CLOUD !== 'true') {
      return this.utilsService.versionInfo();
    }

    if (!this.version) {
      try {
        this.version = await promisify(fs.readFile)('./public/nc.txt', 'utf-8');
      } catch {
        this.version = 'Not available';
      }
    }
    return this.version;
  }

  @UseGuards(MetaApiLimiterGuard, GlobalGuard)
  @Post(['/api/v1/db/meta/connection/test', '/api/v2/meta/connection/test'])
  @Acl('testConnection', {
    scope: 'org',
  })
  @HttpCode(200)
  async testConnection(@Body() body: any, @Req() req: NcRequest) {
    let config = { ...body };
    let workspaceId = Noco.ncDefaultWorkspaceId;

    if (body.fk_integration_id) {
      const integration = await Integration.get(
        {
          workspace_id: RootScopes.BYPASS,
        },
        body.fk_integration_id,
      );

      if (!integration || integration.type !== IntegrationsType.Database) {
        NcError.integrationNotFound(body.fk_integration_id);
      }

      if (integration.is_private && integration.created_by !== req.user.id) {
        NcError.forbidden('You do not have access to this integration');
      }

      if (!req.user.roles[OrgUserRoles.CREATOR]) {
        // Caller must hold owner/creator on a base inside the integration's
        // workspace, not just any workspace they belong to.
        const baseWithPermission = await Noco.ncMeta
          .knex(MetaTable.PROJECT_USERS)
          .innerJoin(
            MetaTable.PROJECT,
            `${MetaTable.PROJECT}.id`,
            `${MetaTable.PROJECT_USERS}.base_id`,
          )
          .where(`${MetaTable.PROJECT_USERS}.fk_user_id`, req.user.id)
          .where(
            `${MetaTable.PROJECT}.fk_workspace_id`,
            integration.fk_workspace_id,
          )
          .where((qb) => {
            qb.where(
              `${MetaTable.PROJECT_USERS}.roles`,
              ProjectRoles.OWNER,
            ).orWhere(`${MetaTable.PROJECT_USERS}.roles`, ProjectRoles.CREATOR);
          })
          .first();

        if (!baseWithPermission)
          NcError.forbidden('You do not have access to this integration');
      }

      workspaceId = integration.fk_workspace_id;
      const storedConfig = await integration.getConfig();

      // Stored credentials only go to the stored target: the body may
      // override what a source may, nothing that picks the server.
      if (overridesDbTarget(storedConfig, body)) {
        NcError.badRequest(SAVED_CONNECTION_OVERRIDE_MESSAGE);
      }
      config = deepMerge(storedConfig, sourceOverridesOnly(body));

      if (config?.connection?.database) {
        config.connection.database = getTestDatabaseName(config);
      }
    }

    await assertCanTestSqliteConnection(config, req.user, workspaceId);

    config.pool = {
      min: 0,
      max: 1,
    };

    await validateDbConnectionTargets(config);

    // Same internal-DB guard the source/integration write paths apply: without
    // it this endpoint is an open/exists oracle for NocoDB's own SQLite state.
    validateAndNormalizeSqliteConfig(config, config.client);

    if (config.connection?.ssl) {
      config.connection.ssl = validateAndExtractSSLProp(
        config.connection,
        config.sslUse,
        config.client,
      );
    }

    // Read before the hook below rewrites a string DSN into an object.
    const readsSslFile =
      hasSslFilePath(config.connection?.ssl) || hasDsnSslFilePath(config);

    const runTest = async () => {
      try {
        // Authoritative, TOCTOU-free check: hook the driver's socket so the
        // host it ACTUALLY resolves and dials is range-checked at connect time
        // (a short-TTL DNS flip or a `?host=` override can't slip past the
        // pre-flight above). Inside the try so a throw gets the generic answer.
        applyDbSsrfProtection(
          config,
          isSsrfProtectionEnabled({ source: OperationSource.EXTERNAL_DBS }),
        );
        const result = await this.utilsService.testConnection({
          body: config,
        });
        if (result?.code === -1) {
          this.logger.warn(
            `Connection test failed (${config.client}): ${result.message}`,
          );
          Object.assign(
            result,
            genericConnectionTestError(result.message, result.sql_code),
          );
        }
        return result;
      } catch (e) {
        if (e instanceof NcBaseError) throw e;
        this.logger.warn(
          `Connection test failed (${config.client}): ${e?.message}`,
        );
        return { code: -1, ...genericConnectionTestError(e?.message, e?.code) };
      }
    };

    // Flatten the SSL file-path timing oracle: when the request reads a cert
    // from disk, pad the response to a common floor so file-existence can't be
    // inferred from response time. Plain connections are not penalised.
    return readsSslFile
      ? await withMinResponseTime(SSL_FILE_PATH_TEST_MIN_RESPONSE_MS, runTest)
      : await runTest();
  }

  @UseGuards(PublicApiLimiterGuard)
  @Get([
    '/api/v1/db/meta/nocodb/info',
    '/api/v2/meta/nocodb/info',
    '/api/v1/meta/nocodb/info',
  ])
  async appInfo(@Req() req: NcRequest) {
    return await this.utilsService.appInfo({
      req: {
        ncSiteUrl: (req as any).ncSiteUrl,
        headers: req.headers,
      },
    });
  }

  @Get('/api/v1/health')
  async appHealth() {
    return await this.utilsService.appHealth();
  }

  @Get('/api/v1/health/ready')
  async appReadiness(@Res({ passthrough: true }) res: Response) {
    const result = await this.utilsService.appReadiness();
    res.status(result.status === 'ok' ? 200 : 503);
    return result;
  }

  @UseGuards(DataApiLimiterGuard, GlobalGuard)
  @Post(['/api/v1/db/meta/axiosRequestMake', '/api/v2/meta/axiosRequestMake'])
  @Acl('fetchViaUrl')
  @HttpCode(200)
  async axiosRequestMake(@Body() body: any, @Res() res: Response) {
    const data = await this.utilsService.axiosRequestMake({ body });
    if (!Buffer.isBuffer(data)) return res.json(data);
    // raw bytes: JSON-encoding a Buffer costs seconds and ~10x its size in heap
    res.setHeader('Content-Type', 'application/octet-stream');
    res.send(data);
  }

  @UseGuards(PublicApiLimiterGuard)
  @Post('/api/v1/url_to_config')
  @HttpCode(200)
  async urlToDbConfig(@Body() body: any) {
    return await this.utilsService.urlToDbConfig({
      body,
    });
  }

  // Enumerates every base on the instance with per-source row counts — a
  // cross-tenant read, and a per-source COUNT fan-out, that was reachable with
  // no credentials at all. `aggregatedMetaInfo` is granted to no role, so it
  // resolves only through the SUPER_ADMIN wildcard.
  @UseGuards(MetaApiLimiterGuard, GlobalGuard)
  @Get('/api/v1/aggregated-meta-info')
  @Acl('aggregatedMetaInfo', {
    scope: 'org',
  })
  async aggregatedMetaInfo() {
    // todo: refactor
    return (await this.utilsService.aggregatedMetaInfo()) as any;
  }

  @UseGuards(PublicApiLimiterGuard)
  @Get('/api/v2/feed')
  async feed(@Request() req: NcRequest) {
    return await this.utilsService.feed(req);
  }

  @UseGuards(PublicApiLimiterGuard)
  @Get('/api/v2/cloud-features')
  async cloudFeatures(@Request() req: NcRequest) {
    return await this.utilsService.cloudFeatures(req);
  }

  @UseGuards(MetaApiLimiterGuard, GlobalGuard, VoiceSessionLimiterGuard)
  @Post('/api/v2/meta/voice-session')
  @Acl('voiceSessionCreate', {
    scope: 'org',
    blockApiTokenAccess: true,
    blockOAuthTokenAccess: true,
  })
  @HttpCode(200)
  async voiceSession() {
    return await this.utilsService.voiceSession();
  }

  @UseGuards(PublicApiLimiterGuard)
  @Post('/api/v1/error-reporting')
  async reportErrors(@Req() req: NcRequest, @Body() body: ErrorReportReqType) {
    if (
      `${process.env.NC_DISABLE_ERR_REPORTS}` === 'true' ||
      isEE ||
      process.env.NC_SENTRY_DSN
    ) {
      return {};
    }

    return (await this.utilsService.reportErrors({
      req,
      body,
    })) as any;
  }
}
