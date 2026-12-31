<script lang="ts" setup>
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useEventListener } from '@vueuse/core'
import GeneralIcon from './lib/Icon.vue'
import { FormItemInj } from './lib/context'

/**
 * Number input. Typed values in range are emitted at once; on blur and Enter the value is
 * moved into range and rounded to `precision`.
 */
const props = withDefaults(
  defineProps<{
    value?: string | number | null
    defaultValue?: string | number
    min?: string | number
    max?: string | number
    step?: string | number
    /** Decimals shown and kept. Without it, as many as the value or the step has. */
    precision?: number
    /** Up and down buttons */
    controls?: boolean
    id?: string
    size?: 'small' | 'middle' | 'large'
    disabled?: boolean
    readonly?: boolean
    bordered?: boolean
    status?: '' | 'error' | 'warning'
    autofocus?: boolean
    formatter?: (value: string | number, info: { userTyping: boolean; input: string }) => string
    parser?: (text: string) => string | number
  }>(),
  { step: 1, size: 'middle', bordered: true, controls: true },
)

const emits = defineEmits<{
  (e: 'update:value', value: any): void
  (e: 'change', value: any): void
  (e: 'focus', event: FocusEvent): void
  (e: 'blur', event: FocusEvent): void
  (e: 'pressEnter', event: KeyboardEvent): void
}>()

defineOptions({ inheritAttrs: false })

const formItem = inject(FormItemInj, null)

const inputRef = ref<HTMLInputElement>()

const isFocused = ref(false)

/** `null` is empty, `NaN` is text that isn't a number */
const toNumber = (value: unknown) => {
  const text = String(value ?? '').trim()
  return text === '' ? null : Number(text)
}

const isNumber = (value: number | null): value is number => value !== null && !Number.isNaN(value)

const decimalsOf = (value: string | number) => {
  const [digits, exponent = '0'] = String(value).toLowerCase().split('e')
  return Math.max(0, (digits!.split('.')[1]?.length ?? 0) - Number(exponent))
}

const round = (value: number, decimals: number) => {
  const [digits, exponent = '0'] = String(value).split('e')
  const scaled = Math.round(Number(`${digits}e${Number(exponent) + decimals}`))
  const [scaledDigits, scaledExponent = '0'] = String(scaled).split('e')
  return Number(`${scaledDigits}e${Number(scaledExponent) - decimals}`)
}

const decimalsFor = (value: number) => props.precision ?? Math.min(100, Math.max(decimalsOf(value), decimalsOf(props.step)))

const current = ref(toNumber(props.value ?? props.defaultValue))

const format = (value: number | null, isTyping: boolean) => {
  if (value === null) return props.formatter ? props.formatter('', { userTyping: isTyping, input: '' }) : ''
  if (Number.isNaN(value)) return String(props.value ?? '')

  const text = isTyping ? String(value) : value.toFixed(decimalsFor(value))
  return props.formatter ? props.formatter(text, { userTyping: isTyping, input: inputRef.value?.value ?? '' }) : text
}

const parse = (text: string) => toNumber(props.parser ? props.parser(text) : text.replace(/。/g, '.').replace(/[^\w.-]+/g, ''))

const text = ref(format(current.value, false))

const min = computed(() => toNumber(props.min))

const max = computed(() => toNumber(props.max))

const clamp = (value: number) => {
  if (isNumber(max.value) && value > max.value) return max.value
  if (isNumber(min.value) && value < min.value) return min.value
  return value
}

let isTyping = false

let isComposing = false

const commit = (value: number | null) => {
  if (props.disabled || props.readonly || Object.is(value, current.value)) return

  if (props.value === undefined) current.value = value
  emits('update:value', value)
  emits('change', value)
  formItem?.onChange()
}

const syncText = (value: string) => {
  text.value = value
  nextTick(() => {
    if (inputRef.value && !isComposing && inputRef.value.value !== text.value) inputRef.value.value = text.value
  })
}

const readTyped = () => {
  text.value = inputRef.value!.value
  if (isComposing) return

  const value = parse(text.value)
  if (value === null || (isNumber(value) && clamp(value) === value)) commit(value)
}

/** The formatter rewrites the text, which moves the cursor to the end */
const keepCursor = async (before: string, after: string) => {
  await nextTick()
  const input = inputRef.value
  if (!input || isComposing || document.activeElement !== input) return

  const { value } = input
  const at = value.endsWith(after) ? value.length - after.length : value.startsWith(before) ? before.length : value.length
  input.setSelectionRange(at, at)
}

const onInput = () => {
  isTyping = true
  const { value, selectionStart } = inputRef.value!
  readTyped()

  if (props.formatter && selectionStart !== null) keepCursor(value.slice(0, selectionStart), value.slice(selectionStart))
}

const onCompositionend = () => {
  isComposing = false
  readTyped()
}

/** Moves the typed text into range and shows the value that was kept */
const settle = async () => {
  isTyping = false
  const value = parse(text.value)
  if (value === null) commit(null)
  else if (isNumber(value)) commit(round(clamp(value), decimalsFor(value)))

  await nextTick()
  syncText(format(current.value, false))
}

const isAtMax = computed(() => isNumber(max.value) && isNumber(current.value) && current.value >= max.value)

const isAtMin = computed(() => isNumber(min.value) && isNumber(current.value) && current.value <= min.value)

const stepBy = (direction: 1 | -1) => {
  if (props.disabled || props.readonly || (direction === 1 ? isAtMax.value : isAtMin.value)) return

  isTyping = false
  const from = isNumber(current.value) ? current.value : 0
  const decimals = Math.max(decimalsOf(from), decimalsOf(props.step))
  const next = clamp(round(from + direction * Number(props.step), decimals))
  commit(props.precision === undefined ? next : round(next, props.precision))
  inputRef.value?.focus()
}

const onKeydown = (event: KeyboardEvent) => {
  // Also skips the Enter that confirms an input method's suggestion
  if (event.keyCode === 13) {
    settle()
    emits('pressEnter', event)
  } else if (!isComposing && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault()
    stepBy(event.key === 'ArrowUp' ? 1 : -1)
  }
}

const onFocus = (event: FocusEvent) => {
  isFocused.value = true
  emits('focus', event)
}

const onBlur = (event: FocusEvent) => {
  isFocused.value = false
  settle()
  emits('blur', event)
  formItem?.onBlur()
}

/* Holding a button keeps stepping */

let holdTimer: ReturnType<typeof setTimeout> | undefined

const stopHold = () => clearTimeout(holdTimer)

const startHold = (direction: 1 | -1) => {
  const repeat = () => {
    stepBy(direction)
    holdTimer = setTimeout(repeat, 200)
  }

  stepBy(direction)
  holdTimer = setTimeout(repeat, 600)
}

useEventListener(window, ['mouseup', 'blur'], stopHold)

onBeforeUnmount(stopHold)

watch([() => props.value, () => props.precision], ([value], [oldValue]) => {
  if (props.value !== undefined || oldValue !== undefined) current.value = toNumber(value)

  // Don't rewrite "1." while it is being typed
  if (!isTyping || props.formatter || !Object.is(parse(text.value), current.value)) syncText(format(current.value, isTyping))
})

onMounted(() => props.autofocus && nextTick(() => inputRef.value?.focus()))

defineExpose({
  focus: () => inputRef.value?.focus(),
  blur: () => inputRef.value?.blur(),
  select: () => inputRef.value?.select(),
  input: inputRef,
})
</script>

<template>
  <div
    class="ant-input-number"
    :class="[
      {
        'ant-input-number-sm': size === 'small',
        'ant-input-number-lg': size === 'large',
        'ant-input-number-focused': isFocused,
        'ant-input-number-disabled': disabled,
        'ant-input-number-borderless': !bordered,
      },
      status && `ant-input-number-status-${status}`,
      $attrs.class,
    ]"
    :style="$attrs.style as any"
  >
    <div v-if="controls && !disabled && !readonly" class="ant-input-number-handler-wrap">
      <span
        v-for="direction of [1, -1] as const"
        :key="direction"
        unselectable="on"
        role="button"
        class="ant-input-number-handler"
        :class="[
          `ant-input-number-handler-${direction === 1 ? 'up' : 'down'}`,
          { 'ant-input-number-handler-disabled': direction === 1 ? isAtMax : isAtMin },
        ]"
        :aria-label="direction === 1 ? 'Increase' : 'Decrease'"
        :aria-disabled="direction === 1 ? isAtMax : isAtMin"
        @mousedown.prevent="startHold(direction)"
      >
        <GeneralIcon :icon="direction === 1 ? 'ncChevronUp' : 'ncChevronDown'" class="h-3 w-3" />
      </span>
    </div>
    <div class="ant-input-number-input-wrap">
      <input
        :id="id ?? formItem?.id.value"
        ref="inputRef"
        role="spinbutton"
        autocomplete="off"
        v-bind="{ ...$attrs, class: undefined, style: undefined }"
        class="ant-input-number-input"
        :value="text"
        :disabled="disabled"
        :readonly="readonly"
        :min="min ?? undefined"
        :max="max ?? undefined"
        :step="step"
        :aria-valuemin="min ?? undefined"
        :aria-valuemax="max ?? undefined"
        :aria-valuenow="isNumber(current) ? current : undefined"
        @input="onInput"
        @focus="onFocus"
        @blur="onBlur"
        @keydown="onKeydown"
        @compositionstart="isComposing = true"
        @compositionend="onCompositionend"
      />
    </div>
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-input-number) {
    position: relative;
    display: inline-block;
    width: 90px;
    min-width: 0;
    font-size: 13px;
    line-height: 22px;
    color: var(--nc-content-gray);
    background-color: var(--nc-bg-default);
    border: 1px solid var(--nc-border-gray-medium);
    border-radius: 8px;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  :where([theme='dark'] .ant-input-number) {
    background-color: transparent;
  }

  :where(.ant-input-number:hover) {
    border-color: var(--nc-border-gray-dark);
    box-shadow: var(--nc-shadow-input-hover);
  }

  :where(.ant-input-number-focused) {
    border-color: var(--nc-border-brand);
    box-shadow: 0 0 0 2px rgba(var(--rgb-color-brand-500), 0.24);
  }

  :where(.ant-input-number-status-error) {
    border-color: var(--nc-border-coloured-red);
  }

  :where(.ant-input-number-status-error.ant-input-number-focused) {
    @apply shadow-error;
  }

  :where(.ant-input-number-disabled) {
    color: var(--nc-content-gray-muted);
    cursor: not-allowed;
    background-color: var(--nc-bg-gray-light);
    border-color: var(--nc-border-gray-medium);
  }

  :where(.ant-input-number-borderless) {
    background-color: transparent;
    border: none;
    box-shadow: none;
  }

  :where(.ant-input-number-input) {
    width: 100%;
    height: 30px;
    padding: 0 11px;
    font-size: inherit;
    line-height: inherit;
    color: inherit;
    text-align: left;
    appearance: textfield;
    background-color: transparent;
    border: none;
    border-radius: inherit;
    outline: none;
    box-shadow: none;
  }

  :where(.ant-input-number-input)::-webkit-inner-spin-button,
  :where(.ant-input-number-input)::-webkit-outer-spin-button {
    margin: 0;
    appearance: none;
  }

  :where(.ant-input-number-input)::placeholder {
    color: var(--nc-content-gray-muted);
    opacity: 1;
  }

  :where(.ant-input-number-input:disabled) {
    cursor: not-allowed;
  }

  :where(.ant-input-number-lg .ant-input-number-input) {
    height: 38px;
  }

  :where(.ant-input-number-sm .ant-input-number-input) {
    height: 22px;
    padding: 0 7px;
  }

  :where(.ant-input-number-handler-wrap) {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 0;
    z-index: 1;
    display: flex;
    flex-direction: column;
    width: 22px;
    overflow: hidden;
    border-start-end-radius: inherit;
    border-end-end-radius: inherit;
    background-color: var(--nc-bg-default);
    border-inline-start: 1px solid var(--nc-border-gray-medium);
    opacity: 0;
    transition: opacity 0.15s;
  }

  :where(.ant-input-number:hover .ant-input-number-handler-wrap, .ant-input-number-focused .ant-input-number-handler-wrap) {
    opacity: 1;
  }

  :where(.ant-input-number-handler) {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    color: var(--nc-content-gray-muted);
    cursor: pointer;
  }

  :where(.ant-input-number-handler:hover) {
    color: var(--nc-content-brand);
    background-color: var(--nc-bg-gray-extralight);
  }

  :where(.ant-input-number-handler-down) {
    border-top: 1px solid var(--nc-border-gray-medium);
  }

  :where(.ant-input-number-handler-disabled) {
    color: var(--nc-content-gray-disabled);
    cursor: not-allowed;
  }
}
</style>
