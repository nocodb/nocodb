/**
 * Sign-ins made for the mobile app. The app opens `/mobile-auth?code_challenge=…`, and that path
 * rides through every sign-in as the page to continue to. A sign-in that carries its challenge is
 * answered with a one-time code instead of a web session, which would end the user's other web
 * session. The code is held until the user approves it on `/mobile-auth`.
 */
export const MOBILE_CHALLENGE_HEADER = 'xc-mobile-challenge'

/** Where the code may go; the server checks it, binds it to the code, and the exchange must name it. */
export const MOBILE_REDIRECT_HEADER = 'xc-mobile-redirect-uri'

/** iPad's desktop user agent is a Mac's; Macs have no touch screen. */
export const MOBILE_TOUCH_HEADER = 'xc-mobile-touch'

export const MOBILE_HANDOFF_EVENT = 'nc-mobile-handoff'

const HELD_KEY = 'nc-mobile-handoff-code'

const PENDING_KEY = 'nc-mobile-handoff-pending'

const PENDING_TTL_MS = 10 * 60_000

// The server's code lives 120s; leave time to redeem it.
const HELD_TTL_MS = 90_000

// Sign-in endpoints the server answers with a code when it gets a challenge. Not sign-up: a new
// account has no other web session to end.
const SIGN_IN_URL = /\/auth\/(?:user\/signin|mfa\/verify|cognito|long-lived-token|\w+\/genTokenByCode)(?:\?|$)/

export interface MobileHandoff {
  challenge: string
  redirectUri: string
  /** The `/mobile-auth` page to return to, as a router path. */
  returnUrl: string
}

export const isMobileAuthPath = (path: string) => /\/mobile-auth\/?$/.test(path)

export const isMobileHandoffSignInUrl = (url?: string) => SIGN_IN_URL.test(url ?? '')

function fromPath(path: string | null | undefined): MobileHandoff | null {
  if (!path?.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return null
  try {
    const url = new URL(path, window.location.origin)
    const challenge = url.searchParams.get('code_challenge')
    const redirectUri = url.searchParams.get('redirect_uri')
    // RFC 7636: base64url(sha256(verifier)) is always 43 characters.
    if (!isMobileAuthPath(url.pathname) || !challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || !redirectUri) return null
    return { challenge, redirectUri, returnUrl: `${url.pathname}${url.search}` }
  } catch {
    return null
  }
}

/**
 * Notes that a sign-in is being made for the app, so it survives the round trip through a provider
 * and the URL cleanups on the way back. It expires: an abandoned app sign-in must not turn a later,
 * ordinary one into a hand-off.
 */
export function rememberMobileHandoff(path: string | null | undefined) {
  const handoff = fromPath(path)
  if (!handoff) return
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...handoff, at: Date.now() }))
  } catch {
    // storage unavailable: the sign-in starts a web session instead
  }
}

function pendingMobileHandoff(): MobileHandoff | null {
  try {
    const pending = JSON.parse(window.sessionStorage.getItem(PENDING_KEY) ?? 'null')
    if (!pending || Date.now() - pending.at > PENDING_TTL_MS) return null
    return fromPath(pending.returnUrl)
  } catch {
    return null
  }
}

/** The app's sign-in this page is part of, if any: this page, or one remembered. */
export function getMobileHandoff(): MobileHandoff | null {
  try {
    return fromPath(`${window.location.pathname}${window.location.search}`) ?? pendingMobileHandoff()
  } catch {
    return null
  }
}

export function holdMobileHandoffCode(handoff: MobileHandoff, code: string, email?: string) {
  try {
    window.sessionStorage.setItem(HELD_KEY, JSON.stringify({ ...handoff, code, email, at: Date.now() }))
  } catch {
    // storage unavailable: the page asks for a new sign-in
  }
  window.dispatchEvent(new Event(MOBILE_HANDOFF_EVENT))
}

function heldEntry(challenge: string, redirectUri: string) {
  try {
    const held = JSON.parse(window.sessionStorage.getItem(HELD_KEY) ?? 'null')
    return held?.challenge === challenge && held.redirectUri === redirectUri && Date.now() - held.at < HELD_TTL_MS ? held : null
  } catch {
    return null
  }
}

/** The code a sign-in left for this challenge and return link, while it is still redeemable. */
export const heldMobileHandoffCode = (challenge: string, redirectUri: string): string | null =>
  heldEntry(challenge, redirectUri)?.code ?? null

/** The account that code signs in, for the approve screen. */
export const heldMobileHandoffEmail = (challenge: string, redirectUri: string): string | null =>
  heldEntry(challenge, redirectUri)?.email ?? null

/**
 * Where a sign-in goes when the server answered it with a code, not a session: the approve page,
 * or null for an ordinary answer. Every caller that reads a session from a sign-in checks this first.
 */
export function mobileHandoffReturn(data: unknown): string | null {
  const answer = data as { code?: unknown; token?: unknown } | null
  if (typeof answer?.code !== 'string' || answer.token) return null
  try {
    const held = JSON.parse(window.sessionStorage.getItem(HELD_KEY) ?? 'null')
    return held?.code === answer.code ? held.returnUrl : null
  } catch {
    return null
  }
}

/**
 * The approve page, when a sign-in has just left its code in this tab. A refresh that falls back to
 * Cognito navigates there itself, and its caller must not then send the user on to /signin.
 */
export function heldMobileHandoffReturn(): string | null {
  try {
    const held = JSON.parse(window.sessionStorage.getItem(HELD_KEY) ?? 'null')
    return held?.returnUrl && Date.now() - held.at < HELD_TTL_MS ? held.returnUrl : null
  } catch {
    return null
  }
}

/** Ends the hand-off: the held code and the path that carried the challenge. */
export function clearMobileHandoff() {
  try {
    window.sessionStorage.removeItem(HELD_KEY)
    window.sessionStorage.removeItem(PENDING_KEY)
    if (fromPath(window.localStorage.getItem('continueAfterSignIn'))) window.localStorage.removeItem('continueAfterSignIn')
  } catch {
    // storage unavailable
  }
}

/**
 * /signin opened on its own: a hand-off remembered from an earlier, abandoned app link must not
 * claim this sign-in. One that /mobile-auth just sent here carries its path in `continueAfterSignIn`.
 */
export function dropStaleMobileHandoff(continuePath: unknown) {
  if (!fromPath(typeof continuePath === 'string' ? continuePath : null)) clearMobileHandoff()
}
