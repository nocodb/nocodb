<script lang="ts" setup>
import type { ColumnType } from 'nocodb-sdk'
import { NavigateDir } from '~/lib/enums'
import type { CellRenderContext } from '~/utils/cellRenderUtils'

interface Props {
  column: ColumnType
  modelValue: any
  editEnabled: boolean
  readOnly?: boolean
  rowIndex?: number
  active?: boolean
  virtual?: boolean
  path?: Array<number>
  isAllowed?: boolean
}

const props = defineProps<Props>()

const emit = defineEmits(['update:modelValue', 'save', 'navigate', 'update:editEnabled', 'update:cdf', 'saveWithState'])

const column = toRef(props, 'column')

const meta = inject(MetaInj, ref())

const active = toRef(props, 'active', false)

const path = toRef(props, 'path', [])

const readOnly = toRef(props, 'readOnly', false)

const isAllowed = toRef(props, 'isAllowed', true)

provide(ColumnInj, column)

provide(
  FormFieldAutocompleteInj,
  computed(() => {
    const val = parseProp(column.value.meta)?.autocomplete as string | undefined
    // Chrome ignores autocomplete="off" for fields it recognises (name, email, address, etc.)
    // Using a non-standard value like "nope" forces all browsers to actually disable autofill
    return val === 'off' ? 'nope' : val
  }),
)

const editEnabled = useVModel(props, 'editEnabled', emit)

const localEditEnabled = ref(false)

provide(EditModeInj, editEnabled)

provide(ActiveCellInj, active)

provide(ReadonlyInj, readOnly)

provide(IsAllowedInj, isAllowed)

const isForm = inject(IsFormInj, ref(false))

const isUnderLTAR = inject(IsUnderLTARInj, ref(false))

const isUnderLookup = inject(IsUnderLookupInj, ref(false))

const isLinkRecordDropdown = inject(IsLinkRecordDropdownInj, ref(false))

const isGrid = inject(IsGridInj, ref(false))

const isPublic = inject(IsPublicInj, ref(false))

const isSurveyForm = inject(IsSurveyFormInj, ref(false))

const isCalendar = inject(IsCalendarInj, ref(false))

const isEditColumnMenu = inject(EditColumnInj, ref(false))

const isExpandedFormOpen = inject(IsExpandedFormOpenInj, ref(false))

const { currentRow, state } = useSmartsheetRowStoreOrThrow()

const baseStore = useBase()

const { generatingRows, generatingColumns } = useNocoAi()

const { showNull } = useGlobal()

const pk = computed(() => {
  if (!meta.value?.columns) return
  return extractPkFromRow(currentRow.value?.row, meta.value.columns)
})

const isGenerating = computed(
  () =>
    pk.value && column.value.id && generatingRows.value.includes(pk.value) && generatingColumns.value.includes(column.value.id),
)

const sqlUi = computed(() => baseStore.getSqlUiBySourceId(meta.value?.source_id || column.value?.source_id))

const abstractType = computed(() => column.value && sqlUi.value?.getAbstractType(column.value))

const NOT_SAVED = Symbol('notSaved')

// Value last sent with a save, so the unmount save does not repeat a write still in flight
let lastSavedValue: unknown = NOT_SAVED

const emitSave = () => {
  lastSavedValue = currentRow.value.row?.[column.value.title]
  emit('save', [currentRow.value, column.value.title, state.value, undefined, undefined, path.value])
}

const syncValue = useDebounceFn(
  () => {
    currentRow.value.rowMeta.changed = false
    // Esc cancelled the edit before this fired: nothing to save.
    if (currentRow.value.rowMeta.skipPendingAutosave) {
      delete currentRow.value.rowMeta.skipPendingAutosave
      return
    }
    currentRow.value.rowMeta.autosavedDuringEdit = true
    emitSave()
  },
  500,
  { maxWait: 2000 },
)

const isRlsEnabled = computed(() => parseProp(meta.value?.meta)?.is_rls_enabled === true)

const isCanvasInjected = inject(IsCanvasInjectionInj, false)

onBeforeUnmount(() => {
  if (!isCanvasInjected) return
  const value = currentRow.value.row?.[column.value.title]
  // Esc after an autosave: send the restored value even if the stored copy hasn't caught up yet.
  const writeBack = !!currentRow.value.rowMeta.writeBackOnClose
  delete currentRow.value.rowMeta.writeBackOnClose
  if (!writeBack && (currentRow.value.oldRow?.[column.value.title] === value || lastSavedValue === value)) return
  currentRow.value.rowMeta.changed = false
  emitSave()
})

// Non-canvas RLS: save on blur (when editEnabled goes true → false)
watch(editEnabled, (newVal, oldVal) => {
  if (!isRlsEnabled.value || isCanvasInjected) return
  if (oldVal && !newVal && currentRow.value.rowMeta.changed) {
    currentRow.value.rowMeta.changed = false
    emitSave()
  }
})

let saveTimer: number

const updateWhenEditCompleted = () => {
  if (editEnabled.value) {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = window.setTimeout(updateWhenEditCompleted, 500)
  } else {
    emitSave()
  }
}

const vModel = computed({
  get: () => {
    return props.modelValue
  },
  set: (val) => {
    if (isEditColumnMenu.value) {
      emit('update:cdf', val)
    } else if (val !== props.modelValue) {
      currentRow.value.rowMeta.changed = true

      // Clear error on value change
      if (currentRow.value.rowMeta.errors?.[column.value.title]) {
        delete currentRow.value.rowMeta.errors[column.value.title]
      }

      emit('update:modelValue', val)

      // For date, time and year cells, directly update the row data so it's in sync
      // even if the parent can't process the emit (e.g. during canvas unmount when editEnabled is null)
      if (
        (isDate(column.value, abstractType.value) ||
          isDateTime(column.value, abstractType.value) ||
          isTime(column.value, abstractType.value) ||
          isYear(column.value, abstractType.value)) &&
        currentRow.value.row &&
        column.value.title
      ) {
        currentRow.value.row[column.value.title] = val
      }

      if (column.value.pk || column.value.unique) {
        updateWhenEditCompleted()
      } else if (isAutoSaved(column.value) && isRlsEnabled.value) {
        // RLS enabled: skip debounced auto-save to prevent row disappearing mid-edit.
        // Save will happen on blur (editEnabled watcher) or cell unmount (canvas).
      } else if (isAutoSaved(column.value)) {
        syncValue()
      } else if (!isManualSaved(column.value)) {
        emitSave()
      }
    }
  },
})

const navigate = (dir: NavigateDir, e: KeyboardEvent) => {
  if (e.isComposing || e.keyCode === 229) return

  if (isJSON(column.value)) return

  if (currentRow.value.rowMeta.changed || currentRow.value.rowMeta.new) {
    currentRow.value.rowMeta.changed = false
  }
  emit('navigate', dir)

  if (!isForm.value) e.stopImmediatePropagation()
}

const isNumericField = computed(() => {
  return isNumericFieldType(column.value, abstractType.value)
})

// disable contexxtmenu event propagation when cell is in
// editable state and typable (e.g. text area)
// this is to prevent the custom grid view context menu from opening
const onContextmenu = (e: MouseEvent) => {
  if (props.editEnabled && isTypableInputColumn(column.value)) {
    e.stopPropagation()
  }
}

const showCurrentDateOption = computed(() => {
  if (!isEditColumnMenu.value || (!isDate(column.value, abstractType.value) && !isDateTime(column.value, abstractType.value)))
    return false

  return sqlUi.value?.getCurrentDateDefault?.(column.value) ? true : 'disabled'
})

const currentDate = () => {
  vModel.value = sqlUi.value?.getCurrentDateDefault?.(column.value)
}

const isPrimaryKeyCol = computed(() => isPrimaryKey(column.value))

const cellType = computed(() => getCellRenderType(column.value, abstractType.value))

const showNullComponent = computed(() => {
  return (readOnly.value || !editEnabled.value) && vModel.value === null && isShowNullField(column.value) && showNull.value
})

const showReadonlyField = computed(() => {
  if (column.value.readonly) return true

  // AutoNumber values are always read-only (DB-managed sequence)
  if (isAutoNumber(column.value)) return true

  switch (cellType.value) {
    case 'currency': {
      return !((!readOnly.value && editEnabled.value) || (isForm && !isEditColumnMenu.value && editEnabled.value))
    }

    case 'percent': {
      if (isUnderLookup.value && !isLinkRecordDropdown.value) return true

      return !(
        (!readOnly.value && editEnabled.value) ||
        (isExpandedFormOpen.value && (localEditEnabled.value || parseProp(column.value?.meta).is_progress))
      )
    }

    case 'checkbox':
    case 'rating': {
      return readOnly.value
    }

    case 'uuid': {
      return true // UUID is always read-only
    }

    case 'singleSelect':
    case 'multiSelect':
    case 'user': {
      return readOnly.value || !(active.value || editEnabled.value || isForm.value)
    }

    case 'datePicker':
    case 'dateTimePicker':
    case 'timePicker':
    case 'yearPicker': {
      return readOnly.value || !(active.value || editEnabled.value)
    }

    default: {
      return readOnly.value || !editEnabled.value
    }
  }
})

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

const showLockedOverlay = computed(() => showCellLockedOverlay(column.value, cellType.value, renderContext.value, readOnly.value))

const cellClassName = computed(() =>
  getCellClassName(column.value, cellType.value, renderContext.value, {
    virtual: props.virtual,
    isNumericField: isNumericField.value,
  }),
)
</script>

<template>
  <SmartsheetCellShell
    :cell-class="[cellClassName, { 'nc-under-ltar': isUnderLTAR }]"
    @contextmenu="onContextmenu"
    @keydown.enter.exact="navigate(NavigateDir.NEXT, $event)"
    @keydown.shift.enter.exact="navigate(NavigateDir.PREV, $event)"
  >
    <template v-if="column">
      <div v-if="isGenerating" class="nc-cell-field flex items-center gap-2 w-full">
        <GeneralLoader />
        <NcTooltip class="truncate max-w-[calc(100%_-_24px)]" show-on-truncate-only>
          <template #title> {{ $t('general.generating') }} </template>
          {{ $t('general.generating') }}
        </NcTooltip>
      </div>
      <CellNull v-else-if="showNullComponent" />
      <CellAI v-else-if="cellType === 'ai'" v-model="vModel" @save="emitSave" />
      <CellTextArea v-else-if="cellType === 'textarea'" v-model="vModel" :virtual="props.virtual" />

      <CellGeoData v-else-if="cellType === 'geoData'" v-model="vModel" />

      <CellUUID v-else-if="cellType === 'uuid'" v-model="vModel" />

      <template v-else-if="cellType === 'checkbox'">
        <CellCheckboxReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellCheckboxEditor v-else v-model="vModel" />
      </template>

      <template v-else-if="cellType === 'yearPicker'">
        <CellYearReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellYearEditor v-else v-model="vModel" :is-pk="isPrimaryKeyCol" />
      </template>

      <template v-else-if="cellType === 'datePicker'">
        <CellDateReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellDateEditor
          v-else
          v-model="vModel"
          :is-pk="isPrimaryKeyCol"
          :show-current-date-option="showCurrentDateOption"
          @current-date="currentDate"
        />
      </template>

      <template v-else-if="cellType === 'dateTimePicker'">
        <CellDateTimeReadonly
          v-if="showReadonlyField"
          :model-value="vModel"
          :is-updated-from-copy-n-paste="currentRow.rowMeta.isUpdatedFromCopyNPaste"
        />
        <CellDateTimeEditor
          v-else
          v-model="vModel"
          :is-pk="isPrimaryKeyCol"
          :is-updated-from-copy-n-paste="currentRow.rowMeta.isUpdatedFromCopyNPaste"
          :show-current-date-option="showCurrentDateOption"
          @current-date="currentDate"
        />
      </template>

      <LazyCellAttachment
        v-else-if="cellType === 'attachment'"
        ref="attachmentCell"
        v-model="vModel"
        :row-index="props.rowIndex"
      />

      <CellSingleSelect
        v-else-if="cellType === 'singleSelect'"
        v-model="vModel"
        :disable-option-creation="isEditColumnMenu"
        :row-index="props.rowIndex"
        :show-readonly-field="showReadonlyField"
      />

      <CellMultiSelect
        v-else-if="cellType === 'multiSelect'"
        v-model="vModel"
        :disable-option-creation="isEditColumnMenu"
        :row-index="props.rowIndex"
        :show-readonly-field="showReadonlyField"
      />

      <template v-else-if="cellType === 'timePicker'">
        <CellTimeReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellTimeEditor v-else v-model="vModel" :is-pk="isPrimaryKeyCol" />
      </template>

      <template v-else-if="cellType === 'rating'">
        <CellRatingReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellRatingEditor v-else v-model="vModel" />
      </template>

      <template v-else-if="cellType === 'duration'">
        <CellDurationReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellDurationEditor v-else v-model="vModel" />
      </template>

      <template v-else-if="cellType === 'email'">
        <CellEmailReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellEmailEditor v-else v-model="vModel" />
      </template>

      <template v-else-if="cellType === 'url'">
        <CellUrlReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellUrlEditor v-else v-model="vModel" />
      </template>

      <template v-else-if="cellType === 'phoneNumber'">
        <CellPhoneNumberReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellPhoneNumberEditor v-else v-model="vModel" />
      </template>

      <template v-else-if="cellType === 'percent'">
        <CellPercentReadonly v-if="showReadonlyField" v-model:local-edit-enabled="localEditEnabled" :model-value="vModel" />
        <CellPercentEditor v-else v-model="vModel" v-model:local-edit-enabled="localEditEnabled" />
      </template>

      <template v-else-if="cellType === 'currency'">
        <CellCurrencyReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellCurrencyEditor v-else v-model="vModel" @save="emitSave" />
      </template>

      <template v-else-if="cellType === 'colour'">
        <CellColourReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellColourEditor v-else v-model="vModel" />
      </template>

      <LazyCellUser
        v-else-if="cellType === 'user'"
        v-model="vModel"
        :row-index="props.rowIndex"
        :show-readonly-field="showReadonlyField"
      />

      <template v-else-if="cellType === 'decimal'">
        <CellDecimalReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellDecimalEditor v-else v-model="vModel" />
      </template>

      <template v-else-if="cellType === 'float'">
        <CellFloatReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellFloatEditor v-else v-model="vModel" />
      </template>

      <template v-else-if="cellType === 'integer'">
        <CellIntegerReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellIntegerEditor v-else v-model="vModel" />
      </template>

      <CellJson v-else-if="cellType === 'json'" v-model="vModel" />

      <template v-else>
        <CellTextReadonly v-if="showReadonlyField" :model-value="vModel" />
        <CellTextEditor v-else v-model="vModel" />
      </template>

      <div v-if="showLockedOverlay" class="nc-locked-overlay" />
    </template>
  </SmartsheetCellShell>
</template>
