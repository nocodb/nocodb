<script lang="ts" setup>
import type { ColumnType } from 'nocodb-sdk'
import { isVirtualCol } from 'nocodb-sdk'
import type { Component } from 'vue'
import {
  CellCheckboxReadonly,
  CellColourReadonly,
  CellCurrencyReadonly,
  CellDateReadonly,
  CellDateTimeReadonly,
  CellDecimalReadonly,
  CellDurationReadonly,
  CellEmailReadonly,
  CellFloatReadonly,
  CellIntegerReadonly,
  CellMultiSelect,
  CellPercentReadonly,
  CellPhoneNumberReadonly,
  CellRatingReadonly,
  CellSingleSelect,
  CellTextAreaDisplay,
  CellTextReadonly,
  CellTimeReadonly,
  CellUUID,
  CellUrlReadonly,
  CellYearReadonly,
  LazyCellUser,
} from '#components'
import type { CellRenderContext, CellRenderType } from '~/utils/cellRenderUtils'

// Read-only cell for display surfaces (cards); types without a display component fall back to SmartsheetCell.
interface Props {
  column: ColumnType
  modelValue: any
  row?: Row
}

const props = defineProps<Props>()

const emit = defineEmits(['update:modelValue'])

const column = toRef(props, 'column')

const meta = inject(MetaInj, ref())

const isForm = inject(IsFormInj, ref(false))

const isGrid = inject(IsGridInj, ref(false))

const isCalendar = inject(IsCalendarInj, ref(false))

const isSurveyForm = inject(IsSurveyFormInj, ref(false))

const isEditColumnMenu = inject(EditColumnInj, ref(false))

const isExpandedFormOpen = inject(IsExpandedFormOpenInj, ref(false))

const isUnderLTAR = inject(IsUnderLTARInj, ref(false))

const isUnderLookup = inject(IsUnderLookupInj, ref(false))

const isPublic = inject(IsPublicInj, ref(false))

const isUnderFormula = inject(IsUnderFormulaInj, ref(false))

const isVirtual = computed(() => isVirtualCol(column.value))

const baseStore = useBase()

const abstractType = computed(() => {
  if (isVirtual.value) return undefined
  return baseStore.getSqlUiBySourceId(meta.value?.source_id || column.value?.source_id)?.getAbstractType(column.value)
})

const cellType = computed(() => (isVirtual.value ? undefined : getCellRenderType(column.value, abstractType.value)))

// Display components only replace what SmartsheetCell renders read-only on a non-editing surface.
const displayComponents: Partial<Record<CellRenderType, Component>> = {
  checkbox: CellCheckboxReadonly,
  yearPicker: CellYearReadonly,
  datePicker: CellDateReadonly,
  dateTimePicker: CellDateTimeReadonly,
  timePicker: CellTimeReadonly,
  rating: CellRatingReadonly,
  duration: CellDurationReadonly,
  email: CellEmailReadonly,
  url: CellUrlReadonly,
  phoneNumber: CellPhoneNumberReadonly,
  percent: CellPercentReadonly,
  currency: CellCurrencyReadonly,
  colour: CellColourReadonly,
  decimal: CellDecimalReadonly,
  float: CellFloatReadonly,
  integer: CellIntegerReadonly,
  text: CellTextReadonly,
  textarea: CellTextAreaDisplay,
  uuid: CellUUID,
  singleSelect: CellSingleSelect,
  multiSelect: CellMultiSelect,
  user: LazyCellUser,
}

const isDisplaySurface = computed(
  () => !isLegacyCellDisplay && !isForm.value && !isExpandedFormOpen.value && !isEditColumnMenu.value,
)

const displayComponent = computed(() => {
  if (!isDisplaySurface.value || !cellType.value) return undefined
  // Under a formula, Long Text renders its editable textarea branch.
  if (cellType.value === 'textarea' && isUnderFormula.value) return undefined
  return displayComponents[cellType.value]
})

// Same context SmartsheetCell gives its read-only children.
provide(ColumnInj, column)

provide(EditModeInj, ref(false))

provide(ActiveCellInj, ref(false))

provide(ReadonlyInj, ref(true))

provide(IsAllowedInj, ref(true))

const { currentRow } = useSmartsheetRowStoreOrThrow()

const { generatingRows, generatingColumns } = useNocoAi()

const { showNull } = useGlobal()

const isGenerating = computed(() => {
  if (!displayComponent.value || !meta.value?.columns || !column.value.id) return false
  const pk = extractPkFromRow(currentRow.value?.row, meta.value.columns)
  return !!pk && generatingRows.value.includes(pk) && generatingColumns.value.includes(column.value.id)
})

const showNullComponent = computed(() => props.modelValue === null && isShowNullField(column.value) && showNull.value)

const renderContext = computed<CellRenderContext>(() => ({
  isForm: isForm.value,
  isGrid: isGrid.value,
  isCalendar: isCalendar.value,
  isSurveyForm: isSurveyForm.value,
  isEditColumnMenu: isEditColumnMenu.value,
  isExpandedFormOpen: isExpandedFormOpen.value,
  isUnderLTAR: isUnderLTAR.value,
  isUnderLookup: isUnderLookup.value,
  isPublic: isPublic.value,
}))

const cellClassName = computed(() => {
  if (!displayComponent.value) return ''
  return getCellClassName(column.value, cellType.value!, renderContext.value, {
    isNumericField: isNumericFieldType(column.value, abstractType.value),
  })
})

const showLockedOverlay = computed(
  () => !!displayComponent.value && showCellLockedOverlay(column.value, cellType.value!, renderContext.value, true),
)

const localEditEnabled = ref(false)

const displayProps = computed(() => {
  switch (cellType.value) {
    case 'percent':
      return {
        'localEditEnabled': localEditEnabled.value,
        'onUpdate:localEditEnabled': (v: boolean) => (localEditEnabled.value = v),
      }
    case 'dateTimePicker':
      return { isUpdatedFromCopyNPaste: currentRow.value?.rowMeta?.isUpdatedFromCopyNPaste }
    case 'singleSelect':
    case 'multiSelect':
      return { showReadonlyField: true, disableOptionCreation: false }
    case 'user':
      return { showReadonlyField: true }
    default:
      return {}
  }
})
</script>

<template>
  <SmartsheetVirtualCell
    v-if="isVirtual"
    :model-value="modelValue"
    :column="column"
    :row="row"
    :display-only="isDisplaySurface"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <SmartsheetCell
    v-else-if="!displayComponent"
    :model-value="modelValue"
    :column="column"
    :edit-enabled="false"
    :read-only="true"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <SmartsheetCellShell v-else :cell-class="[cellClassName, { 'nc-under-ltar': isUnderLTAR }]">
    <div v-if="isGenerating" class="nc-cell-field flex items-center gap-2 w-full">
      <GeneralLoader />
      <NcTooltip class="truncate max-w-[calc(100%_-_24px)]" show-on-truncate-only>
        <template #title> {{ $t('general.generating') }} </template>
        {{ $t('general.generating') }}
      </NcTooltip>
    </div>
    <CellNull v-else-if="showNullComponent" />
    <component :is="displayComponent" v-else :model-value="modelValue" v-bind="displayProps" />

    <div v-if="showLockedOverlay" class="nc-locked-overlay" />
  </SmartsheetCellShell>
</template>
