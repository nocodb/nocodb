import axios from 'axios'

const MAX_RECORDS_PER_CALL = 100
const INITIAL_LOAD_SIZE = 100 // Shouldn't exceed MAX_RECORDS_PER_CALL
const CHUNK_SIZE = 50 // Shouldn't exceed MAX_RECORDS_PER_CALL
const BUFFER_SIZE = 100
const PREFETCH_THRESHOLD = 50
const API_THROTTLE = 500

export function useDataFetch({
  chunkStates,
  cachedRows,
  clearCache,
  loadData,
  rowSlice,
  totalRows,
  triggerRefreshCanvas,
  isAlreadyShownUpgradeModal,
  isExternalSource,
  tableColumns,
}: {
  chunkStates: Ref<Array<'loading' | 'loaded' | undefined>>
  cachedRows: Ref<Map<number, Row>>
  clearCache: (start: number, end: number) => void
  loadData: (params?: any, shouldShowLoading?: boolean, path?: Array<number>) => Promise<Array<Row>>
  rowSlice: Ref<{ start: number; end: number }>
  totalRows: Ref<number>
  triggerRefreshCanvas: () => void
  isAlreadyShownUpgradeModal: Ref<boolean>
  isExternalSource: ComputedRef<boolean>
  tableColumns: ComputedRef<ColumnType[]>
}) {
  const { blockExternalSourceRecordVisibility, showUpgradeToSeeMoreRecordsModal } = useEeConfig()

  // previousRowSlice to determine the scroll direction
  const previousRowSlice = ref({ start: rowSlice.value.start, end: rowSlice.value.end })

  let upgradeModalTimer: any

  onBeforeUnmount(() => {
    clearTimeout(upgradeModalTimer)
  })

  /**
   * `beforeCount`: fetch while the row count is still loading, so `totalRows` can't bound it yet.
   * Its rows are dropped if a reload cleared the cache meanwhile (they may predate a filter change),
   * or if `isSuperseded` says a reload ran meanwhile, or if `isStale` says so (e.g. the view changed).
   */
  const fetchChunk = async (
    chunkId: number,
    isInitialLoad = false,
    {
      beforeCount = false,
      isStale,
      isSuperseded,
    }: { beforeCount?: boolean; isStale?: () => boolean; isSuperseded?: () => boolean } = {},
  ) => {
    if (chunkStates.value[chunkId]) return

    const offset = chunkId * CHUNK_SIZE
    const limit = isInitialLoad ? INITIAL_LOAD_SIZE : CHUNK_SIZE

    if (!beforeCount && offset >= totalRows.value) return

    if (
      !isAlreadyShownUpgradeModal.value &&
      offset >= EXTERNAL_SOURCE_VISIBLE_ROWS &&
      blockExternalSourceRecordVisibility(isExternalSource.value)
    ) {
      isAlreadyShownUpgradeModal.value = true

      if (upgradeModalTimer) {
        clearTimeout(upgradeModalTimer)
      }

      upgradeModalTimer = setTimeout(() => {
        showUpgradeToSeeMoreRecordsModal({
          isExternalSource: isExternalSource.value,
          triggerSource: 'grid-records',
        })
        clearTimeout(upgradeModalTimer)
      }, 1000)

      return
    }

    const states = chunkStates.value
    states[chunkId] = 'loading'
    if (isInitialLoad) {
      states[chunkId + 1] = 'loading'
    }
    try {
      const requestedAt = Date.now()
      const newItems = await loadData({ offset, limit, excludeCount: 'true' }, undefined, [])
      // Another view's load owns the current marks: leave them alone.
      if (isStale?.()) return
      if (beforeCount && (chunkStates.value !== states || isSuperseded?.())) {
        // Same view, reset or reloaded meanwhile: release the loading mark (a partial reset copies
        // it over) so the caller's next updateVisibleRows refetches it.
        for (const id of isInitialLoad ? [chunkId, chunkId + 1] : [chunkId]) {
          if (chunkStates.value[id] === 'loading') chunkStates.value[id] = undefined
        }
        return
      }
      const removed = upsertCachedRows(
        cachedRows.value,
        newItems,
        (row) => extractPkFromRow(row, tableColumns.value),
        requestedAt,
      )
      chunkStates.value[chunkId] = 'loaded'
      if (isInitialLoad) {
        chunkStates.value[chunkId + 1] = 'loaded'
      }
      invalidateChunksAt(chunkStates.value, removed, CHUNK_SIZE, isInitialLoad ? [chunkId, chunkId + 1] : [chunkId])
    } catch (error) {
      // A superseded search aborts in flight; the chunk resets below and the new term refetches it.
      if (!axios.isCancel(error)) console.error(`Error fetching chunk ${chunkId}:`, error)
      // Another view's load owns the current marks.
      if (isStale?.()) return
      chunkStates.value[chunkId] = undefined
      if (isInitialLoad) {
        chunkStates.value[chunkId + 1] = undefined
      }
    }
  }

  // Fetch a group of contiguous chunks in one API
  const fetchChunksForGroup = async (group: number[]) => {
    if (group.length === 0) return

    const startChunk = group[0]!
    const endChunk = group[group.length - 1]!
    const offset = startChunk * CHUNK_SIZE
    const limit = (endChunk + 1) * CHUNK_SIZE - offset

    if (offset >= totalRows.value) return

    group.forEach((chunkId) => (chunkStates.value[chunkId] = 'loading'))
    try {
      const requestedAt = Date.now()
      const newItems = await loadData({ offset, limit, excludeCount: 'true' }, undefined, [])
      const removed = upsertCachedRows(
        cachedRows.value,
        newItems,
        (row) => extractPkFromRow(row, tableColumns.value),
        requestedAt,
      )
      group.forEach((chunkId) => (chunkStates.value[chunkId] = 'loaded'))
      invalidateChunksAt(chunkStates.value, removed, CHUNK_SIZE, group)
    } catch (error) {
      if (!axios.isCancel(error)) console.error(`Error fetching chunks group from ${startChunk} to ${endChunk}:`, error)
      group.forEach((chunkId) => (chunkStates.value[chunkId] = undefined))
    }
  }

  const debouncedFetchChunks = useThrottleFn(
    async (chunksToFetch: Set<number>, firstChunkId: number) => {
      // A trailing call runs with args from up to API_THROTTLE ago: skip chunks fetched since.
      const chunks = Array.from(chunksToFetch)
        .filter((chunkId) => !chunkStates.value[chunkId])
        .sort((a, b) => a - b)
      if (chunks.length > 0) {
        const groups: number[][] = []
        let currentGroup: number[] = [chunks[0]!]

        for (let i = 1; i < chunks.length; i++) {
          if (chunks[i] === chunks[i - 1]! + 1) {
            currentGroup.push(chunks[i]!)
          } else {
            groups.push(currentGroup)
            currentGroup = [chunks[i]!]
          }
        }
        groups.push(currentGroup)

        const maxGroupSize = Math.floor(MAX_RECORDS_PER_CALL / CHUNK_SIZE)
        // Disjoint chunk ranges, each with its own states: fetched in parallel.
        const fetches: Promise<void>[] = []
        for (const group of groups) {
          let rest = group
          if (group[0] === 0 && firstChunkId === 0 && !chunkStates.value[0]) {
            // Initial load fetches chunks 0 and 1
            fetches.push(fetchChunk(0, true))
            rest = group.filter((id) => id > 1)
          }
          for (let i = 0; i < rest.length; i += maxGroupSize) {
            fetches.push(fetchChunksForGroup(rest.slice(i, i + maxGroupSize)))
          }
        }
        await Promise.all(fetches)
      }
      nextTick(triggerRefreshCanvas)
    },
    API_THROTTLE,
    true,
  )

  const updateVisibleRows = () => {
    const { start, end } = rowSlice.value
    const firstChunkId = Math.floor(start / CHUNK_SIZE)
    const lastChunkId = Math.floor((end - 1) / CHUNK_SIZE)

    // Determine scroll direction based on previous rowSlice
    let scrollDirection: 'down' | 'up' | 'none' = 'none'
    if (start > previousRowSlice.value.start) {
      scrollDirection = 'down'
    } else if (start < previousRowSlice.value.start) {
      scrollDirection = 'up'
    }

    previousRowSlice.value = { start, end }

    const chunksToFetch = new Set<number>()

    // Always fetch the visible chunk
    for (let chunkId = firstChunkId; chunkId <= lastChunkId; chunkId++) {
      if (!chunkStates.value[chunkId]) {
        chunksToFetch.add(chunkId)
      }
    }

    // Based on the scroll direction, prefetch the next or previous chunk
    if (scrollDirection === 'down' || scrollDirection === 'none') {
      const nextChunkId = lastChunkId + 1
      if (end % CHUNK_SIZE > CHUNK_SIZE - PREFETCH_THRESHOLD && !chunkStates.value[nextChunkId]) {
        chunksToFetch.add(nextChunkId)
      }
    } else if (scrollDirection === 'up') {
      const prevChunkId = firstChunkId - 1
      if (prevChunkId >= 0 && start % CHUNK_SIZE < PREFETCH_THRESHOLD && !chunkStates.value[prevChunkId]) {
        chunksToFetch.add(prevChunkId)
      }
    }

    clearCache(Math.max(0, start - BUFFER_SIZE), Math.min(totalRows.value, end + BUFFER_SIZE))

    // Nothing to fetch: repaint now, and keep the throttle's leading call for a real fetch.
    // (Grouped grids always land here — their rows load per group from the render loop.)
    if (!chunksToFetch.size) {
      nextTick(triggerRefreshCanvas)
      return
    }

    debouncedFetchChunks(chunksToFetch, firstChunkId).catch((error) => {
      console.error('Error fetching chunks:', error)
    })
  }

  const rafId = ref<number | null>(null)
  const rafUpdateVisibleRows = () => {
    if (rafId.value) cancelAnimationFrame(rafId.value)
    rafId.value = requestAnimationFrame(() => {
      updateVisibleRows()
      rafId.value = null
    })
  }

  return {
    fetchChunk,
    updateVisibleRows: rafUpdateVisibleRows,
  }
}
