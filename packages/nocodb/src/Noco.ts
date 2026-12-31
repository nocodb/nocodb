import '~/instrument';
import path from 'path';
import { NestFactory } from '@nestjs/core';
import clear from 'clear';
import * as express from 'express';
import { v4 as uuidv4 } from 'uuid';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import { NcDebug } from 'nc-gui/utils/debug';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Logger } from '@nestjs/common';
import { Server as SocketIoServer } from 'socket.io';
import type { INestApplication } from '@nestjs/common';
import type { MetaService } from '~/meta/meta.service';
import type { IEventEmitter } from '~/modules/event-emitter/event-emitter.interface';
import type { Express } from 'express';
import type http from 'http';
import type Sharp from 'sharp';
import type { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import type { AuditService } from '~/meta/audit.service';
import type { ChatMessagesService } from '~/meta/chat-messages.service';
import type { DocsContentService } from '~/meta/docs-content.service';
import type { OperationLogsService } from '~/meta/operation-logs.service';
import type { AppSettings } from '~/interface/AppSettings';
import { getTrustProxyConfig } from '~/utils/trustProxy';
import { MetaTable, RootScopes } from '~/utils/globals';
import { AppModule } from '~/app.module';
import { isEE, T } from '~/utils';
import { getAppUrl } from '~/utils/appUrl';
import {
  DataReflection,
  Integration,
  OAuthAuthorizationCode,
  OAuthToken,
  Store,
} from '~/models';
import { getRedisURL, NC_REDIS_TYPE } from '~/helpers/redisHelpers';
import { abuseSignalScope } from '~/helpers/abuseSignals';
import { logAdminCalls } from '~/helpers/securityEvent';
import { ncStaticOptions } from '~/helpers/staticAssets';
import { RedisIoAdapter } from '~/gateways/RedisIoAdapter';
import { isRealtimeEnabled } from '~/helpers/collabFlags';
import { getDefaultAppSettings } from '~/interface/AppSettings';
import { NC_APP_SETTINGS } from '~/constants';
import { toAppUrl } from '~/helpers/basePath';
import { isPublishedJwtSecret } from '~/helpers/publishedJwtSecrets';
import { startDeepProfiles } from '~/helpers/perf/opProfile';
import {
  perfMiddlewareEnabled,
  perfRequestMiddleware,
  startPerfTripwires,
} from '~/helpers/perf/perfTripwires';

dotenv.config();
declare const module: any;

// Only install in development — in test/CI the rspack bundle has no source
// maps and source-map-support crashes reading the 60 MB+ bundle file.
if (process.env.NODE_ENV === 'development') {
  require('source-map-support').install();
}

/** What this process does; code asks `Noco.host` instead of reading role flags. */
export interface NocoHost {
  name: string;
  /** Migrations and the other meta DB writes at start: upgrader, plugin sync, data moves. */
  metaSetup: boolean;
  /** Runs the job queue and registers the recurring jobs. */
  jobs: boolean;
  /** Leaves jobs to the worker containers: keeps its own queue paused and sends `@UseWorker` calls to them. */
  workersRunJobs: boolean;
  /** Serves socket.io on the HTTP server. */
  sockets: boolean;
  /** Starts Data Reflection and the compute preview edge, each on its own port. */
  proxies: boolean;
  /** Paths served; anything else gets 404 before it reaches the app. */
  routes: 'all' | readonly string[];
}

export default class Noco {
  /** The default: runs its own jobs, pausing them while worker containers are up. */
  public static readonly APP_HOST: NocoHost = {
    name: 'app',
    metaSetup: true,
    jobs: true,
    workersRunJobs: false,
    sockets: true,
    proxies: true,
    routes: 'all',
  };

  /** `NC_HOST=main`: the app in a deployment with worker containers. */
  public static readonly MAIN_HOST: NocoHost = {
    ...Noco.APP_HOST,
    name: 'main',
    workersRunJobs: true,
  };

  public static get host(): NocoHost {
    switch (process.env.NC_HOST) {
      case 'main':
        return this.MAIN_HOST;
      default:
        // The old name for a main; deployments that set it keep working.
        return process.env.NC_WORKER_CONTAINER === 'false'
          ? this.MAIN_HOST
          : this.APP_HOST;
    }
  }

  /** Whether this process serves socket.io: the host does and NC_DISABLE_REALTIME is not set. */
  public static get servesSockets(): boolean {
    return this.host.sockets && isRealtimeEnabled();
  }

  /** On the outer server, ahead of the static files and Nest: 404 for every path the host does not serve. */
  public static limitToHostRoutes(server: Express) {
    const routes = this.host.routes;
    if (routes === 'all') return;

    // Express matches case-insensitively and ignores a trailing slash.
    const normalize = (p: string) => p.toLowerCase().replace(/\/+$/, '');
    const served = new Set(routes.map(normalize));
    server.use((req, res, next) => {
      if (served.has(normalize(req.path))) return next();
      res.status(404).end();
    });
  }

  protected static _this: Noco;
  protected static ee: boolean;
  public static readonly env: string = '_noco';
  protected static _httpServer: http.Server;
  protected static _server: Express;

  public static get dashboardUrl(): string {
    return getAppUrl();
  }

  public static config: any;
  public static eventEmitter: IEventEmitter;
  public readonly router: express.Router;
  public readonly baseRouter: express.Router;
  public static _ncMeta: any;
  public static _ncAudit: any;
  public static _ncChatMessages: any;
  public static _ncDocsContent: any;
  public static _ncOperationLogs: any;
  public static appHooksService: AppHooksService;
  public static _computeService: any;
  public static _webService: any;
  public readonly metaMgr: any;
  public readonly metaMgrv2: any;
  public env: string;
  protected static _nestApp: INestApplication;

  protected config: any;
  protected requestContext: any;

  public static ncDefaultWorkspaceId: string;
  public static ncDefaultOrgId: string;

  public static sharp: typeof Sharp;

  public static firstEeLoad: boolean;

  private static _appSettings: AppSettings | null = null;

  constructor() {
    process.env.PORT = process.env.PORT || '8080';
    // todo: move
    // if env variable NC_MINIMAL_DBS is set, then disable base creation with external sources
    if (process.env.NC_MINIMAL_DBS === 'true') {
      process.env.NC_CONNECT_TO_EXTERNAL_DB_DISABLED = 'true';
    }

    this.router = express.Router();
    this.baseRouter = express.Router();

    clear();
    /******************* prints : end *******************/
  }

  public getConfig(): any {
    return this.config;
  }

  public getToolDir(): string {
    return this.getConfig()?.toolDir;
  }

  public addToContext(context: any) {
    this.requestContext = context;
  }

  public static get ncMeta(): MetaService {
    return this._ncMeta;
  }

  public static get nestApp() {
    return this._nestApp;
  }

  public static get ncAudit(): AuditService {
    return this._ncAudit ?? this._ncMeta;
  }

  public static get ncChatMessages(): ChatMessagesService {
    return this._ncChatMessages ?? this._ncMeta;
  }

  public static get ncDocsContent(): DocsContentService {
    return this._ncDocsContent ?? this._ncMeta;
  }

  public static get ncOperationLogs(): OperationLogsService {
    return this._ncOperationLogs ?? this._ncMeta;
  }

  public get ncMeta(): any {
    return Noco._ncMeta;
  }

  public get ncAudit(): AuditService {
    return Noco._ncAudit;
  }

  public get ncChatMessages(): ChatMessagesService {
    return Noco._ncChatMessages;
  }

  public get ncOperationLogs(): OperationLogsService {
    return Noco._ncOperationLogs;
  }

  public static getConfig(): any {
    return this.config;
  }

  public static isEE(): boolean {
    return this.ee || process.env.NC_CLOUD === 'true';
  }

  public static async loadEEState(): Promise<boolean> {
    try {
      return (this.ee = isEE);
    } catch {}
    return (this.ee = false);
  }

  static async init(param: any, httpServer: http.Server, server: Express) {
    // With the job Redis, Bull would take the app's jobs off the shared queue.
    if (!this.host.jobs && getRedisURL(NC_REDIS_TYPE.JOB)) {
      throw new Error(
        `The ${this.host.name} host runs no jobs: give it NC_CACHE_REDIS_URL and NC_THROTTLER_REDIS, not NC_REDIS_URL, NC_REDIS_JOB_URL or NC_JOBS_REDIS_URL`,
      );
    }

    startPerfTripwires();
    startDeepProfiles();

    const nestApp = await NestFactory.create(AppModule, {
      bufferLogs: true,
      bodyParser: false,
    });

    Noco._nestApp = nestApp;

    // Nest serves the API routes from its own express instance, so disabling
    // x-powered-by on the outer server (run/*.ts) is not enough — do it here.
    nestApp.getHttpAdapter().getInstance().disable('x-powered-by');

    this.initCustomLogger(nestApp);
    NcDebug.log('Custom logger initialized');
    nestApp.flushLogs();

    if ((module as any)?.hot) {
      (module as any).hot?.accept?.();
      (module as any).hot?.dispose?.(() => nestApp.close());
    }

    try {
      this.sharp = (await import('sharp')).default;

      this.sharp.concurrency(1);
      this.sharp.cache(false);
    } catch {
      console.error(
        'Sharp is not available for your platform, thumbnail generation will be skipped',
      );
    }

    if (process.env.NC_WORKER_CONTAINER === 'true') {
      if (!getRedisURL()) {
        throw new Error('NC_REDIS_URL is required');
      }
      process.env.NC_DISABLE_TELE = 'true';
    }

    this._httpServer = nestApp.getHttpAdapter().getInstance();
    this._server = server;

    // Node closes an idle keep-alive connection after 5s while a reverse proxy
    // pools it far longer (Caddy 2m, ALB 60s), so the proxy keeps handing
    // requests to sockets Node is closing underneath it — an ECONNRESET the
    // proxy reports as a 502. It surfaces as published apps intermittently
    // failing to load a lazy route chunk. Must stay ABOVE the fronting proxy's
    // idle timeout so the proxy is always the side that closes first.
    httpServer.keepAliveTimeout = Number(
      process.env.NC_KEEP_ALIVE_TIMEOUT ?? 130_000,
    );
    // Node requires this to exceed keepAliveTimeout, or a request arriving on a
    // connection about to expire is cut off mid-headers.
    httpServer.headersTimeout = httpServer.keepAliveTimeout + 10_000;
    // Node cuts a request still sending its body after 5 minutes; a migration
    // streams a whole base in one.
    httpServer.requestTimeout = 0;

    // Constrain proxy trust to an explicitly-configured topology (default off),
    // so `req.ip` cannot be spoofed via client-supplied X-Forwarded-* headers
    // unless an operator opts in with NC_TRUST_PROXY (CWE-346). The only place
    // trust proxy is set — bootstrap entry files must not enable it themselves.
    const trustProxy = getTrustProxyConfig();
    const expressInstance: Express = nestApp.getHttpAdapter().getInstance();
    expressInstance.set('trust proxy', trustProxy);
    server.set('trust proxy', trustProxy);

    // First, so it times the whole request.
    if (perfMiddlewareEnabled()) nestApp.use(perfRequestMiddleware);

    // Derive the audited client IP from Express's trust-proxy-aware `req.ip`
    // instead of re-parsing forwarding headers (which ignores the trust
    // boundary and let any client control the logged source IP).
    nestApp.use((req: any, _res: any, next: any) => {
      req.clientIp = req.ip;
      next();
    });
    nestApp.use(logAdminCalls);
    // After clientIp: signals without a user are scored on it.
    nestApp.use(abuseSignalScope);
    nestApp.use(cookieParser());

    if (this.servesSockets) {
      const redisIoAdapter = new RedisIoAdapter(httpServer);
      await redisIoAdapter.connectToRedis();
      nestApp.useWebSocketAdapter(redisIoAdapter);
    } else {
      // The gateways still get a server, but one bound to no HTTP server.
      nestApp.useWebSocketAdapter(
        new (class extends IoAdapter {
          create() {
            return new SocketIoServer();
          }
        })(),
      );
    }
    NcDebug.log('Websocket adapter initialized');

    // Ahead of nestApp.init(): that starts the queue consumers, and a job
    // picked up before the global integrations are registered fails with
    // "No AI integration configured".
    await Integration.init();
    NcDebug.log('Integration initialized');

    await nestApp.init();
    NcDebug.log('Nest app initialized');

    // Not the default (every signal): V8 aborts via SIGTRAP/SIGILL, and a JS
    // listener on those keeps the crashed process alive and serving nothing.
    await nestApp.enableShutdownHooks(['SIGTERM', 'SIGINT']);
    NcDebug.log('Shutdown hooks enabled');

    const dashboardPath = process.env.NC_DASHBOARD_URL ?? '/';
    server.use(express.static(path.join(__dirname, 'public'), ncStaticOptions));

    if (dashboardPath.startsWith('http')) {
      // Test/split mode: frontend runs separately, redirect browser to it.
      // Non-browser requests (health checks, curl) get 200 instead of redirect.
      server.get('/', (req, res) => {
        if (req.headers.accept?.includes('text/html')) {
          return res.redirect(dashboardPath);
        }
        res.sendStatus(200);
      });
    } else if (dashboardPath !== '/' && dashboardPath !== '') {
      // Non-root dashboard path: redirect old path to root
      const normalizedPath = dashboardPath.replace(/\/+$/, '');
      server.get(`${normalizedPath}*`, (req, res) => {
        const remaining = req.path.slice(normalizedPath.length) || '/';
        res.redirect(toAppUrl(remaining));
      });
    } else {
      // Default root deployment: respond 200 for health checks (HEAD/non-browser GET).
      // Browser requests pass through to GuiMiddleware for SPA fallback.
      server.get('/', (req, res, next) => {
        if (req.headers.accept?.includes('text/html')) {
          return next();
        }
        res.sendStatus(200);
      });
    }

    if (this.host.proxies) {
      await DataReflection.init();
    }

    return nestApp.getHttpAdapter().getInstance();
  }

  public static get httpServer(): http.Server {
    return this._httpServer;
  }

  public static get server(): Express {
    return this._server;
  }

  // Refresh tokens don't depend on the secret, so a session opened with a
  // forged token would outlive the switch. Once per instance: this runs on every
  // boot while the variable is still set.
  private static async endSessionsOfPublishedSecret() {
    const key = 'nc_published_jwt_secret_sessions_ended';
    const done = await this._ncMeta.metaGet(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.STORE,
      { key },
    );
    if (done) return;
    await this._ncMeta.knex(MetaTable.USER_REFRESH_TOKENS).delete();
    // OAuth tokens are looked up by hash too. revoke() also updates the cache.
    const grants = await this._ncMeta
      .knex(MetaTable.OAUTH_TOKENS)
      .where({ is_revoked: false })
      .select('id');
    for (const { id } of grants) await OAuthToken.revoke(id, this._ncMeta);
    const codes = await this._ncMeta
      .knex(MetaTable.OAUTH_AUTHORIZATION_CODES)
      .where({ is_used: false })
      .select('code');
    for (const { code } of codes)
      await OAuthAuthorizationCode.delete(code, this._ncMeta);
    await this._ncMeta.metaInsert2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.STORE,
      { key, value: new Date().toISOString() },
      true,
    );
  }

  public static async initJwt(): Promise<any> {
    if (this.config?.auth?.jwt) {
      if (isPublishedJwtSecret(this.config.auth.jwt.secret)) {
        new Logger('Noco').error(
          'NC_AUTH_JWT_SECRET is a published example value, so anyone could sign tokens for this instance. ' +
            'Ignoring it and using the secret stored in the meta DB. On the first start, everyone is signed out and OAuth grants are revoked. ' +
            'API tokens and MCP tokens keep working: review them for any created by someone else. ' +
            'Remove NC_AUTH_JWT_SECRET to keep the stored secret (setting a new value signs everyone out again).',
        );
        this.config.auth.jwt.secret = undefined;
        await this.endSessionsOfPublishedSecret();
      }
      if (!this.config.auth.jwt.secret) {
        const storedSecret = async (): Promise<string | undefined> =>
          (
            await this._ncMeta
              .knex(MetaTable.STORE)
              .where({ key: 'nc_auth_jwt_secret' })
              .orderBy('id', 'asc')
              .first()
          )?.value;
        let secret = await storedSecret();
        if (!secret) {
          await this._ncMeta.metaInsert2(
            RootScopes.ROOT,
            RootScopes.ROOT,
            MetaTable.STORE,
            {
              key: 'nc_auth_jwt_secret',
              value: uuidv4(),
            },
            true,
          );
          // Replicas starting together may each insert one; all use the first.
          secret = await storedSecret();
        }
        this.config.auth.jwt.secret = secret;
      }

      this.config.auth.jwt.options = this.config.auth.jwt.options || {};
      if (!this.config.auth.jwt.options?.expiresIn) {
        this.config.auth.jwt.options.expiresIn =
          process.env.NC_JWT_EXPIRES_IN ?? '10h';
      }
    }
    let serverId = (
      await this._ncMeta.metaGet(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.STORE,
        {
          key: 'nc_server_id',
        },
      )
    )?.value;
    if (!serverId) {
      await this._ncMeta.metaInsert2(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.STORE,
        {
          key: 'nc_server_id',
          value: (serverId = T.id),
        },
        true,
      );
    }
    process.env.NC_SERVER_UUID = serverId;
  }

  protected static initCustomLogger(_nestApp: INestApplication<any>) {
    // setup custom logger for nestjs if needed
  }

  public static async prepareAuditService() {}

  public static async prepareChatMessagesService() {}

  public static async prepareDocsContentService() {}

  public static async prepareOperationLogsService() {}

  public static async getAppSettings(refresh = false): Promise<AppSettings> {
    // Force refresh or first load
    if (refresh || !this._appSettings) {
      await this.loadAppSettings();
    }

    return { ...this._appSettings };
  }

  private static async loadAppSettings(): Promise<void> {
    try {
      const storeData = await Store.get(NC_APP_SETTINGS, false, this._ncMeta);

      if (storeData?.value) {
        this._appSettings = {
          ...getDefaultAppSettings(),
          ...JSON.parse(storeData.value),
        };
      } else {
        this._appSettings = getDefaultAppSettings();
      }
    } catch (error) {
      // Log error but don't fail - use defaults
      console.error('Failed to load app settings, using defaults:', error);
      this._appSettings = getDefaultAppSettings();
    }
  }

  public static async updateAppSettings(
    settings: Partial<AppSettings>,
  ): Promise<AppSettings> {
    // Persist only admin-set values; defaults (incl. env overrides) stay unstored.
    const stored = await Store.get(NC_APP_SETTINGS, false, this._ncMeta);
    const persisted = {
      ...(stored?.value ? JSON.parse(stored.value) : {}),
      ...settings,
    };

    await Store.saveOrUpdate(
      {
        key: NC_APP_SETTINGS,
        value: JSON.stringify(persisted),
      },
      this._ncMeta,
    );

    const newSettings: AppSettings = {
      ...getDefaultAppSettings(),
      ...persisted,
    };
    this._appSettings = newSettings;

    return { ...newSettings };
  }

  public static resetAppSettingsCache(): void {
    this._appSettings = null;
  }
}
