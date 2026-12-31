<script lang="ts" setup>
import { computed, toRefs } from 'vue'
import { useVModel } from '@vueuse/core'
import GeneralIcon from './lib/Icon.vue'
import NcSelectBase from './SelectBase.vue'
import type { iconMap } from './lib/icons'

const props = withDefaults(
  defineProps<{
    value?: any
    placeholder?: string
    mode?: 'multiple' | 'tags' | 'combobox'
    size?: 'small' | 'middle' | 'large'
    dropdownClassName?: string
    /** Height of the option rows: small 28px, medium 32px (default), large 38px */
    itemSize?: 'small' | 'medium' | 'relaxed' | 'large'
    showSearch?: boolean
    filterOption?: boolean | ((input: string, option: any) => boolean)
    dropdownMatchSelectWidth?: boolean | number
    allowClear?: boolean
    loading?: boolean
    suffixIcon?: keyof typeof iconMap
    maxTagCount?: number
    /**
     * Which option prop to render for the *selected* value. Without it the
     * select reuses the option's full slot content, so rich options (label + a
     * description line) render inside the closed input too.
     */
    optionLabelProp?: string
  }>(),
  {
    suffixIcon: 'arrowDown',
    filterOption: undefined,
  },
)

const emits = defineEmits(['update:value', 'change', 'search'])

const placeholder = computed(() => props.placeholder)

const dropdownClassName = computed(() => {
  let className = 'nc-select-dropdown'
  if (props.dropdownClassName) {
    className += ` ${props.dropdownClassName}`
  }
  return className
})

const { showSearch, filterOption, dropdownMatchSelectWidth, loading, mode } = toRefs(props)

const vModel = useVModel(props, 'value', emits)

const onChange = (value: any) => {
  emits('change', value)
}

const onSearch = (value: string) => {
  emits('search', value)
}
</script>

<template>
  <NcSelectBase
    v-model:value="vModel"
    :size="size"
    :allow-clear="allowClear"
    :disabled="loading"
    :dropdown-class-name="dropdownClassName"
    :dropdown-match-select-width="dropdownMatchSelectWidth"
    :filter-option="filterOption"
    :item-size="itemSize"
    :loading="loading"
    :mode="mode"
    :option-label-prop="optionLabelProp"
    :placeholder="placeholder"
    :show-search="showSearch"
    :max-tag-count="maxTagCount"
    class="nc-select nc-select-shadow"
    @search="onSearch"
    @change="onChange"
  >
    <template #suffixIcon>
      <GeneralIcon class="nc-select-expand-btn" :icon="suffixIcon" />
    </template>

    <template v-if="$slots.dropdownRender" #dropdownRender="{ menuNode }">
      <slot name="dropdownRender" :menu-node="menuNode" />
    </template>
    <template v-if="$slots.notFoundContent" #notFoundContent>
      <slot name="notFoundContent" />
    </template>
    <template v-if="$slots.option" #option="option">
      <slot name="option" v-bind="option" />
    </template>
    <template v-if="$slots.placeholder" #placeholder>
      <slot name="placeholder" />
    </template>
    <template v-if="$slots.tagRender" #tagRender="tag">
      <slot name="tagRender" v-bind="tag" />
    </template>
    <slot />
  </NcSelectBase>
</template>

<style lang="scss">
.ant-select-item {
  @apply !min-h-8 !px-2 !py-[5px];
}

// A line between two groups of options, from edge to edge
.ant-select-dropdown .ant-select-item.nc-source-filter-divider {
  @apply !min-h-0 !py-1 !px-0 -mx-1.5 !rounded-none !cursor-default !bg-transparent;
}

// Touch size, whatever row height the screen sets
.ant-select-dropdown .ant-select-item.ant-select-item:not(.nc-source-filter-divider) {
  @apply xs:!min-h-13;
}

.nc-select-items-small .ant-select-item {
  @apply !min-h-7 !py-[3px];
}

.nc-select-items-relaxed .ant-select-item {
  @apply !min-h-8.5;
}

.nc-select-items-large .ant-select-item {
  @apply !min-h-[2.375rem] !py-2;
}

.ant-select-item-option {
  @apply !rounded-md items-center;
}

.nc-select.ant-select {
  height: fit-content;
  .ant-select-selector {
    @apply border-1 border-nc-border-gray-medium rounded-lg;
  }

  // The focused select keeps the ring of NcSelectBase
  &:not(.ant-select-focused) .ant-select-selector {
    @apply shadow-input;
  }

  .ant-select-selection-item {
    @apply font-medium pe-4 rounded-md flex items-center;
  }

  &.ant-select-multiple .ant-select-selection-item {
    @apply pr-1;
  }

  .ant-select-selection-placeholder {
    @apply text-nc-content-gray-muted;
  }
  .ant-select-selection-item-remove {
    @apply text-nc-content-gray;
  }

  .ant-select-clear {
    @apply flex;

    svg {
      @apply flex-none;
    }
  }
}
.nc-select.ant-select-focused:not(.ant-select-disabled).ant-select:not(.ant-select-customize-input) .ant-select-selector {
  @apply border-nc-border-brand;
}

.nc-select-dropdown {
  @apply !rounded-lg !py-1.5;

  .rc-virtual-list-holder {
    overflow-y: auto;
    overflow-x: hidden;

    .ant-select-item-option-content {
      @apply font-row;

      // The text styles set their own weight. Grey descriptions keep it.
      :is(.text-body, .text-bodyDefault, .text-bodyDefaultSm, .text-caption):not([class*='gray-muted'], [class*='gray-subtle2']) {
        font-weight: inherit;
      }
    }

    &::-webkit-scrollbar {
      width: 4px;
      height: 4px;
    }
    &::-webkit-scrollbar-track-piece {
      width: 0px;
    }
    &::-webkit-scrollbar {
      @apply bg-transparent;
    }
    &::-webkit-scrollbar-thumb {
      width: 4px;
      @apply bg-nc-bg-gray-dark rounded-md;
    }
  }
}
</style>
