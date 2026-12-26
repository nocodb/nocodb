import { Injectable, Logger } from '@nestjs/common';
import { AppEvents, ClientType, IntegrationsType } from 'nocodb-sdk';
import type { IntegrationReqType } from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { validatePayload } from '~/helpers';
import { Base, Integration, IntegrationLink, Source } from '~/models';
import { NcBaseError, NcError } from '~/helpers/catchError';
import { CacheScope, MetaTable, RootScopes } from '~/utils/globals';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { SourcesService } from '~/services/sources.service';
import { generateUniqueName } from '~/helpers/exportImportHelpers';
import { validateAndNormalizeSqliteConfig } from '~/helpers/validateSqliteFilename';
import { assertSqliteConnectionAllowed } from '~/helpers/sqliteConnectionTestAccess';
import {
  validateChangedDbConnectionTargets,
  validateDbConnectionTargets,
} from '~/helpers/validateDbConnectionHost';
import {
  getIntegrationForUse,
  isPrivateIntegrationForbidden,
} from '~/helpers/integrationAccess';
import { parseConfigPayload } from '~/helpers/configPayload';

@Injectable()
export class IntegrationsService {
  protected logger = new Logger(IntegrationsService.name);
  constructor(
    protected readonly appHooksService: AppHooksService,
    protected readonly sourcesService: SourcesService,
  ) {}

  async integrationGetWithConfig(
    context: NcContext,
    param: { integrationId: any; includeSources?: boolean; req?: NcRequest },
  ) {
    const integration = await Integration.get(context, param.integrationId);

    // A private integration is readable by its creator only, as for writes.
    this.assertIntegrationWritable(
      context,
      integration,
      param.integrationId,
      param.req,
    );

    integration.config = await integration.getConnectionConfig();

    if (param.includeSources) {
      integration.sources = await Source.listByIntegration(
        context,
        param.integrationId,
      );
    }

    return integration;
  }

  async integrationUpdate(
    context: NcContext,
    param: {
      integrationId: string;
      integration: IntegrationReqType;
      req: NcRequest;
    },
  ) {
    validatePayload(
      'swagger.json#/components/schemas/IntegrationReq',
      param.integration,
    );
    const oldIntegration = await Integration.get(context, param.integrationId);

    this.assertIntegrationWritable(
      context,
      oldIntegration,
      param.integrationId,
      param.req,
    );

    const integrationBody = param.integration;
    integrationBody.config = parseConfigPayload(
      context,
      integrationBody.config,
    );
    integrationBody.title = integrationBody.title?.trim();

    validateAndNormalizeSqliteConfig(
      integrationBody?.config,
      integrationBody?.sub_type ?? oldIntegration?.sub_type,
    );
    assertSqliteConnectionAllowed(
      context,
      integrationBody?.config,
      integrationBody?.sub_type ?? oldIntegration?.sub_type,
      { config: oldIntegration.getConfig(), subType: oldIntegration.sub_type },
    );
    if (
      (integrationBody?.type ?? oldIntegration.type) ===
        IntegrationsType.Database &&
      integrationBody?.config
    ) {
      await validateChangedDbConnectionTargets(
        integrationBody.config,
        oldIntegration.getConfig(),
      );
    }

    const integration = await Integration.updateIntegration(
      context,
      param.integrationId,
      {
        ...integrationBody,
        id: param.integrationId,
      },
    );

    // update the cache for the sources which are using this integration
    await this.updateIntegrationSourceConfig({ integration });

    integration.config = undefined;

    this.appHooksService.emit(AppEvents.INTEGRATION_UPDATE, {
      integration,
      req: param.req,
      user: param.req?.user,
      oldIntegration,
      context: {
        ...context,
        base_id: null,
      },
    });

    return integration;
  }

  async integrationList(param: {
    req: NcRequest;
    includeDatabaseInfo: boolean;
    type?: IntegrationsType;
    limit?: number;
    offset?: number;
    query?: string;
  }) {
    return await Integration.list({
      userId: param.req.user?.id,
      includeDatabaseInfo: param.includeDatabaseInfo,
      type: param.type,
      includeSourceCount: true,
      query: param.query,
    });
  }

  async integrationDelete(
    context: Omit<NcContext, 'base_id'>,
    param: { integrationId: string; req: any; force: boolean },
  ) {
    const ncMeta = await Noco.ncMeta.startTransaction();
    try {
      const integration = await Integration.get(
        context,
        param.integrationId,
        true,
        ncMeta,
      );

      this.assertIntegrationWritable(
        context,
        integration,
        param.integrationId,
        param.req,
      );

      // get linked sources
      const sourceListQb = ncMeta
        .knex(MetaTable.SOURCES)
        .where({
          fk_integration_id: integration.id,
        })
        .where((qb) => {
          qb.where('deleted', false).orWhere('deleted', null);
        });

      if (integration.fk_workspace_id) {
        sourceListQb.where('fk_workspace_id', integration.fk_workspace_id);
      }

      const sources: Pick<Source, 'id' | 'base_id'>[] =
        await sourceListQb.select('id', 'base_id');

      if (sources.length > 0 && !param.force) {
        const bases = await Promise.all(
          sources.map(async (source) => {
            return Base.get(
              {
                workspace_id: integration.fk_workspace_id,
                base_id: source.base_id,
              },
              source.base_id,
              ncMeta,
            );
          }),
        );

        NcError.get(context).integrationLinkedWithMultiple(bases, sources);
      }

      // Delete integration links
      await IntegrationLink.deleteByIntegration(
        { ...context, base_id: null },
        param.integrationId,
        ncMeta,
      );

      await integration.delete(ncMeta);
      await ncMeta.commit();

      // After commit: the audit hook writes on its own connection.
      this.appHooksService.emit(AppEvents.INTEGRATION_DELETE, {
        integration,
        req: param.req,
        user: param.req?.user,
        context: {
          ...context,
          base_id: null,
        },
      });
    } catch (e) {
      await ncMeta.rollback(e);
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      this.logger.error('Error deleting integeration', e);
      NcError.get(context).internalServerError('Error deleting integeration');
    }

    return true;
  }

  async integrationSoftDelete(
    context: Omit<NcContext, 'base_id'>,
    param: { integrationId: string; req: any },
  ) {
    try {
      const integration = await Integration.get(context, param.integrationId);
      this.assertIntegrationWritable(
        context,
        integration,
        param.integrationId,
        param.req,
      );

      const ncMeta = await Noco.ncMeta.startTransaction();
      try {
        // get linked sources
        const sourceListQb = ncMeta
          .knex(MetaTable.SOURCES)
          .where({
            fk_integration_id: integration.id,
          })
          .where((qb) => {
            qb.where('deleted', false).orWhere('deleted', null);
          });

        if (integration.fk_workspace_id) {
          sourceListQb.where('fk_workspace_id', integration.fk_workspace_id);
        }

        const sources: Pick<Source, 'id' | 'base_id'>[] =
          await sourceListQb.select('id', 'base_id');

        for (const source of sources) {
          await this.sourcesService.baseSoftDelete(
            {
              workspace_id: integration.fk_workspace_id,
              base_id: source.base_id,
            },
            {
              sourceId: source.id,
            },
            ncMeta,
          );
        }

        // Delete integration links
        await IntegrationLink.deleteByIntegration(
          { ...context, base_id: null },
          param.integrationId,
          ncMeta,
        );

        await integration.softDelete(ncMeta);
        this.appHooksService.emit(AppEvents.INTEGRATION_DELETE, {
          integration,
          req: param.req,
          user: param.req?.user,
        });

        await ncMeta.commit();
      } catch (e) {
        await ncMeta.rollback(e);
        if (e instanceof NcError || e instanceof NcBaseError) throw e;
        this.logger.error('Error  deleting integeration', e);
        NcError.get(context).internalServerError('Error deleting integeration');
      }
    } catch (e) {
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      this.logger.error('Error  deleting integeration', e);
      NcError.get(context).internalServerError('Error deleting integeration');
    }

    return true;
  }

  async integrationCreate(
    context: NcContext,
    param: {
      workspaceId?: string;
      integration: IntegrationReqType;
      logger?: (message: string) => void;
      req: any;
    },
    ncMeta = Noco.ncMeta,
  ) {
    validatePayload(
      'swagger.json#/components/schemas/IntegrationReq',
      param.integration,
    );

    let integrationBody;

    if (param.integration.copy_from_id) {
      integrationBody = await Integration.get(
        context,
        param.integration.copy_from_id,
        false,
        ncMeta,
      );

      if (!integrationBody?.id) {
        NcError.get(context).integrationNotFound(
          param.integration.copy_from_id,
        );
      }

      // A private integration's decrypted config may only be cloned by its
      // owner.
      if (
        isPrivateIntegrationForbidden(
          integrationBody.is_private,
          integrationBody.created_by,
          param.req.user?.id,
        )
      ) {
        NcError.get(context).integrationNotFound(
          param.integration.copy_from_id,
        );
      }

      // A restricted integration carries a base-isolation boundary; its
      // decrypted credentials may be cloned only by its creator. Workspace
      // admins reassign a restricted integration to bases via
      // integrationUpdateLinkedBases, not by cloning someone else's. This gates
      // both the workspace-scoped route and base-scoped createFromBase.
      if (
        integrationBody.is_restricted &&
        integrationBody.created_by !== param.req.user?.id
      ) {
        NcError.get(context).insufficientPrivilege(
          'This integration is restricted to specific bases. Ask its creator or a workspace admin to make it available.',
        );
      }

      integrationBody.config = await integrationBody.getConnectionConfig();

      // The copy inherits the source row's fields, so an explicit flag from the
      // request (e.g. base-scoped create forcing is_restricted:true) would be
      // lost — carry it over so a base Creator's clone can't become
      // workspace-wide by copying an unrestricted source.
      if (param.integration.is_restricted !== undefined) {
        integrationBody.is_restricted = param.integration.is_restricted;
      }
    } else {
      integrationBody = param.integration;
      integrationBody.config = parseConfigPayload(
        context,
        integrationBody.config,
      );
    }
    param.logger?.('Creating the integration');
    integrationBody.title = integrationBody.title?.trim();
    assertSqliteConnectionAllowed(
      context,
      integrationBody.config,
      integrationBody.sub_type,
    );
    validateAndNormalizeSqliteConfig(
      integrationBody.config,
      integrationBody.sub_type,
    );
    if (integrationBody.type === IntegrationsType.Database) {
      await validateDbConnectionTargets(integrationBody.config);
    }
    // for SQLite check for existing integration which refers to the same file
    if (integrationBody.sub_type === 'sqlite3') {
      // get all integrations of type sqlite3
      const integrations = await Integration.list(
        {
          userId: param.req.user?.id,
          includeDatabaseInfo: true,
          type: IntegrationsType.Database,
          sub_type: ClientType.SQLITE,
          includeSourceCount: false,
          query: '',
        },
        ncMeta,
      );

      if (integrations.list && integrations.list.length > 0) {
        for (const integration of integrations.list) {
          const config = integration.config as any;
          if (
            (config?.connection?.filename ||
              config?.connection?.connection?.filename) ===
            (integrationBody.config?.connection?.filename ||
              integrationBody.config?.connection?.connection?.filename)
          ) {
            NcError.get(context).badRequest(
              'Integration with same file already exists',
            );
          }
        }
      }
    }

    let uniqueTitle = '';

    if (param.integration.copy_from_id) {
      const integrations =
        (
          await Integration.list(
            {
              userId: param.req.user?.id,
              includeSourceCount: false,
              query: '',
            },
            ncMeta,
          )
        ).list || [];

      uniqueTitle = generateUniqueName(
        `${integrationBody.title} copy`,
        integrations.map((p) => p.title),
      );
    }

    const integration = await Integration.createIntegration(
      {
        ...integrationBody,
        ...(param.integration.copy_from_id ? { title: uniqueTitle } : {}),
        workspaceId: context.workspace_id,
        created_by: param.req.user.id,
      },
      ncMeta,
    );

    integration.config = undefined;

    this.appHooksService.emit(AppEvents.INTEGRATION_CREATE, {
      integration,
      req: param.req,
      user: param.req?.user,
      context: {
        ...context,
        base_id: null,
      },
    });

    return integration;
  }

  async integrationStore(
    context: NcContext,
    integration: Integration,
    payload?:
      | {
          op: 'list';
          limit: number;
          offset: number;
        }
      | {
          op: 'get';
        }
      | {
          op: 'sum';
          fields: string[];
        },
  ) {
    if (payload.op === 'list') {
      return await integration.storeList(
        context,
        payload.limit,
        payload.offset,
      );
    } else if (payload.op === 'sum') {
      return await integration.storeSum(context, payload.fields);
    } else if (payload.op === 'get') {
      return await integration.storeGetLatest(context);
    }
  }

  // function to update all the integration source config which are using this integration
  // we are overwriting the source config with the new integration config excluding database name and schema name
  protected async updateIntegrationSourceConfig(
    {
      integration,
    }: {
      integration: Integration;
    },
    ncMeta = Noco.ncMeta,
  ) {
    // get all the bases which are using this integration
    const sources = await ncMeta.metaList2(
      integration.fk_workspace_id,
      RootScopes.WORKSPACE,
      MetaTable.SOURCES,
      {
        condition: {
          fk_integration_id: integration.id,
        },
        xcCondition: {
          _or: [
            {
              deleted: {
                eq: false,
              },
            },
            {
              deleted: {
                eq: null,
              },
            },
          ],
        },
      },
    );

    // iterate and update the cache for the sources
    for (const sourceObj of sources) {
      const source = new Source(sourceObj);

      // update the cache with the new config(encrypted)
      await NocoCache.update(
        {
          workspace_id: source.fk_workspace_id,
          base_id: source.base_id,
        },
        `${CacheScope.SOURCE}:${source.id}`,
        {
          integration_config: integration.config,
        },
      );

      // Destroy local connection + bump Redis version for cross-server invalidation
      await NcConnectionMgrv2.resetSource(source);
    }
  }

  public async callIntegrationEndpoint(
    context: NcContext,
    params: {
      integrationId: string;
      endpoint: string;
      payload?: any;
      userId?: string;
    },
  ) {
    const integration = await getIntegrationForUse(
      context,
      params.integrationId,
      params.userId,
    );

    await this.bindIntegrationEndpointUser(context, integration, params.userId);

    const integrationMeta = integration.getIntegrationMeta();

    const wrapper = await integration.getIntegrationWrapper();

    if (!integrationMeta || !wrapper) {
      NcError.get(context).badRequest('Invalid integration');
    }

    if (
      !integrationMeta.expose?.includes(params.endpoint) ||
      !(params.endpoint in wrapper) ||
      typeof wrapper[params.endpoint] !== 'function'
    ) {
      NcError.get(context).genericNotFound('Endpoint', params.endpoint);
    }

    return wrapper[params.endpoint](params.payload);
  }

  // Not-found, not forbidden: the read paths hide a private integration from
  // non-creators, so a write must not confirm the id exists.
  protected assertIntegrationWritable(
    context: Omit<NcContext, 'base_id'>,
    integration: Integration | null | undefined,
    integrationId: string,
    req: NcRequest | undefined,
  ): asserts integration is Integration {
    if (
      !integration ||
      isPrivateIntegrationForbidden(
        // `BoolType` (0/1 off SQLite/MySQL), not a plain boolean.
        !!integration.is_private,
        integration.created_by,
        req?.user?.id,
      )
    ) {
      NcError.get(context).integrationNotFound(integrationId);
    }
  }

  protected async bindIntegrationEndpointUser(
    _context: NcContext,
    _integration: Integration,
    _userId?: string,
  ): Promise<void> {
    // no-op in CE
  }
}
