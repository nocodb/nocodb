/**
 * Helpers for the infinite-scroll row cache shared by the grid (canvas + legacy table),
 * gallery, kanban and shared views.
 *
 * Kept dependency-light (types only) so the pure logic can be unit-tested without the
 * Nuxt auto-import runtime.
 */

/**
 * Write freshly-fetched server rows into an infinite-scroll cache, dropping any stale
 * duplicate of the same record that may already sit at a different index.
 *
 * A record can end up cached at two indices when an optimistic structural change
 * (e.g. `clearInvalidRows` shifting rows up after a record leaves the view, or a
 * re-sort) moves it while a chunk fetch issued against the pre-shift state is still
 * in flight. When that stale fetch resolves it re-adds the record at its old index,
 * leaving the same record rendered twice at the buffer boundary (issue #9464).
 *
 * The freshly-written rows are authoritative, so any other cache entry sharing the same
 * primary key is removed first — guaranteeing the cache never holds a record twice.
 * Rows without a primary key (unsaved new rows) are left untouched.
 *
 * Removing a duplicate leaves a hole in its chunk, so the removed indices are returned —
 * callers must mark those chunks unloaded or the hole renders as a permanent placeholder.
 *
 * A refetch over a row already cached at the same index updates that Row in place, so an
 * open editor or the selection keeps pointing at it; a row with an unsaved local edit is kept.
 * So is a row saved since the request was sent (`rowMeta.savedAt`): the response may predate
 * the save, and would show the cell reverted. Both also hold when the response moves the row.
 *
 * @param cachedRows  the index -> Row cache to mutate in place
 * @param newItems    rows just fetched/formatted from the server
 * @param getPk       extracts a stable primary key from a row's data (null when absent)
 * @param requestedAt when the request for `newItems` was sent (`Date.now()`); undefined skips the saved-row check
 * @returns           indices whose stale duplicate was removed
 */
export const upsertCachedRows = (
  cachedRows: Map<number, Row>,
  newItems: Row[],
  getPk: (row: Record<string, any>) => string | null,
  requestedAt: number | undefined,
): number[] => {
  const removedIndices: number[] = []
  const isSavedSinceRequest = (row: Row) => requestedAt != null && (row.rowMeta?.savedAt ?? 0) >= requestedAt
  // Rows whose values the response must not replace, by pk: kept wherever it places them.
  const isKept = (row: Row) => isSavedSinceRequest(row) || !!row.rowMeta?.saving || !!row.rowMeta?.changed
  const keptRows = new Map<string, Row>()

  if (!newItems?.length) return removedIndices

  const incomingPks = new Set<string>()
  const incomingIndices = new Set<number>()

  for (const item of newItems) {
    incomingIndices.add(item.rowMeta.rowIndex!)
    const pk = getPk(item.row)
    if (pk !== null && pk !== '') incomingPks.add(pk)
  }

  if (incomingPks.size) {
    for (const [index, row] of cachedRows) {
      const pk = getPk(row.row)
      if (pk !== null && pk !== '' && incomingPks.has(pk)) {
        if (isKept(row)) keptRows.set(pk, row)
        // Indices the new rows will overwrite anyway don't need a stale-duplicate check.
        if (incomingIndices.has(index)) continue
        cachedRows.delete(index)
        removedIndices.push(index)
      }
    }
  }

  for (const item of newItems) {
    const index = item.rowMeta.rowIndex!
    const existing = cachedRows.get(index)
    const pk = getPk(item.row)

    if (existing && pk !== null && pk !== '' && getPk(existing.row) === pk) {
      if (existing.rowMeta?.new || existing.rowMeta?.saving || existing.rowMeta?.changed) continue
      if (isSavedSinceRequest(existing)) continue
      Object.assign(existing.row, item.row)
      existing.oldRow = { ...item.oldRow }
      // Comment counts load after the rows, so the fresh row has none yet.
      existing.rowMeta = {
        ...item.rowMeta,
        // The legacy grid keys rows on it; dropping it remounts the row.
        new: existing.rowMeta?.new,
        selected: existing.rowMeta?.selected,
        commentCount: item.rowMeta.commentCount ?? existing.rowMeta?.commentCount,
      }
      continue
    }

    const kept = pk !== null ? keptRows.get(pk) : undefined
    if (kept) {
      kept.rowMeta.rowIndex = index
      cachedRows.set(index, kept)
      continue
    }

    cachedRows.set(index, item)
  }

  return removedIndices
}

/**
 * Mark the chunks that lost a row to `upsertCachedRows` as unloaded so they refetch. The chunks
 * just written are skipped — they're fresh, and re-marking them would refetch them for nothing.
 */
export const invalidateChunksAt = <T>(
  chunkStates: Array<T | undefined>,
  removedIndices: number[],
  chunkSize: number,
  writtenChunks: number[] = [],
) => {
  for (const index of removedIndices) {
    const chunk = Math.floor(index / chunkSize)
    if (!writtenChunks.includes(chunk)) chunkStates[chunk] = undefined
  }
}

/**
 * Where a row that isn't cached belongs among the cached ones: `at` is the index it takes (cached
 * rows from there shift), `exact` when its neighbours are known, `inside` when it falls between
 * two adjacent cached rows. Past every cached row, `at` is `total`.
 * Null when the row can't be compared to any cached row.
 */
export const locateRow = (
  compare: (row: Row) => number | null,
  cachedRows: Map<number, Row>,
  total: number,
): { at: number; exact: boolean; inside: boolean } | null => {
  const indexes = Array.from(cachedRows.keys()).sort((a, b) => a - b)
  let compared = 0
  for (let position = 0; position < indexes.length; position++) {
    const index = indexes[position]!
    const row = cachedRows.get(index)!
    // Flagged out of the view (or unsaved): not in the server's order.
    if (row.rowMeta.isValidationFailed || row.rowMeta.new) continue
    const result = compare(row)
    if (result === null) continue
    compared++
    if (result < 0) {
      const adjacent = position > 0 && indexes[position - 1] === index - 1
      return adjacent ? { at: index, exact: true, inside: true } : { at: index, exact: index === 0, inside: false }
    }
  }
  if (!compared) return null
  return { at: total, exact: indexes[indexes.length - 1] === total - 1, inside: false }
}

/** Moves every cached row at or past `from` by `by`, keeping each row's own index in step. */
export const shiftCachedRows = (cachedRows: Map<number, Row>, from: number, by: number) => {
  const moving = Array.from(cachedRows.entries())
    .filter(([index]) => index >= from)
    .sort((a, b) => (by > 0 ? b[0] - a[0] : a[0] - b[0]))
  for (const [index, row] of moving) {
    row.rowMeta.rowIndex = index + by
    cachedRows.delete(index)
    cachedRows.set(index + by, row)
  }
}

/**
 * Applies a peer's update to a row the cache doesn't hold, from where `compare` places the row's
 * current values (see `unloadedRowPatchKind`): shifts the cached rows and gives the change to the
 * total, plus the index the row itself takes when it now belongs among the cached ones.
 * Null, with the cache untouched, when the place can't be told: nothing compares, a cached row
 * ties (the order between them is unknown), a cached row awaits its move to a new sorted place
 * (`isRowOrderUpdated`), or the cache contradicts it. A `move` only knows where the row was when
 * the cache is one run from row 0: past its end.
 */
export const placeUnloadedRowChange = (
  kind: 'insert' | 'remove' | 'move',
  compare: (row: Row) => number | null,
  cachedRows: Map<number, Row>,
  total: number,
): { totalChange: -1 | 0 | 1; insertAt: number | null } | null => {
  for (const row of cachedRows.values()) {
    if (row.rowMeta.isRowOrderUpdated) return null
  }

  let isTied = false
  const spot = locateRow(
    (row) => {
      const result = compare(row)
      if (result === 0) isTied = true
      return result
    },
    cachedRows,
    total,
  )
  if (!spot || isTied) return null

  if (kind === 'remove') {
    // An unloaded row can't have sat between adjacent cached rows, above row 0 or past a loaded tail.
    if (spot.exact) return null
    shiftCachedRows(cachedRows, spot.at, -1)
    return { totalChange: -1, insertAt: null }
  }

  if (kind === 'move') {
    let last = -1
    for (const index of cachedRows.keys()) last = Math.max(last, index)
    if (cachedRows.size >= total || last !== cachedRows.size - 1) return null
    // Still past the cached rows: nothing on screen moved.
    if (spot.at === total) return { totalChange: 0, insertAt: null }
  }

  shiftCachedRows(cachedRows, spot.at, 1)
  return { totalChange: kind === 'insert' ? 1 : 0, insertAt: spot.exact ? spot.at : null }
}

/**
 * The cached row an open editor stays bound to: the one at its index while that is still the
 * same record, else that record wherever a refresh moved it. Undefined once it left the cache:
 * the editor keeps the row it has rather than take the record now at that index.
 */
export const findEditedRow = (
  edited: Row,
  cachedRows: Map<number, Row>,
  getPk: (row: Record<string, any>) => string | null,
): Row | undefined => {
  const atIndex = cachedRows.get(edited.rowMeta.rowIndex ?? Infinity)
  const pk = getPk(edited.row)
  // An unsaved row has no key yet: only its index tells it apart.
  if (pk === null || pk === '') return atIndex
  if (atIndex && getPk(atIndex.row) === pk) return atIndex
  for (const row of cachedRows.values()) {
    if (getPk(row.row) === pk) return row
  }
  return undefined
}

/**
 * Unloads every chunk with a slot the cache doesn't hold, so it refetches: a shift
 * can open a hole at any chunk edge when the cache isn't contiguous, and a loaded chunk's hole
 * renders as a permanent placeholder. A chunk still loading is left to its fetch.
 */
export const invalidateChunksWithHoles = (
  chunkStates: Array<string | undefined>,
  cachedRows: Map<number, Row>,
  total: number,
  chunkSize: number,
) => {
  for (let chunk = 0; chunk < chunkStates.length; chunk++) {
    if (chunkStates[chunk] !== 'loaded') continue
    const end = Math.min((chunk + 1) * chunkSize, total)
    for (let index = chunk * chunkSize; index < end; index++) {
      if (!cachedRows.has(index)) {
        chunkStates[chunk] = undefined
        break
      }
    }
  }
}

/**
 * The chunks an in-place refresh refetches: those loaded, plus any still holding cached rows
 * though unloaded (a peer delete shifts the rows and unloads their chunk, but they stay on
 * screen). A chunk mid-fetch is left to that fetch. Chunk 0 always counts, so an empty view clears.
 */
export const chunksToRefresh = (
  chunkStates: Array<string | undefined>,
  cachedIndices: Iterable<number>,
  total: number,
  chunkSize: number,
): number[] => {
  const limit = Math.max(total, 1)
  const chunks = new Set<number>()
  chunkStates.forEach((state, chunkId) => {
    if (state === 'loaded' && chunkId * chunkSize < limit) chunks.add(chunkId)
  })
  for (const index of cachedIndices) {
    const chunkId = Math.floor(index / chunkSize)
    if (chunkId * chunkSize < limit && chunkStates[chunkId] !== 'loading') chunks.add(chunkId)
  }
  return [...chunks].sort((a, b) => a - b)
}
