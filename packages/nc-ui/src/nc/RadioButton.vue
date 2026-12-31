<script lang="ts" setup>
import { computed, inject } from 'vue'
import { RadioGroupInj } from './lib/context'

const props = defineProps<{
  value?: any
  disabled?: boolean
}>()

const group = inject(RadioGroupInj, null)

const isChecked = computed(() => group?.value.value === props.value)

const isDisabled = computed(() => props.disabled || !!group?.disabled.value)
</script>

<template>
  <label
    class="ant-radio-button-wrapper"
    :class="{ 'ant-radio-button-wrapper-checked': isChecked, 'ant-radio-button-wrapper-disabled': isDisabled }"
  >
    <span class="ant-radio-button" :class="{ 'ant-radio-button-checked': isChecked }">
      <input
        type="radio"
        class="ant-radio-button-input"
        :name="group?.name"
        :checked="isChecked"
        :disabled="isDisabled"
        @change="group?.select(value, $event)"
      />
      <span class="ant-radio-button-inner" />
    </span>
    <span><slot /></span>
  </label>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-radio-button-wrapper) {
    @apply relative inline-block h-8 cursor-pointer border-1 border-s-0 border-nc-border-gray-medium bg-nc-bg-default text-sm text-nc-content-gray transition-colors;
    padding: 0 15px;
    line-height: 30px;

    &:first-child {
      @apply border-s-1 rounded-s-lg;
    }

    &:last-child {
      @apply rounded-e-lg;
    }
  }

  :where(.ant-radio-button-wrapper-checked) {
    @apply text-nc-content-brand bg-nc-bg-brand;
  }

  :where(.ant-radio-button-wrapper-disabled) {
    @apply cursor-not-allowed bg-nc-bg-gray-light text-nc-content-gray-disabled;
  }

  :where(.ant-radio-button) {
    @apply absolute inset-0 opacity-0 pointer-events-none;
  }
}

.ant-radio-button-wrapper:focus-within:has(:focus-visible) {
  @apply shadow-focus z-1;
}
</style>
