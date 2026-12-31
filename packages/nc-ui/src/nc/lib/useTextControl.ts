import { inject, nextTick, onMounted, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { FormItemInj } from './context'

export interface TextControlProps {
  value?: string | number | null
  defaultValue?: string | number
  autofocus?: boolean
}

type TextControlEmit = (event: any, ...args: any[]) => void

/** Value, focus and form wiring shared by `NcInput` and `NcTextarea`. */
export function useTextControl(
  props: TextControlProps,
  emit: TextControlEmit,
  el: Ref<HTMLInputElement | HTMLTextAreaElement | undefined>,
) {
  const formItem = inject(FormItemInj, null)

  const text = ref(String(props.value ?? props.defaultValue ?? ''))

  const isFocused = ref(false)

  let isComposing = false

  watch(
    () => props.value,
    (value) => (text.value = String(value ?? '')),
  )

  const onInput = (event: Event) => {
    // Wait until the input method has settled on the characters
    if (isComposing) return

    const value = (event.target as HTMLInputElement).value
    if (value === text.value) return

    if (props.value === undefined) text.value = value
    emit('update:value', value)
    emit('change', event)
    emit('input', event)
    formItem?.onChange()

    // The owner may have kept its value or changed the typed one
    nextTick(() => {
      if (el.value && !isComposing && el.value.value !== text.value) el.value.value = text.value
    })
  }

  const onCompositionstart = () => (isComposing = true)

  const onCompositionend = (event: Event) => {
    if (!isComposing) return
    isComposing = false
    onInput(event)
  }

  const onFocus = (event: FocusEvent) => {
    isFocused.value = true
    emit('focus', event)
  }

  const onBlur = (event: FocusEvent) => {
    isFocused.value = false
    emit('blur', event)
    formItem?.onBlur()
  }

  // `keyCode`, because Enter that confirms an input method's suggestion has another one
  const onKeydown = (event: KeyboardEvent) => event.keyCode === 13 && emit('pressEnter', event)

  const clear = () => {
    if (!el.value) return
    el.value.value = ''
    el.value.dispatchEvent(new Event('input', { bubbles: true }))
    el.value.focus()
  }

  const focus = (options?: FocusOptions & { cursor?: 'start' | 'end' | 'all' }) => {
    const input = el.value
    if (!input) return

    input.focus(options)
    if (options?.cursor === 'all') input.select()
    else if (options?.cursor) {
      const at = options.cursor === 'start' ? 0 : input.value.length
      input.setSelectionRange(at, at)
    }
  }

  onMounted(() => props.autofocus && nextTick(() => focus()))

  return {
    text,
    isFocused,
    formItem,
    clear,
    listeners: {
      input: onInput,
      focus: onFocus,
      blur: onBlur,
      keydown: onKeydown,
      compositionstart: onCompositionstart,
      compositionend: onCompositionend,
    },
    exposed: {
      focus,
      blur: () => el.value?.blur(),
      select: () => el.value?.select(),
      setSelectionRange: (start: number, end: number) => el.value?.setSelectionRange(start, end),
    },
  }
}
