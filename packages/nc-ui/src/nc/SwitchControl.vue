<script lang="ts" setup>
import GeneralLoader from '../general/Loader.vue'

defineProps<{
  checked?: boolean
  disabled?: boolean
  size: string
  loading?: boolean
}>()
</script>

<template>
  <button
    type="button"
    role="switch"
    class="nc-switch ant-switch"
    :class="[
      `size-${size}`,
      {
        'ant-switch-checked': checked,
        'ant-switch-disabled': disabled || loading,
        'ant-switch-loading': loading,
      },
    ]"
    :aria-checked="!!checked"
    :disabled="disabled || loading"
    @keydown.left.prevent="checked && ($event.currentTarget as HTMLElement).click()"
    @keydown.right.prevent="!checked && ($event.currentTarget as HTMLElement).click()"
  >
    <span class="ant-switch-handle">
      <GeneralLoader v-if="loading" class="ant-switch-loading-icon" size="small" />
    </span>
  </button>
</template>

<style lang="scss" scoped>
.nc-switch {
  --nc-switch-height: 22px;
  --nc-switch-width: 44px;

  @apply relative flex-none inline-block p-0 border-0 rounded-full align-middle cursor-pointer transition-colors duration-150;
  width: var(--nc-switch-width);
  min-width: var(--nc-switch-width);
  height: var(--nc-switch-height);

  &:focus-visible {
    @apply shadow-focus outline-none;
  }

  &.ant-switch-disabled {
    @apply cursor-not-allowed opacity-40;
  }

  &.size-large {
    --nc-switch-height: 20px;
    --nc-switch-width: 36px;
  }

  &.size-medium {
    --nc-switch-height: 18px;
    --nc-switch-width: 32px;
  }

  &.size-small {
    --nc-switch-height: 16px;
    --nc-switch-width: 28px;
  }

  &.size-xsmall {
    --nc-switch-height: 14px;
    --nc-switch-width: 26px;
  }

  &.size-xxsmall {
    --nc-switch-height: 10px;
    --nc-switch-width: 18px;
  }
}

.ant-switch-handle {
  @apply absolute flex items-center justify-center rounded-full bg-white text-nc-content-brand overflow-hidden;
  top: 2px;
  inset-inline-start: 2px;
  width: calc(var(--nc-switch-height) - 4px);
  height: calc(var(--nc-switch-height) - 4px);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
  transition: inset-inline-start 0.15s cubic-bezier(0.2, 0, 0, 1);

  // the handle is a plain circle here, ant draws its own with ::before
  &::before {
    display: none;
  }

  .nc-switch.ant-switch-checked & {
    inset-inline-start: calc(100% - var(--nc-switch-height) + 2px);
  }

  :deep(svg) {
    @apply w-full h-full;
  }
}
</style>
