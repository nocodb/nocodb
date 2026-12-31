<script setup lang="ts">
import { computed, nextTick, ref, toRefs, watch } from 'vue'
import NcDropdown from '../Dropdown.vue'

interface Props {
  isOpen?: boolean
  /** Same as `isOpen`, for `v-model:visible` as on `NcDropdown` */
  visible?: boolean
  /**
   * If true, the default slot will be wrapped in a div with border.
   */
  defaultSlotWrapper?: boolean
  /**
   * Class to be applied to the default slot wrapper.
   */
  defaultSlotWrapperClass?: string
  disabled?: boolean
  showAsDisabled?: boolean
  borderOnHover?: boolean
  hasError?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  isOpen: undefined,
  visible: undefined,
  defaultSlotWrapper: true,
  defaultSlotWrapperClass: '',
  disabled: false,
  showAsDisabled: true,
  borderOnHover: false,
  hasError: false,
})

const emits = defineEmits(['update:isOpen', 'update:visible'])

const { disabled } = toRefs(props)

// Controlled or uncontrolled pattern:
const openProp = computed(() => props.isOpen ?? props.visible)

const isControlled = computed(() => openProp.value !== undefined)

const innerIsOpen = ref(false)

const triggerRef = ref<HTMLElement | null>(null)

const vModelIsOpen = computed({
  get() {
    return isControlled.value ? !!openProp.value : innerIsOpen.value
  },
  set(value: boolean) {
    if (!isControlled.value) innerIsOpen.value = value

    emits('update:isOpen', value)
    emits('update:visible', value)
  },
})

const onEsc = (_e: KeyboardEvent) => {
  nextTick(() => {
    triggerRef.value?.focus({ preventScroll: true })
  })
}

const onEnter = (e: KeyboardEvent) => {
  if (disabled.value || vModelIsOpen.value) return

  e.preventDefault()
  e.stopPropagation()

  vModelIsOpen.value = true
}

/**
 * On close dropdown it's important to focus the trigger element so that tabbing works as expected.
 * `preventScroll`: the sentinel is `sr-only` (absolute); focusing it must never scroll an
 * overflow-hidden ancestor (interface builder layout) into a shifted position.
 */
watch(vModelIsOpen, (newVal) => {
  if (newVal) return

  nextTick(() => {
    triggerRef.value?.focus({ preventScroll: true })
  })
})
</script>

<template>
  <NcDropdown v-model:visible="vModelIsOpen" :disabled="disabled">
    <div
      v-if="defaultSlotWrapper"
      tabindex="0"
      class="nc-list-dropdown-wrapper relative border-1 rounded-lg h-8 px-3 py-1 flex items-center justify-between transition-all select-none outline-none"
      :class="[
        defaultSlotWrapperClass,
        {
          'nc-has-error': hasError,
          'cursor-not-allowed bg-nc-bg-gray-light text-nc-content-gray-muted *:opacity-60': disabled && showAsDisabled,
          'cursor-pointer text-nc-content-gray': !disabled,
          'border-nc-border-brand shadow-selected': vModelIsOpen && !disabled && !hasError,
          'border-nc-red-500 shadow-error': vModelIsOpen && !disabled && hasError,
          'nc-list-dropdown-wrapper-default-state': !vModelIsOpen && !disabled && !borderOnHover,
          'border-transparent hover:border-nc-border-gray-medium hover:shadow-input-hover':
            !vModelIsOpen && !disabled && borderOnHover,
          'border-nc-border-gray-medium': !borderOnHover && !hasError && !vModelIsOpen,
          'border-nc-red-500': !borderOnHover && hasError,
        },
      ]"
      @keydown.enter.exact="onEnter"
    >
      <button
        ref="triggerRef"
        type="button"
        tabindex="-1"
        class="sr-only outline-none ring-0 shadow-none focus:outline-none focus:shadow-none"
      ></button>

      <slot name="default" :is-open="vModelIsOpen"> </slot>
    </div>
    <div v-else class="relative" :class="defaultSlotWrapperClass">
      <button
        ref="triggerRef"
        type="button"
        tabindex="-1"
        class="sr-only outline-none ring-0 shadow-none focus:outline-none focus:shadow-none"
      ></button>

      <slot name="default" :is-open="vModelIsOpen"> </slot>
    </div>

    <template #overlay>
      <slot name="overlay" :is-open="vModelIsOpen" :on-close="() => (vModelIsOpen = false)" :on-esc="onEsc"></slot>
    </template>
  </NcDropdown>
</template>

<style lang="scss">
@use '../styles/row-icon' as *;

// The picked item looks as it does in the list
@include row-entity-icon('.nc-list-dropdown-wrapper');
</style>

<style scoped lang="scss">
.nc-list-dropdown-wrapper {
  &.nc-list-dropdown-wrapper-default-state {
    @apply shadow-input;

    &:not(:focus-visible):not(:focus-within):not(:focus) {
      @apply hover:shadow-input-hover;
    }

    &:focus-visible,
    &:focus-within,
    &:focus {
      @apply outline-none;

      &:not(.nc-has-error) {
        @apply border-nc-border-brand shadow-selected;
      }

      &.nc-has-error {
        @apply border-nc-red-500 shadow-error;
      }
    }
  }
}
</style>
