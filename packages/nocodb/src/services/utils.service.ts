import process from 'process';
import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { compareVersions, validate } from 'compare-versions';
import { getCircularReplacer, OperationSource, ViewTypes } from 'nocodb-sdk';
import { ConfigService } from '@nestjs/config';
import dayjs from 'dayjs';
import { nanoid } from 'nanoid';
import type { IncomingHttpHeaders } from 'http';
import type { ErrorReportReqType } from 'nocodb-sdk';
import type { AppConfig, NcRequest } from '~/interface/config';
import { getFilteredAgents } from '~/utils/ssrf';
import {
  NC_ATTACHMENT_FIELD_SIZE,
  NC_BULK_UPDATE_UNDO_LIMIT,
  NC_DATA_IMPORT_FILE_SIZE,
  NC_GRID_MAX_SELECTION_LIMIT,
  NC_MAX_ATTACHMENTS_ALLOWED,
  NC_MAX_TEXT_LENGTH,
} from '~/constants';
import SqlMgrv2 from '~/db/sql-mgr/v2/SqlMgrv2';
import { NcError } from '~/helpers/catchError';
import { getInstanceCurrencyDefault } from '~/helpers/instanceCurrencyDefault';
import { checkReadiness } from '~/helpers/healthCheck';
import { fetchForDataImport } from '~/helpers/dataImportFetch';
import { emitAbuseSignal } from '~/helpers/abuseSignals';
import { reportInternalUrlLiteral } from '~/helpers/ssrfSignals';
import { Base, User } from '~/models';
import Noco from '~/Noco';
import { isCloud, isEE, isOnPrem, T } from '~/utils';
import { elevenLabsApiKey, elevenLabsApiUrl } from '~/utils/envs';
import getInstance from '~/utils/getInstance';
import { CacheScope, MetaTable, RootScopes } from '~/utils/globals';
import { jdbcToXcConfig } from '~/utils/nc-config/helpers';
import { NC_DISABLE_UNDO_REDO } from '~/utils/nc-config/constants';
import { packageVersion } from '~/utils/packageVersion';
import {
  defaultGroupByLimitConfig,
  defaultLimitConfig,
} from '~/helpers/extractLimitAndOffset';
import {
  DriverClient,
  NC_DISABLE_GROUP_BY_AGG,
  NC_DISABLE_SUPPORT_CHAT,
} from '~/utils/nc-config';
import NocoCache from '~/cache/NocoCache';
import { isGlobalSearchEnabled } from '~/db/search/searchIndexMeta';
import { isRealtimeEnabled } from '~/helpers/collabFlags';

const versionCache = {
  releaseVersion: null,
  lastFetched: null,
};

const VOICE_SESSION_MAX_SECONDS = 300;

/** Shorter than the 5 s the browser waits, so it gets our error and not its own timeout. */
const VOICE_TOKEN_TIMEOUT_MS = 4000;

const defaultConnectionConfig: any = {
  // https://github.com/knex/knex/issues/97
  // timezone: process.env.NC_TIMEZONE || 'UTC',
  dateStrings: true,
};

interface ViewCount {
  formCount: number | null;
  gridCount: number | null;
  galleryCount: number | null;
  kanbanCount: number | null;
  total: number | null;
  sharedFormCount: number | null;
  sharedGridCount: number | null;
  sharedGalleryCount: number | null;
  sharedKanbanCount: number | null;
  sharedTotal: number | null;
  sharedLockedCount: number | null;
}

interface AllMeta {
  baseCount: number;
  bases: (
    | {
        external?: boolean | null;
        tableCount: {
          table: number;
          view: number;
        } | null;
        viewCount: ViewCount;
        webhookCount: number | null;
        filterCount: number | null;
        sortCount: number | null;
        rowCount: null;
        userCount: number | null;
      }
    | { error: string }
  )[];
  userCount: number;
  sharedBaseCount: number;
}

@Injectable()
export class UtilsService {
  protected logger = new Logger(UtilsService.name);

  constructor(protected readonly configService: ConfigService<AppConfig>) {}

  lastSyncTime = null;

  async versionInfo() {
    if (
      !versionCache.lastFetched ||
      (versionCache.lastFetched &&
        versionCache.lastFetched < Date.now() - 1000 * 60 * 60)
    ) {
      const nonBetaTags = await axios
        .get('https://api.github.com/repos/nocodb/nocodb/tags', {
          timeout: 5000,
        })
        .then((response) => {
          return response.data
            .map((x) => x.name)
            .filter(
              (v) =>
                validate(v) &&
                // also filter only XXX.XXX.XXX version. ex: 0.263.8
                v.match(/^\d+\.\d+\.\d+$/),
            )
            .sort((x, y) => compareVersions(y, x));
        })
        .catch(() => null);
      if (nonBetaTags && nonBetaTags.length > 0) {
        versionCache.releaseVersion = nonBetaTags[0];
      }
      versionCache.lastFetched = Date.now();
    }

    const response = {
      currentVersion: packageVersion,
      releaseVersion: versionCache.releaseVersion,
    };

    return response;
  }

  async appHealth() {
    return {
      message: 'OK',
      timestamp: Date.now(),
      uptime: process.uptime(),
    };
  }

  async appReadiness() {
    return checkReadiness();
  }

  // Import-by-URL only (CSV/Excel): GET, no caller headers, body, auth or params.
  async axiosRequestMake(param: { body: { apiMeta: { url: string } } }) {
    let parsed: URL;
    try {
      parsed = new URL(param.body.apiMeta.url);
    } catch {
      return {};
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) return {};
    // Gate on the pathname only, so `?.csv` in the query can't smuggle a
    // different target. The agent enforces SSRF on the socket.
    const isExcelImport = /\.(xls|xlsx|xlsm|ods|ots)$/i;
    const isCSVImport = /\.(csv)$/i;
    if (
      !isCSVImport.test(parsed.pathname) &&
      !isExcelImport.test(parsed.pathname)
    ) {
      return {};
    }
    reportInternalUrlLiteral(parsed.href);
    const data = await fetchForDataImport({
      url: parsed.toString(),
      method: 'GET',
      responseType: 'arraybuffer',
      ...getFilteredAgents({
        url: parsed.toString(),
        source: OperationSource.DATA_IMPORT,
      }),
    });
    return data?.data;
  }

  async urlToDbConfig(param: {
    body: {
      url: string;
    };
  }) {
    const { url } = param.body;
    try {
      const connectionConfig = jdbcToXcConfig(url);
      return connectionConfig;
    } catch (error) {
      return NcError.internalServerError(
        'Please check server log for more details',
      );
    }
  }

  async aggregatedMetaInfo() {
    // TODO: fix or deprecate for EE
    const [bases, userCount] = await Promise.all([
      Base.list(),
      Noco.ncMeta.metaCount(RootScopes.ROOT, RootScopes.ROOT, MetaTable.USERS),
    ]);

    const result: AllMeta = {
      baseCount: bases.length,
      bases: [],
      userCount,
      sharedBaseCount: 0,
    };

    result.bases.push(
      ...this.extractResultOrNull(
        await Promise.allSettled(
          bases.map(async (base) => {
            if (base.uuid) result.sharedBaseCount++;
            const [
              tableCount,
              dbViewCount,
              viewCount,
              webhookCount,
              filterCount,
              sortCount,
              userCount,
            ] = this.extractResultOrNull(
              await Promise.allSettled([
                // db tables  count
                Noco.ncMeta.metaCount(
                  base.fk_workspace_id,
                  base.id,
                  MetaTable.MODELS,
                  {
                    condition: {
                      type: 'table',
                    },
                  },
                ),
                // db views count
                Noco.ncMeta.metaCount(
                  base.fk_workspace_id,
                  base.id,
                  MetaTable.MODELS,
                  {
                    condition: {
                      type: 'view',
                    },
                  },
                ),
                // views count
                (async () => {
                  const views = await Noco.ncMeta.metaList2(
                    base.fk_workspace_id,
                    base.id,
                    MetaTable.VIEWS,
                  );
                  // grid, form, gallery, kanban and shared count
                  return (views as any[]).reduce<ViewCount>(
                    (out, view) => {
                      out.total++;

                      switch (view.type) {
                        case ViewTypes.GRID:
                          out.gridCount++;
                          if (view.uuid) out.sharedGridCount++;
                          break;
                        case ViewTypes.FORM:
                          out.formCount++;
                          if (view.uuid) out.sharedFormCount++;
                          break;
                        case ViewTypes.GALLERY:
                          out.galleryCount++;
                          if (view.uuid) out.sharedGalleryCount++;
                          break;
                        case ViewTypes.KANBAN:
                          out.kanbanCount++;
                          if (view.uuid) out.sharedKanbanCount++;
                      }

                      if (view.uuid) {
                        if (view.password) out.sharedLockedCount++;
                        out.sharedTotal++;
                      }

                      return out;
                    },
                    {
                      formCount: 0,
                      gridCount: 0,
                      galleryCount: 0,
                      kanbanCount: 0,
                      total: 0,
                      sharedFormCount: 0,
                      sharedGridCount: 0,
                      sharedGalleryCount: 0,
                      sharedKanbanCount: 0,
                      sharedTotal: 0,
                      sharedLockedCount: 0,
                    },
                  );
                })(),
                // webhooks count (excluding trashed)
                Noco.ncMeta.metaCount(
                  base.fk_workspace_id,
                  base.id,
                  MetaTable.HOOKS,
                  {
                    xcCondition: {
                      _or: [
                        { deleted: { eq: false } },
                        { deleted: { eq: null } },
                      ],
                    },
                  },
                ),
                // filters count
                Noco.ncMeta.metaCount(
                  base.fk_workspace_id,
                  base.id,
                  MetaTable.FILTER_EXP,
                ),
                // sorts count
                Noco.ncMeta.metaCount(
                  base.fk_workspace_id,
                  base.id,
                  MetaTable.SORT,
                ),
                // base users count
                Noco.ncMeta.metaCount(
                  base.fk_workspace_id,
                  base.id,
                  MetaTable.PROJECT_USERS,
                  {
                    condition: {
                      base_id: base.id,
                    },
                    aggField: '*',
                  },
                ),
              ]),
            );

            return {
              tableCount: { table: tableCount, view: dbViewCount },
              external: !base.is_meta,
              viewCount,
              webhookCount,
              filterCount,
              sortCount,
              // Counting rows opens a pool to every source (nocodb/nocodb#12554).
              rowCount: null,
              userCount,
            };
          }),
        ),
      ),
    );

    return result;
  }

  extractResultOrNull = (results: PromiseSettledResult<any>[]) => {
    return results.map((result) => {
      if (result.status === 'fulfilled') {
        return result.value;
      }
      return null;
    });
  };

  async testConnection(param: { body: any }) {
    return await SqlMgrv2.testConnection(param.body, { requireDatabase: true });
  }

  async appInfo(param: {
    req: { ncSiteUrl: string; headers?: IncomingHttpHeaders };
  }) {
    const baseHasAdmin = !(await User.isFirst());
    const instance = await getInstance();

    const settings = await Noco.getAppSettings();

    const oidcAuthEnabled = ['openid', 'oidc'].includes(
      process.env.NC_SSO?.toLowerCase(),
    );
    const oidcProviderName = oidcAuthEnabled
      ? process.env.NC_OIDC_PROVIDER_NAME ?? 'OpenID Connect'
      : null;

    let giftUrl: string;

    if (instance.impacted >= 5) {
      giftUrl = `https://w21dqb1x.nocodb.com/#/nc/form/4d2e0e4b-df97-4c5e-ad8e-f8b8cca90330?Users=${
        instance.impacted
      }&Bases=${instance.projectsExt + instance.projectsMeta}`;
    }

    const samlAuthEnabled = process.env.NC_SSO?.toLowerCase() === 'saml';
    const samlProviderName = samlAuthEnabled
      ? process.env.NC_SSO_SAML_PROVIDER_NAME ?? 'SAML'
      : null;

    const result = {
      authType: 'jwt',
      baseHasAdmin,
      firstUser: !baseHasAdmin,
      type: 'rest',
      env: process.env.NODE_ENV,
      googleAuthEnabled: !!(
        process.env.NC_GOOGLE_CLIENT_ID && process.env.NC_GOOGLE_CLIENT_SECRET
      ),
      githubAuthEnabled: !!(
        process.env.NC_GITHUB_CLIENT_ID && process.env.NC_GITHUB_CLIENT_SECRET
      ),
      oidcAuthEnabled,
      oidcProviderName,
      oneClick: !!process.env.NC_ONE_CLICK,
      connectToExternalDB: !process.env.NC_CONNECT_TO_EXTERNAL_DB_DISABLED,
      version: packageVersion,
      defaultLimit: Math.max(
        Math.min(defaultLimitConfig.limitDefault, defaultLimitConfig.limitMax),
        defaultLimitConfig.limitMin,
      ),
      defaultGroupByLimit: defaultGroupByLimitConfig,
      timezone: defaultConnectionConfig.timezone,
      defaultCurrency: getInstanceCurrencyDefault(),
      ncMin: !!process.env.NC_MIN,
      teleEnabled: process.env.NC_DISABLE_TELE !== 'true',
      globalSearchEnabled: isGlobalSearchEnabled(),
      errorReportingEnabled: process.env.NC_DISABLE_ERR_REPORTS !== 'true',
      sentryDSN:
        process.env.NC_DISABLE_ERR_REPORTS !== 'true'
          ? process.env.NC_SENTRY_DSN
          : null,
      sentryEnvironment: process.env.NC_SENTRY_ENVIRONMENT || null,
      auditEnabled: process.env.NC_DISABLE_AUDIT !== 'true',
      undoRedoEnabled: !NC_DISABLE_UNDO_REDO,
      realtimeEnabled: isRealtimeEnabled(),
      ncSiteUrl: (param.req as any).ncSiteUrl,
      ee: Noco.isEE(),
      ncAttachmentFieldSize: NC_ATTACHMENT_FIELD_SIZE,
      ncMaxAttachmentsAllowed: NC_MAX_ATTACHMENTS_ALLOWED,
      ncMaxTextLength: NC_MAX_TEXT_LENGTH,
      ncDataImportFileSize: NC_DATA_IMPORT_FILE_SIZE,
      ncGridMaxSelectionLimit: NC_GRID_MAX_SELECTION_LIMIT,
      ncBulkUpdateUndoLimit: NC_BULK_UPDATE_UNDO_LIMIT,
      isCloud: isCloud,
      automationLogLevel: process.env.NC_AUTOMATION_LOG_LEVEL || 'OFF',
      baseHostName: process.env.NC_BASE_HOST_NAME,
      disableEmailAuth: this.configService.get('auth.disableEmailAuth', {
        infer: true,
      }),
      feedEnabled: process.env.NC_DISABLE_PRODUCT_FEED !== 'true',
      mainSubDomain: this.configService.get('mainSubDomain', { infer: true }),
      dashboardPath: this.configService.get('dashboardPath', { infer: true }),
      inviteOnlySignup: settings.invite_only_signup,
      restrictWorkspaceCreation: settings.restrict_workspace_creation,
      allowEmailSigninWithSso: settings.allow_email_signin_with_sso,
      // Serves /mobile-signout, which the mobile app opens to end the browser's session at sign-out.
      mobileSignout: true,
      allowReportingAbuse: settings.allow_reporting_abuse,
      samlProviderName,
      samlAuthEnabled,
      giftUrl,
      prodReady: Noco.getConfig()?.meta?.db?.client !== DriverClient.SQLITE,
      allowLocalUrl:
        process.env.NC_WEBHOOK_ALLOW_PRIVATE_NETWORK === 'true' ||
        process.env.NC_ALLOW_LOCAL_HOOKS === 'true',
      isOnPrem,
      disableSupportChat: NC_DISABLE_SUPPORT_CHAT,
      disableGroupByAggregation: NC_DISABLE_GROUP_BY_AGG,
      /**
       * Onboarding is on unless the env variable turns it off, in every environment but `test`
       *
       * TODO: @rameshmane7218 remove test env once we enable onboarding flow in playwright
       */
      disableOnboardingFlow:
        process.env.NC_DISABLE_ONBOARDING_FLOW === 'true' ||
        process.env.NODE_ENV === 'test',
      /**
       * Kill switch for in-app product tours.
       *
       * Hard-disabled under `test` so tour overlays can never intercept clicks
       * in the Playwright suite.
       */
      disableTours:
        process.env.NC_DISABLE_TOURS === 'true' ||
        process.env.NODE_ENV === 'test',
      voiceInputEnabled: !!elevenLabsApiKey,
      ...(isEE === false
        ? {
            defaultWorkspaceId: Noco.ncDefaultWorkspaceId || null,
          }
        : {}),
    };

    return result;
  }

  /** A URL that lets one browser stream speech to ElevenLabs without seeing our key. */
  async voiceSession() {
    if (!elevenLabsApiKey) {
      NcError.get().badRequest('Voice input is not set up');
    }

    try {
      const { data } = await axios.post<{ token?: string }>(
        new URL(
          '/v1/single-use-token/realtime_scribe',
          elevenLabsApiUrl,
        ).toString(),
        null,
        {
          params: { max_session_duration_seconds: VOICE_SESSION_MAX_SECONDS },
          headers: { 'xi-api-key': elevenLabsApiKey },
          timeout: VOICE_TOKEN_TIMEOUT_MS,
        },
      );
      if (!data?.token) throw new Error('The response has no token');

      emitAbuseSignal({ kind: 'voice.session', target: nanoid() });

      const url = new URL('/v1/speech-to-text/realtime', elevenLabsApiUrl);
      url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
      url.search = new URLSearchParams({
        model_id: 'scribe_v3_live',
        audio_format: 'pcm_16000',
        commit_strategy: 'vad',
        token: data.token,
      }).toString();

      return { url: url.toString() };
    } catch (e) {
      const status = e?.response?.status;
      // Message only: the error object carries the key in its request headers.
      const reason = `ElevenLabs voice session failed: ${e?.message}`;

      if (status === 429) {
        this.logger.warn(reason);
        NcError.get().integrationRequestFailed(
          'Voice input is busy right now. Try again in a moment.',
        );
      }

      this.logger.error(
        [401, 403].includes(status)
          ? `${reason}. Check NC_ELEVENLABS_API_KEY and its account.`
          : reason,
      );
      NcError.get().integrationRequestFailed(
        'Voice input is unavailable right now',
      );
    }
  }

  async reportErrors(param: { body: ErrorReportReqType; req: NcRequest }) {
    for (const error of param.body?.errors ?? []) {
      T.emit('evt', {
        evt_type: 'gui:error',
        properties: {
          message: error.message,
          stack: error.stack?.split('\n').slice(0, 2).join('\n'),
          ...(param.body.extra || {}),
        },
      });
    }
  }

  async feed(req: NcRequest) {
    const {
      type = 'all',
      page = '1',
      per_page = '10',
    } = req.query as {
      type: 'github' | 'youtube' | 'all' | 'twitter' | 'cloud';
      page: string;
      per_page: string;
    };

    const perPage = Math.min(Math.max(parseInt(per_page, 10) || 10, 1), 100);
    const pageNum = Math.max(parseInt(page, 10) || 1, 1);

    const cacheKey = `${CacheScope.PRODUCT_FEED}:${type}:${pageNum}:${perPage}`;

    const cachedData = await NocoCache.get('root', cacheKey, 'json');

    if (cachedData) {
      try {
        return JSON.parse(cachedData);
      } catch (e) {
        this.logger.error(e?.message, e);
        await NocoCache.del('root', cacheKey);
      }
    }

    let payload = null;
    if (
      !this.lastSyncTime ||
      dayjs().isAfter(this.lastSyncTime.add(3, 'hours'))
    ) {
      payload = await T.payload();
      this.lastSyncTime = dayjs();
    }

    let response;

    try {
      response = await axios.post(
        'https://product-feed.nocodb.com/api/v1/social/feed',
        payload,
        {
          params: {
            per_page: perPage,
            page: pageNum,
            type,
          },
        },
      );
    } catch (e) {
      this.logger.error(e?.message, e);
      return [];
    }

    // The feed includes the attachments, which has the presigned URL
    // So the cache should match the presigned URL cache
    await NocoCache.setExpiring(
      'root',
      cacheKey,
      JSON.stringify(response.data, getCircularReplacer()),
      Number.isNaN(parseInt(process.env.NC_ATTACHMENT_EXPIRE_SECONDS))
        ? 2 * 60 * 60
        : parseInt(process.env.NC_ATTACHMENT_EXPIRE_SECONDS),
    );

    return response.data;
  }

  async cloudFeatures(_req: NcRequest) {
    const cacheKey = `${CacheScope.CLOUD_FEATURES}`;

    const cachedData = await NocoCache.get('root', cacheKey, 'json');

    if (cachedData) {
      try {
        return JSON.parse(cachedData);
      } catch (e) {
        this.logger.error(e?.message, e);
        await NocoCache.del('root', cacheKey);
      }
    }

    let payload = null;
    if (
      !this.lastSyncTime ||
      dayjs().isAfter(this.lastSyncTime.add(3, 'hours'))
    ) {
      payload = await T.payload();
      this.lastSyncTime = dayjs();
    }

    let response;

    try {
      response = await axios.post(
        'https://product-feed.nocodb.com/api/v1/cloud/features',
        payload,
      );
    } catch (e) {
      this.logger.error(e?.message, e);
      return [];
    }

    await NocoCache.setExpiring(
      'root',
      cacheKey,
      JSON.stringify(response.data, getCircularReplacer()),
      3 * 60 * 60,
    );

    return response.data;
  }
}
