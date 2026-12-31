<script setup lang="ts" generic="T">
import { getScrollTopToReveal } from '~/utils/listUtils'

const props = withDefaults(
  defineProps<{
    // As we need to focus search box when the parent is opened
    isParentOpen: boolean
    searchInputPlaceholder?: string
    emptyText?: string
    optionConfig: {
      optionClassName: string
      selectOptionEvent: string[] | undefined
    }
    options: Array<T>
    disableMascot?: boolean
    selectedOptionId?: string
    uniqueIdentifier?: keyof T
    filterField: keyof T
    showSelectedOption?: boolean
  }>(),
  {
    uniqueIdentifier: 'id' as keyof T,
  },
)

const emits = defineEmits<{ (e: 'selected', value: T): void }>()

defineSlots<{
  default: (props: { option: T }) => any
  bottom: () => any
}>()

const {
  isParentOpen,
  searchInputPlaceholder,
  emptyText,
  selectedOptionId,
  showSelectedOption,
  filterField,
  options,
  optionConfig,
  disableMascot,
  uniqueIdentifier,
} = toRefs(props)

const inputRef = ref()

const activeOptionIndex = ref(-1)

const searchQuery = ref('')

const { t } = useI18n()

const wrapperRef = ref()

const listRef = ref<HTMLElement>()

const handleAutoScrollOption = () => {
  const option = document.querySelector('.nc-unified-list-option-active')

  if (option) {
    setTimeout(() => {
      option?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 50)
  }
}

const filteredOptions = computed(
  () =>
    options.value?.filter((c: T) => (c[filterField.value] as string)?.toLowerCase().includes(searchQuery.value.toLowerCase())) ??
    [],
)

const onArrowDown = () => {
  activeOptionIndex.value = Math.min(activeOptionIndex.value + 1, filteredOptions.value.length - 1)
  handleAutoScrollOption()
}

const onArrowUp = () => {
  activeOptionIndex.value = Math.max(activeOptionIndex.value - 1, 0)
  handleAutoScrollOption()
}

const onClick = (column: T) => {
  if (!column) return

  emits('selected', column)
}

const handleKeydownEnter = () => {
  onClick(filteredOptions.value[activeOptionIndex.value] ?? filteredOptions.value[0])
}

const highlightSelectedOption = () => {
  activeOptionIndex.value = selectedOptionId.value
    ? filteredOptions.value.findIndex((o) => o[uniqueIdentifier.value] === selectedOptionId.value)
    : -1

  // The first draw can still be hidden, waiting for its popup
  setTimeout(() => {
    const list = listRef.value
    const row = list?.querySelector<HTMLElement>('.nc-unified-list-option-active')
    if (!list || !row) return

    const top = row.offsetTop - (list.firstElementChild as HTMLElement).offsetTop

    list.scrollTop = getScrollTopToReveal(list, { top, bottom: top + row.offsetHeight })
  }, 50)
}

watch(
  isParentOpen,
  () => {
    if (!isParentOpen.value) return

    searchQuery.value = ''
    highlightSelectedOption()
    setTimeout(() => {
      inputRef.value?.focus()
    }, 100)
  },
  {
    immediate: true,
  },
)
</script>

<template>
  <div
    ref="wrapperRef"
    class="flex flex-col nc-list-with-search w-64"
    @keydown.arrow-down.prevent="onArrowDown"
    @keydown.arrow-up.prevent="onArrowUp"
    @keydown.enter.prevent="onClick(filteredOptions[activeOptionIndex])"
  >
    <NcPopupSearch
      ref="inputRef"
      v-model:value="searchQuery"
      :placeholder="searchInputPlaceholder || t('general.search')"
      @keydown.enter.stop="handleKeydownEnter"
      @change="activeOptionIndex = 0"
    />

    <div
      ref="listRef"
      class="nc-unified-search-list-wrapper flex-col w-full max-h-100 nc-scrollbar-thin !overflow-y-auto px-2 pb-2"
    >
      <div
        v-if="!filteredOptions.length"
        class="px-2 py-6 text-center text-nc-content-gray-muted flex flex-col items-center gap-6"
      >
        <img
          v-if="!disableMascot"
          src="~assets/img/placeholder/no-search-result-found.png"
          class="!w-[164px] flex-none"
          alt="No search results found"
        />

        {{ options.length ? t('title.noResultsMatchedYourSearch') : emptyText || t('title.theListIsEmpty') }}
      </div>

      <div
        v-for="(option, index) in filteredOptions"
        :key="index"
        v-e="optionConfig.selectOptionEvent"
        class="flex w-full min-h-8 not-last:mb-px xs:min-h-13 py-[5px] items-center justify-between px-2 cursor-pointer rounded-md font-row"
        :class="[
          `${optionConfig.optionClassName}`,
          `nc-unified-list-option-${index}`,
          {
            'bg-nc-bg-gray-light nc-unified-list-option-active': activeOptionIndex === index,
          },
        ]"
        @mousemove="activeOptionIndex = index"
        @click="onClick(option)"
      >
        <div
          class="flex items-center gap-x-1.5"
          :class="{
            'max-w-[calc(100%_-_28px)]': showSelectedOption,
            'max-w-full': !showSelectedOption,
          }"
        >
          <slot :option="option" />
          <NcTooltip class="truncate" show-on-truncate-only>
            <template #title> {{ option.title }}</template>
            <span>
              {{ option.title }}
            </span>
          </NcTooltip>
        </div>
        <GeneralIcon
          v-if="showSelectedOption && option[uniqueIdentifier] === selectedOptionId"
          icon="check"
          class="flex-none text-primary w-4 h-4"
        />
      </div>
    </div>

    <div v-if="$slots.bottom" class="flex-none px-2 py-1 border-t-1 border-nc-border-gray-light">
      <slot name="bottom" />
    </div>
  </div>
</template>

<style scoped lang="scss">
.nc-unified-search-list-wrapper {
  max-height: min(400px, calc(100vh - 120px));
}
</style>
