import { clearNavigatingAway } from '~/utils/navigateAwayUtils'

// the continue path of the auto-start already made in this tab
const AUTO_START_KEY = 'nc-mobile-auth-auto-start'
// the continue path whose one retry after a chunk-error reload is used
const AUTO_RETRY_KEY = 'nc-mobile-auth-auto-retry'

let isStartedThisLoad = false

/** `'google'` when the return target is the app's `/mobile-auth` hand-off asking for Google. */
export function mobileAuthProviderHint(continuePath?: string | null): 'google' | undefined {
  if (!continuePath?.startsWith('/') || continuePath.startsWith('//') || continuePath.startsWith('/\\')) return

  try {
    const url = new URL(continuePath, 'http://localhost')
    // the router stores it with a trailing slash
    if (url.pathname.replace(/\/$/, '') === '/mobile-auth' && url.searchParams.get('provider') === 'google') return 'google'
  } catch {}
}

// the page's own query only: a stored continue path outlives an abandoned hand-off
function continuePathOf(query: Record<string, unknown>) {
  return typeof query.continueAfterSignIn === 'string' ? query.continueAfterSignIn : null
}

function checkGoogleStart(query: Record<string, unknown>, claim: boolean) {
  if (isStartedThisLoad || query.error || query.error_description) return false

  const continuePath = continuePathOf(query)
  if (mobileAuthProviderHint(continuePath) !== 'google') return false

  try {
    // the hint stays stored through the Google round trip; this stops it firing again on return
    if (sessionStorage.getItem(AUTO_START_KEY) === continuePath) {
      // a chunk-error reload can cancel the redirect before it leaves: allow one more start
      if (!query.reload_attempt || sessionStorage.getItem(AUTO_RETRY_KEY) === continuePath) return false
      if (claim) sessionStorage.setItem(AUTO_RETRY_KEY, continuePath!)
    } else if (claim) {
      sessionStorage.setItem(AUTO_START_KEY, continuePath!)
    }
  } catch {
    return false
  }

  if (claim) isStartedThisLoad = true
  return true
}

/** Whether `claimMobileAuthGoogleStart` would claim now, without claiming. */
export function canClaimMobileAuthGoogleStart(query: Record<string, unknown>) {
  return checkGoogleStart(query, false)
}

/**
 * True once per hand-off when the app asked for Google: then the sign-in page starts it instead
 * of showing the picker. Not after an error (e.g. a cancelled Google), so the picker shows then.
 */
export function claimMobileAuthGoogleStart(query: Record<string, unknown>) {
  return checkGoogleStart(query, true)
}

/**
 * "Use another method" on the auto-start: cancels its Google redirect if one is still pending,
 * and spends the start and its reload retry so the picker stays.
 */
export function cancelMobileAuthGoogleStart(query: Record<string, unknown>, isRedirecting: boolean) {
  isStartedThisLoad = true

  if (isRedirecting && typeof window !== 'undefined' && typeof window.stop === 'function') window.stop()
  clearNavigatingAway()

  const continuePath = continuePathOf(query)
  if (mobileAuthProviderHint(continuePath) !== 'google') return

  try {
    sessionStorage.setItem(AUTO_START_KEY, continuePath!)
    sessionStorage.setItem(AUTO_RETRY_KEY, continuePath!)
  } catch {}
}
