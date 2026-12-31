import { type ColumnType, type TableType, type ViewType, isVirtualCol } from 'nocodb-sdk'
import type { ComputedRef, Ref } from 'vue'
import type { EventHook } from '@vueuse/core'
import axios from 'axios'
import { findGroupByPath } from '../components/smartsheet/grid/canvas/utils/groupby'
import type { CanvasGroup } from '../lib/types'
import { isGridCacheInUse } from '../components/smartsheet/grid/canvas/utils/groupRefresh'
import { useInfiniteGroups } from './useInfiniteGroups'
import { createReconnectRefreshGate } from '~/utils/realtimeUtils'
import { type CellRange, type Row } from '#imports'

/** `refreshed: false` — the rows on screen are stale, the refresh couldn't replace them. */
export interface RefreshInPlaceResult {
  refreshed: boolean
}

export interface RefreshInPlaceOptions {
  /** The caller reports a failure from the result, so the refresh doesn't toast it. */
  callerReports?: boolean
}

interface RefreshRun {
  promise: Promise<RefreshInPlaceResult>
  resolve: (result: RefreshInPlaceResult) => void
  callerReports: boolean
}

export function useGridViewData(
  _meta: Ref<TableType | undefined> | ComputedRef<TableType | undefined>,
  viewMeta: Ref<ViewType | undefined> | ComputedRef<(ViewType & { id: string }) | undefined>,
  where?: ComputedRef<string | undefined>,
  reloadVisibleDataHook?: EventHook<void>,
) {
  const tablesStore = useTablesStore()
  const { activeTable } = storeToRefs(tablesStore)
  const reloadViewDataHook = inject(ReloadViewDataHookInj, createEventHook())

  const meta = computed(() => _meta.value || activeTable.value)

  const { t } = useI18n()

  const optimisedQuery = useState('optimisedQuery', () => true)

  const isPublic = inject(IsPublicInj, ref(false))

  // Interface pages route bulk row ops through the page-scoped adapter — the
  // synthetic view id is unknown to the plain data ops.
  const interfaceDataApi = inject(InterfacePageDataInj, undefined)

  // Ad-hoc toolbar filters (not folded into `where`/xWhere) — the interface
  // delete-all forwards them so its scope matches the select-all count.
  const smartsheetStore = useSmartsheetStore()

  const reloadAggregate = inject(ReloadAggregateHookInj)

  const { base } = storeToRefs(useBase())

  const { $api, $ncSocket } = useNuxtApp()

  const isBulkOperationInProgress = ref(false)

  // A reconnect missed events the footer totals depend on: they reload with the next peer refresh.
  let isAggregateStale = false

  const {
    cachedGroups,
    totalGroups,
    toggleExpand,
    groupByColumns,
    isGroupBy,
    buildNestedFilterArr,
    clearGroupCache,
    syncCount: groupSyncCount,
    chunkStates: groupChunkStates,
    fetchMissingGroupChunks,
    refreshLoadedGroups,
    syncSearchedRowCount,
    invalidateGroupAggregations,
    updateGroupAggregations,
    fetchMissingGroupAggregations,
    toggleExpandSubgroups,
    toggleExpandAll,
  } = useInfiniteGroups(viewMeta, meta, where, {
    syncVisibleData,
  })

  const {
    insertRow,
    updateRowProperty,
    addEmptyRow,
    deleteRow,
    deleteRowById,
    updateOrSaveRow,
    cachedRows,
    clearCache,
    totalRows,
    actualTotalRows,
    bulkUpdateView,
    removeRowIfNew,
    syncCount,
    fetchChunk,
    getChunkIndex,
    selectedRows,
    chunkStates,
    isRowSortRequiredRows,
    clearInvalidRows,
    applySorting,
    CHUNK_SIZE,
    isLastRow,
    isFirstRow,
    getExpandedRowIndex,
    loadData,
    updateRecordOrder,
    updateRowFields,
    selectedAllRecords,
    selectedAllRecordsSkipPks,
    loadAggCommentsCount,
    navigateToSiblingRow,
    getRows,
    getDataCache,
    groupDataCache,
    refreshLoadedRows,
    requestPeerRefresh,
    replayOfflineEdits,
    getRowPosition,
  } = useInfiniteData({
    meta,
    viewMeta,
    callbacks: {
      syncVisibleData,
      getCount,
      getWhereFilter: async (_path?: Array<number>) => where?.value ?? '',
      getWhereFilterArr: getGroupFilterArr,
      reloadAggregate: triggerAggregateReload,
      findGroupByPath: (path?: Array<number>) => {
        return findGroupByPath(cachedGroups.value, path)
      },
      refreshInPlace: () => {
        if (isAggregateStale) {
          isAggregateStale = false
          reloadAggregate?.trigger(undefined)
        }
        return refreshInPlace()
      },
      refreshGroupAggregations: (changedFields?: string[]) => {
        // The non-canvas group-by grid keeps its rows outside these caches: let it reload.
        if (!isGridCacheInUse(groupChunkStates.value)) {
          refreshInPlace()
          return
        }
        if (invalidateGroupAggregations(changedFields)) syncVisibleData()
      },
    },
    groupByColumns,
    where,
    isPublic,
    retryOfflineEdits: true,
  })

  function triggerAggregateReload(params: {
    fields?: Array<{ title: string; aggregation?: string | undefined }>
    path: Array<number>
  }) {
    const { fields, path } = params

    reloadAggregate?.trigger(params)

    if (!isGroupBy.value) {
      return
    }

    function collectChildGroups(group: CanvasGroup): CanvasGroup[] {
      const result: CanvasGroup[] = [group]
      if (group.groups && group.groups.size > 0) {
        for (const childGroup of group.groups.values()) {
          result.push(...collectChildGroups(childGroup))
        }
      }
      return result
    }

    const targetGroup = findGroupByPath(cachedGroups.value, path)
    if (!targetGroup) return

    const groupsToUpdate = collectChildGroups(targetGroup)
    updateGroupAggregations(groupsToUpdate, fields)

    if (path.length > 1) {
      for (let i = path.length - 1; i > 0; i--) {
        const parentPath = path.slice(0, i)
        const parentGroup = findGroupByPath(cachedGroups.value, parentPath)
        if (parentGroup) {
          const parentAndChildren = collectChildGroups(parentGroup)
          updateGroupAggregations(parentAndChildren, fields)
        }
      }
    }
  }

  const reloadAggregateListener = (v: Record<string, any> = {}) => {
    const { path, fields } = v
    if (!path?.length && isGroupBy.value) {
      const allGroups: CanvasGroup[] = []

      function collectAllGroups(groups: Map<number, CanvasGroup>) {
        const groupArray = Array.from(groups.values())
        allGroups.push(...groupArray)

        for (const group of groupArray) {
          if (group.groups && group.groups.size > 0) {
            collectAllGroups(group.groups)
          }
        }
      }

      collectAllGroups(cachedGroups.value)

      if (allGroups.length) {
        updateGroupAggregations(allGroups, fields)
      }
    }
  }

  reloadAggregate?.on(reloadAggregateListener)

  // While the socket is disconnected (e.g. tab left idle for hours) every realtime
  // data event is missed — peers moving records between groups, deletes, updates —
  // so group counts and cached rows go stale and moved-out records linger as loading
  // placeholders. A page reload fixes it; so does resyncing the view on reconnect.
  // Not on the first handshake (data is already fresh then); also after a socket rebuilt on
  // token refresh, which drops events too.
  // Jittered and rate limited like a peer's refresh: a deploy reconnects every client at once.
  // After a brief cut, at most once per 5 minutes: a load balancer that cuts idle websockets does
  // so on a cycle. On its own timer: a delay passed to the peer limiter would hold back peers'
  // refreshes too.
  const reconnectRefresh = createReconnectRefreshGate(() => {
    // Footer/column aggregations aren't re-fetched by the data reload (group aggregations
    // reload with their chunks, but the view-level footer only reloads on view switch).
    isAggregateStale = true
    requestPeerRefresh()
  })

  const offSocketReady = $ncSocket.onReconnect(async ({ downMs }: { downMs?: number } = {}) => {
    // Save edits queued while offline first, so the resync shows them instead of the old values
    try {
      await replayOfflineEdits()
    } finally {
      reconnectRefresh.request(downMs)
    }
  })

  onBeforeUnmount(() => {
    reloadAggregate?.off(reloadAggregateListener)
    offSocketReady?.()
    reconnectRefresh.cancel()
  })

  function getCount(path?: Array<number>) {
    if (!path?.length) return
    let currentGroups = cachedGroups.value
    const pathCopy = [...path]

    for (let i = 0; i < path.length - 1; i++) {
      const groupIndex = pathCopy[i]
      const group = currentGroups.get(groupIndex)

      if (!group || !group.groups) {
        console.warn(`Invalid path: Group at index ${groupIndex} not found or has no subgroups`)
        return undefined
      }

      currentGroups = group.groups
    }

    const finalIndex = pathCopy[path.length - 1]
    const targetGroup = currentGroups.get(finalIndex)

    if (!targetGroup) {
      console.warn(`Target group at path [${path}] not found`)
      return undefined
    }

    return targetGroup.count
  }

  async function getGroupFilterArr(path: Array<number> = [], _ignoreWhereFilter = false) {
    let group = findGroupByPath(cachedGroups.value, path)

    if (!group) {
      try {
        let currentGroups = cachedGroups.value
        let parentGroup: CanvasGroup | undefined
        let targetIndex: number | undefined

        for (let depth = 0; depth < path.length; depth++) {
          const groupIndex = path[depth]
          const currentGroup = currentGroups.get(groupIndex)

          if (!currentGroup) {
            targetIndex = groupIndex
            break
          }

          if (depth === path.length - 1) {
            targetIndex = groupIndex
            break
          }

          if (!currentGroup.isExpanded || !currentGroup.groups) {
            return []
          }

          parentGroup = currentGroup
          currentGroups = currentGroup.groups
        }

        if (targetIndex !== undefined) {
          await fetchMissingGroupChunks(targetIndex, targetIndex, parentGroup)
        }

        group = findGroupByPath(cachedGroups.value, path)
      } catch (error) {
        console.error(`Failed to load group for path ${path}:`, error)
        return []
      }
    }

    return buildNestedFilterArr(group)
  }

  function syncVisibleData() {
    reloadVisibleDataHook?.trigger()
  }

  let isRefreshingInPlace = false
  // Calls made during a run: one more run once it ends, whose result they all share.
  let queuedRefresh: RefreshRun | null = null
  // Calls in the same tick share one run.
  let pendingRefresh: RefreshRun | null = null

  const newRefreshRun = (callerReports: boolean): RefreshRun => {
    let resolveRun!: (result: RefreshInPlaceResult) => void
    const promise = new Promise<RefreshInPlaceResult>((resolve) => (resolveRun = resolve))
    return { promise, resolve: resolveRun, callerReports }
  }

  /**
   * Resync after peers' changes without the loader or clearing the grid: refetch the loaded
   * groups and rows over what's on screen. Groups whose value or index changed drop their rows,
   * which the next render refetches. Calls in the same tick share one run (a linked record
   * created in a cell fires both the row and the view hook); calls during a run coalesce into
   * one more run.
   *
   * A failure toasts, unless a caller passed `callerReports` to report it from the result.
   */
  function refreshInPlace({ callerReports = false }: RefreshInPlaceOptions = {}) {
    if (pendingRefresh) {
      pendingRefresh.callerReports ||= callerReports
      return pendingRefresh.promise
    }

    const run = newRefreshRun(callerReports)
    pendingRefresh = run
    Promise.resolve().then(async () => {
      pendingRefresh = null
      run.resolve(await runRefreshInPlace(run))
    })
    return run.promise
  }

  function queueRefresh(callerReports: boolean) {
    if (queuedRefresh) queuedRefresh.callerReports ||= callerReports
    else queuedRefresh = newRefreshRun(callerReports)
    return queuedRefresh.promise
  }

  async function runRefreshInPlace(run: Pick<RefreshRun, 'callerReports'>): Promise<RefreshInPlaceResult> {
    // Before the cache check: a run in flight has its chunks marked `loading`.
    if (isRefreshingInPlace) return queueRefresh(run.callerReports)

    // Nothing in these caches: the paginated table or the non-canvas group-by renders this view.
    if (!isGridCacheInUse(isGroupBy.value ? groupChunkStates.value : chunkStates.value)) {
      reloadViewDataHook?.trigger({ shouldShowLoading: false })
      return { refreshed: true }
    }

    return withRefreshLock(async () => {
      if (isGroupBy.value) await refreshGroupsInPlace()
      else await refreshLoadedRows()
    }, run)
  }

  /**
   * Runs a partial refresh (group refetch, rows over given paths) under the in-place lock; while a
   * full refresh runs, queues another instead.
   */
  function refreshPartInPlace(
    refresh: (refreshRows: (paths: number[][]) => Promise<void>) => Promise<void>,
  ): Promise<RefreshInPlaceResult> {
    if (isRefreshingInPlace) return queueRefresh(false)
    return withRefreshLock(
      () =>
        refresh(async (paths) => {
          await Promise.all(paths.map((path) => refreshLoadedRows(path)))
        }),
      { callerReports: false },
    )
  }

  async function withRefreshLock(
    refresh: () => Promise<void>,
    run: Pick<RefreshRun, 'callerReports'>,
  ): Promise<RefreshInPlaceResult> {
    isRefreshingInPlace = true
    let error: unknown

    try {
      await refresh()
    } catch (e) {
      // Not rethrown: most refreshes are background resyncs nobody awaits.
      error = e ?? new Error('Failed to refresh grid in place')
      console.error('Failed to refresh grid in place', e)
    } finally {
      isRefreshingInPlace = false
      syncVisibleData()
    }

    // Not awaited: the lock is already released, so a call landing meanwhile would start a run
    // alongside the queued one. A cancel was superseded by a newer load and isn't a failure.
    const isCancelled = axios.isCancel(error)
    if (error && !run.callerReports && !isCancelled) {
      extractSdkResponseErrorMsg(error as any).then((msg) => message.error(msg))
    }

    const queued = queuedRefresh
    if (queued) {
      queuedRefresh = null
      queued.resolve(await runRefreshInPlace(queued))
    }

    return { refreshed: !error || isCancelled }
  }

  async function refreshGroupsInPlace() {
    // Search reloads arrive here, not through syncCount: SearchData triggers the
    // reload with `inPlace`, which onReloadViewData short-circuits. The badge's
    // counts are independent of the group refresh, so don't hold it up.
    const searchCounts = syncSearchedRowCount().catch((e) => console.error('Failed to sync searched row count', e))

    const { stalePaths, keptLeafGroups, countUpdates, aborted } = await refreshLoadedGroups()
    // A reload replaced the groups meanwhile: their row caches belong to the new grid.
    if (aborted) return await searchCounts

    // Dropped rather than cleared, so a chunk request in flight for the old group is discarded.
    const staleKeys = stalePaths.map((path) => path.join('-'))
    for (const key of [...groupDataCache.value.keys()]) {
      if (staleKeys.some((staleKey) => key === staleKey || key.startsWith(`${staleKey}-`))) {
        groupDataCache.value.delete(key)
      }
    }

    // A kept group's new count lands with its rows, not before: otherwise a moved row stays
    // listed under the new count, and the group's last row drops off, until the rows arrive.
    const nextCount = new Map(countUpdates.map(({ group, count }) => [group, count]))
    const applyCount = (group: CanvasGroup) => {
      if (!nextCount.has(group)) return
      group.count = nextCount.get(group)!
      nextCount.delete(group)
    }

    try {
      await Promise.all(
        keptLeafGroups
          .filter((group) => group.path?.length)
          .map((group) =>
            refreshLoadedRows(group.path!, { total: nextCount.get(group) ?? group.count, applyTotal: () => applyCount(group) }),
          ),
      )
    } finally {
      // Groups with no rows on screen (collapsed, or parents) take theirs once the rows are in.
      for (const [group, count] of nextCount) group.count = count
    }

    await searchCounts
  }

  /** Resolves the number of saved records deleted (0 when nothing was deleted or the delete failed). */
  async function deleteSelectedRows(path: Array<number> = []): Promise<number> {
    let removedRowsData: Record<string, any>[] = []
    let compositePrimaryKey = ''
    isBulkOperationInProgress.value = true
    const dataCache = getDataCache(path)

    for (const row of dataCache.selectedRows.value) {
      const { row: rowData, rowMeta } = row

      if (!rowMeta.selected || rowMeta.new) {
        continue
      }

      const extractedPk = extractPk(meta?.value?.columns as ColumnType[])
      const compositePkValue = extractPkFromRow(rowData, meta?.value?.columns as ColumnType[]) as string
      const pkData = rowPkData(rowData, meta?.value?.columns as ColumnType[])

      if (extractedPk && compositePkValue) {
        if (!compositePrimaryKey) compositePrimaryKey = extractedPk
        removedRowsData.push({
          [compositePrimaryKey]: compositePkValue as string,
          pkData,
          row: deepClone(rowData),
          rowMeta,
        })
      }
    }

    if (!removedRowsData.length) return 0

    try {
      // Full-record enrichment uses the PLAIN data ops — interface pages skip
      // it (cached rows already hold every field the page may serve).
      if (!interfaceDataApi) {
        const { list = [] } = await $api.internal.getOperation((meta.value as any).fk_workspace_id!, meta.value!.base_id!, {
          operation: 'dataList',
          tableId: meta.value?.id as string,
          pks: removedRowsData.map((row) => row[compositePrimaryKey]).join(','),
          getHiddenColumns: true,
          limit: removedRowsData.length,
        })

        removedRowsData = removedRowsData.map((row) => {
          const rowObj = row.row
          const rowPk = rowPkData(rowObj, meta.value?.columns as ColumnType[])

          const fullRecord = list.find((r: Record<string, any>) => {
            return Object.keys(rowPk).every((key) => r[key] === rowPk[key])
          })

          if (!fullRecord) return { ...row }
          return {
            ...row,
            row: { ...fullRecord },
          }
        })
      }

      // Quiet, so a failure reaches the catch below instead of being swallowed as success.
      await bulkDeleteRows(
        removedRowsData.map((row) => row.pkData),
        { notify: false },
      )
    } catch (e: any) {
      const errorMessage = await extractSdkResponseErrorMsg(e)
      isBulkOperationInProgress.value = false
      message.error(`${t('msg.error.deleteRowFailed')}: ${errorMessage}`)
      return 0
    }

    await updateCacheAfterDelete(removedRowsData, false, path)

    isBulkOperationInProgress.value = false

    await syncCount(path)

    return removedRowsData.length
  }

  async function bulkUpdateRows(
    rows: Row[],
    props: string[],
    {
      metaValue = meta.value,
      onError,
      skipRefresh,
      allowFormerMembers,
    }: {
      metaValue?: TableType
      viewMetaValue?: ViewType
      onError?: (e: any) => void
      skipRefresh?: boolean
      allowFormerMembers?: boolean
    } = {},
    path: Array<number> = [],
  ): Promise<void> {
    isBulkOperationInProgress.value = true

    const dataCache = getDataCache(path)

    await Promise.all(
      rows.map(async (row) => {
        if (row.rowMeta) {
          row.rowMeta.changed = false
          await until(() => !(row.rowMeta?.new && row.rowMeta?.saving)).toMatch((v) => v)
          row.rowMeta.saving = true
        }
      }),
    )
    const pksIndex = [] as { pk: string; rowIndex: number }[]

    const updateArray = rows.map((row) => {
      const pk = rowPkData(row.row, metaValue?.columns as ColumnType[])
      const updateData = props.reduce((acc, prop) => ({ ...acc, [prop]: row.row[prop] }), {})
      pksIndex.push({
        pk: extractPkFromRow(row.row, metaValue?.columns as ColumnType[]) as string,
        rowIndex: row.rowMeta.rowIndex!,
      })
      return { ...updateData, ...pk }
    })

    try {
      let newRows: Record<string, any>

      if (interfaceDataApi?.bulkUpdateRows) {
        // Interface pages — the page-scoped bulk update (grant-authorized;
        // the raw bulk endpoint 403s for interface collaborators). It
        // returns no rows; local optimistic values stand and the page-scoped
        // realtime updates reconcile.
        const pkTitles = ((metaValue?.columns ?? []) as ColumnType[]).filter((c) => c.pk).map((c) => c.title!)
        await interfaceDataApi.bulkUpdateRows(
          rows.map((row) => ({
            rowId: extractPkFromRow(row.row, metaValue?.columns as ColumnType[]) as string,
            data: props.reduce(
              (acc, prop) => (pkTitles.includes(prop) ? acc : { ...acc, [prop]: row.row[prop] }),
              {} as Record<string, any>,
            ),
          })),
          { allowFormerMembers },
        )
        newRows = []
      } else {
        newRows = (await $api.dbTableRow.bulkUpdate(
          NOCO,
          metaValue?.base_id as string,
          metaValue?.id as string,
          updateArray,
          dataSaveQuery({ allowFormerMembers }),
        )) as Record<string, any>
      }

      triggerAggregateReload({ fields: props.map((p) => ({ title: p })), path })

      // Another record may hold a sent row's index by now.
      const cachedRowAt = ({ pk, rowIndex }: { pk: string; rowIndex: number }) => {
        const row = dataCache.cachedRows.value.get(rowIndex)
        return row && extractPkFromRow(row.row, metaValue?.columns as ColumnType[]) === pk ? row : undefined
      }

      // What was sent stands over a list response from before it; interface pages get no rows back.
      const savedAt = Date.now()
      rows.forEach((row, i) => {
        if (row.rowMeta) row.rowMeta.savedAt = savedAt
        const cached = cachedRowAt(pksIndex[i]!)
        if (cached) cached.rowMeta.savedAt = savedAt
      })

      newRows.forEach((newRow: Record<string, any>) => {
        const pk = extractPkFromRow(newRow, metaValue?.columns as ColumnType[])
        const sent = pksIndex.find((pkIndex) => pkIndex.pk === pk)

        if (sent) {
          const { rowIndex } = sent
          const row = cachedRowAt(sent)
          if (row) {
            row.rowMeta.saving = false
            row.row = {
              ...row.row,
              ...newRow,
            }
            // Mark row as hidden if it moved out of user's RLS scope after update
            if (newRow.__nc_rls_hidden) {
              row.rowMeta.isRlsHidden = true
            }
            dataCache.cachedRows.value.set(rowIndex, row)
          }
        }
      })
    } catch (e) {
      console.error(e)
      onError?.(e)
      message.error(await extractSdkResponseErrorMsg(e as any))
      isBulkOperationInProgress.value = false
      return
    } finally {
      rows.forEach((row) => {
        if (row.rowMeta) row.rowMeta.saving = false
      })
    }
    applySorting(rows)
    syncVisibleData()
    if (!skipRefresh) refreshInPlace()
    isBulkOperationInProgress.value = false
  }

  async function bulkUpsertRows(
    insertRows: Row[],
    updateRows: Row[],
    props: string[],
    {
      metaValue = meta.value,
      skipRefresh,
      allowFormerMembers,
    }: {
      metaValue?: TableType
      skipRefresh?: boolean
      allowFormerMembers?: boolean
    } = {},
    columns: Partial<ColumnType>[],
    path: Array<number> = [],
  ) {
    const dataCache = getDataCache(path)

    try {
      isBulkOperationInProgress.value = true
      const rowsToFetch = updateRows.filter((row) => !dataCache.cachedRows.value.has(row.rowMeta.rowIndex!))
      const chunksToFetch = new Set(rowsToFetch.map((row) => Math.floor(row.rowMeta.rowIndex! / CHUNK_SIZE)))

      await Promise.all(Array.from(chunksToFetch).map((chunkId) => fetchChunk(chunkId, path)))

      const getPk = (row: Row) => extractPkFromRow(row.row, metaValue?.columns as ColumnType[])

      const cleanRow = (row: any) => {
        const cleanedRow = { ...row }
        metaValue?.columns?.forEach((col) => {
          // Strip system, virtual and readonly (e.g. AutoNumber) columns — the backend
          // rejects readonly columns in insert/update payloads. Keep pk so upsert can
          // still match existing rows for updates.
          if (col.system || isVirtualCol(col) || (col.readonly && !col.pk)) delete cleanedRow[col.title!]
        })
        return cleanedRow
      }

      updateRows = updateRows.map((row) => {
        const cachedRow = dataCache.cachedRows.value.get(row.rowMeta.rowIndex!)
        if (cachedRow) {
          return {
            ...cachedRow,
            row: { ...cachedRow.row, ...row.row },
            oldRow: cachedRow.row,
          }
        }
        return row
      })

      let bulkUpsertedRows: Record<string, any>[]

      if (interfaceDataApi?.bulkUpsertRows) {
        // Interface pages — one page-scoped request, so the paste is one
        // write and one undo step, the rows get edit grace and the field
        // allow-list applies (the raw upsert 403s for interface collaborators).
        const pkTitles = ((metaValue?.columns ?? []) as ColumnType[]).filter((c) => c.pk).map((c) => c.title!)
        const updateData = updateRows.map((row) => ({
          rowId: getPk(row) as string,
          data: props.reduce(
            (acc, prop) => (pkTitles.includes(prop) ? acc : { ...acc, [prop]: row.row[prop] }),
            {} as Record<string, any>,
          ),
        }))
        const insertData = insertRows.map((row) => cleanRow(row.row))
        const insertedPks = await interfaceDataApi.bulkUpsertRows(
          { insertRows: insertData, updateRows: updateData },
          { allowFormerMembers },
        )

        bulkUpsertedRows = [
          ...insertedPks.map((pk, i) => ({ ...insertData[i], ...pk })),
          ...updateRows.map((row) => cleanRow(row.row)),
        ]
      } else {
        bulkUpsertedRows = await $api.dbTableRow.bulkUpsert(
          NOCO,
          metaValue?.base_id ?? (base.value?.id as string),
          metaValue?.id as string,
          [...insertRows.map((row) => cleanRow(row.row)), ...updateRows.map((row) => cleanRow(row.row))],
          dataSaveQuery({ allowFormerMembers }),
        )
      }

      const existingPks = new Set(Array.from(dataCache.cachedRows.value.values()).map((row) => getPk(row)))
      const [insertedRows, updatedRows] = bulkUpsertedRows.reduce(
        ([inserted, updated], row) => {
          const isPkExisting = existingPks.has(extractPkFromRow(row, metaValue?.columns as ColumnType[]))
          return isPkExisting
            ? [inserted, [...updated, { row, rowMeta: {}, oldRow: row }]]
            : [[...inserted, { row, rowMeta: {}, oldRow: {} }], updated]
        },
        [[], []] as [Row[], Row[]],
      )

      insertedRows.forEach((row: Row, index: number) => {
        const newIndex = dataCache.totalRows.value + index
        row.rowMeta.rowIndex = newIndex
        dataCache.cachedRows.value.set(newIndex, { ...row, rowMeta: { ...row.rowMeta, rowIndex: newIndex } })
      })
      updatedRows.forEach((row: Row) => {
        const existingRow = Array.from(dataCache.cachedRows.value.entries()).find(([_, r]) => getPk(r) === getPk(row))
        if (existingRow) {
          dataCache.cachedRows.value.set(existingRow[0], {
            ...row,
            rowMeta: { ...row.rowMeta, rowIndex: existingRow[0] },
          })
        }
      })

      dataCache.totalRows.value += insertedRows.length

      syncVisibleData()
      if (!skipRefresh) await refreshInPlace()

      return bulkUpsertedRows
    } catch (error: any) {
      message.error(await extractSdkResponseErrorMsg(error))
    } finally {
      isBulkOperationInProgress.value = false
    }
  }

  async function updateCacheAfterDelete(
    rowsToDelete: Record<string, any>[],
    nested = true,
    path: Array<number> = [],
  ): Promise<void> {
    const dataCache = getDataCache(path)
    const maxCachedIndex = Math.max(...dataCache.cachedRows.value.keys())
    const newCachedRows = new Map<number, Row>()

    const deleteSet = new Set(rowsToDelete.map((row) => (nested ? row.row : row).rowMeta.rowIndex))
    const affectedChunks = new Set<number>()
    let deletionCount = 0

    for (let i = 0; i <= maxCachedIndex + 1; i++) {
      if (deleteSet.has(i)) {
        deletionCount++
        affectedChunks.add(getChunkIndex(i))
        continue
      }

      if (dataCache.cachedRows.value.has(i)) {
        const row = dataCache.cachedRows.value.get(i)
        if (row) {
          const newIndex = i - deletionCount

          row.rowMeta.rowIndex = newIndex
          newCachedRows.set(newIndex, row)
          affectedChunks.add(getChunkIndex(i))
          affectedChunks.add(getChunkIndex(newIndex))
        }
      }
    }

    const rowsByChunk = new Map<number, number>()
    for (const [_, row] of newCachedRows) {
      const chunkIndex = getChunkIndex(row.rowMeta.rowIndex)
      rowsByChunk.set(chunkIndex, (rowsByChunk.get(chunkIndex) || 0) + 1)
    }

    for (const chunkIndex of affectedChunks) {
      if (!rowsByChunk.has(chunkIndex) || rowsByChunk.get(chunkIndex) < CHUNK_SIZE) {
        dataCache.chunkStates.value[chunkIndex] = undefined
      }
    }

    const indices = new Set<number>()
    for (const [_, row] of newCachedRows) {
      if (indices.has(row.rowMeta.rowIndex)) {
        console.error(`Op: updateCacheAfterDelete: Duplicate index detected:`, row.rowMeta.rowIndex)
        break
      }
      indices.add(row.rowMeta.rowIndex)
    }

    dataCache.cachedRows.value = newCachedRows
    dataCache.totalRows.value = Math.max(0, dataCache.totalRows.value - rowsToDelete.length)

    await syncCount(path)
    syncVisibleData()
  }

  /** Resolves the number of saved records deleted (0 when there were none). */
  async function deleteRangeOfRows(cellRange: CellRange, path: Array<number> = [], { notify = true } = {}): Promise<number> {
    if (!cellRange._start || !cellRange._end) return 0
    isBulkOperationInProgress.value = true
    const dataCache = getDataCache(path)

    const start = Math.min(cellRange._start.row, cellRange._end.row)
    const end = Math.max(cellRange._start.row, cellRange._end.row)

    let rowsToDelete: Record<string, any>[] = []
    let compositePrimaryKey = ''

    await getRows(start, end, path)

    for (let i = start; i <= end; i++) {
      const cachedRow = dataCache.cachedRows.value.get(i)
      if (!cachedRow) {
        console.warn(`Record at index ${i} not found in local cache`)
        continue
      }

      const { row: rowData, rowMeta } = cachedRow

      if (!rowMeta.new) {
        const extractedPk = extractPk(meta?.value?.columns as ColumnType[])
        const compositePkValue = extractPkFromRow(rowData, meta?.value?.columns as ColumnType[])
        const pkData = rowPkData(rowData, meta?.value?.columns as ColumnType[])

        if (extractedPk && compositePkValue) {
          if (!compositePrimaryKey) compositePrimaryKey = extractedPk

          rowsToDelete.push({
            [compositePrimaryKey]: compositePkValue,
            pkData,
            ...cachedRow,
            rowIndex: i,
          })
        }
      }
    }

    if (!rowsToDelete.length) {
      isBulkOperationInProgress.value = false
      return 0
    }

    try {
      // Same interface skip as `deleteSelectedRows` — plain-op enrichment only.
      if (!interfaceDataApi) {
        const { list = [] } = await $api.internal.getOperation((meta.value as any).fk_workspace_id!, meta.value!.base_id!, {
          operation: 'dataList',
          tableId: meta.value?.id as string,
          pks: rowsToDelete.map((row) => row[compositePrimaryKey]).join(','),
          getHiddenColumns: 'true',
          limit: rowsToDelete.length,
        })

        rowsToDelete = rowsToDelete.map((row) => {
          const rowObj = row.row
          const rowPk = rowPkData(rowObj, meta.value?.columns as ColumnType[])

          const fullRecord = list.find((r: Record<string, any>) => {
            return Object.keys(rowPk).every((key) => r[key] === rowPk[key])
          })

          if (!fullRecord) {
            console.warn(`Full record not found for row with index ${row.rowMeta.rowIndex}`)
            return row
          }
          row.row = fullRecord
          return row
        })
      }

      // Quiet, so a failure reaches the catch below instead of being swallowed as success.
      await bulkDeleteRows(
        rowsToDelete.map((row) => row.pkData),
        { notify: false },
      )
    } catch (e: any) {
      const errorMessage = await extractSdkResponseErrorMsg(e)
      isBulkOperationInProgress.value = false
      if (!notify) throw new Error(`${t('msg.error.deleteRowFailed')}: ${errorMessage}`)
      message.error(`${t('msg.error.deleteRowFailed')}: ${errorMessage}`)
      throw e
    }

    await updateCacheAfterDelete(rowsToDelete, false, path)
    isBulkOperationInProgress.value = false

    return rowsToDelete.length
  }

  async function bulkDeleteRows(
    rows: Record<string, string>[],
    {
      metaValue = meta.value,
      viewMetaValue = viewMeta.value,
      notify = true,
    }: {
      metaValue?: TableType
      viewMetaValue?: ViewType
      notify?: boolean
    } = {},
  ): Promise<any> {
    // Let adapter failures propagate — the callers toast and leave the row
    // cache intact (the shared catch below swallows, which would evict rows
    // that were never deleted).
    if (interfaceDataApi) {
      await interfaceDataApi.bulkDeleteRows(rows.map((pkData) => Object.values(pkData).join('___')))

      triggerAggregateReload({ path: [] })

      return rows
    }

    try {
      const bulkDeletedRowsData = await $api.internal.postOperation(
        (metaValue as any).fk_workspace_id!,
        metaValue!.base_id!,
        {
          operation: 'dataDelete',
          tableId: metaValue?.id as string,
          viewId: viewMetaValue?.id as string,
        },
        rows.length === 1 ? rows[0] : rows,
      )

      triggerAggregateReload({ path: [] })

      return rows.length === 1 && bulkDeletedRowsData ? [bulkDeletedRowsData] : bulkDeletedRowsData
    } catch (error: any) {
      // Quiet callers handle the failure themselves (and must not evict rows that weren't deleted).
      if (!notify) throw error
      const errorMessage = await extractSdkResponseErrorMsg(error)
      message.error(`Bulk delete failed: ${errorMessage}`)
    }
  }

  /** Resolves false when the delete failed, so the caller can keep the selection. */
  async function bulkDeleteAll(path: Array<number> = []) {
    let succeeded = false

    try {
      isBulkOperationInProgress.value = true

      const skipPks = Object.values(selectedAllRecordsSkipPks.value).join(',')

      if (interfaceDataApi) {
        // The interface has no persisted view for the server to re-apply filters
        // from, so forward the live search (`where`) + ad-hoc toolbar filters —
        // the same narrowing select-all counted; the viz scope bounds it server-side.
        if (!interfaceDataApi.bulkDeleteAll) {
          throw new Error('Delete all records is not available on this surface')
        }

        await interfaceDataApi.bulkDeleteAll({
          where: where?.value,
          filtersArr: smartsheetStore?.nestedFilters?.value ?? [],
          skipPks,
        })
      } else {
        await $api.internal.postOperation(
          (meta.value as any).fk_workspace_id!,
          meta.value!.base_id!,
          {
            operation: 'bulkDataDeleteAll',
            tableId: meta.value.id!,
            where: where?.value,
            // An all-fields search is not part of `where`
            ...smartsheetStore?.searchQueryParams?.value,
            viewId: viewMeta.value?.id,
            skipPks,
          },
          {},
        )
      }

      succeeded = true
    } catch (error: any) {
      message.error(`Bulk delete failed: ${await extractSdkResponseErrorMsg(error)}`)
    } finally {
      // From the grouped grid's root, every group lost rows
      if (isGroupBy.value && !path.length) {
        isBulkOperationInProgress.value = false
        await refreshInPlace()
      } else {
        clearCache(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, path)
        await syncCount(path)
        syncVisibleData?.()
      }
      triggerAggregateReload({ path })
      isBulkOperationInProgress.value = false
    }

    return succeeded
  }

  return {
    cachedRows,
    loadData,
    getRowPosition,
    refreshInPlace,
    refreshPartInPlace,
    insertRow,
    updateRowProperty,
    addEmptyRow,
    deleteRow,
    deleteRowById,
    deleteSelectedRows,
    deleteRangeOfRows,
    updateOrSaveRow,
    bulkUpdateRows,
    bulkUpsertRows,
    bulkUpdateView,
    bulkDeleteAll,
    loadAggCommentsCount,
    syncCount,
    removeRowIfNew,
    navigateToSiblingRow,
    getExpandedRowIndex,
    optimisedQuery,
    isLastRow,
    isFirstRow,
    clearCache,
    totalRows,
    actualTotalRows,
    selectedRows,
    syncVisibleData,
    chunkStates,
    clearInvalidRows,
    applySorting,
    isRowSortRequiredRows,
    isBulkOperationInProgress,
    updateRecordOrder,
    updateRowFields,
    selectedAllRecords,
    selectedAllRecordsSkipPks,
    getRows,
    getDataCache,
    groupDataCache,
    // Groupby
    cachedGroups,
    totalGroups,
    toggleExpand,
    groupByColumns,
    isGroupBy,
    groupSyncCount,
    fetchMissingGroupChunks,
    fetchMissingGroupAggregations,
    clearGroupCache,
    toggleExpandSubgroups,
    toggleExpandAll,
  }
}
