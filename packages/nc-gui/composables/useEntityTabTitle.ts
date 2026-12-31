/**
 * Sets the browser tab title to what `getTitle` returns, whenever that is non-empty.
 * An empty result writes nothing, and nothing is restored on unmount: while a page is
 * leaving, the page it leaves for owns the title.
 *
 * Writes `document.title` directly rather than through vueuse's `useTitle`, which skips a
 * value equal to the last one it wrote even when another page has changed the title since.
 *
 * `afterMount` is for a page that renders a layout of its own: the layout sets its fallback
 * title on setup, after the page's, so the page's first write waits until it has mounted.
 */
export function useEntityTabTitle(getTitle: () => string | false | null | undefined, { afterMount = false } = {}) {
  function write(title: string | false | null | undefined) {
    if (title && document.title !== title) document.title = title
  }

  watch(getTitle, write)

  if (afterMount) onMounted(() => write(getTitle()))
  else write(getTitle())
}
