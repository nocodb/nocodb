<script lang="ts" setup>
import { computed, provide, ref, useSlots } from 'vue'
import { CollapseInj } from './lib/context'

type PanelKey = string | number

const props = withDefaults(
  defineProps<{
    /** One key in an `accordion`, a list otherwise */
    activeKey?: PanelKey | PanelKey[] | null
    accordion?: boolean
    bordered?: boolean
    ghost?: boolean
    expandIconPosition?: 'left' | 'right'
  }>(),
  { bordered: true, expandIconPosition: 'left', activeKey: undefined },
)

const emits = defineEmits<{
  (e: 'update:activeKey', key: any): void
  (e: 'change', key: any): void
}>()

const slots = useSlots()

const localKeys = ref<PanelKey[]>([])

const toKeys = (value: typeof props.activeKey) =>
  (Array.isArray(value) ? value : value === undefined || value === null || value === '' ? [] : [value]).map(String)

const openKeys = computed(() => {
  const keys = props.activeKey === undefined ? localKeys.value.map(String) : toKeys(props.activeKey)
  return props.accordion ? keys.slice(0, 1) : keys
})

provide(CollapseInj, {
  openKeys,
  expandIcon: slots.expandIcon,
  toggle(key) {
    const isOpen = openKeys.value.includes(String(key))

    if (props.accordion) {
      localKeys.value = isOpen ? [] : [key]
      const next = isOpen ? undefined : key
      emits('update:activeKey', next)
      emits('change', next)
      return
    }

    const current = Array.isArray(props.activeKey) ? props.activeKey : openKeys.value
    const next = isOpen ? current.filter((k) => String(k) !== String(key)) : [...current, key]
    localKeys.value = next
    emits('update:activeKey', next)
    emits('change', next)
  },
})
</script>

<template>
  <div
    class="ant-collapse"
    :class="[
      `ant-collapse-icon-position-${expandIconPosition}`,
      { 'ant-collapse-borderless': !bordered, 'ant-collapse-ghost': ghost },
    ]"
  >
    <slot />
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-collapse) {
    @apply text-sm text-nc-content-gray border-1 border-b-0 border-nc-border-gray-medium;
  }

  :where(.ant-collapse-borderless),
  :where(.ant-collapse-ghost) {
    @apply border-0 bg-transparent;
  }

  :where(.ant-collapse-item) {
    @apply border-b-1 border-nc-border-gray-medium;
  }

  :where(.ant-collapse-ghost) > :where(.ant-collapse-item) {
    @apply border-b-0;
  }

  :where(.ant-collapse-header) {
    @apply relative flex flex-nowrap items-start cursor-pointer outline-none;
    padding: 12px 16px;
  }
}

.ant-collapse-header:focus-visible {
  @apply rounded-lg shadow-focus;
}
@layer nc-components {
  :where(.ant-collapse-arrow) {
    @apply inline-block me-3;
  }

  :where(.ant-collapse-icon-position-right .ant-collapse-arrow) {
    @apply absolute end-4 me-0;
  }

  :where(.ant-collapse-extra) {
    @apply ms-auto;
  }

  :where(.ant-collapse-item-disabled) > :where(.ant-collapse-header) {
    @apply cursor-not-allowed text-nc-content-gray-disabled;
  }

  :where(.ant-collapse-header-collapsible-only) {
    @apply cursor-default;

    .ant-collapse-header-text {
      @apply cursor-pointer;
    }
  }

  :where(.ant-collapse-content) {
    @apply border-t-1 border-nc-border-gray-medium;
  }

  :where(.ant-collapse-borderless, .ant-collapse-ghost) > :where(.ant-collapse-item) > :where(.ant-collapse-content) {
    @apply border-t-0 bg-transparent;
  }

  :where(.ant-collapse-content-box) {
    @apply p-4;
  }
}

.nc-collapse-panel {
  transition: height 0.2s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.15s ease-out;
}

.nc-collapse-panel.nc-collapse-panel-moving {
  overflow: hidden;
}

@media (prefers-reduced-motion: reduce) {
  .nc-collapse-panel {
    transition: none;
  }
}
</style>
