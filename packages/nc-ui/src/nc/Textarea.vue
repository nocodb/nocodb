<script lang="ts" setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { useTextControl } from './lib/useTextControl'

/** Text of several lines. `autoSize` grows it with its text. */
const props = withDefaults(
  defineProps<{
    value?: string | number | null
    defaultValue?: string | number
    id?: string
    size?: 'small' | 'middle' | 'large'
    disabled?: boolean
    bordered?: boolean
    showCount?: boolean
    maxlength?: number | string
    status?: '' | 'error' | 'warning'
    autofocus?: boolean
    autoSize?: boolean | { minRows?: number; maxRows?: number }
  }>(),
  { size: 'middle', bordered: true },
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

const textareaRef = ref<HTMLTextAreaElement>()

const { text, formItem, listeners, exposed } = useTextControl(props, emits, textareaRef)

const autoSizeStyle = ref<Record<string, string>>({})

const COPIED_STYLES = [
  'width',
  'box-sizing',
  'padding',
  'border-width',
  'border-style',
  'font',
  'letter-spacing',
  'text-transform',
  'text-indent',
  'white-space',
  'word-break',
]

/** Measures the text in a hidden copy, so the page around it doesn't jump. */
function fitToText() {
  const el = textareaRef.value
  if (!props.autoSize || !el?.offsetWidth) return

  const computedStyle = getComputedStyle(el)
  const copy = document.createElement('textarea')
  for (const name of COPIED_STYLES) copy.style.setProperty(name, computedStyle.getPropertyValue(name), 'important')
  const fixed = { 'position': 'absolute', 'visibility': 'hidden', 'height': '0', 'min-height': '0', 'overflow': 'hidden' }
  for (const [name, value] of Object.entries(fixed)) copy.style.setProperty(name, value, 'important')
  copy.tabIndex = -1
  copy.setAttribute('aria-hidden', 'true')
  document.body.append(copy)

  const padding = Number.parseFloat(computedStyle.paddingTop) + Number.parseFloat(computedStyle.paddingBottom)
  const border = Number.parseFloat(computedStyle.borderTopWidth) + Number.parseFloat(computedStyle.borderBottomWidth)
  const rowHeight = copy.scrollHeight - padding
  const heightOf = (rows: number) => rows * rowHeight + padding + border

  copy.value = el.value || el.placeholder
  let height = copy.scrollHeight + border
  copy.remove()

  const { minRows, maxRows } =
    typeof props.autoSize === 'object' ? props.autoSize : ({} as { minRows?: number; maxRows?: number })
  if (minRows) height = Math.max(height, heightOf(minRows))

  const isCut = !!maxRows && height > heightOf(maxRows)
  if (isCut) height = heightOf(maxRows)

  autoSizeStyle.value = { height: `${height}px`, overflowY: isCut ? 'auto' : 'hidden', resize: 'none' }
}

watch([text, () => props.autoSize], () => nextTick(fitToText), { deep: true })

let lastWidth = 0

useResizeObserver(textareaRef, () => {
  const width = textareaRef.value?.offsetWidth ?? 0
  if (width === lastWidth) return

  lastWidth = width
  fitToText()
})

onMounted(fitToText)

const stateClasses = computed(() => [
  {
    'ant-input-sm': props.size === 'small',
    'ant-input-lg': props.size === 'large',
    'ant-input-disabled': props.disabled,
    'ant-input-borderless': !props.bordered,
  },
  props.status && `ant-input-status-${props.status}`,
])

defineExpose({ ...exposed, input: textareaRef })
</script>

<template>
  <div
    v-if="showCount"
    class="ant-input-textarea ant-input-textarea-show-count"
    :class="$attrs.class"
    :style="$attrs.style as any"
    :data-count="`${text.length}${maxlength ? ` / ${maxlength}` : ''}`"
  >
    <textarea
      :id="id ?? formItem?.id.value"
      ref="textareaRef"
      v-bind="{ ...$attrs, class: undefined, style: undefined }"
      class="ant-input"
      :class="stateClasses"
      :style="autoSizeStyle"
      :value="text"
      :disabled="disabled"
      :maxlength="maxlength"
      v-on="listeners"
    ></textarea>
  </div>
  <textarea
    v-else
    :id="id ?? formItem?.id.value"
    ref="textareaRef"
    v-bind="$attrs"
    class="ant-input"
    :class="stateClasses"
    :style="autoSizeStyle"
    :value="text"
    :disabled="disabled"
    :maxlength="maxlength"
    v-on="listeners"
  ></textarea>
</template>

<style lang="scss">
@layer nc-components {
  :where(textarea.ant-input) {
    height: auto;
    min-height: 32px;
    vertical-align: bottom;
  }

  :where(.ant-input-textarea-show-count)::after {
    float: right;
    color: var(--nc-content-gray-muted);
    white-space: nowrap;
    pointer-events: none;
    content: attr(data-count);
  }
}
</style>
