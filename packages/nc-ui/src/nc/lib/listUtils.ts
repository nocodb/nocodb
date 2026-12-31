import { createSharedComposable, useMediaQuery } from '@vueuse/core'

/** Row height of every list of plain options, the same as in NcSelect */
export const NC_LIST_ROW_HEIGHT = 32

const NC_LIST_PHONE_ROW_HEIGHT = 52

const NC_LIST_SMALL_ROW_HEIGHT = 28

interface NcListRowProps {
  variant?: 'default' | 'medium' | 'small'
  itemHeight?: number
}

/** Plain rows have a 1px gap, so two highlighted rows never touch. Rows with their own height keep it, and a small gap, on every screen. */
export const isPlainNcListRow = ({ variant, itemHeight }: NcListRowProps) => !itemHeight && variant !== 'small'

export const getNcListRowSize = (props: NcListRowProps, isPhone = false) => {
  if (isPlainNcListRow(props)) {
    const height = isPhone ? NC_LIST_PHONE_ROW_HEIGHT : NC_LIST_ROW_HEIGHT

    return { height, headerHeight: height, gap: 1 }
  }

  return { height: props.itemHeight || NC_LIST_SMALL_ROW_HEIGHT, headerHeight: 28, gap: 2 }
}

/** Same width as the `xs:` utilities */
export const useIsPhoneWidth = createSharedComposable(() => useMediaQuery('(max-width: 480px)'))

/**
 * Index of the next row the keyboard can highlight, wrapping around at both ends.
 * Returns -1 when every row is disabled or a group header.
 */
export const getNextEnabledListIndex = (
  list: { ncItemDisabled?: boolean; ncGroupHeader?: boolean }[],
  currentIndex: number,
  increment = true,
) => {
  const count = list.length

  let index = increment ? currentIndex : Math.max(currentIndex, 0)

  for (let i = 0; i < count; i++) {
    index = (index + (increment ? 1 : -1) + count) % count

    if (!list[index]?.ncItemDisabled && !list[index]?.ncGroupHeader) return index
  }

  return -1
}

/** The scroll position closest to the current one that shows the whole row */
export const getScrollTopToReveal = (view: { scrollTop: number; clientHeight: number }, row: { top: number; bottom: number }) => {
  if (row.top < view.scrollTop) return row.top

  return Math.max(view.scrollTop, row.bottom - view.clientHeight)
}
