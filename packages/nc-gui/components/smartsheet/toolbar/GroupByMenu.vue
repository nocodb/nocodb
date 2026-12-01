<script setup lang="ts">
import type { ColumnType, GridType, LinkToAnotherRecordType } from 'nocodb-sdk'
import {
  RelationTypes,
  UITypes,
  ViewLockType,
  ViewSettingOverrideOptions,
  ViewTypes,
  isLinksOrLTAR,
  isSystemColumn,
  isUtilizationMultiResourceLink,
} from 'nocodb-sdk'
import Draggable from 'vuedraggable'
import { isMultiValueGroupColumn } from '~/utils/groupbyUtils'
import { getColumnUidtByID as sortGetColumnUidtByID } from '~/utils/sortUtils'

interface Props {
  hideReorder?: boolean
  /**
   * Keep the "Group" text label on mobile. Interface toolbars hide the icon
   * (plain-text controls), so the default mobile icon-only collapse would
   * leave the button empty.
   */
  keepLabelOnMobile?: boolean
}

const props = defineProps<Props>()

const { hideReorder } = toRefs(props)

const meta = inject(MetaInj, ref())

const view = inject(ActiveViewInj, ref())

const isLocked = inject(IsLockedInj, ref(false))
const isPublic = inject(IsPublicInj, ref(false))

const isToolbarIconMode = inject(
  IsToolbarIconMode,
  computed(() => false),
)

const { gridViewCols, updateGridViewColumn, metaColumnById, showSystemFields, fields, canUpdateViewMeta } =
  useViewColumnsOrThrow()

const { fieldsToGroupBy, groupByLimit, localGroupBy, canSyncGroupBy, hideEmptyGroups } = useViewGroupByOrThrow()

const { blockToggleGroupBy, showUpgradeToUseToggleGroupBy } = useEeConfig()

const { $e } = useNuxtApp()

const { t } = useI18n()

const { isUserViewOwner, updateViewMeta } = useViewsStore()

const { isSharedBase } = storeToRefs(useBase())

// Shared bases never set IsPublicInj (isPublic stays false) but allow local-only
// group-by edits like shared views. Without this, isRestrictedEditor stays true
// in a shared base, so groupedByColumnIds reads the empty synced state and
// removeFieldFromGroupBy early-returns — the deleted group never clears.
const isRestrictedEditor = computed(() => !isPublic.value && !isSharedBase.value && (isLocked.value || !canSyncGroupBy.value))

const isPersonalViewNonOwner = computed(() => view.value?.lock_type === ViewLockType.Personal && !isUserViewOwner(view.value))

interface Group {
  fk_column_id?: string
  sort: string
  order: number
  enabled: boolean
}

const _groupBy = ref<Group[]>([])

const topGroupColumn = computed(() => {
  const id = _groupBy.value[0]?.fk_column_id
  return id ? metaColumnById.value?.[id] : undefined
})

// Timeline groups one level; a multi-value field there can split into a group per value.
const splitCandidateColumn = computed(() => {
  const id = _groupBy.value[0]?.fk_column_id
  const column = id ? metaColumnById.value?.[id] : undefined
  return isMultiValueGroupColumn(column) ? column : undefined
})

// Synced group-bys from gridViewCols (server-persisted)
const syncedGroupByEntries = computed<Group[]>(() => {
  const tempGroupBy: Group[] = []
  Object.values(gridViewCols.value).forEach((col) => {
    if (col.group_by) {
      tempGroupBy.push({
        fk_column_id: col.fk_column_id,
        sort: col.group_by_sort || 'asc',
        order: col.group_by_order || 1,
        // normalize across DBs: both `false` and `0` mean disabled
        enabled: col.group_by_enabled !== false && col.group_by_enabled !== 0,
      })
    }
  })
  tempGroupBy.sort((a, b) => a.order - b.order)
  return tempGroupBy
})

// Outside grid and gallery, a shared link can't group by a hidden field, so it
// shows the rows ungrouped — say so to the view's editors.
const sharedLinkHiddenGroupFields = computed(() => {
  if (!view.value?.uuid || isPublic.value || canUpdateViewMeta?.value === false) return []
  if ([ViewTypes.GRID, ViewTypes.GALLERY].includes(view.value.type as ViewTypes)) return []
  const shown = new Set((fields.value ?? []).filter((f) => f.show).map((f) => f.fk_column_id))
  return syncedGroupByEntries.value
    .map((g) => (g.fk_column_id ? metaColumnById.value?.[g.fk_column_id] : undefined))
    .filter((c): c is ColumnType => !!c && !c.pk && !c.pv && !shown.has(c.id))
    .map((c) => c.title)
})

// Views that persist the per-group enable/disable toggle (`group_by_enabled`).
// Grid and Gantt accept the field on their *ColumnUpdate ops + view-column
// schema; Timeline/List don't yet, so their toggle stays hidden.
const supportsGroupByEnabledToggle = computed(() =>
  [ViewTypes.GRID, ViewTypes.GANTT, ViewTypes.GALLERY].includes(view.value?.type as ViewTypes),
)

// All group-by column IDs for badge count and column filtering
const groupedByColumnIds = computed(() => {
  // null = no override (use synced), [] = override with empty (no grouping).
  // Restricted editors always see the synced (persisted) state — no local
  // override — since they can't modify the view anyway.
  if (!isRestrictedEditor.value && localGroupBy.value !== null) {
    return localGroupBy.value.map((g) => g.column.id).filter(Boolean)
  }
  return syncedGroupByEntries.value.map((g) => g.fk_column_id).filter(Boolean)
})

const totalGroupByCount = computed(() => _groupBy.value.length)

const { eventBus } = useSmartsheetStoreOrThrow()

const { appInfo, isMobileMode } = useGlobal()

const showCreateGroupBy = ref(false)

const columns = computed(() => meta.value?.columns || [])

const columnByID = computed(() =>
  columns.value.reduce((obj, col) => {
    obj[col.id!] = col

    return obj
  }, {} as Record<string, ColumnType>),
)

const availableColumns = computed(() => {
  return columns.value
    ?.filter((c: ColumnType) => {
      if (c.uidt === UITypes.Links) {
        return true
      }
      if (isSystemColumn(metaColumnById?.value?.[c.id!])) {
        return (
          /** hide system columns if not enabled */
          showSystemFields.value
        )
      } else {
        // A timeline splits a many-to-many link into a group per linked record.
        if (view.value?.type === ViewTypes.TIMELINE && isUtilizationMultiResourceLink(c)) return true
        /** ignore hasmany and manytomany relations if it's using within sort menu */
        return !(isLinksOrLTAR(c) && (c.colOptions as LinkToAnotherRecordType)?.type !== RelationTypes.BELONGS_TO)
        /** ignore virtual fields which are system fields ( mm relation ) and qr code fields */
      }
    })
    .filter((c) => !groupedByColumnIds.value.includes(c.id!))
})

const getColumnUidtByID = (key?: string) => {
  return sortGetColumnUidtByID(key, columnByID.value)
}

const open = ref(false)

useMenuCloseOnEsc(open)

// Set while saveGroupBy is in flight. Gates the realtime-sync watcher
// below so it doesn't rebase `_groupBy.value` from `syncedGroupByEntries`
// while we're mid-update — `updateGridViewColumn` mutates
// `gridViewCols.value` (the computed's source) between the "turn new
// column on" and "turn old column off" steps, and an unguarded resync
// would re-insert the old column back into `_groupBy.value` so the
// turn-off pass thinks it's still desired.
const isSavingGroupBy = ref(false)

const saveGroupBy = async () => {
  if (!view.value?.id) {
    message.error(t('msg.error.viewNotFound'))
    return
  }

  if (canSyncGroupBy.value) {
    isSavingGroupBy.value = true
    // Synced mode: persist to server via updateGridViewColumn
    try {
      for (const gby of _groupBy.value) {
        if (!gby.fk_column_id) continue
        const col = gridViewCols.value[gby.fk_column_id]
        const colEnabled = col?.group_by_enabled !== false && col?.group_by_enabled !== 0
        if (
          col &&
          (!col.group_by ||
            col.group_by_order !== gby.order ||
            col.group_by_sort !== gby.sort ||
            // group_by_enabled is only accepted by Grid/Gantt column-update
            // schemas (Timeline/List reject the field), so don't let an
            // enabled-state mismatch trigger a save on unsupported views.
            (supportsGroupByEnabledToggle.value && colEnabled !== (gby.enabled !== false)))
        ) {
          await updateGridViewColumn(gby.fk_column_id, {
            group_by: true,
            group_by_order: gby.order,
            group_by_sort: gby.sort,
            // Only persist enabled-state on views that support it — see comment above.
            ...(supportsGroupByEnabledToggle.value ? { group_by_enabled: gby.enabled } : {}),
          })
        }
      }

      for (const gby of syncedGroupByEntries.value) {
        if (!gby.fk_column_id) continue
        if (_groupBy.value.find((g) => g.fk_column_id === gby.fk_column_id)) continue
        const col = gridViewCols.value[gby.fk_column_id]
        if (col && col.group_by) {
          await updateGridViewColumn(gby.fk_column_id, {
            group_by: false,
            group_by_order: 1,
            group_by_sort: 'asc',
          })
        }
      }

      $e('a:group-by:update', { groupBy: syncedGroupByEntries.value })

      eventBus.emit(SmartsheetStoreEvents.GROUP_BY_RELOAD)
    } catch (e) {
      message.error(t('msg.error.errorWhileUpdatingView'))
    } finally {
      isSavingGroupBy.value = false
    }
  } else {
    // Local mode: update localGroupBy ref
    const allColumns = meta.value?.columns || []
    const newLocalGroupBy = _groupBy.value
      .filter((g) => g.fk_column_id)
      .map((g, i) => ({
        column: allColumns.find((c) => c.id === g.fk_column_id)!,
        sort: g.sort,
        order: i + 1,
        enabled: g.enabled,
      }))
      .filter((g) => g.column)

    localGroupBy.value = newLocalGroupBy

    $e('a:group-by:update', { groupBy: _groupBy.value, local: true })

    // Wait for Vue to propagate localGroupBy changes through the component tree
    // so that child components (e.g. CanvasTable) have updated props before the
    // reload handler runs. Without this, the canvas handler sees stale isGroupBy
    // state and takes the wrong (non-grouped) code path.
    await nextTick()

    eventBus.emit(SmartsheetStoreEvents.GROUP_BY_RELOAD)
  }
}

const addFieldToGroupBy = (column: ColumnType) => {
  // Header-menu and Cmd+K adds can name a field already grouped, or arrive at the level limit.
  if (_groupBy.value.length >= groupByLimit || _groupBy.value.some((g) => g.fk_column_id === column.id)) {
    showCreateGroupBy.value = false
    return
  }
  _groupBy.value.push({ fk_column_id: column.id, sort: 'asc', order: _groupBy.value.length + 1, enabled: true })
  saveGroupBy()
  showCreateGroupBy.value = false
}

// Toggle a group-by on/off without removing it.
const onToggleGroupByEnabled = (group: Group) => {
  if (blockToggleGroupBy.value) {
    showUpgradeToUseToggleGroupBy({ triggerSource: 'toolbar-toggle-groupby' })
    return
  }

  group.enabled = group.enabled === false
  $e('a:group-by:toggle-enabled', { enabled: group.enabled })
  saveGroupBy()
}

const removeFieldFromGroupBy = async (group: Group) => {
  if (groupedByColumnIds.value.length === 0) {
    open.value = false
    return
  }

  const index = _groupBy.value.findIndex((g) => g.fk_column_id === group.fk_column_id)
  if (index >= 0) {
    _groupBy.value.splice(index, 1)
  }
  await saveGroupBy()
}

// In local mode (public view / shared base) the applied group-by lives in
// `localGroupBy` (incl. empty []), not the synced view columns (matches
// `groupedByColumnIds`). Otherwise (creators/editors synced, or read-only
// locked / others' personal) use the persisted synced state.
function seedGroupByFromState() {
  if (!isRestrictedEditor.value && localGroupBy.value !== null) {
    _groupBy.value = localGroupBy.value.map((e, i) => ({
      fk_column_id: e.column.id,
      sort: e.sort,
      order: i + 1,
      enabled: e.enabled ?? true,
    }))
  } else {
    _groupBy.value = [...syncedGroupByEntries.value]
  }
}

watch(open, () => {
  if (open.value) {
    seedGroupByFromState()
  } else {
    showCreateGroupBy.value = false
  }
})

// For realtime sync when dropdown is open
watch(syncedGroupByEntries, (next) => {
  if (!open.value) return
  if (isSavingGroupBy.value) return
  // In local mode the local override is the source of truth — a synced refresh
  // must not wipe the user's locally-added group-by.
  if (!isRestrictedEditor.value && localGroupBy.value !== null) return
  _groupBy.value = [...next]
})

const smartSheetListener = async (event: SmartsheetStoreEvents, payload: any = {}) => {
  const column = payload?.column
  const columns = payload?.columns as ColumnType[] | undefined

  if (event !== SmartsheetStoreEvents.GROUP_BY_ADD && event !== SmartsheetStoreEvents.GROUP_BY_REMOVE) return

  // Header-menu edits can arrive while the dropdown is closed, when `_groupBy` is
  // empty or stale; saveGroupBy() would then turn off every level missing from it.
  if (!open.value) seedGroupByFromState()

  if (event === SmartsheetStoreEvents.GROUP_BY_ADD) {
    // Bulk path: a list of columns from the multi-field menu. Push them all
    // in column order, then save once at the end so we don't race
    // saveGroupBy invocations.
    if (columns?.length) {
      const existing = new Set(_groupBy.value.map((g) => g.fk_column_id))
      for (const col of columns) {
        if (_groupBy.value.length >= groupByLimit) break
        if (!col?.id || existing.has(col.id)) continue
        _groupBy.value.push({ fk_column_id: col.id, sort: 'asc', order: _groupBy.value.length + 1 })
        existing.add(col.id)
      }
      await saveGroupBy()
      showCreateGroupBy.value = false
      return
    }

    if (!column?.id) return
    addFieldToGroupBy(column)
  } else if (event === SmartsheetStoreEvents.GROUP_BY_REMOVE) {
    if (!column?.id) return
    if (groupedByColumnIds.value.length === 0) return

    _groupBy.value = _groupBy.value.filter((g) => g.fk_column_id !== column.id)

    await saveGroupBy()
  }
}

eventBus.on(smartSheetListener)

onBeforeUnmount(() => {
  eventBus.off(smartSheetListener)
})

const onMove = async (event: { moved: { newIndex: number; oldIndex: number } }) => {
  const { newIndex, oldIndex } = event.moved

  const tempGroups = [..._groupBy.value]

  const movedItem = tempGroups.splice(oldIndex, 1)[0]

  tempGroups.splice(newIndex, 0, movedItem ?? [])

  const updatedGroups = tempGroups.map((group, index) => ({ ...group, order: index + 1 }))

  _groupBy.value = [...updatedGroups]

  await saveGroupBy()
}

const isHideEmptyGroupsLoading = ref(false)

const updateHideEmptyGroups = async (v: boolean) => {
  if (!view.value?.id) return

  const previousValue = hideEmptyGroups.value

  hideEmptyGroups.value = v

  // Local-mode hosts (public shares, interface synthetic views) keep the
  // toggle session-local — the server has no real view row to update.
  if (canSyncGroupBy.value && !isPublic.value && !isSharedBase.value) {
    try {
      const currentMeta = parseProp((view.value?.view as GridType)?.meta)
      const payload = { ...currentMeta, hide_empty_groups: v }

      await updateViewMeta(view.value.id, view.value.type === ViewTypes.GALLERY ? ViewTypes.GALLERY : ViewTypes.GRID, {
        meta: payload,
      })
    } catch (e) {
      hideEmptyGroups.value = previousValue
      message.error(t('msg.error.errorWhileUpdatingView'))
      return
    }
  }

  eventBus.emit(SmartsheetStoreEvents.GROUP_BY_RELOAD)
}

const hideEmptyGroupsToggle = computed({
  get: () => hideEmptyGroups.value,
  set: async (val: boolean) => {
    isHideEmptyGroupsLoading.value = true

    await updateHideEmptyGroups(val)

    isHideEmptyGroupsLoading.value = false
  },
})

// exclude columns which are already grouped by
const getFieldsToGroupBy = (currentGroup: Group) => {
  return fieldsToGroupBy.value.filter((column) => {
    return _groupBy.value?.every((group) => {
      return group.fk_column_id !== column.id || group.fk_column_id === currentGroup.fk_column_id
    })
  })
}

useGroupByCommands({
  view,
  meta,
  isPublic,
  isRestrictedEditor,
  fieldsToGroupBy,
  groupedByColumnIds,
  groupByLimit,
  metaColumnById,
  showSystemFields,
  open,
  groupBy: _groupBy,
  seedGroupByFromState,
  saveGroupBy,
  addOrRemove: smartSheetListener,
})
</script>

<template>
  <NcDropdown
    v-model:visible="open"
    offset-y
    :trigger="['click']"
    overlay-class-name="nc-dropdown-group-by-menu nc-toolbar-dropdown overflow-hidden"
  >
    <NcTooltip
      :disabled="(!isMobileMode || props.keepLabelOnMobile) && !isToolbarIconMode"
      :class="{ 'nc-active-btn': groupedByColumnIds?.length }"
    >
      <template #title>
        {{ $t('activity.group') }}
      </template>
      <NcButton
        v-e="['c:group-by']"
        class="nc-group-by-menu-btn nc-toolbar-btn !border-0 !h-7"
        size="small"
        type="secondary"
        :show-as-disabled="isLocked"
      >
        <div class="flex items-center gap-1 min-h-5">
          <div class="flex items-center gap-2">
            <component :is="iconMap.group" class="h-4 w-4" />

            <!-- Group By -->
            <span
              v-if="(!isMobileMode || props.keepLabelOnMobile) && !isToolbarIconMode"
              class="text-capitalize !text-[13px] font-medium"
            >
              {{ $t('activity.group') }}
            </span>
          </div>
          <span v-if="groupedByColumnIds?.length" class="bg-nc-bg-brand text-nc-content-brand nc-toolbar-btn-chip">{{
            groupedByColumnIds.length
          }}</span>
        </div>
      </NcButton>
    </NcTooltip>
    <template #overlay>
      <div
        :class="{
          'nc-locked-view': isLocked,
        }"
      >
        <!-- Empty state: show create group-by picker -->
        <SmartsheetToolbarCreateGroupBy
          v-if="!_groupBy.length && !syncedGroupByEntries.length && !isPersonalViewNonOwner"
          :is-parent-open="open"
          :columns="getFieldsToGroupBy({})"
          :disabled="isLocked"
          @created="addFieldToGroupBy"
        />

        <!-- Group-by list -->
        <div
          v-else-if="_groupBy.length || syncedGroupByEntries.length"
          class="flex flex-col bg-nc-bg-default overflow-auto nc-group-by-list menu-filter-dropdown xs:nc-w-screen-95 sm:w-100 p-4"
          data-testid="nc-group-by-menu"
        >
          <div class="max-h-100" @click.stop>
            <Draggable
              :model-value="_groupBy"
              item-key="fk_column_id"
              ghost-class="bg-nc-bg-gray-extralight"
              :disabled="isLocked || !appInfo.ee || hideReorder"
              @change="onMove($event)"
            >
              <template #item="{ element: group }">
                <div
                  :key="group.fk_column_id"
                  class="flex first:mb-0 !mb-1.5 !last:mb-0 items-center gap-2"
                  :class="{
                    'nc-group-by-disabled-row': appInfo.ee && supportsGroupByEnabledToggle && group.enabled === false,
                  }"
                >
                  <NcCheckbox
                    v-if="appInfo.ee && supportsGroupByEnabledToggle"
                    :checked="group.enabled !== false"
                    size="default"
                    :disabled="isLocked"
                    class="nc-group-by-enabled-checkbox"
                    @change="onToggleGroupByEnabled(group)"
                  />
                  <!-- joined control group (no internal gap so the field/sort/drag/remove stay connected) -->
                  <div class="flex items-center flex-1 min-w-0">
                    <LazySmartsheetToolbarFieldListAutoCompleteDropdown
                      v-model="group.fk_column_id"
                      class="caption nc-group-field-select !w-36"
                      :columns="getFieldsToGroupBy(group)"
                      :allow-empty="true"
                      :meta="meta"
                      :disabled="isLocked"
                      @change="saveGroupBy"
                      @click.stop
                    />
                    <NcSelect
                      ref=""
                      v-model:value="group.sort"
                      class="flex flex-grow-1 w-full nc-group-sort-dir-select"
                      :label="$t('labels.operation')"
                      dropdown-class-name="sort-dir-dropdown nc-dropdown-group-sort-dir"
                      :disabled="!group.fk_column_id || isLocked"
                      @change="saveGroupBy"
                      @click.stop
                    >
                      <a-select-option
                        v-for="(option, j) of getSortDirectionOptions(getColumnUidtByID(group.fk_column_id), true)"
                        :key="j"
                        :value="option.value"
                      >
                        <div class="w-full flex items-center justify-between gap-2">
                          <div class="truncate flex-1">{{ option.text }}</div>
                          <component
                            :is="iconMap.check"
                            v-if="group.sort === option.value"
                            id="nc-selected-item-icon"
                            class="text-primary w-4 h-4"
                          />
                        </div>
                      </a-select-option>
                    </NcSelect>

                    <!--                <NcDropdown :disabled="!isColumnSupportsGroupBySettings(columnByID[group.fk_column_id])" :trigger="['click']">
                  <NcButton
                    :disabled="!isColumnSupportsGroupBySettings(columnByID[group.fk_column_id])"
                    class="!rounded-none !border-nc-border-gray-medium !border-l-transparent"
                    type="secondary"
                    size="small"
                  >
                    <GeneralIcon icon="ncSettings" />
                  </NcButton>

                  <template #overlay>
                    <NcMenu>
                      <NcMenuItem> Hide groups with no records </NcMenuItem>
                      <NcMenuItem> Show groups with no records </NcMenuItem>
                    </NcMenu>
                  </template>
                </NcDropdown> -->

                    <NcButton
                      v-if="appInfo.ee && !hideReorder && !isMobileMode"
                      type="secondary"
                      size="small"
                      class="nc-group-by-item-reorder-btn !border-l-transparent !rounded-none"
                      :shadow="false"
                      :disabled="isLocked"
                    >
                      <component :is="iconMap.drag" />
                    </NcButton>
                    <NcTooltip placement="top" :title="$t('general.remove')" class="flex-none">
                      <NcButton
                        v-e="['c:group-by:remove']"
                        class="nc-group-by-item-remove-btn !border-l-transparent !rounded-l-none"
                        size="small"
                        type="secondary"
                        :shadow="false"
                        :disabled="isLocked"
                        @click.stop="removeFieldFromGroupBy(group)"
                      >
                        <component :is="iconMap.deleteListItem" />
                      </NcButton>
                    </NcTooltip>
                  </div>
                </div>
              </template>
            </Draggable>
          </div>

          <div
            v-if="sharedLinkHiddenGroupFields.length"
            class="mt-2 flex items-start gap-1.5 text-bodySm text-nc-content-gray-subtle"
            data-testid="nc-group-by-shared-link-note"
          >
            <GeneralIcon icon="ncInfo" class="flex-none w-3.5 h-3.5 mt-0.5 text-nc-content-orange-medium" />
            <span>{{ $t('msg.info.sharedLinkGroupHidden', { fields: sharedLinkHiddenGroupFields.join(', ') }) }}</span>
          </div>

          <!-- Add Sub Group button -->
          <div v-if="!isPersonalViewNonOwner" class="flex items-center justify-between mt-2 empty:hidden">
            <NcDropdown
              v-if="
                availableColumns.length &&
                fieldsToGroupBy.length > totalGroupByCount &&
                totalGroupByCount < groupByLimit &&
                !(view?.type === ViewTypes.TIMELINE && totalGroupByCount >= 1)
              "
              v-model:visible="showCreateGroupBy"
              :trigger="['click']"
              overlay-class-name="nc-toolbar-dropdown"
              :disabled="isLocked"
            >
              <NcButton
                v-e="['c:group-by:add']"
                type="text"
                size="small"
                style="width: fit-content"
                class="nc-add-group-by-btn"
                :class="{
                  '!text-nc-content-brand': !isLocked,
                }"
                :disabled="isLocked"
                @click.stop="showCreateGroupBy = true"
              >
                <div class="flex gap-1 items-center">
                  <GeneralIcon icon="plus" />
                  {{ $t('activity.addSubGroup') }}
                </div>
              </NcButton>
              <template #overlay>
                <SmartsheetToolbarCreateGroupBy
                  :is-parent-open="showCreateGroupBy"
                  :columns="fieldsToGroupBy"
                  @created="addFieldToGroupBy"
                />
              </template>
            </NcDropdown>

            <LazyGeneralCopyFromAnotherViewActionBtn
              v-if="view && !isPublic && !isSharedBase"
              :view="view"
              :default-options="[ViewSettingOverrideOptions.GROUP]"
              @open="open = false"
            />
          </div>

          <!-- Saved to the view: a share can't change them, a viewer sees them read-only. -->
          <SmartsheetToolbarTimelineGroupSplit
            v-if="isEeUI && view?.type === ViewTypes.TIMELINE && splitCandidateColumn && !isPublic && !isSharedBase"
            :column="splitCandidateColumn"
            :disabled="isLocked || !canSyncGroupBy"
          />

          <SmartsheetToolbarTimelineGroupUtilization
            v-if="isEeUI && view?.type === ViewTypes.TIMELINE && topGroupColumn && !isPublic && !isSharedBase"
            :column="topGroupColumn"
            :disabled="isLocked || !canSyncGroupBy"
          />

          <!-- Hide empty groups toggle -->
          <div
            v-if="view?.type === ViewTypes.GRID || view?.type === ViewTypes.GALLERY"
            class="flex items-center gap-1 px-0 pt-2 border-t-1 border-nc-border-gray-medium mt-2"
          >
            <NcSwitch
              v-model:checked="hideEmptyGroupsToggle"
              v-e="['c:group-by:hide-empty-groups']"
              size="xsmall"
              class="nc-switch"
              data-testid="nc-group-by-hide-empty-groups"
              :loading="isHideEmptyGroupsLoading"
              :disabled="isLocked"
            >
              <div class="text-sm text-nc-content-gray">
                {{ $t('activity.hideEmptyGroups') }}
              </div>
            </NcSwitch>
          </div>
        </div>
        <GeneralLockedViewFooter
          v-if="isLocked"
          :class="{
            '-mt-2': _groupBy.length || syncedGroupByEntries.length,
          }"
          @on-open="open = false"
        />
        <div
          v-else-if="view && !_groupBy.length && !syncedGroupByEntries.length"
          class="flex items-center justify-end empty:hidden pl-3 pr-2 py-1.5 border-t-1 border-nc-border-gray-medium"
        >
          <LazyGeneralCopyFromAnotherViewActionBtn
            :view="view"
            :default-options="[ViewSettingOverrideOptions.GROUP]"
            @open="open = false"
          />
        </div>
      </div>
    </template>
  </NcDropdown>
</template>

<style scoped lang="scss">
:deep(.nc-group-field-select) {
  @apply !w-36;
  // field is the leftmost control of the joined pill — round its left, square its right (joins sort)
  .ant-select-selector {
    @apply !rounded-l-lg !rounded-r-none !border-r-0 !border-nc-border-gray-medium !shadow-none !w-36;

    &.ant-select-focused:not(.ant-select-disabled) {
      @apply !border-r-transparent;
    }

    .field-selection-tooltip-wrapper {
      @apply !max-w-21;
    }
  }
}

:deep(.nc-select:not(.ant-select-disabled):hover) {
  &,
  .ant-select-selector {
    @apply bg-nc-bg-gray-extralight;
  }
}

:deep(.nc-group-sort-dir-select) {
  .ant-select-selector {
    @apply !rounded-none !border-nc-border-gray-medium !shadow-none;
  }
}

// Disabled group-by: dim the field + sort controls, keep the checkbox,
// reorder handle and remove button fully interactive.
.nc-group-by-disabled-row {
  .nc-group-field-select,
  .nc-group-sort-dir-select {
    @apply opacity-40 pointer-events-none;
  }
}
</style>
