import { ncIsArray } from 'nocodb-sdk'
import type { NestedArray } from './types'

export const modalSizes = {
  xs: {
    width: 'min(calc(100vw - 32px), 448px)',
    height: 'min(90vh, 448px)',
  },
  sm: {
    width: 'min(calc(100vw - 32px), 640px)',
    height: 'min(90vh, 424px)',
  },
  md: {
    width: 'min(80vw, 900px)',
    height: 'min(90vh, 540px)',
    mobile: {
      width: 'min(calc(100vw - 32px), 900px)',
      height: 'min(90vh, 540px)',
    },
  },
  lg: {
    width: 'min(80vw, 1280px)',
    height: 'min(90vh, 864px)',
    mobile: {
      width: 'min(calc(100vw - 32px), 1280px)',
      height: 'min(90vh, 864px)',
    },
  },
  xl: {
    width: 'min(90vw, 1280px)',
    height: 'min(90vh, 864px)',
    mobile: {
      width: 'min(calc(100vw - 32px), 1280px)',
      height: 'min(90vh, 864px)',
    },
  },
  feature: {
    width: 'min(calc(100vw - 32px), 1280px)',
    height: 'min(calc(100vh - 100px), 1024px)',
  },
  fullscreen: {
    width: '100vw',
    height: '100vh',
  },
  extensionFullscreen: {
    width: 'calc(100vw - 32px)',
    height: 'calc(100vh - var(--topbar-height) - 16px)',
  },
}

/**
 * Creates a promise that resolves after a specified delay.
 *
 * @param ms - The delay in milliseconds.
 * @returns A promise that resolves after the specified delay.
 *
 * @example
 * ```ts
 * // Wait for 2 seconds
 * await delay(2000);
 * console.log('2 seconds have passed');
 * ```
 */
export const ncDelay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Performs a case-insensitive search to check if the `query` exists within the `source`.
 *
 * - Handles strings, numbers, and arrays (including nested arrays) of strings/numbers.
 * - Treats `undefined` as an empty string.
 *
 * @param source - The value to search within. Can be:
 *   - A string or number.
 *   - A single-level or nested array of strings/numbers.
 * @param query - The value to search for. Treated as an empty string if `undefined`.
 * @returns `true` if the `query` is found within the `source` (case-insensitively), otherwise `false`.
 *
 * @example
 * ```typescript
 * // Single string or number search
 * searchCompare("Hello World", "world"); // true
 * searchCompare(12345, "234"); // true
 *
 * // Array search
 * searchCompare(["apple", "banana", "cherry"], "Banana"); // true
 * searchCompare([123, 456, 789], "456"); // true
 *
 * // Nested array search
 * searchCompare(["apple", ["banana", ["cherry"]]], "cherry"); // true
 * searchCompare([123, [456, [789]]], "456"); // true
 *
 * // Handling undefined
 * searchCompare(undefined, "test"); // false
 * searchCompare("test", undefined); // true
 * ```
 */
export const searchCompare = (
  source?: NestedArray<string | number | undefined>,
  query?: string,
  onMatch?: (source: string | number | undefined) => void,
): boolean => {
  if (ncIsArray(source)) {
    return source.some((item) => searchCompare(item, query, onMatch))
  }

  const isMatch = (source || '')
    .toString()
    .toLowerCase()
    .includes((query || '').toLowerCase())

  if (isMatch && onMatch) {
    onMatch(source)
  }

  return isMatch
}
