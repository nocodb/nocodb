import { acceptHMRUpdate, defineStore } from 'pinia'
import { INITIAL_LEFT_SIDEBAR_WIDTH, MINI_SIDEBAR_WIDTH, NC_BREAKPOINTS } from '~/lib/constants'

export const useSidebarStore = defineStore('sidebarStore', () => {
  const router = useRouter()
  const route = router.currentRoute

  const { width } = useWindowSize()

  const isViewPortMobile = () => {
    return width.value < NC_BREAKPOINTS.sm
  }

  const { isMobileMode, leftSidebarSize: _leftSidebarSize, isLeftSidebarOpen: _isLeftSidebarOpen } = useGlobal()

  const miniSidebarWidth = computed(() => MINI_SIDEBAR_WIDTH)

  const isFullScreen = ref(false)

  const tablesStore = useTablesStore()

  const viewsStore = useViewsStore()
  const { activeViewTitleOrId } = storeToRefs(viewsStore)

  const BASE_OVERVIEW_ROUTE = 'index-typeOrId-baseId-index-index'

  const allowHideLeftSidebarForCurrentRoute = computed(() => {
    return (
      [
        'index-typeOrId-baseId-index-index',
        'index-typeOrId-settings-page',
        'index-typeOrId-baseId-index-settings-page',
        'index-typeOrId-baseId-index-docs',
        'index-typeOrId-baseId-index-docs-docId-slugs',
      ].includes(route.value.name as string) || isWsHomeRoute(route.value)
    )
  })

  // Tablets (touch, 480-819px) start with the left sidebar collapsed so the view gets the width. Session-only:
  // the saved preference is untouched, so desktop (incl. narrow windows) and other tabs keep theirs.
  const isCoarsePointer = useMediaQuery('(pointer: coarse)')

  const isTabletWidth = computed(
    () => isCoarsePointer.value && width.value >= NC_BREAKPOINTS.sm && width.value < NC_BREAKPOINTS.md,
  )

  const tabletLeftSidebarOpen = ref<boolean | null>(null)

  watch(
    isTabletWidth,
    (isTablet) => {
      tabletLeftSidebarOpen.value = isTablet ? false : null
    },
    { immediate: true },
  )

  const isLeftSidebarOpen = computed({
    get() {
      if (tabletLeftSidebarOpen.value !== null) return tabletLeftSidebarOpen.value

      if (isMobileMode.value && allowHideLeftSidebarForCurrentRoute.value) {
        return _isLeftSidebarOpen.value
      }

      return (isMobileMode.value && !activeViewTitleOrId.value) || _isLeftSidebarOpen.value
    },
    set(value) {
      if (tabletLeftSidebarOpen.value !== null) {
        tabletLeftSidebarOpen.value = value
        return
      }

      _isLeftSidebarOpen.value = value
    },
  })

  const isRightSidebarOpen = ref(true)

  const leftSideBarSize = ref({
    old: _leftSidebarSize.value?.old ?? INITIAL_LEFT_SIDEBAR_WIDTH,
    current: isViewPortMobile() ? 0 : _leftSidebarSize.value?.current ?? INITIAL_LEFT_SIDEBAR_WIDTH,
  })

  const leftSidebarWidthPercent = ref((leftSideBarSize.value.current / width.value) * 100)

  const leftSidebarState = ref<
    'openStart' | 'openEnd' | 'hiddenStart' | 'hiddenEnd' | 'peekOpenStart' | 'peekOpenEnd' | 'peekCloseOpen' | 'peekCloseEnd'
  >(isLeftSidebarOpen.value ? 'openEnd' : 'hiddenEnd')

  const mobileNormalizedSidebarSize = computed(() => {
    if (isMobileMode.value) {
      return isLeftSidebarOpen.value ? 100 : 0
    }

    return leftSidebarWidthPercent.value
  })

  const leftSidebarWidth = computed(() => {
    if (isMobileMode.value) {
      return isLeftSidebarOpen.value ? width.value : 0
    }

    return leftSideBarSize.value.current
  })

  const nonHiddenMobileSidebarSize = computed(() => {
    if (isMobileMode.value) {
      return 100
    }

    return leftSideBarSize.value.current || leftSideBarSize.value.old
  })

  const nonHiddenLeftSidebarWidth = computed(() => {
    if (isMobileMode.value) {
      return width.value
    }
    return nonHiddenMobileSidebarSize.value
  })

  const formRightSidebarState = ref({
    minWidth: 384,
    maxWidth: 600,
    width: 384,
  })

  const formRightSidebarWidthPercent = computed(() => {
    return (formRightSidebarState.value.width / (width.value - leftSidebarWidth.value)) * 100
  })

  const hideMiniSidebar = ref(false)

  const hideSidebar = ref(false)

  const showTopbar = ref(false)

  type SidebarTab = 'data' | 'workflows' | 'interfaces' | 'agents' | 'app' | 'store'

  const activeSidebarTab = ref<SidebarTab>('data')

  /** The tabs that render the base's own sidebar, and so can host the base overview. */
  const BASE_SIDEBAR_TABS: SidebarTab[] = ['data', 'workflows', 'interfaces', 'agents']

  /** Derive the correct sidebar tab from the current route name. */
  const routeDerivedTab = computed<SidebarTab | null>(() => {
    const name = route.value.name?.toString() ?? ''

    // Base routes — only derive tab when a baseId is present
    if (name.startsWith('index-typeOrId-baseId-')) {
      // The base overview belongs to every tab: opening it keeps the sidebar where it was.
      if (name === BASE_OVERVIEW_ROUTE) return null

      // Base settings is a modal over the page, so the sidebar keeps showing
      // whichever vertical the reader came from.

      if (
        name.startsWith('index-typeOrId-baseId-index-workflows') ||
        name.startsWith('index-typeOrId-baseId-index-automation-') ||
        name.startsWith('index-typeOrId-baseId-index-scripts') ||
        name.startsWith('index-typeOrId-baseId-index-automations')
      ) {
        return 'workflows'
      }

      // App routes own their highlight via the rail App tiles — keep the main tabs (Data/Workflows/Settings) inactive.
      if (name.startsWith('index-typeOrId-baseId-index-apps')) return 'app'

      // Apps home is served by the interfaces route, flagged with `?overview=1`. With AI apps off
      // there is no Apps tile, so it lights Classic Apps.
      if (name.startsWith('index-typeOrId-baseId-index-interfaces')) {
        return route.value.query.overview === '1' && useAppStore().isAppsEnabled ? 'app' : 'interfaces'
      }

      if (name.startsWith('index-typeOrId-baseId-index-store')) return 'store'
      if (name.startsWith('index-typeOrId-baseId-index-agents')) {
        return 'agents'
      }

      // All other routes resolve to data tab (table, dashboard, document, etc.)
      return 'data'
    }

    return null
  })

  watch(
    [routeDerivedTab, () => route.value.params.baseId],
    ([newTab, baseId], previous) => {
      // Arriving at another base's overview, or from a tab with no base sidebar, has no tab to keep.
      const isOverviewWithoutTab =
        route.value.name === BASE_OVERVIEW_ROUTE &&
        (baseId !== previous?.[1] || !BASE_SIDEBAR_TABS.includes(activeSidebarTab.value))
      const tab = newTab ?? (isOverviewWithoutTab ? 'data' : null)

      if (tab !== null && activeSidebarTab.value !== tab) {
        activeSidebarTab.value = tab
      }
    },
    {
      immediate: true,
    },
  )

  const toggleFullScreenState = () => {
    if (isFullScreen.value) {
      isLeftSidebarOpen.value = true
      if (!ncIsIframe() && document?.exitFullscreen && document?.fullscreenElement) {
        Promise.resolve(document.exitFullscreen()).catch((err) => {
          console.warn('Exit fullscreen failed:', err)
        })
      }
    } else {
      isLeftSidebarOpen.value = false

      if (!ncIsIframe() && document?.documentElement?.requestFullscreen) {
        Promise.resolve(document.documentElement.requestFullscreen()).catch((err) => {
          console.warn('Request fullscreen failed:', err)
        })
      }
    }

    isFullScreen.value = !isFullScreen.value
  }

  // A store has no component of its own: only hook when created inside one.
  if (getCurrentInstance())
    onMounted(() => {
      if (!isViewPortMobile() || tablesStore.activeTableId) return

      _isLeftSidebarOpen.value = true
      leftSidebarState.value = 'openEnd'
    })

  return {
    isLeftSidebarOpen,
    isRightSidebarOpen,
    leftSidebarWidthPercent,
    leftSideBarSize,
    leftSidebarState,
    leftSidebarWidth,
    mobileNormalizedSidebarSize,
    nonHiddenLeftSidebarWidth,
    windowSize: width,
    formRightSidebarState,
    formRightSidebarWidthPercent,
    hideMiniSidebar,
    hideSidebar,
    showTopbar,
    miniSidebarWidth,
    isFullScreen,
    toggleFullScreenState,
    allowHideLeftSidebarForCurrentRoute,
    activeSidebarTab,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useSidebarStore as any, import.meta.hot))
}
