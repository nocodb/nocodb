import type { GridColumnType } from 'nocodb-sdk'

// A hard load knows the view id from the route long before the view and table meta arrive.
// The base page starts `viewColumnList` early and `useViewColumns` takes the result once.

const MAX_AGE_MS = 15000

const pending = new Map<string, { promise: Promise<{ list: GridColumnType[] }>; at: number }>()

// View ids are unique only within a base.
const keyOf = (baseId: string, viewId: string) => `${baseId}:${viewId}`

export function stashViewColumnsPrefetch(baseId: string, viewId: string, promise: Promise<{ list: GridColumnType[] }>) {
  const key = keyOf(baseId, viewId)
  promise.catch(() => {
    if (pending.get(key)?.promise === promise) pending.delete(key)
  })
  pending.set(key, { promise, at: Date.now() })
}

/** Resolves to undefined when there is no fresh prefetch or it failed; the caller then loads as usual. */
export async function takeViewColumnsPrefetch(baseId: string, viewId: string) {
  const key = keyOf(baseId, viewId)
  const entry = pending.get(key)
  if (!entry) return undefined

  pending.delete(key)
  if (Date.now() - entry.at > MAX_AGE_MS) return undefined

  return entry.promise.catch(() => undefined)
}
