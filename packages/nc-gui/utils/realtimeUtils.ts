import {
  CURRENT_USER_TOKEN,
  EventType,
  FormulaDataTypes,
  UITypes,
  isBcryptHash,
  isLinksOrLTAR,
  isSingleRecordLinkColumn,
  parseProp,
} from 'nocodb-sdk'
import type {
  ColumnType,
  DataPayload,
  FilterType,
  FormulaType,
  InterfaceFilterNode,
  LinkToAnotherRecordType,
  LookupType,
  RollupType,
  TableType,
} from 'nocodb-sdk'
import { interfaceDataEventSuffix, isInterfaceSyntheticViewId } from '~/lib/interfaceData'
import { SmartsheetStoreEvents } from '~/lib/enums'

const COMPUTED_DISPLAY_VALUE_TYPES = new Set<UITypes>([UITypes.Formula, UITypes.Lookup, UITypes.Rollup])

/**
 * The full DATA_EVENT subscription key for a table — plain on the data tab
 * (views), page-scoped under an interface page (the api's realtime scope
 * appends the `:iface:...` segments). One builder so the key grammar lives
 * in a single place instead of per-store template literals.
 */
export function dataEventSubscriptionKey(
  meta: { fk_workspace_id?: string | null; base_id?: string | null; id?: string | null },
  interfaceApi?: { realtimeScope(): { pageId: string; vizId: string; env: string } | null } | null,
): string {
  return `${EventType.DATA_EVENT}:${meta.fk_workspace_id}:${meta.base_id}:${meta.id}${interfaceDataEventSuffix(interfaceApi)}`
}

/**
 * Client port of the server's `flattenFiltersForEval`
 * (`ee/socket/filterEvalHelpers.ts`): `validateRowFilters` → `buildFilterTree`
 * rebuilds nesting from FLAT `id`/`fk_parent_id` lists and WIPES pre-nested
 * `children`, so composed trees (user-filter selections, ad-hoc groups) must
 * be flattened with synthetic ids before evaluation or their group nodes
 * evaluate empty and pushed rows get silently dropped.
 */
export function flattenFiltersForEval(roots: Array<FilterType | InterfaceFilterNode>): FilterType[] {
  const out: FilterType[] = []
  let seq = 0
  const walk = (node: any, parentId: string | null) => {
    const id = `rt-flt-${++seq}`
    const { children, ...rest } = node ?? {}
    out.push({ ...rest, id, fk_parent_id: parentId } as FilterType)
    for (const child of children ?? []) walk(child, id)
  }
  for (const r of roots) walk(r, null)
  return out
}

/**
 * Whether a table-scoped smartsheet event (`{ tableId }` payload) concerns a view of `meta`:
 * its own table, or one it reaches through links (lookups, rollups and link display values
 * read it). Links are followed past the first hop only when a lookup or rollup goes through
 * them; linked metas come from the metas cache, and an uncached one counts as a match.
 * Events without a `tableId` apply to every view.
 */
export function isTableEventForMeta(
  payload: { tableId?: string } | undefined,
  meta?: TableType | null,
  metas?: Record<string, TableType | undefined>,
): boolean {
  if (!payload?.tableId || !meta?.id) return true

  const targetId = payload.tableId
  const visited = new Set<string>()

  const reaches = (table: TableType): boolean => {
    if (table.id === targetId) return true
    visited.add(table.id!)

    const columns = table.columns ?? []
    // Link columns some lookup or rollup reads through.
    const relationIds = new Set<string>()
    for (const col of columns) {
      if (col.uidt === UITypes.Lookup || col.uidt === UITypes.Rollup) {
        const relationId = (col.colOptions as LookupType | RollupType | undefined)?.fk_relation_column_id
        if (relationId) relationIds.add(relationId)
      }
    }

    for (const col of columns) {
      if (!isLinksOrLTAR(col)) continue
      const options = col.colOptions as LinkToAnotherRecordType | undefined
      const relatedId = options?.fk_related_model_id
      if (!relatedId) continue
      if (relatedId === targetId) return true
      if (visited.has(relatedId)) continue

      const related = metas?.[`${options?.fk_related_base_id || table.base_id}:${relatedId}`]

      if (relationIds.has(col.id!)) {
        if (!related?.columns || reaches(related)) return true
        continue
      }

      // A plain link still shows the related record's display value, which can be
      // computed (e.g. a formula over a lookup) or a single-record link, and so read further tables.
      const displayValue = related?.columns?.find((c) => c.pv)
      if (
        displayValue &&
        (COMPUTED_DISPLAY_VALUE_TYPES.has(displayValue.uidt as UITypes) || isSingleRecordLinkColumn(displayValue)) &&
        reaches(related!)
      ) {
        return true
      }
    }

    return false
  }

  return reaches(meta)
}

// Realtime payloads carry the whole view-column row, so compare values, not key presence.
export function isGroupByChanged(col: Record<string, any>, payload: Record<string, any>) {
  if (!col.group_by && !payload.group_by) return false

  const normalize = (key: string, value: unknown) => {
    if (key === 'group_by') return !!value
    if (key === 'group_by_enabled') return value !== false && value !== 0
    if (key === 'group_by_sort') return value || 'asc'
    return value ?? null
  }

  return ['group_by', 'group_by_sort', 'group_by_order', 'group_by_enabled'].some(
    (key) => key in payload && normalize(key, payload[key]) !== normalize(key, col[key]),
  )
}

export type ViewMembership = 'in' | 'out' | 'unknown'

/**
 * How a peer's row event reaches a view's footer totals: `null` when it can't move them (a
 * reorder, or a row outside the view before and after), else the fields to judge it by. Only an
 * update that stayed in the view is judged by its changed fields; otherwise every total counts.
 */
export function peerAggregateChange(
  action: DataPayload['action'],
  wasIn: ViewMembership,
  isIn: ViewMembership,
  changedFields?: string[],
): { changedFields?: string[] } | null {
  if (action === 'reorder') return null
  const before: ViewMembership = action === 'add' ? 'out' : action === 'delete' ? 'unknown' : wasIn
  const after: ViewMembership = action === 'delete' ? 'unknown' : isIn
  if (before === 'out' && after === 'out') return null
  return { changedFields: action === 'update' && before === 'in' && after === 'in' ? changedFields : undefined }
}

/** Whether changed fields can move footer totals over `aggregated` fields; a computed field changes through its inputs. */
export function isPeerChangeAffectingAggregates(
  changedFields: string[] | undefined,
  aggregated: Array<{ title?: string | null; isComputed: boolean }>,
): boolean {
  if (!changedFields) return true
  if (aggregated.some((field) => field.isComputed)) return true
  return aggregated.some((field) => !!field.title && changedFields.includes(field.title))
}

export function viewMembership(matchedViewIds: string[] | undefined, viewId: string | undefined): ViewMembership {
  if (!viewId || !Array.isArray(matchedViewIds)) return 'unknown'
  return matchedViewIds.includes(viewId) ? 'in' : 'out'
}

/**
 * Whether the server left out the views a row matched before because a field some view filters on
 * changed (link writes). An update with no before-image at all also has no `prevMatchedViewIds`,
 * but carries no `changedFields` either, so it doesn't count.
 */
export function isPrevMembershipWithheld(
  data: Pick<DataPayload, 'matchedViewIds' | 'prevMatchedViewIds' | 'changedFields'>,
): boolean {
  return Array.isArray(data.matchedViewIds) && Array.isArray(data.changedFields) && !Array.isArray(data.prevMatchedViewIds)
}

/**
 * A view's membership before a peer's update. The server's list covers saved filters only, so
 * with ad-hoc client-side filters (search, URL `where`) an `in` is unknown; interface pages
 * receive synthetic view ids the server never tags, and the server never lists a view filtered
 * on the viewer (`@me`).
 */
export function previousViewMembership(
  prevMatchedViewIds: string[] | undefined,
  viewId: string | undefined,
  hasClientSideRowFilters: boolean,
  isViewerScopedView = false,
): ViewMembership {
  if (isInterfaceSyntheticViewId(viewId) || isViewerScopedView) return 'unknown'
  const membership = viewMembership(prevMatchedViewIds, viewId)
  return membership === 'in' && hasClientSideRowFilters ? 'unknown' : membership
}

/**
 * How a peer's update to a row a view hasn't loaded moves the view's row count: `none` when
 * it stayed in (or out), `add` when it entered, `remove` when it left, `unknown` without both
 * memberships.
 */
export function unloadedRowCountChange(wasIn: ViewMembership, isIn: ViewMembership): 'none' | 'add' | 'remove' | 'unknown' {
  if (wasIn === 'unknown' || isIn === 'unknown') return 'unknown'
  if (wasIn === isIn) return 'none'
  return isIn === 'in' ? 'add' : 'remove'
}

/**
 * What a grid does with a peer's update to a row it hasn't loaded: `ignore` it, reload only the
 * group header aggregations (`aggregates`: the row stayed in its group), or `refresh` in place
 * because the view's or a group's rows changed. A flat grid first tries `unloadedRowPatchKind`.
 */
export function classifyUnloadedRowUpdate({
  wasIn,
  isIn,
  changedFields,
  groupByTitles,
  sortTitles = [],
  isPrevMembershipWithheld = false,
}: {
  wasIn: ViewMembership
  isIn: ViewMembership
  changedFields?: string[]
  groupByTitles: string[]
  sortTitles?: string[]
  /** The server left out the views the row matched before because a field some view filters on changed. */
  isPrevMembershipWithheld?: boolean
}): 'ignore' | 'aggregates' | 'refresh' {
  const isGrouped = groupByTitles.length > 0

  if (wasIn === 'out' && isIn === 'out') return 'ignore'

  if (wasIn === 'in' && isIn === 'in') {
    // A sorted field can move the row into (or out of) a loaded chunk.
    if (changedFields && sortTitles.some((title) => changedFields.includes(title))) return 'refresh'
    if (!isGrouped) return 'ignore'
    if (changedFields && !groupByTitles.some((title) => changedFields.includes(title))) return 'aggregates'
    return 'refresh'
  }

  // Without both images a flat grid keeps its count: refreshing on every such event costs more than a stale
  // count. A withheld earlier membership is the exception: a filter field changed, so the row may have entered.
  if (!isGrouped) {
    if (wasIn !== isIn && wasIn !== 'unknown' && isIn !== 'unknown') return 'refresh'
    if (wasIn === 'unknown' && isIn === 'in' && isPrevMembershipWithheld) return 'refresh'
    return 'ignore'
  }

  return 'refresh'
}

/**
 * How a flat grid can apply a peer's update to a row it hasn't loaded without refetching:
 * `insert` a row that entered the view, `remove` one that left with its sorted fields untouched
 * (the update has no earlier values, so only then does the payload still give its old place),
 * `move` one that stayed with a sorted field changed. Null: both memberships aren't known, or
 * the old place can't be.
 */
export function unloadedRowPatchKind({
  wasIn,
  isIn,
  changedFields,
  sortTitles,
}: {
  wasIn: ViewMembership
  isIn: ViewMembership
  changedFields?: string[]
  sortTitles: string[]
}): 'insert' | 'remove' | 'move' | null {
  if (wasIn === 'unknown' || isIn === 'unknown') return null
  if (wasIn === 'out') return isIn === 'in' ? 'insert' : null
  if (!changedFields) return null
  const isSortChanged = sortTitles.some((title) => changedFields.includes(title))
  if (isIn === 'out') return isSortChanged ? null : 'remove'
  return isSortChanged ? 'move' : null
}

/**
 * Rate limit for the refreshes that peers' events and reconnects ask of a view; every client gets
 * them at once. A burst shares one run after `wait` (`maxWait` at most), offset by this client's
 * `jitter`. The next run starts no sooner than `minInterval` after the last one ended, or twice
 * as long as it took (up to `maxInterval`). A hidden tab runs nothing until `resume`.
 */
export function createPeerRefreshLimiter(
  run: () => unknown,
  {
    wait = 300,
    maxWait = 3000,
    minInterval = 2000,
    maxInterval = 30000,
    jitter = Math.random() * 1000,
    isHidden = () => false,
  }: {
    wait?: number
    maxWait?: number
    minInterval?: number
    maxInterval?: number
    jitter?: number
    isHidden?: () => boolean
  } = {},
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  // When the burst being waited out began.
  let since: number | null = null
  let notBefore = 0
  let isRunning = false
  let isQueued = false
  let isStale = false

  function schedule(delay: number) {
    const now = Date.now()
    since ??= now
    clearTimeout(timer)
    timer = setTimeout(fire, Math.max(Math.min(now + delay, since + maxWait + jitter), notBefore) - now)
  }

  async function fire() {
    timer = undefined
    since = null
    if (isHidden()) {
      isStale = true
      return
    }

    isRunning = true
    const startedAt = Date.now()
    try {
      await run()
    } catch (e) {
      console.error('Failed to refresh after a peer change', e)
    }
    isRunning = false
    const endedAt = Date.now()
    notBefore = Math.max(notBefore, endedAt + Math.min(maxInterval, Math.max(minInterval, (endedAt - startedAt) * 2)))

    if (isQueued) {
      isQueued = false
      request()
    }
  }

  /** `delay`: nothing runs sooner than this from now (a reconnect's own spread). */
  function request(delay = 0) {
    if (delay) notBefore = Math.max(notBefore, Date.now() + delay)
    if (isHidden()) isStale = true
    else if (isRunning) isQueued = true
    else schedule(wait + jitter)
  }

  /** The tab is visible again: run what was skipped while hidden. */
  function resume() {
    if (!isStale) return
    isStale = false
    if (isRunning) isQueued = true
    else schedule(0)
  }

  function cancel() {
    clearTimeout(timer)
    timer = undefined
    since = null
    isQueued = false
    isStale = false
  }

  return { request, resume, cancel }
}

/**
 * Times the refresh a socket reconnect asks of a view, from how long the socket was down
 * (`downMs`). A load balancer cutting idle websockets reconnects every client on a cycle: after a
 * cut of `briefCut` or less, a run comes no sooner than `minInterval` after the last one, and one
 * stays pending so the last cut is covered. After a longer disconnect, or one of unknown length,
 * the run comes after `jitter` alone: events were missed for as long as it lasted.
 */
export function createReconnectRefreshGate(
  run: () => void,
  {
    minInterval = 5 * 60 * 1000,
    briefCut = 10 * 1000,
    jitter = () => Math.random() * 3000,
  }: {
    minInterval?: number
    briefCut?: number
    jitter?: () => number
  } = {},
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let dueAt = 0
  let lastRunAt: number | null = null

  function request(downMs: number | undefined) {
    const now = Date.now()
    const isBriefCut = downMs !== undefined && downMs <= briefCut
    const wait = isBriefCut && lastRunAt !== null ? Math.max(0, lastRunAt + minInterval - now) : 0
    const due = now + wait + jitter()
    // A pending run that comes sooner covers this one.
    if (timer && dueAt <= due) return

    clearTimeout(timer)
    dueAt = due
    timer = setTimeout(() => {
      timer = undefined
      lastRunAt = Date.now()
      run()
    }, due - now)
  }

  function cancel() {
    clearTimeout(timer)
    timer = undefined
  }

  return { request, cancel }
}

/**
 * Whether a view's filters compare against the viewer (`@me`). The server matches rows to views
 * without a viewer, so its matched-view lists never include such a view: membership is unknown.
 */
export function hasViewerScopedFilter(filters: Array<{ value?: unknown }>): boolean {
  return filters.some((filter) => `${filter.value ?? ''}`.split(',').some((value) => value.trim() === CURRENT_USER_TOKEN))
}

const ZONED_DATE_TYPES = new Set<string>([UITypes.Date, UITypes.DateTime, UITypes.CreatedTime, UITypes.LastModifiedTime])

const BLANK_FILTER_OPS = new Set(['empty', 'blank', 'notempty', 'notblank', 'gb_null'])

/**
 * Whether a view filter compares a date in the viewer's timezone: one with no timezone on the
 * filter or its field. The server matches rows to views in UTC then, while the list uses the
 * viewer's zone, so its matched-view lists can disagree with the rows this viewer is served.
 * What a lookup or rollup resolves to isn't known here: a filter on one counts.
 */
export function hasViewerZoneDateFilter(
  filters: Array<Pick<FilterType, 'fk_column_id' | 'comparison_op' | 'meta'>>,
  columns: ColumnType[],
): boolean {
  return filters.some((filter) => {
    if (!filter.fk_column_id || BLANK_FILTER_OPS.has(filter.comparison_op as string)) return false
    const column = columns.find((c) => c.id === filter.fk_column_id)
    if (!column) return false
    const isDate =
      ZONED_DATE_TYPES.has(column.uidt as string) ||
      column.uidt === UITypes.Lookup ||
      column.uidt === UITypes.Rollup ||
      (column.uidt === UITypes.Formula && (column.colOptions as FormulaType)?.parsed_tree?.dataType === FormulaDataTypes.DATE)
    return isDate && !parseProp(filter.meta).timezone && !parseProp(column.meta).timezone
  })
}

const isSameMetaValue = (a: unknown, b: unknown) => {
  if ((a ?? null) === (b ?? null)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

/**
 * Whether a peer's filter or sort row differs from the cached one. Only the server's keys are
 * compared (the cache adds local state such as `status` or `children`), timestamps aside.
 */
export function isMetaRowChanged(cached: Record<string, any> | undefined, next: Record<string, any>): boolean {
  if (!cached) return true
  return Object.keys(next).some((key) => key !== 'created_at' && key !== 'updated_at' && !isSameMetaValue(cached[key], next[key]))
}

const pendingPeerViewReloads = new WeakMap<object, { timer: ReturnType<typeof setTimeout>; since: number }>()

/**
 * One quiet reload per view for a burst of peer filter/sort events, however many instances hear them.
 * The canvas grid refreshes in place; other views reload without the loader. A steady stream is
 * capped at `maxWait`, so it can't push the reload back forever.
 */
export function schedulePeerViewReload(
  hook: { trigger: (param: { shouldShowLoading: boolean; inPlace: boolean }) => unknown } | undefined,
  wait = 250,
  maxWait = 3000,
) {
  if (!hook) return
  const pending = pendingPeerViewReloads.get(hook)
  const since = pending?.since ?? Date.now()
  if (pending) clearTimeout(pending.timer)
  pendingPeerViewReloads.set(hook, {
    since,
    timer: setTimeout(() => {
      pendingPeerViewReloads.delete(hook)
      hook.trigger({ shouldShowLoading: false, inPlace: true })
    }, Math.max(0, Math.min(wait, since + maxWait - Date.now()))),
  })
}

/** A `bulk` event without rows: the table's rows changed without being listed (an update-all). */
export function isUnlistedRowsChange(data: DataPayload): boolean {
  return data.action === 'bulk' && !data.rows?.length
}

// Every client on the table gets an update-all at once: each reacts after its own fixed delay.
const UNLISTED_CHANGE_JITTER_MS = Math.random() * 2000

/** Runs a reaction to an unlisted rows change after this client's delay. */
export function afterUnlistedChangeJitter(react: () => unknown) {
  setTimeout(react, UNLISTED_CHANGE_JITTER_MS)
}

const pendingPeerTableReloads = new Map<string, ReturnType<typeof setTimeout>>()

/** One in-place reload per table for an unlisted rows change, however many stores hear it. */
export function schedulePeerTableReload(
  bus: { emit: (event: SmartsheetStoreEvents, payload: { tableId: string; inPlace: boolean }) => unknown },
  tableId: string | undefined,
  wait = 250,
) {
  if (!tableId) return
  clearTimeout(pendingPeerTableReloads.get(tableId))
  pendingPeerTableReloads.set(
    tableId,
    setTimeout(() => {
      pendingPeerTableReloads.delete(tableId)
      bus.emit(SmartsheetStoreEvents.DATA_RELOAD, { tableId, inPlace: true })
    }, wait + UNLISTED_CHANGE_JITTER_MS),
  )
}

/** Whether a peer's edit to a cached RLS policy can change which rows are visible: a rename can't. */
export function isRlsPolicyEditRowAffecting(prev: Record<string, any> | undefined, next: Record<string, any>): boolean {
  if (!prev) return true
  const { title: _prevTitle, ...prevRest } = prev
  const { title: _nextTitle, ...nextRest } = next
  return isMetaRowChanged(prevRest, nextRest)
}

/**
 * Whether a peer's `table_update` changes what views of the table render from (fields, table
 * meta, sync state), so the cached meta must be replaced rather than patched. A key the payload
 * omits counts as unchanged.
 */
export function isTableStructureChanged(cached: Record<string, any>, next: Record<string, any>): boolean {
  return (['columns', 'meta', 'synced'] as const).some((key) => {
    if (!(key in next)) return false
    if (key === 'meta') return !isSameMetaValue(parseProp(cached.meta), parseProp(next.meta))
    return !isSameMetaValue(cached[key], next[key])
  })
}

export type ViewColumnState = Record<string, any> & { show?: boolean | number; group_by?: boolean | number }

/**
 * Whether a peer's view-column change needs the view's data reloaded here: a field was shown
 * (its values weren't fetched), or the grouping changed. Hiding, resizing or reordering doesn't.
 */
export function viewColumnsNeedReload(before: Record<string, ViewColumnState>, after: Record<string, ViewColumnState>): boolean {
  return viewColumnsReloadKind(before, after) !== 'none'
}

/**
 * How a view's data must follow a view-column change: a group-by change rebuilds the groups
 * (`reload`); a field going hidden → shown only needs its values over the loaded rows (`refresh`).
 */
export function viewColumnsReloadKind(
  before: Record<string, ViewColumnState>,
  after: Record<string, ViewColumnState>,
): 'none' | 'refresh' | 'reload' {
  const ids = new Set([...Object.keys(before), ...Object.keys(after)])
  let kind: 'none' | 'refresh' = 'none'

  for (const id of ids) {
    const prev = before[id] ?? {}
    const next = after[id] ?? {}
    if (isGroupByChanged(prev, { group_by: false, ...next })) return 'reload'
    if (next.show && !prev.show) kind = 'refresh'
  }

  return kind
}

/**
 * Whether a peer's update can change figures a view derives from `fieldTitles` across its rows
 * (calendar active dates, timeline summaries): not for a row outside the view before and after,
 * nor for one that stayed in it without any of those fields changing.
 */
export function isRowUpdateRelevant({
  wasIn,
  isIn,
  changedFields,
  fieldTitles,
}: {
  wasIn: ViewMembership
  isIn: ViewMembership
  changedFields?: string[]
  fieldTitles: string[]
}): boolean {
  if (wasIn === 'out' && isIn === 'out') return false
  if (wasIn !== isIn || wasIn === 'unknown' || !changedFields) return true
  return fieldTitles.some((title) => changedFields.includes(title))
}

/**
 * A peer's update to a leaf row of a nested (self-link) list: `skip` it when it didn't touch
 * the view, `patch` the cached row when none of the fields placing it in the tree changed, and
 * `reload` the tree otherwise.
 */
export function classifyNestedLeafUpdate({
  wasIn,
  isIn,
  isCached,
  changedFields,
  positionTitles,
}: {
  wasIn: ViewMembership
  isIn: ViewMembership
  isCached: boolean
  changedFields?: string[]
  positionTitles: Set<string>
}): 'skip' | 'patch' | 'reload' {
  if (isIn === 'out') return wasIn === 'out' ? 'skip' : 'reload'
  if (!changedFields || changedFields.some((title) => positionTitles.has(title))) return 'reload'
  if (isCached) return 'patch'
  return wasIn === 'in' ? 'skip' : 'reload'
}

/**
 * What a view that reloads by group (grouped Gantt / timeline) does with a peer's row event:
 * `patch` a loaded row whose group can't have changed, `skip` an event that can't touch the
 * view, `reload` the groups otherwise (adds and deletes move group counts).
 */
export function classifyGroupedRowEvent({
  action,
  wasIn,
  isIn,
  isLoaded,
  changedFields,
  positionTitles,
}: {
  action: DataPayload['action']
  wasIn: ViewMembership
  isIn: ViewMembership
  isLoaded: boolean
  changedFields?: string[]
  positionTitles: Set<string>
}): 'skip' | 'patch' | 'reload' {
  if (action === 'reorder') return 'skip'
  if (action === 'add') return isIn === 'out' ? 'skip' : 'reload'
  if (action !== 'update') return 'reload'
  return classifyNestedLeafUpdate({ wasIn, isIn, isCached: isLoaded, changedFields, positionTitles })
}

/** Every column a filter config references (`fk_column_id`, `fk_value_col_id`), at any depth. */
export function collectFilterColumnIds(node: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const child of node) collectFilterColumnIds(child, out)
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if ((key === 'fk_column_id' || key === 'fk_value_col_id') && typeof value === 'string') out.add(value)
      else collectFilterColumnIds(value, out)
    }
  }
  return out
}

const WIDGET_COLUMN_ID_KEYS = new Set(['column_id', 'fieldId', 'groupBy', 'fk_column_id', 'fk_value_col_id', 'fk_link_col_id'])

/** Every column a dashboard widget config or filter tree reads (metric, axes, group-by, filters), at any depth. */
export function collectWidgetColumnIds(node: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const child of node) collectWidgetColumnIds(child, out)
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (WIDGET_COLUMN_ID_KEYS.has(key) && typeof value === 'string') out.add(value)
      else collectWidgetColumnIds(value, out)
    }
  }
  return out
}

/**
 * Whether a peer's data event can change an aggregate widget reading `columnIds`. A column the
 * meta lacks can't be matched by title, and under RLS a row can enter the viewer's scope through
 * a field the widget doesn't read: both refetch on every event, like a missing meta.
 */
export function isWidgetDataAffected({
  data,
  columnIds,
  columns,
  isRlsEnabled,
}: {
  data: DataPayload
  columnIds: Set<string>
  columns?: Array<{ id?: string | null; title?: string | null }>
  isRlsEnabled?: boolean
}): boolean {
  if (data.action === 'reorder') return false
  if (!columns || isRlsEnabled) return true
  const titles = new Set(columns.flatMap((col) => (col.id && col.title && columnIds.has(col.id) ? [col.title] : [])))
  if (titles.size < columnIds.size) return true
  return isFilteredCountAffected(data, titles)
}

/**
 * Whether a peer's data event can change counts taken under filters over `filterTitles`: a
 * reorder can't, nor an update whose changed fields include none of them. A filter field the
 * payload doesn't carry (projected out) may have changed unseen.
 */
export function isFilteredCountAffected(data: DataPayload, filterTitles: Set<string>): boolean {
  // An update-all lists no rows, so any of them may have changed
  if (isUnlistedRowsChange(data)) return true
  if (data.action === 'bulk') return (data.rows ?? []).some((row) => isFilteredCountAffected(row, filterTitles))
  if (data.action === 'reorder') return false
  if (data.action !== 'update' || !data.changedFields || !data.payload) return true
  for (const title of filterTitles) {
    if (!(title in data.payload) || data.changedFields.includes(title)) return true
  }
  return false
}

interface ViewerScopeParams {
  row: Record<string, any>
  searchQuery: string
  searchColumns: Array<{ title?: string | null }>
  filters: FilterType[]
  columns: Array<{ id?: string | null; title?: string | null }>
  evaluateFilters: (filters: FilterType[], row: Record<string, any>) => boolean
}

/**
 * Whether a pushed row belongs to a list the viewer narrows client-side: by `searchQuery`
 * (contains, case-insensitive, over `searchColumns`) and by `filters`. `unknown` when it can't be
 * judged here: a field the payload lacks, or a search value that isn't text.
 */
export function matchViewerScope({
  row,
  searchQuery,
  searchColumns,
  filters,
  columns,
  evaluateFilters,
}: ViewerScopeParams): 'match' | 'no-match' | 'unknown' {
  let result: 'match' | 'unknown' = 'match'

  const query = searchQuery.trim().toLowerCase()
  const searchTitles = searchColumns.flatMap((col) => (col.title ? [col.title] : []))
  if (query && searchTitles.length) {
    const judgeable = searchTitles.every((title) => title in row && (row[title] == null || typeof row[title] === 'string'))
    if (!judgeable) result = 'unknown'
    else if (!searchTitles.some((title) => (row[title] ?? '').toLowerCase().includes(query))) return 'no-match'
  }

  if (!filters.length) return result

  const ids = collectFilterColumnIds(filters)
  const titles = columns.flatMap((col) => (col.id && col.title && ids.has(col.id) ? [col.title] : []))
  if (titles.length < ids.size || titles.some((title) => !(title in row))) return 'unknown'

  return evaluateFilters(filters, row) ? result : 'no-match'
}

/** A row that may belong to the viewer's list: anything `matchViewerScope` can't rule out. */
export function rowMayMatchViewerScope(params: ViewerScopeParams): boolean {
  return matchViewerScope(params) !== 'no-match'
}

/**
 * Merge a peer's view_update into the cached view. Broadcasts never carry the
 * share uuid or password, so keys the payload lacks keep their local value;
 * a raw bcrypt hash (older servers) never overwrites the masked sentinel.
 * Returns whether the share changed and the view should be refetched.
 */
export function mergeRealtimeViewUpdate(view: Record<string, any>, payload: Record<string, any>): boolean {
  const { share_changed: shareChanged, ...clean } = payload
  if (isBcryptHash(clean.password)) delete clean.password
  Object.assign(view, clean)
  return !!shareChanged
}
