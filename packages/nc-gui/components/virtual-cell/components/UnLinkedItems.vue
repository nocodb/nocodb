<script lang="ts" setup>
import type { ColumnType } from 'nocodb-sdk'
import { PermissionEntity, PermissionKey, isBtLikeV2Junction, isDateOrDateTimeCol } from 'nocodb-sdk'
import { computeLtarNewRowState, isLtarFkOnRow } from '~/utils/dataUtils'
import { ltarCellShapeOf } from '~/utils/ltarDeferredOps'
import InboxIcon from '~icons/nc-icons/inbox'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    column: any
    hideBackBtn?: boolean
    /** Breadcrumb trail passed from parent (across dropdown teleport boundary) */
    parentBreadcrumbs?: string[]
    /** Grid interface: allow the "+ New record" button (follows viz add-record toggle) */
    allowNewRecord?: boolean
  }>(),
  {
    allowNewRecord: true,
  },
)

const emit = defineEmits(['update:modelValue', 'addNewRecord', 'attachLinkedRecord', 'escape'])

const vModel = useVModel(props, 'modelValue', emit)

const { isMobileMode } = useGlobal()

const { isUIAllowed } = useRoles()

const injectedColumn = inject(ColumnInj)

const { isSharedBase } = storeToRefs(useBase())

const filterQueryRef = ref<HTMLInputElement>()

const scrollContainerRef = ref<HTMLElement>()

const { t } = useI18n()

const { $e } = useNuxtApp()

const { isDataReadOnly } = useRoles()

const {
  childrenExcludedList,
  isChildrenExcludedListLinked,
  childrenExcludedOffsetCount,
  childrenListOffsetCount,
  isChildrenExcludedLoading,
  childrenListCount,
  loadChildrenExcludedList,
  loadChildrenList,
  childrenExcludedListPagination,
  relatedTableDisplayValueProp,
  relatedRecordTitle,
  displayValueTypeAndFormatProp,
  relatedTableDisplayValueColumn,
  link,
  relatedTableMeta,
  meta,
  unlink,
  row,
  resetChildrenExcludedOffsetCount,
  loadRelatedTableMeta,
  whenTargetViewColumnsLoaded,
  attachmentCol,
  fields,
  refreshCurrentRow,
  rowId,
  externalBaseUserRoles,
  isLinkedTableAccessible,
  // Chunked cache
  CHUNK_SIZE,
  ROW_HEIGHT,
  excludedCachedRows,
  excludedTotalRows,
  excludedLinkedState,
  excludedLoadingState,
  fetchExcludedChunk,
  clearExcludedCache,
  resetExcludedCache,
  shouldDefer,
  isPendingLink,
  isPendingUnlink,
  pendingUnlinkRows,
  getRelatedTableRowId,
  targetViewColumns,
} = useLTARStoreOrThrow()

const { addLTARRef, isNew, removeLTARRef, state: rowState, pendingLtarOps } = useSmartsheetRowStoreOrThrow()

const { showRecordPlanLimitExceededModal } = useEeConfig()

const isPublic = inject(IsPublicInj, ref(false))

const isTemplateMode = inject(IsTemplateModeInj, ref(false))

// Use prop-based breadcrumbs (injection doesn't work across dropdown teleport boundary)
const parentBreadcrumbs = computed(() => props.parentBreadcrumbs || [])

const isExpandedFormCloseAfterSave = ref(false)

const isNewRecord = ref(false)

const isBlueprintMode = ref(false)

isChildrenExcludedLoading.value = true

const isForm = inject(IsFormInj, ref(false))

const isExpandedFormOpen = inject(IsExpandedFormOpenInj, ref(false))

const saveRow = inject(SaveRowInj, () => {})

const reloadTrigger = inject(ReloadRowDataHookInj, createEventHook())

const reloadViewDataTrigger = inject(ReloadViewDataHookInj, createEventHook())

const relation = computed(() => {
  return injectedColumn!.value?.colOptions?.type
})

const isSingleTargetLink = computed(() => {
  return isBtLikeV2Junction(injectedColumn!.value) || relation.value === 'oo' || relation.value === 'bt'
})

/**
 * The NEW-row staged buffer, always as an array. A single-target link (oo / bt)
 * stores a BARE OBJECT in `rowState`, multi-target stores an array, and `?? []`
 * only guards null/undefined — reading it as an array unconditionally threw
 * "staged.map is not a function" on one-to-one fields, crashing the picker.
 */
function stagedRows(): Record<string, any>[] {
  const colTitle = injectedColumn?.value?.title
  const raw = colTitle ? rowState.value?.[colTitle] : undefined

  return Array.isArray(raw) ? raw : raw ? [raw] : []
}

/**
 * Pk-set of the NEW-row staged links — drives the picker's link markers (the
 * per-index flags don't survive list reloads/reopens) and resolves a picker
 * row (a fresh server fetch) back to its staged buffer object for unlink.
 */
const stagedLinkIds = computed(() => {
  if (!isNew.value) return new Set<string>()

  return new Set(stagedRows().map((r) => String(getRelatedTableRowId(r))))
})

const linkRow = async (row: Record<string, any>, id: number) => {
  if (isNew.value) {
    // addLTARRef buffers the link AND mirrors the buffer into row.row (the
    // parent cell's display + submit source) — a second manual append here
    // rendered every staged link twice.
    await addLTARRef(row, injectedColumn?.value as ColumnType)

    excludedLinkedState.value.set(id, true)

    if (isSingleTargetLink.value) {
      isChildrenExcludedListLinked.value.forEach((isLinked, idx) => {
        if (isLinked) {
          isChildrenExcludedListLinked.value[idx] = false
        }
        if (id === idx) {
          isChildrenExcludedListLinked.value[idx] = true
        }
      })
    } else {
      isChildrenExcludedListLinked.value[id] = true
    }

    saveRow!()

    $e('a:links:link')
  } else {
    await link(row, {}, id)
  }
}

const unlinkRow = async (row: Record<string, any>, id: number) => {
  if (isNew.value) {
    // The picker row is a fresh server fetch — removeLTARRef locates the
    // staged entry by comparison, so resolve it back to the BUFFER object by
    // pk (identity match, immune to compare quirks).
    const target = stagedRows().find((r) => String(getRelatedTableRowId(r)) === String(getRelatedTableRowId(row))) ?? row

    await removeLTARRef(target, injectedColumn?.value as ColumnType)
    isChildrenExcludedListLinked.value[id] = false
    excludedLinkedState.value.set(id, false)
    saveRow!()
    $e('a:links:unlink')
  } else {
    await unlink(row, {}, id)
  }
}

// Records the user removed (deferred unlink, not yet saved). They're still linked server-side
// so the excluded list omits them — surface them at the top of the picker so they stay
// re-linkable. Multi-target only; single-target re-links by picking from the full list.
const showPendingUnlinks = computed(
  () => shouldDefer.value && !isNew.value && !isSingleTargetLink.value && pendingUnlinkRows.value.length > 0,
)

// Re-link a deferred-unlinked record: link() reconciles the queue (cancels the pending unlink),
// which drops it from pendingUnlinkRows and restores it in the child list.
const relinkRow = async (row: Record<string, any>) => {
  await link(row, {}, -1)
}

/** reload list on modal open */
watch(
  vModel,
  (nextVal, prevVal) => {
    if (nextVal && !prevVal) {
      refreshCurrentRow()
      /** reset query and limit */
      childrenExcludedListPagination.query = ''
      childrenExcludedListPagination.page = 1
      if (!isForm.value) {
        loadChildrenList()
      }
      loadChildrenExcludedList(rowState.value, true)
    }
    if (!nextVal) {
      resetChildrenExcludedOffsetCount()
    }
  },
  {
    immediate: true,
  },
)

const expandedFormDlg = ref(false)

const expandedFormRow = ref({})

const newRowState = computed(() =>
  computeLtarNewRowState(
    injectedColumn?.value as ColumnType,
    relatedTableMeta?.value,
    meta.value?.id,
    row?.value?.row,
    isNew.value,
  ),
)

const totalItemsToShow = computed(() => {
  if (isForm.value || isNew.value) {
    if (relation.value === 'bt' || relation.value === 'oo') {
      return rowState.value?.[injectedColumn!.value?.title] ? 1 : 0
    }

    return rowState.value?.[injectedColumn!.value?.title]?.length ?? 0
  }

  if (relation.value === 'bt') {
    return row.value?.row[relatedTableMeta.value?.title] ? 1 : 0
  }

  if (relation.value === 'oo') {
    return row.value?.row[injectedColumn!.value?.title] ? 1 : 0
  }

  return childrenListCount.value ?? 0
})

watch(expandedFormDlg, () => {
  if (!expandedFormDlg.value) {
    isExpandedFormCloseAfterSave.value = false
    if (!isForm.value) {
      loadChildrenList()
    }
    loadChildrenExcludedList(rowState.value)
  }
  childrenExcludedOffsetCount.value = 0
  childrenListOffsetCount.value = 0
})

watch(
  () => childrenExcludedListPagination.query,
  () => {
    if (scrollContainerRef.value) scrollContainerRef.value.scrollTop = 0
  },
)

watch(filterQueryRef, () => {
  // Don't focus input on open dropdown in mobile mode
  if (isMobileMode.value) return

  filterQueryRef.value?.focus()
})

const onClick = (refRow: any, id: string) => {
  if (isSharedBase.value) return
  // New rows route by the staged buffer — the per-index flags don't survive
  // list reloads/reopens, and the click must match the rendered − marker.
  const linked = isNew.value
    ? stagedLinkIds.value.has(String(getRelatedTableRowId(refRow)))
    : isChildrenExcludedListLinked.value[Number.parseInt(id)]
  if (linked) {
    unlinkRow(refRow, Number.parseInt(id))
  } else {
    linkRow(refRow, Number.parseInt(id))
  }
}

const addNewRecord = async () => {
  if (showRecordPlanLimitExceededModal()) return
  // Don't allow creating new record if linked table is not accessible
  if (!isLinkedTableAccessible.value) return

  await whenTargetViewColumnsLoaded()
  expandedFormRow.value = {}
  expandedFormDlg.value = true
  isExpandedFormCloseAfterSave.value = true
  isNewRecord.value = true
  // A new record saved from its form can't be linked to yet: buffer the child and create it on that Save.
  isBlueprintMode.value = isNew.value && isExpandedFormOpen.value && !isLtarFkOnRow(injectedColumn?.value)
}

async function expandExistingRecord(record: Record<string, any>) {
  if (!isLinkedTableAccessible.value) return

  // A New record form closed without saving leaves these set; reset them so this row opens as itself.
  isNewRecord.value = false
  isBlueprintMode.value = false
  await whenTargetViewColumnsLoaded()
  expandedFormRow.value = record
  expandedFormDlg.value = true
}

const onCreatedRecord = (record: any) => {
  // Blueprint mode: store the record data as a blueprint in ltarState (no real record created)
  if (isBlueprintMode.value) {
    const blueprint = { ...record, _isBlueprint: true }
    addLTARRef(blueprint, injectedColumn?.value as ColumnType)
    loadChildrenList(false, rowState.value)
    isBlueprintMode.value = false
    isNewRecord.value = false
    vModel.value = false
    return
  }

  // Only Create & Link links; saving an edit to a record opened from the picker must not.
  if (isNewRecord.value) {
    // An existing parent is linked by the child's create payload; buffering it would leave the
    // parent's expanded form dirty with nothing to save.
    if (isNew.value) addLTARRef(record, injectedColumn?.value as ColumnType)
    // The single-record link is saved now; a queued edit on this field would replace it on Save.
    else if (injectedColumn?.value && ltarCellShapeOf(injectedColumn.value) === 'single') {
      const columnId = injectedColumn.value.id
      pendingLtarOps.value = pendingLtarOps.value.filter((o) => o.columnId !== columnId)
    }
  }

  // The grid provides one hook for both; a grid cell's SmartsheetRow hook forwards to it
  if (reloadTrigger !== reloadViewDataTrigger) reloadTrigger?.trigger({ shouldShowLoading: false, inPlace: true })

  reloadViewDataTrigger?.trigger({
    shouldShowLoading: false,
    inPlace: true,
    isFromLinkRecord: true,
    relatedTableMetaId: relatedTableMeta.value.id,
    rowId: rowId.value!,
  })

  if (!isNewRecord.value) {
    vModel.value = false

    return
  }

  const msgVNode = h(
    'div',
    {
      class: 'ml-1 inline-flex flex-col gap-1 items-start',
    },
    [
      h(
        'span',
        {
          class: 'font-semibold',
        },
        t('activity.recordCreatedLinked'),
      ),
      h(
        'span',
        {
          class: 'text-nc-content-gray-muted',
        },
        t('activity.gotSavedLinkedSuccessfully', {
          tableName: relatedTableMeta.value?.title,
          recordTitle: relatedRecordTitle(record),
        }),
      ),
    ],
  )

  message.success(msgVNode)

  vModel.value = false
  isNewRecord.value = false
}

const onDeletedRecord = async () => {
  await loadChildrenList()
  loadChildrenExcludedList(rowState.value, true)
}

const ROW_VIRTUAL_MARGIN = 5

const rowSlice = reactive({ start: 0, end: 0 })

const calculateSlices = () => {
  const container = scrollContainerRef.value
  if (!container || excludedTotalRows.value === 0) return

  const scrollTop = container.scrollTop
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT))
  const visibleCount = Math.ceil(container.clientHeight / ROW_HEIGHT)
  const endIndex = Math.min(startIndex + visibleCount, excludedTotalRows.value)

  rowSlice.start = Math.max(0, startIndex - ROW_VIRTUAL_MARGIN)
  rowSlice.end = Math.min(excludedTotalRows.value, endIndex + ROW_VIRTUAL_MARGIN)
}

// Recalculate slices when totalRows changes (e.g., after first chunk load)
watch(excludedTotalRows, () => {
  calculateSlices()
})

const updateVisibleChunks = () => {
  if (excludedTotalRows.value === 0 && excludedCachedRows.value.size === 0) return

  const firstChunk = Math.floor(rowSlice.start / CHUNK_SIZE)
  const lastChunk = Math.floor(Math.max(0, rowSlice.end - 1) / CHUNK_SIZE)

  for (let c = firstChunk; c <= lastChunk; c++) {
    fetchExcludedChunk(c)
  }

  // Evict chunks outside buffer
  const bufferStart = Math.max(0, rowSlice.start - 20)
  const bufferEnd = Math.min(excludedTotalRows.value, rowSlice.end + 20)
  clearExcludedCache(bufferStart, bufferEnd)
}

// Debounce chunk fetching — short delay for normal scroll responsiveness,
// maxWait ensures chunks load within 100ms even during continuous scrolling
const debouncedUpdateVisibleChunks = useDebounceFn(updateVisibleChunks, 50, { maxWait: 100 })

const onListScroll = () => {
  calculateSlices()
  debouncedUpdateVisibleChunks()
}

const visibleRows = computed(() => {
  const { start, end } = rowSlice
  return Array.from({ length: Math.max(0, end - start) }, (_, i) => {
    const idx = start + i
    const row = excludedCachedRows.value.get(idx)
    let isLinked = excludedLinkedState.value.get(idx) ?? false
    const isLoading = excludedLoadingState.value.get(idx) ?? false
    if (!row) return { _placeholder: true, _index: idx, _isLinked: false, _isLoading: false }
    // Reflect buffered (deferred, unsaved) link/unlink so the picker's link
    // markers don't revert to the persisted state when the modal is reopened.
    if (shouldDefer.value && !isNew.value) {
      if (isPendingLink(row)) isLinked = true
      else if (isPendingUnlink(row)) isLinked = false
    }
    // New rows: the staged buffer is the whole truth — a linked record flips
    // its + to − so it stays unlinkable from the picker.
    if (isNew.value) {
      isLinked = stagedLinkIds.value.has(String(getRelatedTableRowId(row)))
    }
    return { ...row, _index: idx, _isLinked: isLinked, _isLoading: isLoading }
  })
})

onMounted(() => {
  loadRelatedTableMeta()

  // Load initial chunk
  fetchExcludedChunk(0)

  // Don't focus input on open dropdown in mobile mode
  if (isMobileMode.value) return
  setTimeout(() => {
    filterQueryRef.value?.focus()
  }, 100)
})

onUnmounted(() => {
  resetChildrenExcludedOffsetCount()
  resetExcludedCache()
  childrenExcludedListPagination.query = ''
})

const onFilterChange = () => {
  childrenExcludedListPagination.page = 1
  resetChildrenExcludedOffsetCount()
  resetExcludedCache()
  // Fetch first chunk with new query (watcher handles API call via debounce)
}

const isSearchInputFocused = ref(false)

// The query an Enter is already waiting on; a repeat Enter for it would toggle the row back off
let pendingEnterQuery: string | null = null

const { handleSearchKeydown: handleKeyDown } = useLTARListKeyNav({
  scrollContainerRef,
  filterQueryRef,
  itemTestId: 'nc-excluded-list-item',
  expandedFormDlg,
  closeModal: () => {
    vModel.value = false
  },
  getQuery: () => childrenExcludedListPagination.query,
  onEscapeEmptyQuery: () => emit('escape'),
  onEnterWithQuery: async () => {
    const query = childrenExcludedListPagination.query
    // Only a repeat Enter for the same query is dropped; an Enter after editing the query waits for its own results
    if (pendingEnterQuery === query) return
    pendingEnterQuery = query
    try {
      // A barcode scanner's Enter lands before the debounced search runs; wait for it
      // so Enter links from this query's results, not the previous ones.
      const staleList = isChildrenExcludedLoading.value ? childrenExcludedList.value : undefined
      await until(isChildrenExcludedLoading).toBe(false)
      if (!vModel.value || query !== childrenExcludedListPagination.query) return
      // The load failed: the list still holds the previous query's rows
      if (staleList && childrenExcludedList.value === staleList) return
      const list = childrenExcludedList.value?.list
      if (ncIsArray(list) && list.length) onClick(list[0], '0')
    } finally {
      if (pendingEnterQuery === query) pendingEnterQuery = null
    }
  },
})
</script>

<template>
  <div class="nc-modal-link-record h-full w-full overflow-hidden" :class="{ active: vModel }" @keydown.enter.stop>
    <div class="flex flex-col h-full">
      <div class="nc-dropdown-link-record-header bg-nc-bg-gray-light py-2 rounded-t-xl flex justify-between pl-3 pr-2 gap-2">
        <div class="flex-1 gap-2 flex items-center">
          <button
            v-if="!hideBackBtn"
            class="!text-nc-content-brand hover:!text-nc-brand-700 p-1.5 flex"
            @click="emit('attachLinkedRecord')"
          >
            <GeneralIcon icon="ncArrowLeft" class="flex-none h-4 w-4" />
          </button>

          <div class="flex-1 nc-dropdown-link-record-search-wrapper flex items-center rounded-md">
            <!-- Utilize SmartsheetToolbarFilterInput component to filter the records for Date or DateTime column -->
            <SmartsheetToolbarFilterInput
              v-if="relatedTableDisplayValueColumn && isDateOrDateTimeCol(relatedTableDisplayValueColumn)"
              class="nc-filter-value-select rounded-md min-w-34"
              :column="relatedTableDisplayValueColumn"
              :filter="{
                comparison_op: 'eq',
                comparison_sub_op: 'exactDate',
                value: childrenExcludedListPagination.query,
              }"
              @update-filter-value="childrenExcludedListPagination.query = $event"
              @click.stop
            />
            <NcInput
              v-else
              ref="filterQueryRef"
              v-model:value="childrenExcludedListPagination.query"
              :bordered="false"
              :placeholder="$t('placeholder.searchRecordsToLink')"
              class="w-full nc-excluded-search min-h-4 !pl-0"
              size="small"
              autocomplete="off"
              @focus="isSearchInputFocused = true"
              @blur="isSearchInputFocused = false"
              @change="onFilterChange"
              @keydown.capture.stop="handleKeyDown"
            >
              <template #prefix>
                <GeneralIcon icon="search" class="nc-search-icon mr-2 h-4 w-4 text-nc-content-gray-muted" />
              </template>
            </NcInput>
          </div>
        </div>
        <LazyVirtualCellComponentsHeader
          data-testid="nc-link-count-info"
          :linked-records="totalItemsToShow"
          :related-table-title="relatedTableMeta?.title"
          :relation="relation"
          :table-title="meta?.title"
        />
      </div>
      <div ref="scrollContainerRef" class="flex-1 overflow-auto nc-scrollbar-thin" @scroll="onListScroll">
        <!-- Removed (unsaved) records — shown at the top so they can be re-linked until save -->
        <LazyVirtualCellComponentsListItem
          v-for="(uItem, ui) in showPendingUnlinks ? pendingUnlinkRows : []"
          :key="`pending-unlink-${ui}`"
          :attachment="attachmentCol"
          :display-value-column="relatedTableDisplayValueColumn"
          :display-value-type-and-format-prop="displayValueTypeAndFormatProp"
          :fields="fields"
          :is-linked="false"
          :is-loading="false"
          :related-table-display-value-prop="relatedTableDisplayValueProp"
          :row="uItem"
          data-testid="nc-excluded-list-item-pending-unlink"
          @link-or-unlink="relinkRow(uItem)"
          @expand="expandExistingRecord(uItem)"
          @close="vModel = false"
          @keydown.space.prevent.stop="() => relinkRow(uItem)"
          @keydown.enter.prevent.stop="() => relinkRow(uItem)"
        />

        <template v-if="excludedTotalRows > 0 || isChildrenExcludedLoading">
          <template v-if="isChildrenExcludedLoading && excludedCachedRows.size === 0">
            <div
              v-for="(_x, i) in Array.from({ length: 10 })"
              :key="i"
              class="flex flex-row gap-3 px-3 py-2 transition-all relative border-b-1 border-nc-border-gray-medium hover:c"
            >
              <div class="flex items-center">
                <NcSkeletonImage class="!h-11 !w-11 !rounded-md overflow-hidden *:!h-full *:!w-full" />
              </div>
              <div class="flex flex-col gap-2 flex-grow justify-center">
                <NcSkeletonInput active class="h-4 !w-48 !rounded-md overflow-hidden" size="small" />
                <div class="flex flex-row gap-6 w-10/12">
                  <NcSkeletonInput
                    v-for="idx of [1, 2, 3]"
                    :key="idx"
                    active
                    class="!h-3 !w-24 !rounded-md overflow-hidden"
                    size="small"
                  />
                </div>
              </div>
            </div>
          </template>
          <template v-else>
            <!-- Top spacer for virtual scroll -->
            <div :style="{ height: `${rowSlice.start * ROW_HEIGHT}px` }" />

            <template v-for="item in visibleRows" :key="item._index">
              <!-- Skeleton placeholder for unloaded rows -->
              <div
                v-if="item._placeholder"
                :style="{ height: `${ROW_HEIGHT}px` }"
                class="flex flex-row gap-3 px-3 py-2 transition-all relative border-b-1 border-nc-border-gray-medium"
              >
                <div class="flex items-center">
                  <NcSkeletonImage class="!h-11 !w-11 !rounded-md overflow-hidden *:!h-full *:!w-full" />
                </div>
                <div class="flex flex-col gap-2 flex-grow justify-center">
                  <NcSkeletonInput active class="h-4 !w-48 !rounded-md overflow-hidden" size="small" />
                </div>
              </div>
              <!-- Actual ListItem for loaded rows -->
              <LazyVirtualCellComponentsListItem
                v-else
                :attachment="attachmentCol"
                :display-value-column="relatedTableDisplayValueColumn"
                :display-value-type-and-format-prop="displayValueTypeAndFormatProp"
                :fields="fields"
                :is-linked="item._isLinked"
                :is-loading="item._isLoading"
                :is-selected="!!(isSearchInputFocused && childrenExcludedListPagination.query && item._index === 0)"
                :related-table-display-value-prop="relatedTableDisplayValueProp"
                :row="item"
                data-testid="nc-excluded-list-item"
                @link-or-unlink="onClick(item, String(item._index))"
                @expand="expandExistingRecord(item)"
                @close="vModel = false"
                @keydown.space.prevent.stop="() => onClick(item, String(item._index))"
                @keydown.enter.prevent.stop="() => onClick(item, String(item._index))"
              />
            </template>

            <!-- Bottom spacer for virtual scroll -->
            <div :style="{ height: `${Math.max(0, excludedTotalRows - rowSlice.end) * ROW_HEIGHT}px` }" />
          </template>
        </template>
        <div
          v-else-if="!showPendingUnlinks"
          class="h-full my-auto py-2 flex flex-col gap-3 items-center justify-center text-nc-content-gray-muted"
        >
          <InboxIcon class="w-16 h-16 mx-auto" />

          <p v-if="childrenExcludedListPagination.query" class="mb-0">{{ $t('msg.noRecordsMatchYourSearchQuery') }}</p>
          <p v-else class="mb-0">
            {{ $t('msg.noRecordsAvailForLinking') }}
          </p>
          <div class="flex">
            <PermissionsTooltip
              v-if="
                allowNewRecord &&
                isLinkedTableAccessible &&
                !isPublic &&
                !isDataReadOnly &&
                !isTemplateMode &&
                isUIAllowed('dataEdit', externalBaseUserRoles) &&
                !isForm &&
                !relatedTableMeta?.synced
              "
              :entity="PermissionEntity.TABLE"
              :entity-id="relatedTableMeta?.id"
              :permission="PermissionKey.TABLE_RECORD_ADD"
            >
              <template #default="{ isAllowed }">
                <NcButton
                  v-e="['c:row-expand:open']"
                  size="small"
                  class="hover:!bg-nc-bg-default hover:!text-nc-content-brand !h-7 !text-small"
                  type="secondary"
                  :disabled="!isAllowed"
                  @click="addNewRecord"
                >
                  <div class="flex items-center gap-1"><MdiPlus v-if="!isMobileMode" /> {{ $t('activity.newRecord') }}</div>
                </NcButton>
              </template>
            </PermissionsTooltip>
            <LazyVirtualCellComponentsLinkRecordCreateButton @opened="vModel = false" />
          </div>
        </div>
      </div>
      <div class="nc-dropdown-link-record-footer bg-nc-bg-gray-light p-2 rounded-b-xl flex items-center justify-between min-h-11">
        <div class="flex">
          <PermissionsTooltip
            v-if="
              allowNewRecord &&
              isLinkedTableAccessible &&
              !isPublic &&
              !isDataReadOnly &&
              !isTemplateMode &&
              isUIAllowed('dataEdit', externalBaseUserRoles) &&
              !isForm &&
              !relatedTableMeta?.synced
            "
            :entity="PermissionEntity.TABLE"
            :entity-id="relatedTableMeta?.id"
            :permission="PermissionKey.TABLE_RECORD_ADD"
          >
            <template #default="{ isAllowed }">
              <NcButton
                v-e="['c:row-expand:open']"
                size="small"
                class="hover:!bg-nc-bg-default hover:!text-nc-content-brand !h-7 !text-small"
                type="secondary"
                data-testid="nc-link-record-button-new-record"
                :disabled="!isAllowed"
                @click="addNewRecord"
              >
                <div class="flex items-center gap-1"><MdiPlus v-if="!isMobileMode" /> {{ $t('activity.newRecord') }}</div>
              </NcButton>
            </template>
          </PermissionsTooltip>
          <LazyVirtualCellComponentsLinkRecordCreateButton @opened="vModel = false" />
        </div>
        <div v-if="excludedTotalRows > 0" class="text-nc-content-gray-muted text-small">
          {{ excludedTotalRows }} {{ excludedTotalRows === 1 ? 'record' : 'records' }}
        </div>
      </div>
    </div>
    <Suspense>
      <LazySmartsheetExpandedForm
        v-if="expandedFormDlg"
        v-model="expandedFormDlg"
        :load-row="!isPublic && !isBlueprintMode"
        :close-after-save="isExpandedFormCloseAfterSave"
        :meta="relatedTableMeta"
        :new-record-header="
          isBlueprintMode
            ? `New ${relatedTableMeta?.title} Record`
            : isExpandedFormCloseAfterSave
            ? $t('activity.tableNameCreateNewRecord', { tableName: relatedTableMeta?.title })
            : undefined
        "
        :row="{
          row: expandedFormRow,
          oldRow: {},
          rowMeta: !isNewRecord
            ? {}
            : {
                new: true,
              },
        }"
        :row-id="extractPkFromRow(expandedFormRow, relatedTableMeta.columns as ColumnType[])"
        :state="isNewRecord ? newRowState : {}"
        :blueprint-mode="isBlueprintMode"
        :blueprint-parent-table-id="isBlueprintMode ? meta?.id : undefined"
        :link-on-parent-save="isBlueprintMode"
        :breadcrumbs="isBlueprintMode ? [...parentBreadcrumbs, meta?.title || ''] : undefined"
        use-meta-fields
        :view-columns="targetViewColumns"
        maintain-default-view-order
        skip-reload
        :new-record-submit-btn-text="!isNewRecord ? undefined : isBlueprintMode ? 'Save record' : 'Create & link'"
        @deleted-record="onDeletedRecord"
        @created-record="onCreatedRecord"
      />
    </Suspense>
  </div>
</template>

<style lang="scss" scoped>
:deep(.ant-skeleton-element .ant-skeleton-image-svg) {
  @apply !w-7;
}
:deep(.nc-filter-input-wrapper) {
  height: 28px;
}
</style>

<style lang="scss">
.nc-dropdown-link-record-search-wrapper {
  .nc-search-icon {
    @apply flex-none text-nc-content-gray-muted;
  }

  &:focus-within {
    .nc-search-icon {
      @apply text-nc-content-gray-subtle2;
    }
  }

  input {
    &::placeholder {
      @apply text-nc-content-gray-muted;
    }
  }
}
</style>
