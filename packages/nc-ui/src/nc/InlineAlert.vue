<script lang="ts" setup>
import { computed, useSlots } from 'vue'
import GeneralIcon from './lib/Icon.vue'
import type { IconMapKey } from './lib/icons'

/** A notice inside the page. For toasts and copyable errors use `message` or `NcAlert`. */
const props = withDefaults(
  defineProps<{
    type?: 'info' | 'success' | 'warning' | 'error'
    message?: string
    description?: string
    showIcon?: boolean
  }>(),
  { type: 'info' },
)

const slots = useSlots()

const hasDescription = computed(() => !!(props.description || slots.description))

const iconName = computed<IconMapKey>(
  () =>
    ((
      {
        info: 'ncInfoSolid',
        success: 'circleCheckSolid',
        warning: 'alertTriangleSolid',
        error: 'ncAlertCircleFilled',
      } as const
    )[props.type]),
)
</script>

<template>
  <div class="ant-alert" :class="[`ant-alert-${type}`, { 'ant-alert-with-description': hasDescription }]" role="alert">
    <span v-if="showIcon" class="ant-alert-icon">
      <slot name="icon"><GeneralIcon :icon="iconName" class="h-4 w-4" /></slot>
    </span>
    <div class="ant-alert-content">
      <div class="ant-alert-message">
        <slot name="message">{{ message }}</slot>
      </div>
      <div v-if="hasDescription" class="ant-alert-description">
        <slot name="description">{{ description }}</slot>
      </div>
    </div>
    <slot />
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-alert) {
    @apply relative flex items-start gap-2 px-3 py-2 text-sm text-nc-content-gray rounded-lg border-1;
  }

  :where(.ant-alert-with-description) {
    @apply gap-3 p-4;
  }
}

.ant-alert > .ant-alert-icon {
  @apply flex-none inline-flex items-center m-0;
  height: 1.5em;
  font-size: inherit;
}
@layer nc-components {
  :where(.ant-alert-content) {
    @apply flex-1 min-w-0;
  }

  :where(.ant-alert-message) {
    @apply text-nc-content-gray;
  }

  :where(.ant-alert-with-description) .ant-alert-message {
    @apply mb-1 text-sm font-bold;
  }

  :where(.ant-alert-description) {
    @apply text-nc-content-gray-subtle;
  }

  @each $type, $color in (info: brand, success: green, warning: orange, error: red) {
    :where(.ant-alert-#{$type}) .ant-alert-icon {
      color: var(--nc-content-#{$color}-medium, var(--nc-content-brand));
    }
  }

  :where(.ant-alert-info) {
    @apply bg-nc-bg-brand border-nc-brand-100;
  }

  :where(.ant-alert-success) {
    @apply bg-nc-bg-green-light border-nc-green-100;
  }

  :where(.ant-alert-warning) {
    @apply bg-nc-bg-orange-light border-nc-orange-100;
  }

  :where(.ant-alert-error) {
    @apply bg-nc-bg-red-light border-nc-red-100;
  }
}
</style>
