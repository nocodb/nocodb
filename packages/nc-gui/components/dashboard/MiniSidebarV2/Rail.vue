<script lang="ts" setup>
import { useStorage } from '@vueuse/core'
import { PlanFeatureTypes, extractBaseRoleFromWorkspaceRole } from 'nocodb-sdk'
import Draggable from 'vuedraggable'
import type { RouteLocationRaw } from 'vue-router'

interface NavItem {
  key: string
  icon: string
  label: string
  disabled?: boolean
  active?: boolean
  hasAlert?: boolean
  onClick?: () => void
  /** Cmd/Ctrl+click or middle-click; tiles without it ignore middle-click. */
  onNewTabClick?: () => void
}

const router = useRouter()

const route = router.currentRoute

const { navigateToProject, isMobileMode } = useGlobal()

const { $e } = useNuxtApp()

const { t } = useI18n()

const workspaceStore = useWorkspace()

const { activeWorkspaceId, activeWorkspace, isTemplatesPageOpened } = storeToRefs(workspaceStore)

const { isWhiteLabelled, productName, faviconUrl } = useBranding()

const basesStore = useBases()

const { basesList, resolvedProject } = storeToRefs(basesStore)

const sidebarStore = useSidebarStore()

const { activeSidebarTab } = storeToRefs(sidebarStore)

const { isReturnVisible, goBack: goBackFromSidebar } = useSidebarReturn()

const { activeBaseWorkflows } = storeToRefs(useWorkflowStore())

const hasFailedWorkflowRun = computed(() => activeBaseWorkflows.value.some((workflow) => isWorkflowFailing(workflow)))

const openWorkspaceSettings = useWorkspaceSettingsLink()

const { isUIAllowed, workspaceRoles } = useRoles()

const notificationStore = useNotification()

const { unreadCount } = toRefs(notificationStore)

const isNotificationOpen = ref(false)

const { isFullScreen: isChatFullScreen, hasBaseContext: hasChatBaseContext, cycleChatPanel } = useChatPanel()

const { isAgentsOffered } = storeToRefs(useAgentStore())

const { isAppsEnabled } = storeToRefs(useAppStore())

const { enterAiApp } = useAppsEntry()

const {
  blockAiChat,
  showEEFeatures,
  isEEFeatureBlocked,
  showUpgradeToUseBookmarks,
  hideInterfaces,
  showUpgradeForInterfaceFeature,
  showUpgradeSurface,
  blockAgents,
  showUpgradeToUseAgents,
  blockWorkflows,
  showUpgradeToUseWorkflows,
} = useEeConfig()

// Both ship on the unlicensed on-prem Free tier, so community mode may only drop
// them where they'd be a pure upsell (blocked tier) — not via `showEEFeatures`.
const showWorkflowsNav = computed(() => isEeUI && showUpgradeSurface(blockWorkflows.value))

const showAppsNav = computed(() => isEeUI && isAppsEnabled.value)

// Stays visible below the tier — clicking upsells instead.
const showInterfacesNav = computed(() => isEeUI && showUpgradeSurface(hideInterfaces.value))

const isBookmarksFlyoutOpen = ref(false)

const bookmarksContainerRef = ref<HTMLElement | null>(null)

onClickOutside(
  bookmarksContainerRef,
  () => {
    isBookmarksFlyoutOpen.value = false
  },
  {
    ignore: [
      '.nc-bookmark-add-dropdown',
      '.nc-bookmark-context-menu',
      '.nc-bookmark-group-menu',
      '.nc-bookmark-settings-menu',
      '.nc-modal-wrapper',
      '.nc-bookmark-bulk-more-dropdown-move-to',
      '.nc-bookmark-bulk-more-dropdown',
    ],
  },
)

const { isRtl } = useRtl()

const handleChatToggle = () => {
  cycleChatPanel()
}

const isBaseOpen = computed(() => {
  return route.value.name?.toString().startsWith('index-typeOrId-baseId-')
})

watch(
  isBaseOpen,
  (val) => {
    if (val && ncBackRoute().get() !== '/') ncBackRoute().set('')
  },
  { immediate: true },
)

const isBaseListModalOpen = ref(false)

const navigateToProjectPage = () => {
  if (route.value.name?.toString().startsWith('index-typeOrId-baseId-')) {
    return
  }

  const lastVisitedBase = ncLastVisitedBase().get()

  const baseToNavigate = lastVisitedBase
    ? basesList.value?.find((b) => b.id === lastVisitedBase) ?? basesList.value[0]
    : basesList.value[0]

  navigateToProject({ workspaceId: isEeUI ? activeWorkspaceId.value : undefined, baseId: baseToNavigate?.id })
}

const hasAvailableBases = computed(() => !!basesList.value?.length)

const { isActiveBaseAppOnlyInstall } = useManagedAppInstalls()

// An app-only install has no base to navigate, so its rail carries just the app.
const showAppOnlyInstallTile = computed(
  () => isAppsEnabled.value && hasAvailableBases.value && !isTemplatesPageOpened.value && isActiveBaseAppOnlyInstall.value,
)

const getBasePath = () => {
  const wsId = route.value.params.typeOrId || activeWorkspaceId.value
  const baseId = route.value.params.baseId
  if (baseId) return `/${wsId}/${baseId}`

  return resolvedProject.value?.id ? `/${wsId}/${resolvedProject.value.id}` : ''
}

const openInNewTab = (to: RouteLocationRaw) => navigateTo(router.resolve(to).href, { open: navigateToBlankTargetOpenOption })

const onBackToWorkspace = (e: MouseEvent) => {
  const path = `/${activeWorkspaceId.value}`

  if (isNewTabClick(e)) return openInNewTab(path)

  navigateTo(path)
}

const onTabNewTabClick = (tabKey: 'workflows' | 'apps' | 'interfaces') => {
  const basePath = getBasePath()
  if (!basePath) return

  if (tabKey === 'workflows') {
    if (blockWorkflows.value) {
      showUpgradeToUseWorkflows({ triggerSource: 'minisidebar-workflows' })
      return
    }

    return openInNewTab(`${basePath}/workflows`)
  }

  if (tabKey === 'interfaces') {
    if (hideInterfaces.value) {
      showUpgradeForInterfaceFeature(PlanFeatureTypes.FEATURE_INTERFACES, 'minisidebar-interfaces')
      return
    }

    return openInNewTab(`${basePath}/interfaces`)
  }

  // `/apps` resolves the base's AI app, and handles a base without one.
  return openInNewTab(`${basePath}/apps`)
}

const onRailItemClick = (item: NavItem, e: MouseEvent) => {
  if (item.onNewTabClick && isNewTabClick(e)) return item.onNewTabClick()

  item.onClick?.()
}

const onTabClick = async (tabKey: string) => {
  if (isChatFullScreen.value) isChatFullScreen.value = false

  // Arrived from a table's Automate or Agents popover: Data goes back to that table.
  if (tabKey === 'data' && isReturnVisible.value) {
    await goBackFromSidebar()
    return
  }

  if (tabKey === 'settings') {
    // Inside a base, base settings opens as a modal over the page — same route,
    // plus a query param — so the sidebar keeps showing the vertical you were in.
    if (isBaseOpen.value) {
      navigateTo({ query: { ...route.value.query, settings: 'members' } })
      return
    }

    // Elsewhere, like the other tiles, it opens the last-used base; with no base, workspace settings.
    const settingsBasePath = getBasePath()

    if (settingsBasePath) {
      navigateTo({ path: settingsBasePath, query: { settings: 'members' } })
    } else {
      openWorkspaceSettings('general')
    }

    return
  }

  // Navigate first, then update tab — avoids stale API calls from the current page
  const basePath = getBasePath()
  if (!basePath) return

  if (tabKey === 'workflows') {
    if (blockWorkflows.value) {
      showUpgradeToUseWorkflows({ triggerSource: 'minisidebar-workflows' })
      return
    }
    await navigateTo(`${basePath}/workflows`)
  } else if (tabKey === 'agents') {
    if (blockAgents.value) {
      showUpgradeToUseAgents({ triggerSource: 'minisidebar-agents' })
      return
    }
    await navigateTo(`${basePath}/agents`)
  } else if (tabKey === 'interfaces') {
    // Below the tier: upsell instead of navigating (mirrors bookmarks)
    if (hideInterfaces.value) {
      showUpgradeForInterfaceFeature(PlanFeatureTypes.FEATURE_INTERFACES, 'minisidebar-interfaces')
      return
    }

    await navigateTo(`${basePath}/interfaces`)
  } else if (tabKey === 'apps') {
    const baseId = (route.value.params.baseId as string) || resolvedProject.value?.id
    if (!baseId) return

    // The base's AI app: created on first use for a builder, opened after. The route decides the tab.
    await enterAiApp({ baseId })
    return
  } else {
    await navigateTo(basePath)
  }

  activeSidebarTab.value = tabKey as typeof activeSidebarTab.value
}

useEventListener(document, 'keydown', async (e: KeyboardEvent) => {
  const isBaseSearchInput = e.target instanceof HTMLInputElement && e.target.closest('.nc-base-search-input')

  if (
    !e.altKey ||
    (!isBaseSearchInput &&
      (isActiveInputElementExist(e) ||
        cmdKActive() ||
        isCmdJActive() ||
        isNcDropdownOpen() ||
        isActiveElementInsideExtension() ||
        isActiveElementInsideScriptPane() ||
        isDrawerOrModalExist() ||
        isExpandedFormOpenExist()))
  ) {
    return
  }

  switch (e.code) {
    case 'KeyB': {
      e.preventDefault()
      navigateToProjectPage()
      break
    }
  }
})

// Cmd/Ctrl + Shift + A — toggle AI chat
useEventListener(document, 'keydown', (e: KeyboardEvent) => {
  if (!isEeUI || blockAiChat.value || !hasChatBaseContext.value) return
  const cmdOrCtrl = isMac() ? e.metaKey : e.ctrlKey
  if (
    cmdOrCtrl &&
    e.shiftKey &&
    e.code === 'KeyA' &&
    !isActiveInputElementExist(e) &&
    !isNcDropdownOpen() &&
    !isDrawerOrModalExist()
  ) {
    e.preventDefault()
    handleChatToggle()
  }
})

// Base settings is an overlay on the current route, so the tile reads the query.
// Only a slug the nav knows counts — `?settings=true` belongs to the agent panel.
const isBaseSettingsOpen = computed(() => !!resolveBaseSettingsTab(route.value.query.settings))

// The tile's key is `apps`, the tab `app`, so the default match misses it; base settings over an app lights Settings.
const isAppsRouteActive = computed(() => activeSidebarTab.value === 'app' && !isChatFullScreen.value && !isBaseSettingsOpen.value)

// ── Main nav items (add/remove/reorder here) ──
const mainItems = computed<NavItem[]>(() =>
  // An app-only install has no base to navigate: every one of these routes
  // resolves straight back to the app, so offering them is offering dead ends.
  isActiveBaseAppOnlyInstall.value || isTemplatesPageOpened.value
    ? []
    : [
        {
          key: 'data',
          icon: 'ncTable',
          label: t('general.data'),
          disabled: !hasAvailableBases.value,
          onClick: () => {
            onTabClick('data')
          },
        },
        ...(!isMobileMode.value && showWorkflowsNav.value
          ? [
              {
                key: 'workflows',
                icon: 'ncAutomation',
                label: t('labels.railWorkflows'),
                hasAlert: hasFailedWorkflowRun.value && activeSidebarTab.value !== 'workflows',
                disabled:
                  !hasAvailableBases.value ||
                  !isUIAllowed('scriptList', {
                    roles: resolvedProject.value?.project_role || extractBaseRoleFromWorkspaceRole(workspaceRoles.value),
                  }),
                onClick: () => {
                  onTabClick('workflows')
                },
                onNewTabClick: () => onTabNewTabClick('workflows'),
              },
            ]
          : []),
        // Paid-only, but the entry stays visible below the tier — clicking upsells (onTabClick) instead.
        ...(showInterfacesNav.value
          ? [
              {
                key: 'interfaces',
                icon: 'ncLayout',
                label: t('labels.railClassicApps'),
                disabled:
                  !hasAvailableBases.value ||
                  !isUIAllowed('interfaceList', {
                    roles: resolvedProject.value?.project_role || extractBaseRoleFromWorkspaceRole(workspaceRoles.value),
                  }),
                onClick: () => onTabClick('interfaces'),
                onNewTabClick: () => onTabNewTabClick('interfaces'),
              },
            ]
          : []),
        ...(showAppsNav.value
          ? [
              {
                key: 'apps',
                icon: 'ncApp',
                label: t('objects.apps'),
                active: isAppsRouteActive.value,
                disabled: !hasAvailableBases.value,
                onClick: () => onTabClick('apps'),
                onNewTabClick: () => onTabNewTabClick('apps'),
              },
            ]
          : []),
        // Below the tier only with the Agents experimental flag; then it upsells (onTabClick).
        ...(isAgentsOffered.value
          ? [
              {
                key: 'agents',
                icon: 'ncAgent',
                label: t('general.agents'),
                disabled:
                  !hasAvailableBases.value ||
                  !isUIAllowed('agentList', {
                    roles: resolvedProject.value?.project_role || extractBaseRoleFromWorkspaceRole(workspaceRoles.value),
                  }),
                onClick: () => onTabClick('agents'),
              },
            ]
          : []),
      ],
)

// Per browser for now, not per user.
const railOrder = useStorage<string[]>('nc-rail-item-order', [])

const savedRailOrder = computed(() => (ncIsArray(railOrder.value) ? railOrder.value.filter(ncIsString) : []))

const railItems = computed(() => sortRailItems(mainItems.value, savedRailOrder.value))

function onRailItemMoved(e: { moved?: { element: NavItem; oldIndex: number; newIndex: number } }) {
  if (!e.moved) return

  railOrder.value = moveRailItem(
    savedRailOrder.value,
    railItems.value.map((item) => item.key),
    e.moved.oldIndex,
    e.moved.newIndex,
  )

  $e('c:sidebar:rail:reorder', { item: e.moved.element.key })
}

// A base built as an app puts Apps first in a browser that has no order yet; from then on that order holds.
watch(
  () => isAppFirstBase(resolvedProject.value) && mainItems.value.some((item) => item.key === 'apps'),
  (leadsWithApps) => {
    if (leadsWithApps && !savedRailOrder.value.length) railOrder.value = ['apps']
  },
  { immediate: true },
)

// One pill slides to the active main tile; the tiles' own indicators are hidden meanwhile.
const railItemsWrapRef = ref<HTMLElement | null>(null)

const railPill = reactive({ top: 0, edge: 0, visible: false, animate: false })

const railItemKeys = computed(() => railItems.value.map((item) => item.key).join())

const activeRailItemKey = computed(
  () =>
    railItems.value.find(
      (item) => item.active ?? (activeSidebarTab.value === item.key && !isChatFullScreen.value && !isBaseSettingsOpen.value),
    )?.key,
)

function updateRailPill() {
  const wrap = railItemsWrapRef.value
  const item = wrap?.querySelector<HTMLElement>('.nc-rail-item.active')
  const chip = item?.querySelector<HTMLElement>('.nc-rail-item-chip')

  if (!wrap || !item || !chip) {
    railPill.visible = false
    railPill.animate = false
    return
  }

  const wrapRect = wrap.getBoundingClientRect()
  // The tile's full-width wrapper, so the pill sits flush with the rail edge as each tile's own indicator does.
  const itemRect = (item.offsetParent ?? item).getBoundingClientRect()
  const chipRect = chip.getBoundingClientRect()

  railPill.top = chipRect.top - wrapRect.top + chipRect.height / 2
  railPill.edge = isRtl.value ? wrapRect.right - itemRect.right : itemRect.left - wrapRect.left

  if (railPill.visible) return

  // First placement jumps; only moves after it slide.
  railPill.visible = true
  requestAnimationFrame(() => {
    railPill.animate = true
  })
}

watch([activeRailItemKey, railItemKeys], updateRailPill, { flush: 'post' })

useResizeObserver(railItemsWrapRef, updateRailPill)

onMounted(updateRailPill)

const handleOpenBookmarkPanel = () => {
  if (isEEFeatureBlocked.value) {
    showUpgradeToUseBookmarks({ triggerSource: 'minisidebar-bookmarks' })
  } else {
    isBookmarksFlyoutOpen.value = !isBookmarksFlyoutOpen.value
  }
}

const isSettingsActive = computed(() => isBaseSettingsOpen.value || !!wsSettingsSlugFromRoute(route.value))

useSidebarCommands({
  key: 'rail',
  items: mainItems,
  isItemActive: (item) =>
    item.active ?? (activeSidebarTab.value === item.key && !isChatFullScreen.value && !isBaseSettingsOpen.value),
  isNotificationOpen,
  isBookmarksFlyoutOpen,
})
</script>

<template>
  <nav class="nc-rail" data-testid="nc-mini-sidebar-v2-rail">
    <div class="flex-none h-[var(--topbar-height)] w-full relative flex items-center justify-center">
      <!-- Logo — hover shows back arrow, click navigates to workspace -->
      <NcTooltip placement="right" :arrow="false">
        <template #title>{{ $t('labels.backToWorkspace') }}: {{ activeWorkspace?.title }}</template>
        <div
          class="nc-rail-logo nc-rail-logo-hover"
          data-testid="nc-mini-sidebar-v2-logo"
          :data-workspace-title="activeWorkspace?.title"
          @click="onBackToWorkspace"
          @auxclick.middle="onBackToWorkspace"
        >
          <img
            v-if="isWhiteLabelled && faviconUrl"
            :src="faviconUrl"
            :alt="productName"
            class="!h-7 !w-7 nc-logo-icon object-contain"
          />
          <GeneralNocodbLogo v-else class="!h-7 !w-7 nc-logo-icon" />
          <div class="nc-back-icon">
            <GeneralIcon icon="ncArrowLeft" class="rtl:rotate-180 !h-4.5 !w-4.5 text-nc-content-gray" />
          </div>
        </div>
      </NcTooltip>
      <div class="absolute bottom-0 left-0 right-0 flex justify-center">
        <NcDivider class="!w-8 !min-w-8 !my-0 !border-nc-border-gray-medium" />
      </div>
    </div>

    <DashboardMiniSidebarV2AppTiles v-if="showAppOnlyInstallTile" variant="rail" />

    <!-- Main nav items: drag to reorder -->
    <div v-if="railItems.length" ref="railItemsWrapRef" class="nc-rail-items-wrap">
      <span
        class="nc-rail-pill"
        :class="{ 'is-visible': railPill.visible, 'is-animated': railPill.animate }"
        :style="{ top: `${railPill.top}px`, [isRtl ? 'right' : 'left']: `${railPill.edge}px` }"
      />

      <Draggable
        :model-value="railItems"
        item-key="key"
        class="nc-rail-items"
        ghost-class="nc-rail-item-ghost"
        :disabled="isMobileMode"
        data-testid="nc-rail-items"
        @change="onRailItemMoved"
      >
        <template #item="{ element: item }">
          <div class="w-full">
            <DashboardMiniSidebarV2AppsMovedTip :enabled="item.key === 'interfaces'">
              <DashboardMiniSidebarV2RailItem
                :icon="item.icon"
                :label="item.label"
                :panel-key="item.key"
                :active="item.active ?? (activeSidebarTab === item.key && !isChatFullScreen && !isBaseSettingsOpen)"
                :disabled="item.disabled"
                :has-alert="item.hasAlert"
                @click="onRailItemClick(item, $event)"
                @middle-click="item.onNewTabClick?.()"
              />
            </DashboardMiniSidebarV2AppsMovedTip>
          </div>
        </template>
      </Draggable>
    </div>

    <NcDivider
      v-if="mainItems.length && !isActiveBaseAppOnlyInstall && !isTemplatesPageOpened"
      class="!w-8 !min-w-8 !max-w-8 !my-0 !border-nc-border-gray-medium"
    />

    <!-- Settings -->
    <DashboardMiniSidebarV2RailItem
      v-if="!isActiveBaseAppOnlyInstall && !isTemplatesPageOpened"
      icon="ncSettings"
      :label="$t('labels.settings')"
      panel-key="settings"
      :active="isSettingsActive && !isChatFullScreen"
      @click="onTabClick('settings')"
    />

    <!-- Bottom group -->
    <div class="nc-rail-bottom-group">
      <GeneralHolidayMascot />

      <PaymentUpgradeRailItem v-if="isEeUI" />

      <DashboardRoadmapRailItem />

      <DashboardSidebarChatSupport />

      <!-- Help -->
      <DashboardMiniSidebarHelp v-slot="{ isOpen }">
        <DashboardMiniSidebarV2RailItem
          icon="ncHelp"
          :tooltip="$t('general.help')"
          :disable-tooltip="isOpen"
          panel-key="help"
          is-dropdown
        />
      </DashboardMiniSidebarHelp>
    </div>

    <NcDivider class="!w-8 !min-w-8 !max-w-8 !my-0 !border-nc-border-gray-medium" />

    <!-- Bookmarks -->
    <div v-if="showEEFeatures" ref="bookmarksContainerRef" class="relative">
      <DashboardMiniSidebarV2RailItem
        icon="ncBookmark"
        :tooltip="$t('tooltip.bookmarks')"
        :active="isBookmarksFlyoutOpen"
        :disable-tooltip="isBookmarksFlyoutOpen"
        is-dropdown
        data-testid="nc-rail-bookmarks"
        @click="handleOpenBookmarkPanel"
      />

      <LazyBookmarksFlyout v-if="isBookmarksFlyoutOpen" @close="isBookmarksFlyoutOpen = false" />
    </div>

    <!-- Activity / Notifications -->
    <NcDropdown
      v-model:visible="isNotificationOpen"
      :placement="isRtl ? 'left' : 'right'"
      :overlay-class-name="isMobileMode ? '!shadow-none !border-0 !rounded-none' : ''"
      :align="isMobileMode ? undefined : { offset: [0, 0] }"
      :trigger="['click']"
    >
      <DashboardMiniSidebarV2RailItem
        :tooltip="$t('labels.activity')"
        panel-key="notification"
        data-testid="nc-sidebar-notification-btn"
        :active="isNotificationOpen"
        :disable-tooltip="isNotificationOpen"
        is-dropdown
      >
        <template #icon>
          <div class="relative flex items-center justify-center">
            <span
              v-if="unreadCount"
              class="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full border border-white dark:border-[#1a1a1a]"
              style="background: #e75a8d"
            />
            <GeneralIcon icon="notification" class="nc-rail-item-icon" />
          </div>
        </template>
      </DashboardMiniSidebarV2RailItem>
      <template #overlay>
        <NotificationCard @close="isNotificationOpen = false" />
      </template>
    </NcDropdown>

    <!-- User Avatar -->
    <DashboardSidebarUserInfo />

    <WorkspaceBaseListModal v-model:visible="isBaseListModalOpen" />
  </nav>
</template>

<style lang="scss" scoped>
.nc-rail {
  @apply flex flex-col gap-2 items-center h-full w-full;
}

.nc-rail-logo {
  @apply flex items-center justify-center cursor-pointer opacity-90 hover:opacity-100 transition-all duration-150 p-1.5 rounded-lg;
}

.nc-rail-items {
  @apply flex flex-col gap-2 items-center w-full;
}

.nc-rail-items-wrap {
  @apply relative w-full;

  :deep(.nc-rail-item-indicator) {
    @apply hidden;
  }
}

.nc-rail-pill {
  @apply absolute left-0 w-[4px] h-[22px] -translate-y-1/2 opacity-0 pointer-events-none rounded-r-[3px] bg-nc-content-brand;

  &.is-visible {
    @apply opacity-100;
  }

  &.is-animated {
    transition: top 0.25s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.2s;
  }

  @media (prefers-reduced-motion: reduce) {
    &.is-animated {
      transition: none;
    }
  }

  @media (pointer: coarse) {
    @apply h-[24px];
  }
}

.rtl .nc-rail-pill {
  border-radius: 3px 0 0 3px;
}

.nc-rail-item-ghost {
  @apply opacity-40;
}

.nc-rail-bottom-group {
  @apply flex flex-col items-center w-full;
  margin-top: auto;
}

.nc-rail-admin-wrapper {
  @apply relative w-full flex justify-center;

  .nc-notif-dot {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 8px;
    height: 8px;
    background: #e75a8d;
    border-radius: 50%;
    border: 2px solid #f0f0f0;
    z-index: 1;

    :root[theme='dark'] & {
      border-color: var(--color-minisidebar-bg);
    }
  }
}

.nc-rail-logo-hover {
  @apply relative;
  // Fixed size so layout never shifts
  width: 40px;
  height: 40px;

  .nc-logo-icon,
  .nc-back-icon {
    @apply absolute inset-0 m-auto;
    transition: opacity 0.2s ease, transform 0.2s ease;
  }

  .nc-logo-icon {
    opacity: 1;
    transform: scale(1);
  }

  .nc-back-icon {
    @apply flex items-center justify-center;
    opacity: 0;
    transform: scale(0.8);
  }

  &:hover {
    .nc-logo-icon {
      opacity: 0;
      transform: scale(0.8);
    }
    .nc-back-icon {
      opacity: 1;
      transform: scale(1);
    }
  }
}
</style>
