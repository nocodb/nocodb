import { promisify } from 'util';
import { Injectable, Logger } from '@nestjs/common';
import { customAlphabet } from 'nanoid';
import {
  AppEvents,
  BaseVersion,
  dataSourceClientOf,
  EventType,
  extractRolesObj,
  IntegrationsType,
  isDataSourceIntegration,
  NcBaseError,
  OrgUserRoles,
  SqlUiFactory,
  validateEntityName,
} from 'nocodb-sdk';
import type {
  BaseReqType,
  NcApiVersion,
  ProjectReqType,
  ProjectUpdateReqType,
  UserType,
} from 'nocodb-sdk';
import type { Request } from 'express';
import type { NcContext, NcRequest } from '~/interface/config';
import { getDOMPurify } from '~/helpers/domPurify';
import { pickBasePrefix } from '~/helpers/basePrefix';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { populateMeta, validatePayload } from '~/helpers';
import { NcError } from '~/helpers/catchError';
import { extractPropsAndSanitize } from '~/helpers/extractProps';
import { getIntegrationForSource } from '~/helpers/integrationAccess';
import { validateAndNormalizeSqliteConfig } from '~/helpers/validateSqliteFilename';
import { assertSqliteConnectionAllowed } from '~/helpers/sqliteConnectionTestAccess';
import { parseConfigPayload } from '~/helpers/configPayload';
import { validateDbConnectionTargets } from '~/helpers/validateDbConnectionHost';
import { sanitizeBase } from '~/helpers/sanitizeBase';
import syncMigration from '~/helpers/syncMigration';
import { Base, BaseUser, Integration, IntegrationLink } from '~/models';
import Noco from '~/Noco';
import { getToolDir } from '~/utils/nc-config';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { MetaService } from '~/meta/meta.service';
import { MetaTable, RootScopes } from '~/utils/globals';
import { TablesService } from '~/services/tables.service';
import { stringifyMetaProp } from '~/utils/modelUtils';
import NocoSocket from '~/socket/NocoSocket';
import { applyUserBaseOrder } from '~/helpers/baseUserOrder';

@Injectable()
export class BasesService {
  protected logger = new Logger(BasesService.name);

  constructor(
    protected readonly appHooksService: AppHooksService,
    protected metaService: MetaService,
    protected tablesService: TablesService,
  ) {}

  async baseList(
    context: NcContext,
    param: {
      user: { id: string; roles?: string | Record<string, boolean> };
      query?: any;
      req?: NcRequest;
    },
  ) {
    // Pass workspaceId even for super admin: EE's Base.list override returns
    // [] when called without one (cloud safety — see ee/models/Base.ts), so
    // unlicensed on-prem (which falls back here via @EEOnly) would get an
    // empty list. In true CE there is only one workspace, so filtering by
    // it is equivalent to listing all.
    const bases = extractRolesObj(param.user?.roles)[OrgUserRoles.SUPER_ADMIN]
      ? await Base.list(Noco.ncDefaultWorkspaceId)
      : await BaseUser.getProjectsList(param.user.id, {
          ...param.query,
          workspaceId: Noco.ncDefaultWorkspaceId,
        });

    // `getProjectsList` selects `nc_bases.*`, so the row carries `password`
    // (a legacy stored value — no shared-base password feature exists). Strip it
    // here too, not just on baseGet.
    return applyUserBaseOrder(
      param.user?.id,
      bases.map((base) => sanitizeBase(base)),
    );
  }

  async getProject(context: NcContext, param: { baseId: string }) {
    const base = await Base.get(context, param.baseId);
    return base;
  }

  async getProjectWithInfo(
    context: NcContext,
    param: { baseId: string; includeConfig?: boolean },
  ) {
    const { includeConfig = true } = param;
    const base = await Base.getWithInfo(context, param.baseId, includeConfig);
    return base;
  }

  sanitizeProject(base: any) {
    // Returns a NEW object — callers must use the return value.
    return sanitizeBase(base);
  }

  async baseUpdate(
    context: NcContext,
    param: {
      baseId: string;
      base: ProjectUpdateReqType;
      user: UserType;
      req: NcRequest;
      apiVersion?: NcApiVersion;
    },
  ) {
    validatePayload(
      'swagger.json#/components/schemas/ProjectUpdateReq',
      param.base,
      false,
      { api_version: param.apiVersion },
    );

    const base = await Base.getWithInfo(context, param.baseId);

    // stringify meta prop then only we can make the sanitize function work
    if ('meta' in param.base) {
      param.base.meta = stringifyMetaProp(param.base);
    }

    const data: Partial<Base> = extractPropsAndSanitize(param?.base as Base, [
      'title',
      'meta',
      'color',
      'status',
      'order',
      'description',
      'default_role',
      'version',
    ]);
    if (data.title) {
      const nameValidation = validateEntityName(data.title, 'Project name');
      if (!nameValidation.valid) {
        NcError.badRequest(nameValidation.error);
      }
    }

    await this.validateProjectTitle(context, data, base);

    if (data?.order !== undefined) {
      data.order = !isNaN(+data.order) ? +data.order : 0;
    }

    const result = await Base.update(context, param.baseId, data);

    this.appHooksService.emit(AppEvents.PROJECT_UPDATE, {
      base: {
        ...base,
        ...data,
      },
      updateObj: data,
      oldBaseObj: base,
      user: param.user,
      req: param.req,
      context,
    });

    // each member keeps their own order, so the shared one must not overwrite it
    const { order: _order, ...broadcast } = sanitizeBase({
      ...base,
      ...data,
    });

    NocoSocket.broadcastEventToBaseUsers(
      context,
      {
        event: EventType.USER_EVENT,
        payload: {
          action: 'base_update',
          payload: broadcast,
        },
      },
      context.socket_id,
    );

    return result;
  }

  protected async validateProjectTitle(
    context: NcContext,
    data: Partial<Base>,
    base: Base,
  ) {
    if (
      data?.title &&
      base.title !== data.title &&
      (await Base.getByTitle(
        {
          workspace_id: RootScopes.BASE,
          base_id: RootScopes.BASE,
        },
        data.title,
      ))
    ) {
      NcError.badRequest('Base title already in use');
    }
  }

  async baseSoftDelete(
    context: NcContext,
    param: { baseId: any; user: UserType; req: NcRequest },
    ncMeta = Noco.ncMeta,
  ) {
    const base = await Base.getWithInfo(
      context,
      param.baseId,
      undefined,
      ncMeta,
    );

    if (!base) {
      NcError.baseNotFound(param.baseId);
    }

    // Read before the delete: the base's members can't be listed afterwards.
    let baseUsers: { id?: string }[] = [];
    try {
      baseUsers = await BaseUser.getUsersList(
        context,
        { base_id: base.id },
        ncMeta,
      );
    } catch (e) {
      this.logger.error(e.message, e.stack);
    }

    const transaction = await ncMeta.startTransaction();

    try {
      await IntegrationLink.deleteByBase(context, param.baseId, transaction);
      await Base.softDelete(context, param.baseId, transaction);

      await transaction.commit();
      await Base.clearCache(context, param.baseId);
    } catch (e) {
      await transaction.rollback();
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      this.logger.error('Error deleting base', e);
      NcError.get(context).internalServerError('Failed to delete base');
    }

    this.appHooksService.emit(AppEvents.PROJECT_DELETE, {
      base,
      user: param.user,
      req: param.req,
      context,
    });

    for (const user of baseUsers) {
      NocoSocket.broadcastEventToUser(
        user.id,
        {
          event: EventType.USER_EVENT,
          payload: {
            action: 'base_user_remove',
            payload: { base_id: base.id, fk_user_id: user.id },
            baseId: base.id,
            workspaceId: context.workspace_id,
          },
        },
        context.socket_id,
      );
    }

    return true;
  }

  async baseCreate(
    param: {
      base: ProjectReqType & { version?: BaseVersion };
      user: any;
      req: any;
      apiVersion?: NcApiVersion;
    },
    ncMeta = Noco.ncMeta,
  ) {
    validatePayload(
      'swagger.json#/components/schemas/ProjectReq',
      param.base,
      false,
      {
        api_version: param?.apiVersion,
      },
    );

    const baseId = await this.metaService.genNanoid(MetaTable.PROJECT);

    const baseBody: ProjectReqType & Record<string, any> = param.base;
    baseBody.id = baseId;

    if (!baseBody.external) {
      baseBody.is_meta = true;
      const dataConfig = await Noco.getConfig()?.meta?.db;

      if (
        dataConfig?.client === 'pg' &&
        process.env.NC_DISABLE_PG_DATA_REFLECTION !== 'true'
      ) {
        baseBody.prefix = '';
        baseBody.sources = [
          {
            type: 'pg',
            is_local: true,
            is_meta: false,
            config: {
              schema: baseId,
            },
            inflection_column: 'camelize',
            inflection_table: 'camelize',
          },
        ];
      } else if (
        dataConfig?.client === 'sqlite3' &&
        process.env.NC_MINIMAL_DBS === 'true'
      ) {
        // if env variable NC_MINIMAL_DBS is set, then create a SQLite file/connection for each base
        // each file will be named as nc_<random_id>.db
        const fs = require('fs');
        const toolDir = getToolDir();
        const nanoidv2 = customAlphabet(
          '1234567890abcdefghijklmnopqrstuvwxyz',
          14,
        );
        if (!(await promisify(fs.exists)(`${toolDir}/nc_minimal_dbs`))) {
          await promisify(fs.mkdir)(`${toolDir}/nc_minimal_dbs`);
        }
        const dbId = nanoidv2();
        const baseTitle = getDOMPurify().sanitize(baseBody.title);
        // Restrict path component to safe characters so a title cannot
        // escape the nc_minimal_dbs/ directory via traversal sequences.
        const filenameSlug =
          baseTitle.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'db';
        baseBody.prefix = '';
        baseBody.sources = [
          {
            type: 'sqlite3',
            is_meta: false,
            is_local: true,
            config: {
              client: 'sqlite3',
              connection: {
                client: 'sqlite3',
                database: baseTitle,
                connection: {
                  filename: `${toolDir}/nc_minimal_dbs/${filenameSlug}_${dbId}.db`,
                },
              },
            },
            inflection_column: 'camelize',
            inflection_table: 'camelize',
          },
        ];
      } else {
        // Use `getDataConfig()` (not `meta?.db` directly) so the source's
        // `type` reflects the DATA DB's client when the data DB diverges
        // from the meta DB. In EE, `getDataConfig` reads `NC_DATA_DB_JSON`
        // / `NC_DATA_DB` first — without this, an is_meta source on a
        // PG-meta + MSSQL-data deployment would persist `type='pg'` and
        // downstream dispatchers (`getSingleQueryReadFn`,
        // `DataOptService.read`) would route to the wrong dialect path.
        const db = await NcConnectionMgrv2.getDataConfig();
        // These tables share the data DB with every other base's, told apart by the prefix.
        baseBody.prefix = await pickBasePrefix(Noco.ncMeta.knex);
        baseBody.sources = [
          {
            type: db?.client as BaseReqType['type'],
            config: null,
            is_meta: true,
            inflection_column: 'camelize',
            inflection_table: 'camelize',
          },
        ];
      }
    } else {
      if (process.env.NC_CONNECT_TO_EXTERNAL_DB_DISABLED) {
        NcError.badRequest('Connecting to external db is disabled');
      }

      for (const source of baseBody.sources || []) {
        // Server-owned: they point the source at NocoDB's own database.
        delete source.is_meta;
        delete source.is_local;
        source.config = parseConfigPayload(
          { api_version: param.apiVersion },
          source.config,
        );
        validateAndNormalizeSqliteConfig(
          source.config,
          source.config?.client ?? source.type,
        );
        if (!source.fk_integration_id) {
          assertSqliteConnectionAllowed(
            { api_version: param.apiVersion },
            source.config,
            source.type,
          );
          await validateDbConnectionTargets(source.config);
          const integration = await Integration.createIntegration(
            {
              title: source.alias || baseBody.title,
              type: IntegrationsType.Database,
              sub_type: source.config?.client,
              is_private: !!param.req.user?.id,
              config: source.config,
              workspaceId: param.req?.ncWorkspaceId,
              created_by: param.req.user?.id,
            },
            ncMeta,
          );

          source.fk_integration_id = integration.id;
          source.config = {
            client: baseBody.config?.client,
          };
        } else {
          const integration = await getIntegrationForSource(
            {
              workspace_id:
                baseBody.fk_workspace_id ?? Noco.ncDefaultWorkspaceId,
              api_version: param.apiVersion,
            },
            source.fk_integration_id,
            param.req.user?.id,
            null,
          );
          if (!isDataSourceIntegration(integration) || !integration.sub_type) {
            NcError.get({ api_version: param.apiVersion }).badRequest(
              'Integration type should be Database',
            );
          }
          source.type = dataSourceClientOf(integration) as typeof source.type;
          assertSqliteConnectionAllowed(
            { api_version: param.apiVersion },
            integration.getConfig(),
            integration.sub_type,
          );
        }
      }
      baseBody.is_meta = false;
    }

    const nameValidation = validateEntityName(baseBody?.title, 'Project name');
    if (!nameValidation.valid) {
      NcError.badRequest(nameValidation.error);
    }

    baseBody.title = getDOMPurify().sanitize(baseBody.title);
    baseBody.slug = baseBody.title;
    // TODO: set default version to V3 after beta of v3 is over
    baseBody.version = param.base.version || BaseVersion.V2;

    // Ensure workspace context: in unlicensed on-prem (EE build), @EEOnly()
    // falls back to this CE code, but the EE Base model needs fk_workspace_id.
    if (!baseBody.fk_workspace_id && Noco.ncDefaultWorkspaceId) {
      baseBody.fk_workspace_id = Noco.ncDefaultWorkspaceId;
    }

    const base = await Base.createProject(baseBody, ncMeta);

    const context = {
      workspace_id: base.fk_workspace_id,
      base_id: base.id,
    };

    // The base row is already committed, so anything that fails from here on
    // leaves it orphaned — unreachable (no owner) but still counted and listed.
    try {
      // TODO: create n:m instances here
      await BaseUser.insert(
        context,
        {
          fk_user_id: (param as any).user.id,
          base_id: base.id,
          roles: 'owner',
        },
        ncMeta,
      );

      await syncMigration(base);

      // populate metadata if existing table
      for (const source of await base.getSources(undefined, ncMeta)) {
        if (process.env.NC_CLOUD !== 'true' && !base.is_meta) {
          const info = await populateMeta(context, {
            source,
            base,
            user: param.user,
          });

          this.appHooksService.emit(AppEvents.APIS_CREATED, {
            info,
            req: param.req,
            context,
          });

          source.config = undefined;
        }
      }
    } catch (e) {
      try {
        await Base.delete(context, base.id, ncMeta);
      } catch (cleanupError) {
        this.logger.error(cleanupError.message, cleanupError.stack);
      }
      throw e;
    }

    this.appHooksService.emit(AppEvents.PROJECT_CREATE, {
      base,
      user: param.user,
      xcdb: !baseBody.external,
      req: param.req,
      context,
    });

    NocoSocket.broadcastEventToBaseUsers(
      context,
      {
        event: EventType.USER_EVENT,
        payload: {
          action: 'base_user_add',
          payload: { base: sanitizeBase(base) },
        },
      },
      param.req?.ncSocketId,
    );

    return base;
  }

  async createDefaultBase(
    param: { user: UserType; req: Request },
    ncMeta = Noco.ncMeta,
  ) {
    const base = await this.baseCreate(
      {
        base: {
          title: 'Getting Started',
          type: 'database',
        } as any,
        user: param.user,
        req: param.req,
      },
      ncMeta,
    );

    const context = {
      workspace_id: base.fk_workspace_id,
      base_id: base.id,
    };

    const sqlUI = SqlUiFactory.create({ client: base.sources[0].type });
    const columns = sqlUI?.getNewTableColumns() as any;

    const table = await this.tablesService.tableCreate(context, {
      baseId: base.id,
      sourceId: base.sources[0].id,
      table: {
        title: 'Features',
        table_name: 'Features',
        columns,
      },
      user: param.user,
      req: param.req,
    });

    (base as any).tables = [table];

    return base;
  }
}
