import { createSharedComposable, useStorage } from '@vueuse/core'

/** 15 Dec through 1 Jan, inclusive, in the user's local time. */
export const isHolidaySeason = (date: Date = new Date()): boolean => {
  const month = date.getMonth()
  const day = date.getDate()
  return (month === 11 && day >= 15) || (month === 0 && day === 1)
}

// Holiday lights and snow; one switch, kept in this browser's localStorage, hides both.
export const useHolidayDecor = createSharedComposable(() => {
  const { $e } = useNuxtApp()

  const route = useRouter().currentRoute

  const { isFullScreen, hideMiniSidebar } = storeToRefs(useSidebarStore())

  const isHidden = useStorage('nc-holiday-decor-hidden', false)

  // Hourly, so a tab left open past 1 Jan drops the decorations.
  const now = useNow({ interval: 3_600_000 })

  const isSeason = computed(() => isHolidaySeason(now.value))

  // Workspace app only: never on shared/public pages or in a frame, and only where the
  // account menu (rail, or home sidebar on workspace home) is on screen to switch it off.
  const isAllowedHere = computed(() => {
    const r = route.value
    if (!r.meta.hasSidebar || r.meta.public || r.meta.pageType === 'shared-view') return false
    if (isSharedBaseOrErdOrViewRoute(r) || ncIsIframe()) return false
    return !isFullScreen.value && (!hideMiniSidebar.value || isWsHomeRoute(r))
  })

  const isAvailable = computed(() => isSeason.value && isAllowedHere.value)

  const isVisible = computed(() => isAvailable.value && !isHidden.value)

  const toggle = () => {
    isHidden.value = !isHidden.value
    $e('c:nocodb:holiday-decor:toggle', { hidden: isHidden.value })
  }

  return { isSeason, isAvailable, isHidden, isVisible, toggle }
})
