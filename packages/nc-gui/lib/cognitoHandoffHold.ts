/**
 * Held for the rest of the page load when a Cognito session left in this browser must not sign the
 * page in: an SSO sign-in is finishing here (`short-token`), even if it fails or is cancelled, or the
 * mobile app is signing this browser out (`/mobile-signout`). That session is another account, or the
 * one being ended; signing in with it would also skip the SSO account's TOTP step.
 */
let held = false

export function holdCognitoHandoff() {
  held = true
}

/** A Cognito sign-in made on this page (Amplify's `signIn` event) is the user's own: it may finish. */
export function releaseCognitoHandoff() {
  held = false
}

export function cognitoHandoffHeld() {
  return held
}

export function isMobileSignoutPath(pathname: string) {
  return /\/mobile-signout\/?$/.test(pathname)
}
