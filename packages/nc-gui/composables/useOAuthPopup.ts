import type { FormBuilderOAuthMeta } from 'nocodb-sdk'

/** Where `plugins/oauthReturn.client.ts` posts a popup's redirect URL. */
export const OAUTH_RETURN_CHANNEL = 'nc-oauth-return'

/**
 * The OAuth authorization-code popup dance (PKCE), extracted from the
 * form-builder OAuth field so other surfaces can run it too — e.g. the
 * per-user "Connect your account" card, which performs the same dance but
 * sends the code to the connect op instead of embedding it in a form config.
 *
 * `performOAuthDance(oauthMeta, templateData?)` opens the provider popup and
 * resolves `{ code, code_verifier }` on success, `null` when the user
 * cancelled (popup closed / consent denied) — errors beyond cancellation are
 * surfaced via toast AND return `null`, so callers only proceed on a payload.
 */
export function useOAuthPopup() {
  const generateState = () => {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  }

  // PKCE code verifier (43-128 characters)
  const generateCodeVerifier = () => {
    const array = new Uint8Array(32)
    crypto.getRandomValues(array)
    return btoa(String.fromCharCode(...array))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '')
  }

  // PKCE code challenge (SHA256 hash of the verifier)
  const generateCodeChallenge = async (verifier: string) => {
    const encoder = new TextEncoder()
    const data = encoder.encode(verifier)
    const hash = await crypto.subtle.digest('SHA-256', data)
    return btoa(String.fromCharCode(...new Uint8Array(hash)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '')
  }

  const getNestedValue = (obj: any, path: string): any => {
    return path.split('.').reduce((current, key) => current?.[key], obj)
  }

  /** Replace `{{path.to.value}}` templates in the auth URI (e.g. a subdomain). */
  const resolveAuthUri = (authUri: string, templateData?: Record<string, any>) => {
    if (!authUri || !templateData) return authUri

    return authUri.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
      const value = getNestedValue(templateData, path.trim())
      return value !== undefined && value !== null ? String(value) : match
    })
  }

  /**
   * Most authUris carry a query string already (`?client_id=…`), but some — a
   * GitHub App install URL, say — have none, and a leading `&` there produces a
   * URL the provider 404s on. Every append goes through this, so the two
   * call sites cannot disagree about the separator again.
   */
  function appendParams(url: string, params: Record<string, string>) {
    const query = new URLSearchParams(params).toString()

    if (!query) return url

    return `${url}${url.includes('?') ? '&' : '?'}${query}`
  }

  function openWindow(url: string, provider: string, width = 500, height = 600) {
    const left = window.screenX + (window.outerWidth - width) / 2
    const top = window.screenY + (window.outerHeight - height) / 2.5
    return window.open(url, `${provider} OAuth`, `width=${width},height=${height},left=${left},top=${top}`)
  }

  const openPopup = (
    oauthMeta: FormBuilderOAuthMeta,
    url: string,
    state: string,
    codeVerifier: string,
    width = 500,
    height = 600,
    /** A popup already opened on the click, to send to `url`. */
    opened?: Window | null,
  ) => {
    // A discovered sign-in's URL was built server-side and already carries its state.
    if (!new URL(url).searchParams.has('state')) url = appendParams(url, { state })

    if (opened) opened.location.href = url
    const popup = opened ?? openWindow(url, oauthMeta.provider, width, height)
    if (!popup) throw new Error('Popup blocked')

    return new Promise<{ code: string; codeVerifier: string; forwarded: Record<string, string> } | null>((resolve, reject) => {
      let popupClosed = false
      /** Kept from a code-less redirect while the popup goes on to `authorizeUri`. */
      let forwarded: Record<string, string> | undefined
      /** That redirect's URL: polls landing before the popup has left it are not an answer. */
      let handoffUrl: string | undefined

      const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(OAUTH_RETURN_CHANNEL)
      /** Polls in a row with this tab focused after the popup reported closed. */
      let focusedWhileClosed = 0

      let interval: ReturnType<typeof setInterval> | undefined

      function finish() {
        clearInterval(interval)
        channel?.close()
      }

      // A provider with Cross-Origin-Opener-Policy cuts the popup off: `closed` reads true
      // while it is still open. Treat it as cancelled once the person is back in this tab.
      function closedByUser() {
        if (!channel) return true
        focusedWhileClosed = document.hasFocus() ? focusedWhileClosed + 1 : 0
        return focusedWhileClosed >= 3
      }

      /** A redirect back to a root redirect URI is `/` exactly, not any page of the app. */
      function isRedirect(popupUrl: string) {
        if (!popupUrl.includes(oauthMeta.redirectUri)) return false
        const redirect = URL.parse(oauthMeta.redirectUri)
        return redirect?.pathname !== '/' || URL.parse(popupUrl)?.pathname === '/'
      }

      if (channel) {
        channel.onmessage = (e) => {
          if (e.data?.type !== 'result' || e.data.state !== state || typeof e.data.url !== 'string') return
          channel.postMessage({ type: 'ack', state })
          handleRedirect(e.data.url)
        }
      }

      interval = setInterval(() => {
        try {
          // Try to access popup.closed, which might throw in cross-origin scenarios
          popupClosed = popupClosed || popup.closed
          if (popupClosed) {
            if (closedByUser()) {
              finish()
              reject(new Error('Popup closed by user'))
            }
            return
          }

          const popupUrl = popup.location.href

          if (popupUrl === handoffUrl) return

          if (isRedirect(popupUrl)) handleRedirect(popupUrl)
        } catch (e) {
          // Handle cross-origin errors — if we can't read popup properties,
          // at least try to detect that it's been closed
          try {
            popupClosed = popup.closed
          } catch {
            // Completely swallow the error - we'll keep checking
          }
        }
      }, 500)

      function handleRedirect(popupUrl: string) {
        const params = new URL(popupUrl).searchParams
        const code = params.get(oauthMeta.codeKey || 'code')

        const landed: Record<string, string> = {}
        for (const key of oauthMeta.forwardKeys ?? []) {
          const value = params.get(key)
          if (value) landed[key] = value
        }

        if (code) {
          finish()
          popup.close()

          if (params.get('state') !== state) {
            reject(new Error('Invalid state please try again'))
            return
          }

          resolve({ code, codeVerifier, forwarded: { ...forwarded, ...landed } })
        } else if (!forwarded && oauthMeta.authorizeUri && Object.keys(landed).length) {
          // Already installed: GitHub returns the installation but no code, so ask for one.
          forwarded = landed
          handoffUrl = popupUrl
          popup.location.href = appendParams(oauthMeta.authorizeUri, { state })
        } else {
          // If user clicked cancel or code is missing on the redirect url, close the popup
          finish()

          // A redirect that brought the forwarded params is a real answer, not a cancel: say what was missing.
          const got = Object.keys({ ...forwarded, ...landed })
          reject(
            new Error(
              got.length
                ? `${oauthMeta.provider} returned ${got.join(', ')} but no authorization code. Try again.`
                : 'No code returned',
            ),
          )

          popup.close()
        }
      }
    })
  }

  const performOAuthDance = async (
    oauthMeta: FormBuilderOAuthMeta,
    templateData?: Record<string, any>,
  ): Promise<{ code: string; code_verifier: string; [key: string]: string } | null> => {
    let url = resolveAuthUri(oauthMeta.authUri, templateData)

    // Unresolved templates mean required fields are missing
    if (!url || url.trim() === '' || (url.includes('{{') && url.includes('}}'))) {
      message.error('Please fill in all required fields before authenticating')
      return null
    }

    const codeVerifier = generateCodeVerifier()
    const codeChallenge = await generateCodeChallenge(codeVerifier)

    url = appendParams(url, {
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    })

    try {
      const result = await openPopup(oauthMeta, url, generateState(), codeVerifier, 500, 600)

      if (!result) {
        message.error('Failed to authenticate using OAuth')
        return null
      }

      return {
        ...result.forwarded,
        code: result.code,
        code_verifier: result.codeVerifier,
      }
    } catch (e: any) {
      if (e?.message?.includes('Popup closed by user') || e?.message?.includes('No code returned')) {
        return null
      }

      message.error(e?.message || 'Failed to authenticate using OAuth')
      console.error(e)
      return null
    }
  }

  /**
   * A sign-in the server starts: `begin` asks it for the authorization URL, state
   * included. Resolves that start and the code, or `null` when the user cancelled.
   * `begin`'s own errors are thrown to the caller.
   */
  const performServerOAuth = async <S extends { authorization_url: string; state: string }>(
    begin: () => Promise<S>,
    provider: string,
    redirectUri: string,
  ): Promise<{ start: S; code: string } | null> => {
    // Opened before the first await: Safari blocks a popup opened once the click's turn has passed.
    const popup = openWindow('about:blank', provider)
    let start: S
    try {
      start = await begin()
    } catch (e) {
      popup?.close()
      throw e
    }
    try {
      const result = await openPopup(
        { provider, authUri: '', clientId: '', redirectUri },
        start.authorization_url,
        start.state,
        '',
        500,
        600,
        popup,
      )
      return result ? { start, code: result.code } : null
    } catch (e: any) {
      if (e?.message?.includes('Popup closed by user') || e?.message?.includes('No code returned')) {
        return null
      }

      message.error(e?.message || 'Failed to authenticate using OAuth')
      return null
    }
  }

  return { performOAuthDance, performServerOAuth }
}
