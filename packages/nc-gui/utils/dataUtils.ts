import {
  NC_ERROR_SENTINEL,
  RelationTypes,
  UITypes,
  canEncodeQueryFilterToken,
  dateFormats,
  encodeQueryFilterClause,
  getEffectiveDisplayColumn,
  getLinkRecordDisplayValue,
  getNumberFormat,
  getRenderAsTextFunForUiType,
  getRollupColumnMeta,
  getRollupFormulaDisplayColumn,
  integerPreservingRollupFunctions,
  integerRollupFunctions,
  isAIPromptCol,
  isBtLikeV2Junction,
  isCreatedOrLastModifiedByCol,
  isCreatedOrLastModifiedTimeCol,
  isIntegerUiType,
  isLinkV2,
  isLinksOrLTAR,
  isRollupFormula,
  isSystemColumn,
  isValidValue,
  isVirtualCol,
  ncIsArray,
  ncIsNumber,
  parseDecimalValue,
  parseIntValue,
  parseProp,
  resolveCurrentUserToken,
  resolveLookupDisplay,
  restoreEarlyYear,
  getLookupColumnType as sdkGetLookupColumnType,
  validateRowFilters as sdkValidateRowFilters,
  timeFormats,
} from 'nocodb-sdk'
import type {
  AIRecordType,
  ButtonType,
  ColumnType,
  FilterType,
  FormulaType,
  LinkToAnotherRecordType,
  LookupType,
  RollupType,
  TableType,
} from 'nocodb-sdk'
import dayjs from 'dayjs'
import { decode as decodeHtmlEntities } from 'html-entities'
import { isColumnRequiredAndNull, isReadonlyDataCol } from './columnUtils'
import { getFormulaListItems, isFormulaListResult, resolveFormulaReferencedColumn } from './formulaDotPathUtils'
import { cachedDateText, localOffsetKey } from '~/utils/dateTextCache'
import { parseFlexibleDate } from '~/utils/datetimeUtils'
import { LINKED_RECORD_MAX_DEPTH } from '~/utils/linkedRecordDisplay'
import type { GetMetaParams } from '~/composables/useMetas'
import type { PendingLtarOp } from '~/utils/ltarDeferredOps'
import { resolveDeferredSingleTargetValue } from '~/utils/ltarDeferredOps'

export { isValidValue }

/** Query for the grid's data save calls; `allowFormerMembers` lets a paste keep users removed from the workspace. */
export const dataSaveQuery = ({ allowFormerMembers }: { allowFormerMembers?: boolean } = {}) => ({
  typecast: 'true',
  ...(allowFormerMembers ? { allowFormerMembers: 'true' } : {}),
})

// Core PK extraction from pre-filtered PK columns — avoids re-filtering on every call.
export const extractPkFromPkColumns = (row: Record<string, any>, pkCols: ColumnType[]) => {
  if (!row || !pkCols.length) return null

  // if multiple pk columns, join them with ___ and escape _ in id values with \_ to avoid conflicts
  if (pkCols.length > 1) {
    return pkCols.map((c) => row?.[c.title!]?.toString?.().replaceAll('_', '\\_') ?? null).join('___')
  }

  const id = row?.[pkCols[0].title!] ?? null
  return id === null ? null : `${id}`
}

export const extractPkFromRow = (row: Record<string, any>, columns: ColumnType[]) => {
  if (!row || !columns) return null

  return extractPkFromPkColumns(
    row,
    columns.filter((c: Required<ColumnType>) => c.pk),
  )
}

export const rowPkData = (row: Record<string, any>, columns: ColumnType[]) => {
  const pkData: Record<string, string> = {}
  const pks = columns?.filter((c) => c.pk)
  if (row && pks && pks.length) {
    for (const pk of pks) {
      if (pk.title) pkData[pk.title] = row[pk.title]
    }
  }
  return pkData
}

export const getRowHash = (row: Record<string, any>) => {
  return MD5(JSON.stringify(row))
}

export const extractPk = (columns: ColumnType[]) => {
  if (!columns && !Array.isArray(columns)) return null
  return columns
    .filter((c) => c.pk)
    .map((c) => c.title)
    .join('___')
}

export const findIndexByPk = (pk: Record<string, string>, data: Row[]) => {
  for (const [i, row] of Object.entries(data)) {
    if (Object.keys(pk).every((k) => pk[k] === row.row[k])) {
      return parseInt(i)
    }
  }
  return -1
}

/** The link field on the related table that points back through the same relation. */
export function findReverseLinkColumn(
  ltarColumn: ColumnType | null | undefined,
  relatedMeta: TableType | null | undefined,
  currentTableId: string | null | undefined,
): ColumnType | undefined {
  const colOpt = ltarColumn?.colOptions as LinkToAnotherRecordType | undefined
  if (!ltarColumn || !colOpt || !relatedMeta?.columns || !currentTableId) return

  return relatedMeta.columns.find((col) => {
    // On a self-link the column itself also passes the checks below; only its reverse may match.
    if (!isLinksOrLTAR(col) || col.id === ltarColumn.id) return false
    const colOpt1 = col?.colOptions as LinkToAnotherRecordType
    if (colOpt1?.fk_related_model_id !== currentTableId) return false

    // V2 relations (OM/MO/OO/MM) all store fk_parent/fk_child inverted between
    // the paired columns — same shape as V1 MM. V1 HM/BT/OO store them straight.
    const isJunctionShape =
      (colOpt.type === RelationTypes.MANY_TO_MANY && colOpt1?.type === RelationTypes.MANY_TO_MANY) ||
      (isLinkV2(ltarColumn) && isLinkV2(col))

    if (isJunctionShape) {
      return (
        colOpt.fk_parent_column_id === colOpt1.fk_child_column_id &&
        colOpt.fk_child_column_id === colOpt1.fk_parent_column_id &&
        colOpt.fk_mm_model_id === colOpt1.fk_mm_model_id
      )
    }

    return colOpt.fk_parent_column_id === colOpt1.fk_parent_column_id && colOpt.fk_child_column_id === colOpt1.fk_child_column_id
  })
}

/**
 * `where` that filters the related table to the records linked to `rowId`, through the reverse
 * link's `.Id`. Undefined when that filter can't be built or wouldn't match by id.
 */
export function buildLinkedRecordsWhere(
  ltarColumn: ColumnType | null | undefined,
  currentMeta: TableType | null | undefined,
  relatedMeta: TableType | null | undefined,
  rowId: string | null | undefined,
): string | undefined {
  if (!rowId || !currentMeta?.id) return
  // The backend matches `.Id` on the first PK only.
  if (currentMeta.columns?.filter((c) => c.pk).length !== 1) return

  const reverseColumn = findReverseLinkColumn(ltarColumn, relatedMeta, currentMeta.id)
  if (!reverseColumn?.title || !canEncodeQueryFilterToken(reverseColumn.title)) return
  // A view-limited link usually hides the PK there, and the backend then matches `.Id` on the display value.
  if ((reverseColumn.colOptions as LinkToAnotherRecordType | undefined)?.fk_target_view_id) return

  // `@` selects the parser that understands quoted field names.
  return `@${encodeQueryFilterClause(`${reverseColumn.title}.Id`, 'eq', rowId)}`
}

/**
 * Compute the pre-fill state for a new record opened from a LTAR "New record"
 * button (LinkedItems or UnLinkedItems panel).
 *
 * Finds the back-reference column in the related table and seeds it with the
 * parent row so the junction row is written on save.
 *
 * @param ltarColumn   The LTAR column the panel belongs to (injectedColumn)
 * @param relatedMeta  Metadata of the related table (relatedTableMeta)
 * @param currentTableId  ID of the current (parent) table (meta.id)
 * @param rowData      The raw data object of the current row (row.value.row)
 * @param isNewRow     Whether the current row itself is a new, unsaved row
 */
export function computeLtarNewRowState(
  ltarColumn: ColumnType | null | undefined,
  relatedMeta: TableType | null | undefined,
  currentTableId: string | null | undefined,
  rowData: Record<string, any> | null | undefined,
  isNewRow: boolean,
): Record<string, any> {
  if (isNewRow || !ltarColumn || !relatedMeta?.columns || !currentTableId) return {}

  const colInRelatedTable = findReverseLinkColumn(ltarColumn, relatedMeta, currentTableId)
  if (!colInRelatedTable) return {}
  const relatedTableColOpt = colInRelatedTable?.colOptions as LinkToAnotherRecordType
  if (!relatedTableColOpt) return {}

  // V1 BT and V2 single-record junction relations (MO, OO) hold one record.
  const isSingleRecord = relatedTableColOpt.type === RelationTypes.BELONGS_TO || isBtLikeV2Junction(colInRelatedTable)

  return {
    [colInRelatedTable.title as string]: isSingleRecord ? rowData : rowData && [rowData],
  }
}

/** The link's foreign key is on the row itself, so the linked record has to exist before the row. */
export function isLtarFkOnRow(column: ColumnType | null | undefined): boolean {
  if (!column || isLinkV2(column)) return false
  const type = (column.colOptions as LinkToAnotherRecordType | undefined)?.type
  return type === RelationTypes.BELONGS_TO || (type === RelationTypes.ONE_TO_ONE && !!parseProp(column.meta)?.bt)
}

/**
 * Split a new row's buffered links into links to existing records and blueprints (records
 * to create once the row exists). A column holding blueprints maps to the remaining links,
 * or `undefined`, so spreading `links` over the row payload drops them.
 */
export function splitLtarBlueprints(ltarState: Record<string, any> | null | undefined) {
  const links: Record<string, any> = {}
  const blueprints: Record<string, Record<string, any>[]> = {}

  for (const [title, value] of Object.entries(ltarState ?? {})) {
    const items = Array.isArray(value) ? value : [value]
    const pending = items.filter((item) => item?._isBlueprint)
    if (!pending.length) {
      links[title] = value
      continue
    }
    blueprints[title] = pending
    links[title] = Array.isArray(value) ? value.filter((item) => !item?._isBlueprint) : undefined
  }

  return { links, blueprints }
}

type LtarBlueprints = Record<string, Record<string, any>[]>

/** The link column and related table a blueprint is created in; throws when either is missing. */
async function resolveBlueprintTarget(
  meta: TableType,
  title: string,
  getMeta: (params: GetMetaParams) => Promise<TableType | null>,
) {
  const column = meta.columns?.find((c) => c.title === title)
  const colOptions = column?.colOptions as LinkToAnotherRecordType | undefined
  const relatedMeta =
    column && colOptions?.fk_related_model_id
      ? await getMeta({ baseId: colOptions.fk_related_base_id || meta.base_id!, tableIdOrTitle: colOptions.fk_related_model_id })
      : null
  if (!column || !relatedMeta)
    throw new Error(`Records linked in "${title}" could not be created: the linked table is unavailable`)
  return { column, relatedMeta }
}

/** Insert payload for one blueprint, linked back to `record`, and the blueprints nested in it. */
async function prepareBlueprint(
  { column, relatedMeta }: { column: ColumnType; relatedMeta: TableType },
  meta: TableType,
  record: Record<string, any>,
  blueprint: Record<string, any>,
  getMeta: (params: GetMetaParams) => Promise<TableType | null>,
) {
  const { _isBlueprint, _ltarState, ...row } = blueprint
  const nested = splitLtarBlueprints(_ltarState)
  const linkState = { ...nested.links, ...computeLtarNewRowState(column, relatedMeta, meta.id, record, false) }
  const { insertObj, missingRequiredColumns } = await populateInsertObject({
    meta: relatedMeta,
    ltarState: linkState,
    getMeta,
    row,
  })
  // Link values copied from the row are display mirrors; the buffered state is what links.
  for (const col of relatedMeta.columns ?? []) if (isLinksOrLTAR(col)) delete insertObj[col.title!]

  return { payload: { ...insertObj, ...linkState }, missingRequiredColumns, nestedBlueprints: nested.blueprints }
}

/**
 * Check the blueprints buffered on a new row before the row is saved: each linked table must be
 * available and each record must have its required fields. Throws with every problem found.
 */
export async function validateLtarBlueprints({
  meta,
  blueprints,
  getMeta,
}: {
  meta: TableType
  blueprints: LtarBlueprints
  getMeta: (params: GetMetaParams) => Promise<TableType | null>
}): Promise<void> {
  const problems: string[] = []

  const visit = async (parentMeta: TableType, parentBlueprints: LtarBlueprints) => {
    // Stands in for the unsaved row, so a foreign key derived from it isn't reported missing.
    const placeholder = Object.fromEntries((parentMeta.columns ?? []).map((c) => [c.title!, '__nc_pending__']))

    for (const [title, items] of Object.entries(parentBlueprints)) {
      let target
      try {
        target = await resolveBlueprintTarget(parentMeta, title, getMeta)
      } catch (e: any) {
        problems.push(e.message)
        continue
      }

      for (const blueprint of items) {
        const { missingRequiredColumns, nestedBlueprints } = await prepareBlueprint(
          target,
          parentMeta,
          placeholder,
          blueprint,
          getMeta,
        )
        if (missingRequiredColumns.size) {
          problems.push(
            `${target.relatedMeta.title || title}: missing required field(s) ${[...missingRequiredColumns].join(', ')}`,
          )
        }
        await visit(target.relatedMeta, nestedBlueprints)
      }
    }
  }

  await visit(meta, blueprints)

  if (problems.length) throw new Error(problems.join('; '))
}

/** A blueprint whose record could not be created; `record` is its display value, if any. */
export interface LtarBlueprintError {
  table: string
  record: string
  error: unknown
}

/** How the user would recognise a blueprint: its display value. */
function blueprintLabel(relatedMeta: TableType | null, blueprint: Record<string, any>) {
  const pv = relatedMeta?.columns?.find((c) => c.pv)
  const value = pv ? blueprint[pv.title!] : undefined
  return value !== null && value !== undefined && value !== '' ? String(value) : ''
}

/**
 * Create the blueprints buffered on a row, each linked back to the now saved `record`.
 * Returns the records created per link column, every error, and the top-level blueprints that
 * failed, with their data, so they can be kept on the row for a retry. A nested blueprint that fails is only reported: the record it
 * belongs to now exists, so it can be added from that record.
 */
export async function createLtarBlueprints({
  meta,
  record,
  blueprints,
  getMeta,
  createRecord,
}: {
  meta: TableType
  record: Record<string, any>
  blueprints: LtarBlueprints
  getMeta: (params: GetMetaParams) => Promise<TableType | null>
  createRecord: (meta: TableType, data: Record<string, any>) => Promise<Record<string, any>>
}): Promise<{ created: LtarBlueprints; errors: LtarBlueprintError[]; failed: LtarBlueprints }> {
  const created: LtarBlueprints = {}
  const errors: LtarBlueprintError[] = []
  const failed: LtarBlueprints = {}

  for (const [title, items] of Object.entries(blueprints)) {
    let target
    try {
      target = await resolveBlueprintTarget(meta, title, getMeta)
    } catch (error) {
      for (const blueprint of items) errors.push({ table: title, record: blueprintLabel(null, blueprint), error })
      failed[title] = [...items]
      continue
    }

    const table = target.relatedMeta.title || title

    for (const blueprint of items) {
      let createdRecord
      let nestedBlueprints: LtarBlueprints
      try {
        const prepared = await prepareBlueprint(target, meta, record, blueprint, getMeta)
        nestedBlueprints = prepared.nestedBlueprints
        createdRecord = await createRecord(target.relatedMeta, prepared.payload)
        ;(created[title] ??= []).push(createdRecord)
      } catch (error) {
        errors.push({ table, record: blueprintLabel(target.relatedMeta, blueprint), error })
        ;(failed[title] ??= []).push(blueprint)
        continue
      }

      const nested = await createLtarBlueprints({
        meta: target.relatedMeta,
        record: createdRecord,
        blueprints: nestedBlueprints,
        getMeta,
        createRecord,
      })
      errors.push(...nested.errors)
    }
  }

  return { created, errors, failed }
}

/**
 * Turn an existing row's queued belongs-to link edits into FK values for
 * the row's own update, so the FKs and the other fields are written in one UPDATE (a table CHECK
 * can tie a field to an FK, and writing each link on its own fails it).
 * A single link or unlink with no other change stays queued, keeping its link audit and hooks, and
 * so does a link whose referenced value can't be found, including when reading it fails: the
 * fields still save, and the link is sent on its own after them.
 */
export async function foldFkOnRowLtarOps({
  meta,
  queue,
  hasOtherFields,
  getMeta,
  readRelatedRecord,
}: {
  meta: TableType
  queue: PendingLtarOp[]
  hasOtherFields: boolean
  getMeta: (params: GetMetaParams) => Promise<TableType | null>
  readRelatedRecord: (relatedMeta: TableType, rowId: string) => Promise<Record<string, any> | null | undefined>
}): Promise<{
  /** FK column title → value, to merge into the update payload */
  payload: Record<string, any>
  /** Link column title → its linked record after the update (null when unlinked) */
  linked: Record<string, Record<string, any> | null>
  /** Link columns whose queued ops the payload replaces */
  columnIds: string[]
}> {
  const result = {
    payload: {} as Record<string, any>,
    linked: {} as Record<string, Record<string, any> | null>,
    columnIds: [] as string[],
  }
  const columns = meta.columns ?? []

  const fkColumns = [...new Set(queue.map((o) => o.columnId))]
    .map((id) => columns.find((c) => c.id === id))
    // Not one-to-one: linking one also clears the FK on the row the record was linked to before.
    .filter(
      (c): c is ColumnType => isLtarFkOnRow(c) && (c!.colOptions as LinkToAnotherRecordType).type === RelationTypes.BELONGS_TO,
    )

  // One link/unlink is one UPDATE either way; an unlink + link replayed is two, the first with the FK null.
  const isLoneOp = !hasOtherFields && fkColumns.length === 1 && queue.filter((o) => o.columnId === fkColumns[0].id).length === 1
  if (!fkColumns.length || isLoneOp) return result

  for (const column of fkColumns) {
    const colOpt = column.colOptions as LinkToAnotherRecordType
    const childCol = columns.find((c) => c.id === colOpt.fk_child_column_id)
    const relatedMeta = await getMeta({
      baseId: colOpt.fk_related_base_id || meta.base_id!,
      tableIdOrTitle: colOpt.fk_related_model_id!,
    }).catch(() => null)
    const parentCol = relatedMeta?.columns?.find((c) => c.id === colOpt.fk_parent_column_id)
    if (!childCol?.title || !parentCol?.title || !relatedMeta) continue

    const target = resolveDeferredSingleTargetValue(queue, column.id!, null)
    let value = null
    if (target) {
      value = target[parentCol.title]
      // The picker loads the primary key, not always the referenced column
      if (value === undefined) {
        const lastLink = queue.findLast((o) => o.columnId === column.id && o.op === 'link')!
        const related = await readRelatedRecord(relatedMeta, lastLink.relatedRowId).catch(() => null)
        value = related?.[parentCol.title]
      }
      if (value === undefined || value === null) continue
    }

    result.payload[childCol.title] = value
    result.linked[column.title!] = target
    result.columnIds.push(column.id!)
  }

  return result
}

// a function to populate insert object and verify if all required fields are present
export async function populateInsertObject({
  getMeta,
  row,
  meta,
  ltarState,
  throwError,
  allowNullFieldIds = [],
}: {
  meta: TableType
  ltarState: Record<string, any>
  getMeta: (params: GetMetaParams) => Promise<TableType | null>
  row: Record<string, any>
  throwError?: boolean
  allowNullFieldIds?: string[]
}) {
  const missingRequiredColumns = new Set<string>()

  // `meta` can be transiently undefined (e.g. table meta cleared during
  // navigation/teardown while a deferred save fires) — bail gracefully instead
  // of throwing `Cannot read properties of undefined (reading 'columns')`.
  if (!meta?.columns) {
    return { missingRequiredColumns, insertObj: {} }
  }

  const insertObj: Record<string, any> = {}

  // Pass 1 — derive belongs-to FKs from their linked records. A new row never
  // carries the raw FK, and doing this before the column walk keeps the result
  // independent of whether the FK column is listed before or after its link
  // (listed after, it used to be overwritten with `undefined` and reported as a
  // missing required column, #14844).
  const linkedFkTitles = new Set<string>()

  for (const col of meta.columns) {
    // Belongs-to, and the one-to-one side that holds the foreign key
    if (!ltarState || col.uidt !== UITypes.LinkToAnotherRecord || !isLtarFkOnRow(col)) {
      continue
    }

    const linked = ltarState[col.title!] || row?.[col.title!]
    // A one-to-one link can arrive as a one-record list
    const ltarVal = Array.isArray(linked) ? linked[0] : linked
    if (!ltarVal) continue

    const colOpt = <LinkToAnotherRecordType>col.colOptions
    const childCol = meta.columns.find((c) => colOpt.fk_child_column_id === c.id)
    const relatedBaseId = (colOpt as any)?.fk_related_base_id || meta.base_id
    const relatedTableMeta = (await getMeta({ baseId: relatedBaseId!, tableIdOrTitle: colOpt.fk_related_model_id! })) as TableType
    const parentCol = relatedTableMeta?.columns?.find((c) => c.id === colOpt.fk_parent_column_id)
    if (!childCol || !parentCol) continue

    const fkValue = ltarVal[parentCol.title!]
    insertObj[childCol.title!] = fkValue
    if (fkValue !== null && fkValue !== undefined) linkedFkTitles.add(childCol.title!)
  }

  // Pass 2 — every other column, copied from the row.
  for (const col of meta.columns) {
    const title = col.title as string

    // Derived from its link above; the row has no value of its own to copy, and
    // copying it would overwrite the mapped FK with `undefined`.
    if (linkedFkTitles.has(title)) continue

    if (isColumnRequiredAndNull(col, row)) {
      missingRequiredColumns.add(title)
    }

    if (!col.ai && (row?.[title] !== null || allowNullFieldIds.includes(col.id as string))) {
      const value = row?.[title]
      // Seconds as text (from a default, filter or group) would be read as h:mm by the server
      const isSecondsText = col.uidt === UITypes.Duration && typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)
      insertObj[title] = isSecondsText ? Number(value) : value
    }
  }

  if (throwError && missingRequiredColumns.size) {
    throw new Error(`Missing required columns: ${[...missingRequiredColumns].join(', ')}`)
  }

  return { missingRequiredColumns, insertObj }
}

// Relation types whose linked record can belong to only ONE parent record.
// Copying such a link onto a duplicated record REASSIGNS the linked record to the
// copy and silently detaches it from the original — a data-integrity hazard.
//  - has-many / one-to-many: the related rows carry the FK pointing here, so
//    copying moves those rows onto the duplicate.
//  - one-to-one: a single record on each side, so copying steals it.
// belongs-to / many-to-one own their own FK (the parent keeps its other children)
// and many-to-many is additive, so those relationships copy safely.
const SINGLE_PARENT_RELATION_TYPES: RelationTypes[] = [
  RelationTypes.HAS_MANY,
  RelationTypes.ONE_TO_ONE,
  RelationTypes.ONE_TO_MANY,
]

export const isSingleParentLinkColumn = (col: ColumnType) => {
  if (!isLinksOrLTAR(col)) return false
  const type = (col.colOptions as LinkToAnotherRecordType | undefined)?.type as RelationTypes | undefined
  return !!type && SINGLE_PARENT_RELATION_TYPES.includes(type)
}

const hasLinkValue = (val: any) => {
  if (ncIsNumber(val)) return val > 0

  if (ncIsArray(val)) return val.length > 0

  return val !== null && val !== undefined && val !== ''
}

// The single-parent link columns (see `isSingleParentLinkColumn`) that actually
// hold a link in `row` — i.e. the links `getDuplicateRowData` drops *because of
// the link rule*. Callers use this to tell the user which relationships the copy
// can't share.
//
export const getSkippedDuplicateLinks = (row: Record<string, any> = {}, columns: ColumnType[] = []) => {
  return columns.filter(
    (col) => !isSystemColumn(col) && isSingleParentLinkColumn(col) && hasLinkValue(row?.[col.title as string]),
  )
}

// Build the row payload for duplicating an existing record. Clones the source
// values but drops:
//  - the client-side identity markers (`ncRecordId`/`ncRecordHash`)
//  - system columns (auto pk, raw foreign keys, created/updated by/at, order)
//  - any other primary key: a pk the database does not generate (no
//    auto-increment, default or auto-generated value) would be copied verbatim
//    and the insert would fail on the unique constraint, so leave it for the
//    user to fill in
//  - readonly columns: the database computes them (e.g. PG generated columns)
//    and the backend rejects a written value
//  - single-parent links (has-many / one-to-one / one-to-many) — copying them
//    would reassign the linked record to the copy and detach it from the
//    original (see `isSingleParentLinkColumn`). Shareable links (belongs-to /
//    many-to-one / many-to-many) are kept so those relationships are duplicated.
//
// `keepSingleParentLinks` opts into carrying those links over anyway, accepting
// that the linked records move to the copy — the user picks this explicitly in
// the duplicate-links modal (see `prepareDuplicateRowData`).
//
// System columns are auto-managed and must never be carried into the insert. In
// particular a self-referencing LTAR keeps a raw FK column (e.g. `Sheet11_id`)
// in the cached row after an in-place link edit; re-inserting it verbatim trips
// a unique-constraint violation (a freshly fetched row doesn't carry it).
export const getDuplicateRowData = (
  row: Record<string, any> = {},
  columns: ColumnType[] = [],
  { keepSingleParentLinks = false }: { keepSingleParentLinks?: boolean } = {},
) => {
  const clonedRow = { ...row }

  delete clonedRow.ncRecordId
  delete clonedRow.ncRecordHash

  for (const col of columns) {
    if (
      col.title &&
      (isSystemColumn(col) || col.pk || isReadonlyDataCol(col) || (!keepSingleParentLinks && isSingleParentLinkColumn(col)))
    ) {
      delete clonedRow[col.title]
    }
  }

  return clonedRow
}

// a function to get default values of row
export const rowDefaultData = (columns: ColumnType[] = [], currentUser?: { id?: string; email?: string }) => {
  const defaultData: Record<string, string> = columns.reduce<Record<string, any>>((acc: Record<string, any>, col: ColumnType) => {
    //  avoid setting default value for system col, virtual col, rollup, formula, barcode, qrcode, links, ltar
    if (
      !isSystemColumn(col) &&
      !isVirtualCol(col) &&
      ![
        UITypes.Attachment,
        UITypes.Rollup,
        UITypes.Lookup,
        UITypes.Formula,
        UITypes.Barcode,
        UITypes.QrCode,
        UITypes.UUID,
      ].includes(col.uidt) &&
      isValidValue(col?.cdf) &&
      !/^\w+\(\)|CURRENT_TIMESTAMP$/.test(col.cdf)
    ) {
      let defaultValue = col.cdf

      // Resolve @me token for User fields to current user's ID
      if (col.uidt === UITypes.User && typeof defaultValue === 'string' && currentUser?.id) {
        defaultValue = resolveCurrentUserToken(defaultValue, currentUser.id)
      }

      acc[col.title!] = typeof defaultValue === 'string' ? defaultValue.replace(/^['"]|['"]$/g, '') : defaultValue
    }
    return acc
  }, {} as Record<string, any>)

  return defaultData
}

export const isRowEmpty = (record: Pick<Row, 'row'>, col: ColumnType): boolean => {
  if (!record || !col || !col.title) return true

  return !isValidValue(record.row[col.title])
}

export function validateRowFilters(
  _filters: FilterType[],
  data: any,
  columns: ColumnType[],
  client: any,
  metas: Record<string, any>,
  baseId?: string,
  options?: {
    currentUser?: {
      id: string
      email: string
    }
    timezone?: string
    missingColumnNeverMatches?: boolean
  },
) {
  return sdkValidateRowFilters({
    filters: _filters,
    data,
    columns,
    client,
    metas,
    baseId,
    options,
  })
}

export const isAllowToRenderRowEmptyField = (col: ColumnType) => {
  if (!col) return false

  if (isAI(col)) {
    return true
  }

  if (isAiButton(col)) {
    return true
  }

  return false
}

// Plain cell value
export const getCheckBoxValue = (modelValue: boolean | string | number | '0' | '1') => {
  return !!modelValue && modelValue !== '0' && modelValue !== 0 && modelValue !== 'false'
}

export const getMultiSelectValue = (modelValue: any, params: ParsePlainCellValueProps['params']): string => {
  const { col, isMysql } = params

  if (!modelValue) {
    return ''
  }

  return modelValue
    ? Array.isArray(modelValue)
      ? modelValue.join(', ')
      : modelValue.toString()
    : isMysql(col.source_id)
    ? modelValue.toString().split(',').join(', ')
    : modelValue.split(', ')
}

export const getDateValue = (modelValue: string | null | number, col: ColumnType) => {
  const dateFormat = parseProp(col.meta)?.date_format ?? 'YYYY-MM-DD'

  if (!modelValue) return ''

  return cachedDateText(`pd|${typeof modelValue}|${modelValue}|${dateFormat}|${localOffsetKey()}`, () => {
    if (!dayjs(modelValue).isValid()) {
      return (parseFlexibleDate(modelValue)?.format(dateFormat) as string) ?? ''
    }
    return restoreEarlyYear(dayjs(/^\d+$/.test(String(modelValue)) ? +modelValue : modelValue), String(modelValue)).format(
      dateFormat,
    )
  })
}

export const getYearValue = (modelValue: string | null) => {
  if (!modelValue) {
    return ''
  } else if (!dayjs(modelValue).isValid()) {
    return ''
  } else {
    return dayjs(modelValue.toString(), 'YYYY').format('YYYY')
  }
}

const formatDateTimeValue = (modelValue: string | null, params: ParsePlainCellValueProps['params']) => {
  const { col, isXcdbBase } = params

  if (!dayjs(modelValue).isValid()) {
    return ''
  }

  const columnMeta = parseProp(col.meta)
  const dateFormat = columnMeta?.date_format ?? dateFormats[0]
  const baseTimeFormat = columnMeta?.time_format ?? timeFormats[0]
  // Honour the field's 12h/24h Time format setting — without this the value
  // always renders in 24h (HH:mm) regardless of the field config.
  const timeFormat = columnMeta?.is12hrFormat ? `${baseTimeFormat.replace('HH', 'hh')} A` : baseTimeFormat
  const dateTimeFormat = `${dateFormat} ${timeFormat}`
  const timezone = isEeUI && columnMeta?.timezone ? getTimeZoneFromName(columnMeta?.timezone) : undefined
  const { timezonize } = withTimezone(timezone?.name)
  const displayTimezone = timezone && columnMeta?.isDisplayTimezone ? ` (${timezone.abbreviation})` : ''

  const isXcDB = isXcdbBase(col.source_id)

  if (!isXcDB) {
    return timezonize(dayjs(/^\d+$/.test(modelValue) ? +modelValue : modelValue))?.format(dateTimeFormat) + displayTimezone
  }

  return timezonize(dayjs(modelValue))?.format(dateTimeFormat) + displayTimezone
}

export const getDateTimeValue = (modelValue: string | null, params: ParsePlainCellValueProps['params']) => {
  if (!modelValue) return ''

  const { col, isXcdbBase } = params
  const metaKey = ncIsString(col.meta) ? col.meta : JSON.stringify(col.meta ?? '')

  return cachedDateText(
    `pdt|${typeof modelValue}|${modelValue}|${metaKey}|${isXcdbBase(col.source_id)}|${localOffsetKey()}`,
    () => formatDateTimeValue(modelValue, params),
  )
}

export const getTimeValue = (modelValue: string | null, col: ColumnType) => {
  const timeFormat = parseProp(col?.meta)?.is12hrFormat ? 'hh:mm A' : 'HH:mm'

  if (!modelValue) {
    return ''
  }

  return cachedDateText(`pt|${modelValue}|${timeFormat}|${localOffsetKey()}`, () => {
    let time = dayjs(modelValue)

    if (!time.isValid()) {
      time = dayjs(modelValue, 'HH:mm:ss')
    }
    if (!time.isValid()) {
      time = dayjs(`1999-01-01 ${modelValue}`)
    }

    return time.isValid() ? time.format(timeFormat) : ''
  })
}

export const getDurationValue = (modelValue: string | null, col: ColumnType) => {
  const durationType = parseProp(col.meta)?.duration || 0
  return convertMS2Duration(modelValue, durationType)
}

export const getPercentValue = (modelValue: string | number | null) => {
  return modelValue || modelValue === 0 ? `${modelValue}%` : ''
}

export const getCurrencyValue = (modelValue: string | number | null | undefined, col: ColumnType): string => {
  const currencyMeta = {
    currency_locale: 'en-US',
    currency_code: 'USD',
    ...parseProp(col.meta),
  }

  try {
    if (modelValue === null || modelValue === undefined || isNaN(modelValue)) {
      return modelValue === null || modelValue === undefined ? '' : (modelValue as string)
    }
    return getNumberFormat(currencyMeta.currency_locale || 'en-US', {
      style: 'currency',
      currency: currencyMeta.currency_code || 'USD',
    }).format(+modelValue)
  } catch (e) {
    return modelValue as string
  }
}

export const getUserValue = (modelValue: string | string[] | null | Array<any>, params: ParsePlainCellValueProps['params']) => {
  const { meta, baseUsers: baseUsersMap = new Map() } = params
  if (!modelValue) {
    return ''
  }
  const baseUsers = meta?.base_id ? baseUsersMap.get(meta?.base_id) || [] : []

  if (typeof modelValue === 'string') {
    const idsOrMails = modelValue.split(',')

    return idsOrMails
      .map((idOrMail) => {
        const user = baseUsers.find((u) => u.id === idOrMail || u.email === idOrMail)
        return user ? extractUserDisplayNameOrEmail(user) : idOrMail.id
      })
      .join(', ')
  } else {
    if (Array.isArray(modelValue)) {
      return modelValue
        .map((idOrMail) => {
          const user = baseUsers.find((u) => u.id === idOrMail.id || u.email === idOrMail.email)
          return user ? extractUserDisplayNameOrEmail(user) : idOrMail.id
        })
        .join(', ')
    } else {
      return modelValue ? extractUserDisplayNameOrEmail(modelValue) : ''
    }
  }
}

export const getDecimalValue = (
  modelValue: string | null | number,
  col: ColumnType,
  options?: ParsePlainCellValueProps['params']['numberFormat'],
) => {
  if ((!ncIsNumber(modelValue) && !modelValue) || isNaN(Number(modelValue))) {
    return ''
  }

  // Raw value for templates: '.' decimal point whatever the field's separator
  if (options?.skipThousandSeparator) {
    return Number(modelValue).toFixed(parseProp(col.meta)?.precision ?? 1)
  }

  return `${parseDecimalValue(modelValue, col, options) ?? ''}`
}

export const getIntValue = (
  modelValue: string | null | number,
  col?: ColumnType,
  options?: ParsePlainCellValueProps['params']['numberFormat'],
) => {
  if ((!ncIsNumber(modelValue) && !modelValue) || isNaN(Number(modelValue))) {
    return ''
  }
  return `${parseIntValue(modelValue, col, options) ?? ''}`
}

export const getTextAreaValue = (modelValue: string | null, col: ColumnType) => {
  const isRichMode = parseProp(col.meta).richMode
  if (isRichMode) {
    // Strip markdown/HTML markup, then decode HTML entities (e.g. `&#39;` -> `'`)
    // to match the rich renderer, which parses markdown via markdown-it.
    // `scope: 'strict'` requires the trailing `;`, same as CommonMark/markdown-it.
    return decodeHtmlEntities(modelValue?.replace(/[*_~\[\]]|<\/?[^>]+(>|$)/g, '') || '', { scope: 'strict' })
  }

  if (isAIPromptCol(col)) {
    return (modelValue as AIRecordType)?.value || ''
  }

  return modelValue || ''
}

export const getRollupValue = (modelValue: string | null | number, params: ParsePlainCellValueProps['params']) => {
  if (modelValue === NC_ERROR_SENTINEL) return 'ERR!'

  const { col, meta, metas } = params

  const colOptions = col.colOptions as RollupType
  const relationColumnOptions = colOptions.fk_relation_column_id
    ? (meta?.columns?.find((c) => c.id === colOptions.fk_relation_column_id)?.colOptions as LinkToAnotherRecordType)
    : null

  // Use fk_related_base_id for cross-base relationships
  const relatedBaseId = relationColumnOptions?.fk_related_base_id || meta?.base_id
  const relatedTableMeta = relationColumnOptions?.fk_related_model_id
    ? (relatedBaseId ? metas?.[`${relatedBaseId}:${relationColumnOptions.fk_related_model_id}`] : null) ||
      metas?.[relationColumnOptions.fk_related_model_id as string]
    : null

  let childColumn = relatedTableMeta?.columns.find((c: ColumnType) => c.id === colOptions.fk_rollup_column_id) as
    | ColumnType
    | undefined

  if (isRollupFormula(colOptions)) {
    // eslint-disable-next-line @typescript-eslint/no-use-before-define
    return parsePlainCellValue(modelValue, { ...params, col: getRollupFormulaDisplayColumn(col, childColumn) })
  }

  if (!childColumn) return modelValue?.toString() ?? ''
  // may use deepClone
  childColumn = { ...childColumn }

  const renderAsTextFun = getRenderAsTextFunForUiType((childColumn.uidt ?? UITypes.SingleLineText) as UITypes)

  childColumn.meta = {
    ...parseProp(childColumn?.meta),
    ...getRollupColumnMeta(col?.meta, childColumn.uidt as UITypes, colOptions.rollup_function ?? ''),
  }

  if (renderAsTextFun.includes(colOptions.rollup_function ?? '')) {
    const isInteger =
      integerRollupFunctions.includes(colOptions.rollup_function ?? '') ||
      (isIntegerUiType(childColumn as ColumnType) && integerPreservingRollupFunctions.includes(colOptions.rollup_function ?? ''))

    childColumn.uidt = isInteger ? UITypes.Number : UITypes.Decimal
  }

  // eslint-disable-next-line @typescript-eslint/no-use-before-define
  return parsePlainCellValue(modelValue, { ...params, col: childColumn }) as string
}

export const getLookupValue = (modelValue: string | null | number | Array<any>, params: ParsePlainCellValueProps['params']) => {
  // a link display value can nest links; stop runaway chains
  const linkDepth = params.linkDepth ?? 0
  if (linkDepth > LINKED_RECORD_MAX_DEPTH) return ''
  params = { ...params, linkDepth: linkDepth + 1 }

  const { col, meta, metas } = params

  const colOptions = col.colOptions as LookupType
  const relationColumnOptions = colOptions.fk_relation_column_id
    ? (meta?.value ?? meta)?.columns?.find((c) => c && c.id === colOptions.fk_relation_column_id)?.colOptions
    : col.colOptions

  // Use fk_related_base_id for cross-base relationships
  const relatedBaseId = (relationColumnOptions as LinkToAnotherRecordType)?.fk_related_base_id || (meta?.value ?? meta)?.base_id
  const relatedTableMeta = relationColumnOptions?.fk_related_model_id
    ? (relatedBaseId ? metas?.[`${relatedBaseId}:${relationColumnOptions.fk_related_model_id}`] : null) ||
      metas?.[relationColumnOptions.fk_related_model_id as string]
    : null

  // Priority:
  //   1. Lookup column's explicit target (fk_lookup_column_id)
  //   2. LTAR's custom display value override (fk_display_value_column_id)
  //   3. Related table's PV (default)
  const customDisplayColId = (relationColumnOptions as LinkToAnotherRecordType)?.fk_display_value_column_id
  const childColumn = relatedTableMeta?.columns.find(
    (c: ColumnType) =>
      c && c.id === (colOptions?.fk_lookup_column_id ?? customDisplayColId ?? relatedTableMeta?.columns.find((c) => c?.pv)?.id),
  ) as ColumnType | undefined

  // When the value is a record object (from Lookup of LTAR), extract the child column's
  // field value before recursing — otherwise the object reaches a primitive column parser
  // and stringifies as [object Object]
  const resolveRecordValue = (v: any) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && childColumn?.title) {
      // a present-but-null key (unlinked nested link) must not fall through to the whole record
      if (childColumn.title in v) return v[childColumn.title]
      return v[childColumn.id] ?? v
    }

    return v
  }

  // The child column belongs to the related table, so resolution must continue
  // against that table's meta — not the current table's. Without this, a nested
  // lookup (Lookup → Lookup) re-enters getLookupValue with the wrong `meta`, the
  // nested relation column isn't found, and the value renders empty (arrays) or
  // as "[object Object]" (scalar objects). Falls back to the current meta when
  // the related meta isn't loaded (childColumn would then be undefined anyway).
  const childMeta = relatedTableMeta ?? meta

  // Apply the lookup column's own formatting override (meta.display_type) on top of
  // the resolved child column so number/date lookups honour the configured format.
  // A chain ending at a Link formats the Link's display column, read from each linked record
  const ownerMeta = meta?.value ?? meta
  const { column: effectiveChildColumn, linkDisplayColumn } = childColumn
    ? resolveLookupDisplay(
        col?.meta,
        childColumn,
        col.uidt === UITypes.Lookup && ownerMeta && metas ? { col, meta: ownerMeta, metas } : null,
      )
    : { column: childColumn, linkDisplayColumn: undefined }
  const readValue = (v: any) => (linkDisplayColumn ? getLinkRecordDisplayValue(v, linkDisplayColumn) : resolveRecordValue(v))

  if (Array.isArray(modelValue)) {
    return modelValue
      .map((v) => {
        // eslint-disable-next-line @typescript-eslint/no-use-before-define
        return parsePlainCellValue(readValue(v), { ...params, col: effectiveChildColumn!, meta: childMeta })
      })
      .join(', ')
  }

  // when childColumn not found (external base or nested links, simply return the modelValue
  if (!childColumn) {
    if (typeof modelValue === 'string') {
      return modelValue
    } else if (modelValue && typeof modelValue === 'object') {
      return ''
    } else {
      return modelValue?.toString() ?? ''
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-use-before-define
  return parsePlainCellValue(readValue(modelValue), { ...params, col: effectiveChildColumn, meta: childMeta })
}

export function getLookupColumnType(
  col: ColumnType,
  meta: { columns: ColumnType[]; base_id?: string },
  metas: Record<string, any>,
  visitedIds = new Set<string>(),
): UITypes | null | undefined {
  return sdkGetLookupColumnType({
    col,
    meta,
    metas,
    baseId: meta.base_id,
    visitedIds,
  })
}

export const getAttachmentValue = (modelValue: string | null | number | Array<any>) => {
  if (Array.isArray(modelValue)) {
    return modelValue.map((v) => `${v.title}`).join(', ')
  }
  return modelValue as string
}

export const getLinksValue = (modelValue: string, params: Pick<ParsePlainCellValueProps['params'], 'col' | 't'>) => {
  const { col, t } = params

  if (typeof col?.meta === 'string') {
    col.meta = JSON.parse(col.meta)
  }

  const parsedValue = +modelValue || 0
  if (!parsedValue) {
    return `0 ${col?.meta?.plural || t('general.links')}`
  } else if (parsedValue === 1) {
    return `1 ${col?.meta?.singular || t('general.link')}`
  } else {
    return `${parsedValue} ${col?.meta?.plural || t('general.links')}`
  }
}

export const parsePlainCellValue = (
  value: ParsePlainCellValueProps['value'],
  params: ParsePlainCellValueProps['params'],
): string => {
  const { col, abstractType, isUnderLookup, numberFormat } = params

  if (!col) {
    return ''
  }

  if (isGeoData(col)) {
    const [latitude, longitude] = ((value as string) || '').split(';')
    return latitude && longitude ? `${latitude}; ${longitude}` : value
  }
  if (isTextArea(col)) {
    return getTextAreaValue(value, col)
  }
  if (isBoolean(col, abstractType)) {
    return getCheckBoxValue(value) ? 'Checked' : 'Unchecked'
  }
  if (isMultiSelect(col)) {
    return getMultiSelectValue(value, params)
  }
  if (isDate(col, abstractType)) {
    return getDateValue(value, col)
  }
  if (isYear(col, abstractType)) {
    return getYearValue(value)
  }
  // Check Time before DateTime: a lookup formatting override builds an effective
  // column with uidt=Time but inherits the source's `datetime` abstract type, so
  // isDateTime (which matches on abstractType) would otherwise win and render the
  // full datetime instead of just the time. uidt is authoritative here.
  if (isTime(col, abstractType)) {
    return getTimeValue(value, col)
  }
  if (isDateTime(col, abstractType)) {
    return getDateTimeValue(value, params)
  }
  if (isDuration(col)) {
    return getDurationValue(value, col)
  }
  if (isPercent(col)) {
    return getPercentValue(value)
  }
  if (isCurrency(col)) {
    return getCurrencyValue(value, col)
  }
  if (isUser(col)) {
    return getUserValue(value, params)
  }
  if (isDecimal(col)) {
    return getDecimalValue(value, col, numberFormat)
  }
  if (isRating(col)) {
    return value ? `${value}` : '0'
  }

  if (col.uidt === UITypes.Number || isInt(col, abstractType)) {
    return getIntValue(value, col, numberFormat)
  }
  if (isJSON(col)) {
    try {
      if (isUnderLookup) {
        return typeof value === 'string' ? JSON.stringify(JSON.parse(value)) : JSON.stringify(value)
      } else {
        return JSON.stringify(JSON.parse(value), null, 2)
      }
    } catch {
      return value
    }
  }
  if (isRollup(col)) {
    return getRollupValue(value, params)
  }
  // Match VirtualCell.vue's dispatch: V2 single-record junction → chip (display value);
  // uidt=Links → count cell; everything else LTAR/Lookup → linked-row display value(s).
  if (isBtLikeV2Junction(col)) {
    return getLookupValue(value, params)
  }
  if (isLink(col)) {
    return getLinksValue(value, params)
  }
  if (isLookup(col) || isLTAR(col.uidt, col.colOptions)) {
    return getLookupValue(value, params)
  }
  if (isCreatedOrLastModifiedTimeCol(col)) {
    return getDateTimeValue(value, params)
  }
  if (isCreatedOrLastModifiedByCol(col)) {
    return getUserValue(value, params)
  }
  if (isAttachment(col)) {
    return getAttachmentValue(value)
  }

  if (isFormula(col)) {
    if (col?.meta?.display_type) {
      return parsePlainCellValue(value, { ...params, col: getEffectiveDisplayColumn(col?.meta) })
    } else if (isFormulaListResult(col)) {
      // `{Tasks}.{Amount}`: format each linked value like a lookup does
      const referencedUidt = (col.colOptions as FormulaType)?.parsed_tree?.referencedColumn?.uidt
      const items = getFormulaListItems(value, referencedUidt)
      if (items) {
        const referenced = resolveFormulaReferencedColumn(
          col,
          params.meta,
          (baseId, tableId) => params.metas?.[`${baseId}:${tableId}`] ?? params.metas?.[tableId as string],
        ).column
        const itemCol = { ...(referenced ?? {}), uidt: referencedUidt } as ColumnType
        return items.map((v) => parsePlainCellValue(v as any, { ...params, col: itemCol, abstractType: undefined })).join(', ')
      }
    } else {
      const url = replaceUrlsWithLink(value, true)

      if (url && ncIsString(url)) {
        return url
      }
    }
  }

  if (isButton(col)) {
    // A URL button's value is `{ type, label, url }`
    const button = (col.colOptions as ButtonType).type === 'url' ? parseProp(value) : col.colOptions
    return button?.label ?? ''
  }

  // a numeric 0 (e.g. a formula group header) is falsy and rendered blank
  if (ncIsNumber(value)) return String(value)

  return value as unknown as string
}

// Column-aware `format` for recordTitleOf / resolveLinkedRecordDisplay: renders a leaf like a plain cell
export const linkedRecordTitleFormatter =
  (ctx: Omit<ParsePlainCellValueProps['params'], 'col' | 'meta'> & { meta?: TableType }) =>
  (value: unknown, col: ColumnType, leafMeta?: TableType): string => {
    if (value === null || value === undefined) return ''
    const out = parsePlainCellValue(
      value as ParsePlainCellValueProps['value'],
      { ...ctx, col, meta: leafMeta ?? ctx.meta } as ParsePlainCellValueProps['params'],
    )
    return out === null || out === undefined || typeof out === 'object' ? '' : String(out)
  }

// Utility to stringify filter or sort array, if the array is empty return undefined
export const stringifyFilterOrSortArr = (arr: any[]) => {
  if (!arr || (Array.isArray(arr) && !arr.length)) return undefined

  return JSON.stringify(arr)
}
