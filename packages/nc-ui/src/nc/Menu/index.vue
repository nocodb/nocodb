<script lang="ts" setup>
import { computed, inject, provide, ref, shallowRef, toRef } from 'vue'
import { useNcUiApp } from '../lib/app'
import { IsDropdownMenuInj, MenuInj } from '../lib/context'

const props = withDefaults(
  defineProps<{
    selectable?: boolean | undefined
    variant?: 'default' | 'small' | 'medium' | 'large'
    mode?: 'vertical' | 'inline'
    selectedKeys?: string[]
    inlineIndent?: number
    disabled?: boolean
    /** Rows pick one option: same row height as a select list */
    options?: boolean
  }>(),
  {
    variant: 'default',
    mode: 'vertical',
    selectedKeys: undefined,
    inlineIndent: 24,
  },
)

const emits = defineEmits<{
  (e: 'click', info: { key?: string; keyPath: string[]; domEvent: Event }): void
  (e: 'update:selectedKeys', keys: string[]): void
}>()

const { isMobileMode } = useNcUiApp()

const variant = computed(() => (props.options ? 'medium' : props.variant))

const responsiveVariant = computed(() => {
  if (isMobileMode.value && ['small', 'medium'].includes(variant.value)) {
    return 'large'
  }

  return variant.value
})

const isDropdownMenu = inject(IsDropdownMenuInj, false)

// Sized menus always take the dropdown look; `ant-menu` is for navigation on a page
const prefix = isDropdownMenu || variant.value !== 'default' ? 'ant-dropdown-menu' : 'ant-menu'

const localSelectedKeys = ref<string[]>([])

const selectedKeys = computed(() => props.selectedKeys ?? localSelectedKeys.value)

provide(MenuInj, {
  prefix,
  mode: toRef(props, 'mode'),
  inlineIndent: toRef(props, 'inlineIndent'),
  parentKeys: [],
  selectedKeys,
  openSubMenu: shallowRef(null),
  disabled: toRef(props, 'disabled'),
  onItemClick(info) {
    emits('click', info)

    if (!props.selectable || !info.key || selectedKeys.value.includes(info.key)) return

    localSelectedKeys.value = [info.key]
    emits('update:selectedKeys', localSelectedKeys.value)
  },
})
</script>

<template>
  <ul
    role="menu"
    tabindex="-1"
    class="nc-menu"
    :class="[prefix, `${prefix}-root`, `${prefix}-${mode}`, `nc-variant-${responsiveVariant}`, { 'nc-menu-options': options }]"
  >
    <slot />
  </ul>
</template>

<style lang="scss">
@use '../styles/row-icon' as *;

// Menus in a popup; side navigation keeps its own icons
@include row-icon(
  '.ant-dropdown-menu-item, .ant-dropdown-menu-submenu-title',
  $own-color: '.nc-menu-item-danger, .nc-menu-item-ai, .ant-dropdown-menu-item-selected, .nc-submenu-arrow',
  $disabled: '.ant-dropdown-menu-item-disabled, .ant-dropdown-menu-submenu-disabled > .ant-dropdown-menu-submenu-title'
);

@layer nc-components {
  :where(.ant-dropdown, .ant-dropdown-menu-submenu-popup) {
    @apply text-sm text-nc-content-gray;
    line-height: 22px;
    z-index: 1050;
  }

  :where(.ant-dropdown-hidden, .ant-dropdown-menu-submenu-hidden) {
    @apply hidden;
  }

  :where(.ant-dropdown-menu, .ant-menu) {
    @apply relative m-0 p-0 list-none outline-none text-start text-sm text-nc-content-gray bg-nc-bg-default;
  }

  :where(.ant-dropdown-menu) {
    @apply py-1;
  }

  :where(.ant-dropdown-menu-item, .ant-dropdown-menu-submenu-title) {
    @apply relative flex items-center m-0 px-3 cursor-pointer text-sm text-nc-content-gray;
    padding-block: 5px;
    line-height: 22px;

    &:hover {
      @apply bg-nc-bg-gray-light;
    }
  }

  :where(.ant-dropdown-menu-submenu-title) {
    padding-inline-end: 24px;
  }

  :where(.ant-dropdown-menu-submenu-expand-icon) {
    @apply absolute;
    inset-inline-end: 8px;
  }

  :where(.ant-dropdown-menu-title-content) {
    @apply flex-auto whitespace-nowrap;
  }

  :where(.ant-dropdown-menu-item-selected) {
    @apply text-nc-content-brand bg-nc-bg-brand;
  }

  :where(.ant-dropdown-menu-item-disabled, .ant-dropdown-menu-submenu-disabled > .ant-dropdown-menu-submenu-title) {
    @apply cursor-not-allowed text-nc-content-gray-disabled;

    &:hover {
      @apply bg-transparent;
    }
  }

  :where(.ant-menu-item) {
    @apply relative flex items-center h-10 my-1 px-4 cursor-pointer whitespace-nowrap text-nc-content-gray;

    &:hover {
      @apply text-nc-content-brand;
    }
  }

  :where(.ant-menu-title-content) {
    @apply flex-auto min-w-0 truncate;
  }

  :where(.ant-menu-item-selected) {
    @apply text-nc-content-brand bg-nc-bg-brand;
  }

  :where(.ant-menu-item-disabled) {
    @apply cursor-not-allowed text-nc-content-gray-disabled;
  }
}

.nc-menu {
  @apply !rounded-md !py-1.5;

  &:not(.nc-variant-default) {
    @apply flex flex-col gap-0.5 !py-1 min-w-[144px];

    .ant-dropdown-menu-item {
      @apply !py-1 !text-small !leading-5 font-row mx-1;

      .nc-menu-item-inner {
        @apply !text-small !leading-5 font-row;
      }
    }

    &.nc-variant-small {
      .ant-dropdown-menu-item,
      .ant-dropdown-menu-submenu-title,
      .nc-ant-dropdown-menu-item-label {
        @apply min-h-8;
      }
    }

    &.nc-variant-medium {
      .ant-dropdown-menu-item,
      .ant-dropdown-menu-submenu-title,
      .nc-ant-dropdown-menu-item-label {
        @apply min-h-8;
      }
    }

    &.nc-variant-large {
      .ant-dropdown-menu-item,
      .ant-dropdown-menu-submenu-title,
      .nc-ant-dropdown-menu-item-label {
        @apply min-h-9;
      }

      .nc-menu-item-inner {
        @apply !font-medium;
      }
    }

    .nc-ant-dropdown-menu-item-label {
      @apply py-0 mx-1;
    }

    .nc-divider {
      @apply my-0.5;
    }

    // Same gap as the rows of a select list
    &.nc-variant-small,
    &.nc-variant-medium,
    &.nc-menu-options {
      @apply gap-px;

      .nc-divider {
        @apply my-1;
      }
    }
  }

  &.nc-variant-default {
    .nc-ant-dropdown-menu-item-label {
      @apply py-2.5;
    }
  }
}

.nc-menu.ant-dropdown-menu {
  @apply !rounded-lg !shadow-none;
}

.ant-dropdown-menu-item .nc-menu-item-inner,
.nc-sub-menu .nc-submenu-title {
  // The text styles set their own weight. Grey descriptions keep it.
  :is(.text-body, .text-bodyDefault, .text-bodyDefaultSm, .text-caption):not([class*='gray-muted'], [class*='gray-subtle2']) {
    font-weight: inherit;
  }
}
</style>
