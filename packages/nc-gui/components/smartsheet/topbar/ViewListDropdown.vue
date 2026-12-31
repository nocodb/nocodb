<script lang="ts" setup>
import { PlanFeatureTypes, type TableType, type ViewType, ViewTypes, viewTypeAlias } from 'nocodb-sdk'

const { $e } = useNuxtApp()

const { isUIAllowed } = useRoles()

const { base } = storeToRefs(useBase())

const { activeTable } = storeToRefs(useTablesStore())

const viewsStore = useViewsStore()

const { activeView, views, isListViewEnabled } = storeToRefs(viewsStore)

const { navigateToView, onOpenViewCreateModal, showUpgradeToUseListView } = viewsStore

const { isAiFeaturesEnabled } = useNocoAi()

const {
  showEEFeatures,
  showUpgradeToUseTimelineView,
  showUpgradeToUseGanttView,
  blockListView,
  blockTimelineView,
  blockGanttView,
} = useEeConfig()

const isOpen = ref<boolean>(false)

const activeSource = computed(() => {
  return base.value.sources?.find((s) => s.id === activeView.value?.source_id)
})

const isSqlView = computed(() => (activeTable.value as TableType)?.type === 'view')

const isSyncedTable = computed(() => (activeTable.value as TableType)?.synced)

const isPgSource = computed(() => activeSource.value?.type === 'pg')

/**
 * Handles navigation to a selected view.
 *
 * @param view - The view to navigate to.
 * @returns A Promise that resolves when the navigation is complete.
 *
 * @remarks
 * This function is called when a user selects a view from the dropdown list.
 * It checks if the view has a valid ID and then navigates to the selected view.
 * If the view is a form and it's already active, it performs a hard reload.
 */
const handleNavigateToView = async (view: ViewType) => {
  if (!view?.id) return

  await navigateToView({
    view,
    tableId: activeTable.value.id!,
    tableTitle: activeTable.value?.title,
    baseId: base.value.id!,
    hardReload: view.type === ViewTypes.FORM && activeView.value?.id === view.id,
    doNotSwitchTab: true,
  })
}

/**
 * Filters the view options based on the input string.
 *
 * @param input - The search input string.
 * @param view - The view object to be filtered.
 * @returns True if the view matches the filter criteria, false otherwise.
 *
 * @remarks
 * This function is used to filter the list of views in the dropdown.
 * It checks if the input string matches either the default view title (translated) or the view's title.
 * The matching is case-insensitive.
 */
const filterOption = (input = '', view: ViewType) => {
  return view.title?.toLowerCase()?.includes(input.toLowerCase())
}

/**
 * Opens a modal for creating or editing a view.
 *
 * @param options - The options for opening the modal.
 * @param options.title - The title of the modal. Default is an empty string.
 * @param options.type - The type of view to create or edit.
 * @param options.copyViewId - The ID of the view to copy, if creating a copy.
 * @param options.groupingFieldColumnId - The ID of the column to use for grouping, if applicable.
 * @param options.calendarRange - The date range for calendar views.
 * @param options.coverImageColumnId - The ID of the column to use for cover images, if applicable.
 *
 * @returns A Promise that resolves when the modal operation is complete.
 *
 * @remarks
 * This function opens a modal dialog for creating or editing a view.
 * It handles the dialog state, view creation, and navigation to the newly created view.
 * After creating a view, it refreshes the command palette and reloads the views.
 *
 * @see {@link packages/nc-gui/components/dashboard/TreeView/CreateViewBtn.vue} for a similar implementation of view creation dialog.
 * If this function is updated, consider updating the other implementations as well.
 */
async function onOpenModal({
  title = '',
  type,
  copyViewId,
  groupingFieldColumnId,
  calendarRange,
  coverImageColumnId,
}: {
  title?: string
  type: ViewTypes | 'AI'
  copyViewId?: string
  groupingFieldColumnId?: string
  calendarRange?: Array<{
    fk_from_column_id: string
    fk_to_column_id: string | null
  }>
  coverImageColumnId?: string
}) {
  isOpen.value = false

  $e('c:view:create:topbar', { view: type === 'AI' ? type : viewTypeAlias[type] })

  onOpenViewCreateModal({
    title,
    type,
    copyViewId,
    groupingFieldColumnId,
    calendarRange,
    coverImageColumnId,
    baseId: base.value.id!,
    tableId: activeTable.value.id!,
    sourceId: activeTable.value?.source_id,
  })
}
</script>

<template>
  <NcDropdown v-if="activeView" v-model:visible="isOpen" overlay-class-name="max-w-64">
    <slot name="default" :is-open="isOpen"></slot>
    <template #overlay>
      <LazyNcList
        v-model:open="isOpen"
        :value="activeView.id"
        :list="views"
        option-value-key="id"
        option-label-key="title"
        :search-input-placeholder="$t('placeholder.searchViews')"
        class="min-w-63.5 !w-auto"
        :filter-option="filterOption"
        variant="medium"
        @change="handleNavigateToView"
      >
        <template #listItem="{ option }">
          <div>
            <LazyGeneralEmojiPicker :emoji="option?.meta?.icon" readonly size="xsmall">
              <template #default>
                <GeneralViewIcon :meta="{ type: option?.type }" />
              </template>
            </LazyGeneralEmojiPicker>
          </div>
          <NcTooltip class="truncate flex-1" show-on-truncate-only>
            <template #title>
              {{ option?.title }}
            </template>
            {{ option?.title }}
          </NcTooltip>
          <GeneralIcon
            v-if="option.id === activeView.id"
            id="nc-selected-item-icon"
            icon="check"
            class="flex-none text-primary w-4 h-4"
          />
        </template>

        <template v-if="isUIAllowed('viewCreateOrEdit')" #listFooter>
          <NcDivider class="!my-0" />
          <div class="overflow-hidden">
            <NcMenu variant="small" class="nc-viewlist-menu">
              <NcSubMenu variant="small" popup-class-name="nc-viewlist-submenu-popup">
                <template #title>
                  <div class="flex items-center gap-2 !text-nc-content-brand">
                    <GeneralIcon icon="plus" />
                    {{
                      $t('general.createEntity', {
                        entity: $t('objects.view'),
                      })
                    }}
                  </div>
                </template>

                <NcMenuItem @click.stop="onOpenModal({ type: ViewTypes.GRID })">
                  <div class="nc-viewlist-submenu-popup-item" data-testid="topbar-view-create-grid">
                    <GeneralViewIcon :meta="{ type: ViewTypes.GRID }" />
                    {{ $t('objects.viewType.grid') }}
                  </div>
                </NcMenuItem>

                <NcTooltip
                  :title="
                    isSyncedTable ? $t('tooltip.formViewCreationNotSupportedForSyncedTable') : $t('tooltip.sourceDataIsReadonly')
                  "
                  :disabled="!activeSource?.is_data_readonly && !isSqlView && !isSyncedTable"
                  placement="right"
                >
                  <NcMenuItem
                    :disabled="!!activeSource?.is_data_readonly || isSqlView || isSyncedTable"
                    @click="onOpenModal({ type: ViewTypes.FORM })"
                  >
                    <div
                      class="nc-viewlist-submenu-popup-item"
                      data-testid="topbar-view-create-form"
                      :class="{
                        'opacity-50': !!activeSource?.is_data_readonly || isSqlView || isSyncedTable,
                      }"
                    >
                      <GeneralViewIcon :meta="{ type: ViewTypes.FORM }" />
                      {{ $t('objects.viewType.form') }}
                    </div>
                  </NcMenuItem>
                </NcTooltip>
                <NcMenuItem @click="onOpenModal({ type: ViewTypes.GALLERY })">
                  <div class="nc-viewlist-submenu-popup-item" data-testid="topbar-view-create-gallery">
                    <GeneralViewIcon :meta="{ type: ViewTypes.GALLERY }" />
                    {{ $t('objects.viewType.gallery') }}
                  </div>
                </NcMenuItem>
                <NcMenuItem data-testid="topbar-view-create-kanban" @click="onOpenModal({ type: ViewTypes.KANBAN })">
                  <div class="nc-viewlist-submenu-popup-item">
                    <GeneralViewIcon :meta="{ type: ViewTypes.KANBAN }" />
                    {{ $t('objects.viewType.kanban') }}
                  </div>
                </NcMenuItem>
                <NcMenuItem data-testid="topbar-view-create-calendar" @click="onOpenModal({ type: ViewTypes.CALENDAR })">
                  <div class="nc-viewlist-submenu-popup-item">
                    <GeneralViewIcon :meta="{ type: ViewTypes.CALENDAR }" />
                    {{ $t('objects.viewType.calendar') }}
                  </div>
                </NcMenuItem>
                <NcMenuItem v-if="isEeUI" data-testid="topbar-view-create-map" @click="onOpenModal({ type: ViewTypes.MAP })">
                  <div class="nc-viewlist-submenu-popup-item">
                    <GeneralViewIcon :meta="{ type: ViewTypes.MAP }" />
                    {{ $t('objects.viewType.map') }}
                  </div>
                </NcMenuItem>
                <NcTooltip
                  v-if="isListViewEnabled"
                  :title="$t('tooltip.listViewOnlyPg')"
                  :disabled="isPgSource"
                  placement="right"
                >
                  <NcMenuItem
                    :disabled="!isPgSource"
                    data-testid="topbar-view-create-list"
                    @click="
                      isPgSource &&
                        showUpgradeToUseListView({
                          successCallback: () => onOpenModal({ type: ViewTypes.LIST }),
                          triggerSource: 'viewlist-list',
                        })
                    "
                  >
                    <div class="nc-viewlist-submenu-popup-item justify-between" :class="{ 'opacity-50': !isPgSource }">
                      <div class="flex items-center gap-2">
                        <GeneralViewIcon :meta="{ type: ViewTypes.LIST }" />
                        {{ $t('objects.viewType.list') }}
                      </div>
                      <PaymentUpgradeBadge
                        v-if="blockListView"
                        :feature="PlanFeatureTypes.FEATURE_LIST_VIEW"
                        remove-click
                        show-as-lock
                      />
                    </div>
                  </NcMenuItem>
                </NcTooltip>
                <NcMenuItem
                  v-if="showEEFeatures"
                  data-testid="topbar-view-create-timeline"
                  @click="
                    showUpgradeToUseTimelineView({
                      successCallback: () => onOpenModal({ type: ViewTypes.TIMELINE }),
                      triggerSource: 'viewlist-timeline',
                    })
                  "
                >
                  <div class="nc-viewlist-submenu-popup-item justify-between">
                    <div class="flex items-center gap-2">
                      <GeneralViewIcon :meta="{ type: ViewTypes.TIMELINE }" />
                      {{ $t('objects.viewType.timeline') }}
                    </div>
                    <PaymentUpgradeBadge
                      v-if="blockTimelineView"
                      :feature="PlanFeatureTypes.FEATURE_TIMELINE_VIEW"
                      remove-click
                      show-as-lock
                    />
                  </div>
                </NcMenuItem>
                <NcMenuItem
                  v-if="showEEFeatures"
                  data-testid="topbar-view-create-gantt"
                  @click="
                    showUpgradeToUseGanttView({
                      successCallback: () => onOpenModal({ type: ViewTypes.GANTT }),
                      triggerSource: 'viewlist-gantt',
                    })
                  "
                >
                  <div class="nc-viewlist-submenu-popup-item justify-between">
                    <div class="flex items-center gap-2">
                      <GeneralViewIcon :meta="{ type: ViewTypes.GANTT }" />
                      {{ $t('objects.viewType.gantt') }}
                    </div>
                    <PaymentUpgradeBadge
                      v-if="blockGanttView"
                      :feature="PlanFeatureTypes.FEATURE_GANTT_VIEW"
                      remove-click
                      show-as-lock
                    />
                  </div>
                </NcMenuItem>

                <template v-if="isAiFeaturesEnabled">
                  <NcDivider />
                  <NcTooltip
                    :title="$t('tooltip.autoSuggestViewsFor', { tableName: activeTable?.title || $t('labels.theCurrentTable') })"
                    placement="right"
                  >
                    <NcMenuItem data-testid="sidebar-view-create-ai" @click="onOpenModal({ type: 'AI' })">
                      <div class="nc-viewlist-submenu-popup-item">
                        <GeneralIcon icon="ncAutoAwesome" class="text-nc-fill-purple-dark" />
                        <div>{{ $t('labels.useNocoAI') }}</div>
                      </div>
                    </NcMenuItem>
                  </NcTooltip>
                </template>
              </NcSubMenu>
            </NcMenu>
          </div>
        </template>
      </LazyNcList>
    </template>
  </NcDropdown>
</template>

<style lang="scss">
.nc-viewlist-menu {
  // Same row and spacing as the create row in the other topbar lists
  &.nc-menu.ant-dropdown-menu {
    @apply !py-2;
  }

  .ant-dropdown-menu-submenu {
    @apply !mx-2 !my-0;
  }

  .ant-dropdown-menu-submenu-title {
    @apply !h-8;
  }

  .ant-dropdown-menu-title-content {
    @apply w-full;
  }
}

.nc-viewlist-submenu-popup-item {
  @apply w-full flex items-center gap-2;
}
</style>
