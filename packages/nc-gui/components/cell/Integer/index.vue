<script setup lang="ts">
import type { VNodeRef } from '@vue/runtime-core'
import {
  SeparatorType,
  abbreviateNumber,
  formatNumberWithSeparator,
  getSeparatorChars,
  parseIntValue,
  resolveColumnSeparator,
  shouldAbbreviateNumber,
  unsafeIntegerString,
} from 'nocodb-sdk'

interface Props {
  // when we set a number, then it is number type
  // for sqlite, when we clear a cell or empty the cell, it returns ""
  // otherwise, it is null type
  modelValue?: number | null | string
  location?: 'cell' | 'filter'
}

interface Emits {
  (event: 'update:modelValue', model: number): void
}

const props = defineProps<Props>()

const emits = defineEmits<Emits>()

const { showNull } = useGlobal()

const editEnabled = inject(EditModeInj, ref(false))

const isEditColumn = inject(EditColumnInj, ref(false))

const readOnly = inject(ReadonlyInj, ref(false))

const isExpandedFormOpen = inject(IsExpandedFormOpenInj, ref(false))!

const isForm = inject(IsFormInj, ref(false))

const column = inject(ColumnInj, null)!

const cellAriaLabel = useCellAriaLabel()

const _vModel = useVModel(props, 'modelValue', emits)

const { getCurrentCopiedCellClipboardData } = useNcClipboardData()

const displayValue = computed(() => {
  if (_vModel.value === null) return null

  if (isNaN(Number(_vModel.value))) return null

  // a BIGINT past 2^53 is a string; Number() would round it
  if (unsafeIntegerString(_vModel.value) !== null) return parseIntValue(_vModel.value, column.value)

  const colMeta = parseProp(column.value.meta)

  if (shouldAbbreviateNumber(colMeta)) {
    return abbreviateNumber(Number(_vModel.value), colMeta)
  }

  const separator = resolveColumnSeparator(colMeta)

  if (separator === SeparatorType.Locale) {
    return Number(_vModel.value).toLocaleString()
  }

  const { thousandSeparator } = getSeparatorChars(separator)

  if (!thousandSeparator) {
    return Number(_vModel.value)
  }

  return formatNumberWithSeparator(Number(_vModel.value), thousandSeparator, '.')
})

const vModel = computed({
  get: () => _vModel.value,
  set: (value) => {
    // a BIGINT past 2^53 stays a string; Number() would round it
    const big = unsafeIntegerString(value)
    if (value === '') {
      // if we clear / empty a cell in sqlite,
      // the value is considered as ''
      _vModel.value = null
    } else if (big !== null) {
      _vModel.value = big
    } else if (isForm.value && !isEditColumn.value) {
      _vModel.value = isNaN(Number(value)) ? value : Number(value)
    } else {
      // what v-model's number cast did, which the input no longer uses
      const parsed = typeof value === 'string' ? parseFloat(value) : value
      _vModel.value = typeof parsed === 'number' && isNaN(parsed) ? value : parsed
    }
  },
})

const inputType = computed(() => (isForm.value && !isEditColumn.value && props.location !== 'filter' ? 'text' : 'number'))

const focus: VNodeRef = (el) =>
  !isExpandedFormOpen.value && !isEditColumn.value && !isForm.value && (el as HTMLInputElement)?.focus()

function onKeyDown(e: any) {
  const cmdOrCtrl = isMac() ? e.metaKey : e.ctrlKey
  if (cmdOrCtrl && !e.altKey) {
    switch (e.keyCode) {
      case 90: {
        e.stopPropagation()
        break
      }
    }
  }
  if (e.key === '.') {
    return e.preventDefault()
  }

  if (e.key === 'ArrowDown') {
    e.preventDefault()
    // Move the cursor to the end of the input
    e.target.type = 'text'
    e.target?.setSelectionRange(e.target.value.length, e.target.value.length)
    e.target.type = 'number'
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()

    e.target.type = 'text'
    e.target?.setSelectionRange(0, 0)
    e.target.type = 'number'
  }
}

const onPaste = (e: ClipboardEvent) => {
  const value = e.clipboardData?.getData('text/plain')
  if (!value) return

  const storedData = getCurrentCopiedCellClipboardData(value)
  if (storedData) {
    const clipboardItem = storedData.dbCellValueArr?.[0]?.[0]
    if (clipboardItem !== undefined && clipboardItem !== null && !isNaN(Number(clipboardItem))) {
      e.preventDefault()
      e.stopPropagation()
      vModel.value = unsafeIntegerString(String(clipboardItem)) ?? parseInt(String(clipboardItem), 10)
    }
  }
  // Fall through to browser native paste for external clipboard
}
</script>

<template>
  <!-- eslint-disable vue/use-v-on-exact -->
  <input
    v-if="!readOnly && editEnabled"
    :ref="focus"
    :value="vModel"
    :aria-label="cellAriaLabel"
    class="nc-cell-field outline-none py-1 border-none w-full h-full"
    :type="inputType"
    style="letter-spacing: 0.06rem"
    @input="vModel = ($event.target as HTMLInputElement).value"
    @blur="editEnabled = false"
    @paste="onPaste"
    @keydown="onKeyDown"
    @keydown.down.stop
    @keydown.left.stop
    @keydown.right.stop
    @keydown.up.stop
    @keydown.delete.stop
    @keydown.alt.stop
    @selectstart.capture.stop
    @mousedown.stop
  />
  <span v-else-if="vModel === null && showNull" class="nc-cell-field nc-null uppercase">{{ $t('general.null') }}</span>
  <span v-else class="nc-cell-field">{{ displayValue }}</span>
</template>

<style scoped lang="scss">
input[type='number']:focus,
input[type='text']:focus {
  @apply ring-transparent;
}

/* Chrome, Safari, Edge, Opera */
input::-webkit-outer-spin-button,
input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

/* Firefox */
input[type='number'] {
  -moz-appearance: textfield;
}
</style>
