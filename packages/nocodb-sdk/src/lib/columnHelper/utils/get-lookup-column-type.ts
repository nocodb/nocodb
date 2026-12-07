import { ColumnType, LinkToAnotherRecordType, LookupType } from '~/lib/Api';
import UITypes, {
  isBtLikeV2Junction,
  isLinksOrLTAR,
  isSupportedDisplayValueColumn,
} from '~/lib/UITypes';
import { LinksVersion, RelationTypes } from '~/lib/globals';
import { getMetaWithCompositeKey } from '~/lib/helpers/metaHelpers';

/**
 * A link whose Lookup yields one record per row: V2 bt/oo/mo, V1 bt and either
 * side of a V1 one-to-one. hm/mm look up as counts or nested arrays.
 */
export function isLinkToOneRecord(col: ColumnType | null | undefined) {
  if (!col || !isLinksOrLTAR(col) || !col.colOptions) return false;

  const opts = col.colOptions as LinkToAnotherRecordType;
  if (opts.version == LinksVersion.V2) return isBtLikeV2Junction(col);

  return (
    col.uidt === UITypes.LinkToAnotherRecord &&
    (opts.type === RelationTypes.BELONGS_TO ||
      opts.type === RelationTypes.ONE_TO_ONE)
  );
}

export interface LookupLeafParams {
  col: ColumnType;
  meta: { columns?: ColumnType[]; base_id?: string };
  metas: Record<string, any>;
  baseId?: string;
  visitedIds?: Set<string>;
}

interface LookupLeaf {
  column: ColumnType;
  // table the leaf column belongs to
  meta: { columns?: ColumnType[]; base_id?: string };
  baseId?: string;
}

function resolveLookupLeaf({
  col,
  meta,
  metas,
  baseId,
  visitedIds = new Set<string>(),
}: LookupLeafParams): LookupLeaf | null {
  const currentBaseId = baseId || meta?.base_id;

  const colOptions = col.colOptions as LookupType;
  const relationColumnOptions: any = colOptions.fk_relation_column_id
    ? meta?.columns?.find((c) => c.id === colOptions.fk_relation_column_id)
        ?.colOptions
    : null;
  const relatedBaseId =
    // A cross-base link's related table lives under its own base.
    relationColumnOptions?.fk_related_base_id || currentBaseId;
  const relatedTableMeta =
    relationColumnOptions?.fk_related_model_id &&
    getMetaWithCompositeKey(
      metas,
      relatedBaseId,
      relationColumnOptions.fk_related_model_id as string
    );

  const childColumn = relatedTableMeta?.columns.find(
    (c: ColumnType) => c.id === colOptions.fk_lookup_column_id
  ) as ColumnType | undefined;

  if (!childColumn) return null;

  // if child column is a lookup column, recurse to find the leaf column while
  // guarding against circular dependencies
  if (
    childColumn.uidt === UITypes.Lookup &&
    !visitedIds.has(childColumn.id) &&
    relatedTableMeta?.columns
  ) {
    visitedIds.add(childColumn.id);
    return resolveLookupLeaf({
      col: childColumn,
      meta: relatedTableMeta as { columns: ColumnType[]; base_id?: string },
      metas,
      baseId: relatedTableMeta?.base_id || relatedBaseId,
      visitedIds,
    });
  }

  return {
    column: childColumn,
    meta: relatedTableMeta,
    baseId: relatedTableMeta?.base_id || relatedBaseId,
  };
}

/**
 * Resolve the leaf column a Lookup ultimately points at, following nested Lookup
 * chains (Lookup -> Lookup -> … -> X). Returns the first non-Lookup target column
 * (which may itself be a Formula/Rollup/etc.), or null when it cannot be resolved
 * (e.g. external base, missing meta, circular chain).
 */
export function resolveLookupLeafColumn(
  params: LookupLeafParams
): ColumnType | null | undefined {
  return resolveLookupLeaf(params)?.column ?? null;
}

/**
 * The column a Link shows for each linked record: its custom display value
 * column, else the related table's display value.
 */
export function getLinkDisplayColumn(
  linkColumn: ColumnType,
  relatedTableMeta: { columns?: ColumnType[] } | null | undefined
): ColumnType | undefined {
  const columns = relatedTableMeta?.columns;
  if (!columns) return undefined;

  const customId = (linkColumn.colOptions as LinkToAnotherRecordType)
    ?.fk_display_value_column_id;

  // An unsupported custom column falls back to the display value, as the backend does
  return (
    (customId &&
      columns.find(
        (c) => c.id === customId && isSupportedDisplayValueColumn(c)
      )) ||
    columns.find((c) => c.pv)
  );
}

/**
 * For a Lookup whose chain ends at a Link: that Link and where its related
 * table's meta lives. Undefined when the chain ends elsewhere.
 */
export function resolveLookupLinkTarget(params: LookupLeafParams):
  | {
      linkColumn: ColumnType;
      relatedModelId: string;
      relatedBaseId?: string;
    }
  | undefined {
  const leaf = resolveLookupLeaf(params);
  if (!leaf || !isLinkToOneRecord(leaf.column)) return undefined;

  const linkOptions = leaf.column.colOptions as LinkToAnotherRecordType;
  if (!linkOptions?.fk_related_model_id) return undefined;

  return {
    linkColumn: leaf.column,
    relatedModelId: linkOptions.fk_related_model_id,
    relatedBaseId: linkOptions.fk_related_base_id || leaf.baseId,
  };
}

/**
 * For a Lookup whose chain ends at a Link, the related table's display column.
 * Values of such a Lookup are that table's record objects. Undefined when the
 * chain ends elsewhere, the related meta is not loaded, or the display column
 * is itself a link.
 */
export function resolveLookupLinkDisplayColumn(
  params: LookupLeafParams
): ColumnType | undefined {
  const target = resolveLookupLinkTarget(params);
  if (!target) return undefined;

  const relatedTableMeta = getMetaWithCompositeKey(
    params.metas,
    target.relatedBaseId,
    target.relatedModelId
  );

  const displayColumn = getLinkDisplayColumn(
    target.linkColumn,
    relatedTableMeta
  );
  if (!displayColumn || isLinksOrLTAR(displayColumn)) return undefined;

  return displayColumn;
}

/**
 * The first table a Lookup's chain needs that is not in `metas`: a table along
 * the chain, else the related table of the single-record Link it ends at.
 * Undefined when nothing is missing or the chain cannot be followed.
 */
export function getLookupChainMissingMeta(
  params: LookupLeafParams
): { baseId?: string; modelId: string } | undefined {
  const { metas, visitedIds = new Set<string>() } = params;
  let col = params.col;
  let meta = params.meta;
  let baseId = params.baseId || meta?.base_id;

  while (col?.uidt === UITypes.Lookup) {
    const colOptions = col.colOptions as LookupType;
    const relationOptions = meta?.columns?.find(
      (c) => c.id === colOptions?.fk_relation_column_id
    )?.colOptions as LinkToAnotherRecordType | undefined;
    if (!relationOptions?.fk_related_model_id) return undefined;

    const relatedBaseId = relationOptions.fk_related_base_id || baseId;
    const relatedMeta = getMetaWithCompositeKey(
      metas,
      relatedBaseId,
      relationOptions.fk_related_model_id
    );
    if (!relatedMeta) {
      return {
        baseId: relatedBaseId,
        modelId: relationOptions.fk_related_model_id,
      };
    }

    const child = relatedMeta.columns?.find(
      (c: ColumnType) => c.id === colOptions.fk_lookup_column_id
    );
    if (!child || visitedIds.has(child.id)) return undefined;
    visitedIds.add(child.id);

    col = child;
    meta = relatedMeta;
    baseId = relatedMeta.base_id || relatedBaseId;
  }

  if (!isLinkToOneRecord(col)) return undefined;

  const linkOptions = col.colOptions as LinkToAnotherRecordType;
  const relatedBaseId = linkOptions.fk_related_base_id || baseId;
  if (
    !linkOptions.fk_related_model_id ||
    getMetaWithCompositeKey(
      metas,
      relatedBaseId,
      linkOptions.fk_related_model_id
    )
  ) {
    return undefined;
  }

  return { baseId: relatedBaseId, modelId: linkOptions.fk_related_model_id };
}

/** Value of `displayColumn` in a linked record object. */
export function getLinkRecordDisplayValue(
  record: unknown,
  displayColumn: ColumnType
): unknown {
  if (!record || typeof record !== 'object' || Array.isArray(record))
    return record;

  const value = record as Record<string, unknown>;
  if (displayColumn.title && displayColumn.title in value)
    return value[displayColumn.title];

  return displayColumn.id ? value[displayColumn.id] : undefined;
}

export function getLookupColumnType(
  params: LookupLeafParams
): UITypes | null | undefined {
  return (resolveLookupLeafColumn(params)?.uidt as UITypes) || null;
}
