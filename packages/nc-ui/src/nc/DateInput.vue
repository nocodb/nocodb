<script lang="ts" setup>
import { computed, inject, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import dayjs from 'dayjs'
import GeneralIcon from './lib/Icon.vue'
import NcDatePicker from './DatePicker.vue'
import NcPopup from './Popup.vue'
import { FormItemInj } from './lib/context'

/** A date field for forms. Grid cells have their own editors. */
const props = withDefaults(
  defineProps<{
    value?: string | dayjs.Dayjs | null
    id?: string
    /** How the date reads in the field */
    format?: string
    /** Format of the emitted string. Without it the field emits a dayjs object. */
    valueFormat?: string
    picker?: 'date' | 'month'
    placeholder?: string
    disabled?: boolean
    disabledDate?: (date: dayjs.Dayjs) => boolean
  }>(),
  { picker: 'date', format: 'YYYY-MM-DD' },
)

const emits = defineEmits<{ (e: 'update:value', value: any): void }>()

defineOptions({ inheritAttrs: false })

const { t } = useI18n()

const formItem = inject(FormItemInj, null)

const inputRef = ref<HTMLInputElement>()

const isOpen = ref(false)

const isFocused = ref(false)

const pageDate = ref(dayjs())

const selected = computed(() => {
  if (!props.value) return null

  const date = typeof props.value === 'string' ? dayjs(props.value, props.valueFormat) : props.value
  return date.isValid() ? date : null
})

const formatted = computed(() => selected.value?.format(props.format) ?? '')

const text = ref('')

watch(formatted, (value) => (text.value = value), { immediate: true })

const setDate = (date: dayjs.Dayjs | null) => {
  emits('update:value', date && props.valueFormat ? date.format(props.valueFormat) : date)
  formItem?.onChange()
}

const pick = (date: dayjs.Dayjs) => {
  setDate(date)
  isOpen.value = false
}

/** Takes what was typed, or puts the last date back when it isn't one */
const commitText = () => {
  if (text.value === formatted.value) return
  if (!text.value.trim()) return setDate(null)

  const date = dayjs(text.value, props.format, true)
  if (date.isValid() && !props.disabledDate?.(date)) setDate(date)
  else text.value = formatted.value
}

const onBlur = () => {
  isFocused.value = false
  commitText()
  formItem?.onBlur()
}

const onEnter = () => {
  commitText()
  isOpen.value = false
}

/** The calendar follows a typed date */
const onInput = () => {
  const date = dayjs(text.value, props.format, true)
  if (isOpen.value && date.isValid()) pageDate.value = date
}

const onEscape = (event: KeyboardEvent) => {
  if (!isOpen.value) return
  event.stopPropagation()
  isOpen.value = false
}

const onVisibleChange = (visible: boolean) => {
  if (visible) pageDate.value = selected.value ?? dayjs()
  isOpen.value = visible
}

defineExpose({ focus: () => inputRef.value?.focus(), blur: () => inputRef.value?.blur() })
</script>

<template>
  <NcPopup
    prefix="ant-picker-dropdown"
    :visible="isOpen"
    :disabled="disabled"
    match-width="none"
    destroy-on-hide
    @update:visible="onVisibleChange"
  >
    <div
      v-bind="$attrs"
      class="ant-picker"
      :class="{
        'ant-picker-focused': isFocused || isOpen,
        'ant-picker-disabled': disabled,
      }"
    >
      <div class="ant-picker-input">
        <input
          :id="id ?? formItem?.id.value"
          ref="inputRef"
          v-model="text"
          autocomplete="off"
          :placeholder="placeholder ?? (picker === 'month' ? t('labels.selectMonth') : t('labels.selectDate'))"
          :disabled="disabled"
          @click="(event) => isOpen && event.stopPropagation()"
          @focus="isFocused = true"
          @blur="onBlur"
          @input="onInput"
          @keydown.tab="isOpen = false"
          @keydown.enter.prevent="onEnter"
          @keydown.esc="onEscape"
        />
        <span class="ant-picker-suffix"><GeneralIcon icon="calendar" /></span>
        <span
          v-if="selected && !disabled"
          class="ant-picker-clear"
          role="button"
          :aria-label="t('general.clear')"
          @mousedown.prevent
          @click.stop="setDate(null)"
        >
          <GeneralIcon icon="ncXCircle" />
        </span>
      </div>
    </div>
    <template #popup>
      <!-- Keeps the focus in the field -->
      <div class="ant-picker-panel-container" @mousedown.prevent>
        <NcDatePicker
          v-model:page-date="pageDate"
          :selected-date="selected"
          :type="picker"
          :is-open="isOpen"
          :disabled-date="disabledDate"
          @update:selected-date="pick"
        />
      </div>
    </template>
  </NcPopup>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-picker) {
    position: relative;
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 4px 11px;
    font-size: 13px;
    line-height: 22px;
    color: var(--nc-content-gray);
    background-color: var(--nc-bg-default);
    border: 1px solid var(--nc-border-gray-medium);
    border-radius: 8px;
    transition: border-color 0.15s, box-shadow 0.15s;
  }

  :where([theme='dark'] .ant-picker) {
    background-color: transparent;
  }

  :where(.ant-picker:not(.ant-picker-disabled):hover) {
    border-color: var(--nc-border-gray-dark);
    box-shadow: var(--nc-shadow-input-hover);
  }

  :where(.ant-picker-focused) {
    border-color: var(--nc-border-brand);
    box-shadow: 0 0 0 2px rgba(var(--rgb-color-brand-500), 0.24);
  }

  :where(.ant-picker-disabled) {
    color: var(--nc-content-gray-muted);
    cursor: not-allowed;
    background-color: var(--nc-bg-gray-light);
  }

  /* Also used by the date cells */
  :where(.ant-picker-input) {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 100%;
  }

  :where(.ant-picker-input > input) {
    flex: 1;
    width: 100%;
    min-width: 0;
    padding: 0;
    color: inherit;
    font-size: inherit;
    background: transparent;
    border: none;
    outline: none;
    box-shadow: none;
  }

  :where(.ant-picker-input > input)::placeholder {
    color: var(--nc-content-gray-muted);
    opacity: 1;
  }

  :where(.ant-picker-suffix, .ant-picker-clear) {
    display: inline-flex;
    flex: none;
    margin-inline-start: 4px;
    color: var(--nc-content-gray-muted);
  }

  :where(.ant-picker-clear) {
    display: none;
    cursor: pointer;
  }

  :where(.ant-picker-clear:hover) {
    color: var(--nc-content-gray-subtle);
  }

  :where(.ant-picker:hover .ant-picker-clear) {
    display: inline-flex;
  }

  :where(.ant-picker:hover .ant-picker-suffix:not(:last-child)) {
    display: none;
  }

  :where(.ant-picker-dropdown) {
    z-index: 1050;
  }

  :where(.ant-picker-panel-container) {
    width: 256px;
    overflow: hidden;
    background-color: var(--nc-bg-default);
    border: 1px solid var(--nc-border-gray-medium);
    border-radius: 8px;
    box-shadow: var(--nc-shadow-overlay);
  }
}
</style>
