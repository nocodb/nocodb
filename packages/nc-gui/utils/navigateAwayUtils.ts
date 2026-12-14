// long enough for the next document to commit; expires so a cancelled navigation doesn't stick
const NAVIGATE_AWAY_TTL_MS = 15000

let navigatingAwaySince = 0

/** Marks that this page started leaving (e.g. a redirect to an identity provider). */
export function markNavigatingAway() {
  navigatingAwaySince = Date.now()
}

export function isNavigatingAway() {
  return !!navigatingAwaySince && Date.now() - navigatingAwaySince < NAVIGATE_AWAY_TTL_MS
}

/** Undoes `markNavigatingAway` once the navigation was cancelled (e.g. by `window.stop()`). */
export function clearNavigatingAway() {
  navigatingAwaySince = 0
}
