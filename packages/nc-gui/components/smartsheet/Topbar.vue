<script lang="ts" setup>
const route = useRoute()

const { isUIAllowed } = useRoles()

const { isViewsLoading } = storeToRefs(useViewsStore())

const { activeScriptId } = storeToRefs(useScriptStore())

const { activeDashboardId, isEditingDashboard } = storeToRefs(useDashboardStore())

const { activeWorkflowId } = storeToRefs(useWorkflowStore())

const { activeAgentId } = storeToRefs(useAgentStore())

const isPublic = inject(IsPublicInj, ref(false))

// Form view has no view toolbar, so its Tools entry lives here.
const isFormView = inject(IsFormInj, ref(false))

const { isMobileMode } = storeToRefs(useConfigStore())

const { appInfo } = useGlobal()

const { toggleActionPanel, isPanelExpanded: isActionPanelExpanded, isViewActionsEnabled } = useActionPane()

const { isPanelExpanded: isChatPanelExpanded } = useChatPanel()

const { isEEFeatureBlocked, blockWorkflows } = useEeConfig()

const isSharedBase = computed(() => route.params.typeOrId === 'base')

const isSearchInTopbar = inject(SearchInTopbarInj, ref(false))

const smartsheetStore = useSmartsheetStore()

const isViewSearchVisible = computed(() => {
  if (!isSearchInTopbar.value || !smartsheetStore) return false
  if (activeScriptId.value || activeDashboardId.value || activeWorkflowId.value || activeAgentId.value) return false
  const { isGrid, isGallery, isKanban, isList } = smartsheetStore
  return isGrid.value || isGallery.value || isKanban.value || isList.value
})
</script>

<template>
  <div
    :class="{
      'bg-nc-bg-brand': isEditingDashboard,
    }"
    class="nc-table-topbar py-2 border-b-1 border-nc-border-gray-medium flex gap-3 items-center justify-between overflow-hidden relative h-[var(--topbar-height)] max-h-[var(--topbar-height)] min-h-[var(--topbar-height)] md:px-2 xs:px-1"
    style="z-index: 7"
  >
    <template v-if="isViewsLoading && !activeScriptId && !activeDashboardId && !activeWorkflowId && !activeAgentId">
      <NcSkeletonInput :active="true" class="!w-44 !h-4 ml-2 !rounded overflow-hidden" />
    </template>
    <template v-else>
      <!-- Takes the space the right-hand buttons leave and shrinks first, so long names truncate instead of overlapping. -->
      <div
        class="nc-topbar-breadcrumb flex items-center gap-3 overflow-hidden"
        :class="isViewSearchVisible ? 'flex-auto min-w-32' : 'flex-1 min-w-0'"
      >
        <GeneralOpenLeftSidebarBtn />
        <SmartsheetTopbarSidebarReturn v-if="!isPublic && !isSharedBase" />
        <LazySmartsheetToolbarViewInfo
          v-if="!isPublic && !activeScriptId && !activeDashboardId && !activeWorkflowId && !activeAgentId"
        />
        <LazySmartsheetTopbarScriptInfo v-if="!isPublic && activeScriptId" />
        <LazySmartsheetTopbarDashboardInfo v-if="!isPublic && activeDashboardId" class="shrink-[100000]" />
        <LazySmartsheetTopbarWorkflowInfo v-if="!isPublic && activeWorkflowId" class="shrink-[100000]" />
        <LazySmartsheetTopbarAgentInfo v-if="!isPublic && activeAgentId" class="shrink-[100000]" />

        <!-- The status shrinks before the name, the buttons never -->
        <div v-if="activeDashboardId || activeWorkflowId || activeAgentId" class="min-w-0 empty:hidden">
          <SmartsheetTopbarEditingState />
        </div>
      </div>

      <!-- Both sides grow equally so the box stays near the centre; the box shrinks before the names do. -->
      <div v-if="isViewSearchVisible" class="nc-topbar-search flex items-center min-w-24 max-w-90 flex-[0_100000_360px]">
        <SmartsheetToolbarSearchData topbar />
      </div>

      <div class="flex items-center justify-end gap-2" :class="isViewSearchVisible ? 'flex-[1_0_auto]' : 'flex-none'">
        <GeneralApiLoader v-if="!isMobileMode && !activeScriptId && !activeDashboardId" />

        <!-- Variable Setup Warning -->
        <SmartsheetTopbarManagedAppSetupWarning v-if="!isSharedBase && !isMobileMode" />

        <!-- Managed App Status -->
        <LazySmartsheetTopbarManagedAppStatus v-if="!isSharedBase && !isMobileMode" />

        <!-- isEeUI, not appInfo.ee: presence ships on unlicensed on-prem too, where appInfo.ee is false. -->
        <LazySmartsheetTopbarCollaboratorPresence
          v-if="!isPublic && !isSharedBase && !isMobileMode && isEeUI"
          class="max-[900px]:hidden"
        />

        <SmartsheetTopbarAutomate
          v-if="
            !isPublic &&
            !isSharedBase &&
            !isMobileMode &&
            isEeUI &&
            !activeScriptId &&
            !activeDashboardId &&
            !activeWorkflowId &&
            !activeAgentId
          "
        />

        <SmartsheetTopbarAgents
          v-if="
            !isPublic &&
            !isSharedBase &&
            !isMobileMode &&
            isEeUI &&
            !activeScriptId &&
            !activeDashboardId &&
            !activeWorkflowId &&
            !activeAgentId
          "
        />

        <LazySmartsheetTopbarHistory v-if="!isSharedBase && !isMobileMode && isEeUI" />

        <SmartsheetToolbarTableTools
          v-if="isFormView && !activeScriptId && !activeDashboardId && !activeWorkflowId && !activeAgentId"
        />

        <NcButton
          v-if="
            !isSharedBase &&
            !activeScriptId &&
            !activeDashboardId &&
            !activeWorkflowId &&
            !activeAgentId &&
            !isMobileMode &&
            isViewActionsEnabled &&
            !isEEFeatureBlocked
          "
          v-e="['c:action-toggle']"
          type="secondary"
          size="small"
          class="nc-topbar-action-btn"
          :class="{ '!bg-nc-bg-brand hover:!bg-nc-brand-100/70 !text-nc-content-brand': isActionPanelExpanded }"
          data-testid="nc-topbar-action-btn"
          @click="toggleActionPanel"
        >
          <div class="flex items-center justify-center min-w-[28.69px]">
            <GeneralIcon
              :icon="isActionPanelExpanded ? 'play' : 'play'"
              class="w-4 h-4 !stroke-transparent"
              :class="{ 'border-l-1 border-transparent': isActionPanelExpanded }"
            />
            <span
              class="overflow-hidden transition-all duration-200"
              :class="{
                'w-[0px] invisible': isActionPanelExpanded || isChatPanelExpanded,
                'ml-1 w-[54px]': !isActionPanelExpanded && !isChatPanelExpanded,
              }"
            >
              {{ $t('general.actions') }}
            </span>
          </div>
        </NcButton>

        <div v-if="!isSharedBase" class="flex gap-2 items-center empty:hidden">
          <LazySmartsheetTopbarDashboardState v-if="activeDashboardId && isUIAllowed('dashboardEdit')" />
          <LazySmartsheetTopbarScriptAction v-if="activeScriptId && appInfo.ee" />
          <!-- Not `appInfo.ee`: workflows are a capped Free feature on unlicensed
               on-prem, and this holds the only Publish / revert affordance. -->
          <LazySmartsheetTopbarWorkflowAction v-if="activeWorkflowId && !blockWorkflows" />
          <LazySmartsheetTopbarAgentAction v-if="activeAgentId && appInfo.ee" />
        </div>

        <DashboardMiniSidebarTheme v-if="isSharedBase" placement="bottom" render-as-btn button-class="h-8 w-8" />

        <LazySmartsheetTopbarShareProject v-if="!activeScriptId && !activeWorkflowId && !activeAgentId" />

        <div v-if="isSharedBase">
          <LazyGeneralLanguage
            button
            class="cursor-pointer text-lg hover:text-nc-content-gray-extreme hover:bg-nc-bg-gray-medium mr-0 p-1.5 rounded-md"
          />
        </div>
      </div>
    </template>
  </div>
</template>

<style lang="scss" scoped>
// Room for the typed text next to the match count; in a narrow box the count gives way
.nc-topbar-search {
  container-type: inline-size;

  @media (min-width: 1060px) {
    &:focus-within,
    &:has(.nc-search-result) {
      min-width: 256px;
    }
  }

  @container (max-width: 230px) {
    :deep(.nc-search-result) {
      display: none;
    }
  }
}

.nc-table-toolbar-mobile {
  @apply flex-wrap h-auto py-2;
}
</style>
