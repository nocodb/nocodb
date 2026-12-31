let locks = 0

/** Stops the page behind an overlay from scrolling. Returns the release function. */
export const lockPageScroll = () => {
  const { body, documentElement } = document

  if (locks++ === 0) {
    const scrollbarWidth = window.innerWidth - documentElement.clientWidth

    if (scrollbarWidth > 0) body.style.setProperty('--nc-scrollbar-width', `${scrollbarWidth}px`)
    body.classList.add('nc-scroll-locked')
  }

  let released = false

  return () => {
    if (released) return
    released = true

    if (--locks > 0) return

    body.classList.remove('nc-scroll-locked')
    body.style.removeProperty('--nc-scrollbar-width')
  }
}
