/** Marks the page while a print view is mounted, so its print styles need no `:has()` on the page root. */
export function usePrintPageClass(name: string) {
  const roots = [document.documentElement, document.body]

  onMounted(() => roots.forEach((el) => el.classList.add(name)))

  onBeforeUnmount(() => roots.forEach((el) => el.classList.remove(name)))
}
