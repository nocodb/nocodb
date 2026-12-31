<script lang="ts" setup>
import { FormulaDataTypes, UITypes, getEffectiveDisplayColumn, handleTZ, isFormulaNonFiniteValue } from 'nocodb-sdk'
import type { ColumnType } from 'nocodb-sdk'
import type { Ref } from 'vue'
import { useDetachedLongText } from '../smartsheet/grid/canvas/composables/useDetachedLongText'

provide(IsUnderFormulaInj, ref(true))

// todo: column type doesn't have required property `error` - throws in typecheck
const column = inject(ColumnInj) as Ref<ColumnType & { colOptions: { error: any } }>

const cellValue = inject(CellValueInj)

const { isPg } = useBase()

const { showNull } = useGlobal()

const { getMeta, getMetaByKey } = useMetas()

const result = computed(() =>
  isPg(column.value.source_id) ? renderValue(handleTZ(cellValue?.value)) : renderValue(cellValue?.value),
)

const urls = computed(() => replaceUrlsWithLink(result.value))
const isUnderLookup = inject(IsUnderLookupInj, ref(false))
const isExpandedFormOpen = inject(IsExpandedFormOpenInj, ref(false))

const isNumber = computed(() => (column.value.colOptions as any)?.parsed_tree?.dataType === FormulaDataTypes.NUMERIC)

const { open: openDetachedLongText } = useDetachedLongText()

const isStringDataType = computed(() => {
  if (isUnderLookup.value) return false

  return (
    !(column.value.colOptions as any)?.parsed_tree?.dataType ||
    (column.value.colOptions as any)?.parsed_tree?.dataType === FormulaDataTypes.STRING
  )
})

const openLongText = (event: MouseEvent) => {
  // Links are intercepted for every result type; only string results open the long-text view.
  const target = event.target as HTMLElement
  const anchor = target.closest('a') as HTMLAnchorElement | null
  if (anchor?.href) {
    event.preventDefault()
    event.stopPropagation()
    confirmPageLeavingRedirect(getAnchorTargetUrl(anchor), '_blank')
    return
  }

  if (!isStringDataType.value) return

  openDetachedLongText({
    column: column.value,
    vModel: result.value,
  })
}

const { showEditNonEditableFieldWarning, showClearNonEditableFieldWarning, activateShowEditNonEditableFieldWarning } =
  useShowNotEditableWarning({
    onEnter: (e) => {
      if (isStringDataType.value) {
        openLongText(e)
      }
    },
  })

const rowHeight = inject(RowHeightInj, ref(undefined))

const isGrid = inject(IsGridInj, ref(false))

// The referenced field, from the linked table for a `{Link}.{Field}` path, carries the format
const referencedResolution = computed(() => {
  if (column.value.meta?.display_type || !column.value.colOptions?.parsed_tree?.referencedColumn) return undefined
  return resolveFormulaReferencedColumn(column.value, getMetaByKey(column.value.base_id, column.value.fk_model_id), getMetaByKey)
})

const hasLineBreak = computed(() => ncIsString(result.value) && result.value.includes('\n'))

// The expanded form has no row height, so a multi-line result shows every line there
const showAllLines = computed(() => hasLineBreak.value && isExpandedFormOpen.value && !isUnderLookup.value)

// At one line, breaking would hide everything after the first line
const keepLineBreaks = computed(() => showAllLines.value || (hasLineBreak.value && (rowHeight.value ?? 1) > 1))

const updatedColumn = computed(() => {
  if (column.value.meta?.display_type) {
    return getEffectiveDisplayColumn(column.value.meta, column.value)
  } else if (column.value.colOptions?.parsed_tree?.referencedColumn) {
    const referenced = referencedResolution.value?.column
    return {
      ...column.value,
      uidt: column.value.colOptions?.parsed_tree?.referencedColumn.uidt,
      ...(referenced ? { meta: parseProp(referenced.meta) } : {}),
      ...column.value.meta?.display_column_meta,
    }
  }
})

const renderAsCell = computed(() => {
  if (column.value.meta?.display_type) return true

  const refUidt = column.value.colOptions?.parsed_tree?.referencedColumn?.uidt

  // A text reference renders as plain text anyway; take the branch below so line breaks show
  return !!refUidt && !(hasLineBreak.value && refUidt === UITypes.SingleLineText)
})

// `{Tasks}.{Amount}` lists one value per linked record, joined by the server
const listItems = computed(() => {
  if (column.value.meta?.display_type || !isFormulaListResult(column.value)) return null
  return getFormulaListItems(cellValue?.value, updatedColumn.value?.uidt)
})

watch(
  () => referencedResolution.value?.missing.map((m) => `${m.baseId}:${m.tableId}`).join(),
  () => {
    referencedResolution.value?.missing.forEach((m) =>
      getMeta({ baseId: m.baseId, tableIdOrTitle: m.tableId, disableError: true }).catch(() => {}),
    )
  },
  { immediate: true },
)
</script>

<template>
  <LazySmartsheetFormulaWrapperCell v-if="renderAsCell" :column="updatedColumn" :list-items="listItems" />
  <template v-else-if="showNull && (ncIsNull(cellValue) || ncIsUndefined(cellValue))">
    <div
      class="nc-cell w-full h-full relative nc-display-value-cell"
      :class="{ 'text-right': isNumber && isGrid && !isExpandedFormOpen }"
    >
      <LazyCellNull />
    </div>
  </template>
  <div v-else class="w-full" :class="{ 'text-right': isNumber && isGrid && !isExpandedFormOpen }">
    <NcTooltip
      v-if="column && column.colOptions && column.colOptions.error"
      placement="bottom"
      class="text-nc-content-orange-dark"
    >
      <template #title>
        <span class="font-bold">{{ column.colOptions.error }}</span>
      </template>
      <span>{{ $t('labels.errorShort') }}</span>
    </NcTooltip>

    <!-- pg IEEE value for this row. No tooltip: unlike colOptions.error above,
         a row-level error carries no message. Numeric formulas only — a string
         formula returning the literal "Infinity" is an ordinary result. -->
    <span v-else-if="isNumber && isFormulaNonFiniteValue(cellValue)" class="nc-formula-non-finite text-nc-content-orange-dark">
      {{ cellValue }}
    </span>

    <div v-else class="nc-cell-field group py-1" @dblclick="activateShowEditNonEditableFieldWarning">
      <div
        v-if="urls"
        v-dompurify-html="urls"
        :style="{
          'display': '-webkit-box',
          'max-width': '100%',
          '-webkit-line-clamp': showAllLines ? 'unset' : rowHeight || 1,
          '-webkit-box-orient': 'vertical',
          'overflow': 'hidden',
          'word-break': 'break-all',
          'white-space': keepLineBreaks ? 'pre-line' : undefined,
        }"
        @click="openLongText"
      />

      <div v-else-if="showAllLines" class="nc-formula-multiline whitespace-pre-line break-words">{{ result }}</div>

      <LazyCellClampedText v-else :value="result" :lines="rowHeight" :preserve-line-breaks="keepLineBreaks" />

      <div
        v-if="!isUnderLookup && showEditNonEditableFieldWarning"
        class="text-left text-wrap mt-2 text-nc-content-orange-dark text-xs"
      >
        {{ $t('msg.info.computedFieldEditWarning') }}
      </div>
      <div v-if="showClearNonEditableFieldWarning" class="text-left text-wrap mt-2 text-nc-content-orange-dark text-xs">
        {{ $t('msg.info.computedFieldDeleteWarning') }}
      </div>

      <NcTooltip
        v-if="isStringDataType"
        placement="bottom"
        class="nc-action-icon hidden group-hover:block absolute right-4 top-1"
      >
        <template #title>{{ isExpandedFormOpen ? $t('title.expand') : $t('tooltip.expandShiftSpace') }}</template>
        <NcButton
          type="secondary"
          size="xsmall"
          class="nc-textarea-expand !p-0 !w-5 !h-5 !min-w-[fit-content]"
          @click.stop="openLongText"
        >
          <component
            :is="iconMap.maximize"
            class="transform group-hover:!text-nc-content-gray text-nc-content-gray-subtle w-3 h-3"
          />
        </NcButton>
      </NcTooltip>
    </div>
  </div>
</template>
