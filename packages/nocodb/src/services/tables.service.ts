import { Injectable, Logger } from '@nestjs/common';
import {
  AppEvents,
  EventType,
  isCreatedOrLastModifiedByCol,
  isCreatedOrLastModifiedTimeCol,
  isLinksOrLTAR,
  isOrderCol,
  isServiceUser,
  isVirtualCol,
  MetaEventType,
  ModelTypes,
  NcBaseError,
  ProjectRoles,
  RelationTypes,
  ServiceUserType,
  SqlUiFactory,
  UITypes,
  validateFormulaAndExtractTreeWithType,
} from 'nocodb-sdk';
import type { Knex } from 'knex';
import type {
  ColumnType,
  FormulaColumnReqType,
  LookupColumnReqType,
  NcApiVersion,
  NormalColumnRequestType,
  OperationSource,
  RollupColumnReqType,
  TableReqType,
  TableType,
  UserType,
} from 'nocodb-sdk';
import type { MetaService } from '~/meta/meta.service';
import type { LinkToAnotherRecordColumn, Source, User } from '~/models';
import type { NcRequest } from '~/interface/config';
import { getDOMPurify } from '~/helpers/domPurify';
import { NcContext } from '~/interface/config';
import { ColumnsService } from '~/services/columns.service';
import { LinkPlaceholderService } from '~/services/link-placeholder.service';
import { MetaDiffsService } from '~/services/meta-diffs.service';
import {
  hasDefaultTableVisibility,
  hasTableVisibilityAccess,
  hasViewersAndUpTableVisibility,
  repopulateCreateTableSystemColumns,
} from '~/helpers/tableHelpers';
import { ColumnWebhookManagerBuilder } from '~/utils/column-webhook-manager';
import {
  Base,
  Column,
  FormulaColumn,
  LmtTrackedField,
  Model,
  ModelRoleVisibility,
  Permission,
  View,
} from '~/models';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { MetaDependencyEventHandler } from '~/services/meta-dependency/event-handler.service';
import ProjectMgrv2 from '~/db/sql-mgr/v2/ProjectMgrv2';
import { NcError } from '~/helpers/catchError';
import getColumnPropsFromUIDT from '~/helpers/getColumnPropsFromUIDT';
import getColumnUiType from '~/helpers/getColumnUiType';
import getTableNameAlias, { getColumnNameAlias } from '~/helpers/getTableName';
import {
  CUSTOM_OBJECT_SUFFIX,
  isCustomObjectName,
} from '~/helpers/customObjects';
import mapDefaultDisplayValue from '~/helpers/mapDefaultDisplayValue';
import Noco from '~/Noco';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { cleanupDeletedSearchIndex } from '~/db/search/searchIndex';
import { replaceClientModelMeta } from '~/db/search/searchIndexMeta';
import { sanitizeColumnName, validatePayload } from '~/helpers';
import { MetaTable } from '~/utils/globals';
import NocoSocket from '~/socket/NocoSocket';
import { validateUniqueConstraint } from '~/helpers/uniqueConstraintHelpers';
import {
  getIdentifierLength,
  getIdentifierLengthUnit,
  truncateIdentifier,
} from '~/helpers/identifierLength';
import { OperationName } from '~/command-registry/op-names';
import { TraceCommand } from '~/decorators/trace-command.decorator';
import { isReplay } from '~/helpers/replayScope';
import { reportXssInDefault, reportXssInNames } from '~/helpers/xssSignals';
import {
  canManageViewShare,
  tableForBroadcast,
  viewWithoutShareSecrets,
} from '~/helpers/publicViewSecrets';
import { getRelatedModelMap } from '~/utils/getRelatedModelMap';

@Injectable()
export class TablesService {
  protected logger = new Logger(TablesService.name);

  constructor(
    protected readonly metaDiffService: MetaDiffsService,
    protected readonly appHooksService: AppHooksService,
    protected readonly columnsService: ColumnsService,
    protected readonly linkPlaceholderService: LinkPlaceholderService,
    protected readonly metaDependencyEventHandler: MetaDependencyEventHandler,
  ) {}

  async tableUpdate(
    context: NcContext,
    param: {
      tableId: any;
      table: Partial<TableReqType> & { base_id?: string };
      baseId?: string;
      user: UserType;
      req: NcRequest;
    },
  ) {
    if (context.schema_locked) {
      NcError.get(context).schemaLocked();
    }

    const model = await Model.get(context, param.tableId);

    reportXssInNames(
      'table_name',
      [param.table.table_name, param.table.title].filter(
        (name) => name !== model?.table_name && name !== model?.title,
      ),
      { table_id: param.tableId },
    );

    const base = await Base.getWithInfo(
      context,
      param.table.base_id || model.base_id,
    );
    const source = base.sources.find((b) => b.id === model.source_id);

    if (model.base_id !== base.id) {
      NcError.get(context).invalidRequestBody('Model does not belong to base');
    }

    // if meta/description present update and return
    // todo: allow user to update meta  and other prop in single api call
    if ('meta' in param.table || 'description' in param.table) {
      const description =
        'description' in param.table
          ? { description: param.table.description }
          : undefined;
      // A compare-and-swap that keeps the stored search keys: an index
      // write in between is neither lost nor overwritten. Writes the
      // description with it, or throws having saved neither.
      if ('meta' in param.table) {
        await replaceClientModelMeta(
          context,
          param.tableId,
          param.table.meta,
          description,
        );
      } else {
        await Model.updateMeta(context, param.tableId, description);
      }

      this.appHooksService.emit(AppEvents.TABLE_UPDATE, {
        table: param.table,
        prevTable: model,
        req: param.req,
        context,
      });

      const table = await Model.getWithInfo(context, {
        id: model.id,
      });

      NocoSocket.broadcastEvent(
        context,
        {
          event: EventType.META_EVENT,
          payload: {
            action: 'table_update',
            payload: tableForBroadcast(table),
          },
        },
        context.socket_id,
      );

      return true;
    }

    // allow user to only update meta json data when source is restricted changes to schema
    if (source?.is_schema_readonly) {
      NcError.get(context).sourceMetaReadOnly(source.alias);
    }

    if (!param.table.table_name) {
      NcError.get(context).invalidRequestBody(
        'Missing table name `table_name` property in request body',
      );
    }

    if (source.type === 'databricks') {
      param.table.table_name = param.table.table_name
        .replace(/\s/g, '_')
        .toLowerCase();
    }

    if (source.isMeta(true) && base.prefix && !source.isMeta(true, 1)) {
      if (!param.table.table_name.startsWith(base.prefix)) {
        param.table.table_name = `${base.prefix}_${param.table.table_name}`;
      }
    }

    param.table.table_name = getDOMPurify().sanitize(param.table.table_name);

    // validate table name
    if (/^\s+|\s+$/.test(param.table.table_name)) {
      NcError.get(context).invalidRequestBody(
        'Leading or trailing whitespace not allowed in table names',
      );
    }
    const specialCharRegex = /[./\\]/g;
    if (specialCharRegex.test(param.table.table_name)) {
      const match = param.table.table_name.match(specialCharRegex);
      NcError.get(context).invalidRequestBody(
        'Following characters are not allowed ' +
          match.map((m) => JSON.stringify(m)).join(', '),
      );
    }

    const replaceCharRegex = /[$?]/g;
    if (replaceCharRegex.test(param.table.table_name)) {
      param.table.table_name = param.table.table_name.replace(
        replaceCharRegex,
        '_',
      );
    }

    if (
      !(await Model.checkTitleAvailable(context, {
        table_name: param.table.table_name,
        base_id: base.id,
        source_id: source.id,
        exclude_id: model.id,
      }))
    ) {
      NcError.get(context).duplicateAlias({
        type: 'table',
        alias: param.table.table_name,
        base: context.base_id,
        label: 'name',
      });
    }

    if (!param.table.title) {
      param.table.title = getTableNameAlias(
        param.table.table_name,
        base.prefix,
        source,
      );
    }

    if (
      !(await Model.checkAliasAvailable(context, {
        title: param.table.title,
        base_id: base.id,
        source_id: source.id,
        exclude_id: model.id,
      }))
    ) {
      NcError.get(context).duplicateAlias({
        type: 'table',
        alias: param.table.title,
        base: context.base_id,
      });
    }

    // The meta checks above exclude trashed rows, so they pass even when a
    // trashed table still owns this physical name — and the rename DDL then
    // fails with "table already exists". Same treatment tableCreate applies.
    // nocohub#10873
    const sqlMgr = await ProjectMgrv2.getSqlMgr(context, base);
    const sqlClient = await NcConnectionMgrv2.getSqlClient(source);

    const sqlClientType = sqlClient.knex.clientType();
    const tableNameLengthLimit = this.getTableNameLengthLimit(sqlClientType);

    if (param.table.table_name !== model.table_name) {
      param.table.table_name = await this.resolveFreePhysicalTableName(
        context,
        {
          base_id: base.id,
          source_id: source.id,
          desired: param.table.table_name,
          exclude_model_id: model.id,
          maxLength: tableNameLengthLimit,
          sqlClientType,
        },
      );
    }

    if (
      getIdentifierLength(param.table.table_name, sqlClientType) >
      tableNameLengthLimit
    ) {
      NcError.get(context).invalidRequestBody(
        this.tableNameTooLongMessage(
          param.table.table_name,
          tableNameLengthLimit,
          sqlClientType,
        ),
      );
    }

    if (param.table.table_name !== model.table_name) {
      await sqlMgr.sqlOpPlus(source, 'tableRename', {
        ...param.table,
        tn: param.table.table_name,
        tn_old: model.table_name,
        schema: source.getConfig()?.schema,
      });
    }

    await Model.updateAliasAndTableName(
      context,
      param.tableId,
      param.table.title,
      param.table.table_name,
    );
    const result = await Model.getWithInfo(context, {
      id: model.id,
    });

    this.appHooksService.emit(AppEvents.TABLE_UPDATE, {
      table: param.table,
      prevTable: model,
      req: param.req,
      context,
    });

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'table_update',
          payload: tableForBroadcast(result),
        },
      },
      context.socket_id,
    );

    return true;
  }

  // A trashed table keeps its physical DB table until permanent delete, so its
  // `table_name` stays taken even though the meta checks exclude trashed rows.
  // Returns a physical name no live or trashed table in the source holds.
  // nocohub#10873
  private async resolveFreePhysicalTableName(
    context: NcContext,
    param: {
      base_id: string;
      source_id: string;
      desired: string;
      exclude_model_id?: string;
      // The dialect's table-name limit; the suffix must fit within it.
      maxLength?: number;
      sqlClientType?: string;
    },
  ): Promise<string> {
    const models = await Model.list(context, {
      base_id: param.base_id,
      source_id: param.source_id,
      includeDeleted: true,
    });

    const taken = new Set(
      models
        .filter((m) => m.id !== param.exclude_model_id)
        .map((m) => m.table_name),
    );

    if (!taken.has(param.desired)) return param.desired;

    // Trim the base so `<base>_<n>` stays within the limit: a free 62–63 char
    // name on pg would otherwise be refused as too long. A requested name that
    // is already over the limit is left alone so the length check rejects it.
    const nameLength = (name: string) =>
      getIdentifierLength(name, param.sqlClientType);
    const maxLength =
      param.maxLength && nameLength(param.desired) <= param.maxLength
        ? param.maxLength
        : undefined;
    // `_<n>` goes before a custom-object marker so the name still ends with it.
    const marker = isCustomObjectName(param.desired)
      ? CUSTOM_OBJECT_SUFFIX
      : '';
    const stem = param.desired.slice(0, param.desired.length - marker.length);
    const candidate = (n: number) => {
      const suffix = `_${n}${marker}`;
      if (!maxLength) return `${stem}${suffix}`;
      // Cut by code point so an astral character isn't split into a lone surrogate.
      const chars = Array.from(stem);
      while (
        chars.length &&
        nameLength(chars.join('')) + nameLength(suffix) > maxLength
      ) {
        chars.pop();
      }
      return `${chars.join('')}${suffix}`;
    };

    let i = 1;
    while (taken.has(candidate(i))) i++;
    return candidate(i);
  }

  private tableNameTooLongMessage(
    name: string,
    limit: number,
    sqlClientType?: string,
  ): string {
    return `Table name exceeds ${limit} ${getIdentifierLengthUnit(
      name,
      sqlClientType,
    )}`;
  }

  // Trims a system-derived name to the limit, keeping a custom-object marker.
  private fitDerivedTableName(
    name: string,
    limit: number,
    sqlClientType: string,
  ): string {
    if (getIdentifierLength(name, sqlClientType) <= limit) return name;

    const marker = isCustomObjectName(name) ? CUSTOM_OBJECT_SUFFIX : '';
    const budget = limit - getIdentifierLength(marker, sqlClientType);
    const cut = truncateIdentifier(
      name.slice(0, name.length - marker.length),
      budget,
      sqlClientType,
    );
    // Drop a trailing `_` left by the cut: `<name>_` is what pg truncates
    // another table's `<name>_order_idx` index to.
    const stripped = cut.replace(/[\s_]+$/, '');
    return `${stripped || cut}${marker}`;
  }

  private getTableNameLengthLimit(sqlClientType: string): number {
    if (sqlClientType === 'mysql2' || sqlClientType === 'mysql') return 64;
    if (sqlClientType === 'pg') return 63;
    // 128-char identifiers, less room for the `PK_` prefix of the derived
    // constraint name: a longer table name truncates it into a collision.
    if (sqlClientType === 'mssql' || sqlClientType === 'oracledb') return 125;
    return 255;
  }

  @TraceCommand(OperationName.tableReorder)
  async reorderTable(
    context: NcContext,
    param: {
      tableId: string;
      order: any;
      // EE-only: base-level sidebar section (null = top level, undefined =
      // membership untouched). Validated in the EE service override.
      fk_base_section_id?: string | null;
      req: NcRequest;
    },
  ) {
    // Without either field updateOrder is a no-op — reject rather than emit a
    // TABLE_UPDATE (and audit row) for a write that never happened.
    if (param.order === undefined && param.fk_base_section_id === undefined) {
      NcError.get(context).invalidRequestBody(
        'Either order or fk_base_section_id is required',
      );
    }

    const model = await Model.get(context, param.tableId);

    const res = await Model.updateOrder(
      context,
      param.tableId,
      param.order,
      param.fk_base_section_id,
    );

    this.appHooksService.emit(AppEvents.TABLE_UPDATE, {
      prevTable: model as TableType,
      table: {
        ...model,
        ...(param.order !== undefined ? { order: param.order } : {}),
        ...(param.fk_base_section_id !== undefined
          ? { fk_base_section_id: param.fk_base_section_id }
          : {}),
      } as TableType,
      req: param.req,
      context,
    } as any);

    const table = await Model.getWithInfo(context, {
      id: model.id,
    });

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'table_update',
          payload: tableForBroadcast(table),
        },
      },
      context.socket_id,
    );

    return res;
  }

  async tableDelete(
    context: NcContext,
    param: {
      tableId: string;
      forceDeleteRelations?: boolean;
      forceDeleteSyncs?: boolean;
      skipLinkPlaceholder?: boolean;
      skipTrash?: boolean;
      req: NcRequest;
    },
    ncMetaParam?: MetaService,
  ) {
    if (context.schema_locked) {
      NcError.get(context).schemaLocked();
    }

    const ncMeta = ncMetaParam ?? Noco.ncMeta;
    // Source of truth for the actor — every caller passes `req`.
    const user = param.req?.user as User;

    let result;
    let placeholderRefTables: Map<string, Model>;
    let table: Model;
    try {
      table = await Model.getByIdOrName(context, { id: param.tableId }, ncMeta);

      if (!table) {
        NcError.get(context).tableNotFound(param.tableId);
      }

      if (table.synced && !param.forceDeleteSyncs) {
        NcError.get(context).invalidRequestBody(
          'Synced tables cannot be deleted',
        );
      }

      await table.getColumns(ncMeta, undefined, true, true);

      if (table.mm && !param.forceDeleteSyncs) {
        const columns = await table.getColumns(ncMeta, undefined, true, true);

        // get table names of the relation which uses the current table as junction table
        const tables = await Promise.all(
          columns
            .filter((c) => isLinksOrLTAR(c))
            .map((c) => c.colOptions.getRelatedTable()),
        );

        // get relation column names
        const relColumns = await Promise.all(
          tables.map((t) => {
            return t.getColumns().then((cols) => {
              return cols.find((c) => {
                return (
                  isLinksOrLTAR(c) &&
                  (c.colOptions as LinkToAnotherRecordColumn).type ===
                    RelationTypes.MANY_TO_MANY &&
                  (c.colOptions as LinkToAnotherRecordColumn).fk_mm_model_id ===
                    table.id
                );
              });
            });
          }),
        );

        NcError.get(context).invalidRequestBody(
          `This is a many to many table for ${tables[0]?.title} (${relColumns[0]?.title}) & ${tables[1]?.title} (${relColumns[1]?.title}). You can disable "Show M2M tables" in base settings to avoid seeing this.`,
        );
      } else if (!param.forceDeleteRelations) {
        // if table is using in custom relation as junction table then delete all the relation
        const relations = await ncMeta.metaList2(
          table.fk_workspace_id,
          table.base_id,
          MetaTable.COL_RELATIONS,
          {
            condition: {
              fk_mm_model_id: table.id,
            },
          },
        );

        let relCol: Column;
        for (const relation of relations) {
          relCol = await Column.get(
            context,
            { colId: relation.fk_column_id, includeDeleted: true },
            ncMeta,
          );
          if (relCol) break;
          this.logger.warn(
            `Relation ${relation.id} has no link column — not blocking delete of table ${table.id}`,
          );
        }

        if (relCol) {
          const relTable = await Model.get(
            context,
            relCol.fk_model_id,
            false,
            ncMeta,
          );
          NcError.tableAssociatedWithLink(table.id, {
            customMessage: `This is a many to many table for '${relTable?.title}' (${relTable?.title}), please delete the column before deleting the table.`,
          });
        }
      }

      const base = await Base.getWithInfo(context, table.base_id, true, ncMeta);
      const source = base.sources.find((b) => b.id === table.source_id);

      const relationColumns = table.columns.filter((c) => isLinksOrLTAR(c));

      const deleteRelations = source.isMeta() || param.forceDeleteRelations;

      if (relationColumns?.length && !deleteRelations) {
        const referredTables = await Promise.all(
          relationColumns.map(async (c) =>
            c
              .getColOptions<LinkToAnotherRecordColumn>(ncMeta)
              .then((opt) => opt.getRelatedTable(ncMeta))
              .then((t) => t?.title),
          ),
        );
        NcError.get(context).invalidRequestBody(
          `Table can't be deleted since Table is being referred in following tables : ${referredTables.join(
            ', ',
          )}. Delete LinkToAnotherRecord columns and try again.`,
        );
      }

      // TODO: replace this with the one that's generated by table webhook manager
      // currently this one is to prevent webhook to trigger when delete table
      const columnWebhookManager = (
        await new ColumnWebhookManagerBuilder(context, ncMeta).withModelId(
          table.id,
        )
      ).forDelete();

      placeholderRefTables = new Map<string, Model>();

      if (!param.skipLinkPlaceholder) {
        for (const c of relationColumns) {
          if (c.system && !table.mm) continue;
          try {
            const reverseCol =
              await this.linkPlaceholderService.findReverseLinkColumn(
                context,
                c.id,
                ncMeta,
              );
            // Skip self-ref: opposite column lives on the same table being deleted
            if (!reverseCol || reverseCol.fk_model_id === table.id) continue;
            const placeholderResult =
              await this.linkPlaceholderService.createPlaceholderForReverse(
                context,
                reverseCol,
                undefined,
                ncMeta,
              );
            if (placeholderResult) {
              const refTable = await Model.getWithInfo(
                context,
                { id: placeholderResult.table_id },
                ncMeta,
              );
              if (refTable)
                placeholderRefTables.set(placeholderResult.table_id, refTable);
            }
          } catch (e) {
            this.logger.error(
              `Failed to create link placeholder for reverse of ${c.id}: ${e.message}`,
              e.stack,
            );
          }
        }
      }

      // delete all relations
      for (const c of relationColumns) {
        // skip if column is hasmany relation to mm table
        if (c.system && !table.mm) {
          continue;
        }

        // verify column exist or not and based on that delete the column
        if (!(await Column.get(context, { colId: c.id }, ncMeta))) {
          continue;
        }

        await this.columnsService.columnDelete(
          context,
          {
            req: param.req,
            columnId: c.id,
            forceDeleteSystem: true,
            skipLinkPlaceholder: true,
            // EE trashes links unless skipTrash is forwarded, leaving the child FK behind
            skipTrash: param.skipTrash,
            columnWebhookManager,
          },
          ncMeta,
        );
      }

      const sqlMgr = await ProjectMgrv2.getSqlMgr(context, base, ncMeta);
      (table as any).tn = table.table_name;
      table.columns = table.columns.filter((c) => !isVirtualCol(c));
      table.columns.forEach((c) => {
        (c as any).cn = c.column_name;
      });

      if (table.type === ModelTypes.TABLE) {
        await sqlMgr.sqlOpPlus(source, 'tableDelete', table);
      } else if (table.type === ModelTypes.VIEW) {
        await sqlMgr.sqlOpPlus(source, 'viewDelete', {
          ...table,
          view_name: table.table_name,
        });
      }

      result = await table.delete(ncMeta);

      if (result && table.type === ModelTypes.TABLE && source.isMeta()) {
        const deleted = table;
        const cleanup = async () => {
          try {
            await cleanupDeletedSearchIndex(
              context,
              deleted,
              await NcConnectionMgrv2.get(source),
            );
          } catch (e) {
            this.logger.warn(
              `Search index cleanup failed for ${deleted.id}: ${e?.message}`,
            );
          }
        };
        const connection: Knex | Knex.Transaction = ncMeta.knexConnection;
        // Its dependents update writes rows this transaction holds locked.
        if (connection?.isTransaction) {
          void (connection as Knex.Transaction).executionPromise.then(
            cleanup,
            () => undefined,
          );
        } else {
          await cleanup();
        }
      }
    } catch (e) {
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      this.logger.error(
        `Error deleting table ${table.id}: ${e.message}`,
        e.stack,
      );
      NcError.get(context).tableError(e.message || 'Bad Request');
    }

    if (result) {
      this.appHooksService.emit(AppEvents.TABLE_DELETE, {
        table,
        user,
        req: param.req,
        context,
      });

      await this.metaDependencyEventHandler.handleEvent(
        context,
        {
          eventType: MetaEventType.TABLE_DELETED,
          oldEntity: table,
        },
        ncMeta,
      );

      NocoSocket.broadcastEvent(
        context,
        {
          event: EventType.META_EVENT,
          payload: {
            action: 'table_delete',
            payload: tableForBroadcast(table),
          },
        },
        context.socket_id,
      );

      for (const [refTableId, refTable] of placeholderRefTables) {
        if (refTableId === table.id) continue;
        try {
          const refContext: NcContext = {
            ...context,
            workspace_id: refTable.fk_workspace_id,
            base_id: refTable.base_id,
          };
          await refTable.getColumns(ncMeta);
          NocoSocket.broadcastEvent(refContext, {
            event: EventType.META_EVENT,
            payload: {
              action: 'column_delete',
              payload: {
                table: tableForBroadcast(refTable),
              },
            },
          });
        } catch (e) {
          this.logger.error(
            `Failed to broadcast placeholder column_delete for table ${refTable.id}: ${e.message}`,
            e.stack,
          );
        }
      }
    }

    return result;
  }

  async getTableWithAccessibleViews(
    context: NcContext,
    param: {
      tableId: string;
      user: User | UserType;
    },
  ) {
    const table = await Model.getWithInfo(context, {
      id: param.tableId,
    });

    if (!table) {
      NcError.tableNotFound(param.tableId);
    }

    // Check table visibility permission
    // Base owners always have access, but we still need to check for others
    if (!isServiceUser(param.user)) {
      const hasAccess = await hasTableVisibilityAccess(
        context,
        param.tableId,
        param.user,
      );

      if (!hasAccess) {
        // Return 404 as if table doesn't exist
        NcError.tableNotFound(param.tableId);
      }
    }

    if (
      isServiceUser(param.user, [
        ServiceUserType.WORKFLOW_USER,
        ServiceUserType.SYNC_USER,
      ])
    ) {
      await table.getViews();
      if (table.views?.length) {
        table.views = table.views.map((v) => viewWithoutShareSecrets(v, true));
      }
    } else {
      // todo: optimise
      const viewList = <View[]>(
        await this.xcVisibilityMetaGet(context, table.base_id, [table])
      );
      //await View.list(param.tableId)
      const canManageShare = canManageViewShare(param.user);
      table.views = viewList
        .filter((view: any) => {
          return Object.keys(param.user?.roles || {}).some(
            (role) => param.user?.roles[role] && !view.disabled[role],
          );
        })
        .map((view) => viewWithoutShareSecrets(view, canManageShare));
    }

    // expose tracked-field sets of field-tracking LMT/LMB columns
    // (persisted as junction rows, not in column meta)
    await LmtTrackedField.hydrateColumns(context, table.columns);

    return table;
  }

  async xcVisibilityMetaGet(
    context: NcContext,
    baseId,
    _models: Model[] = null,
    includeM2M = true,
    // type: 'table' | 'tableAndViews' | 'views' = 'table'
  ) {
    // todo: move to
    const roles = [
      'owner',
      'creator',
      'viewer',
      'editor',
      'commenter',
      'guest',
    ];

    const defaultDisabled = roles.reduce((o, r) => ({ ...o, [r]: false }), {});

    let models =
      _models ||
      (await Model.list(context, {
        base_id: baseId,
        source_id: undefined,
      }));

    models = includeM2M ? models : (models.filter((t) => !t.mm) as Model[]);

    const result = await models.reduce(async (_obj, model) => {
      const obj = await _obj;

      const views = await model.getViews();
      for (const view of views) {
        // Mask the bcrypt password hash — the owner UI never needs the
        // stored value; it sees a sentinel and renders a masked state.
        const safeView = View.maskPasswordForResponse(view);
        obj[view.id] = {
          ptn: model.table_name,
          _ptn: model.title,
          ptype: model.type,
          tn: view.title,
          _tn: view.title,
          table_meta: model.meta,
          ...safeView,
          disabled: { ...defaultDisabled },
        };
      }

      return obj;
    }, Promise.resolve({}));

    const disabledList = await ModelRoleVisibility.list(context, baseId);

    for (const d of disabledList) {
      if (result[d.fk_view_id])
        result[d.fk_view_id].disabled[d.role] = !!d.disabled;
    }

    return Object.values(result);
  }

  async getAccessibleTables(
    context: NcContext,
    param: {
      baseId: string;
      sourceId?: string;
      includeM2M?: boolean;
      roles: Record<string, boolean>;
      allSources?: boolean;
      user: (User | UserType) & {
        base_roles?: Record<string, boolean>;
        workspace_roles?: Record<string, boolean>;
      };
      isPublicBase?: boolean;
    },
  ) {
    const viewList = await this.xcVisibilityMetaGet(context, param.baseId);

    // todo: optimise
    const tableViewMapping = viewList.reduce((o, view: any) => {
      o[view.fk_model_id] = o[view.fk_model_id] || 0;
      if (
        Object.values(ProjectRoles).some(
          (role) => param.roles[role] && !view.disabled[role],
        )
      ) {
        o[view.fk_model_id]++;
      }
      return o;
    }, {});

    let tableList = (
      await Model.list(context, {
        base_id: param.baseId,
        source_id: param.allSources ? undefined : param.sourceId,
      })
    ).filter((t) => tableViewMapping[t.id]);

    // Filter tables based on TABLE_VISIBILITY permission
    // Base owners always see all tables, so skip filtering for them
    if (!param.roles?.[ProjectRoles.OWNER] && !isServiceUser(param.user)) {
      const permissions = await Permission.list(context, param.baseId);
      const accessibleTableIds = new Set<string>();

      for (const table of tableList) {
        // For shared bases (public bases), show tables with default visibility (Everyone) or "Viewers & up" permission
        if (param.isPublicBase) {
          if (
            hasDefaultTableVisibility(table.id, permissions) ||
            hasViewersAndUpTableVisibility(table.id, permissions)
          ) {
            accessibleTableIds.add(table.id);
          }
        } else if (param.user) {
          let user = param.user ?? context.user;

          if (!user) {
            user = {
              base_roles: param.roles,
            } as unknown as UserType;
          }

          // For regular bases, check user access
          const hasAccess = await hasTableVisibilityAccess(
            context,
            table.id,
            user,
            permissions,
          );
          if (hasAccess) {
            accessibleTableIds.add(table.id);
          }
        }
      }

      tableList = tableList.filter((t) => accessibleTableIds.has(t.id));
    }

    return param.includeM2M
      ? tableList
      : (tableList.filter((t) => !t.mm) as Model[]);
  }

  private async buildFormulaParsedTrees(
    context: NcContext,
    model: Model,
    source: Source,
  ) {
    const columns = await model.getColumns();
    const formulaColumns = columns.filter((c) => c.uidt === UITypes.Formula);
    if (!formulaColumns.length) return;

    const relatedModels = await getRelatedModelMap(context, model);
    for (const column of formulaColumns) {
      const formula = await column.getColOptions<FormulaColumn>();
      if (!formula?.formula) continue;
      try {
        const parsedTree = await validateFormulaAndExtractTreeWithType({
          formula: formula.formula.replaceAll('{{', '{').replaceAll('}}', '}'),
          column,
          columns,
          clientOrSqlUi: SqlUiFactory.create({ client: source.type }),
          getMeta: async (_, { id }) => relatedModels.get(id),
        });
        await FormulaColumn.update(context, column.id, {
          parsed_tree: parsedTree,
        });
      } catch (e) {
        // left unset: the first read rebuilds it and records the error
        this.logger.warn(
          `Formula parse failed for column ${column.id}: ${e?.message}`,
        );
      }
    }
  }

  async tableCreate(
    context: NcContext,
    param: {
      baseId: string;
      sourceId?: string;
      table: TableReqType;
      user: User | UserType;
      req: NcRequest;
      synced?: boolean;
      mm?: boolean;
      type?: ModelTypes;
      apiVersion?: NcApiVersion;
      isDuplicateOperation?: boolean;
      operationSource?: OperationSource;
      // table_name was derived by the system (duplicate/import/sync): trim it
      // to the dialect limit instead of rejecting it.
      trimTableName?: boolean;
    },
  ) {
    reportXssInNames('table_name', [param.table.title, param.table.table_name]);
    reportXssInNames(
      'column_name',
      param.table.columns?.flatMap?.((c) => [c?.title, c?.column_name]) ?? [],
    );
    param.table.columns?.forEach?.((c) => reportXssInDefault(c));

    // before validating add title for columns if only column name is present
    if (param.table.columns) {
      param.table.columns.forEach((c) => {
        if (!c.title && c.column_name) {
          c.title = c.column_name;
        }
      });
    }

    // before validating add title for table if only table name is present
    if (!param.table.title && param.table.table_name) {
      param.table.title = param.table.table_name;
    }
    validatePayload(
      'swagger.json#/components/schemas/TableReq',
      param.table,
      false,
      context,
    );

    const tableCreatePayLoad: Omit<TableReqType, 'columns'> & {
      columns: (ColumnType & { cn?: string })[];
    } = {
      ...param.table,
      ...(param.synced ? { synced: true } : {}),
      ...(param.mm ? { mm: true } : {}),
      ...(param.type ? { type: param.type } : {}),
    };

    // Model ids are only unique per base, and several lookups key on the bare
    // id — so a caller-chosen id lets an attacker mint a decoy table carrying
    // another base's model id. Sandbox merge replay is the one path that must
    // keep the original id (`sandbox.id_field` injects it).
    if (!isReplay()) {
      delete (tableCreatePayLoad as { id?: string }).id;
    }

    if (context.schema_locked) {
      NcError.get(context).schemaLocked();
    }

    const base = await Base.getWithInfo(context, param.baseId);
    let source = base.sources[0];

    if (param.sourceId) {
      source = base.sources.find((b) => b.id === param.sourceId);
    }

    if (!param.isDuplicateOperation) {
      // add CreatedTime and LastModifiedTime system columns if missing in request payload
      tableCreatePayLoad.columns = repopulateCreateTableSystemColumns(context, {
        columns: tableCreatePayLoad.columns,
        clientType: source.type,
        isMeta: !!source.isMeta(),
        operationSource: param.operationSource,
      });
    }

    //#region validating table title and table name
    if (!tableCreatePayLoad.title) {
      NcError.get(context).invalidRequestBody(
        'Missing table `title` property in request body',
      );
    }

    // A physical name equal to the title (what the UI sends) wasn't chosen by
    // the caller, so a clash with another table's physical name is suffixed
    // below instead of rejected; the title is what has to be unique.
    // nocohub#10873
    const isTableNameExplicit =
      !!tableCreatePayLoad.table_name &&
      tableCreatePayLoad.table_name !== tableCreatePayLoad.title;

    if (!tableCreatePayLoad.table_name) {
      tableCreatePayLoad.table_name = tableCreatePayLoad.title;
    }

    if (
      !(await Model.checkAliasAvailable(context, {
        title: tableCreatePayLoad.title,
        base_id: base.id,
        source_id: source.id,
      }))
    ) {
      NcError.get(context).duplicateAlias({
        type: 'table',
        alias: tableCreatePayLoad.title,
        base: context.base_id,
      });
    }

    if (source.type === 'databricks') {
      tableCreatePayLoad.table_name = tableCreatePayLoad.table_name
        .replace(/\s/g, '_')
        .toLowerCase();
    }

    if (source.is_meta && base.prefix) {
      if (!tableCreatePayLoad.table_name.startsWith(base.prefix)) {
        tableCreatePayLoad.table_name = `${base.prefix}_${tableCreatePayLoad.table_name}`;
      }
    }

    tableCreatePayLoad.table_name = getDOMPurify().sanitize(
      tableCreatePayLoad.table_name,
    );
    // validate table name
    if (/^\s+|\s+$/.test(tableCreatePayLoad.table_name)) {
      NcError.get(context).invalidRequestBody(
        'Leading or trailing whitespace not allowed in table names',
      );
    }
    const specialCharRegex = /[./\\]/g;
    if (specialCharRegex.test(param.table.table_name ?? param.table.title)) {
      const match = (param.table.title ?? param.table.table_name).match(
        specialCharRegex,
      );
      NcError.get(context).invalidRequestBody(
        'Following characters are not allowed ' +
          match.map((m) => JSON.stringify(m)).join(', '),
      );
    }

    const replaceCharRegex = /[$?]/g;
    if (replaceCharRegex.test(tableCreatePayLoad.table_name)) {
      tableCreatePayLoad.table_name = tableCreatePayLoad.table_name.replace(
        replaceCharRegex,
        '_',
      );
    }

    if (
      isTableNameExplicit &&
      !(await Model.checkTitleAvailable(context, {
        table_name: tableCreatePayLoad.table_name,
        base_id: base.id,
        source_id: source.id,
      }))
    ) {
      NcError.get(context).duplicateAlias({
        type: 'table',
        alias: tableCreatePayLoad.table_name,
        base: context.base_id,
        label: 'name',
      });
    }

    // Soft-deleted tables keep their physical DB tables until permanent delete,
    // and a renamed table can hold a suffixed physical name. Uniquify against
    // both so the CREATE TABLE DDL doesn't collide.
    const sqlClient = await NcConnectionMgrv2.getSqlClient(source);

    const sqlClientType = sqlClient.knex.clientType();
    const tableNameLengthLimit = this.getTableNameLengthLimit(sqlClientType);

    if (param.trimTableName) {
      tableCreatePayLoad.table_name = this.fitDerivedTableName(
        tableCreatePayLoad.table_name,
        tableNameLengthLimit,
        sqlClientType,
      );
    }

    tableCreatePayLoad.table_name = await this.resolveFreePhysicalTableName(
      context,
      {
        base_id: base.id,
        source_id: source.id,
        desired: tableCreatePayLoad.table_name,
        maxLength: tableNameLengthLimit,
        sqlClientType,
      },
    );

    if (!tableCreatePayLoad.title) {
      tableCreatePayLoad.title = getTableNameAlias(
        tableCreatePayLoad.table_name,
        base.prefix,
        source,
      );
    }

    const sqlMgr = await ProjectMgrv2.getSqlMgr(context, base);

    if (
      getIdentifierLength(tableCreatePayLoad.table_name, sqlClientType) >
      tableNameLengthLimit
    ) {
      NcError.get(context).invalidRequestBody(
        this.tableNameTooLongMessage(
          tableCreatePayLoad.table_name,
          tableNameLengthLimit,
          sqlClientType,
        ),
      );
    }
    //#endregion validating table title and table name

    const mxColumnLength = Column.getMaxColumnNameLength(sqlClientType);

    const uniqueColumnNameCount = {};

    mapDefaultDisplayValue(tableCreatePayLoad.columns);

    const virtualColumns = [];

    for (const column of tableCreatePayLoad.columns) {
      if (
        !isVirtualCol(column) ||
        (isCreatedOrLastModifiedTimeCol(column) && (column as any).system) ||
        (isCreatedOrLastModifiedByCol(column) && (column as any).system)
      ) {
        // set column name using title if not present
        if (!column.column_name && column.title) {
          column.column_name = column.title;
        }

        // - 5 is a buffer for suffix
        column.column_name = sanitizeColumnName(
          truncateIdentifier(
            column.column_name,
            mxColumnLength - 5,
            sqlClientType,
          ),
          source.type,
        );

        if (uniqueColumnNameCount[column.column_name]) {
          let suffix = 1;
          let targetColumnName = `${column.column_name}_${suffix++}`;
          while (uniqueColumnNameCount[targetColumnName]) {
            targetColumnName = `${column.column_name}_${suffix++}`;
          }
          column.column_name = targetColumnName;
        }
        uniqueColumnNameCount[column.column_name] = 1;

        column.column_name = truncateIdentifier(
          column.column_name,
          mxColumnLength,
          sqlClientType,
        );
      }

      if (column.title && column.title.length > 255) {
        NcError.get(context).invalidRequestBody(
          `Column title ${column.title} exceeds 255 characters`,
        );
      }
    }

    // Same gate columnAdd applies; checked before the physical table exists.
    for (const c of tableCreatePayLoad.columns ?? []) {
      if (c.uidt !== UITypes.Lookup && c.uidt !== UITypes.Rollup) continue;
      const relationColumnId = (c as LookupColumnReqType | RollupColumnReqType)
        .fk_relation_column_id;
      if (!relationColumnId) continue;
      await this.columnsService.assertCanReadRelatedBase(
        context,
        relationColumnId,
        param.req,
      );
    }

    tableCreatePayLoad.columns = await Promise.all(
      tableCreatePayLoad.columns
        // exclude alias columns from column list
        ?.filter((c) => {
          const allowed =
            (!isCreatedOrLastModifiedTimeCol(c) &&
              !isCreatedOrLastModifiedByCol(c)) ||
            (c as any).system ||
            isOrderCol(c);

          if (!allowed) {
            virtualColumns.push(c);
          }

          return allowed;
        })
        .map(async (c) => {
          // Store original cdf and unique before getColumnPropsFromUIDT potentially overwrites them
          const originalCdf = c.cdf;
          const originalUnique = c.unique;
          const props = await getColumnPropsFromUIDT(c as any, source);
          // getColumnPropsFromUIDT already preserves cdf if it was set (see getColumnPropsFromUIDT.ts lines 43-45)
          // But we need to ensure it's preserved here as well in case getColumnPropsFromUIDT didn't preserve it
          // Map unique to ck (column_key) for database operations
          const preservedCdf =
            originalCdf !== undefined &&
            originalCdf !== null &&
            originalCdf !== ''
              ? originalCdf
              : props.cdf !== undefined &&
                props.cdf !== null &&
                props.cdf !== ''
              ? props.cdf
              : null;
          const formulaCol = c as typeof c &
            Pick<FormulaColumnReqType, 'formula' | 'formula_raw'>;
          const formula =
            c.uidt === UITypes.Formula
              ? formulaCol.formula_raw || formulaCol.formula
              : undefined;
          // checked before the physical table exists, so a bad payload leaves nothing behind
          if (c.uidt === UITypes.Formula && !formula) {
            NcError.get(context).invalidRequestBody(
              `Formula is required for column ${c.title || c.column_name}`,
            );
          }
          return {
            ...props,
            // never trust a client-supplied tree (formula or rollup);
            // it is rebuilt after insert or on read
            parsed_tree: null,
            ...(c.uidt === UITypes.Formula ? { formula } : {}),
            cdf: preservedCdf,
            unique:
              originalUnique !== undefined ? originalUnique : props.unique,
            ck: originalUnique ? 1 : props.ck || 0, // Map unique to ck for database operations
            cn: c.column_name,
            column_name: c.column_name,
          };
        }),
    );

    // Validate unique constraints for columns during table creation
    // Do this AFTER getColumnPropsFromUIDT but use preserved cdf value
    for (const column of tableCreatePayLoad.columns) {
      if (column.unique) {
        // Use the preserved cdf value from the column object
        const cdfValue = column.cdf;
        validateUniqueConstraint(
          context,
          column.uidt as UITypes,
          column.meta,
          !!column.unique, // Convert to boolean (might be number or boolean)
          {
            is_meta: !!source.is_meta,
            is_local: !!source.is_local,
            type: source.type,
          },
          cdfValue as unknown as string,
        );
      }
    }

    await sqlMgr.sqlOpPlus(source, 'tableCreate', {
      ...tableCreatePayLoad,
      tn: tableCreatePayLoad.table_name,
    });

    let columns: Array<
      Omit<Column, 'column_name' | 'title'> & {
        cn: string;
        system?: boolean;
      }
    >;

    if (!source.isMeta()) {
      columns = (
        await sqlMgr.sqlOpPlus(source, 'columnList', {
          tn: tableCreatePayLoad.table_name,
          schema: source.getConfig()?.schema,
        })
      )?.data?.list;
    }

    await Model.list(context, {
      base_id: base.id,
      source_id: source.id,
    });

    // todo: type correction
    const result = await Model.insert(context, base.id, source.id, {
      ...tableCreatePayLoad,
      columns: [
        ...tableCreatePayLoad.columns.map((c, i) => {
          const colMetaFromDb = columns?.find((c1) => c.cn === c1.cn);
          return {
            ...c,
            uidt: c.uidt || getColumnUiType(source, colMetaFromDb || c),
            ...(colMetaFromDb || {}),
            title: c.title || getColumnNameAlias(c.cn, source),
            column_name: colMetaFromDb?.cn || c.cn || c.column_name,
            order: i + 1,
            readonly: c.readonly || false,
            meta: c.meta || {},
          } as NormalColumnRequestType;
        }),
        ...virtualColumns.map((c, i) => ({
          ...c,
          uidt: c.uidt || getColumnUiType(source, c),
          title: c.title || getColumnNameAlias(c.cn, source),
          order: tableCreatePayLoad.columns.length + i + 1,
        })),
      ],
    } as any);

    if (tableCreatePayLoad.columns.some((c) => c.uidt === UITypes.Formula)) {
      await this.buildFormulaParsedTrees(context, result, source);
    }

    try {
      // create nc_order index column
      const metaOrderColumn = tableCreatePayLoad.columns.find(
        (c) => c.uidt === UITypes.Order,
      );

      if (!metaOrderColumn) {
        throw new Error('Order column not found' + result.id);
      }

      const dbDriver = await NcConnectionMgrv2.get(source);

      const baseModel = await Model.getBaseModelSQL(context, {
        model: result,
        source,
        dbDriver,
      });

      await sqlClient.raw(`CREATE INDEX ?? ON ?? (??)`, [
        `${tableCreatePayLoad.table_name}_order_idx`,
        baseModel.getTnPath(tableCreatePayLoad.table_name),
        metaOrderColumn.column_name,
      ]);
    } catch (e) {
      this.logger.error(
        `Something went wrong while creating index for nc_order`,
        e,
      );
    }

    try {
      // create __nc_deleted index column
      const metaDeletedColumn = tableCreatePayLoad.columns.find(
        (c) => c.uidt === UITypes.Deleted,
      );

      if (metaDeletedColumn) {
        const dbDriver = await NcConnectionMgrv2.get(source);

        const baseModel = await Model.getBaseModelSQL(context, {
          model: result,
          source,
          dbDriver,
        });

        await sqlClient.raw(`CREATE INDEX ?? ON ?? (??)`, [
          `${tableCreatePayLoad.table_name}_deleted_idx`,
          baseModel.getTnPath(tableCreatePayLoad.table_name),
          metaDeletedColumn.column_name,
        ]);
      }
    } catch (e) {
      this.logger.error(
        `Something went wrong while creating index for __nc_deleted`,
        e,
      );
    }

    this.appHooksService.emit(AppEvents.TABLE_CREATE, {
      table: {
        ...param.table,
        id: result.id,
      },
      source,
      user: param.user,
      req: param.req,
      context,
    });

    if (result.type === ModelTypes.TABLE) {
      NocoSocket.broadcastEvent(
        context,
        {
          event: EventType.META_EVENT,
          payload: {
            action: 'table_create',
            payload: tableForBroadcast(result),
          },
        },
        context.socket_id,
      );
    }

    return result;
  }
}
