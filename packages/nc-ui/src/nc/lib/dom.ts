/** Portalled overlays belong to the surface that opened them, wherever they render. */
export const PORTALLED_OVERLAY_SELECTOR = '.ant-select-dropdown, .ant-picker-dropdown, .ant-popover, .ant-dropdown'

/**
 * Ant keeps a popup mounted once opened and hides it with style, so presence in
 * the DOM says nothing about whether it is on screen — only the computed style
 * does.
 */
const visibleOverlays = (selector: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(selector)).filter((el) => {
    const style = window.getComputedStyle(el)
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
  })

export const isAnyOverlayVisible = (selector: string) => visibleOverlays(selector).length > 0

/**
 * True while any portalled popup is on screen — a select list, date picker,
 * popover or dropdown menu.
 *
 * These render at body level but belong to whatever opened them, so a surface
 * handling Escape has to stand aside while one is up: the popup closes itself
 * first, and the surface takes the next press.
 */
export const isPortalledOverlayActive = () => isAnyOverlayVisible(PORTALLED_OVERLAY_SELECTOR)

/** Tells whether a popup opened since this call is on screen; ones already open belong to what is behind. */
export const trackPopupsOpenedSince = () => {
  const behind = visibleOverlays(PORTALLED_OVERLAY_SELECTOR)

  return () => visibleOverlays(PORTALLED_OVERLAY_SELECTOR).some((el) => !behind.includes(el))
}

// Escape presses already used to close a modal; shared so one press closes at most one modal
const escapeHandledByModal = new WeakSet<KeyboardEvent>()

export const isEscapeHandledByModal = (e: KeyboardEvent) => escapeHandledByModal.has(e)

export const markEscapeHandledByModal = (e: KeyboardEvent) => {
  escapeHandledByModal.add(e)
}

/** The canvas grid's hidden IME textarea: focus on it still means no input is active. */
export const isGridImeProxy = (el?: EventTarget | null): el is HTMLTextAreaElement =>
  el instanceof HTMLTextAreaElement && el.classList.contains('nc-grid-ime-proxy')

export const isActiveInputElementExist = (e?: Event) => {
  const activeElement = isGridImeProxy(document.activeElement) ? null : document.activeElement
  const target = isGridImeProxy(e?.target) ? null : e?.target

  // A rich text editor is a div with the contenteditable attribute set to true.
  return (
    activeElement instanceof HTMLInputElement ||
    activeElement instanceof HTMLTextAreaElement ||
    (activeElement instanceof HTMLElement && activeElement.isContentEditable) ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

export const isActiveButtonOrLinkElementExist = (e?: Event) => {
  const activeElement = document.activeElement
  const target = e?.target

  // A rich text editor is a div with the contenteditable attribute set to true.
  return (
    activeElement instanceof HTMLButtonElement ||
    activeElement instanceof HTMLAnchorElement ||
    target instanceof HTMLButtonElement ||
    target instanceof HTMLAnchorElement
  )
}

export function forcedNextTick(cb: () => void) {
  // See https://github.com/vuejs/vue/issues/9200
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      cb()
    })
  })
}

/**
 * Check if an element is line-clamped
 *
 * **Note:**
 * The `Range#getBoundingClientRect()` technique works best when text is not deeply nested.
 * This technique has performance overhead — avoid using it on large lists.
 *
 * @param el - The element to check
 * @returns True if the element is line-clamped, false otherwise
 */
export const isLineClamped = (el: HTMLElement): boolean => {
  if (!el) return false

  const range = document.createRange()
  range.selectNodeContents(el)

  const fullHeight = range.getBoundingClientRect().height
  const actualHeight = el.getBoundingClientRect().height

  return fullHeight > actualHeight
}
