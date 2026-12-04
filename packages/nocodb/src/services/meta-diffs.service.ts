import { Injectable } from '@nestjs/common';
import {
  AppEvents,
  ClientType,
  isAIPromptCol,
  isLinksOrLTAR,
  isMMOrMMLike,
  isVirtualCol,
  MetaEventType,
  ModelTypes,
  RelationTypes,
  SqlUiFactory,
  UITypes,
} from 'nocodb-sdk';
import { pluralize, singularize } from 'inflection';
import type { UserType } from 'nocodb-sdk';
import type { LinksColumn, LinkToAnotherRecordColumn } from '~/models';
import type { NcContext } from '~/interface/config';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { MetaDependencyEventHandler } from '~/services/meta-dependency/event-handler.service';
import getColumnUiType, {
  getIntrospectedColumnMeta,
} from '~/helpers/getColumnUiType';
import getTableNameAlias, { getColumnNameAlias } from '~/helpers/getTableName';
import { getUniqueColumnAliasName } from '~/helpers/getUniqueName';
import mapDefaultDisplayValue from '~/helpers/mapDefaultDisplayValue';
import { repickDisplayValue } from '~/helpers/displayValueRepick';
import { NcError } from '~/helpers/catchError';
import { getSourceIntrospectionSchema, normalizeDr } from '~/helpers/dbHelpers';
import {
  detectColumnSchemaPropsChanged,
  generatedReadonlyUpdate,
  mergeIntrospectedInternalMeta,
  resolvePkAfterSync,
} from '~/services/meta-diffs/pk-preservation';
import { formatLinkDbMapping } from '~/helpers/formatLinkDbMapping';
import {
  belongsToLinkTitle,
  countFksToParent,
  hasManyLinkTitle,
} from '~/helpers/linkTitleFromFk';
import { getFormulasReferredTheColumn } from '~/helpers/formulaHelpers';
import {
  canLinkThroughJunction,
  excludeCompositeFkRelations,
  getNcSystemColumnUidts,
  mapNcSystemColumns,
  NC_CONVERTIBLE_SYSTEM_UIDTS,
} from '~/helpers/populateMeta';
import NcHelp from '~/utils/NcHelp';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import { CacheScope, MetaTable } from '~/utils/globals';
import { Base, Column, Model, Source } from '~/models';
import { pluralizeTitle } from '~/helpers/pluralizeTitle';

// todo:move enum and types
export enum MetaDiffType {
  TABLE_NEW = 'TABLE_NEW',
  TABLE_REMOVE = 'TABLE_REMOVE',
  TABLE_COLUMN_ADD = 'TABLE_COLUMN_ADD',
  TABLE_COLUMN_TYPE_CHANGE = 'TABLE_COLUMN_TYPE_CHANGE',
  TABLE_COLUMN_PROPS_CHANGED = 'TABLE_COLUMN_PROPS_CHANGED',
  TABLE_COLUMN_SYSTEM_FIELD = 'TABLE_COLUMN_SYSTEM_FIELD',
  TABLE_COLUMN_REMOVE = 'TABLE_COLUMN_REMOVE',
  VIEW_NEW = 'VIEW_NEW',
  VIEW_REMOVE = 'VIEW_REMOVE',
  VIEW_COLUMN_ADD = 'VIEW_COLUMN_ADD',
  VIEW_COLUMN_TYPE_CHANGE = 'VIEW_COLUMN_TYPE_CHANGE',
  VIEW_COLUMN_REMOVE = 'VIEW_COLUMN_REMOVE',
  TABLE_RELATION_ADD = 'TABLE_RELATION_ADD',
  TABLE_RELATION_REMOVE = 'TABLE_RELATION_REMOVE',
  TABLE_RELATION_CHANGED = 'TABLE_RELATION_CHANGED',
  TABLE_VIRTUAL_M2M_REMOVE = 'TABLE_VIRTUAL_M2M_REMOVE',
}

const applyChangesPriorityOrder = [
  MetaDiffType.VIEW_COLUMN_REMOVE,
  MetaDiffType.TABLE_RELATION_REMOVE,
];

type MetaDiff = {
  title?: string;
  table_name: string;
  source_id: string;
  type: ModelTypes;
  meta?: any;
  detectedChanges: Array<MetaDiffChange>;
};

type MetaDiffChange = {
  msg?: string;
  // type: MetaDiffType;
} & (
  | {
      type: MetaDiffType.TABLE_NEW | MetaDiffType.VIEW_NEW;
      tn?: string;
    }
  | {
      type: MetaDiffType.TABLE_REMOVE | MetaDiffType.VIEW_REMOVE;
      tn?: string;
      model?: Model;
      id?: string;
    }
  | {
      type: MetaDiffType.TABLE_COLUMN_ADD | MetaDiffType.VIEW_COLUMN_ADD;
      tn?: string;
      model?: Model;
      id?: string;
      cn: string;
      // set when the column is a NocoDB system column of a NocoDB-created table
      systemUidt?: UITypes;
    }
  | {
      type: MetaDiffType.TABLE_COLUMN_SYSTEM_FIELD;
      id?: string;
      cn: string;
      column: Column;
      uidt: UITypes;
    }
  | {
      type:
        | MetaDiffType.TABLE_COLUMN_TYPE_CHANGE
        | MetaDiffType.VIEW_COLUMN_TYPE_CHANGE
        | MetaDiffType.TABLE_COLUMN_REMOVE
        | MetaDiffType.VIEW_COLUMN_REMOVE;
      tn?: string;
      model?: Model;
      id?: string;
      cn: string;
      column: Column;
      colId?: string;
    }
  | {
      type: MetaDiffType.TABLE_RELATION_REMOVE;
      tn?: string;
      rtn?: string;
      cn?: string;
      rcn?: string;
      colId: string;
      column: Column;
    }
  | {
      type: MetaDiffType.TABLE_VIRTUAL_M2M_REMOVE;
      tn?: string;
      rtn?: string;
      cn?: string;
      rcn?: string;
      colId: string;
      column: Column;
    }
  | {
      type: MetaDiffType.TABLE_RELATION_ADD;
      tn?: string;
      rtn?: string;
      cn?: string;
      rcn?: string;
      relationType: RelationTypes;
      cstn?: string;
      dr?: string;
      // DB FKs from tn to rtn; above 1, Link titles name the FK column
      fkCountToParent?: number;
    }
  | {
      type: MetaDiffType.TABLE_COLUMN_PROPS_CHANGED;
      tn?: string;
      model?: Model;
      id?: string;
      cn: string;
      column: Column;
      colId?: string;
    }
  | {
      type: MetaDiffType.TABLE_RELATION_CHANGED;
      tn?: string;
      rtn?: string;
      cn?: string;
      rcn?: string;
      colId: string;
      column: Column;
      relationType: RelationTypes;
      dr: string | null;
    }
);

@Injectable()
export class MetaDiffsService {
  constructor(
    private appHooksService: AppHooksService,
    private metaDependencyEventHandler: MetaDependencyEventHandler,
  ) {}

  async getMetaDiff(
    context: NcContext,
    sqlClient,
    base: Base,
    source: Source,
  ): Promise<Array<MetaDiff>> {
    // if meta base then return empty array
    if (source.isMeta()) {
      return [];
    }

    // meta-diff introspects columns once per table (N+1). On Oracle each call is
    // a slow data-dictionary round-trip; hint the client to batch them into a
    // single schema-wide fetch (no-op for clients that don't implement it).
    if ('bulkColumnList' in sqlClient) {
      sqlClient.bulkColumnList = true;
    }

    const changes: Array<MetaDiff> = [];
    const virtualRelationColumns: Column<LinkToAnotherRecordColumn>[] = [];

    // @ts-ignore
    const tableList: Array<{ tn: string }> = (
      await sqlClient.tableList({
        schema: getSourceIntrospectionSchema(source),
      })
    )?.data?.list?.filter((t) => {
      if (base?.prefix && source.is_meta) {
        return t.tn?.startsWith(base?.prefix);
      }
      return true;
    });

    const colListRef = {};
    const oldMetas = await source.getModels();
    // @ts-ignore
    const oldTableMetas: Model[] = [];
    const oldViewMetas: Model[] = [];

    for (const model of oldMetas) {
      if (model.type === ModelTypes.TABLE) oldTableMetas.push(model);
      else if (model.type === ModelTypes.VIEW) oldViewMetas.push(model);
    }

    // @ts-ignore
    const relationList: Array<{
      tn: string;
      rtn: string;
      cn: string;
      rcn: string;
      found?: any;
      cstn?: string;
      dr?: string;
    }> = (
      await sqlClient.relationListAll({
        schema: getSourceIntrospectionSchema(source),
      })
    )?.data?.list;
    // Composite FKs still match links made before they were skipped, but never add one.
    const linkableRelations = excludeCompositeFkRelations(relationList);

    for (const table of tableList) {
      if (table.tn === 'nc_evolutions') continue;

      const oldMetaIdx = oldTableMetas.findIndex(
        (m) => m.table_name === table.tn,
      );

      // new table
      if (oldMetaIdx === -1) {
        changes.push({
          table_name: table.tn,
          source_id: source.id,
          type: ModelTypes.TABLE,
          detectedChanges: [
            {
              type: MetaDiffType.TABLE_NEW,
              msg: `New table`,
            },
          ],
        });
        continue;
      }

      const oldMeta = oldTableMetas[oldMetaIdx];

      oldTableMetas.splice(oldMetaIdx, 1);

      const tableProp: MetaDiff = {
        title: oldMeta.title,
        meta: oldMeta.meta,
        table_name: table.tn,
        source_id: source.id,
        type: ModelTypes.TABLE,
        detectedChanges: [],
      };
      changes.push(tableProp);

      // check for column change
      colListRef[table.tn] = (
        await sqlClient.columnList({
          tn: table.tn,
          schema: getSourceIntrospectionSchema(source),
        })
      )?.data?.list;

      await oldMeta.getColumns();

      // A NocoDB-created table: its system columns become system fields, unless
      // the table already has a system field of that type.
      const ncSystemUidts = getNcSystemColumnUidts(
        colListRef[table.tn].map((c) => c.cn),
      );
      const existingSystemUidts = new Set(
        oldMeta.columns.filter((c) => c.system).map((c) => c.uidt),
      );
      const getSystemUidt = (cn: string) => {
        const uidt = ncSystemUidts?.[cn];
        return uidt && !existingSystemUidts.has(uidt) ? uidt : undefined;
      };
      const tableColumns = [...oldMeta.columns];

      for (const column of colListRef[table.tn]) {
        const oldColIdx = oldMeta.columns.findIndex(
          (c) => c.column_name === column.cn,
        );

        // new table
        if (oldColIdx === -1) {
          tableProp.detectedChanges.push({
            type: MetaDiffType.TABLE_COLUMN_ADD,
            msg: `New column(${column.cn})`,
            cn: column.cn,
            id: oldMeta.id,
            systemUidt: getSystemUidt(column.cn),
          });
          continue;
        }

        const [oldCol] = oldMeta.columns.splice(oldColIdx, 1);

        const systemUidt = getSystemUidt(column.cn);
        // An already-synced field converts only to Order or Meta; a display value
        // column, or one other fields depend on, stays a regular field.
        if (
          systemUidt &&
          NC_CONVERTIBLE_SYSTEM_UIDTS.has(systemUidt) &&
          !oldCol.pv &&
          !(await this.hasTypeDependents(context, oldCol, tableColumns))
        ) {
          tableProp.detectedChanges.push({
            type: MetaDiffType.TABLE_COLUMN_SYSTEM_FIELD,
            msg: `Column is a NocoDB system field(${column.cn})`,
            cn: oldCol.column_name,
            id: oldMeta.id,
            column: oldCol,
            uidt: systemUidt,
          });
        }

        if (
          oldCol.dt !== column.dt ||
          // if mysql and data type is set or enum then compare dtxp as well
          (['mysql', 'mysql2'].includes(source.type) &&
            ['set', 'enum'].includes(column.dt) &&
            column.dtxp !== oldCol.dtxp) ||
          // PG native enum: dt stays 'USER-DEFINED' but option list can
          // change via ALTER TYPE ADD/RENAME VALUE, or the underlying enum
          // type itself can be swapped (different udt_name).
          (source.type === 'pg' &&
            column.udt_typtype === 'e' &&
            (column.dtxp !== oldCol.dtxp ||
              column.data_type_custom !==
                oldCol.internal_meta?.pg_enum_type_name))
        ) {
          tableProp.detectedChanges.push({
            type: MetaDiffType.TABLE_COLUMN_TYPE_CHANGE,
            msg: `Column type changed(${column.cn})`,
            cn: oldCol.column_name,
            id: oldMeta.id,
            column: oldCol,
          });
        }
        // Asymmetric on `pk` — preserve a user-set NocoDB PK across syncs.
        // See `~/services/meta-diffs/pk-preservation`.
        if (detectColumnSchemaPropsChanged(oldCol, column)) {
          tableProp.detectedChanges.push({
            type: MetaDiffType.TABLE_COLUMN_PROPS_CHANGED,
            msg: `Column properties changed (${column.cn})`,
            cn: oldCol.column_name,
            id: oldMeta.id,
            column: oldCol,
          });
        }
      }
      for (const column of oldMeta.columns) {
        if (
          (<UITypes[]>[
            UITypes.LinkToAnotherRecord,
            UITypes.Links,
            UITypes.Rollup,
            UITypes.Lookup,
            UITypes.Formula,
            UITypes.QrCode,
            UITypes.Barcode,
            UITypes.Button,
          ]).includes(column.uidt) ||
          isAIPromptCol(column) ||
          // skip alias columns of CreatedTime, LastModifiedTime, CreatedBy, LastModifiedBy
          ((<UITypes[]>[
            UITypes.CreatedTime,
            UITypes.LastModifiedTime,
            UITypes.LastModifiedBy,
            UITypes.CreatedBy,
          ]).includes(column.uidt) &&
            !column.system)
        ) {
          if (isLinksOrLTAR(column.uidt)) {
            virtualRelationColumns.push(column);
          }

          continue;
        }

        tableProp.detectedChanges.push({
          type: MetaDiffType.TABLE_COLUMN_REMOVE,
          msg: `Column removed(${column.column_name})`,
          cn: column.column_name,
          id: oldMeta.id,
          column: column,
          colId: column.id,
        });
      }
    }

    for (const model of oldTableMetas) {
      changes.push({
        table_name: model.table_name,
        meta: model.meta,
        source_id: source.id,
        type: ModelTypes.TABLE,
        detectedChanges: [
          {
            type: MetaDiffType.TABLE_REMOVE,
            msg: `Table removed`,
            tn: model.table_name,
            id: model.id,
            model,
          },
        ],
      });
    }

    // TABLE_RELATION_ADD apply skips a relation whose table is missing from
    // meta or has no PK; report only what it will link, else the add repeats forever.
    const syncedTableNames = new Set(tableList.map((t) => t.tn));
    const pkLessTableNames = new Set<string>();
    for (const model of oldMetas) {
      if (model.type !== ModelTypes.TABLE) continue;
      // fresh read: the column diff spliced model.columns. Same post-sync PK
      // rule as the removal check below.
      const columns = await model.getColumns(undefined, undefined, false);
      const dbCols = colListRef[model.table_name];
      if (!columns.some((c) => c.pk) && !dbCols?.some((c: any) => c.pk)) {
        pkLessTableNames.add(model.table_name);
      }
    }
    // a new table's model exists by the time links are added
    const isRelationLinkable = (relation: { tn: string; rtn: string }) =>
      [relation.tn, relation.rtn].every(
        (tn) => syncedTableNames.has(tn) && !pkLessTableNames.has(tn),
      );

    for (const relationCol of virtualRelationColumns) {
      const colOpt =
        await relationCol.getColOptions<LinkToAnotherRecordColumn>();
      const parentCol = await colOpt.getParentColumn();
      const childCol = await colOpt.getChildColumn();

      if (!parentCol || !childCol) {
        // Parent or child column is missing - mark relation for removal
        const ownerModel = await relationCol.getModel();
        if (ownerModel) {
          const ownerTable = changes.find(
            (t) => t.table_name === ownerModel.table_name,
          );
          if (ownerTable) {
            ownerTable.detectedChanges.push({
              type: MetaDiffType.TABLE_RELATION_REMOVE,
              msg: `Relation removed (${
                !parentCol ? 'parent' : 'child'
              } column missing)`,
              colId: relationCol.id,
              column: relationCol,
            });
          }
        }
        continue;
      }

      const parentModel = await parentCol.getModel();
      const childModel = await childCol.getModel();

      if (!parentModel || !childModel) {
        // Parent or child model is missing - mark relation for removal
        const ownerModel =
          parentModel || childModel || (await relationCol.getModel());
        if (ownerModel) {
          const ownerTable = changes.find(
            (t) => t.table_name === ownerModel.table_name,
          );
          if (ownerTable) {
            ownerTable.detectedChanges.push({
              type: MetaDiffType.TABLE_RELATION_REMOVE,
              msg: `Relation removed (${
                !parentModel ? 'parent' : 'child'
              } table missing)`,
              colId: relationCol.id,
              column: relationCol,
            });
          }
        }
        continue;
      }

      // If either side of the relation no longer has a primary key, the
      // LTAR is unusable — every read path that builds nested record JSON
      // dereferences `relatedModel.primaryKey.column_name` and crashes.
      // Mark it for removal so meta-sync naturally cleans up legacy bad
      // state (LTARs created before the prevention guard in
      // TABLE_RELATION_ADD shipped). The matching TABLE_RELATION_ADD path
      // skips creation while PKs are still missing, so this won't oscillate
      // — once the user re-flags `pk` (or the source schema gains a PK),
      // the next sync recreates the LTAR.
      //
      // Predict the post-sync pk state instead of reading only the stale
      // NocoDB metadata. A column-prop-changed apply earlier in this same
      // sync may set `pk:true` from what the sqlClient reports — without
      // this prediction, the LTAR-removal flag would be raised in the same
      // pass that's about to restore the pk, and the removal would still
      // apply later, undoing the recovery.
      await parentModel.getColumns();
      await childModel.getColumns();
      const hasPostSyncPk = (model: Model): boolean => {
        if (model.primaryKey) return true;
        const dbCols = colListRef[model.table_name];
        return !!(dbCols && dbCols.find((c: any) => c.pk));
      };
      const parentHasPk = hasPostSyncPk(parentModel);
      const childHasPk = hasPostSyncPk(childModel);
      if (!parentHasPk || !childHasPk) {
        const ownerModel = await relationCol.getModel();
        if (ownerModel) {
          const ownerTable = changes.find(
            (t) => t.table_name === ownerModel.table_name,
          );
          if (ownerTable) {
            ownerTable.detectedChanges.push({
              type: MetaDiffType.TABLE_RELATION_REMOVE,
              msg: `Relation removed (${
                !parentHasPk ? 'parent' : 'child'
              } table has no primary key)`,
              colId: relationCol.id,
              column: relationCol,
            });
          }
        }
        continue;
      }

      // many to many relation (or any v2 junction-table-based relation)
      if (isMMOrMMLike(relationCol)) {
        const m2mModel = await colOpt.getMMModel();

        if (!m2mModel) {
          // M2M model is missing - mark relation for removal
          const ownerTable = changes.find(
            (t) => t.table_name === childModel.table_name,
          );
          if (ownerTable) {
            ownerTable.detectedChanges.push({
              type: MetaDiffType.TABLE_VIRTUAL_M2M_REMOVE,
              msg: `Many to many removed (junction table missing)`,
              colId: relationCol.id,
              column: relationCol,
            });
          }
          continue;
        }

        const relatedTable = tableList.find(
          (t) => t.tn === parentModel.table_name,
        );
        const m2mTable = tableList.find((t) => t.tn === m2mModel.table_name);

        if (!relatedTable) {
          changes
            .find((t) => t.table_name === childModel.table_name)
            .detectedChanges.push({
              type: MetaDiffType.TABLE_VIRTUAL_M2M_REMOVE,
              msg: `Many to many removed(${parentModel.table_name} removed)`,
              colId: relationCol.id,
              column: relationCol,
            });
          continue;
        }
        if (!m2mTable) {
          changes
            .find((t) => t.table_name === childModel.table_name)
            .detectedChanges.push({
              type: MetaDiffType.TABLE_VIRTUAL_M2M_REMOVE,
              msg: `Many to many removed(${m2mModel.table_name} removed)`,
              colId: relationCol.id,
              column: relationCol,
            });
          continue;
        }

        // verify columns

        const cColumns = (colListRef[childModel.table_name] =
          colListRef[childModel.table_name] ||
          (
            await sqlClient.columnList({
              tn: childModel.table_name,
              schema: getSourceIntrospectionSchema(source),
            })
          )?.data?.list);

        const pColumns = (colListRef[parentModel.table_name] =
          colListRef[parentModel.table_name] ||
          (
            await sqlClient.columnList({
              tn: parentModel.table_name,
              schema: getSourceIntrospectionSchema(source),
            })
          )?.data?.list);

        const vColumns = (colListRef[m2mTable.tn] =
          colListRef[m2mTable.tn] ||
          (
            await sqlClient.columnList({
              tn: m2mTable.tn,
              schema: getSourceIntrospectionSchema(source),
            })
          )?.data?.list);

        const m2mChildCol = await colOpt.getMMChildColumn();
        const m2mParentCol = await colOpt.getMMParentColumn();

        if (
          pColumns.every((c) => c.cn !== parentCol.column_name) ||
          cColumns.every((c) => c.cn !== childCol.column_name) ||
          vColumns.every((c) => c.cn !== m2mChildCol.column_name) ||
          vColumns.every((c) => c.cn !== m2mParentCol.column_name)
        ) {
          changes
            .find((t) => t.table_name === childModel.table_name)
            .detectedChanges.push({
              type: MetaDiffType.TABLE_VIRTUAL_M2M_REMOVE,
              msg: `Many to many removed(One of the relation column removed)`,
              colId: relationCol.id,
              column: relationCol,
            });
        }

        continue;
      }

      if (relationCol.colOptions.virtual) continue;

      const dbRelation = relationList.find(
        (r) =>
          r.cn === childCol.column_name &&
          r.tn === childModel.table_name &&
          r.rcn === parentCol.column_name &&
          r.rtn === parentModel.table_name,
      );

      if (dbRelation) {
        dbRelation.found = dbRelation.found || {};

        if (dbRelation.found[colOpt.type]) {
          // todo: handle duplicate
        } else {
          dbRelation.found[colOpt.type] = true;
        }

        // detect ON DELETE changes on an existing FK — metadata stores
        // the raw DB rule (uppercased), so normalize both sides the same
        // way before comparing.
        const normalizedDbDr = normalizeDr(dbRelation.dr);
        const normalizedMetaDr = normalizeDr(colOpt.dr);
        if (normalizedDbDr !== normalizedMetaDr) {
          changes
            .find(
              (t) =>
                t.table_name ===
                (colOpt.type === RelationTypes.BELONGS_TO ||
                (colOpt.type === RelationTypes.ONE_TO_ONE &&
                  relationCol.meta?.bt)
                  ? childModel.table_name
                  : parentModel.table_name),
            )
            ?.detectedChanges.push({
              type: MetaDiffType.TABLE_RELATION_CHANGED,
              tn: childModel.table_name,
              rtn: parentModel.table_name,
              cn: childCol.column_name,
              rcn: parentCol.column_name,
              msg: `Relation ON DELETE changed`,
              colId: relationCol.id,
              column: relationCol,
              relationType: colOpt.type as RelationTypes,
              dr: normalizedDbDr,
            });
        }
      } else {
        changes
          .find(
            (t) =>
              t.table_name ===
              (colOpt.type === RelationTypes.BELONGS_TO ||
              (colOpt.type === RelationTypes.ONE_TO_ONE && relationCol.meta?.bt)
                ? childModel.table_name
                : parentModel.table_name),
          )
          .detectedChanges.push({
            type: MetaDiffType.TABLE_RELATION_REMOVE,
            tn: childModel.table_name,
            rtn: parentModel.table_name,
            cn: childCol.column_name,
            rcn: parentCol.column_name,
            msg: `Relation removed`,
            colId: relationCol.id,
            column: relationCol,
          });
      }
    }

    for (const relation of linkableRelations) {
      if (
        !relation?.found?.[RelationTypes.BELONGS_TO] &&
        !relation?.found?.[RelationTypes.ONE_TO_ONE] &&
        isRelationLinkable(relation)
      ) {
        changes
          .find((t) => t.table_name === relation.tn)
          ?.detectedChanges.push({
            type: MetaDiffType.TABLE_RELATION_ADD,
            tn: relation.tn,
            rtn: relation.rtn,
            cn: relation.cn,
            rcn: relation.rcn,
            msg: `New relation added`,
            relationType: RelationTypes.BELONGS_TO,
            cstn: relation.cstn,
            dr: normalizeDr(relation.dr),
            fkCountToParent: countFksToParent(
              relationList,
              relation.tn,
              relation.rtn,
            ),
          });
      }
      if (
        !relation?.found?.[RelationTypes.HAS_MANY] &&
        !relation?.found?.[RelationTypes.ONE_TO_ONE] &&
        isRelationLinkable(relation)
      ) {
        changes
          .find((t) => t.table_name === relation.rtn)
          ?.detectedChanges.push({
            type: MetaDiffType.TABLE_RELATION_ADD,
            tn: relation.tn,
            rtn: relation.rtn,
            cn: relation.cn,
            rcn: relation.rcn,
            msg: `New relation added`,
            relationType: RelationTypes.HAS_MANY,
            dr: normalizeDr(relation.dr),
            fkCountToParent: countFksToParent(
              relationList,
              relation.tn,
              relation.rtn,
            ),
          });
      }
    }

    // views
    // @ts-ignore
    const viewList: Array<{
      view_name: string;
      tn: string;
      type: 'view';
    }> = (
      await sqlClient.viewList({ schema: getSourceIntrospectionSchema(source) })
    )?.data?.list
      ?.map((v) => {
        v.type = 'view';
        v.tn = v.view_name;
        return v;
      })
      .filter((t) => {
        if (base?.prefix && source.is_meta) {
          return t.tn?.startsWith(base?.prefix);
        }
        return true;
      }); // @ts-ignore

    for (const view of viewList) {
      const oldMetaIdx = oldViewMetas.findIndex(
        (m) => m.table_name === view.tn,
      );

      // new table
      if (oldMetaIdx === -1) {
        changes.push({
          table_name: view.tn,
          source_id: source.id,
          type: ModelTypes.VIEW,
          detectedChanges: [
            {
              type: MetaDiffType.VIEW_NEW,
              msg: `New view`,
            },
          ],
        });
        continue;
      }

      const oldMeta = oldViewMetas[oldMetaIdx];

      oldViewMetas.splice(oldMetaIdx, 1);

      const tableProp: MetaDiff = {
        title: oldMeta.title,
        meta: oldMeta.meta,
        table_name: view.tn,
        source_id: source.id,
        type: ModelTypes.VIEW,
        detectedChanges: [],
      };
      changes.push(tableProp);

      // check for column change
      colListRef[view.tn] = (
        await sqlClient.columnList({
          tn: view.tn,
          schema: getSourceIntrospectionSchema(source),
        })
      )?.data?.list;

      await oldMeta.getColumns();

      for (const column of colListRef[view.tn]) {
        const oldColIdx = oldMeta.columns.findIndex(
          (c) => c.column_name === column.cn,
        );

        // new table
        if (oldColIdx === -1) {
          tableProp.detectedChanges.push({
            type: MetaDiffType.VIEW_COLUMN_ADD,
            msg: `New column(${column.cn})`,
            cn: column.cn,
            id: oldMeta.id,
          });
          continue;
        }

        const [oldCol] = oldMeta.columns.splice(oldColIdx, 1);

        if (
          oldCol.dt !== column.dt ||
          // if mysql and data type is set or enum then compare dtxp as well
          (['mysql', 'mysql2'].includes(source.type) &&
            ['set', 'enum'].includes(column.dt) &&
            column.dtxp !== oldCol.dtxp) ||
          // PG native enum: dt stays 'USER-DEFINED' but option list can
          // change via ALTER TYPE ADD/RENAME VALUE, or the underlying enum
          // type itself can be swapped (different udt_name).
          (source.type === 'pg' &&
            column.udt_typtype === 'e' &&
            (column.dtxp !== oldCol.dtxp ||
              column.data_type_custom !==
                oldCol.internal_meta?.pg_enum_type_name))
        ) {
          tableProp.detectedChanges.push({
            type: MetaDiffType.TABLE_COLUMN_TYPE_CHANGE,
            msg: `Column type changed(${column.cn})`,
            cn: oldCol.column_name,
            id: oldMeta.id,
            column: oldCol,
          });
        }
      }
      for (const column of oldMeta.columns) {
        if (
          [
            UITypes.LinkToAnotherRecord,
            UITypes.Rollup,
            UITypes.Lookup,
            UITypes.Formula,
            UITypes.Links,
            UITypes.QrCode,
            UITypes.Barcode,
          ].includes(column.uidt)
        ) {
          continue;
        }

        tableProp.detectedChanges.push({
          type: MetaDiffType.VIEW_COLUMN_REMOVE,
          msg: `Column removed(${column.column_name})`,
          cn: column.column_name,
          id: oldMeta.id,
          column: column,
          colId: column.id,
        });
      }
    }

    for (const model of oldViewMetas) {
      changes.push({
        table_name: model.table_name,
        meta: model.meta,
        source_id: source.id,
        type: ModelTypes.TABLE,
        detectedChanges: [
          {
            type: MetaDiffType.VIEW_REMOVE,
            msg: `Table removed`,
            tn: model.table_name,
            id: model.id,
            model,
          },
        ],
      });
    }

    return changes;
  }

  // The diff returned to the client (as the meta-diff job's return value)
  // only needs the display fields — `msg` and the table-level props. The
  // heavy `column`/`model` objects embedded in each change are used solely
  // by `syncBaseMeta`, which recomputes its own diff via `getMetaDiff`.
  // On large schemas those objects serialize to hundreds of MB and blow past
  // V8's max string length when Bull JSON-stringifies the return value,
  // permanently breaking meta-sync. Strip them from the response diff.
  private stripDiffForResponse(changes: Array<MetaDiff>): Array<MetaDiff> {
    return changes.map((change) => ({
      ...change,
      detectedChanges: change.detectedChanges.map(
        ({ column: _column, model: _model, ...rest }: any) => rest,
      ),
    }));
  }

  // Fields set up for the column's current type: a uidt change deletes its
  // QR/Barcode columns (Column.update) and retypes formulas, lookups, rollups
  // and filters over it.
  private async hasTypeDependents(
    context: NcContext,
    column: Column,
    tableColumns: Column[],
  ) {
    const ncMeta = Noco.ncMeta;
    const dependentRefs: Array<[MetaTable, string]> = [
      [MetaTable.COL_QRCODE, 'fk_qr_value_column_id'],
      [MetaTable.COL_BARCODE, 'fk_barcode_value_column_id'],
      [MetaTable.COL_LOOKUP, 'fk_lookup_column_id'],
      [MetaTable.COL_ROLLUP, 'fk_rollup_column_id'],
      [MetaTable.FILTER_EXP, 'fk_column_id'],
    ];
    for (const [table, fk] of dependentRefs) {
      const rows = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        table,
        { condition: { [fk]: column.id }, limit: 1 },
      );
      if (rows.length) return true;
    }

    // lookups and rollups in other bases, through this table's links
    for (const linkCol of tableColumns) {
      if (!isLinksOrLTAR(linkCol.uidt)) continue;
      const relatedBaseId = (
        await linkCol.getColOptions<LinkToAnotherRecordColumn>()
      )?.fk_related_base_id;
      if (!relatedBaseId || relatedBaseId === context.base_id) continue;
      for (const [table, fk] of dependentRefs.slice(2, 4)) {
        const rows = await ncMeta.metaList2(
          context.workspace_id,
          relatedBaseId,
          table,
          { condition: { [fk]: column.id }, limit: 1 },
        );
        if (rows.length) return true;
      }
    }

    return (
      (
        await getFormulasReferredTheColumn(context, {
          column,
          columns: tableColumns,
        })
      ).length > 0
    );
  }

  async metaDiff(context: NcContext, param: { baseId: string }) {
    const base = await Base.getWithInfo(context, param.baseId);
    let changes = [];
    for (const source of base.sources) {
      try {
        // skip meta base
        if (source.isMeta()) continue;

        // @ts-ignore
        const sqlClient = await NcConnectionMgrv2.getSqlClient(source);
        changes = changes.concat(
          await this.getMetaDiff(context, sqlClient, base, source),
        );
      } catch (e) {
        console.log(e);
      }
    }

    return this.stripDiffForResponse(changes);
  }

  async baseMetaDiff(
    context: NcContext,
    param: { baseId: string; sourceId: string; user: UserType },
  ) {
    const base = await Base.getWithInfo(context, param.baseId);
    const source = await Source.get(context, param.sourceId);

    let changes = [];

    const sqlClient = await NcConnectionMgrv2.getSqlClient(source);
    changes = await this.getMetaDiff(context, sqlClient, base, source);

    return this.stripDiffForResponse(changes);
  }

  async syncBaseMeta(
    context: NcContext,
    {
      base,
      source,
      throwOnFail = false,
      logger,
      user,
    }: {
      base: Base;
      source: Source;
      throwOnFail?: boolean;
      logger?: (message: string) => void;
      user: UserType;
    },
  ) {
    if (source.isMeta()) {
      if (throwOnFail) NcError.badRequest('Cannot sync meta source');
      return;
    }

    // Group queued virtual-column inserts by target model so callbacks
    // writing to the same model run sequentially. Without this, two
    // concurrent inserts targeting the same table can each compute the
    // same unique title against a stale snapshot.
    const virtualColumnInsertByTarget = new Map<
      string,
      Array<() => Promise<void>>
    >();

    logger?.(`Getting meta diff for ${source.alias}`);

    // @ts-ignore
    const sqlClient = await NcConnectionMgrv2.getSqlClient(source);
    const sqlUi = SqlUiFactory.create({ client: source.type ?? ClientType.PG });
    const changes = await this.getMetaDiff(context, sqlClient, base, source);

    /* Get all relations */
    // const relations = (await sqlClient.relationListAll())?.data?.list;

    for (const { table_name, detectedChanges } of changes) {
      // reorder changes to apply relation remove changes
      // before column remove to avoid foreign key constraint error
      detectedChanges.sort((a, b) => {
        return (
          applyChangesPriorityOrder.indexOf(b.type) -
          applyChangesPriorityOrder.indexOf(a.type)
        );
      });

      if (detectedChanges.length === 0) {
        logger?.(`No changes detected for ${table_name}`);
        continue;
      }

      logger?.(`Applying changes for ${table_name}`);

      for (const change of detectedChanges) {
        logger?.(`Applying change: ${change.msg}`);
        switch (change.type) {
          case MetaDiffType.TABLE_NEW:
            {
              const columns = (
                await sqlClient.columnList({
                  tn: table_name,
                  schema: getSourceIntrospectionSchema(source),
                })
              )?.data?.list?.map((c) => ({ ...c, column_name: c.cn }));

              mapNcSystemColumns(columns);
              mapDefaultDisplayValue(columns);

              const model = await Model.insert(context, base.id, source.id, {
                table_name: table_name,
                title: getTableNameAlias(
                  table_name,
                  source.is_meta ? base.prefix : '',
                  source,
                ),
                type: ModelTypes.TABLE,
                user_id: user.id,
              });

              for (const column of columns) {
                const uidt =
                  column.system && column.uidt
                    ? column.uidt
                    : getColumnUiType(source, column);
                await Column.insert(context, {
                  uidt,
                  fk_model_id: model.id,
                  ...column,
                  meta: getIntrospectedColumnMeta(uidt, column),
                  title: getColumnNameAlias(column.column_name, source),
                });
              }
            }
            break;
          case MetaDiffType.VIEW_NEW:
            {
              const columns = (
                await sqlClient.columnList({
                  tn: table_name,
                  schema: getSourceIntrospectionSchema(source),
                })
              )?.data?.list?.map((c) => ({ ...c, column_name: c.cn }));

              mapNcSystemColumns(columns);
              mapDefaultDisplayValue(columns);

              const model = await Model.insert(context, base.id, source.id, {
                table_name: table_name,
                title: getTableNameAlias(table_name, base.prefix, source),
                type: ModelTypes.VIEW,
                user_id: user.id,
              });

              for (const column of columns) {
                const uidt =
                  column.system && column.uidt
                    ? column.uidt
                    : getColumnUiType(source, column);
                await Column.insert(context, {
                  uidt,
                  fk_model_id: model.id,
                  ...column,
                  meta: getIntrospectedColumnMeta(uidt, column),
                  title: getColumnNameAlias(column.column_name, source),
                });
              }
            }
            break;
          case MetaDiffType.TABLE_REMOVE:
          case MetaDiffType.VIEW_REMOVE:
            {
              await change.model.delete();
            }
            break;
          case MetaDiffType.TABLE_COLUMN_ADD:
          case MetaDiffType.VIEW_COLUMN_ADD:
            {
              const columns = (
                await sqlClient.columnList({
                  tn: table_name,
                  schema: getSourceIntrospectionSchema(source),
                })
              )?.data?.list?.map((c) => ({ ...c, column_name: c.cn }));
              const column = columns.find((c) => c.cn === change.cn);
              if (change.systemUidt) {
                column.uidt = change.systemUidt;
                column.system = true;
              } else {
                column.uidt = getColumnUiType(source, column);
              }
              column.meta = getIntrospectedColumnMeta(column.uidt, column);
              //todo: inflection
              column.title = getColumnNameAlias(column.cn, source);
              await Column.insert(context, {
                fk_model_id: change.id,
                ...column,
              });
            }
            // update old
            // populateParams.tableNames.push({ tn });
            // populateParams.oldMetas[tn] = oldMetas.find(m => m.tn === tn);

            break;
          case MetaDiffType.TABLE_COLUMN_TYPE_CHANGE:
          case MetaDiffType.VIEW_COLUMN_TYPE_CHANGE:
            {
              const columns = (
                await sqlClient.columnList({
                  tn: table_name,
                  schema: getSourceIntrospectionSchema(source),
                })
              )?.data?.list?.map((c) => ({ ...c, column_name: c.cn }));
              const column = columns.find((c) => c.cn === change.cn);

              // `column` is a raw introspection row with no uidt — compare
              // against the stored one.
              const storedUidt = change.column.uidt;

              // A uidt still matching what introspection gave the old `dt` was
              // never customised, so it follows the DB (text -> varchar turns
              // LongText into SingleLineText). A user-chosen one is kept unless
              // the type family changes — the field-editor allowlists are too
              // narrow here (SingleSelect allows only `text`).
              const wasIntrospectedUidt =
                !!change.column.dt &&
                storedUidt === sqlUi.getMetaUIDataType(change.column);
              // PgUi types `numeric` and `money` as 'string'; Currency, Rating
              // etc. span int, numeric and float types, so all numbers are one
              // family.
              const typeFamily = (col) => {
                if (['numeric', 'money'].includes(col.dt?.toLowerCase()))
                  return 'number';
                const t = sqlUi.getAbstractType(col);
                if (t === 'text') return 'string';
                if (t === 'integer' || t === 'float') return 'number';
                return t;
              };

              if (
                wasIntrospectedUidt ||
                typeFamily(change.column) !== typeFamily(column)
              ) {
                column.uidt = sqlUi.getMetaUIDataType(column);
              }

              // only reached on a `dt` change (scale-only changes produce no diff);
              // a Decimal keeps a chosen precision, else takes the DB scale
              const meta = getIntrospectedColumnMeta(
                column.uidt ?? change.column.uidt,
                { dtxs: column.dtxs, meta: change.column.meta },
              );
              if (meta !== change.column.meta) column.meta = meta;

              column.title = change.column.title;
              column.internal_meta = mergeIntrospectedInternalMeta(
                change.column.internal_meta,
                column.internal_meta,
              );
              await Column.update(context, change.column.id, column);
            }
            break;
          case MetaDiffType.TABLE_COLUMN_PROPS_CHANGED:
            {
              const columns = (
                await sqlClient.columnList({ tn: table_name })
              )?.data?.list?.map((c) => ({ ...c, column_name: c.cn }));
              const colMeta = columns.find((c) => c.cn === change.cn);
              if (!colMeta) break;
              const { ai, rqd, un, unique } = colMeta;
              // pk asymmetry — see `~/services/meta-diffs/pk-preservation`.
              const pk = resolvePkAfterSync(change.column.pk, colMeta.pk);
              await Column.update(context, change.column.id, {
                pk,
                ai,
                rqd,
                un,
                unique,
                // From the stored column: a type change applied in this sync may have updated internal_meta.
                ...generatedReadonlyUpdate(
                  (await Column.get(context, { colId: change.column.id })) ??
                    change.column,
                  colMeta,
                ),
              });
            }
            break;
          case MetaDiffType.TABLE_COLUMN_SYSTEM_FIELD:
            // meta only: the DB type is unchanged
            await Column.update(context, change.column.id, {
              uidt: change.uidt,
              system: true,
            });
            break;
          case MetaDiffType.TABLE_COLUMN_REMOVE:
          case MetaDiffType.VIEW_COLUMN_REMOVE:
            await change.column.delete();
            await this.metaDependencyEventHandler.handleEvent(context, {
              eventType: MetaEventType.COLUMN_DELETED,
              oldEntity: change.column,
            });
            break;
          case MetaDiffType.TABLE_RELATION_REMOVE:
          case MetaDiffType.TABLE_VIRTUAL_M2M_REMOVE:
            await change.column.delete();
            await this.metaDependencyEventHandler.handleEvent(context, {
              eventType: MetaEventType.COLUMN_DELETED,
              oldEntity: change.column,
            });
            break;
          case MetaDiffType.TABLE_RELATION_CHANGED:
            {
              // update the LTAR column's stored dr in place — no column
              // recreation so filters/views/links keep referencing the
              // same colId.
              await Noco.ncMeta.metaUpdate(
                context.workspace_id,
                context.base_id,
                MetaTable.COL_RELATIONS,
                { dr: change.dr },
                { fk_column_id: change.colId },
              );
              await NocoCache.del(
                context,
                `${CacheScope.COL_RELATION}:${change.colId}`,
              );
              await NocoCache.del(
                context,
                `${CacheScope.COLUMN}:${change.colId}`,
              );
            }
            break;
          case MetaDiffType.TABLE_RELATION_ADD:
            {
              // Group by the model the virtual column will be inserted into:
              //   BELONGS_TO -> LTAR column on child table (change.tn)
              //   HAS_MANY   -> Links column on parent table (change.rtn)
              const targetTable =
                change.relationType === RelationTypes.BELONGS_TO
                  ? change.tn
                  : change.rtn;
              let group = virtualColumnInsertByTarget.get(targetTable);
              if (!group) {
                group = [];
                virtualColumnInsertByTarget.set(targetTable, group);
              }
              group.push(async () => {
                const parentModel = await Model.getByIdOrName(context, {
                  base_id: source.base_id,
                  source_id: source.id,
                  table_name: change.rtn,
                });
                const childModel = await Model.getByIdOrName(context, {
                  base_id: source.base_id,
                  source_id: source.id,
                  table_name: change.tn,
                });

                // Skip relation creation if either the parent or child table is missing.
                // This can happen if the database user has access limited to specific tables,
                // making it unable to create the relation. In such cases, we simply skip.
                if (!parentModel || !childModel) {
                  logger?.(
                    `Skipping relation creation for ${change.tn} and ${change.rtn} because one of the tables is missing or the database user lacks access.`,
                  );
                  return;
                }

                const parentCols = await parentModel.getColumns();
                const childCols = await childModel.getColumns();

                // Skip relation creation if either side has no primary key.
                // PK-less tables (e.g. PG junction tables without a PK
                // constraint) can't be addressed by row id, so cascading
                // deletes, link broadcasts, and undo all break downstream
                // (see delByPk, updateLinkedRecordsOnDelete). Leave them as
                // plain tables so the FK column is still imported, just
                // without the LTAR virtual column.
                if (!parentModel.primaryKey || !childModel.primaryKey) {
                  logger?.(
                    `Skipping relation creation between ${change.tn} and ${change.rtn} because one of the tables has no primary key.`,
                  );
                  return;
                }

                const parentCol = parentCols.find(
                  (c) => c.column_name === change.rcn,
                );
                const childCol = childCols.find(
                  (c) => c.column_name === change.cn,
                );

                // a hidden column cannot stay the display value
                await Column.update(context, childCol.id, {
                  ...childCol,
                  uidt: UITypes.ForeignKey,
                  system: true,
                  pv: false,
                });

                const dr = normalizeDr(change.dr);

                if (change.relationType === RelationTypes.BELONGS_TO) {
                  const title = getUniqueColumnAliasName(
                    childModel.columns,
                    belongsToLinkTitle({
                      parentTitle: `${
                        parentModel.title || parentModel.table_name
                      }`,
                      fkColumnTitle: childCol.title,
                      fkCountToParent: change.fkCountToParent,
                    }),
                  );
                  await Column.insert<LinkToAnotherRecordColumn>(context, {
                    uidt: UITypes.LinkToAnotherRecord,
                    title,
                    fk_model_id: childModel.id,
                    fk_related_model_id: parentModel.id,
                    type: RelationTypes.BELONGS_TO,
                    fk_parent_column_id: parentCol.id,
                    fk_child_column_id: childCol.id,
                    virtual: false,
                    fk_index_name: change.cstn,
                    dr,
                    description: formatLinkDbMapping({
                      kind: 'bt',
                      childTable: childModel.table_name,
                      fkColumn: childCol.column_name,
                      parentTable: parentModel.table_name,
                      parentPk: parentCol.column_name,
                    }),
                  });
                } else if (change.relationType === RelationTypes.HAS_MANY) {
                  // Uniqueness is checked against parentModel.columns — the
                  // model the column is inserted into. Sibling HAS_MANY
                  // inserts for the same parent are serialized below so each
                  // sees the previous insert when computing its title.
                  const title = getUniqueColumnAliasName(
                    parentModel.columns,
                    hasManyLinkTitle({
                      childTitle: pluralize(
                        childModel.title || childModel.table_name,
                      ),
                      fkColumnTitle: childCol.title,
                      fkCountToParent: change.fkCountToParent,
                    }),
                  );
                  await Column.insert<LinkToAnotherRecordColumn>(context, {
                    // External-source relations use LinkToAnotherRecord (LTAR),
                    // not the deprecated Links uidt. hm has no junction table,
                    // so the version heuristic resolves this to LTAR v1.
                    uidt: UITypes.LinkToAnotherRecord,
                    title,
                    fk_model_id: parentModel.id,
                    fk_related_model_id: childModel.id,
                    type: RelationTypes.HAS_MANY,
                    fk_parent_column_id: parentCol.id,
                    fk_child_column_id: childCol.id,
                    virtual: false,
                    fk_index_name: change.cstn,
                    dr,
                    meta: {
                      plural: pluralizeTitle(childModel.title),
                      singular: singularize(childModel.title),
                    },
                    description: formatLinkDbMapping({
                      kind: 'hm',
                      childTable: childModel.table_name,
                      fkColumn: childCol.column_name,
                      parentTable: parentModel.table_name,
                      parentPk: parentCol.column_name,
                    }),
                  });
                }

                // after the belongs-to link insert, so it can be picked. The
                // has-many pass runs in a parallel group and may have cleared
                // pv first, so a no-op repick (a pv still set) is the guard.
                if (change.relationType === RelationTypes.BELONGS_TO) {
                  const picked = await repickDisplayValue(
                    context,
                    childModel.id,
                  );
                  if (picked) {
                    await this.metaDependencyEventHandler.handleEvent(context, {
                      eventType: MetaEventType.COLUMN_PRIMARY_UPDATED,
                      oldEntity: childCol,
                      newEntity: await Column.get(context, {
                        colId: picked.id,
                      }),
                    });
                  }
                }
              });
            }
            break;
        }
      }
      logger?.(`Changes applied for ${table_name}`);
    }

    logger?.(`Processing virtual column changes`);

    // Run each per-target group sequentially so siblings inserting into the
    // same model see each other's columns when computing unique titles.
    // Different groups still run in parallel (via NcHelp.executeOperations).
    const targetGroupRunners: Array<() => Promise<void>> = [];
    for (const fns of virtualColumnInsertByTarget.values()) {
      targetGroupRunners.push(async () => {
        for (const fn of fns) {
          await fn();
        }
      });
    }
    await NcHelp.executeOperations(targetGroupRunners, source.type);

    logger?.(`Virtual column changes applied`);

    await Model.clearListCache(context, {
      base_id: base.id,
      source_id: source.id,
    });

    logger?.(`Processing many to many relation changes`);

    // populate m2m relations
    await this.extractAndGenerateManyToManyRelations(
      context,
      await source.getModels(),
    );

    logger?.(`Many to many relation changes applied`);
  }

  async metaDiffSync(
    context: NcContext,
    param: { baseId: string; logger?: (message: string) => void; req: any },
  ) {
    const base = await Base.getWithInfo(context, param.baseId);
    for (const source of base.sources) {
      await this.syncBaseMeta(context, {
        base,
        source,
        logger: param.logger,
        user: param.req.user,
      });
    }

    this.appHooksService.emit(AppEvents.META_DIFF_SYNC, {
      base,
      req: param.req,
      context,
    });

    return true;
  }

  async baseMetaDiffSync(
    context: NcContext,
    param: {
      baseId: string;
      sourceId: string;
      logger?: (message: string) => void;
      req: any;
    },
  ) {
    const base = await Base.getWithInfo(context, param.baseId);
    const source = await Source.get(context, param.sourceId);

    await this.syncBaseMeta(context, {
      base,
      source,
      throwOnFail: true,
      logger: param.logger,
      user: param.req.user,
    });

    this.appHooksService.emit(AppEvents.META_DIFF_SYNC, {
      base,
      source,
      req: param.req,
      context,
    });

    return true;
  }

  async isMMRelationExist(
    context: NcContext,
    model: Model,
    assocModel: Model,
    belongsToCol: Column<LinkToAnotherRecordColumn>,
  ) {
    let isExist = false;
    const colChildOpt =
      await belongsToCol.getColOptions<LinkToAnotherRecordColumn>();
    for (const col of await model.getColumns()) {
      if (isLinksOrLTAR(col.uidt)) {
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

  // @ts-ignore
  async extractAndGenerateManyToManyRelations(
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
          if (colOpt?.type === RelationTypes.BELONGS_TO)
            belongsToCols.push(col);
        }
      }

      // Wider junctions (extra data columns) must be keyed by the two FKs; they get the links but stay visible.
      const isHiddenJunction = normalColumns.length < 5;
      const isKeyedByFkPair = assocModel.primaryKeys.every((pk) =>
        belongsToCols.some((c) => c.colOptions?.fk_child_column_id === pk.id),
      );

      // todo: impl better method to identify m2m relation
      if (
        belongsToCols?.length === 2 &&
        assocModel.primaryKeys.length === 2 &&
        (isHiddenJunction ||
          (isKeyedByFkPair &&
            canLinkThroughJunction(normalColumns, belongsToCols)))
      ) {
        // Ensure colOptions are populated
        if (!belongsToCols[0].colOptions || !belongsToCols[1].colOptions) {
          // Skip if colOptions are missing (corrupted data)
          continue;
        }

        const modelA = await belongsToCols[0].colOptions.getRelatedTable();
        const modelB = await belongsToCols[1].colOptions.getRelatedTable();

        if (!modelA || !modelB) {
          // Skip if related models are missing (deleted or corrupted data)
          continue;
        }

        await modelA.getColumns();
        await modelB.getColumns();

        // check tableA already have the relation or not
        const isRelationAvailInA = await this.isMMRelationExist(
          context,
          modelA,
          assocModel,
          belongsToCols[0],
        );
        const isRelationAvailInB = await this.isMMRelationExist(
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

          await Column.insert<LinksColumn>(context, {
            title: getUniqueColumnAliasName(
              modelA.columns,
              pluralize(modelB.title),
            ),
            fk_model_id: modelA.id,
            fk_related_model_id: modelB.id,
            fk_mm_model_id: assocModel.id,
            fk_child_column_id: belongsToCols[0].colOptions.fk_parent_column_id,
            fk_parent_column_id:
              belongsToCols[1].colOptions.fk_parent_column_id,
            fk_mm_child_column_id:
              belongsToCols[0].colOptions.fk_child_column_id,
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

          await Column.insert<LinksColumn>(context, {
            title: getUniqueColumnAliasName(
              modelB.columns,
              pluralize(modelA.title),
            ),
            fk_model_id: modelB.id,
            fk_related_model_id: modelA.id,
            fk_mm_model_id: assocModel.id,
            fk_child_column_id: belongsToCols[1].colOptions.fk_parent_column_id,
            fk_parent_column_id:
              belongsToCols[0].colOptions.fk_parent_column_id,
            fk_mm_child_column_id:
              belongsToCols[1].colOptions.fk_child_column_id,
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

          if (!model) {
            // Skip if related model is missing
            continue;
          }

          for (const col of await model.getColumns()) {
            if (!isLinksOrLTAR(col.uidt)) continue;

            const colOpt1 =
              await col.getColOptions<LinkToAnotherRecordColumn>();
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
}
