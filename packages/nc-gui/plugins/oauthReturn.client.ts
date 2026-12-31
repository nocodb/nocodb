/**
 * An OAuth popup that returns to `/?code=…&state=…` hands the result to the tab
 * that opened it. Some providers (Stripe) send `Cross-Origin-Opener-Policy`,
 * which cuts the popup off from its opener, so polling `popup.location` fails.
 */
export default defineNuxtPlugin(async () => {
  const params = new URLSearchParams(window.location.search)
  const state = params.get('state')
  if (window.location.pathname !== `${ncAppBasePath()}/` && window.location.pathname !== '/') return
  if (!state || (!params.get('code') && !params.get('error'))) return
  if (typeof BroadcastChannel === 'undefined') return

  const channel = new BroadcastChannel(OAUTH_RETURN_CHANNEL)
  // Close only when a waiting tab claims this state; otherwise load the app as usual.
  const claimed = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 1500)
    channel.onmessage = (e) => {
      if (e.data?.type === 'ack' && e.data.state === state) {
        clearTimeout(timer)
        resolve(true)
      }
    }
    channel.postMessage({ type: 'result', state, url: window.location.href })
  })
  channel.close()
  if (claimed) window.close()
})
