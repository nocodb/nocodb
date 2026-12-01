import { NcErrorType } from 'nocodb-sdk'

export type GeoDataValidationError = 'format' | 'latitude' | 'longitude'

export type GeoDataParseResult =
  | { value: string; lat: number; lng: number; error?: undefined }
  | { value?: undefined; lat?: undefined; lng?: undefined; error: GeoDataValidationError }

const NUMERIC_RE = /^[-+]?(\d+(\.\d*)?|\.\d+)$/

// Up to 10 decimals, trailing zeros dropped
const formatGeoNumber = (n: number) => {
  const str = n.toFixed(10).replace(/\.?0+$/, '')
  return str === '-0' ? '0' : str
}

/** Splits a stored GeoData value on `;` or `,`, trimming each part. */
export const splitGeoDataValue = (raw?: string | null): string[] => {
  if (!raw || typeof raw !== 'string') return []
  return raw.split(/[;,]/).map((part) => part.trim())
}

export const isValidGeoLatitude = (raw?: string | null) => {
  const part = `${raw ?? ''}`.trim()
  if (!NUMERIC_RE.test(part)) return false
  const lat = Number(part)
  return lat >= -90 && lat <= 90
}

export const isValidGeoLongitude = (raw?: string | null) => {
  const part = `${raw ?? ''}`.trim()
  if (!NUMERIC_RE.test(part)) return false
  const lng = Number(part)
  return lng >= -180 && lng <= 180
}

/** Normalises `lat,lon` / spaced input to `lat;lon`; never clamps an out-of-range value. */
export const parseGeoDataValue = (raw?: string | null): GeoDataParseResult => {
  const parts = splitGeoDataValue(raw)
  if (parts.length !== 2 || parts.some((part) => !NUMERIC_RE.test(part))) return { error: 'format' }

  const [latStr, lngStr] = parts as [string, string]
  if (!isValidGeoLatitude(latStr)) return { error: 'latitude' }
  if (!isValidGeoLongitude(lngStr)) return { error: 'longitude' }

  const lat = Number(latStr)
  const lng = Number(lngStr)
  return { value: `${formatGeoNumber(lat)};${formatGeoNumber(lng)}`, lat, lng }
}

/** The server refusing an offset at or past the end, as it does once rows are deleted. */
const isOffsetPastEnd = (e: unknown) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error === NcErrorType.ERR_INVALID_OFFSET_VALUE

/**
 * Reads up to `max` map records. The server may clamp a page below the limit
 * asked for (100 on Cloud), so keep reading until the list ends.
 */
export const loadMapRecords = async (
  fetchPage: (
    offset: number,
    limit: number,
  ) => Promise<{ list?: Record<string, any>[]; pageInfo?: { isLastPage?: boolean } } | undefined>,
  max = 1000,
): Promise<Record<string, any>[]> => {
  const list: Record<string, any>[] = []
  while (list.length < max) {
    let res
    try {
      res = await fetchPage(list.length, max - list.length)
    } catch (e) {
      // Rows deleted mid-load push the next offset past the end, and only that:
      // a network drop, a 5xx or an expired token must still fail the map rather
      // than leave it quietly short of pins.
      if (!list.length || !isOffsetPastEnd(e)) throw e
      break
    }
    const page = res?.list ?? []
    list.push(...page)
    if (!page.length || res?.pageInfo?.isLastPage !== false) break
  }
  return list.slice(0, max)
}
