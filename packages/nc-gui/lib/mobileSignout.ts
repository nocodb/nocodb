/**
 * The mobile app opens `/mobile-signout` when it signs out, so that its next sign-in through the
 * browser does not land on this browser's leftover session.
 */

const CUSTOM_SCHEME_CALLBACK = 'nocodb://auth'

export interface MobileSignoutCognito {
  domain?: string
  clientId?: string
  logoutUri?: string
}

/**
 * Where to send the browser once this page has signed it out: Cognito's logout, which comes back to
 * `logoutUri` (the app asks for it only where it can catch that link), or the app's own callback.
 * Null for a request the app did not make.
 */
export function mobileSignoutNext(page: URL, cognito?: MobileSignoutCognito): string | null {
  const redirectUri = page.searchParams.get('redirect_uri')
  const state = page.searchParams.get('state')
  const verifiedCallback = `${page.origin}${page.pathname.replace(/\/mobile-signout\/?$/, '')}/mobile-auth/callback`
  if (!state || !redirectUri || (redirectUri !== verifiedCallback && redirectUri !== CUSTOM_SCHEME_CALLBACK)) return null

  if (page.searchParams.get('cognito') === '1' && cognito?.domain && cognito.clientId && cognito.logoutUri) {
    const logout = new URL(`https://${cognito.domain}/logout`)
    logout.searchParams.set('client_id', cognito.clientId)
    logout.searchParams.set('logout_uri', cognito.logoutUri)
    return logout.toString()
  }

  const back = new URL(redirectUri)
  back.searchParams.set('signed_out', '1')
  back.searchParams.set('state', state)
  return back.toString()
}
