export const onboardingFlowColoursMapping: Record<string, { lightBg: string; content: string }> = {
  brand: {
    lightBg: 'bg-nc-bg-brand',
    content: 'text-nc-content-brand',
  },
  orange: {
    lightBg: 'bg-nc-bg-orange-light',
    content: 'text-nc-content-orange-dark',
  },
  green: {
    lightBg: 'bg-nc-bg-green-light',
    content: 'text-nc-content-green-dark',
  },
  purple: {
    lightBg: 'bg-nc-bg-purple-light',
    content: 'text-nc-content-purple-dark',
  },
  pink: {
    lightBg: 'bg-nc-bg-pink-light',
    content: 'text-nc-content-pink-dark',
  },
}

export const roleColorsMapping: Record<
  string,
  {
    bg: string
    content: string
    contentTooltip: string
    badgeClass?: string
  }
> = {
  purple: {
    bg: 'bg-nc-bg-purple-light',
    content: 'text-nc-content-purple-dark',
    // Fixed light color for dark tooltip background (doesn't change with theme)
    contentTooltip: 'text-[#CBA8EB]',
  },
  blue: {
    bg: 'bg-nc-bg-blue-light',
    content: 'text-nc-content-blue-dark',
    contentTooltip: 'text-[#AFE5FF]',
  },
  green: {
    bg: 'bg-nc-bg-green-light',
    content: 'text-nc-content-green-dark',
    contentTooltip: 'text-[#A9EFC1]',
  },
  orange: {
    bg: 'bg-nc-bg-orange-light',
    content: 'text-nc-content-orange-dark',
    contentTooltip: 'text-[#FDCDAD]',
  },
  yellow: {
    bg: 'bg-nc-bg-yellow-light',
    content: 'text-nc-content-yellow-dark',
    contentTooltip: 'text-[#FEE5B0]',
  },
  red: {
    bg: 'bg-nc-bg-red-light',
    content: 'text-nc-content-red-dark',
    contentTooltip: 'text-[#FFB7B2]',
  },
  maroon: {
    bg: 'bg-nc-bg-maroon-light',
    content: 'text-nc-content-maroon-dark',
    contentTooltip: 'text-[#FFABD2]',
  },
  disabled: {
    bg: 'bg-nc-bg-gray-light',
    content: 'text-nc-content-gray-disabled',
    contentTooltip: 'text-[#E7E7E9]',
  },
  gray: {
    bg: 'bg-nc-bg-gray-medium',
    content: 'text-nc-content-gray-subtle2',
    contentTooltip: 'text-[#E7E7E9]',
    badgeClass: '!bg-nc-bg-gray-medium !border-nc-border-gray-medium',
  },
}

export const getTableAndFieldPermissionsColors = (color: string) => {
  switch (color) {
    case 'purple':
      return 'text-purple-700 dark:text-nc-purple-500'
    case 'blue':
      return 'text-blue-700 dark:text-nc-blue-500'
    case 'green':
      return 'text-green-700 dark:text-nc-green-600'
    case 'orange':
      return 'text-orange-700 dark:text-nc-orange-500'
    case 'yellow':
      return 'text-yellow-700 dark:text-nc-yellow-500'
    case 'red':
      return 'text-red-700 dark:text-nc-red-500'
    case 'maroon':
      return 'text-maroon-700 dark:text-nc-maroon-500'
    case 'gray':
    default:
      return 'text-gray-700 dark:text-nc-gray-600'
  }
}

/**
 * Strips spaces from a title so it can be used inside a CSS class name or a `data-testid`.
 *
 * Uses `replace(/ /g, '')` rather than `String.prototype.replaceAll`, which is only available
 * from Chrome 85 / Safari 13.4 and throws a TypeError on older mobile browsers.
 *
 * Playwright selectors are built from the same rule — keep `toSafeClassName` in
 * `tests/playwright/tests/utils/general.ts` in sync with this.
 */
export const toSafeClassName = (name?: string | null): string => (name ?? '').replace(/ /g, '')

export const extensionClassNames = {
  pageDesignerRemovable:
    'absolute w-5 h-5 px-2 bg-nc-bg-default rounded-md hover:bg-nc-bg-gray-light border-1 cursor-pointer border-nc-border-gray-medium justify-center items-center gap-2 inline-flex',
}

export const erdNodeClassNames = {
  node: 'rounded-lg border-1 border-nc-border-gray-medium shadow-lg',
}

/**
 * Action button inside a toast. The toast ground is dark in both themes, so the
 * text button's own light-surface hover (grey fill, dark label) reads as washed
 * out — override both. Lives here because Tailwind only scans `.vue` and the
 * `.ts` files listed in tailwind.css; the composable that builds the toast isn't scanned, so the
 * classes would never be generated if written inline there.
 */
export const toastActionBtnClass = '!text-white hover:!bg-white/15'
