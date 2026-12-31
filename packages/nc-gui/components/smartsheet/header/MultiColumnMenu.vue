<script lang="ts" setup>
import type { ColumnType } from 'nocodb-sdk'
import { PlanFeatureTypes, PlanLimitTypes, UITypes } from 'nocodb-sdk'
import { SmartsheetStoreEvents } from '#imports'

// Bulk-action menu shown when the user has 2+ column headers selected on the
// grid. Mirrors the layout of the single-column ColumnMenu but every action
// fans out over `columns`.
const props = defineProps<{
  isOpen: boolean
  columns: ColumnType[]
  onCleared?: () => void
}>()

const emit = defineEmits(['update:isOpen'])

const isOpen = useVModel(props, 'isOpen', emit)

const { eventBus, allFilters, isSqlView } = useSmartsheetStoreOrThrow()

const reloadDataHook = inject(ReloadViewDataHookInj)

const meta = inject(MetaInj, ref())

const view = inject(ActiveViewInj, ref())

const isPublic = inject(IsPublicInj, ref(false))

const isLocked = inject(IsLockedInj, ref(false))

const { $api, $e } = useNuxtApp()

const { t } = useI18n()

const { gridViewCols, fieldsMap, hidingViewColumnsMap, adjustFrozenFieldsOnBulkHide } = useViewColumnsOrThrow()

const { fieldsToGroupBy, groupByLimit, groupBy } = useViewGroupByOrThrow()

const { isUIAllowed, environmentRestrictionReason } = useRoles()

const { showEEFeatures, getMinPlanTitleForFeature } = useEeConfig()

const { getPlanLimit } = useWorkspace()

const showMultiDeleteModal = ref(false)

// Snapshot taken on open: deleting drops the columns from the live selection.
const columnsToDelete = ref<ColumnType[]>([])

const showMultiPermissionsModal = ref(false)

const isHiding = ref(false)

const columnCount = computed(() => props.columns.length)

// pv (display value) column cannot be hidden or deleted.
const nonPvColumns = computed(() => props.columns.filter((col) => !col.pv))

// Only columns the single-field menu would let you set permissions on.
const permissionColumns = computed(() => props.columns.filter((col) => isFieldPermissionEditable(col, !!meta.value?.synced)))

const showPermissions = computed(
  () =>
    isEeUI &&
    showEEFeatures.value &&
    !isPublic.value &&
    !isSqlView.value &&
    isUIAllowed('fieldAlter') &&
    permissionColumns.value.length > 0,
)

const fieldDeleteReason = computed(() => environmentRestrictionReason('fieldDelete'))

const closeAndClear = () => {
  isOpen.value = false
  props.onCleared?.()
}

// --- Hide ---------------------------------------------------------------

const hideAllSelected = async () => {
  if (!nonPvColumns.value.length || !view.value?.id) return
  isHiding.value = true
  const hiddenColIds: string[] = []
  try {
    const viewColumnList = (
      await $api.internal.getOperation(meta.value!.fk_workspace_id!, meta.value!.base_id!, {
        operation: 'viewColumnList',
        viewId: view.value!.id!,
      })
    ).list

    // Build view-column id → false map for the single batch call.
    // pv column is already excluded via nonPvColumns.
    const columnVisibility: Record<string, boolean> = {}
    for (const col of nonPvColumns.value) {
      if (!col.id) continue
      const viewCol = gridViewCols.value[col.id] ?? viewColumnList.find((f: any) => f.fk_column_id === col.id)
      if (!viewCol?.id) continue
      columnVisibility[viewCol.id] = false
    }

    // Snapshot the IDs being hidden now, before any reactive updates can
    // change nonPvColumns.value (e.g. from a concurrent loadViewColumns call
    // triggered by the view_column_refresh WebSocket event). We must clear
    // exactly these IDs later, regardless of what props.columns looks like then.
    for (const col of nonPvColumns.value) {
      if (!col.id) continue
      if (fieldsMap.value[col.id]?.show) {
        hidingViewColumnsMap.value[col.id] = true
        fieldsMap.value[col.id].show = false
        hiddenColIds.push(col.id)
      }
    }

    await $api.internal.postOperation(
      meta.value!.fk_workspace_id!,
      meta.value!.base_id!,
      { operation: 'viewColumnsBulkSetVisibility', viewId: view.value!.id! },
      { columnVisibility },
    )

    // Clear exactly the IDs we set — not nonPvColumns.value which may have
    // changed while the API call was in-flight.
    for (const id of hiddenColIds) {
      delete hidingViewColumnsMap.value[id]
    }

    // Shrink the frozen region once for all frozen fields that were just hidden
    await adjustFrozenFieldsOnBulkHide(hiddenColIds)

    // Hidden fields need no data reload
    eventBus.emit(SmartsheetStoreEvents.FIELD_RELOAD)
    $e('a:field:hide:multi', { count: Object.keys(columnVisibility).length })
  } catch (e: any) {
    // Roll back optimistic flips for exactly the IDs we set.
    for (const id of hiddenColIds) {
      if (hidingViewColumnsMap.value[id]) {
        if (fieldsMap.value[id]) fieldsMap.value[id].show = true
        delete hidingViewColumnsMap.value[id]
      }
    }
    message.error(t('msg.error.columnVisibilityUpdateFailed'))
  } finally {
    isHiding.value = false
    closeAndClear()
  }
}

// --- Filter -------------------------------------------------------------

const isFilterSupportedFor = (col: ColumnType) => ![UITypes.QrCode, UITypes.Barcode, UITypes.Button].includes(col.uidt as UITypes)

const filterableColumns = computed(() => props.columns.filter(isFilterSupportedFor))

const isAnyFilterable = computed(() => filterableColumns.value.length > 0)

const filterPerViewLimit = computed(() => getPlanLimit(PlanLimitTypes.LIMIT_FILTER_PER_VIEW))

const currentFilterCount = computed(() => allFilters.value.filter((f) => !(f.is_group || f.status === 'delete')).length)

const filterRemainingSlots = computed(() => Math.max(0, filterPerViewLimit.value - currentFilterCount.value))

const isFilterLimitBlocking = computed(() => filterableColumns.value.length > filterRemainingSlots.value)

const filterByAllSelected = () => {
  if (!isAnyFilterable.value || isFilterLimitBlocking.value) return
  // Single event with a `columns` payload — ColumnFilterMenu's listener
  // commits one draft at a time and waits for each addFilter to resolve.
  eventBus.emit(SmartsheetStoreEvents.FILTER_ADD, { columns: filterableColumns.value })
  $e('a:field:filter:multi', { count: filterableColumns.value.length })
  closeAndClear()
}

// --- Group by -----------------------------------------------------------

const groupableColumns = computed(() => {
  const groupableSet = new Set((fieldsToGroupBy.value || []).map((f) => f.id))
  return props.columns.filter((c) => c.id && groupableSet.has(c.id))
})

const isAnyGroupable = computed(() => groupableColumns.value.length > 0)

const groupRemainingSlots = computed(() => Math.max(0, groupByLimit - groupBy.value.length))

const isGroupLimitBlocking = computed(() => groupableColumns.value.length > groupRemainingSlots.value)

const groupByAllSelected = () => {
  if (!isAnyGroupable.value || isGroupLimitBlocking.value) return
  // Single event with a `columns` payload — GroupByMenu's listener pushes them
  // all and persists once, avoiding saveGroupBy races.
  eventBus.emit(SmartsheetStoreEvents.GROUP_BY_ADD, { columns: groupableColumns.value })
  $e('a:field:groupby:multi', { count: groupableColumns.value.length })
  closeAndClear()
}

// --- Delete -------------------------------------------------------------

const onDelete = () => {
  columnsToDelete.value = [...nonPvColumns.value]
  isOpen.value = false
  showMultiDeleteModal.value = true
}

// --- Permissions --------------------------------------------------------

const onPermissions = () => {
  isOpen.value = false
  showMultiPermissionsModal.value = true
}

const onDeleted = () => {
  eventBus.emit(SmartsheetStoreEvents.FIELD_RELOAD)
  reloadDataHook?.trigger()
  props.onCleared?.()
}

const onPermissionsSaved = () => {
  props.onCleared?.()
}
</script>

<template>
  <NcMenu
    variant="small"
    class="flex flex-col gap-1 border-nc-border-gray-medium nc-multi-column-options !min-w-60 nc-max-h-screen nc-scrollbar-thin"
  >
    <div class="px-3 py-1.5 text-caption text-nc-content-gray-subtle">
      {{ t('labels.nFieldsSelected', { count: columnCount }) }}
    </div>

    <NcDivider />

    <PaymentUpgradeBadgeProvider v-if="showPermissions" :feature="PlanFeatureTypes.FEATURE_TABLE_AND_FIELD_PERMISSIONS">
      <template #default="{ click }">
        <NcMenuItem
          data-testid="nc-multi-field-permissions"
          @click="click(PlanFeatureTypes.FEATURE_TABLE_AND_FIELD_PERMISSIONS, onPermissions)"
        >
          <div v-e="['a:field:permissions:multi']" class="nc-multi-column-permissions nc-header-menu-item w-full">
            <GeneralIcon icon="ncLock" />
            <div class="flex-1">
              {{ t('labels.editNFieldPermissions', { count: permissionColumns.length }) }}
            </div>

            <PaymentUpgradeBadge
              :feature="PlanFeatureTypes.FEATURE_TABLE_AND_FIELD_PERMISSIONS"
              :title="t('upgrade.upgradeToUseTableAndFieldPermissions')"
              :content="
                t('upgrade.upgradeToUseTableAndFieldPermissionsSubtitle', {
                  plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_TABLE_AND_FIELD_PERMISSIONS),
                })
              "
              :on-click-callback="() => (isOpen = false)"
              size="xs"
            />
          </div>
        </NcMenuItem>
      </template>
    </PaymentUpgradeBadgeProvider>

    <NcDivider v-if="showPermissions" />

    <NcTooltip :disabled="isAnyFilterable && !isFilterLimitBlocking">
      <template #title>
        {{
          !isAnyFilterable
            ? t('tooltip.thisFieldTypeDoesNotSupportFiltering')
            : isFilterLimitBlocking
            ? t('tooltip.filterByLimitExceeded')
            : ''
        }}
      </template>
      <NcMenuItem
        :disabled="isLocked || !isAnyFilterable || isFilterLimitBlocking"
        data-testid="nc-multi-field-filter"
        @click="filterByAllSelected"
      >
        <div class="nc-multi-column-filter nc-header-menu-item">
          <component :is="iconMap.filter" />
          {{ t('activity.filterByTheseFields') }}
        </div>
      </NcMenuItem>
    </NcTooltip>

    <NcTooltip :disabled="(isAnyGroupable && !isGroupLimitBlocking) || !(isEeUI && !isPublic)">
      <template #title>
        {{
          !isAnyGroupable
            ? t('tooltip.thisFieldTypeDoesNotSupportGrouping')
            : isGroupLimitBlocking
            ? t('tooltip.groupByLimitExceeded')
            : ''
        }}
      </template>
      <NcMenuItem
        :disabled="isLocked || !isAnyGroupable || isGroupLimitBlocking"
        data-testid="nc-multi-field-groupby"
        @click="groupByAllSelected"
      >
        <div class="nc-multi-column-groupby nc-header-menu-item">
          <component :is="iconMap.group" />
          {{
            groupableColumns.length === 1
              ? t('activity.groupByThisField')
              : t('activity.groupByNFields', { count: groupableColumns.length })
          }}
        </div>
      </NcMenuItem>
    </NcTooltip>

    <NcDivider />

    <NcTooltip :disabled="nonPvColumns.length === columnCount" placement="right">
      <template #title>{{ t('tooltip.displayValueFieldExcluded') }}</template>
      <NcMenuItem :disabled="isLocked || isHiding" data-testid="nc-multi-field-hide" @click="hideAllSelected">
        <div class="nc-multi-column-hide nc-header-menu-item">
          <GeneralLoader v-if="isHiding" size="regular" />
          <component :is="iconMap.eyeSlash" v-else />
          {{ nonPvColumns.length === 1 ? t('general.hideField') : t('labels.hideNFields', { count: nonPvColumns.length }) }}
        </div>
      </NcMenuItem>
    </NcTooltip>

    <NcTooltip
      v-if="isUIAllowed('fieldDelete') || !!fieldDeleteReason"
      :disabled="!fieldDeleteReason && nonPvColumns.length === columnCount"
      placement="right"
    >
      <template #title>
        <template v-if="fieldDeleteReason">{{ t(fieldDeleteReason) }}</template>
        <template v-else>{{ t('tooltip.displayValueFieldExcluded') }}</template>
      </template>
      <NcMenuItem danger :disabled="!!fieldDeleteReason" data-testid="nc-multi-field-delete" @click="onDelete">
        <div class="nc-multi-column-delete nc-header-menu-item">
          <component :is="iconMap.delete" />
          {{
            nonPvColumns.length === 1
              ? `${t('general.delete')} ${toMidSentence(t('objects.field'))}`
              : t('labels.deleteNFields', { count: nonPvColumns.length })
          }}
        </div>
      </NcMenuItem>
    </NcTooltip>

    <div class="non-menu-items">
      <SmartsheetHeaderMultiDeleteColumnModal
        v-model:visible="showMultiDeleteModal"
        :columns="columnsToDelete"
        :on-deleted="onDeleted"
      />
      <DlgFieldMultiPermissions
        v-if="isEeUI && meta"
        v-model:visible="showMultiPermissionsModal"
        :columns="permissionColumns"
        @saved="onPermissionsSaved"
      />
    </div>
  </NcMenu>
</template>

<style scoped lang="scss">
:deep(.nc-menu-item-inner) {
  @apply !w-full;
}

:deep(.nc-header-menu-item) {
  @apply flex items-center gap-2;
}

.nc-multi-column-options {
  .nc-icons {
    @apply !w-5 !h-5;
  }
}
</style>
