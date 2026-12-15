import type { GridColumnType } from 'nocodb-sdk'

// A hard load knows the view id from the route long before the view and table meta arrive.
// The base page starts `viewColumnList` early and `useViewColumns` takes the result once.

const MAX_AGE_MS = 15000

const pending = new Map<string, { promise: Promise<{ list: GridColumnType[] }>; at: number }>()

export function stashViewColumnsPrefetch(viewId: string, promise: Promise<{ list: GridColumnType[] }>) {
  // A failed prefetch is dropped; the view then loads its columns as usual.
  promise.catch(() => {
    if (pending.get(viewId)?.promise === promise) pending.delete(viewId)
  })
  pending.set(viewId, { promise, at: Date.now() })
}

export function takeViewColumnsPrefetch(viewId: string) {
  const entry = pending.get(viewId)
  if (!entry) return undefined

  pending.delete(viewId)
  if (Date.now() - entry.at > MAX_AGE_MS) return undefined

  return entry.promise
}
