const DOCS_LINK = /^https:\/\/(?:nocodb\.com\/(?:docs|apis)\/|docs\.nocodb\.com\/)/

/** Tags the docs links rendered all over the app when they are opened, so each one keeps its plain href. */
export default defineNuxtPlugin(() => {
  const tagOnOpen = (event: MouseEvent) => {
    // Right-click also fires auxclick, and "Copy link" must give the plain URL.
    if (event.button > 1) return

    const anchor = (event.target as Element | null)?.closest?.('a')
    // The rich text editor saves DOM changes into the user's content.
    if (!anchor || !DOCS_LINK.test(anchor.href) || anchor.closest('.ProseMirror')) return

    const plain = anchor.href
    const tagged = selfHostedLink(plain, 'help', 'in_app')
    if (tagged === plain) return

    anchor.href = tagged
    // The browser has read the href by then.
    setTimeout(() => (anchor.href = plain))
  }

  document.addEventListener('click', tagOnOpen, true)
  document.addEventListener('auxclick', tagOnOpen, true)
})
