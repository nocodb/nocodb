<script lang="ts" setup>
import { computed, inject, nextTick, ref, useAttrs } from 'vue'
import { RadioGroupInj } from './lib/context'

const props = withDefaults(
  defineProps<{
    value?: any
    checked?: boolean
    disabled?: boolean
  }>(),
  { value: undefined, checked: undefined },
)

const emits = defineEmits<{
  (e: 'update:checked', value: boolean): void
  (e: 'change', event: Event): void
}>()

defineOptions({ inheritAttrs: false })

const attrs = useAttrs()

const group = inject(RadioGroupInj, null)

const inputRef = ref<HTMLInputElement>()

const isChecked = computed(() => (group ? group.value.value === props.value : !!props.checked))

const isDisabled = computed(() => props.disabled || !!group?.disabled.value)

/** Listeners sit on the input, everything else on the label. */
const splitAttrs = computed(() => {
  const label: Record<string, any> = {}
  const input: Record<string, any> = {}
  for (const key in attrs) (/^on[A-Z]/.test(key) && key !== 'onClickCapture' ? input : label)[key] = attrs[key]
  return { label, input }
})

const onChange = (e: Event) => {
  emits('update:checked', true)
  emits('change', e)
  group?.select(props.value, e)

  // Put the dot back if the caller didn't accept the change
  nextTick(() => {
    if (inputRef.value) inputRef.value.checked = isChecked.value
  })
}
</script>

<template>
  <label
    class="ant-radio-wrapper"
    :class="{ 'ant-radio-wrapper-checked': isChecked, 'ant-radio-wrapper-disabled': isDisabled }"
    v-bind="splitAttrs.label"
  >
    <span class="ant-radio" :class="{ 'ant-radio-checked': isChecked, 'ant-radio-disabled': isDisabled }">
      <input
        ref="inputRef"
        type="radio"
        class="ant-radio-input"
        :name="group?.name"
        :value="value"
        :checked="isChecked"
        :disabled="isDisabled"
        v-bind="splitAttrs.input"
        @change="onChange"
      />
      <span class="ant-radio-inner" />
    </span>
    <span v-if="$slots.default"><slot /></span>
  </label>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-radio-wrapper) {
    @apply relative inline-flex items-baseline me-2 cursor-pointer text-sm text-nc-content-gray;

    &::after {
      @apply inline-block w-0 overflow-hidden;
      content: '\a0';
    }
  }

  :where(.ant-radio-wrapper-disabled) {
    @apply cursor-not-allowed;
  }

  :where(.ant-radio) {
    @apply relative inline-block outline-none cursor-pointer;
    top: 0.2em;

    & + span {
      @apply px-2;
    }
  }

  :where(.ant-radio-input) {
    @apply absolute inset-0 z-1 m-0 cursor-pointer opacity-0;
  }

  :where(.ant-radio-disabled .ant-radio-input) {
    @apply cursor-not-allowed;
  }

  :where(.ant-radio-inner) {
    @apply relative block h-4 w-4 rounded-full border-1 border-nc-border-gray-dark bg-nc-bg-default transition-colors;

    &::after {
      @apply absolute rounded-full bg-white;
      inset: 4px;
      content: '';
      transform: scale(0);
      transition: transform 0.12s ease-out;
    }
  }

  :where(.ant-radio-wrapper:hover .ant-radio:not(.ant-radio-disabled)) .ant-radio-inner {
    @apply border-nc-border-brand;
  }

  :where(.ant-radio-checked) .ant-radio-inner {
    @apply border-nc-fill-primary bg-nc-fill-primary;

    &::after {
      @apply bg-white opacity-100 m-0 w-auto h-auto;
      inset: 4px;
      transform: scale(1);
    }
  }
}

// the ring is on the box itself, there is no ripple
.ant-radio-checked::after {
  content: none;
}

.ant-radio-input:focus-visible + .ant-radio-inner {
  @apply shadow-focus;
}

.ant-radio-input:focus:not(:focus-visible) + .ant-radio-inner {
  box-shadow: none;
}
@layer nc-components {
  :where(.ant-radio-disabled) .ant-radio-inner {
    @apply bg-nc-bg-gray-medium border-nc-border-gray-medium cursor-not-allowed;

    &::after {
      @apply bg-nc-content-gray-disabled;
    }
  }

  :where(.ant-radio-disabled + span) {
    @apply cursor-not-allowed text-nc-content-gray-disabled;
  }
}
</style>
