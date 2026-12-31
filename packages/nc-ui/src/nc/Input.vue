<script lang="ts" setup>
import { computed, ref, useAttrs, useSlots } from 'vue'
import GeneralIcon from './lib/Icon.vue'
import { useTextControl } from './lib/useTextControl'

/** Text input. Classes and styles go to the frame, every other attribute to the `<input>`. */
const props = withDefaults(
  defineProps<{
    value?: string | number | null
    defaultValue?: string | number
    type?: string
    id?: string
    size?: 'small' | 'middle' | 'large'
    disabled?: boolean
    bordered?: boolean
    allowClear?: boolean
    showCount?: boolean
    maxlength?: number | string
    status?: '' | 'error' | 'warning'
    autofocus?: boolean
  }>(),
  { type: 'text', size: 'middle', bordered: true },
)

const emits = defineEmits<{
  (e: 'update:value', value: string): void
  (e: 'change', event: Event): void
  (e: 'input', event: Event): void
  (e: 'focus', event: FocusEvent): void
  (e: 'blur', event: FocusEvent): void
  (e: 'pressEnter', event: KeyboardEvent): void
}>()

defineOptions({ inheritAttrs: false })

const slots = useSlots()

const attrs = useAttrs()

const inputRef = ref<HTMLInputElement>()

const { text, isFocused, formItem, clear, listeners, exposed } = useTextControl(props, emits, inputRef)

const hasFrame = computed(() => props.allowClear || props.showCount || !!slots.prefix || !!slots.suffix)

const stateClasses = (base: string) => [
  {
    [`${base}-sm`]: props.size === 'small',
    [`${base}-lg`]: props.size === 'large',
    [`${base}-disabled`]: props.disabled,
    [`${base}-borderless`]: !props.bordered,
  },
  props.status && `${base}-status-${props.status}`,
]

const isReadonly = computed(() => attrs.readonly === '' || !!attrs.readonly)

const FRAME_CONTROLS =
  'input, textarea, select, button, a, label, [role="button"], [role="switch"], [role="combobox"], .ant-select, .ant-input-password-icon'

/** A press on the frame, not on a control in it, focuses the input */
const onFrameMousedown = (event: MouseEvent) => {
  if (event.button || (event.target as Element).closest(FRAME_CONTROLS)) return

  event.preventDefault()
  inputRef.value?.focus()
}

defineExpose({ ...exposed, input: inputRef })
</script>

<template>
  <span
    v-if="hasFrame"
    class="ant-input-affix-wrapper"
    :class="[stateClasses('ant-input-affix-wrapper'), { 'ant-input-affix-wrapper-focused': isFocused }, $attrs.class]"
    :style="$attrs.style as any"
    @mousedown="onFrameMousedown"
  >
    <span v-if="$slots.prefix" class="ant-input-prefix"><slot name="prefix" /></span>
    <input
      :id="id ?? formItem?.id.value"
      ref="inputRef"
      v-bind="{ ...$attrs, class: undefined, style: undefined }"
      class="ant-input"
      :class="{ 'ant-input-sm': size === 'small', 'ant-input-lg': size === 'large', 'ant-input-disabled': disabled }"
      :type="type"
      :value="text"
      :disabled="disabled"
      :maxlength="maxlength"
      v-on="listeners"
    />
    <span v-if="allowClear || showCount || $slots.suffix" class="ant-input-suffix">
      <span
        v-if="allowClear"
        role="button"
        tabindex="-1"
        class="anticon ant-input-clear-icon"
        :class="{
          'ant-input-clear-icon-hidden': !text || disabled || isReadonly,
          'ant-input-clear-icon-has-suffix': $slots.suffix,
        }"
        @mousedown.prevent
        @click="clear"
      >
        <GeneralIcon icon="ncXCircle" />
      </span>
      <span v-if="showCount" class="ant-input-show-count-suffix">
        {{ text.length }}{{ maxlength ? ` / ${maxlength}` : '' }}
      </span>
      <slot name="suffix" />
    </span>
  </span>
  <input
    v-else
    :id="id ?? formItem?.id.value"
    ref="inputRef"
    v-bind="$attrs"
    class="ant-input"
    :class="stateClasses('ant-input')"
    :type="type"
    :value="text"
    :disabled="disabled"
    :maxlength="maxlength"
    v-on="listeners"
  />
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-input, .ant-input-affix-wrapper) {
    position: relative;
    width: 100%;
    min-width: 0;
    height: auto;
    padding: 4px 11px;
    font-size: 13px;
    line-height: 22px;
    color: var(--nc-content-gray);
    background-color: var(--nc-bg-default);
    border: 1px solid var(--nc-border-gray-medium);
    border-radius: 8px;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  :where(.ant-input) {
    display: inline-block;
    text-overflow: ellipsis;
  }

  :where(.ant-input-affix-wrapper) {
    display: inline-flex;
    align-items: center;
    cursor: text;
  }

  :where([theme='dark'] .ant-input, [theme='dark'] .ant-input-affix-wrapper) {
    background-color: transparent;
  }

  :where(.ant-input)::placeholder {
    color: var(--nc-content-gray-muted);
    opacity: 1;
  }

  :where(.ant-input-lg, .ant-input-affix-wrapper-lg) {
    padding-block: 8px;
  }

  :where(.ant-input-sm, .ant-input-affix-wrapper-sm) {
    padding: 0 7px;
  }

  :where(.ant-input, .ant-input-affix-wrapper):where(:hover) {
    border-color: var(--nc-border-gray-dark);
  }

  /* Inputs drawn without a border, such as cell editors, stay flat. */
  :where(.ant-input, .ant-input-affix-wrapper):where(
      :hover:not([class*='border-none']):not([class*='border-0']):not([class*='shadow-none'])
    ):where(:not(.nc-cell *, .nc-grid *)) {
    box-shadow: var(--nc-shadow-input-hover);
  }

  :where(.ant-input:focus, .ant-input-affix-wrapper-focused) {
    border-color: var(--nc-border-brand);
    outline: none;
    box-shadow: 0 0 0 2px rgba(var(--rgb-color-brand-500), 0.24);
  }

  :where(.ant-input-status-error, .ant-input-affix-wrapper-status-error) {
    border-color: var(--nc-border-coloured-red);
  }

  :where(.ant-input-status-error:focus, .ant-input-affix-wrapper-status-error.ant-input-affix-wrapper-focused) {
    @apply shadow-error;
  }

  :where(.ant-input-disabled, .ant-input-affix-wrapper-disabled) {
    color: var(--nc-content-gray-muted);
    cursor: not-allowed;
    background-color: var(--nc-bg-gray-light);
    border-color: var(--nc-border-gray-medium);
  }

  :where(.ant-input-borderless, .ant-input-affix-wrapper-borderless) {
    background-color: transparent;
    border: none;
    box-shadow: none;
  }

  /* The frame draws the box */
  :where(.ant-input-affix-wrapper > .ant-input) {
    flex: 1;
    height: auto;
    padding: 0;
    background-color: transparent;
    border: none;
    border-radius: 0;
    box-shadow: none;
  }

  :where(.ant-input-prefix, .ant-input-suffix) {
    display: flex;
    flex: none;
    align-items: center;
  }

  :where(.ant-input-prefix) {
    margin-inline-end: 4px;
  }

  :where(.ant-input-suffix) {
    margin-inline-start: 4px;
  }

  :where(.ant-input-show-count-suffix) {
    color: var(--nc-content-gray-muted);
  }

  :where(.ant-input-clear-icon) {
    display: inline-flex;
    color: var(--nc-content-gray-muted);
    cursor: pointer;
  }

  :where(.ant-input-clear-icon:hover) {
    color: var(--nc-content-gray-subtle);
  }

  :where(.ant-input-clear-icon-has-suffix) {
    margin: 0 4px;
  }

  :where(.ant-input-clear-icon-hidden) {
    visibility: hidden;
  }
}
</style>
