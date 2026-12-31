import { LRUCache } from 'lru-cache'

const cache = new LRUCache<string, any>({ max: 4000 })

// Date values are parsed, shifted to a time zone and formatted on every canvas draw; the text only
// depends on the stored value and the column's format, so it is kept per `key`.
export function cachedDateText<T>(key: string, compute: () => T): T {
  const hit = cache.get(key)
  if (hit !== undefined) return hit as T
  const value = compute()
  cache.set(key, value)
  return value
}

// Part of the key wherever the text follows the browser's time zone
export const localOffsetKey = () => new Date().getTimezoneOffset()
