<script lang="ts" setup>
import { computed, inject, nextTick, ref, useAttrs } from 'vue'
import { CheckboxGroupInj } from './lib/context'

interface Props {
  checked?: boolean
  indeterminate?: boolean
  size?: 'small' | 'default' | 'large'
  disabled?: boolean
  theme?: 'default' | 'ai'
  readonly?: boolean
  /** Identifies this box in an `NcCheckboxGroup` */
  value?: any
}

const props = withDefaults(defineProps<Props>(), {
  size: 'default',
  disabled: false,
  indeterminate: false,
  theme: 'default',
  readonly: false,
})

const emit = defineEmits(['change', 'update:checked'])

defineOptions({ inheritAttrs: false })

const group = inject(CheckboxGroupInj, null)

const checked = computed({
  get: () => (group ? group.value.value.includes(props.value) : props.checked),
  set: (value) => {
    if (group) group.toggle(props.value, !!value)
    else emit('update:checked', value)
  },
})

const disabled = computed(() => props.disabled || !!group?.disabled.value)

const attrs = useAttrs()

const inputRef = ref<HTMLInputElement>()

/** Class and style sit on the label, everything else (test ids, listeners, aria) on the input. */
const inputAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs
  return rest
})

const onChange = (e: Event) => {
  const value = (e.target as HTMLInputElement).checked

  checked.value = value
  emit('change', e, value)

  // The browser has already toggled the box; put it back if the caller didn't accept the change.
  nextTick(() => {
    if (inputRef.value) inputRef.value.checked = !!checked.value
  })
}
</script>

<template>
  <label
    class="nc-checkbox ant-checkbox-wrapper"
    :class="[
      `theme-${theme}`,
      { 'ant-checkbox-wrapper-checked': checked, 'ant-checkbox-wrapper-disabled': disabled },
      $attrs.class,
    ]"
    :style="($attrs.style as any)"
  >
    <span
      class="ant-checkbox"
      :class="{
        'ant-checkbox-checked': checked && !indeterminate,
        'ant-checkbox-indeterminate': indeterminate,
        'ant-checkbox-disabled': disabled,
      }"
    >
      <input
        ref="inputRef"
        type="checkbox"
        class="ant-checkbox-input"
        v-bind="inputAttrs"
        :checked="!!checked"
        :indeterminate="indeterminate"
        :disabled="disabled"
        :readonly="readonly"
        @change="onChange"
      />
      <span class="ant-checkbox-inner" />
    </span>
    <span v-if="$slots.default"><slot /></span>
  </label>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-checkbox-wrapper) {
    @apply relative inline-flex cursor-pointer text-sm text-nc-content-gray;

    // Keeps a box without a label as tall as a line of text
    &::after {
      @apply inline-block w-0 overflow-hidden;
      content: '\a0';
    }
  }

  :where(.ant-checkbox) {
    @apply relative inline-block flex-none cursor-pointer outline-none;
    top: 0.2em;

    & + span {
      @apply px-2;
    }
  }

  :where(.ant-checkbox-input) {
    @apply absolute inset-0 z-1 w-full h-full m-0 cursor-pointer opacity-0;
  }

  :where(.ant-checkbox-inner) {
    @apply relative block border-1 border-nc-border-gray-dark bg-nc-bg-default transition-colors duration-100;

    &::after {
      @apply absolute opacity-0;
      content: '';
    }
  }

  :where(.ant-checkbox-wrapper:hover .ant-checkbox:not(.ant-checkbox-disabled)) .ant-checkbox-inner {
    @apply border-nc-border-brand;
  }

  :where(.ant-checkbox-checked) .ant-checkbox-inner {
    @apply bg-nc-fill-primary border-nc-fill-primary;

    // the tick
    &::after {
      @apply opacity-100;
      top: 46%;
      left: 21.5%;
      width: 5px;
      height: 9px;
      border: 2px solid #fff;
      border-top: 0;
      border-left: 0;
      transform: rotate(45deg) translate(-50%, -50%);
    }
  }

  :where(.ant-checkbox-indeterminate) .ant-checkbox-inner::after {
    @apply opacity-100 bg-nc-fill-primary border-0;
    top: 50%;
    left: 50%;
    width: 8px;
    height: 8px;
    transform: translate(-50%, -50%);
  }

  :where(.ant-checkbox-disabled) {
    @apply cursor-not-allowed;

    .ant-checkbox-input {
      @apply cursor-not-allowed;
    }

    .ant-checkbox-inner {
      @apply bg-nc-bg-gray-light border-nc-border-gray-medium;

      &::after {
        border-color: var(--nc-content-gray-disabled);
      }
    }

    & + span {
      @apply cursor-not-allowed text-nc-content-gray-disabled;
    }
  }
}

// The box is drawn by `.ant-checkbox-inner`; the forms preset must not style the real input
.ant-checkbox-input {
  background: none !important;
}

.nc-checkbox {
  @apply flex flex-row !items-center text-nc-content-gray;

  &.theme-ai {
    .ant-checkbox-input:focus + .ant-checkbox-inner,
    &.ant-checkbox-wrapper:hover .ant-checkbox-inner,
    .ant-checkbox:hover .ant-checkbox-inner {
      @apply border-purple-400;
    }

    & > .ant-checkbox-checked {
      &:not(.ant-checkbox-disabled) > .ant-checkbox-inner {
        @apply bg-purple-500 border-purple-500;
      }
    }
  }

  .ant-checkbox-input:focus-visible + .ant-checkbox-inner {
    @apply shadow-focus;
  }

  input[readonly] {
    @apply cursor-not-allowed;
  }
}
.nc-checkbox > .ant-checkbox {
  @apply !flex !border-0 !p-0 !h-4 !w-4 !rounded !-mt-1.5 !mr-0.75 !shadow-sm !shadow-nc-bg-gray-light;
}
.nc-checkbox > .ant-checkbox > .ant-checkbox-input {
  @apply !p-0 !h-4 !w-4 !border-0;
}
.nc-checkbox > .ant-checkbox::after {
  @apply !border-0 !h-4 !w-4 !rounded;
}
.nc-checkbox > .ant-checkbox > .ant-checkbox-inner {
  @apply !h-4 !w-4 !rounded;
}
</style>
