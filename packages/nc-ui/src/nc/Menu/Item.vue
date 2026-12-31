<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import type { StyleValue } from '@vue/runtime-dom'
import { IsDropdownMenuInj, MenuInj } from '../lib/context'

const props = defineProps<{
  mKey?: string
  style?: StyleValue
  disabled?: boolean | number
  innerClass?: string
  danger?: boolean
  theme?: 'ai'
}>()

const emits = defineEmits<{
  (e: 'click', event: Event): void
}>()

defineOptions({
  inheritAttrs: false,
})

const menu = inject(MenuInj, null)

const prefix = menu?.prefix ?? (inject(IsDropdownMenuInj, false) ? 'ant-dropdown-menu' : 'ant-menu')

const isSelected = computed(() => !!props.mKey && !!menu?.selectedKeys.value.includes(props.mKey))

const isActive = ref(false)

const isDisabled = computed(() => !!props.disabled || !!menu?.disabled.value)

const indent = computed(() => (menu?.mode.value === 'inline' ? `${menu.inlineIndent.value}px` : undefined))

const onSelect = (e: Event) => {
  if (isDisabled.value) return

  emits('click', e)
  menu?.onItemClick({
    key: props.mKey,
    keyPath: props.mKey ? [...menu.parentKeys, props.mKey] : menu.parentKeys,
    domEvent: e,
  })
}
</script>

<template>
  <div class="w-full" :style="style">
    <li
      role="menuitem"
      :tabindex="isDisabled ? undefined : -1"
      :data-menu-id="mKey"
      :aria-disabled="isDisabled ? true : undefined"
      :style="{ paddingInlineStart: indent }"
      v-bind="$attrs"
      class="nc-menu-item"
      :class="[
        `${prefix}-item`,
        `${prefix}-item-only-child`,
        {
          [`${prefix}-item-active`]: isActive && !isDisabled,
          [`${prefix}-item-selected`]: isSelected,
          [`${prefix}-item-disabled`]: isDisabled,
          'nc-menu-item-danger': danger,
          'nc-menu-item-ai': theme === 'ai',
        },
      ]"
      @click="onSelect"
      @keydown.enter="onSelect"
      @mouseenter="isActive = true"
      @mouseleave="isActive = false"
    >
      <span :class="`${prefix}-title-content`">
        <div class="nc-menu-item-inner" :class="innerClass">
          <slot />
        </div>
      </span>
    </li>
  </div>
</template>

<style lang="scss">
.ant-dropdown-menu-item.nc-menu-item {
  @apply p-2 mx-1.5 font-row text-sm xs:text-base xs:py-3 xs:px-3.5 xs:mx-0 rounded-md overflow-hidden;
}

.nc-menu-item-inner {
  @apply flex flex-row flex-auto items-center gap-x-2 text-sm;
}

// Plan badges sit at the right edge of the row
.nc-menu-item-inner,
.nc-submenu-title {
  .nc-upgrade-badge {
    @apply ml-auto;
  }
}

.nc-menu-item.nc-menu-item-danger {
  &:not(.ant-dropdown-menu-item-disabled) {
    @apply !text-nc-red-700 dark:!text-nc-content-red-medium hover:!bg-nc-bg-red-light dark:hover:!bg-nc-bg-red-light/20;
  }
}

.nc-menu-item.nc-menu-item-ai {
  &:not(.ant-dropdown-menu-item-disabled) {
    @apply !text-nc-content-purple-medium hover:!bg-nc-bg-purple-light;
  }
}

.nc-menu-item > .ant-dropdown-menu-title-content {
  // Not Icon
  :not(.nc-icon):not(.material-symbols) {
    line-height: 20px;
  }

  @apply flex flex-row items-center;
}

.nc-menu-item::after {
  background: none;
}
</style>
