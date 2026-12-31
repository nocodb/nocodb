/** Pointer distance from the first day column's edge, which is the right edge in RTL languages. */
export const useCalendarInlineOffset = () => {
  const { isRtl } = useRtl()

  const inlineOffset = (clientX: number, rect: DOMRect) => (isRtl.value ? rect.right - clientX : clientX - rect.left)

  return { inlineOffset }
}
