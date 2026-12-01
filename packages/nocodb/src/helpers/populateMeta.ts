import { Logger } from '@nestjs/common';
import { isLTARType, ModelTypes, UITypes, ViewTypes } from 'nocodb-sdk';
import { isMMOrMMLike, isVirtualCol, RelationTypes } from 'nocodb-sdk';
import { pluralize, singularize } from 'inflection';
import { isLinksOrLTAR } from 'nocodb-sdk';
import { getUniqueColumnAliasName, getUniqueColumnName } from './getUniqueName';
import type { UserType } from 'nocodb-sdk';
import type LinkToAnotherRecordColumn from '~/models/LinkToAnotherRecordColumn';
import type Base from '~/models/Base';
import type PGClient from '~/db/sql-client/lib/pg/PgClient';
import type { NcContext } from '~/interface/config';
import Source from '~/models/Source';
import { META_COL_NAME } from '~/constants';
import { getSourceIntrospectionSchema, normalizeDr } from '~/helpers/dbHelpers';
import { formatLinkDbMapping } from '~/helpers/formatLinkDbMapping';
import {
  belongsToLinkTitle,
  countFksToParent,
  hasManyLinkTitle,
} from '~/helpers/linkTitleFromFk';
import mapDefaultDisplayValue from '~/helpers/mapDefaultDisplayValue';
import getColumnUiType, {
  getIntrospectedColumnMeta,
} from '~/helpers/getColumnUiType';
import getTableNameAlias, { getColumnNameAlias } from '~/helpers/getTableName';
import View from '~/models/View';
import NcHelp from '~/utils/NcHelp';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import Model from '~/models/Model';
import Column from '~/models/Column';
import { pluralizeTitle } from '~/helpers/pluralizeTitle';

// System columns of a NocoDB-created table, mapped back to system fields when an
// external table has them.
const NC_SYSTEM_COL_UIDT: Record<string, UITypes> = {
  created_at: UITypes.CreatedTime,
  updated_at: UITypes.LastModifiedTime,
  created_by: UITypes.CreatedBy,
  updated_by: UITypes.LastModifiedBy,
  nc_order: UITypes.Order,
  [META_COL_NAME]: UITypes.Meta,
};

// Every NocoDB-created table has these; nc_row_meta exists only on EE + PG tables.
const NC_REQUIRED_SYSTEM_COLS = [
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
  'nc_order',
];

// System types a regular field can become without changing how records are
// written: the created/modified ones reject API writes and are auto-filled.
export const NC_CONVERTIBLE_SYSTEM_UIDTS: ReadonlySet<UITypes> = new Set([
  UITypes.Order,
  UITypes.Meta,
]);

/** Column name -> system uidt for a NocoDB-created table, else null. */
export function getNcSystemColumnUidts(
  columnNames: Array<string>,
): Record<string, UITypes> | null {
  const names = new Set(columnNames);
  return NC_REQUIRED_SYSTEM_COLS.every((name) => names.has(name))
    ? NC_SYSTEM_COL_UIDT
    : null;
}

/** Marks the NocoDB system columns of a NocoDB-created table as system fields. */
export function mapNcSystemColumns(
  columns: Array<{ cn: string; uidt?: UITypes | string; system?: boolean }>,
) {
  const systemUidts = getNcSystemColumnUidts(columns.map((c) => c.cn));
  if (!systemUidts) return;
  for (const column of columns) {
    if (systemUidts[column.cn]) {
      column.uidt = systemUidts[column.cn];
      column.system = true;
    }
  }
}

export const IGNORE_TABLES = [
  'nc_models',
  'nc_roles',
  'nc_routes',
  'nc_loaders',
  'nc_resolvers',
  'nc_hooks',
  'nc_store',
  '_evolutions',
  'nc_evolutions',
  'xc_users',
  'nc_rpc',
  'nc_acl',
  'nc_cron',
  'nc_disabled_models_for_role',
  'nc_audit',
  'xc_knex_migrations',
  'xc_knex_migrations_lock',
  'nc_plugins',
  'nc_migrations',
  'nc_api_tokens',
  'nc_projects',
  'nc_projects_users',
  'nc_relations',
  'nc_shared_views',
];

async function isMMRelationExist(
  context: NcContext,
  model: Model,
  assocModel: Model,
  belongsToCol: Column<LinkToAnotherRecordColumn>,
) {
  let isExist = false;
  const colChildOpt =
    await belongsToCol.getColOptions<LinkToAnotherRecordColumn>();
  for (const col of await model.getColumns()) {
    if (isLTARType(col)) {
      const colOpt = await col.getColOptions<LinkToAnotherRecordColumn>();
      if (
        colOpt &&
        isMMOrMMLike(col) &&
        colOpt.fk_mm_model_id === assocModel.id &&
        colOpt.fk_child_column_id === colChildOpt.fk_parent_column_id &&
        colOpt.fk_mm_child_column_id === colChildOpt.fk_child_column_id
      ) {
        isExist = true;
        break;
      }
    }
  }
  return isExist;
}

const relationLogger = new Logger('populateMeta');

// relationListAll returns one row per column pair. A link stores a single column
// pair, so a multi-column FK constraint gets no link and its columns stay plain.
export function excludeCompositeFkRelations<
  T extends { tn: string; cstn?: string; ts?: string },
>(relations: T[]): T[] {
  const colCount = new Map<string, number>();
  const key = (r: T) => `${r.ts ?? ''}\0${r.tn}\0${r.cstn}`;
  for (const r of relations ?? []) {
    if (!r.cstn) continue;
    colCount.set(key(r), (colCount.get(key(r)) ?? 0) + 1);
  }
  const warned = new Set<string>();
  return (relations ?? []).filter((r) => {
    if (!r.cstn || colCount.get(key(r)) === 1) return true;
    if (!warned.has(key(r))) {
      warned.add(key(r));
      relationLogger.warn(
        `Skipping composite foreign key '${r.cstn}' on '${r.tn}': links support single-column keys only`,
      );
    }
    return false;
  });
}

// Linking inserts only the two FKs, so every other junction column must accept that.
export function canLinkThroughJunction(
  normalColumns: Column[],
  belongsToCols: Column<LinkToAnotherRecordColumn>[],
) {
  const fkIds = new Set(
    belongsToCols.map((c) => c.colOptions?.fk_child_column_id),
  );
  return normalColumns.every(
    (c) =>
      fkIds.has(c.id) ||
      !c.rqd ||
      c.ai ||
      (c.cdf !== null && c.cdf !== undefined && c.cdf !== ''),
  );
}

// @ts-ignore
export async function extractAndGenerateManyToManyRelations(
  context: NcContext,
  modelsArr: Array<Model>,
) {
  for (const assocModel of modelsArr) {
    await assocModel.getColumns();
    // check if table is a Bridge table(or Associative Table) by checking
    // number of foreign keys and columns

    const normalColumns = assocModel.columns.filter((c) => !isVirtualCol(c));
    const belongsToCols: Column<LinkToAnotherRecordColumn>[] = [];
    for (const col of assocModel.columns) {
      if (col.uidt == UITypes.LinkToAnotherRecord) {
        const colOpt = await col.getColOptions<LinkToAnotherRecordColumn>();
        if (colOpt?.type === RelationTypes.BELONGS_TO) belongsToCols.push(col);
      }
    }

    // Wider junctions (extra data columns) get the links but stay visible, so those columns stay reachable.
    const isHiddenJunction = normalColumns.length < 5;

    // todo: impl better method to identify m2m relation
    if (
      belongsToCols?.length === 2 &&
      assocModel.primaryKeys.length === 2 &&
      (isHiddenJunction ||
        canLinkThroughJunction(normalColumns, belongsToCols)) &&
      // check if both belongsToCol target primary keys
      assocModel.primaryKeys.every((pk) =>
        belongsToCols.some((c) => c.colOptions?.fk_child_column_id === pk.id),
      )
    ) {
      const modelA = await belongsToCols[0].colOptions.getRelatedTable();
      const modelB = await belongsToCols[1].colOptions.getRelatedTable();

      await modelA.getColumns();
      await modelB.getColumns();

      // check tableA already have the relation or not
      const isRelationAvailInA = await isMMRelationExist(
        context,
        modelA,
        assocModel,
        belongsToCols[0],
      );
      const isRelationAvailInB = await isMMRelationExist(
        context,
        modelB,
        assocModel,
        belongsToCols[1],
      );

      if (!isRelationAvailInA) {
        const fkChildColA = assocModel.columns.find(
          (c) => c.id === belongsToCols[0].colOptions.fk_child_column_id,
        );
        const fkParentColA = assocModel.columns.find(
          (c) => c.id === belongsToCols[1].colOptions.fk_child_column_id,
        );

        await Column.insert<LinkToAnotherRecordColumn>(context, {
          title: getUniqueColumnAliasName(
            modelA.columns,
            pluralize(modelB.title),
          ),
          fk_model_id: modelA.id,
          fk_related_model_id: modelB.id,
          fk_mm_model_id: assocModel.id,
          fk_child_column_id: belongsToCols[0].colOptions.fk_parent_column_id,
          fk_parent_column_id: belongsToCols[1].colOptions.fk_parent_column_id,
          fk_mm_child_column_id: belongsToCols[0].colOptions.fk_child_column_id,
          fk_mm_parent_column_id:
            belongsToCols[1].colOptions.fk_child_column_id,
          type: RelationTypes.MANY_TO_MANY,
          // mm has a junction table (fk_mm_model_id set), so the version
          // heuristic resolves LinkToAnotherRecord to LTAR v2.
          uidt: UITypes.LinkToAnotherRecord,
          meta: {
            plural: pluralizeTitle(modelB.title),
            singular: singularize(modelB.title),
          },
          description:
            fkChildColA && fkParentColA
              ? formatLinkDbMapping({
                  kind: 'mm',
                  junctionTable: assocModel.table_name,
                  fkChildColumn: fkChildColA.column_name,
                  fkParentColumn: fkParentColA.column_name,
                })
              : undefined,
        });
      }
      if (!isRelationAvailInB) {
        const fkChildColB = assocModel.columns.find(
          (c) => c.id === belongsToCols[1].colOptions.fk_child_column_id,
        );
        const fkParentColB = assocModel.columns.find(
          (c) => c.id === belongsToCols[0].colOptions.fk_child_column_id,
        );

        await Column.insert<LinkToAnotherRecordColumn>(context, {
          title: getUniqueColumnAliasName(
            modelB.columns,
            pluralize(modelA.title),
          ),
          fk_model_id: modelB.id,
          fk_related_model_id: modelA.id,
          fk_mm_model_id: assocModel.id,
          fk_child_column_id: belongsToCols[1].colOptions.fk_parent_column_id,
          fk_parent_column_id: belongsToCols[0].colOptions.fk_parent_column_id,
          fk_mm_child_column_id: belongsToCols[1].colOptions.fk_child_column_id,
          fk_mm_parent_column_id:
            belongsToCols[0].colOptions.fk_child_column_id,
          type: RelationTypes.MANY_TO_MANY,
          // mm has a junction table (fk_mm_model_id set), so the version
          // heuristic resolves LinkToAnotherRecord to LTAR v2.
          uidt: UITypes.LinkToAnotherRecord,
          meta: {
            plural: pluralizeTitle(modelA.title),
            singular: singularize(modelA.title),
          },
          description:
            fkChildColB && fkParentColB
              ? formatLinkDbMapping({
                  kind: 'mm',
                  junctionTable: assocModel.table_name,
                  fkChildColumn: fkChildColB.column_name,
                  fkParentColumn: fkParentColB.column_name,
                })
              : undefined,
        });
      }

      if (!isHiddenJunction) {
        if (assocModel.mm)
          await Model.markAsMmTable(context, assocModel.id, false);
        continue;
      }

      await Model.markAsMmTable(context, assocModel.id, true);

      // mark has many relation associated with mm as system field in both table
      for (const btCol of [belongsToCols[0], belongsToCols[1]]) {
        const colOpt = await btCol.colOptions;
        const model = await colOpt.getRelatedTable();

        for (const col of await model.getColumns()) {
          if (!isLinksOrLTAR(col.uidt)) continue;

          const colOpt1 = await col.getColOptions<LinkToAnotherRecordColumn>();
          if (!colOpt1 || colOpt1.type !== RelationTypes.HAS_MANY) continue;

          if (
            colOpt1.fk_child_column_id !== colOpt.fk_child_column_id ||
            colOpt1.fk_parent_column_id !== colOpt.fk_parent_column_id
          )
            continue;

          await Column.markAsSystemField(context, col.id);
          break;
        }
      }
    } else {
      if (assocModel.mm)
        await Model.markAsMmTable(context, assocModel.id, false);
    }
  }
}

export async function populateMeta(
  context: NcContext,
  {
    source,
    base,
    logger,
    user,
  }: {
    source: Source;
    base: Base;
    logger?: (message: string) => void;
    user: UserType;
  },
): Promise<any> {
  const info = {
    type: 'rest',
    apiCount: 0,
    tablesCount: 0,
    relationsCount: 0,
    viewsCount: 0,
    client: (await source?.getConnectionConfig())?.client,
    timeTaken: 0,
  };

  const t = process.hrtime();
  const sqlClient = await NcConnectionMgrv2.getSqlClient(source);

  if (!source.is_meta) {
    try {
      const dbVersion = (await sqlClient.version())?.data?.object?.version;
      if (dbVersion && source.meta?.dbVersion !== dbVersion) {
        const meta = { ...(source.meta || {}), dbVersion };
        source.meta = meta;
        await Source.update(context, source.id, { meta });
      }
    } catch (e) {
      logger?.(`Could not determine source DB version: ${e?.message}`);
    }
  }

  let order = 1;
  const models2: { [tableName: string]: Model } = {};

  const virtualColumnsInsert = [];

  /* Get all relations */
  // relationListAll is untyped; keep it loose for the code below
  const relations: any = excludeCompositeFkRelations(
    (
      await sqlClient.relationListAll({
        schema: getSourceIntrospectionSchema(source),
      })
    )?.data?.list,
  );

  info.relationsCount = relations.length;

  let tables = (
    await sqlClient.tableList({ schema: getSourceIntrospectionSchema(source) })
  )?.data?.list
    ?.filter(({ tn }) => !IGNORE_TABLES.includes(tn))
    ?.map((t) => {
      t.order = ++order;
      t.title = getTableNameAlias(t.tn, base.prefix, source);
      t.table_name = t.tn;
      return t;
    });

  /* filter based on prefix */
  if (source.is_meta && base?.prefix) {
    tables = tables.filter((t) => {
      return t?.tn?.startsWith(base?.prefix);
    });
  }

  info.tablesCount = tables.length;

  tables.forEach((t) => {
    t.title = getTableNameAlias(t.tn, base.prefix, source);
  });

  relations.forEach((r) => {
    r.title = getTableNameAlias(r.tn, base.prefix, source);
    r.rtitle = getTableNameAlias(r.rtn, base.prefix, source);
  });

  let colMeta = null;

  if (source.type === 'pg') {
    colMeta = {
      format: (await (sqlClient as PGClient).getDefaultByteaOutputFormat())
        .data,
    };
  }

  const userId = user?.id;

  // await this.syncRelations();

  const tableMetasInsert = tables.map((table) => {
    return async () => {
      logger?.(`Populating meta for table '${table.title}'`);
      /* filter relation where this table is present */
      const tableRelations = relations.filter(
        (r) => r.tn === table.tn || r.rtn === table.tn,
      );

      const columns: Array<
        Omit<Column, 'column_name' | 'title'> & {
          cn: string;
          system?: boolean;
        }
      > = (
        await sqlClient.columnList({
          tn: table.tn,
          schema: getSourceIntrospectionSchema(source),
        })
      )?.data?.list;

      const hasMany =
        table.type === 'view'
          ? []
          : tableRelations.filter((r) => r.rtn === table.tn);
      const belongsTo =
        table.type === 'view'
          ? []
          : tableRelations.filter((r) => r.tn === table.tn);

      mapNcSystemColumns(columns);

      for (const column of columns) {
        if (!column.uidt) {
          column.uidt = getColumnUiType(source, column);
        }
      }

      mapDefaultDisplayValue(columns);

      // add vitual columns
      const virtualColumns = [
        ...hasMany.map((hm) => {
          return {
            // External-source relations use LinkToAnotherRecord (LTAR), not the
            // deprecated Links uidt. hm has no junction table, so the version
            // heuristic in Column.insertColOption resolves this to LTAR v1.
            uidt: UITypes.LinkToAnotherRecord,
            type: 'hm',
            hm,
            title: hasManyLinkTitle({
              childTitle: pluralize(hm.title),
              fkColumnTitle: getColumnNameAlias(hm.cn, source),
              fkCountToParent: countFksToParent(relations, hm.tn, hm.rtn),
            }),
            meta: {
              plural: pluralizeTitle(hm.title),
              singular: singularize(hm.title),
            },
          };
        }),
        ...belongsTo.map((bt) => {
          // find and mark foreign key column
          const fkColumn = columns.find((c) => c.cn === bt.cn);
          if (fkColumn) {
            fkColumn.uidt = UITypes.ForeignKey;
            fkColumn.system = true;
          }

          return {
            uidt: UITypes.LinkToAnotherRecord,
            type: 'bt',
            bt,
            title: belongsToLinkTitle({
              parentTitle: `${bt.rtitle}`,
              fkColumnTitle: getColumnNameAlias(bt.cn, source),
              fkCountToParent: countFksToParent(relations, bt.tn, bt.rtn),
            }),
          };
        }),
      ];

      // await Model.insert(base.id, base.id, meta);

      /* create nc_models and its rows if it doesn't exists  */
      models2[table.table_name] = await Model.insert(
        context,
        base.id,
        source.id,
        {
          table_name: table.tn || table.table_name,
          title: table.title,
          type: table.type || 'table',
          order: table.order,
          user_id: userId,
        },
      );

      // table crud apis
      info.apiCount += 5;

      let colOrder = 1;

      for (const column of columns) {
        if (source.type === 'databricks') {
          if (column.pk && !column.cdf) {
            column.meta = {
              ag: 'nc',
            };
          }
        }

        // MSSQL: a PK that is neither IDENTITY (auto-increment → AI) nor backed
        // by a DB default (e.g. NEWID()) must be NocoDB-generated (AG). Identity
        // columns report no column_default, so the !ai guard is required to
        // avoid mis-tagging them as AG.
        if (source.type === 'mssql') {
          if (column.pk && !column.cdf && !column.ai) {
            column.meta = {
              ag: 'nc',
            };
          }
        }

        const uidt = column.uidt || getColumnUiType(source, column);
        await Column.insert(context, {
          uidt,
          fk_model_id: models2[table.tn].id,
          ...column,
          meta: getIntrospectedColumnMeta(uidt, column),
          title: getColumnNameAlias(column.cn, source),
          column_name: column.cn,
          order: colOrder++,
          // if postgres and bytea then add format to meta
          ...(colMeta && column.dt === 'bytea' ? { meta: colMeta } : {}),
        });
      }
      virtualColumnsInsert.push(async () => {
        const columnNames = {};
        for (const column of virtualColumns) {
          // generate unique name if there is any duplicate column name
          let c = 0;
          while (`${column.title}${c || ''}` in columnNames) {
            c++;
          }
          column.title = `${column.title}${c || ''}`;
          columnNames[column.title] = true;

          logger?.(`Populating meta for column '${column.title}'`);

          const rel = column.hm || column.bt;

          const rel_column_id = (await models2?.[rel.tn]?.getColumns())?.find(
            (c) => c.column_name === rel.cn,
          )?.id;

          const tnId = models2?.[rel.tn]?.id;

          const ref_rel_column_id = (
            await models2?.[rel.rtn]?.getColumns()
          )?.find((c) => c.column_name === rel.rcn)?.id;

          const rtnId = models2?.[rel.rtn]?.id;

          try {
            await Column.insert<LinkToAnotherRecordColumn>(context, {
              base_id: base.id,
              db_alias: source.id,
              fk_model_id: models2[table.tn].id,
              cn: getUniqueColumnName(models2[table.tn].columns, column.cn),
              title: getUniqueColumnAliasName(
                models2[table.tn].columns,
                column.title,
              ),
              uidt: column.uidt,
              type: column.hm ? 'hm' : column.mm ? 'mm' : 'bt',
              // column_id,
              fk_child_column_id: rel_column_id,
              fk_parent_column_id: ref_rel_column_id,
              fk_index_name: rel.cstn,
              ur: rel.ur,
              // persist raw ON DELETE rule from DB
              // (e.g. 'NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT')
              dr: normalizeDr(rel.dr),
              order: colOrder++,
              fk_related_model_id: column.hm ? tnId : rtnId,
              system: column.system,
              meta: column.meta,
              description: formatLinkDbMapping(
                column.hm
                  ? {
                      kind: 'hm',
                      childTable: rel.tn,
                      fkColumn: rel.cn,
                      parentTable: rel.rtn,
                      parentPk: rel.rcn,
                    }
                  : {
                      kind: 'bt',
                      childTable: rel.tn,
                      fkColumn: rel.cn,
                      parentTable: rel.rtn,
                      parentPk: rel.rcn,
                    },
              ),
            });

            // nested relations data apis
            info.apiCount += 5;
          } catch (e) {
            console.log(e);
          }

          logger?.(`Populated meta for column '${column.title}'`);
        }
      });

      logger?.(`Populated meta for table '${table.title}'`);
    };
  });

  /* handle xc_tables update in parallel */
  await NcHelp.executeOperations(tableMetasInsert, source.type);
  await NcHelp.executeOperations(virtualColumnsInsert, source.type);
  await extractAndGenerateManyToManyRelations(context, Object.values(models2));

  let views: Array<{ order: number; table_name: string; title: string }> = (
    await sqlClient.viewList({
      schema: getSourceIntrospectionSchema(source),
    })
  )?.data?.list
    // ?.filter(({ tn }) => !IGNORE_TABLES.includes(tn))
    ?.map((v) => {
      v.order = ++order;
      v.table_name = v.view_name;
      v.title = getTableNameAlias(v.view_name, base.prefix, source);
      return v;
    });

  /* filter based on prefix */
  if (source.is_meta && base?.prefix) {
    views = tables.filter((t) => {
      return t?.tn?.startsWith(base?.prefix);
    });
  }

  info.viewsCount = views.length;

  const viewMetasInsert = views.map((table) => {
    return async () => {
      const columns = (
        await sqlClient.columnList({
          tn: table.table_name,
          schema: getSourceIntrospectionSchema(source),
        })
      )?.data?.list;

      mapDefaultDisplayValue(columns);

      /* create nc_models and its rows if it doesn't exists  */
      models2[table.table_name] = await Model.insert(
        context,
        base.id,
        source.id,
        {
          table_name: table.table_name,
          title: getTableNameAlias(table.table_name, base.prefix, source),
          // todo: sanitize
          type: ModelTypes.VIEW,
          order: table.order,
          user_id: userId,
        },
      );

      let colOrder = 1;

      // view apis
      info.apiCount += 2;

      for (const column of columns) {
        const uidt = getColumnUiType(source, column);
        await Column.insert(context, {
          fk_model_id: models2[table.table_name].id,
          ...column,
          meta: getIntrospectedColumnMeta(uidt, column),
          title: getColumnNameAlias(column.cn, source),
          order: colOrder++,
          uidt,
        });
      }

      logger?.(`Populated meta for view '${table.title}'`);
    };
  });

  await NcHelp.executeOperations(viewMetasInsert, source.type);

  await Model.clearListCache(context, {
    base_id: base.id,
    source_id: source.id,
  });

  // fix pv column for created grid views
  const models = await Model.list(context, {
    base_id: base.id,
    source_id: source.id,
  });

  for (const model of models) {
    const views = await model.getViews();
    for (const view of views) {
      if (view.type === ViewTypes.GRID) {
        await View.fixPVColumnForView(context, view.id);
      }
    }
  }

  const t1 = process.hrtime(t);
  const t2 = t1[0] + t1[1] / 1000000000;

  (info as any).timeTaken = t2.toFixed(1);

  logger?.(`Populating meta completed in ${t2.toFixed(1)}s`);

  return info;
}
