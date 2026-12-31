<script lang="ts" setup>
import { computed, nextTick, onMounted, onUpdated, ref, shallowRef, toRefs, useAttrs, useSlots, watch } from 'vue'
import type { Ref } from 'vue'
import { until, useDebounceFn, useElementSize, useResizeObserver, useVModel, useVirtualList } from '@vueuse/core'
import { ncIsObject } from 'nocodb-sdk'
import GeneralIcon from '../lib/Icon.vue'
import GeneralLoader from '../../general/Loader.vue'
import NcDivider from '../Divider.vue'
import NcEmpty from '../Empty.vue'
import NcInput from '../Input.vue'
import NcListItem from '../List/Item.vue'
import { ncDelay, searchCompare } from '../lib/common'
import { forcedNextTick } from '../lib/dom'
import { getNcListRowSize, getNextEnabledListIndex, getScrollTopToReveal, useIsPhoneWidth } from '../lib/listUtils'
import type {
  MultiSelectRawValueType,
  NcListItemType,
  NcListProps,
  NcListSearchBasisOptionType,
  RawValueType,
} from '../lib/types'

// Imported by path, not '#imports': the SFC compiler has to resolve the type to
// generate runtime props and cannot follow Nuxt's virtual module.

interface Emits {
  (e: 'update:value', value: RawValueType): void
  (e: 'update:open', open: boolean): void
  (e: 'change', option: NcListItemType): void
  (e: 'escape', event: KeyboardEvent): void
  (e: 'searchChange', query: string): void
}

const props = withDefaults(defineProps<NcListProps>(), {
  list: () => [] as NcListItemType[],
  open: false,
  closeOnSelect: true,
  searchInputPlaceholder: 'Search',
  showSearchAlways: false,
  showSelectedOption: true,
  optionValueKey: 'value',
  optionLabelKey: 'label',
  variant: 'default',
  isMultiSelect: false,
  minItemsForSearch: 4,
  isLoading: false,
  serverSearch: false,
  searchDebounce: 300,
  listWrapperClassName: '',
  containerClassName: '',
  wrapperClassName: '',
  itemClassName: '',
  groupHeaderClassName: '',
  itemTooltipPlacement: 'right',
  isLocked: false,
  hideTopDivider: false,
  stopPropagationOnItemClick: false,
  searchBasisOptions: () => [] as NcListSearchBasisOptionType[],
  theme: 'default',
  groupOrder: () => [] as string[],
  focusSearchOnOpen: true,
})

const emits = defineEmits<Emits>()

const vModel = useVModel(props, 'value', emits, {
  defaultValue: props.isMultiSelect ? ([] as MultiSelectRawValueType) : undefined,
})

const vOpen = useVModel(props, 'open', emits)

const { optionValueKey, optionLabelKey } = props

const { closeOnSelect, showSelectedOption, containerClassName, itemClassName, groupHeaderClassName, focusSearchOnOpen } =
  toRefs(props)

const isPhone = useIsPhoneWidth()

const rowSize = computed(() => getNcListRowSize(props, isPhone.value))

// Ends mid-row, so a longer list visibly continues
const listMaxHeight = computed(() => {
  const pitch = rowSize.value.height + rowSize.value.gap

  return `${(Math.round(247 / pitch - 0.5) + 0.5) * pitch}px`
})

const slots = useSlots()

const attrs = useAttrs()

const itemSlots = computed(() =>
  (
    [
      'listItemGroupHeader',
      'listItem',
      'listItemExtraLeft',
      'listItemContent',
      'listItemExtraRight',
      'listItemSelectedIcon',
    ] as const
  ).filter((name) => slots[name]),
)

const listRef = ref<HTMLDivElement>()

const searchQuery = ref('')

const searchBasisInfoMap = ref<Record<string, string>>({})

const inputRef = ref()

// The native input, for fitting the placeholder: set from the DOM once the list renders it.
const searchInputEl = ref<HTMLInputElement>()

const { width: searchInputWidth } = useElementSize(searchInputEl)

const activeOptionIndex = ref(-1)

const showHoverEffectOnSelectedOption = ref(true)

const isSearchEnabled = computed(
  () =>
    props.showSearchAlways ||
    slots.headerExtraLeft ||
    slots.headerExtraRight ||
    (props.list?.length ?? 0) > props.minItemsForSearch,
)

let measureCtx: CanvasRenderingContext2D | null | undefined

const getMeasureCtx = () => (measureCtx ??= document.createElement('canvas').getContext('2d'))

const visibleSearchPlaceholder = computed(() => {
  const text = props.searchInputPlaceholder
  const input = searchInputEl.value
  if (!props.fitSearchPlaceholder || !text || !input || !searchInputWidth.value) return text

  const ctx = getMeasureCtx()
  if (!ctx) return text

  const style = getComputedStyle(input, '::placeholder')
  ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`

  return fitTextToWidth(ctx, text, searchInputWidth.value)
})

const keyDown = ref(false)

const getGroupHeader = (group: string): NcListItemType => ({
  ncGroupHeaderLabel: group,
  ncGroupHeader: true,
  label: group,
  value: group,
})

const listGroups = computed(() => {
  return (props.list ?? [])
    .reduce((acc, item) => {
      if (item.ncGroupHeaderLabel && !acc.includes(item.ncGroupHeaderLabel)) {
        acc.push(item.ncGroupHeaderLabel)
      }

      return acc
    }, [] as string[])
    .sort((a, b) => {
      // If group order is provided, then we can use it to sort the groups
      if (props.groupOrder?.length) {
        return props.groupOrder.indexOf(a) - props.groupOrder.indexOf(b)
      }

      // If no group order is provided, then we can use the default locale compare to sort the groups
      return a.localeCompare(b)
    })
})

/**
 * Default filter function that checks if the item matches the search query.
 * If a custom filter function is provided via props.filterOption, it will be used instead of the default filtering logic.
 *
 * @returns {boolean} - True if the item matches the search query, false otherwise
 */
const defaultFilter = (item: NcListItemType, i: number, _array: NcListItemType[], query: string) => {
  if (props?.filterOption) {
    return props.filterOption(query, item, i)
  }

  return searchCompare(item[optionLabelKey], query)
}

const applyFilterOnList = (listToFilter: NcListItemType[], query: string) => {
  // The server already answered this query — filtering again would drop rows it
  // matched on something other than the label.
  if (props.serverSearch) return listToFilter

  return listToFilter.filter((item, i, array) => {
    // Step 1: apply default filter
    if (defaultFilter(item, i, array, query)) return true

    // Step 2: apply search basis options
    for (const basisOption of props.searchBasisOptions) {
      if (!basisOption.filterCallback(query, item, i)) continue

      searchBasisInfoMap.value[item[optionValueKey]] = basisOption.searchBasisInfo ?? ''

      return true
    }

    return false
  })
}

/**
 * Computed property that filters the list of options based on the search query.
 *
 * @returns Filtered list of options
 */
const list = computed(() => {
  const query = searchQuery.value.toLowerCase()

  searchBasisInfoMap.value = {}

  /**
   * If the list has no groups, we can use default method to filter the list
   */
  if (!listGroups.value.length) {
    // If no query, return all items
    if (!query) return props.list ?? []

    return applyFilterOnList(props.list ?? [], query)
  }

  /**
   * If list has groups, then we have to append the group label items in the list and sort & filter accordingly
   * We have to filter list first and then group, if group list is empty, then don't add that group label item in the list
   */
  const filteredList = applyFilterOnList(props.list ?? [], query)

  const listWithGroups = listGroups.value.reduce((acc, group) => {
    const groupList = filteredList.filter((item) => item.ncGroupHeaderLabel === group)

    // If group list is empty, then don't add that group label item in the list
    if (!groupList.length) return acc

    // Push group label item in the list first
    acc.push(getGroupHeader(group))

    // Push group list items in the list
    acc.push(...groupList)

    return acc
  }, [] as NcListItemType[])

  return listWithGroups
})

/** With a footer the rows scroll right up to its divider, so no empty strip shows under a cut row */
const isScrolledToFooter = computed(() => !!slots.listFooter && list.value.length > 0)

const listWithoutGroupHeaders = computed(() => {
  return list.value.filter((item) => !item.ncGroupHeader)
})

/** Distance to the next row, for the rows that differ from the expected height, e.g. a description that wraps */
const measuredPitches = shallowRef(new Map<string, number>())

const getRowKey = (option: NcListItemType) =>
  option.ncGroupHeader ? `group:${option.ncGroupHeaderLabel}` : `row:${option[optionValueKey]}`

const getExpectedPitch = (option: NcListItemType) =>
  (option.ncGroupHeader ? rowSize.value.headerHeight : rowSize.value.height) + rowSize.value.gap

/** Top of every row, and the end of the last one */
const rowOffsets = computed(() => {
  const offsets = [0]

  for (const option of list.value) {
    offsets.push(offsets[offsets.length - 1]! + (measuredPitches.value.get(getRowKey(option)) ?? getExpectedPitch(option)))
  }

  return offsets
})

const getRowOffset = (index: number) => rowOffsets.value[Math.min(index, list.value.length)] ?? 0

const { list: virtualList, containerProps } = useVirtualList(list, {
  itemHeight: (index) => getRowOffset(index + 1) - getRowOffset(index),
  // Enough rows to fill the list on its first draw, so it opens at full height
  overscan: 10,
})

const containerRef = containerProps.ref as Ref<HTMLElement | null>

const rowsRef = ref<HTMLDivElement>()

/** Stands in for the rows that are not drawn. Padding, as callers set the height to auto. */
const rowsSpacer = computed(() => {
  const start = virtualList.value[0]?.index ?? 0

  return {
    marginTop: `${getRowOffset(start)}px`,
    paddingBottom: `${getRowOffset(list.value.length) - getRowOffset(start + virtualList.value.length)}px`,
  }
})

const measureRows = () => {
  const rows = Array.from(rowsRef.value?.children ?? []) as HTMLElement[]
  if (!rows[0]?.offsetHeight) return

  let next: Map<string, number> | undefined

  virtualList.value.forEach(({ data: option }, i) => {
    const row = rows[i]
    if (!row) return

    const key = getRowKey(option)
    const pitch = rows[i + 1] ? rows[i + 1]!.offsetTop - row.offsetTop : row.offsetHeight + rowSize.value.gap
    if (pitch === (measuredPitches.value.get(key) ?? getExpectedPitch(option))) return

    next ??= new Map(measuredPitches.value)
    next.set(key, pitch)
  })

  if (next) measuredPitches.value = next
}

// Only a list as wide as its content can change width while it scrolls or is searched
const isAutoWidth = computed(() => /(?:^|\s)!?w-(?:auto|max)(?:\s|$)/.test(String(attrs.class ?? '')))

const labelWidths = new Map<string, number>()

const getLabelWidth = (option: NcListItemType) => {
  const label = String(option[optionLabelKey] ?? '')

  let width = labelWidths.get(label)

  if (width === undefined) {
    const ctx = getMeasureCtx()
    if (ctx) ctx.font = `13px ${getComputedStyle(document.body).fontFamily}`

    width = ctx?.measureText(label).width ?? label.length
    labelWidths.set(label, width)
  }

  return width
}

/** The rows that can be the widest: all of a short list, else the ones with the longest labels */
const widestRows = computed(() => {
  if (!isAutoWidth.value) return []

  const options = props.list ?? []
  const candidates =
    options.length <= 20
      ? [...options]
      : [...options]
          .sort((a, b) => getLabelWidth(b) - getLabelWidth(a))
          .slice(0, 5)
          .concat(props.isMultiSelect ? [] : options.filter((o) => compareVModel(o[optionValueKey])).slice(0, 1))

  return candidates.concat(listGroups.value.map(getGroupHeader))
})

const widestKey = computed(() =>
  widestRows.value.map((o) => `${getRowKey(o)}:${o[optionLabelKey]}:${!props.isMultiSelect && isRowSelected(o)}`).join('|'),
)

const widest = ref<{ key: string; width: number }>()

const isSizing = computed(() => !!widestRows.value.length && widest.value?.key !== widestKey.value)

const sizerRef = ref<HTMLDivElement>()

const measureWidest = () => {
  const container = containerRef.value
  if (!isSizing.value || !sizerRef.value?.offsetWidth || !container?.offsetWidth) return

  const { paddingLeft, paddingRight } = getComputedStyle(container)
  const scrollbar = container.offsetWidth - container.clientWidth

  widest.value = {
    key: widestKey.value,
    width: Math.ceil(sizerRef.value.offsetWidth + parseFloat(paddingLeft) + parseFloat(paddingRight) + scrollbar) + 1,
  }
}

const measure = () => {
  measureWidest()
  measureRows()
}

onMounted(measure)

onUpdated(measure)

// A popup can be drawn hidden first, and a new width can wrap rows differently
useResizeObserver(listRef, measure)

/**
 * Compares the given value with the current vModel value.
 * If the component is in multi-select mode, it checks if the value is included in the vModel array.
 * Otherwise, it performs a direct equality check.
 *
 * @param value - The value to compare with the vModel value.
 * @returns {boolean} - True if the value matches the vModel value, false otherwise.
 */
function compareVModel(value: string | number, isGroupHeader = false): boolean {
  if (isGroupHeader) return false

  if (props.isMultiSelect) {
    return getSelectedValues().includes(value)
  }

  return vModel.value === value
}

function getSelectedValues() {
  return (vModel.value ?? []) as MultiSelectRawValueType
}

function isRowSelected(option: NcListItemType) {
  return compareVModel(option[optionValueKey], option.ncGroupHeader)
}

/**
 * Resets the hover effect on the selected option
 * @param clearActiveOption - Whether to clear the active option index
 */
const handleResetHoverEffect = (clearActiveOption = false, newActiveIndex?: number) => {
  if ((clearActiveOption && keyDown.value) || (clearActiveOption && activeOptionIndex.value === newActiveIndex)) {
    return
  }

  if (clearActiveOption && showHoverEffectOnSelectedOption.value) {
    activeOptionIndex.value = -1
  }

  if (newActiveIndex !== undefined) {
    activeOptionIndex.value = newActiveIndex
  }

  if (!showHoverEffectOnSelectedOption.value) return

  showHoverEffectOnSelectedOption.value = false
}

/** Only one row looks hovered: the list's highlight goes when the pointer moves down into the footer */
function handleLeaveRows(e: MouseEvent) {
  if (!slots.listFooter || keyDown.value) return

  if (e.clientY >= (e.currentTarget as HTMLElement).getBoundingClientRect().bottom - 1) activeOptionIndex.value = -1
}

/**
 * Handles the selection of an option from the list
 *
 * @param option - The selected list item
 *
 * This function is responsible for handling the selection of an option from the list.
 * It updates the model value, emits a change event, and optionally closes the dropdown.
 */
const handleSelectOption = (option: NcListItemType, index?: number, e?: MouseEvent | KeyboardEvent) => {
  if (e && props.stopPropagationOnItemClick) {
    e.stopPropagation()
  }

  if (props.isLocked) return
  if (!ncIsObject(option) || !(optionValueKey in option) || option.ncItemDisabled || option.ncGroupHeader) return
  if (index !== undefined) {
    activeOptionIndex.value = index
  }

  if (props.isMultiSelect) {
    if (getSelectedValues().includes(option?.[optionValueKey])) {
      vModel.value = getSelectedValues().filter((op) => op !== option?.[optionValueKey])
    } else {
      vModel.value = [...getSelectedValues(), option?.[optionValueKey]]
    }
  } else {
    vModel.value = option[optionValueKey] as RawValueType
  }

  emits('change', option)
  if (closeOnSelect.value) {
    vOpen.value = false
  }
}

/** Scrolls the active option into view, by no more than needed */
const handleAutoScrollOption = () => {
  const container = containerRef.value
  const index = activeOptionIndex.value
  if (!container || index < 0) return

  // Keyboard can't reach a group header, so it comes into view with the group's first row
  const top = getRowOffset(list.value[index - 1]?.ncGroupHeader ? index - 1 : index)

  container.scrollTop = getScrollTopToReveal(container, { top, bottom: getRowOffset(index + 1) - rowSize.value.gap })
}

/** The list can still be hidden or not drawn when it opens, so retry for a few frames */
const scrollToActiveWhenVisible = (attempts = 20) => {
  if (!vOpen.value) return

  if (!containerRef.value?.clientHeight) {
    if (attempts > 0) requestAnimationFrame(() => scrollToActiveWhenVisible(attempts - 1))
    return
  }

  handleAutoScrollOption()
  // Once more when the rows around it are drawn and measured
  requestAnimationFrame(handleAutoScrollOption)
}

const onArrowDown = () => {
  keyDown.value = true
  handleResetHoverEffect()

  activeOptionIndex.value = getNextEnabledListIndex(list.value, activeOptionIndex.value)
  handleAutoScrollOption()

  ncDelay(100).then(() => {
    keyDown.value = false
  })
}

const onArrowUp = () => {
  keyDown.value = true
  handleResetHoverEffect()

  activeOptionIndex.value = getNextEnabledListIndex(list.value, activeOptionIndex.value, false)
  handleAutoScrollOption()

  ncDelay(100).then(() => {
    keyDown.value = false
  })
}

const handleKeydownEnter = (event: KeyboardEvent) => {
  event.preventDefault()
  event.stopPropagation()

  // Nothing highlighted (or the highlight fell off a narrowed list): Enter picks the first match.
  const option =
    list.value[activeOptionIndex.value] ??
    (searchQuery.value ? list.value.find((o) => !o.ncItemDisabled && !o.ncGroupHeader) : undefined)

  if (option) handleSelectOption(option)
}

/**
 * A dropdown's first open mounts its overlay hidden until it is aligned, and
 * focus() on a hidden input is a no-op — retry for a few frames.
 */
const focusInputWhenVisible = (attempts = 20) => {
  const input = inputRef.value?.input as HTMLInputElement | undefined

  if (!vOpen.value || !input) return

  if (!input.getClientRects().length) {
    if (attempts > 0) requestAnimationFrame(() => focusInputWhenVisible(attempts - 1))
    return
  }

  // preventScroll: the overlay may still be at its pre-align position,
  // overflowing the viewport — focusing it would scroll the page there
  // and back as soon as the trigger re-aligns.
  inputRef.value?.focus({ preventScroll: true })
}

/**
 * Focuses the input box when the list is opened
 */
const focusInputBox = () => {
  if (!vOpen.value || !isSearchEnabled.value) return

  until(() => !!inputRef.value?.input)
    .toBeTruthy()
    .then(() => {
      forcedNextTick(() => focusInputWhenVisible())
    })
}

/**
 * Focuses the list wrapper when the list is opened
 *
 * This function is called when the list is opened and search is not enabled.
 * It sets a timeout to focus the list wrapper element after a short delay.
 * This allows for proper rendering and improves accessibility.
 */
const focusListWrapper = () => {
  if (!vOpen.value || isSearchEnabled.value) return

  setTimeout(() => {
    listRef.value?.focus({ preventScroll: true })
  }, 100)
}

watch(
  vOpen,
  () => {
    if (!vOpen.value) return

    searchQuery.value = ''

    if (props.isMultiSelect) {
      showHoverEffectOnSelectedOption.value = false
    } else {
      showHoverEffectOnSelectedOption.value = true
    }

    if (vModel.value && !props.isMultiSelect) {
      activeOptionIndex.value = list.value.findIndex((o) => compareVModel(o?.[optionValueKey], o?.ncGroupHeader))

      nextTick(() => scrollToActiveWhenVisible())
    } else {
      activeOptionIndex.value = -1
    }

    if (isSearchEnabled.value && focusSearchOnOpen.value) {
      focusInputBox()
    } else {
      focusListWrapper()
    }
  },
  {
    immediate: true,
  },
)

// Typing highlights the first match so Enter picks the row the user sees.
// Not in the watcher: the open handler clears the query and sets its own highlight.
const handleSearchInput = () => {
  const firstMatch = searchQuery.value ? list.value.findIndex((o) => !o.ncItemDisabled && !o.ncGroupHeader) : 0

  handleResetHoverEffect(false, firstMatch)
}

watch(
  [vOpen, isSearchEnabled, () => props.fitSearchPlaceholder],
  () => {
    if (!props.fitSearchPlaceholder) return
    nextTick(() => {
      searchInputEl.value =
        listRef.value?.querySelector<HTMLInputElement>('input.nc-list-search-input, .nc-list-search-input input') ?? undefined
    })
  },
  { immediate: true },
)

watch(searchQuery, () => {
  if (activeOptionIndex.value === -1) return

  nextTick(() => {
    handleAutoScrollOption()
  })
})

const emitSearchChange = useDebounceFn((query: string) => {
  emits('searchChange', query)
}, props.searchDebounce)

// Only lists that fetch need this; a local list is already filtered by the
// computed above and would just be emitting into the void.
watch(searchQuery, (query) => {
  if (!props.serverSearch) return

  emitSearchChange(query.trim())
})

defineExpose({
  list: listWithoutGroupHeaders,
})

const handleEscape = (event: KeyboardEvent) => {
  emits('escape', event)
}

const handleResetHoverEffectOnMouseLeave = () => {
  if (!props.resetHoverEffectOnMouseLeave) return

  handleResetHoverEffect(true, -1)
}

function fitTextToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (ctx.measureText(text).width <= maxWidth) return text

  let low = 0
  let high = text.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (ctx.measureText(`${text.slice(0, mid).trimEnd()}…`).width <= maxWidth) low = mid
    else high = mid - 1
  }

  return `${text.slice(0, low).trimEnd()}…`
}
</script>

<template>
  <div
    ref="listRef"
    tabindex="-1"
    class="flex flex-col nc-list-root w-64 focus:!shadow-none focus:!outline-none focus:!ring-0"
    :class="{
      'pt-1': variant === 'small',
      'pt-2': variant !== 'small',
    }"
    @keydown.arrow-down.prevent="onArrowDown"
    @keydown.arrow-up.prevent="onArrowUp"
    @keydown.enter.prevent="handleSelectOption(list[activeOptionIndex]!, undefined, $event)"
    @keydown.esc="handleEscape($event)"
    @mouseleave="handleResetHoverEffectOnMouseLeave"
  >
    <template v-if="isSearchEnabled">
      <div
        class="w-full flex items-center gap-2"
        :class="{
          'px-1': variant === 'small',
          'px-2': variant !== 'small',
        }"
        @click.stop
      >
        <slot name="headerExtraLeft"> </slot>
        <NcInput
          ref="inputRef"
          v-model:value="searchQuery"
          :placeholder="visibleSearchPlaceholder"
          class="nc-list-search-input nc-toolbar-dropdown-search-field-input !pr-1.5 flex-1"
          :class="[`nc-theme-${theme}`, inputBordered ? '!pl-2' : '!pl-[9px]']"
          allow-clear
          :bordered="inputBordered"
          autocomplete="off"
          @keydown.enter.stop="handleKeydownEnter"
          @change="handleSearchInput"
        >
          <template #prefix> <GeneralIcon icon="search" class="nc-search-icon h-3.5 w-3.5 mr-1" /> </template>
        </NcInput>
        <slot name="headerExtraRight"> </slot>
      </div>
      <NcDivider v-if="!hideTopDivider" class="!my-1" />
    </template>

    <slot name="listHeader"></slot>
    <div
      class="nc-list-wrapper"
      :class="[
        listWrapperClassName,
        {
          'cursor-not-allowed': isLocked,
          'pb-1': variant === 'small' && !isScrolledToFooter,
          'pb-2': variant !== 'small' && !isScrolledToFooter,
        },
      ]"
      @mouseleave="handleLeaveRows"
    >
      <template v-if="!list.length && isLoading">
        <div class="flex flex-col justify-center items-center gap-2 py-6 text-nc-content-gray-muted">
          <GeneralLoader size="large" />
          <span class="text-center">{{ $t('general.loading') }}</span>
        </div>
      </template>
      <template v-else-if="list.length">
        <div class="h-auto" :style="{ maxHeight: listMaxHeight }">
          <div
            v-bind="containerProps"
            class="nc-list !h-auto w-full nc-scrollbar-thin"
            :style="{ maxHeight: listMaxHeight }"
            :class="[
              containerClassName,
              {
                'px-1': variant === 'small',
                'px-2': variant !== 'small',
                'pb-1': variant === 'small' && isScrolledToFooter,
                'pb-2': variant !== 'small' && isScrolledToFooter,
              },
            ]"
          >
            <!-- Pressing a row keeps the focus in the search input. Rows don't set the width once the widest one is known. -->
            <div
              ref="rowsRef"
              class="w-full"
              :class="[wrapperClassName, { '!w-0 min-w-full': isAutoWidth && widest }]"
              :style="rowsSpacer"
              @mousedown.prevent
            >
              <NcListItem
                v-for="{ data: option, index: idx } in virtualList"
                :key="idx"
                :option="option"
                :variant="variant"
                :item-height="props.itemHeight"
                :index="idx"
                :option-label-key="optionLabelKey"
                :is-selected="isRowSelected(option)"
                :is-active="activeOptionIndex === idx"
                :show-selected-option="showSelectedOption"
                :show-hover-effect="showHoverEffectOnSelectedOption"
                :is-locked="isLocked"
                :item-class-name="itemClassName"
                :group-header-class-name="groupHeaderClassName"
                :item-tooltip-placement="itemTooltipPlacement"
                :search-basis-info="searchBasisInfoMap[option[optionValueKey]]"
                @click="handleSelectOption"
                @mouseover="handleResetHoverEffect(true, idx)"
              >
                <template #listItemGroupHeader="slotProps">
                  <slot name="listItemGroupHeader" v-bind="slotProps" />
                </template>
                <template #listItem="slotProps">
                  <slot name="listItem" v-bind="slotProps" :index="idx" />
                </template>
                <template #listItemExtraLeft="slotProps">
                  <slot name="listItemExtraLeft" v-bind="slotProps" />
                </template>
                <template #listItemContent="slotProps">
                  <slot name="listItemContent" v-bind="slotProps" />
                </template>
                <template #listItemExtraRight="slotProps">
                  <slot name="listItemExtraRight" v-bind="slotProps" />
                </template>
                <template #listItemSelectedIcon="slotProps">
                  <slot name="listItemSelectedIcon" v-bind="slotProps" />
                </template>
              </NcListItem>
            </div>
          </div>
        </div>
      </template>
      <template v-else>
        <slot name="emptyState">
          <div class="h-full text-center flex items-center justify-center gap-3 mt-4 mb-2">
            <NcEmpty :description="emptyDescription || $t('labels.noData')" class="!my-0" />
          </div>
        </slot>
      </template>
    </div>
    <slot name="listFooter"></slot>

    <div
      v-if="isAutoWidth && widest"
      class="flex-none h-0 max-w-full"
      :style="{ width: `max(160px, min(${widest.width}px, 480px, 100vw - 24px))` }"
    />
    <!-- Drawn only until it is measured -->
    <div v-if="isSizing" ref="sizerRef" class="absolute top-0 left-0 w-max h-0 overflow-hidden invisible" aria-hidden="true">
      <NcListItem
        v-for="option of widestRows"
        :key="getRowKey(option)"
        :option="option"
        :variant="variant"
        :item-height="props.itemHeight"
        :option-label-key="optionLabelKey"
        :is-selected="isMultiSelect ? !option.ncGroupHeader : isRowSelected(option)"
        :show-selected-option="showSelectedOption"
        :item-class-name="itemClassName"
        :group-header-class-name="groupHeaderClassName"
      >
        <template v-for="name of itemSlots" #[name]="slotProps">
          <slot :name="name" v-bind="slotProps" />
        </template>
      </NcListItem>
    </div>
  </div>
</template>

<style lang="scss" scoped>
:deep(.nc-toolbar-dropdown-search-field-input) {
  .ant-input {
    @apply placeholder-nc-content-gray-muted;
  }
}
</style>
