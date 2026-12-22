<script lang="ts" setup>
import { useVirtualList } from '@vueuse/core'
// Imported by path, not '#imports': the SFC compiler has to resolve the type to
// generate runtime props and cannot follow Nuxt's virtual module.
import type { NcListProps } from '../../../lib/types'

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
  itemFullWidth: false,
  stopPropagationOnItemClick: false,
  searchBasisOptions: () => [] as NcListSearchBasisOptionType[],
  theme: 'default',
  groupOrder: () => [] as string[],
  groupHeaderHeight: 28,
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

const itemHeight = computed(() => {
  if (!props.itemHeight) {
    if (props.variant === 'medium') {
      return 32
    }

    if (props.variant === 'small') {
      return 28
    }
  }

  return props.itemHeight || 40
})

const slots = useSlots()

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

let placeholderMeasureCtx: CanvasRenderingContext2D | null | undefined

const visibleSearchPlaceholder = computed(() => {
  const text = props.searchInputPlaceholder
  const input = searchInputEl.value
  if (!props.fitSearchPlaceholder || !text || !input || !searchInputWidth.value) return text

  placeholderMeasureCtx ??= document.createElement('canvas').getContext('2d')
  if (!placeholderMeasureCtx) return text

  const style = getComputedStyle(input, '::placeholder')
  placeholderMeasureCtx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`

  return fitTextToWidth(placeholderMeasureCtx, text, searchInputWidth.value)
})

const keyDown = ref(false)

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
    acc.push({
      ncGroupHeaderLabel: group,
      ncGroupHeader: true,
      label: group,
      value: group,
    })

    // Push group list items in the list
    acc.push(...groupList)

    return acc
  }, [] as NcListItemType[])

  return listWithGroups
})

const listWithoutGroupHeaders = computed(() => {
  return list.value.filter((item) => !item.ncGroupHeader)
})

const {
  list: virtualList,
  containerProps,
  wrapperProps,
  scrollTo,
} = useVirtualList(list, {
  itemHeight: itemHeight.value + 2,
})

/**
 * Revised wrapper props to fix scroll area issue
 *
 * `useVirtualList` support only constant item height and in our case group height height is different so,
 * to fix scroll area we have to calculate the height of the wrapper props
 */
const revisedWrapperProps = computed(() => {
  const virtualListHeight = virtualList.value.length * (itemHeight.value + 2)

  const groupHeaders = virtualList.value.filter((item) => item.data.ncGroupHeader)

  const groupHeaderHeight = groupHeaders.length * (props.groupHeaderHeight + 2)

  const totalHeight = parseFloat(virtualListHeight.toString()) - groupHeaders.length * (itemHeight.value + 2) + groupHeaderHeight

  return {
    ...(wrapperProps.value || {}),
    style: {
      ...(wrapperProps.value?.style || {}),
      height: `${totalHeight}px`,
    },
  }
})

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
    return (vModel.value as MultiSelectRawValueType).includes(value)
  }

  return vModel.value === value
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

/**
 * Handles the selection of an option from the list
 *
 * @param option - The selected list item
 *
 * This function is responsible for handling the selection of an option from the list.
 * It updates the model value, emits a change event, and optionally closes the dropdown.
 */
const handleSelectOption = (option: NcListItemType, index?: number, e?: MouseEvent) => {
  if (e && props.stopPropagationOnItemClick) {
    e.stopPropagation()
  }

  if (props.isLocked) return
  if (!ncIsObject(option) || !(optionValueKey in option) || option.ncItemDisabled || option.ncGroupHeader) return
  if (index !== undefined) {
    activeOptionIndex.value = index
  }

  if (props.isMultiSelect) {
    if ((vModel.value as MultiSelectRawValueType).includes(option?.[optionValueKey])) {
      vModel.value = (vModel.value as MultiSelectRawValueType).filter((op) => op !== option?.[optionValueKey])
    } else {
      vModel.value = [...(vModel.value as MultiSelectRawValueType), option?.[optionValueKey]]
    }
  } else {
    vModel.value = option[optionValueKey] as RawValueType
  }

  emits('change', option)
  if (closeOnSelect.value) {
    vOpen.value = false
  }
}

/**
 * Automatically scrolls to the active option in the list
 */
const handleAutoScrollOption = (useDelay = false) => {
  if (activeOptionIndex.value === -1) return

  if (!useDelay) {
    scrollTo(activeOptionIndex.value)
    return
  }

  setTimeout(() => {
    scrollTo(activeOptionIndex.value)
  }, 150)
}

/**
 * Get the next enabled option index
 *
 * @param currentIndex - The current option index
 * @param increment - Whether to increment the index
 * @returns The next enabled option index
 * @Note Important: Skip disabled and group header options
 * Increment - true
 * - If current option is the last option, then return the first enabled option index
 *
 * Increment - false
 * - If current option is the first option, then return the last enabled option index
 */
const getNextEnabledOptionIndex = (currentIndex: number, increment = true) => {
  const listLength = list.value.length

  let nextIndex = -1

  if (increment) {
    nextIndex = currentIndex === listLength - 1 ? 0 : currentIndex + 1
  } else {
    nextIndex = currentIndex === 0 ? listLength - 1 : currentIndex - 1
  }

  if (list.value[nextIndex]?.ncItemDisabled || list.value[nextIndex]?.ncGroupHeader) {
    return getNextEnabledOptionIndex(nextIndex, increment)
  }

  return nextIndex
}

const onArrowDown = () => {
  keyDown.value = true
  handleResetHoverEffect()

  activeOptionIndex.value = getNextEnabledOptionIndex(activeOptionIndex.value, true)
  handleAutoScrollOption()

  ncDelay(100).then(() => {
    keyDown.value = false
  })
}

const onArrowUp = () => {
  keyDown.value = true
  handleResetHoverEffect()

  activeOptionIndex.value = getNextEnabledOptionIndex(activeOptionIndex.value, false)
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

      nextTick(() => {
        handleAutoScrollOption(true)
      })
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
    class="flex flex-col nc-list-root w-64 !focus:(shadow-none outline-none ring-0)"
    :class="{
      'pt-1': variant === 'small',
      'pt-2': variant !== 'small',
    }"
    @keydown.arrow-down.prevent="onArrowDown"
    @keydown.arrow-up.prevent="onArrowUp"
    @keydown.enter.prevent="handleSelectOption(list[activeOptionIndex], undefined, $event)"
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
        <a-input
          ref="inputRef"
          v-model:value="searchQuery"
          :placeholder="visibleSearchPlaceholder"
          class="nc-list-search-input nc-toolbar-dropdown-search-field-input !pl-2 !pr-1.5 flex-1"
          :class="`nc-theme-${theme}`"
          allow-clear
          :bordered="inputBordered"
          autocomplete="off"
          @keydown.enter.stop="handleKeydownEnter"
          @change="handleSearchInput"
        >
          <template #prefix> <GeneralIcon icon="search" class="nc-search-icon h-3.5 w-3.5 mr-1" /> </template>
        </a-input>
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
          'pb-1': variant === 'small',
          'pb-2': variant !== 'small',
        },
      ]"
    >
      <template v-if="!list.length && isLoading">
        <div class="flex flex-col justify-center items-center gap-2 py-6 text-nc-content-gray-muted">
          <a-spin />
          <span class="text-center">{{ $t('general.loading') }}</span>
        </div>
      </template>
      <template v-else-if="list.length">
        <div class="h-auto !max-h-[247px]">
          <div
            v-bind="containerProps"
            class="nc-list !h-auto w-full nc-scrollbar-thin !max-h-[247px]"
            :class="[
              containerClassName,
              {
                'px-1': variant === 'small',
                'px-2': variant !== 'small',
                '!px-0': itemFullWidth,
              },
            ]"
          >
            <div v-bind="revisedWrapperProps" :class="wrapperClassName">
              <NcListItem
                v-for="{ data: option, index: idx } in virtualList"
                :key="idx"
                :option="option"
                :variant="variant"
                :index="idx"
                :option-label-key="optionLabelKey"
                :is-selected="compareVModel(option[optionValueKey], option.ncGroupHeader)"
                :is-active="activeOptionIndex === idx"
                :show-selected-option="showSelectedOption"
                :show-hover-effect="showHoverEffectOnSelectedOption"
                :is-locked="isLocked"
                :item-full-width="itemFullWidth"
                :item-class-name="itemClassName"
                :group-header-class-name="groupHeaderClassName"
                :item-tooltip-placement="itemTooltipPlacement"
                :search-basis-info="searchBasisInfoMap[option[optionValueKey]]"
                :group-header-height="groupHeaderHeight"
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
          <div class="h-full text-center flex items-center justify-center gap-3 mt-4">
            <a-empty :image="Empty.PRESENTED_IMAGE_SIMPLE" :description="emptyDescription || $t('labels.noData')" class="!my-0" />
          </div>
        </slot>
      </template>
    </div>
    <slot name="listFooter"></slot>
  </div>
</template>

<style lang="scss" scoped>
:deep(.nc-toolbar-dropdown-search-field-input) {
  .ant-input {
    @apply placeholder-nc-content-gray-muted;
  }
}
</style>
