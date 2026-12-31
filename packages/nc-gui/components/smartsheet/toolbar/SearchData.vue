<script lang="ts" setup>
import type { ColumnType, TableType, UITypes } from 'nocodb-sdk'
import { SEARCH_COUNT_CAP, isSystemColumn } from 'nocodb-sdk'

const props = defineProps<{
  // Render the box in the toolbar instead of a body-teleported popup, for hosts that scroll inside the page.
  inline?: boolean
  // Always-open box in the view top bar.
  topbar?: boolean
}>()

const isSearchExpanded = defineModel<boolean>('searchExpanded', { default: false })

const reloadData = inject(ReloadViewDataHookInj)!

const reloadAggregate = inject(ReloadAggregateHookInj)

const activeView = inject(ActiveViewInj, ref())

const isPublic = inject(IsPublicInj, ref(false))

const { $e } = useNuxtApp()

const { t } = useI18n()

const {
  meta,
  eventBus,
  isGrid,
  isGallery,
  isList,
  totalRowsWithSearchQuery,
  totalRowsWithoutSearchQuery,
  gridEditEnabled,
  isAllFieldsSearchSupported,
  searchCursorRow,
  searchState,
  searchCountPending,
  searchError,
} = useSmartsheetStoreOrThrow()

const { lastOpenedViewId } = storeToRefs(useViewsStore())

const { isGroupBy } = useViewGroupByOrThrow()

const router = useRouter()

const route = router.currentRoute

const { search, loadFieldQuery, isScoped: isScopedSearch } = useFieldQuery()

const { isMobileMode, appInfo, loadAppInfo } = useGlobal()

const listViewStore = isList.value ? useListViewStoreOrThrow() : undefined
const { getMetaByKey } = useMetas()

const viewColumns = useViewColumns()

// A system ID field is listed while the view shows it, or while it is the picked field (so the pick never dangles).
function isSearchableField(column: ColumnType) {
  if (!isSearchableColumn(column)) return false
  if (!column.pk || !isSystemColumn(column) || column.id === search.value.field) return true
  return !!viewColumns?.sortedAndFilteredFields.value?.some((field) => field.id === column.id)
}

function getTableTitle(tableId?: string) {
  if (!tableId) return t('general.unknown')
  const baseId = (meta.value as TableType)?.base_id
  const tableMeta = getMetaByKey(baseId, tableId)
  return tableMeta?.title || t('general.unknown')
}

const isDropdownOpen = ref(false)

// The field picker was opened by typing "@" in the empty box.
let isPickerFromAt = false

// The level was picked in this box's field picker, not in another toolbar menu.
let isSearchLevelSwitch = false

const isInlineBox = computed(() => isMobileMode.value || !!props.inline || !!props.topbar)

// Compact hosts (interface toolbar): the selected-field chip shows the label only.
const isFieldListCompact = inject(FieldListCompactInj, ref(false))

const showSearchBox = ref(false)

// Query cleared by Escape; restored (selected) on the next open.
const lastClosedQuery = ref('')

// Query (and field) the shown results are for; Enter on it steps through matches instead of reloading.
const lastSearchedKey = ref('')

// Set by Enter or an arrow; a new query or field clears it.
const isSearchStepping = ref(false)

const globalSearchRef = ref<HTMLInputElement>()

const globalSearchWrapperRef = ref<HTMLInputElement>()

const toolbarElRef = ref<HTMLElement | null>(null)

// The flex-1 spacer that sits immediately to the left of the search box in the toolbar.
const spacerElRef = ref<HTMLElement | null>(null)

// Bumped on every toolbar width change to force the search dropdown to re-align — see usage below.
const realignTick = ref(0)

const { width: spacerWidth } = useElementSize(spacerElRef)

const { width: wrapperWidth } = useElementSize(globalSearchWrapperRef)

// State-independent measure of the space available to the search box: the spacer width plus the
// wrapper's own in-flow width. Expanded, the box is a 0-footprint teleported overlay (wrapper ≈ 0,
// spacer ≈ all free space); collapsed, the wrapper holds the ~28px icon and the spacer shrinks by the
// same amount — so the sum stays constant and the collapse decision below never flaps on toggle.
const freeSpaceForSearch = computed(() => spacerWidth.value + wrapperWidth.value)

// Approx width the expanded search box needs (field selector + input + padding). Quick heuristic —
// can later be refined by measuring the box. Driven off real free space (not raw toolbar width) so it
// does not mis-fire in icon mode, where the toolbar buttons collapse to icons and free up space.
const EXPANDED_SEARCH_MIN_WIDTH = 320

// Extra width once the count shares the row; the input shrinks to make room for most of it.
const SEARCH_RESULT_SLOT_WIDTH = 100

const shouldCollapseSearch = computed(
  () =>
    freeSpaceForSearch.value > 0 &&
    freeSpaceForSearch.value < EXPANDED_SEARCH_MIN_WIDTH + (search.value.query?.trim() ? SEARCH_RESULT_SLOT_WIDTH : 0) - 20,
)

const isSearchButtonVisible = computed(() => {
  if (props.topbar) return false

  // Toolbar too narrow: keep the search collapsed to its icon unless the user explicitly expands it —
  // even with an active query (the icon shows an indicator dot instead of expanding over the toolbar).
  if (shouldCollapseSearch.value) {
    return !showSearchBox.value
  }

  return !search.value.query && !showSearchBox.value
})

const isValidSearchQuery = computed(() => {
  return !search.value.query?.trim() || search.value.isValidFieldQuery
})

const isSearchResultVisible = computed(() => {
  return search.value.query?.trim() && (!isInlineBox.value || props.topbar) && (isGrid.value || isGallery.value)
})

const columns = computed(() => {
  if (isList.value && listViewStore?.selectedLevel.value?.fk_model_id) {
    const levelTableId = listViewStore.selectedLevel.value.fk_model_id
    const baseId = (meta.value as TableType)?.base_id
    const levelMeta = getMetaByKey(baseId, levelTableId)
    if (levelMeta?.columns) {
      return (levelMeta.columns as ColumnType[]).filter((column) => isSearchableField(column))
    }
  }
  return (meta.value as TableType)?.columns?.filter((column) => isSearchableField(column)) ?? []
})

// Nested list: the box searches one level at a time, picked in the field picker.
const isNestedList = computed(() => isList.value && (listViewStore?.levels.value.length ?? 0) > 1)

// Top level first, as the list shows them.
const levelOptions = computed(() =>
  (listViewStore?.displayLevels.value ?? [])
    .filter((level) => !!level.id)
    .map((level) => ({ id: level.id as string, title: getTableTitle(level.fk_model_id) })),
)

const activeLevelId = computed(() => listViewStore?.selectedLevel.value?.id)

const activeLevelTitle = computed(() => getTableTitle(listViewStore?.selectedLevel.value?.fk_model_id))

const fieldSearchPlaceholder = computed(() =>
  isNestedList.value ? t('placeholder.searchLevelFields', { level: activeLevelTitle.value }) : t('placeholder.searchFields'),
)

const isAllFieldsSearchAvailable = computed(() => isAllFieldsSearchSupported.value)

const isAllFieldsSelected = computed(() => isAllFieldsSearchAvailable.value && search.value.field === ALL_FIELDS_SEARCH_FIELD)

const allFieldsOption = computed(() => ({ id: ALL_FIELDS_SEARCH_FIELD, title: t('labels.allFields') } as ColumnType))

const fieldOptions = computed(() =>
  isAllFieldsSearchAvailable.value ? [allFieldsOption.value, ...columns.value] : columns.value,
)

// Only an all-fields count is capped; a single-field count is exact.
const isSearchCountCapped = computed(() => isAllFieldsSelected.value && totalRowsWithSearchQuery.value > SEARCH_COUNT_CAP)

const searchCountLabel = computed(() =>
  isSearchCountCapped.value ? `${SEARCH_COUNT_CAP.toLocaleString()}+` : totalRowsWithSearchQuery.value.toLocaleString(),
)

const searchTotalLabel = computed(() => totalRowsWithoutSearchQuery.value.toLocaleString())

const searchCountTooltip = computed(() =>
  t(
    'title.countOfTotalMatchingRecords',
    { matched: searchCountLabel.value, total: searchTotalLabel.value },
    totalRowsWithoutSearchQuery.value,
  ),
)

const isSearchErrorVisible = computed(() => !!searchError.value && !!search.value.query?.trim())

const searchErrorMessage = computed(() =>
  searchError.value === 'timeout' ? t('msg.error.searchTimedOut') : t('msg.error.searchTooMany'),
)

// Grouped: matches can sit inside collapsed groups, so stepping through them
// needs expansion driven by the cursor. Groups already narrow to matches.
const isSearchNavigationShown = computed(
  () => isAllFieldsSelected.value && isSearchResultVisible.value && isGrid.value && !isGroupBy.value,
)

// Set once a count for a non-empty query has landed. Until then the count is the unfiltered total, so the
// first search after an empty box shows no count or arrows; later edits keep the last count until the next one.
const hasSearchCount = ref(false)

let pendingSearchTerm = ''

// A request for an earlier term can finish after a new one is typed: the count lands only once nothing
// is pending and the box still holds the term the last search ran for (set in onPressEnter).
watch(searchCountPending, (count) => {
  const term = search.value.query?.trim() ?? ''
  if (count === 0 && term && term === pendingSearchTerm) hasSearchCount.value = true
})

const isSearchCountStale = computed(() => !hasSearchCount.value)

// Next/previous steps through the grid's rows, which are all matches (all-fields search only).
// Off while an error shows, so Enter retries instead of stepping through the previous term's count.
const isSearchNavigationVisible = computed(
  () =>
    isSearchNavigationShown.value &&
    !isSearchErrorVisible.value &&
    !isSearchCountStale.value &&
    totalRowsWithSearchQuery.value > 0,
)

// Shown only once a search has run past SEARCH_BUSY_DELAY_MS, so quick ones don't flicker.
const isSearchBusy = ref(false)

const SEARCH_BUSY_DELAY_MS = 150

const { start: startSearchBusyTimer, stop: stopSearchBusyTimer } = useTimeoutFn(
  () => (isSearchBusy.value = true),
  SEARCH_BUSY_DELAY_MS,
  { immediate: false },
)

// "1/900" replaces "900 matches" only after a step.
const searchPositionLabel = computed(() =>
  isSearchStepping.value && isSearchNavigationVisible.value && searchCursorRow.value >= 0
    ? `${(searchCursorRow.value + 1).toLocaleString()}/${searchCountLabel.value}`
    : '',
)

watch(
  () => activeView.value?.id,
  (n, o) => {
    if (n !== o) {
      let reset = false

      // A tree-scoped search (the LTAR embedded viz) owns its own state, so it
      // must keep its hands off the app-global "last opened view": stamping a
      // synthetic viz id there left the PAGE's box resetting itself on its next
      // view switch — the very cross-talk the scope exists to stop.
      if (!isScopedSearch && n !== lastOpenedViewId.value) {
        lastOpenedViewId.value = n
        reset = true
      }

      lastClosedQuery.value = ''
      loadFieldQuery(activeView.value?.id, reset)
      // A restored query loads with the view's data.
      hasSearchCount.value = !!search.value.query?.trim()
    }
  },
  { immediate: true },
)

watch(
  () => searchCountPending.value > 0,
  (isPending) => {
    stopSearchBusyTimer()
    if (isPending) startSearchBusyTimer()
    else isSearchBusy.value = false
  },
)

watch(
  () => !search.value.query?.trim(),
  (isEmpty) => {
    if (isEmpty) hasSearchCount.value = false
  },
)

if (isList.value && listViewStore) {
  watch(
    () => listViewStore!.selectedLevelId.value,
    (_levelId, prevLevelId) => {
      const isFromSearch = isSearchLevelSwitch
      isSearchLevelSwitch = false
      // First level picked on load or after levels are set up again: keep a field that belongs to it.
      if (!prevLevelId) {
        if (search.value.field && !columns.value.some((column) => column.id === search.value.field)) search.value.field = ''
        return
      }
      search.value.field = ''
      // Picked here: the query stays and runs on the new level's default field. Elsewhere it is cleared.
      if (!isFromSearch) search.value.query = ''
      else if (search.value.query?.trim()) nextTick(onPressEnter)
    },
  )
}

function onPressEnter() {
  pendingSearchTerm = search.value.query?.trim() ?? ''
  lastSearchedKey.value = searchKey()
  $e('a:view:search')
  reloadData.trigger({ shouldShowLoading: false, offset: 0, inPlace: true })
  reloadAggregate?.trigger()
}

// Turned off on the server since this page loaded: with appInfo refreshed the box falls back to the display value field.
watch(searchState, async (state) => {
  if (state !== 'disabled') return
  await loadAppInfo()
  await nextTick()
  if (!appInfo.value.globalSearchEnabled && search.value.query?.trim()) onPressEnter()
})

// "All fields" is the default, but the plan can't search this table that way: fall back to the
// display value field so the default search still finds rows. An explicit "All fields" pick keeps it.
watch([searchState, isAllFieldsSelected], ([state, allFields]) => {
  if (state !== 'plan_limit' || !allFields || search.value.allFieldsPicked) return
  const pvColumnId = columns.value?.find((column) => column.pv)?.id
  if (!pvColumnId) return
  search.value.field = pvColumnId
  search.value.planLimitFallback = true
  if (search.value.query?.trim()) onPressEnter()
})

function searchKey() {
  return `${search.value.field}:${search.value.query?.trim() ?? ''}`
}

function navigateSearch(direction: 1 | -1) {
  isSearchStepping.value = true
  $e('c:view:search:navigate', { direction: direction === 1 ? 'next' : 'previous' })
  // Past the cap only the first SEARCH_COUNT_CAP matches are loaded, so stepping stops at the ends instead of wrapping.
  eventBus.emit(SmartsheetStoreEvents.SEARCH_NAVIGATE, {
    direction,
    viewId: activeView.value?.id,
    wrap: !isSearchCountCapped.value,
  })
}

// Enter runs the search at once; the typing debounce still pending for the same text would run it again.
let enterSearch: { key: string; at: number } | undefined

function onSearchEnter(e: KeyboardEvent) {
  if (isSearchNavigationVisible.value && lastSearchedKey.value === searchKey()) {
    navigateSearch(e.shiftKey ? -1 : 1)
    return
  }
  enterSearch = { key: searchKey(), at: Date.now() }
  onPressEnter()
}

const displayColumn = computed(() => {
  if (isAllFieldsSelected.value) return undefined
  if (search.value.field) {
    // use search field label if specified
    return columns.value?.find((column) => column.id === search.value.field)
  }
  // use primary value label by default
  return columns.value?.find((column) => column.pv)
})

watch(searchKey, () => {
  isSearchStepping.value = false
})

// "All fields" is the default where available and it covers the display value field; elsewhere the box
// falls back to the display value field.
watch(
  [isAllFieldsSearchAvailable, () => search.value.field, columns],
  ([isAvailable, field]) => {
    if (!field && isAvailable && allFieldsSearchCovers(columns.value?.find((column) => column.pv))) {
      search.value.field = ALL_FIELDS_SEARCH_FIELD
    } else if (!field || (field === ALL_FIELDS_SEARCH_FIELD && !isAvailable)) {
      search.value.field = columns.value?.find((column) => column.pv)?.id ?? ''
    }
  },
  { immediate: true },
)

const searchInputMode = computed(() => {
  if (!displayColumn.value?.uidt) return

  return getInputModeFromUITypes(displayColumn.value?.uidt as UITypes)
})

const displayColumnLabel = computed(() => {
  return isAllFieldsSelected.value ? t('labels.allFields') : displayColumn.value?.title
})

const searchPlaceholder = computed(() => {
  // The level tag already names the field.
  if (isNestedList.value) return t('general.search')
  if (!isAllFieldsSelected.value) return t('placeholder.searchField', { field: displayColumn.value?.title ?? '' })
  return props.topbar ? t('placeholder.searchInView') : t('placeholder.searchAllFields')
})

const searchShortcutLabel = `${renderCmdOrCtrlKey(true)} F`

const isSearchInputFocused = ref(false)

// Hidden while the field picker is open: picking blurs the input, and the hint would flicker in and out.
const isShortcutHintVisible = computed(
  () => !search.value.query && !isSearchInputFocused.value && !isDropdownOpen.value && !isMobileMode.value,
)

watchDebounced(
  () => search.value.query,
  () => {
    if (enterSearch?.key === searchKey() && Date.now() - enterSearch.at < 1000) return
    onPressEnter()
  },
  {
    debounce: 500,
  },
)

const onSelectOption = (column: ColumnType) => {
  isPickerFromAt = false
  search.value.field = column.id as string
  search.value.allFieldsPicked = column.id === ALL_FIELDS_SEARCH_FIELD
  search.value.planLimitFallback = false
  isDropdownOpen.value = false

  if (search.value.query?.length) {
    onPressEnter()
  }

  nextTick(() => {
    globalSearchRef.value?.focus()
  })
}

// Top bar: a picked field shows as a chip; ✕ goes back to all fields where that is available.
const isFieldChipVisible = computed(() => !!props.topbar && !isAllFieldsSelected.value && !!displayColumn.value)

const levelFieldLabel = computed(() => `${activeLevelTitle.value} › ${displayColumnLabel.value ?? ''}`)

function onSelectLevel(levelId: string) {
  if (!listViewStore || listViewStore.selectedLevel.value?.id === levelId) return
  isSearchLevelSwitch = true
  listViewStore.setSelectedLevel(levelId)
}

// The tag is outside the picker's trigger: while the picker is open, ant would take a press on it as an outside
// click and close the picker before the click toggles it. Otherwise the press goes on, to close other menus.
function onLevelTagPointerDown(e: Event) {
  if (e.type === 'mousedown') e.preventDefault()
  if (isDropdownOpen.value) e.stopPropagation()
}

function clearFieldPick() {
  onSelectOption(allFieldsOption.value)
}

// In an empty top-bar box, "@" opens the field picker and Backspace removes the field chip.
function onSearchKeydown(e: KeyboardEvent) {
  if (!props.topbar || search.value.query) return
  if (e.key === '@') {
    e.preventDefault()
    isPickerFromAt = true
    isDropdownOpen.value = true
  } else if (e.key === 'Backspace' && isFieldChipVisible.value && isAllFieldsSearchAvailable.value) {
    e.preventDefault()
    clearFieldPick()
  }
}

// Opened by "@" and closed without a pick (Escape, outside click): the "@" was meant as text, so it goes
// into the box and a search that starts with "@" can still be typed.
watch(isDropdownOpen, (isOpen) => {
  if (isOpen || !isPickerFromAt) return
  isPickerFromAt = false
  if (search.value.query) return
  search.value.query = '@'
  nextTick(() => globalSearchRef.value?.focus())
})

// Closing the picker from the box goes back to typing.
function toggleFieldPicker() {
  isDropdownOpen.value = !isDropdownOpen.value
  if (!isDropdownOpen.value) nextTick(() => globalSearchRef.value?.focus())
}

const handleShowSearchInput = () => {
  if (!search.value.query && lastClosedQuery.value) {
    search.value.query = lastClosedQuery.value
  }
  lastClosedQuery.value = ''
  showSearchBox.value = true
  // The input is focused below; don't flash the shortcut hint until then.
  isSearchInputFocused.value = true

  setTimeout(
    () => {
      nextTick(() => {
        if (isSearchButtonVisible.value) return

        globalSearchRef.value?.focus()
        globalSearchRef.value?.select()
      })
    },
    props.topbar ? 0 : 300,
  )
}

const handleEscapeKey = (e: KeyboardEvent) => {
  if (isDropdownOpen.value) return

  // Outside the box, the first Escape belongs to an in-progress cell edit. The top-bar box stays open,
  // so there it clears only from inside the box: closing a record or leaving a cell keeps the search.
  const isFromSearchBox = !!globalSearchWrapperRef.value?.contains(e.target as Node)
  if (!isFromSearchBox && (gridEditEnabled.value || props.topbar)) return

  if (search.value.query) lastClosedQuery.value = search.value.query
  search.value.query = ''
  showSearchBox.value = false
  if (props.topbar && isFromSearchBox) globalSearchRef.value?.blur()
}

// Inline boxes (mobile has no Escape key): an empty search box closes on an outside tap.
onClickOutside(globalSearchWrapperRef, (e) => {
  if (!isInlineBox.value || !showSearchBox.value || search.value.query || isDropdownOpen.value) return

  if ((e.target as HTMLElement)?.closest?.('.nc-dropdown-toolbar-search, .nc-dropdown-toolbar-search-field-option')) return

  showSearchBox.value = false
})

// Re-align the search dropdown when the toolbar width changes. Opening/resizing the
// expanded-form, extension or action side panels shrinks the view (and the toolbar
// inside it), which moves the dropdown's anchor. Ant does not re-align a teleported
// popup on a position-only shift of its trigger, so the open dropdown would otherwise
// stay put and overlap the side panel. Bumping `realignTick` makes WrapperDropdown
// nudge the popup's `align` prop, which forces ant to re-align to the moved trigger.
useResizeObserver(toolbarElRef, () => {
  if (isSearchButtonVisible.value) return

  realignTick.value++
})

onMounted(() => {
  toolbarElRef.value = globalSearchWrapperRef.value?.closest('.nc-table-toolbar') ?? null
  spacerElRef.value = (globalSearchWrapperRef.value?.previousElementSibling as HTMLElement) ?? null

  if (search.value.query && !showSearchBox.value && !shouldCollapseSearch.value) {
    showSearchBox.value = true
  }
})

// on filter param changes reload the data
watch(
  () => route.value?.query?.where,
  () => {
    eventBus.emit(SmartsheetStoreEvents.DATA_RELOAD)
  },
)

// A linked-records block scrolled out of view leaves the shortcut to a visible one.
function isOutsideViewport() {
  const rect = globalSearchWrapperRef.value?.getBoundingClientRect()
  // display: none (collapsed group, condition-hidden field) has a zero rect
  return !!rect && ((!rect.width && !rect.height) || rect.bottom < 0 || rect.top > window.innerHeight)
}

useEventListener('keydown', (e: KeyboardEvent) => {
  // Skip if event originated inside the smart text panel (it has its own search)
  if ((e.target as HTMLElement)?.closest?.('.nc-smart-text-panel')) return

  if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
    // Another search box (an earlier linked-records block) already took it.
    if (e.defaultPrevented) return
    // An open record or expanded long text is DOM, not canvas: leave Ctrl/Cmd+F to the browser's find
    if (isExpandedFormOpenExist() || isExpandedCellInputExist()) return
    // A modal is open over this search (modalInert plugin made it inert): the browser's find searches the modal
    if (globalSearchWrapperRef.value?.closest('[inert]')) return
    // Interface record sheet: only a search inside the sheet (LTAR viz) keeps the shortcut
    const recordSheet = document.querySelector('.nc-interface-record-form-sheet-layer')
    if (recordSheet && !recordSheet.contains(globalSearchWrapperRef.value ?? null)) return
    if (props.inline && isOutsideViewport()) return

    e.preventDefault()
    handleShowSearchInput()
  } else if (e.key === 'Escape') {
    handleEscapeKey(e)
  }
})

watch(
  isSearchButtonVisible,
  (newVal) => {
    isSearchExpanded.value = !newVal

    if (newVal) return

    isDropdownOpen.value = false
  },
  {
    immediate: true,
  },
)

useSearchCommands({
  view: activeView,
  isPublic,
  tableTitle: computed(() => meta.value?.title),
  showSearch: handleShowSearchInput,
  setQuery: (query) => {
    search.value.query = query
  },
})
</script>

<template>
  <div
    ref="globalSearchWrapperRef"
    class="nc-global-search-wrapper relative"
    :class="{ 'min-w-0': props.inline, 'w-full min-w-0': props.topbar }"
  >
    <NcTooltip v-if="isSearchButtonVisible" placement="bottom">
      <template #title>
        <div class="flex items-center gap-2">
          <span v-if="isSearchErrorVisible">{{ searchErrorMessage }}</span>
          <span v-else>{{ search.query ? `${searchPlaceholder}: ${search.query}` : $t('placeholder.searchRecords') }}</span>
          <span class="nc-search-shortcut-tooltip">{{ searchShortcutLabel }}</span>
        </div>
      </template>
      <NcButton
        size="small"
        type="text"
        class="nc-toolbar-btn !rounded-lg !h-7 !px-1.5 relative"
        data-testid="nc-global-search-show-input"
        :aria-label="$t('placeholder.searchRecords')"
        @click="handleShowSearchInput"
      >
        <GeneralIcon icon="search" class="h-4 w-4 text-nc-content-gray-subtle group-hover:text-nc-content-gray-extreme" />
        <span
          v-if="search.query"
          class="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full"
          :class="isSearchErrorVisible ? 'bg-nc-content-red-medium' : 'bg-nc-fill-primary'"
          data-testid="nc-global-search-active-indicator"
        />
      </NcButton>
    </NcTooltip>
    <LazySmartsheetToolbarSearchDataWrapperDropdown
      v-else
      :visible="true"
      :inline="props.inline || props.topbar"
      :realign-tick="realignTick"
    >
      <div
        class="overflow-hidden"
        :class="{
          'border-1 rounded-lg border-nc-border-gray-medium focus-within:border-primary focus-within:shadow-selected':
            isInlineBox,
        }"
      >
        <div class="flex flex-row relative" :class="props.inline && !isMobileMode ? 'h-6' : 'h-8'">
          <div class="flex items-center pl-2" :class="{ 'pr-2': props.topbar }">
            <div
              v-if="isSearchBusy"
              class="h-3.5 w-3.5 flex items-center justify-center text-nc-content-brand"
              role="status"
              :aria-label="$t('general.loading')"
              data-testid="nc-search-loading"
            >
              <GeneralLoader :size="14" />
            </div>
            <GeneralIcon v-else icon="search" class="h-3.5 w-3.5 text-nc-content-gray-muted" />
          </div>
          <NcDropdown
            v-if="!props.topbar"
            v-model:visible="isDropdownOpen"
            :trigger="['click']"
            overlay-class-name="nc-dropdown-toolbar-search-field-option"
          >
            <div class="flex items-center group px-2 cursor-pointer" @mousedown.prevent @click="toggleFieldPicker">
              <div class="h-5 flex items-center gap-1 px-1 rounded-md text-nc-content-brand bg-nc-bg-brand-inverted select-none">
                <template v-if="!isFieldListCompact">
                  <GeneralIcon v-if="isAllFieldsSelected" icon="fields" class="!w-3.5 !h-3.5 flex-none" />
                  <SmartsheetHeaderIcon v-else :column="displayColumn" class="!w-3.5 !h-3.5 !mx-0" />
                </template>
                <SmartsheetToolbarSearchDataLevelFieldTag
                  v-if="isNestedList"
                  :level="activeLevelTitle"
                  :field="displayColumnLabel ?? ''"
                  :label="levelFieldLabel"
                  :tooltip-disabled="isDropdownOpen"
                  class="text-bodySm"
                  :class="isMobileMode ? 'max-w-[120px]' : 'max-w-[112px]'"
                />
                <div v-else-if="!isMobileMode" class="w-16 text-bodyDefaultSm font-medium truncate">
                  {{ displayColumnLabel ?? '' }}
                </div>

                <div class="flex items-center justify-center px-1">
                  <GeneralIcon
                    icon="chevronDown"
                    class="!text-current flex-none transform transition-transform duration-25 w-3.5 h-3.5"
                    :class="{ '!rotate-180': isDropdownOpen }"
                  />
                </div>
              </div>
            </div>
            <template #overlay>
              <div :class="{ 'w-80 max-w-[calc(100vw-24px)]': isNestedList }">
                <!-- Outside the keyed list, so a level switch doesn't remount it (its tooltip would show again). -->
                <div v-if="isNestedList" class="px-2 pt-2 pb-1" @click.stop>
                  <SmartsheetToolbarSearchDataLevelSwitch
                    :levels="levelOptions"
                    :selected-id="activeLevelId"
                    @select="onSelectLevel"
                  />
                </div>
                <!-- Keyed by level: a remount resets the highlighted row to the new level's selected field. -->
                <SmartsheetToolbarFieldListWithSearch
                  :key="activeLevelId"
                  :is-parent-open="isDropdownOpen"
                  :selected-option-id="search.field"
                  show-selected-option
                  :options="fieldOptions"
                  :input-bordered="false"
                  :search-input-placeholder="fieldSearchPlaceholder"
                  :fit-search-placeholder="isNestedList"
                  toolbar-menu="globalSearch"
                  :class="{ '!w-full !pt-1': isNestedList }"
                  @selected="onSelectOption"
                />
              </div>
            </template>
          </NcDropdown>
          <div
            v-if="isNestedList && props.topbar"
            class="flex-none flex items-center pr-2 cursor-pointer"
            data-testid="nc-search-level-field-tag"
            @mousedown="onLevelTagPointerDown"
            @touchstart="onLevelTagPointerDown"
            @click="toggleFieldPicker"
          >
            <SmartsheetToolbarSearchDataLevelFieldTag
              :level="activeLevelTitle"
              :field="displayColumnLabel ?? ''"
              :label="levelFieldLabel"
              :tooltip-disabled="isDropdownOpen"
              class="h-5 px-1.5 rounded-md text-bodySm text-nc-content-brand bg-nc-bg-brand-inverted max-w-[112px]"
            />
          </div>
          <div v-else-if="isFieldChipVisible" class="flex-none flex items-center pr-2">
            <span
              class="h-5 flex items-center gap-0.5 pl-1.5 pr-0.5 rounded-md text-bodySm text-nc-content-brand bg-nc-bg-brand-inverted select-none"
              data-testid="nc-search-field-chip"
            >
              <NcTooltip show-on-truncate-only class="max-w-24 truncate">
                <template #title>{{ $t('labels.searchInField', { field: displayColumn?.title ?? '' }) }}</template>
                {{ $t('labels.searchInField', { field: displayColumn?.title ?? '' }) }}
              </NcTooltip>
              <NcButton
                v-if="isAllFieldsSearchAvailable"
                size="xxsmall"
                type="text"
                class="!h-4 !w-4 !min-w-4 !p-0 !text-current"
                :aria-label="$t('placeholder.searchAllFields')"
                data-testid="nc-search-field-chip-clear"
                @mousedown.prevent
                @click="clearFieldPick"
              >
                <GeneralIcon icon="close" class="h-3 w-3" />
              </NcButton>
            </span>
          </div>

          <form class="p-0 flex-1 flex" @submit.prevent>
            <NcInput
              v-if="search.query || showSearchBox || props.topbar"
              ref="globalSearchRef"
              v-model:value="search.query"
              :inputmode="searchInputMode"
              name="globalSearchQuery"
              size="small"
              class="!text-bodyDefaultSm flex-1 h-full nc-view-search-data !pl-0"
              :class="props.topbar ? 'min-w-0' : isSearchResultVisible ? 'md:!w-28' : 'md:!w-40'"
              :placeholder="searchPlaceholder"
              :bordered="false"
              autocomplete="off"
              data-testid="search-data-input"
              @press-enter="onSearchEnter"
              @keydown="onSearchKeydown"
              @focus="isSearchInputFocused = true"
              @blur="isSearchInputFocused = false"
            >
            </NcInput>
          </form>
          <div
            v-if="isShortcutHintVisible"
            class="nc-search-shortcut-hint flex-none flex items-center pr-2"
            data-testid="nc-search-shortcut-hint"
          >
            <span class="nc-search-shortcut-chip">{{ searchShortcutLabel }}</span>
          </div>
          <div
            v-else-if="!isValidSearchQuery || isSearchErrorVisible || (isSearchResultVisible && !isSearchCountStale)"
            class="nc-search-result flex-none flex items-center gap-0.5 my-1.5 pl-1.5 pr-1 border-l-1 border-nc-border-gray-medium"
            data-testid="nc-search-result"
          >
            <NcTooltip
              v-if="!isValidSearchQuery"
              :title="$t('msg.error.invalidSearchQuery')"
              placement="topRight"
              class="flex px-1"
            >
              <GeneralIcon icon="ncInfo" class="flex-none h-3.5 w-3.5 text-nc-content-red-medium" />
            </NcTooltip>
            <template v-else-if="isSearchErrorVisible">
              <NcTooltip :title="searchErrorMessage" placement="topRight" class="flex px-1">
                <GeneralIcon
                  icon="ncInfo"
                  class="flex-none h-3.5 w-3.5 text-nc-content-red-medium"
                  data-testid="nc-search-error"
                />
              </NcTooltip>
              <NcTooltip v-if="searchError === 'timeout'" :title="`${$t('general.retry')} (Enter)`" placement="bottom">
                <NcButton size="xxsmall" type="text" data-testid="nc-search-retry" @mousedown.prevent @click="onPressEnter">
                  <GeneralIcon icon="reload" class="h-3.5 w-3.5" />
                </NcButton>
              </NcTooltip>
            </template>
            <template v-else>
              <SmartsheetToolbarSearchDataAllFieldsState
                v-if="isEeUI"
                :all-fields="isAllFieldsSelected"
                :plan-limit-fallback="!!search.planLimitFallback"
              />
              <NcTooltip placement="bottom" class="flex">
                <template #title>
                  {{ searchCountTooltip }}
                  <template v-if="isSearchCountCapped">
                    <br />
                    {{ $t('msg.info.searchNavigationCapped', { cap: SEARCH_COUNT_CAP.toLocaleString() }) }}
                  </template>
                </template>
                <span
                  class="px-1 text-bodySm whitespace-nowrap tabular-nums text-nc-content-gray-muted"
                  data-testid="nc-search-count"
                >
                  <template v-if="isSearchCountStale" />
                  <template v-else-if="!totalRowsWithSearchQuery">{{ $t('labels.noResults') }}</template>
                  <span v-else-if="searchPositionLabel" class="text-nc-content-gray font-semibold">{{
                    searchPositionLabel
                  }}</span>
                  <i18n-t v-else keypath="title.matchCount" :plural="totalRowsWithSearchQuery" tag="span">
                    <template #count>
                      <span :class="{ 'text-nc-content-gray font-semibold': totalRowsWithSearchQuery }">{{
                        searchCountLabel
                      }}</span>
                    </template>
                  </i18n-t>
                </span>
              </NcTooltip>
              <div
                v-if="isSearchNavigationVisible"
                class="nc-search-navigation flex items-center"
                data-testid="nc-search-navigation"
              >
                <NcTooltip :title="`${$t('labels.previous')} (Shift + Enter)`" placement="bottom">
                  <NcButton
                    size="xxsmall"
                    type="text"
                    data-testid="nc-search-navigation-previous"
                    @mousedown.prevent
                    @click="navigateSearch(-1)"
                  >
                    <GeneralIcon icon="arrowUp" class="h-3.5 w-3.5" />
                  </NcButton>
                </NcTooltip>
                <NcTooltip :title="`${$t('general.next')} (Enter)`" placement="bottom">
                  <NcButton
                    size="xxsmall"
                    type="text"
                    data-testid="nc-search-navigation-next"
                    @mousedown.prevent
                    @click="navigateSearch(1)"
                  >
                    <GeneralIcon icon="arrowDown" class="h-3.5 w-3.5" />
                  </NcButton>
                </NcTooltip>
              </div>
            </template>
          </div>
          <NcDropdown
            v-if="props.topbar && !isShortcutHintVisible"
            v-model:visible="isDropdownOpen"
            :trigger="['click']"
            placement="bottomRight"
            overlay-class-name="nc-dropdown-toolbar-search-field-option"
          >
            <div class="flex-none flex items-center pr-1">
              <NcTooltip :title="`${$t('labels.chooseSearchField')} (@)`" placement="bottom" :disabled="isDropdownOpen">
                <NcButton
                  size="xxsmall"
                  type="text"
                  class="!h-6 !w-6 !min-w-6 !px-0 !bg-nc-bg-gray-light"
                  :aria-label="$t('labels.chooseSearchField')"
                  :aria-expanded="isDropdownOpen"
                  data-testid="nc-search-field-picker-btn"
                  @mousedown.prevent
                >
                  <GeneralIcon icon="ncFilter" class="h-3.5 w-3.5 text-nc-content-gray" />
                </NcButton>
              </NcTooltip>
            </div>
            <template #overlay>
              <div :class="{ 'w-80 max-w-[calc(100vw-24px)]': isNestedList }">
                <!-- Outside the keyed list, so a level switch doesn't remount it (its tooltip would show again). -->
                <div v-if="isNestedList" class="px-2 pt-2 pb-1" @click.stop>
                  <SmartsheetToolbarSearchDataLevelSwitch
                    :levels="levelOptions"
                    :selected-id="activeLevelId"
                    @select="onSelectLevel"
                  />
                </div>
                <!-- Keyed by level: a remount resets the highlighted row to the new level's selected field. -->
                <SmartsheetToolbarFieldListWithSearch
                  :key="activeLevelId"
                  :is-parent-open="isDropdownOpen"
                  :selected-option-id="search.field"
                  show-selected-option
                  :options="columns"
                  :input-bordered="false"
                  :search-input-placeholder="fieldSearchPlaceholder"
                  :fit-search-placeholder="isNestedList"
                  toolbar-menu="globalSearch"
                  :class="{ '!w-full !pt-1': isNestedList }"
                  @selected="onSelectOption"
                />
              </div>
            </template>
          </NcDropdown>
        </div>
      </div>
    </LazySmartsheetToolbarSearchDataWrapperDropdown>
  </div>
</template>

<style lang="scss" scoped>
:deep(input::placeholder) {
  @apply !text-nc-content-gray-muted;
  line-height: 0.8rem !important;
  font-size: 12px !important;
}

/* a narrow top bar box has no room for both the placeholder and the shortcut */
@container (max-width: 150px) {
  .nc-search-shortcut-hint {
    display: none;
  }
}

.nc-search-shortcut-chip {
  @apply px-1.5 rounded text-bodySm text-nc-content-gray-muted bg-nc-bg-gray-extralight border-1 border-nc-border-gray-medium;
}

.nc-search-shortcut-tooltip {
  @apply px-1.5 rounded text-bodySm bg-white/15;
}
</style>
