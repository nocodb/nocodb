import { customAlphabet } from 'nanoid';
import {
  isCreatedOrLastModifiedByCol,
  isCreatedOrLastModifiedTimeCol,
  isLinksOrLTAR,
  isMMOrMMLike,
  isNumericCol,
  isOrderCol,
  isSystemColumn,
  isVirtualCol,
  NcApiVersion,
  type NcContext,
  ncIsNull,
  ncIsNullOrUndefined,
  ncIsNumber,
  ncIsUndefined,
  parseProp,
  RelationTypes,
  UITypes,
} from 'nocodb-sdk';
import { v4 as uuidv4 } from 'uuid';
import Validator from 'validator';
import type { MetaService } from '~/meta/meta.service';
import type { Knex } from 'knex';
import type { SortType } from 'nocodb-sdk';
import type { BaseModelSqlv2 } from '~/db/BaseModelSqlv2';
import type { IBaseModelSqlV2 } from '~/db/IBaseModelSqlV2';
import type CustomKnex from '~/db/CustomKnex';
import type { XKnex } from '~/db/CustomKnex';
import type {
  XcFilter,
  XcFilterWithAlias,
} from '~/db/sql-data-mapper/lib/BaseModel';
import type { Filter, GridViewColumn } from '~/models';
import { swaggerSanitizeSchemaName } from '~/helpers/stringHelpers';
import { NcError } from '~/helpers/catchError';
import { defaultLimitConfig } from '~/helpers/extractLimitAndOffset';
import { isRealtimeEnabled } from '~/helpers/collabFlags';
import {
  LIST_ARG_ALIASES,
  resolveListArgAlias,
} from '~/helpers/listArgAliases';
import {
  Column,
  type LinkToAnotherRecordColumn,
  Model,
  Sort,
  Source,
  View,
} from '~/models';
import { excludeAttachmentProps } from '~/utils';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';

/**
 * Effective schema for metadata introspection (tableList / columnList /
 * relationListAll / viewList).
 *
 * External (non-meta, non-local) PG / MSSQL sources carry the schema under
 * `searchPath` (see `Model.ts` and `PgClient.get schema()`); meta / local
 * sources — and every other client type — keep it on `.schema`. Reading
 * `.schema` for an external PG source returns undefined, so introspection
 * silently falls back to `public` and ignores the configured schema.
 *
 * Gate on `isMeta()` (`is_meta || is_local`), NOT `isMeta(true, 1)` (which is
 * `is_local` only): an `is_meta` pg/mssql source (e.g. NC_DISABLE_PG_DATA_
 * REFLECTION) has `getConfig()` return the META db config, whose schema lives
 * on `.schema` (from `NC_DB ?schema=`), not `searchPath` — so it must take the
 * `.schema` branch, exactly as it did before this change.
 */
export function getSourceIntrospectionSchema(
  source: Source,
): string | undefined {
  if (
    !source?.isMeta?.() &&
    (source?.type === 'pg' || source?.type === 'mssql')
  ) {
    return source.getConfig()?.searchPath?.[0];
  }
  return source?.getConfig()?.schema;
}

export type QueryWithCte = {
  builder: string | Knex.QueryBuilder;
  applyCte: (qb: Knex.QueryBuilder) => void;
  /** PG only: the builder yields a JSON array (as text) of many values. */
  aggregated?: boolean;
};

export function concatKnexRaw(knex: CustomKnex, raws: Knex.Raw[]) {
  return knex.raw(raws.map(() => '?').join(' '), raws);
}

export function _wherePk(
  primaryKeys: Column[],
  id: unknown | unknown[],
  skipPkValidation = false,
) {
  const where: Record<string, unknown> = {};

  // if id object is provided use as it is
  if (id && typeof id === 'object' && !Array.isArray(id)) {
    // verify all pk columns are present in id object
    for (const pk of primaryKeys) {
      let key: string;
      if (pk.id in id) {
        key = pk.id;
      } else if (pk.title in id) {
        key = pk.title;
      } else if (pk.column_name in id) {
        key = pk.column_name;
      } else {
        NcError.badRequest(
          `Primary key column ${pk.title} not found in id object`,
        );
      }
      where[pk.column_name] = id[key];
      // validate value if auto-increment column
      // todo: add more validation based on column constraints
      if (!skipPkValidation && pk.ai && !/^\d+$/.test(id[key])) {
        NcError.invalidPrimaryKey(id[key], pk.title);
      }
    }

    return where;
  }

  let ids = id;

  if (Array.isArray(id)) {
    ids = id;
  } else if (primaryKeys.length === 1) {
    ids = [id];
  } else {
    ids = (id + '').split('___').map((val) => val.replaceAll('\\_', '_'));
  }

  // Reject incomplete composite ids up-front — otherwise knex builds a
  // WHERE with `undefined` bindings and throws a generic 500.
  if (!skipPkValidation && (ids as unknown[]).length < primaryKeys.length) {
    NcError.invalidPrimaryKey(id, primaryKeys.map((pk) => pk.title).join(','));
  }

  for (let i = 0; i < primaryKeys.length; ++i) {
    if (primaryKeys[i].dt === 'bytea') {
      // if column is bytea, then we need to encode the id to hex based on format
      // where[primaryKeys[i].column_name] =
      // (primaryKeys[i].meta?.format === 'hex' ? '\\x' : '') + ids[i];
      return (qb) => {
        qb.whereRaw(
          `?? = decode(?, '${
            primaryKeys[i].meta?.format === 'hex' ? 'hex' : 'escape'
          }')`,
          [primaryKeys[i].column_name, ids[i]],
        );
      };
    } else if (
      [UITypes.Decimal, UITypes.Number].includes(primaryKeys[i].uidt) ||
      (UITypes.ID === primaryKeys[i].uidt &&
        !parseProp(primaryKeys[i].meta)?.ag)
    ) {
      if (!ncIsNumber(Number(ids[i]))) {
        if (!skipPkValidation) {
          NcError.invalidPrimaryKey(ids[i], primaryKeys[i].title);
        }
      }
      where[primaryKeys[i].column_name] = ids[i];
      continue;
    }

    // Cast the id to string.
    const idAsString = ids[i] + '';
    // Check if the id is a UUID and the column is binary(16)
    const isUUIDBinary16 =
      primaryKeys[i].ct === 'binary(16)' &&
      (idAsString.length === 36 || idAsString.length === 32);
    // If the id is a UUID and the column is binary(16), convert the id to a Buffer. Otherwise, return null to indicate that the id is not a UUID.
    const idAsUUID = isUUIDBinary16
      ? idAsString.length === 32
        ? idAsString.replace(
            /(.{8})(.{4})(.{4})(.{4})(.{12})/,
            '$1-$2-$3-$4-$5',
          )
        : idAsString
      : null;

    where[primaryKeys[i].column_name] = idAsUUID
      ? Buffer.from(idAsUUID.replace(/-/g, ''), 'hex')
      : ids[i];
  }
  return where;
}

/** Split a composite-pk joined string (`"val1___val2"`) into the
 *  per-column values, un-escaping `\_` → `_` to match the inverse of
 *  `getCompositePkValue`. */
export function splitCompositePkString(id: string): string[] {
  return id.split('___').map((part) => part.replaceAll('\\_', '_'));
}

export function getCompositePkValue(
  primaryKeys: Column[],
  row,
  option?: {
    skipSubstitutingColumnIds?: boolean;
  },
) {
  if (row === null || row === undefined) {
    NcError.requiredFieldMissing(
      primaryKeys
        .map((c) => (option?.skipSubstitutingColumnIds ? c.id : c.title))
        .join(','),
    );
  }

  if (typeof row !== 'object') return row;

  const pkIdOrTitleKey = option?.skipSubstitutingColumnIds ? 'id' : 'title';
  if (primaryKeys.length > 1) {
    return primaryKeys
      .map((c) =>
        (row[c[pkIdOrTitleKey]] ?? row[c.column_name])
          ?.toString?.()
          .replaceAll('_', '\\_'),
      )
      .join('___');
  }

  return (
    primaryKeys[0] &&
    (row[primaryKeys[0][pkIdOrTitleKey]] ?? row[primaryKeys[0].column_name])
  );
}

/**
 * knex's oracledb dialect hardcodes the type of any value captured via a
 * `RETURNING ... INTO` clause to `oracledb.STRING` (see the dialect's
 * `prepBindings` — "Returning helper always use ROWID as string"). So a NUMBER
 * pk captured from an INSERT comes back as e.g. `"401"` instead of `401`, while
 * pg/mysql hand back native numbers. There is no driver/knex config knob for
 * this (`fetchAsString`/`fetchTypeHandler` only affect SELECT fetches, not DML
 * out-binds), so coerce numeric pk columns back to JS numbers at the capture
 * site to keep the inserted-record shape consistent across dialects.
 */
export function coerceOracleReturnedPk(value: any, column: Column): any {
  if (
    typeof value === 'string' &&
    value !== '' &&
    isNumericCol(column) &&
    !Number.isNaN(Number(value))
  ) {
    return Number(value);
  }
  return value;
}

export function getOppositeRelationType(
  type: RelationTypes | LinkToAnotherRecordColumn['type'],
) {
  if (type === RelationTypes.HAS_MANY) {
    return RelationTypes.BELONGS_TO;
  } else if (type === RelationTypes.BELONGS_TO) {
    return RelationTypes.HAS_MANY;
  } else if (type === RelationTypes.ONE_TO_MANY) {
    return RelationTypes.MANY_TO_ONE;
  } else if (type === RelationTypes.MANY_TO_ONE) {
    return RelationTypes.ONE_TO_MANY;
  }
  return type as RelationTypes;
}

/**
 * Decide whether NocoDB must proactively cascade a link-cleanup query
 * before deleting a row, based on the FK's stored `dr` (ON DELETE).
 *
 * - Meta sources: always cascade (no DB-level FK enforcement).
 * - External sources: cascade only when the FK is NO ACTION / RESTRICT
 *   (stored as 'NO ACTION'); otherwise trust the DB to handle it.
 * - `mm` columns do NOT carry `dr` themselves — resolve it from the
 *   junction's bt column pointing back to this model (matched via
 *   `fk_mm_child_column_id`).
 * - `bt` never triggers link-cleanup from this side.
 */
/**
 * Normalize a raw ON DELETE rule string from the DB/metadata
 * (e.g. 'NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT')
 * to a canonical trimmed + uppercased form, or `null` if empty.
 */
export function normalizeDr(dr: string | null | undefined): string | null {
  const v = (dr ?? '').toString().trim().toUpperCase();
  return v || null;
}

export async function shouldCascadeLinkCleanup(
  context: NcContext,
  params: {
    isMeta: boolean;
    relationType: 'hm' | 'mm' | 'bt' | string;
    colOptions: LinkToAnotherRecordColumn;
    mmContext: NcContext;
  },
): Promise<boolean> {
  const { isMeta, relationType, colOptions, mmContext } = params;

  if (isMeta) return true;
  if (relationType !== 'hm' && relationType !== 'mm') return false;

  let effectiveDr: string | null | undefined = colOptions.dr;

  if (relationType === 'mm') {
    const assocModel = await Model.get(mmContext, colOptions.fk_mm_model_id);
    if (!assocModel) return false;
    await assocModel.getColumns();
    effectiveDr = undefined;
    for (const c of assocModel.columns) {
      if (!isLinksOrLTAR(c)) continue;
      const opts = await c.getColOptions<LinkToAnotherRecordColumn>();
      if (
        opts?.type === 'bt' &&
        opts.fk_child_column_id === colOptions.fk_mm_child_column_id
      ) {
        effectiveDr = opts.dr;
        break;
      }
    }
  }

  // DB does not auto-cascade when ON DELETE is NO ACTION or RESTRICT;
  // in those cases we need to manually clean up link references.
  // When `dr` is absent from metadata (e.g. GUI-created LTARs never wrote it,
  // or virtual relations without a real FK), assume NO ACTION — this matches
  // the hardcoded `onDelete: 'NO ACTION'` used when creating the FK via
  // `relationCreate`, so manual cleanup runs and the delete succeeds.
  const normalized = normalizeDr(effectiveDr);
  if (!normalized) return true;
  return normalized === 'NO ACTION' || normalized === 'RESTRICT';
}

export async function getBaseModelSqlFromModelId({
  modelId,
  context,
  options = {},
}: {
  context: NcContext;
  modelId: string;
  options?: {
    transaction?: XKnex | Knex.Transaction;
    viewId?: string;
  };
}) {
  const model = await Model.get(context, modelId);
  const source = await Source.get(context, model.source_id);
  return await Model.getBaseModelSQL(context, {
    id: model.id,
    dbDriver: await NcConnectionMgrv2.get(source),
    transaction: options?.transaction,
    viewId: options?.viewId,
    source,
  });
}

// Audit logging is enabled by default unless explicitly disabled using NC_DISABLE_AUDIT=true
export function isDataAuditEnabled() {
  return process.env.NC_DISABLE_AUDIT !== 'true';
}

// Collaborative (Yjs) realtime editing of docs is enabled by default; set
// NC_DOCS_REALTIME=false to disable and fall back to debounced REST saves.
export function isDocsRealtimeEnabled() {
  return isRealtimeEnabled() && process.env.NC_DOCS_REALTIME !== 'false';
}

// Re-exported so existing callers keep their import path; the definition lives
// in a leaf module because the socket-layer coherence gate cannot reach this
// file (it imports the `~/models` barrel — load-time cycle).
export { isCollabRealtimeEnabled } from '~/helpers/collabFlags';

export function getRelatedLinksColumn(
  column: Column<LinkToAnotherRecordColumn>,
  relatedModel: Model,
) {
  return relatedModel.columns.find((c: Column) => {
    // Junction-based relations (V1 mm + every V2 link) match by swapping
    // fk_mm_parent_column_id and fk_mm_child_column_id between the two sides.
    if (isMMOrMMLike(column)) {
      return (
        column.colOptions.fk_mm_child_column_id ===
          c.colOptions?.fk_mm_parent_column_id &&
        column.colOptions.fk_mm_parent_column_id ===
          c.colOptions?.fk_mm_child_column_id
      );
    } else {
      return (
        column.colOptions.fk_child_column_id ===
          c.colOptions?.fk_child_column_id &&
        column.colOptions.fk_parent_column_id ===
          c.colOptions?.fk_parent_column_id
      );
    }
  });
}

/**
 * Both tables' link columns for a link write, for `broadcastLinkUpdates`: each table's broadcast
 * reads the one it holds. A missing or self-resolved mirror gives [], i.e. any link changed.
 */
export function touchedLinkColumnIds(
  columnId?: string | null,
  mirrorColumnId?: string | null,
): string[] {
  return columnId && mirrorColumnId && columnId !== mirrorColumnId
    ? [columnId, mirrorColumnId]
    : [];
}

/**
 * For rows linked to deleted records: their mirror column changed. On a self-referencing
 * table the mirror can resolve to the deleted side's own column, so it counts every link.
 */
export function linkedRecordColumnIds(
  entry: { model?: { id?: string } | null; colId?: string | null },
  sourceModelId: string,
): string[] {
  return entry.colId && entry.model?.id && entry.model.id !== sourceModelId
    ? [entry.colId]
    : [];
}

export function extractIdPropIfObjectOrReturn(id: any, prop: string) {
  return typeof id === 'object' ? id[prop] : id;
}

/**
 * Pick the inline link fields out of a payload and re-key them by column title
 * — the only key the nested-link writers look for. V3 accepts a field keyed by
 * title *or* column id, so every consumer has to resolve the key the same way
 * or the same payload behaves differently per code path.
 *
 * Key presence decides, not the value: an explicit `null` (unlink all) has to
 * be told apart from an absent field.
 */
export function extractLinkFieldsByTitle(
  data: Record<string, any>,
  linkColumns: { title: string; id: string; column_name?: string }[],
): Record<string, any> {
  const linkFields: Record<string, any> = {};

  for (const col of linkColumns) {
    const key = [col.title, col.id, col.column_name].find((k) => k in data);
    if (key === undefined) continue;
    linkFields[col.title] = data[key];
  }

  return linkFields;
}
export const nanoidv2 = customAlphabet(
  '1234567890abcdefghijklmnopqrstuvwxyz',
  14,
);

/** Columns a form-scoped write maps: the pks plus the form's own columns. */
export function formMappingColumns(
  model: Model,
  formColumns?: Column[] | null,
): Column[] | undefined {
  if (!formColumns) return undefined;
  return [...model.primaryKeys, ...formColumns.filter((c) => !c.pk)];
}

export async function populatePk(
  context: NcContext,
  model: Model,
  insertObj: any,
) {
  await model.getCachedColumns();
  for (const pkCol of model.primaryKeys) {
    if (!pkCol.meta?.ag || insertObj[pkCol.title]) continue;
    insertObj[pkCol.title] =
      pkCol.meta?.ag === 'nc' ? `rc_${nanoidv2()}` : uuidv4();
  }
}

export function checkColumnRequired(
  column: Column<any>,
  fields: string[],
  extractPkAndPv?: boolean,
  fk_display_value_column_id?: string | null,
) {
  // if primary key or foreign key included in fields, it's required
  if (column.pk || column.uidt === UITypes.ForeignKey) return true;

  if (extractPkAndPv && column.pv) return true;

  // keep the LTAR's custom display value column whenever we're extracting
  // pk/pv-only rows — treat it as if it were pv for downstream rendering
  if (
    extractPkAndPv &&
    fk_display_value_column_id &&
    column.id === fk_display_value_column_id
  )
    return true;

  // check fields defined and if not, then select all
  // if defined check if it is in the fields
  return !fields || fields.includes(column.title);
}

export async function getColumnName(
  context: NcContext,
  column: Column<any>,
  columns?: Column[],
) {
  if (
    !isCreatedOrLastModifiedTimeCol(column) &&
    !isCreatedOrLastModifiedByCol(column) &&
    !isOrderCol(column)
  )
    return column.column_name;
  columns =
    columns ||
    (await Column.list(context, { fk_model_id: column.fk_model_id }));

  switch (column.uidt) {
    case UITypes.CreatedTime: {
      const createdTimeSystemCol = columns.find(
        (col) => col.system && col.uidt === UITypes.CreatedTime,
      );
      if (createdTimeSystemCol) return createdTimeSystemCol.column_name;
      return column.column_name || 'created_at';
    }
    case UITypes.LastModifiedTime: {
      const lastModifiedTimeSystemCol = columns.find(
        (col) => col.system && col.uidt === UITypes.LastModifiedTime,
      );
      if (lastModifiedTimeSystemCol)
        return lastModifiedTimeSystemCol.column_name;
      return column.column_name || 'updated_at';
    }
    case UITypes.CreatedBy: {
      const createdBySystemCol = columns.find(
        (col) => col.system && col.uidt === UITypes.CreatedBy,
      );
      if (createdBySystemCol) return createdBySystemCol.column_name;
      return column.column_name || 'created_by';
    }
    case UITypes.LastModifiedBy: {
      const lastModifiedBySystemCol = columns.find(
        (col) => col.system && col.uidt === UITypes.LastModifiedBy,
      );
      if (lastModifiedBySystemCol) return lastModifiedBySystemCol.column_name;
      return column.column_name || 'updated_by';
    }
    case UITypes.Order: {
      const orderSystemCol = columns.find(
        (col) => col.system && col.uidt === UITypes.Order,
      );
      if (orderSystemCol) return orderSystemCol.column_name;
      return column.column_name || 'nc_order';
    }
    default:
      return column.column_name;
  }
}

export function getAs(column: Column) {
  return column.asId || column.id;
}

/**
 * Cache-key builder for display-value lookups.
 * Composite-key ids contain `_` and may collide once mapped to a single
 * string; callers are responsible for using `set()` carefully so the first
 * value isn't silently overwritten.
 */
export const displayValueMapKey = (props: {
  model: Model;
  id: any;
  displayColumn?: Column;
}): string => `${props.model.id}:${props.id}:${props.displayColumn?.id ?? ''}`;

export function replaceDynamicFieldWithValue(
  _row: any,
  _rowId,
  _tableColumns: Column[],
  _readByPk: typeof BaseModelSqlv2.prototype.readByPk,
  _queryParams?: Record<string, string>,
) {
  const replaceWithValue = async (conditions: Filter[]) => {
    return conditions;
  };
  return replaceWithValue;
}

export const isPrimitiveType = (val) =>
  typeof val === 'string' || typeof val === 'number';

export function transformObject(value, idToAliasMap) {
  if (ncIsNullOrUndefined(value)) {
    return value;
  }
  const result = {};
  Object.entries(value).forEach(([k, v]) => {
    const btAlias = idToAliasMap[k];
    if (btAlias) {
      result[btAlias] = v;
    } else {
      result[k] = v;
    }
  });
  return result;
}

export function extractSortsObject(
  context: NcContext,
  _sorts: string | string[] | { direction: string; field: string }[],
  aliasColObjMap: { [columnAlias: string]: Column },
  throwErrorIfInvalid = false,
  apiVersion?: NcApiVersion,
): Sort[] {
  if (!_sorts?.length) return;
  // Handle API V3 format: [{"direction": "asc", "field": "field_name"}, {"direction": "desc", "field": "field_id"}]
  if (apiVersion === NcApiVersion.V3) {
    try {
      _sorts = JSON.parse(_sorts as string);
    } catch (_e) {}
    if (!Array.isArray(_sorts)) _sorts = [_sorts];
    return (_sorts as { direction: string; field: string }[]).map((s) => {
      const sort: SortType = {
        direction: s.direction as 'asc' | 'desc' | 'count-desc' | 'count-asc',
        fk_column_id: aliasColObjMap[s.field]?.id,
      };
      if (throwErrorIfInvalid && !sort.fk_column_id) {
        NcError.get(context).fieldNotFound(s.field);
      }
      // Deliberately UNSTAMPED. The alias map may describe a related table in
      // another base, and sortV2 stamps an unstamped Sort with the context of
      // the base model it is applied to — which is the base the sort key must
      // resolve in. Stamping here would win over that and silently drop it.
      return new Sort(sort);
    });
  }

  // Handle V2 format
  let sorts = _sorts as string | string[];
  if (!Array.isArray(sorts)) sorts = sorts.split(/\s*,\s*/);

  return sorts.map((s) => {
    const sort: SortType = { direction: 'asc' };
    if (s.startsWith('-')) {
      sort.direction = 'desc';
      sort.fk_column_id = aliasColObjMap[s.slice(1)]?.id;
    } else if (s.startsWith('~-')) {
      sort.direction = 'count-desc';
      sort.fk_column_id = aliasColObjMap[s.slice(2)]?.id;
    } else if (s.startsWith('~+')) {
      sort.direction = 'count-asc';
      sort.fk_column_id = aliasColObjMap[s.slice(2)]?.id;
    }
    // replace + at the beginning if present
    else {
      sort.fk_column_id = aliasColObjMap[s.replace(/^\+/, '')]?.id;
    }

    if (throwErrorIfInvalid && !sort.fk_column_id) {
      const fieldNameOrId = s.replace(/^~?[+-]/, '');
      NcError.get(context).fieldNotFound(fieldNameOrId);
    }
    // Deliberately UNSTAMPED. The alias map may describe a related table in
    // another base, and sortV2 stamps an unstamped Sort with the context of
    // the base model it is applied to — which is the base the sort key must
    // resolve in. Stamping here would win over that and silently drop it.
    return new Sort(sort);
  });
}

export function applyPaginate(
  query,
  {
    limit = 25,
    offset = 0,
    ignoreLimit = false,
  }: XcFilter & { ignoreLimit?: boolean },
) {
  query.offset(offset);
  if (!ignoreLimit) query.limit(limit);
  return query;
}

export function haveFormulaColumn(columns: Column[]) {
  return columns.some((c) => c.uidt === UITypes.Formula);
}

/**
 * True when any Formula/Button column carries a stored error, or a Rollup one
 * the read fallback stored.
 *
 * Such a column compiles to `'ERR' as …` (or is dropped, for Button), so a plan
 * built now is poisoned. Caching it puts the model on the cache-hit path, which
 * returns before the columns are extracted — and the self-heal probe lives in
 * that extraction, so the column would stay broken until the hash expires
 * (NC_REDIS_TTL, 3 days) even after the source recovered.
 *
 * colOptions are NocoCache-backed, and this only runs on the plan-building
 * (cache-miss) path.
 */
export async function hasFlaggedFormulaColumn(
  context: NcContext,
  columns: Column[],
): Promise<boolean> {
  for (const col of columns) {
    if (
      col.uidt !== UITypes.Formula &&
      col.uidt !== UITypes.Button &&
      col.uidt !== UITypes.Rollup
    )
      continue;
    try {
      const colOptions = await col.getColOptions<{
        error?: string;
        data_error?: boolean;
      }>();
      // a rollup flagged from its data self-heals while compiling
      if (
        col.uidt === UITypes.Rollup ? colOptions?.data_error : colOptions?.error
      )
        return true;
    } catch {
      // a missing colOptions row is not a reason to skip caching
    }
  }
  return false;
}

/**
 * Returns a Knex where-clause callback that excludes soft-deleted records
 * using an alias-qualified column name. For use in subqueries where the
 * table is aliased (e.g. lookups, rollups, CTEs).
 *
 * Same gating as `getSoftDeleteFilter` (meta source, trash enabled).
 */
export async function getAliasedSoftDeleteFilter(
  baseModel: IBaseModelSqlV2,
  tableAlias: string,
): Promise<Knex.QueryCallback | null> {
  return baseModel.getSoftDeleteFilter(tableAlias);
}

export function shouldSkipField(
  fieldsSet,
  viewOrTableColumn,
  view,
  column,
  extractPkAndPv,
  pkAndPvOnly = false,
  fk_display_value_column_id?: string | null,
) {
  // skip row meta column
  if (column.uidt === UITypes.Meta) return true;
  // skip soft-delete column
  if (column.uidt === UITypes.Deleted) return true;
  if (fieldsSet && !pkAndPvOnly) {
    // relation reads still need the pk to resolve the row's own relations
    if (extractPkAndPv && column.pk) return false;
    return !fieldsSet.has(column.title) && !fieldsSet.has(column.id);
  } else {
    if (!pkAndPvOnly && column.system && isCreatedOrLastModifiedByCol(column))
      return true;
    if (!pkAndPvOnly && column.system && isOrderCol(column)) return true;
    if (!extractPkAndPv) {
      if (!(viewOrTableColumn instanceof Column)) {
        if (
          !(viewOrTableColumn as GridViewColumn)?.show &&
          !(column.rqd && !column.cdf && !column.ai) &&
          !column.pk &&
          column.uidt !== UITypes.ForeignKey
        )
          return true;
        if (
          !view?.show_system_fields &&
          column.uidt !== UITypes.ForeignKey &&
          !column.pk &&
          isSystemColumn(column)
        )
          return true;
      }
    }

    // skip all other columns if pkAndPvOnly passed as true,
    // but always keep the LTAR's custom display value column when requested
    if (
      pkAndPvOnly &&
      !column.pk &&
      !column.pv &&
      column.id !== fk_display_value_column_id &&
      !fieldsSet?.has(column.title) &&
      !fieldsSet?.has(column.id)
    )
      return true;

    return false;
  }
}

export async function getQueriedColumns(
  context: NcContext,
  {
    model,
    fieldsSet,
    view,
    extractPkAndPv,
    pkAndPvOnly,
    fk_display_value_column_id,
  }: {
    model?: Model;
    view?: View;
    fieldsSet?: Set<string>;
    extractPkAndPv?: boolean;
    pkAndPvOnly?: boolean;
    fk_display_value_column_id?: string | null;
  },
  ncMeta?: MetaService,
) {
  let viewOrTableColumns: Column[] | { fk_column_id?: string }[];
  const _columns = await model.getColumns(ncMeta);

  const viewColumns = view?.id && (await View.getColumns(context, view.id));
  if (viewColumns) {
    viewOrTableColumns = viewColumns
      .map((viewColumn) =>
        _columns.find((col) => col.id === viewColumn.fk_column_id),
      )
      .filter(Boolean);
  } else {
    viewOrTableColumns = _columns;
  }
  return viewOrTableColumns.filter(
    (viewOrTableColumn) =>
      !shouldSkipField(
        fieldsSet,
        viewOrTableColumn,
        view,
        viewOrTableColumn,
        extractPkAndPv || pkAndPvOnly,
        pkAndPvOnly,
        fk_display_value_column_id,
      ),
  );
}

export function getListArgs(
  args: XcFilterWithAlias,
  model: Model,
  {
    ignoreAssigningWildcardSelect = false,
    apiVersion = NcApiVersion.V2,
    nested = false,
  } = {},
): XcFilter {
  const obj: XcFilter = {};
  obj.where = resolveListArgAlias(args, LIST_ARG_ALIASES.where) || '';
  obj.having = args.having || args.h || '';
  obj.shuffle = args.shuffle || args.r || '';
  obj.condition = args.condition || args.c || {};
  obj.conditionGraph = args.conditionGraph || {};
  obj.page = args.page || args.p;
  if (apiVersion === NcApiVersion.V3 && nested) {
    if (args.nestedLimit) {
      obj.limit = obj.limit = Math.max(
        Math.min(
          Math.max(+args.nestedLimit, 0) || defaultLimitConfig.limitDefault,
          defaultLimitConfig.limitMax,
        ),
        defaultLimitConfig.limitMin,
      );
    } else {
      obj.limit = defaultLimitConfig.ltarV3Limit;
    }
  } else {
    obj.limit = Math.max(
      Math.min(
        Math.max(+(args?.limit || args?.l), 0) ||
          defaultLimitConfig.limitDefault,
        defaultLimitConfig.limitMax,
      ),
      defaultLimitConfig.limitMin,
    );
  }
  obj.offset = Math.max(+(args?.offset || args?.o) || 0, 0);
  if (obj.page) {
    obj.offset = (+obj.page - 1) * +obj.limit;
  }
  // a fractional or oversized `page` / `offset` must not reach the database
  if (!Number.isSafeInteger(Number(obj.offset)) || Number(obj.offset) < 0) {
    NcError.invalidOffsetValue(obj.offset);
  }
  obj.fields =
    resolveListArgAlias(args, LIST_ARG_ALIASES.fields) ||
    (ignoreAssigningWildcardSelect ? null : '*');
  obj.sort =
    resolveListArgAlias(args, LIST_ARG_ALIASES.sort) ||
    model.primaryKey?.[0]?.column_name;
  obj.pks = args?.pks;
  obj.aggregation = args.aggregation || [];
  obj.column_name = args.column_name;
  return obj;
}

export function extractIds(
  childIds: (string | number | Record<string, any>)[],
  isBt = false,
) {
  return (isBt ? childIds.slice(0, 1) : childIds).map((r) =>
    typeof r === 'object' ? JSON.stringify(r) : `${r}`,
  );
}

export function formatDataForAudit(
  data: Record<string, unknown>,
  columns: Column[],
) {
  if (!data || typeof data !== 'object') return data;
  const res = {};

  for (const column of columns) {
    if (isSystemColumn(column) || isVirtualCol(column)) continue;

    if (!(column.title in data)) {
      continue;
    }

    res[column.title] = data[column.title];

    // if multi-select column, convert string to array
    if (column.uidt === UITypes.MultiSelect) {
      if (res[column.title] && typeof res[column.title] === 'string') {
        res[column.title] = (res[column.title] as string).split(',');
      }
    }
    // if attachment then exclude signed url and thumbnail
    else if (column.uidt === UITypes.Attachment) {
      if (res[column.title] && Array.isArray(res[column.title])) {
        try {
          res[column.title] = (res[column.title] as any[]).map((attachment) =>
            excludeAttachmentProps(attachment),
          );
        } catch {
          // ignore
        }
      }
    }
  }

  return res;
}

export const validateFuncOnColumn = async ({
  value,
  column,
  apiVersion = NcApiVersion.V2,
  customValidators = {},
}: {
  value: any;
  column: Column;
  apiVersion?: NcApiVersion;
  customValidators?: Record<
    string,
    (str: string, options?: validator.IsFloatOptions) => boolean
  >;
}) => {
  if (column?.meta?.validate && column?.validate) {
    const validate = column.getValidators();
    const columnTitle = column.title;
    if (validate) {
      const { func, msg } = validate;
      for (let j = 0; j < func.length; ++j) {
        let fn = func[j];

        if (typeof func[j] === 'string') {
          fn = customValidators[func[j]] ?? Validator[func[j]];
        }

        const columnValue = value;
        const arg =
          typeof func[j] === 'string' ? columnValue + '' : columnValue;
        if (
          ![null, undefined, ''].includes(columnValue) &&
          !(fn.constructor.name === 'AsyncFunction' ? await fn(arg) : fn(arg))
        ) {
          if (apiVersion === NcApiVersion.V3) {
            NcError.invalidValueForField({
              value: columnValue,
              type: column.uidt,
              column: column.title,
            });
          }
          NcError.badRequest(
            msg[j]
              .replace(/\{VALUE}/g, columnValue)
              .replace(/\{cn}/g, columnTitle),
          );
        }
      }
    }
  }
};

export const isFilterValueConsistOf = <T extends string | string[]>(
  filterValue: T,
  needle: string,
  option?: {
    replace?: string;
  },
): { exists: boolean; value?: T } => {
  const evalNeedle = needle.toLowerCase().trim();

  if (Array.isArray(filterValue)) {
    // Array entries are not guaranteed to be strings — a link-row constraint
    // carries numeric ids, and only the optimised query path scans these.
    const arr = filterValue as unknown[];
    const matches = (k: unknown) =>
      typeof k === 'string' && k.toLowerCase().trim() === evalNeedle;
    const result = arr.some(matches);

    if (result && option?.replace) {
      const replaced = arr.map((k) => (matches(k) ? option.replace! : k));
      return { exists: true, value: replaced as T };
    }

    return { exists: result, value: filterValue };
  }

  if (typeof filterValue === 'string') {
    const parts = filterValue.split(',');
    const result = parts.some((k) => k.toLowerCase().trim() === evalNeedle);

    if (result && option?.replace) {
      const replaced = parts
        .map((k) =>
          k.toLowerCase().trim() === evalNeedle ? option.replace! : k,
        )
        .join(',');
      return { exists: true, value: replaced as T };
    }

    return { exists: result, value: filterValue };
  }

  return { exists: false };
};

export function generateRecursiveCTE(_params: {
  knex: CustomKnex;
  idColumnName: string;
  linkIdColumnName: string;
  selectingColumnName: string;
  cteTableName: string;
  // sourceTable can be a subquery, another CTE, or physical table
  sourceTable: string | Knex.QueryInterface | Knex.Raw;
  tableAlias?: string;
  direction?: 'id_to_link' | 'link_to_id';
  qb: Knex.QueryBuilder;
}) {
  return false;
}

/**
 * Anything these helpers can detect the underlying knex dialect from:
 *   - a `BaseModelSqlv2` ({@link IBaseModelSqlV2}) — answers via `.isMssql` /
 *     `.isOracle`, or its `.dbDriver`;
 *   - a raw knex object — instance ({@link CustomKnex}), query builder, or
 *     transaction — read via `.client.config.client`.
 */
export type DialectAware =
  | IBaseModelSqlV2
  | CustomKnex
  | Knex.QueryBuilder
  | Knex.Transaction;

/**
 * Detect whether a {@link DialectAware} resolves to mssql / oracle.
 *
 * `BaseModelSqlv2`-like objects answer directly via `.isMssql` / `.isOracle`.
 * For a raw Knex / QueryBuilder we read `config.client` — but that is NOT
 * always the dialect string: `CustomKnex` swaps it for a custom Client
 * *class* (MssqlClient / OracledbClient / …) before `knex()` is called, and
 * those classes pin `prototype.dialect`/`prototype.driverName` back to the
 * dialect name. Mirror `clientType()`'s resolution (CustomKnex.ts) so
 * detection survives the swap regardless of whether a model or a knex is
 * passed — otherwise these helpers silently fall back to the PG/MySQL branch
 * and emit `… = true` (→ "Invalid column name 'true'") on mssql/oracle.
 */
function detectBoolDialect(knexOrModel: DialectAware): {
  isMssql: boolean;
  isOracle: boolean;
} {
  const m = knexOrModel as Partial<{
    isMssql: boolean;
    isOracle: boolean;
    dbDriver: { client?: any };
    client: any;
  }>;

  if (typeof m.isMssql === 'boolean' || typeof m.isOracle === 'boolean') {
    return { isMssql: !!m.isMssql, isOracle: !!m.isOracle };
  }

  // knex instance / QueryBuilder / transaction: resolve from the Client. A
  // bare QueryBuilder's `client.config.client` doesn't always surface the
  // dialect string, so fall back to the Client instance's own `driverName` /
  // `dialect` (set on every knex Client, incl. the custom OracledbClient) —
  // otherwise mssql/oracle silently get the JS boolean `true`/`false`, which
  // they reject (`Invalid column name 'true'`).
  const clientInstance = m.client ?? m.dbDriver?.client;
  const rawClient = clientInstance?.config?.client;
  const clientProto = (
    rawClient as { prototype?: { dialect?: string; driverName?: string } }
  )?.prototype;
  const clientName =
    (typeof rawClient === 'string'
      ? rawClient
      : clientProto?.dialect ?? clientProto?.driverName) ??
    clientInstance?.driverName ??
    clientInstance?.dialect;
  return {
    isMssql: clientName === 'mssql',
    isOracle: clientName === 'oracledb',
  };
}

/**
 * Returns the dialect-correct value for a `bit`/`boolean` column
 * comparison or write — used by every soft-delete (`__nc_deleted`)
 * code path.
 *
 * MSSQL `bit` columns can't compare against or accept the bare T-SQL
 * identifiers `true` / `false` that knex inlines for JS booleans
 * ("Invalid column name 'true'" / `'false'`). Use 1/0 instead.
 *
 * PG `boolean` columns reject `boolean = integer` — pg needs the real
 * boolean literal. MySQL `tinyint(1)` and SQLite numeric-bool tolerate
 * both; we keep them on `true`/`false` for consistency.
 *
 * Oracle stores booleans as `NUMBER(1)` (no SQL BOOLEAN before 23ai) and
 * node-oracledb can't bind a JS boolean against a NUMBER column — use 1/0
 * like mssql.
 */
export function deletedColValue(
  knexOrModel: DialectAware,
  isDeleted: boolean,
): boolean | number {
  const { isMssql, isOracle } = detectBoolDialect(knexOrModel);
  return isMssql || isOracle ? (isDeleted ? 1 : 0) : isDeleted;
}

/**
 * Dialect-aware SQL literal text for a boolean. Use this when the value must
 * be inlined into a `whereRaw` / `orWhereRaw` / `raw` string (i.e. it MUST
 * NOT become a `?` binding placeholder, otherwise it collides with other
 * `?` placeholders in the same fragment — see the comment on
 * `getAliasedSoftDeleteFilter` for the rollup/formula failure mode).
 *
 *  - MSSQL: `bit` has no boolean literal — use `0` / `1`.
 *  - Oracle: booleans live in `NUMBER(1)` and `TRUE`/`FALSE` literals only
 *    exist from 23ai — use `0` / `1`.
 *  - PG / MySQL / SQLite: `false` / `true` works.
 *
 * Primary user is the soft-delete (`__nc_deleted`) family of queries, but
 * any code path inlining a bool into a `raw` template can use this — e.g.
 * `COALESCE(??, ${boolSqlLiteral(baseModel, false)})` on Checkbox.
 */
export function boolSqlLiteral(
  knexOrModel: DialectAware,
  value: boolean,
): string {
  const { isMssql, isOracle } = detectBoolDialect(knexOrModel);
  if (isMssql || isOracle) return value ? '1' : '0';
  return value ? 'true' : 'false';
}

export const dataWrapper = (data: any) => {
  return {
    getByColumnNameTitleOrId: (column: {
      column_name: string;
      id: string;
      title: string;
    }) => {
      if (Object.hasOwn(data, column.column_name)) {
        return data[column.column_name];
      }

      if (Object.hasOwn(data, column.title)) {
        return data[column.title];
      }

      if (Object.hasOwn(data, column.id)) {
        return data[column.id];
      }

      return undefined;
    },
    getByTitleOrId: (column: { id: string; title: string }) => {
      if (Object.hasOwn(data, column.title)) {
        return data[column.title];
      }

      if (Object.hasOwn(data, column.id)) {
        return data[column.id];
      }

      return undefined;
    },
    getColumnKeyName: (column: {
      column_name: string;
      id: string;
      title: string;
    }) => {
      if (!ncIsNullOrUndefined(data?.[column.column_name])) {
        return column.column_name;
      }
      if (!ncIsNullOrUndefined(data?.[column.title])) {
        return column.title;
      }
      return column.id;
    },

    extractPksValue: (model: Model, asString: boolean = false) => {
      // if data is not object return as it is
      if (!data || typeof data !== 'object') {
        if (asString && !ncIsNull(data) && !ncIsUndefined(data)) {
          return `${data}`;
        }
        return data;
      }

      // data can be still inserted without PK

      // if composite primary key return an object with all the primary keys
      if (model.primaryKeys.length > 1) {
        const pkValues = {};
        for (const pk of model.primaryKeys) {
          pkValues[pk.title] =
            data[pk.title] ?? data[pk.column_name] ?? data[pk.id];
        }
        return asString
          ? Object.values(pkValues)
              .map((val) => val?.toString?.().replaceAll('_', '\\_'))
              .join('___')
          : pkValues;
      } else if (model.primaryKey) {
        let pkValue;
        if (typeof data === 'object') {
          pkValue =
            data[model.primaryKey.title] ??
            data[model.primaryKey.column_name] ??
            data[model.primaryKey.id];
        } else {
          pkValue = data;
        }
        if (pkValue !== undefined) return asString ? `${pkValue}` : pkValue;
      } else {
        return 'N/A';
      }
    },
  };
};

// Helper method to transform object keys using the alias map
export function transformObjectKeys(
  obj: Record<string, any>,
  aliasMap: Record<string, string>,
  // ids of link columns: their values are linked records whose keys are renamed too
  linkColumnIds?: Set<string>,
): Record<string, any> {
  if (!obj || typeof obj !== 'object') return obj;

  const result = {};
  Object.entries(obj).forEach(([key, value]) => {
    const alias = aliasMap[key];
    result[alias || key] =
      linkColumnIds?.has(key) && value && typeof value === 'object'
        ? Array.isArray(value)
          ? value.map((v) => transformObjectKeys(v, aliasMap, linkColumnIds))
          : transformObjectKeys(value, aliasMap, linkColumnIds)
        : value;
  });
  return result;
}

/**
 * Get database-specific array aggregation expression for team roles or similar use cases
 * Returns a Knex raw expression that aggregates distinct values into an array/JSON array
 * based on the database client (PostgreSQL, MySQL, SQLite)
 *
 * @param knex - Knex instance
 * @param knexConnection - Knex connection instance (to get client type)
 * @param columnName - Column name to aggregate (e.g., 'wta.roles')
 * @param alias - Alias for the aggregated column
 * @returns Knex raw expression for array aggregation
 */
export function getArrayAggExpression(
  knex: CustomKnex,
  knexConnection: any,
  columnName: string,
  alias: string,
): Knex.Raw {
  const client =
    knexConnection.clientType?.() ?? knexConnection.client.config.client;

  // Note: columnName and alias are controlled by our code, so it's safe to use directly
  const exprMap: Record<string, string> = {
    pg: `ARRAY_AGG(DISTINCT ${columnName}) FILTER (WHERE ${columnName} IS NOT NULL) AS ${alias}`,
    // JSON_EXTRACT(.., '$') rather than CAST(.. AS JSON): MariaDB has no JSON cast target
    mysql2: `JSON_EXTRACT(CONCAT('[', GROUP_CONCAT(DISTINCT CONCAT('"', ${columnName}, '"')), ']'), '$') AS ${alias}`,
    sqlite3: `json_group_array(DISTINCT ${columnName}) AS ${alias}`,
  };

  // fallback to mysql2 query
  return knex.raw(exprMap[client] || exprMap.mysql2);
}

export function swaggerGetSourcePrefix(source?: Source) {
  return source?.isMeta()
    ? ''
    : `${swaggerSanitizeSchemaName(source?.alias || 'Source')}_`;
}
