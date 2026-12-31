<script setup lang="ts">
import dayjs from 'dayjs'
import {
  isDateMonthFormat,
  isJalaliFormat,
  isSystemColumn,
  parseDateWithFormat,
  parseJalaliToGregorian,
  parseStoredDate,
} from 'nocodb-sdk'
import { parseFlexibleDate } from '~/utils/datetimeUtils'

interface Props {
  modelValue?: string | null
  isPk?: boolean
  showCurrentDateOption?: boolean | 'disabled'
}

const { modelValue, isPk } = defineProps<Props>()

const emit = defineEmits(['update:modelValue', 'currentDate'])

const { t } = useI18n()

const { showNull, isMobileMode } = useGlobal()

const columnMeta = inject(ColumnInj, null)!

const cellAriaLabel = useCellAriaLabel()

const readOnly = inject(ReadonlyInj, ref(false))

const rawReadOnly = inject(RawReadonlyInj, ref(false))

const isEditColumn = inject(EditColumnInj, ref(false))

const active = inject(ActiveCellInj, ref(false))

const editable = inject(EditModeInj, ref(false))

const isGrid = inject(IsGridInj, ref(false))

const canvasSelectCell = inject(CanvasSelectCellInj, null)

const isForm = inject(IsFormInj, ref(false))

const isSurveyForm = inject(IsSurveyFormInj, ref(false))

const isExpandedForm = inject(IsExpandedFormOpenInj, ref(false))

const { isRtl } = useRtl()

const isDateInvalid = ref(false)

const datePickerRef = ref<HTMLInputElement>()

const dateFormat = computed(() => parseProp(columnMeta?.value?.meta)?.date_format ?? 'YYYY-MM-DD')

const isJalali = computed(() => isJalaliFormat(dateFormat.value))

const picker = computed(() => (isDateMonthFormat(dateFormat.value) ? 'month' : ''))

// Parse a user-typed date string into a Gregorian dayjs, honouring the Jalali
// calendar when the column format is Jalali. Returns null when it can't be parsed.
function parseTypedDate(str: string): dayjs.Dayjs | null {
  if (isJalali.value) {
    const g = parseJalaliToGregorian(str, dateFormat.value)
    if (!g) return null
    return dayjs(`${g.y}-${String(g.m).padStart(2, '0')}-${String(g.d).padStart(2, '0')}`)
  }
  // parseDateWithFormat also accepts unpadded input (e.g. "5/5/2026" for an
  // MM/DD/YYYY column) so typing an unpadded date normalizes like a padded one.
  const parsed = parseDateWithFormat(str, dateFormat.value)
  return parsed.isValid() ? parsed : null
}

const isClearedInputMode = ref<boolean>(false)

const open = ref<boolean>(false)

const tempDate = ref<dayjs.Dayjs | undefined>()

// Typed text that doesn't parse (e.g. 2023-02-30); Enter keeps the stored value.
const isTypedInvalid = ref(false)

const canvasCellEventData = inject(CanvasCellEventDataInj, reactive<CanvasCellEventDataInjType>({}))

const localState = computed({
  get() {
    if (!modelValue || isClearedInputMode.value) {
      return undefined
    }

    if (!dayjs(modelValue).isValid()) {
      const parsedDate = parseFlexibleDate(modelValue)
      if (parsedDate) {
        return parsedDate
      }

      isDateInvalid.value = true
      return undefined
    }

    // Stored values are always Gregorian ISO; parse them as Gregorian even for
    // Jalali columns (the Jalali conversion happens at display/format time).
    const value = parseStoredDate(modelValue)

    return value
  },
  set(val?: dayjs.Dayjs) {
    isClearedInputMode.value = false

    saveChanges(val)

    open.value = false
  },
})

const savingValue = ref()

// Cleared from outside: the same value can be entered again
watch(
  () => modelValue,
  (value) => {
    if (value) return
    savingValue.value = null
    // Leaving the field would save it again
    tempDate.value = undefined
  },
)

function saveChanges(val?: dayjs.Dayjs) {
  if (!val) {
    if (savingValue.value === val && !ncIsUndefined(val)) {
      return
    }

    savingValue.value = null
    emit('update:modelValue', null)
    return
  }

  if (picker.value === 'month') {
    // reset day to the 1st of the month — in Jalali space for Jalali columns.
    // The Gregorian 1st usually falls inside the *previous* Jalali month, so
    // dayjs(val).date(1) would silently store the wrong month for Jalali.
    val = isJalali.value ? jalaliStartOfMonth(dayjs(val)) : dayjs(val).date(1)
  }

  if (val.isValid()) {
    const formattedValue = val?.format('YYYY-MM-DD')

    if (savingValue.value === formattedValue) {
      return
    }

    savingValue.value = formattedValue
    emit('update:modelValue', formattedValue)
  }
}

watchEffect(() => {
  if (localState.value) {
    tempDate.value = localState.value
  }
})

const handleUpdateValue = (e: Event, save = false, valueToSave?: dayjs.Dayjs) => {
  const targetValue = valueToSave || (e.target as HTMLInputElement).value
  isTypedInvalid.value = false

  if (!targetValue) {
    tempDate.value = undefined
    return
  }
  const value = typeof targetValue === 'string' ? parseTypedDate(targetValue) : dayjs(targetValue, dateFormat.value)

  isTypedInvalid.value = !value?.isValid()
  // Drop the date an earlier keystroke parsed to, so unmount doesn't save it.
  if (isTypedInvalid.value) tempDate.value = localState.value

  if (value?.isValid()) {
    tempDate.value = value

    if (save) {
      saveChanges(value)
    }
  }
}

const randomClass = `picker_${Math.floor(Math.random() * 99999)}`

onClickOutside(datePickerRef, (e) => {
  if ((e.target as HTMLElement)?.closest(`.${randomClass}, .nc-${randomClass}`)) return

  datePickerRef.value?.blur?.()
  open.value = false
})

const onBlur = (e) => {
  const value = (e?.target as HTMLInputElement)?.value
  if (value && parseTypedDate(value)?.isValid()) {
    handleUpdateValue(e, true)
  }

  if (
    (e?.relatedTarget as HTMLElement)?.closest(`.${randomClass}, .nc-${randomClass}`) ||
    (e?.target as HTMLElement)?.closest(`.${randomClass}, .nc-${randomClass}`)
  ) {
    return
  }

  open.value = false
}

const onFocus = () => {
  open.value = true
}

watch(
  open,
  (next) => {
    if (next) {
      editable.value = true
      datePickerRef.value?.focus?.()

      onClickOutside(document.querySelector(`.${randomClass}`)! as HTMLDivElement, (e) => {
        if ((e?.target as HTMLElement)?.closest(`.nc-${randomClass}`)) {
          return
        }
        open.value = false
      })
    } else {
      isClearedInputMode.value = false
    }
  },
  { flush: 'post' },
)

const placeholder = computed(() => {
  if (
    ((isForm.value || isExpandedForm.value) && !isDateInvalid.value) ||
    (isGrid.value && !showNull.value && !isDateInvalid.value && !isSystemColumn(columnMeta.value) && active.value) ||
    isEditColumn.value
  ) {
    return dateFormat.value
  } else if (modelValue === null && showNull.value) {
    return t('general.null').toUpperCase()
  } else if (isDateInvalid.value) {
    return t('msg.invalidDate')
  } else {
    return ''
  }
})

const isOpen = computed(() => {
  if (readOnly.value) return false

  return (readOnly.value || (localState.value && isPk)) && !active.value && !editable.value ? false : open.value
})

const cellClickHook = inject(CellClickHookInj, null)

const cellClickHandler = () => {
  if (readOnly.value || open.value) return

  open.value = active.value || editable.value
}

onBeforeUnmount(() => {
  if (tempDate.value && tempDate.value.isValid() && !localState.value?.isSame(tempDate.value)) {
    saveChanges(tempDate.value)
  }
})

onMounted(() => {
  cellClickHook?.on(cellClickHandler)
})

onUnmounted(() => {
  cellClickHook?.off(cellClickHandler)
})

const clickHandler = () => {
  if (cellClickHook) {
    return
  }
  cellClickHandler()
}

/** Escape drops what was typed; blur and unmount would save it otherwise. */
function cancelTyping(e: KeyboardEvent) {
  ;(e.target as HTMLInputElement).value = localState.value?.format(dateFormat.value) ?? ''
  tempDate.value = localState.value
}

const handleKeydown = (e: KeyboardEvent, _open?: boolean) => {
  if (e.key !== 'Enter' && e.key !== 'Tab') {
    e.stopPropagation()
  }

  switch (e.key) {
    case 'Enter':
      e.preventDefault()
      if (isSurveyForm.value) {
        e.stopPropagation()
      }
      if (isTypedInvalid.value) {
        isTypedInvalid.value = false
        isClearedInputMode.value = false
        ;(e.target as HTMLInputElement).value = localState.value?.format(dateFormat.value) ?? ''
      } else {
        localState.value = tempDate.value ?? dayjs(new Date())
      }
      open.value = !_open

      if (!open.value) {
        editable.value = false
        if (isGrid.value && !isExpandedForm.value && !isEditColumn.value) {
          datePickerRef.value?.blur?.()
        }
      }
      return
    case 'Escape':
      cancelTyping(e)
      if (canvasSelectCell) {
        canvasSelectCell.trigger()
        return
      }
      if (_open) {
        open.value = false
        editable.value = false
        if (isGrid.value && !isExpandedForm.value && !isEditColumn.value) {
          datePickerRef.value?.blur?.()
        }
      } else {
        editable.value = false

        datePickerRef.value?.blur?.()
      }

      return

    case 'Tab':
      // Closing re-renders the input with the stored value before blur runs, so commit typed text here
      if ((e.target as HTMLInputElement).value !== (localState.value?.format(dateFormat.value) ?? '')) {
        handleUpdateValue(e, true)
      }
      open.value = false
      if (isGrid.value) {
        editable.value = false
        datePickerRef.value?.blur?.()
      }

      return
    default:
      if (!_open && /^[0-9a-z]$/i.test(e.key)) {
        open.value = true
      }
  }
}

useSelectedCellKeydownListener(
  active,
  (e) => {
    if (e.altKey || e.shiftKey) {
      return
    }

    if (e.metaKey || e.ctrlKey) {
      if (e.key === ';') {
        if (isGrid.value && !isExpandedForm.value && !isEditColumn.value) {
          localState.value = dayjs(new Date())
          e.preventDefault()
        }
      } else return
    }

    if (!isOpen.value && datePickerRef.value && /^[0-9a-z]$/i.test(e.key)) {
      isClearedInputMode.value = true
      datePickerRef.value.focus()
      editable.value = true
      open.value = true
    }

    if (!isOpen.value && e.key === 'Enter') {
      editable.value = true
      open.value = true
    }
  },
  {
    immediate: true,
    isGridCell: true,
  },
)

function handleSelectDate(value?: dayjs.Dayjs) {
  tempDate.value = value
  localState.value = value
  open.value = false
}

const currentDate = ($event) => {
  emit('currentDate', $event)
  open.value = false
}

const isCanvasInjected = inject(IsCanvasInjectionInj, false)
const isUnderLookup = inject(IsUnderLookupInj, ref(false))
onMounted(() => {
  if (isGrid.value && isCanvasInjected && !isExpandedForm.value && !isEditColumn.value && !isUnderLookup.value) {
    open.value = true
    forcedNextTick(() => {
      const key = canvasCellEventData.keyboardKey
      if (key && isSinglePrintableKey(key) && datePickerRef.value) {
        datePickerRef.value.value = key
      }
      open.value = true
    })
  }
})
</script>

<template>
  <NcDropdown
    :visible="isOpen"
    :align="isExpandedForm ? { offset: [isRtl ? 4 : -4, 11] } : undefined"
    :placement="isExpandedForm && isRtl ? 'bottomRight' : 'bottomLeft'"
    :auto-close="false"
    :trigger="['click']"
    class="nc-cell-field"
    :class="[`nc-${randomClass}`, { 'nc-null': modelValue === null && showNull }]"
    :overlay-class-name="`${randomClass} nc-picker-date ${open ? 'active' : ''} !min-w-[260px]`"
  >
    <div
      v-bind="$attrs"
      :title="localState?.format(dateFormat)"
      class="nc-date-picker h-full flex items-center justify-between ant-picker-input relative"
    >
      <input
        v-if="!rawReadOnly"
        ref="datePickerRef"
        :aria-label="cellAriaLabel"
        type="text"
        :value="localState?.format(dateFormat) ?? ''"
        :placeholder="placeholder"
        class="nc-date-input border-none outline-none !text-current bg-transparent focus:!border-none focus:!outline-none focus:!ring-transparent"
        :readonly="readOnly || !!isMobileMode"
        @blur="onBlur"
        @focus="onFocus"
        @keydown="handleKeydown($event, open)"
        @mouseup.stop
        @mousedown.stop
        @click="clickHandler"
        @input="handleUpdateValue"
      />
      <span v-else>
        {{ localState?.format(dateFormat) ?? '' }}
      </span>

      <GeneralIcon
        v-if="localState && !readOnly"
        icon="closeCircle"
        class="nc-clear-date-icon nc-action-icon absolute right-0 rtl:right-auto rtl:left-0 top-[50%] transform -translate-y-1/2 invisible cursor-pointer"
        @click.stop="handleSelectDate()"
      />
    </div>

    <template #overlay>
      <div class="w-[256px]">
        <NcDatePicker
          v-if="picker === 'month'"
          v-model:page-date="tempDate"
          v-model:selected-date="localState"
          :is-open="isOpen"
          :is-jalali="isJalali"
          type="month"
          size="medium"
          :show-current-date-option="showCurrentDateOption"
          @current-date="currentDate"
        />
        <NcDatePicker
          v-else
          v-model:page-date="tempDate"
          :is-open="isOpen"
          :is-jalali="isJalali"
          :selected-date="localState"
          type="date"
          size="medium"
          :show-current-date-option="showCurrentDateOption"
          @update:selected-date="handleSelectDate"
          @current-date="currentDate"
        />
      </div>
    </template>
  </NcDropdown>
</template>

<style scoped lang="scss">
.nc-cell-field {
  &:hover .nc-clear-date-icon {
    @apply visible;
  }
}
</style>
