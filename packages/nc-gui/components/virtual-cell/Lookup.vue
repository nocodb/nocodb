<script lang="ts" setup>
import { type ColumnType, type LinkToAnotherRecordType, type LookupType, isBtLikeV2Junction, isMMOrMMLike } from 'nocodb-sdk'
import {
  FormulaDataTypes,
  RelationTypes,
  UITypes,
  getLinkRecordDisplayValue,
  isVirtualCol,
  resolveLookupDisplay,
  resolveLookupLinkTarget,
} from 'nocodb-sdk'

const { getMeta, getMetaByKey, metas } = useMetas()

const { isMobileMode } = useGlobal()

const column = inject(ColumnInj, ref())

const row = inject(RowInj)!

const parentMeta = inject(MetaInj, ref())

const cellValue = inject(CellValueInj, ref())

const isGroupByLabel = inject(IsGroupByLabelInj, ref(false))

const isGrid = inject(IsGridInj, ref(false))

const isExpandedForm = inject(IsExpandedFormOpenInj, ref(false))

const isForm = inject(IsFormInj, ref(false))

const cellClickHook = inject(CellClickHookInj, null)

const onDivDataCellEventHook = inject(OnDivDataCellEventHookInj, null)

const isCanvasInjected = inject(IsCanvasInjectionInj, false)

const clientMousePosition = inject(ClientMousePositionInj, reactive(clientMousePositionDefaultValue))

const isUnderLookup = inject(IsUnderLookupInj, ref(false))

const canvasCellEventData = inject(CanvasCellEventDataInj, reactive<CanvasCellEventDataInjType>({}))

const cellEventHook = inject(CellEventHookInj, null)

// Change the row height of the child cell under lookup
// Other wise things like text will can take multi line tag
const providedHeightRef = ref(1) as any

const rowHeight = inject(RowHeightInj, ref(1) as any)

provide(RowHeightInj, providedHeightRef)

const dropdownInitialHeight = ref(0)

// Helper to get the correct base ID for related table (handles cross-base links)
const getRelatedBaseId = (col: ColumnType | undefined) => {
  if (!col) return parentMeta.value?.base_id
  return (col.colOptions as any)?.fk_related_base_id || parentMeta.value?.base_id
}

const relationColumn = computed(() => {
  if (column.value?.fk_model_id && parentMeta.value?.base_id) {
    return getMetaByKey(parentMeta.value.base_id, column.value.fk_model_id)?.columns?.find(
      (c: ColumnType) => c.id === (column.value?.colOptions as LookupType)?.fk_relation_column_id,
    )
  }
  return undefined
})

watch(
  column,
  async (newColumn) => {
    if (!newColumn?.fk_model_id || getMetaByKey(parentMeta.value?.base_id, newColumn?.fk_model_id)) return
    if (parentMeta.value?.base_id) await getMeta({ baseId: parentMeta.value.base_id, tableIdOrTitle: newColumn.fk_model_id })
  },
  { immediate: true },
)

// Set once the related meta request settles, so the fallback below only covers
// missing access, not the loading window
const relatedMetaResolved = ref(false)

watch(
  relationColumn,
  async (relationCol: { colOptions: LinkToAnotherRecordType }) => {
    relatedMetaResolved.value = false
    if (relationCol && relationCol.colOptions) {
      const relatedBaseId = getRelatedBaseId(relationCol as ColumnType)
      if (relatedBaseId)
        await getMeta({ baseId: relatedBaseId, tableIdOrTitle: relationCol.colOptions.fk_related_model_id!, disableError: true })
    }
    relatedMetaResolved.value = true
  },
  { immediate: true },
)

const lookupTableMeta = computed<Record<string, any> | undefined>(() => {
  if (relationColumn.value && relationColumn.value?.colOptions) {
    const relatedBaseId = getRelatedBaseId(relationColumn.value as ColumnType)
    if (relatedBaseId) return getMetaByKey(relatedBaseId, relationColumn.value.colOptions.fk_related_model_id!)
  }
  return undefined
})

const lookupColumn = computed<ColumnType | undefined>(() => {
  const col = lookupTableMeta.value?.columns?.find(
    (c: any) => c.id === (column.value?.colOptions as LookupType)?.fk_lookup_column_id,
  ) as ColumnType | undefined
  if (col || !column.value || !relationColumn.value || !relatedMetaResolved.value) return col

  // Partial/missing related meta (no access to the related base) — render the value plainly
  return getFallbackLookupColumn(column.value, cellValue.value)
})

// A chain ending at a Link formats the Link's display column; values are its linked records
const lookupParams = computed(() => {
  const ownerMeta = column.value?.fk_model_id ? getMetaByKey(parentMeta.value?.base_id, column.value.fk_model_id) : undefined
  return ownerMeta ? { col: column.value, meta: ownerMeta, metas: metas.value } : null
})

const lookupDisplay = computed(() =>
  lookupColumn.value ? resolveLookupDisplay(column.value?.meta, lookupColumn.value, lookupParams.value) : undefined,
)

const linkDisplayColumn = computed(() => lookupDisplay.value?.linkDisplayColumn)

// Apply the lookup column's own formatting override (meta.display_type +
// meta.display_column_meta) on top of the resolved child column. Returns the same
// child column reference when no override is configured (inherit-by-default).
const effectiveLookupColumn = computed(() => lookupDisplay.value?.column ?? lookupColumn.value)

// True when a number/date formatting override is active — the value then renders as
// a plain scalar cell of the chosen display type, even for computed Formula/Rollup
// children (so the override wins over their native formatting).
const hasDisplayOverride = computed(() => !!lookupColumn.value && effectiveLookupColumn.value !== lookupColumn.value)

// Resolve the leaf of a nested lookup chain (Lookup -> Lookup -> ... -> X).
// When the chain ends in an Attachment, the value is already a flat array of
// attachment objects and must render as a single strip — not one nested cell
// per file (which stacks them vertically).
const lookupLeafColumn = computed<ColumnType | undefined>(() => {
  if (!lookupColumn.value) return undefined
  if (lookupColumn.value.uidt !== UITypes.Lookup) return lookupColumn.value

  let nextCol: ColumnType | undefined = lookupColumn.value
  let ownMeta: Record<string, any> | undefined = lookupTableMeta.value
  let guard = 0
  while (nextCol && nextCol.uidt === UITypes.Lookup && guard++ < 20) {
    const lkOpt = nextCol.colOptions as LookupType
    const relCol = ownMeta?.columns?.find((c: ColumnType) => c.id === lkOpt.fk_relation_column_id)
    const relOpt = relCol?.colOptions as LinkToAnotherRecordType | undefined
    if (!relCol || !relOpt?.fk_related_model_id) return undefined

    // Fall back to the current hop's own table base (NOT the root parent base),
    // so multi-hop chains crossing into another base resolve correctly.
    const baseId = ((relOpt as any)?.fk_related_base_id as string | undefined) || ownMeta?.base_id
    const relMeta = baseId ? getMetaByKey(baseId, relOpt.fk_related_model_id) : undefined
    if (!relMeta) return undefined

    ownMeta = relMeta
    nextCol = relMeta.columns?.find((c: ColumnType) => c.id === lkOpt.fk_lookup_column_id)
  }
  return nextCol
})

const isAttachmentLeafLookup = computed(
  () =>
    !!lookupColumn.value &&
    lookupColumn.value.uidt === UITypes.Lookup &&
    !!lookupLeafColumn.value &&
    isAttachment(lookupLeafColumn.value),
)

// A "multi-value" leaf packs several values into a single related record, so one
// arrValue element maps to many rendered chips: User / CreatedBy / LastModifiedBy
// (comma-joined user ids or an array of users) and MultiSelect (comma-joined option
// titles). Used to count actual values for the dropdown gate. Splitting on ',' is
// safe here — user ids are comma-free nanoids and MultiSelect option titles are
// validated to reject commas (columns.service.ts / SelectOptions.vue).
const isMultiValueLeafLookup = computed(
  () =>
    !!lookupLeafColumn.value &&
    [UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy, UITypes.MultiSelect].includes(
      lookupLeafColumn.value.uidt as UITypes,
    ),
)

// Ensure every table meta in the lookup chain is loaded so lookupLeafColumn can
// resolve; re-runs as metas arrive (getMetaByKey is reactive).
watch(
  [lookupColumn, lookupTableMeta],
  async () => {
    if (!lookupColumn.value || lookupColumn.value.uidt !== UITypes.Lookup) return

    let nextCol: ColumnType | undefined = lookupColumn.value
    let ownMeta: Record<string, any> | undefined = lookupTableMeta.value
    let guard = 0
    while (nextCol && nextCol.uidt === UITypes.Lookup && guard++ < 20) {
      const lkOpt = nextCol.colOptions as LookupType
      const relCol = ownMeta?.columns?.find((c: ColumnType) => c.id === lkOpt.fk_relation_column_id)
      const relOpt = relCol?.colOptions as LinkToAnotherRecordType | undefined
      if (!relCol || !relOpt?.fk_related_model_id) return

      // Fall back to the current hop's own table base (NOT the root parent base),
      // so multi-hop chains crossing into another base resolve correctly.
      const baseId = ((relOpt as any)?.fk_related_base_id as string | undefined) || ownMeta?.base_id
      if (!baseId) return

      const relMeta = getMetaByKey(baseId, relOpt.fk_related_model_id)
      if (!relMeta) {
        await getMeta({ baseId, tableIdOrTitle: relOpt.fk_related_model_id, disableError: true })
        return
      }

      ownMeta = relMeta
      nextCol = relMeta.columns?.find((c: ColumnType) => c.id === lkOpt.fk_lookup_column_id)
    }
  },
  { immediate: true },
)

// A chain ending at a Link needs the Link's related table to resolve linkDisplayColumn
watch(
  lookupParams,
  async (params) => {
    if (!params || !parseProp(column.value?.meta)?.display_type) return

    const target = resolveLookupLinkTarget(params)
    if (!target?.relatedBaseId || getMetaByKey(target.relatedBaseId, target.relatedModelId)) return

    await getMeta({ baseId: target.relatedBaseId, tableIdOrTitle: target.relatedModelId, disableError: true })
  },
  { immediate: true },
)

watch(
  [lookupColumn, rowHeight, isAttachmentLeafLookup],
  () => {
    if (lookupColumn.value && !isAttachment(lookupColumn.value) && !isAttachmentLeafLookup.value) {
      providedHeightRef.value = 1
    } else {
      providedHeightRef.value = rowHeight.value
    }
  },
  {
    immediate: true,
  },
)

const arrValue = computed(() => {
  if (
    lookupColumn.value?.uidt === UITypes.Checkbox &&
    [RelationTypes.BELONGS_TO, RelationTypes.ONE_TO_ONE].includes(relationColumn.value?.colOptions?.type)
  ) {
    const hasLink = !!row?.value?.row?.[relationColumn.value?.title]

    if (!cellValue.value && !hasLink) return []

    return (ncIsArray(cellValue.value) ? cellValue.value : [cellValue.value]).map(getCheckBoxValue)
  }

  if (!cellValue.value) return []

  // if lookup column is Attachment and relation type is Belongs/OneToOne to wrap the value in an array
  // since the attachment component expects an array or JSON string array
  // (also handles nested lookups whose leaf is an Attachment)
  if (lookupColumn.value?.uidt === UITypes.Attachment || isAttachmentLeafLookup.value) {
    if ([RelationTypes.BELONGS_TO, RelationTypes.ONE_TO_ONE].includes(relationColumn.value?.colOptions?.type)) {
      return ncIsArray(cellValue.value) ? cellValue.value : [cellValue.value]
    }

    if (
      ncIsArray(cellValue.value) &&
      cellValue.value.every((v) => {
        if (ncIsNull(v)) return true

        if (ncIsArray(v)) {
          return !v.length || ncIsObject(v[0])
        }

        return false
      })
    ) {
      return cellValue.value
        .filter((v) => v !== null)
        .reduce((acc, v) => {
          acc.push(...v)

          return acc
        }, [])
    }
  }

  // TODO: We are filtering null as cell value can be null. Find the root cause and fix it
  if (Array.isArray(cellValue.value)) return cellValue.value.filter((v) => v !== null)

  return [cellValue.value]
})

provide(MetaInj, lookupTableMeta)

// Resolved download context for attachment lookups. MetaInj below is swapped to
// the related table, so the nested attachment cell can no longer address the
// attachment via its own (model, row). Expose the parent table's modelId, the
// parent row's pk and the lookup columnId so the attachment cell downloads via
// the parent row's lookup column (which the user is authorised to read).
// See https://github.com/nocodb/nocodb/issues — lookup attachment download.
const lookupAttachmentDownloadCtx = computed(() => {
  const modelId = parentMeta.value?.id
  const columnId = column.value?.id
  if (!modelId || !columnId) return null

  const rowId = extractPkFromRow(row?.value?.row, (parentMeta.value?.columns as ColumnType[]) || [])
  if (rowId === null || rowId === undefined || rowId === '') return null

  return {
    workspaceId: parentMeta.value?.fk_workspace_id,
    baseId: parentMeta.value?.base_id,
    modelId,
    columnId,
    rowId: String(rowId),
  }
})

provide(LookupAttachmentDownloadInj, lookupAttachmentDownloadCtx)

provide(IsUnderLookupInj, ref(true))

provide(LookupColumnInj, column)

// Only the dropdown's chips open their record (LookupChipScope), not nested lookups' cells.
provide(LookupChipOpensRecordInj, ref(false))

provide(CellUrlDisableOverlayInj, ref(true))

const { showEditNonEditableFieldWarning, showClearNonEditableFieldWarning, activateShowEditNonEditableFieldWarning } =
  useShowNotEditableWarning()

const search = ref('')
const searchableUITypes = [
  UITypes.ID,
  UITypes.SingleLineText,
  UITypes.LongText,
  UITypes.SingleSelect,
  UITypes.MultiSelect,
  UITypes.Year,
  UITypes.PhoneNumber,
  UITypes.Email,
  UITypes.Number,
  UITypes.Decimal,
  UITypes.Currency,
  UITypes.Percent,
  UITypes.Duration,
  UITypes.Rating,
  UITypes.Formula,
]
const isSearchable = computed(() => {
  if (!lookupColumn.value) return false
  return searchableUITypes.includes(lookupColumn.value.uidt! as UITypes)
})

// Number of values the dropdown would show. arrValue counts related records, but a
// multi-value leaf (User family / MultiSelect) packs several comma-joined values into
// one element — so a single linked record with multiple values must still open the
// dropdown.
const dropdownValueCount = computed(() => {
  if (!isMultiValueLeafLookup.value) return arrValue.value.length

  return arrValue.value.reduce((count, v) => {
    if (v === null || v === undefined) return count
    if (ncIsArray(v)) return count + v.length
    if (ncIsString(v)) return count + v.split(',').filter((val) => val.trim()).length
    return count + 1
  }, 0)
})

const disableDropdown = computed(() => {
  if (!lookupColumn.value) return true
  return dropdownValueCount.value < 2
})

const filteredArrValues = computed(() => {
  return arrValue.value.filter((val) => {
    return searchCompare(val, search.value)
  })
})

const dropdownVisible = ref(false)

const triggerRef = ref<HTMLDivElement | null>(null)

const { width: triggerWidth } = useElementSize(triggerRef)

// Dropdown matches the cell (column or form field) width, never narrower than 300px.
const dropdownWidth = computed(() => Math.max(300, Math.round(triggerWidth.value)))

const randomClass = `lookup-${Math.floor(Math.random() * 99999)}`

const cell = computed(() => triggerRef.value?.closest('td, .nc-data-cell'))

const dropdownOverlayRef = ref<HTMLInputElement | null>(null)
const active = inject(ActiveCellInj, ref(false))

function toggleDropdown(e: Event) {
  if (e.type !== 'click') return
  if (isExpandedForm.value || isForm.value || active.value) {
    dropdownVisible.value = !dropdownVisible.value
  }
}

const onCellEvent = (event?: Event) => {
  if (!(event instanceof KeyboardEvent) || !event.target || isActiveInputElementExist(event)) return

  if (isExpandCellKey(event)) {
    dropdownVisible.value = !dropdownVisible.value

    return true
  }
}

onMounted(() => {
  onClickOutside(cell.value, (e) => {
    if ((e.target as HTMLElement)?.closest(`.${randomClass}`)) return
    dropdownVisible.value = false
  })
  onDivDataCellEventHook?.on(toggleDropdown)
  cellClickHook?.on(toggleDropdown)
  cellEventHook?.on(onCellEvent)

  if (isUnderLookup.value || !isCanvasInjected || !clientMousePosition || isExpandedForm.value || !isGrid.value) return

  if (onCellEvent(canvasCellEventData.event)) return

  dropdownVisible.value = true
})

onUnmounted(() => {
  onDivDataCellEventHook?.off(toggleDropdown)
  cellClickHook?.off(toggleDropdown)
  cellEventHook?.off(onCellEvent)
})

watch(dropdownVisible, (val) => {
  setTimeout(() => {
    if (val && dropdownOverlayRef.value) {
      if (!isMobileMode.value) {
        dropdownOverlayRef.value?.querySelector<HTMLInputElement>('.lookup-search-input input')?.focus()
      }

      if (dropdownOverlayRef.value.clientHeight) {
        dropdownInitialHeight.value = dropdownOverlayRef.value.clientHeight
      }
    }
  }, 200)
})

useSelectedCellKeydownListener(active, (e) => {
  switch (e.key) {
    case 'Enter':
      dropdownVisible.value = true
      e.stopPropagation()
      break
  }
})

const smartsheetCellClass = computed(() => {
  const isAttachmentColumn = isAttachment(lookupColumn.value!)
  return [
    `${
      [UITypes.MultiSelect, UITypes.SingleSelect, UITypes.User].includes(lookupColumn.value!.uidt! as UITypes)
        ? 'pl-2'
        : !isAttachmentColumn
        ? 'px-1'
        : ''
    }`,
    {
      'min-h-0 min-w-0': isAttachmentColumn,
      '!w-auto ': !isAttachmentColumn,
    },
  ]
})

const cellHeight = computed(() =>
  isGroupByLabel.value || (lookupColumn.value && (isAttachment(lookupColumn.value) || isAttachmentLeafLookup.value))
    ? undefined
    : rowHeight.value
    ? `${rowHeight.value === 1 ? rowHeightInPx['1'] - 4 : rowHeightInPx[`${rowHeight.value}`] - (isGrid.value ? 17 : 0)}px`
    : `2.85rem`,
)

const handleCloseDropdown = (e: MouseEvent) => {
  if (e.target && e.target.closest('.nc-attachment-item')) {
    e.stopPropagation()
    dropdownVisible.value = false
  }
}

// A linked-record chip that opens its record (expanded form / detail sheet) closes the
// dropdown, else it stays on top of what opened. Capture phase: the chip stops propagation.
function closeOnRecordChipClick(e: MouseEvent) {
  if ((e.target as HTMLElement | null)?.closest('.chip.cursor-pointer')) dropdownVisible.value = false
}

// bt/oo lookups render one cell per value; mm/hm render one cell for the whole array.
const isSingleRecordLinkLookup = computed(() => {
  const col = lookupColumn.value
  if (col?.uidt !== UITypes.LinkToAnotherRecord) return false

  return (
    isBtLikeV2Junction(col) ||
    (!isMMOrMMLike(col) &&
      [RelationTypes.BELONGS_TO, RelationTypes.ONE_TO_ONE].includes(
        (col.colOptions as LinkToAnotherRecordType)?.type as RelationTypes,
      ))
  )
})

const badgedVirtualColumns = [UITypes.Rollup, UITypes.Formula]
const isBadgedVirtualColumn = computed(() => badgedVirtualColumns.includes(lookupColumn.value?.uidt as UITypes))

// Detect formula URL lookups:
// 1. Formula using URL() function — value contains URI::() pattern (detected via replaceUrlsWithLink)
// 2. Formula referencing a URL field like {URL} — parsed_tree.referencedColumn.uidt is URL
const isFormulaUrlLookup = computed(() => {
  if (lookupColumn.value?.uidt !== UITypes.Formula) return false

  const colOptions = lookupColumn.value?.colOptions as Record<string, any>

  // Case 2: formula references a URL column (e.g. {URL_field})
  if (colOptions?.parsed_tree?.referencedColumn?.uidt === UITypes.URL) return true

  // Case 1: formula uses URL() function — values contain URI::() pattern
  if (colOptions?.parsed_tree?.dataType === FormulaDataTypes.STRING) {
    return arrValue.value.some((v: any) => ncIsString(v) && typeof replaceUrlsWithLink(v) === 'string')
  }

  return false
})

const extensionConfig = inject(ExtensionConfigInj, ref({ isPageDesignerPreviewPanel: false }))
const { getPossibleAttachmentSrc } = useAttachment()
const attachmentUrl = computed(() => getPossibleAttachmentSrc(arrValue.value[0])?.[0] ?? '')
</script>

<template>
  <img
    v-if="extensionConfig.isPageDesignerPreviewPanel && attachmentUrl"
    :src="attachmentUrl"
    class="object-contain h-full w-full"
  />
  <div v-else-if="column && column.colOptions && column.colOptions.error" class="nc-cell-field">
    <NcTooltip placement="bottom" class="text-nc-content-orange-dark">
      <template #title>
        <span class="font-bold">{{ column.colOptions.error }}</span>
      </template>
      <span>{{ $t('labels.errorShort') }}</span>
    </NcTooltip>
  </div>
  <NcDropdown
    v-else
    :disabled="disableDropdown"
    :trigger="[]"
    :visible="!disableDropdown && dropdownVisible"
    :auto-close="false"
    :overlay-class-name="`!min-w-[300px] nc-links-dropdown ${dropdownVisible ? 'active' : ''}`"
  >
    <div
      ref="triggerRef"
      class="nc-cell-field h-full w-full nc-lookup-cell"
      tabindex="-1"
      :style="{
        height: cellHeight,
      }"
      @dblclick="activateShowEditNonEditableFieldWarning"
    >
      <div
        class="h-full w-full overflow-hidden"
        :class="{
          'nc-cell-lookup-scroll': rowHeight === 1,
          'flex gap-1': !(
            lookupColumn &&
            (isAttachment(lookupColumn) || isAttachmentLeafLookup) &&
            arrValue[0] &&
            ncIsObject(arrValue[0])
          ),
        }"
        @click="handleCloseDropdown"
      >
        <template v-if="lookupColumn">
          <!-- Nested lookup whose leaf is an Attachment — render as a single strip -->
          <div v-if="isAttachmentLeafLookup && arrValue[0] && ncIsObject(arrValue[0])">
            <LazySmartsheetCell :model-value="arrValue" :column="lookupLeafColumn" :edit-enabled="false" :read-only="true" />
          </div>
          <!-- Render virtual cell -->
          <div
            v-else-if="isVirtualCol(lookupColumn) && !isBadgedVirtualColumn && !hasDisplayOverride"
            class="flex h-full virtual-lookup-cells"
          >
            <!-- If non-belongs-to and non-one-to-one LTAR column then pass the array value, else iterate and render -->
            <template v-if="lookupColumn.uidt !== UITypes.LinkToAnotherRecord || isSingleRecordLinkLookup">
              <LazySmartsheetVirtualCell
                v-for="(v, i) of arrValue"
                :key="i"
                :edit-enabled="false"
                :model-value="v"
                :column="lookupColumn"
                :read-only="true"
              />
            </template>

            <LazySmartsheetVirtualCell
              v-else
              :edit-enabled="false"
              :read-only="true"
              :model-value="arrValue"
              :column="lookupColumn"
            />
          </div>

          <!-- Render normal cell -->
          <template v-else>
            <div v-if="isAttachment(lookupColumn) && arrValue[0] && ncIsObject(arrValue[0])">
              <LazySmartsheetCell :model-value="arrValue" :column="lookupColumn" :edit-enabled="false" :read-only="true" />
            </div>
            <!-- For attachment cell avoid adding chip style -->
            <template v-else>
              <div
                class="max-h-full max-w-full w-full nc-cell-lookup-scroll !overflow-x-hidden"
                :class="{
                  'nc-scrollbar-thin ': rowHeight !== 1 && !isAttachment(lookupColumn),
                }"
              >
                <div
                  class="flex gap-1 w-full h-full"
                  :class="{
                    'flex-wrap': rowHeight !== 1 && !isAttachment(lookupColumn),
                    '!overflow-hidden nc-cell-lookup-scroll': rowHeight === 1 || isAttachment(lookupColumn),
                    'items-center': rowHeight === 1,
                    'items-start': rowHeight !== 1,
                    'py-[3px]': !isAttachment(lookupColumn),
                  }"
                >
                  <div
                    v-for="(v, i) of arrValue"
                    :key="i"
                    class="flex-none"
                    :class="{
                      'bg-nc-bg-default rounded-md': !isAttachment(lookupColumn),
                      'nc-lookup-chip px-[3px] border-nc-border-gray-medium border-1 max-w-full': ![
                        UITypes.Attachment,
                        UITypes.MultiSelect,
                        UITypes.SingleSelect,
                        UITypes.User,
                        UITypes.CreatedBy,
                        UITypes.LastModifiedBy,
                      ].includes(lookupColumn.uidt),
                      'min-h-0 min-w-0': isAttachment(lookupColumn),
                    }"
                  >
                    <LazySmartsheetCell
                      v-if="hasDisplayOverride"
                      :model-value="linkDisplayColumn ? getLinkRecordDisplayValue(v, linkDisplayColumn) : v"
                      :column="effectiveLookupColumn"
                      :edit-enabled="false"
                      :virtual="true"
                      :read-only="true"
                      :class="smartsheetCellClass"
                    />
                    <LazySmartsheetVirtualCell
                      v-else-if="lookupColumn.uidt === UITypes.Rollup || isFormulaUrlLookup"
                      :edit-enabled="false"
                      :read-only="true"
                      :model-value="v"
                      :column="lookupColumn"
                      :class="isFormulaUrlLookup ? 'px-2 nc-formula-url-lookup' : 'px-2'"
                    />
                    <LazySmartsheetCell
                      v-else
                      :model-value="v"
                      :column="lookupColumn"
                      :edit-enabled="false"
                      :virtual="true"
                      :read-only="true"
                      :class="smartsheetCellClass"
                    />
                  </div>
                </div>
                <div v-if="showEditNonEditableFieldWarning" class="text-left text-wrap mt-2 text-nc-content-orange-dark text-xs">
                  {{ $t('msg.info.computedFieldEditWarning') }}
                </div>
                <div v-if="showClearNonEditableFieldWarning" class="text-left text-wrap mt-2 text-nc-content-orange-dark text-xs">
                  {{ $t('msg.info.computedFieldDeleteWarning') }}
                </div>
              </div>
            </template>
          </template>
        </template>
      </div>
    </div>
    <template #overlay>
      <div
        v-if="lookupColumn"
        ref="dropdownOverlayRef"
        class="max-w-[90vw] max-h-[320px] flex flex-col rounded-sm lookup-dropdown outline-none"
        :class="[randomClass]"
        :style="{
          width: `${dropdownWidth}px`,
          minHeight: dropdownInitialHeight ? `${dropdownInitialHeight}px` : undefined,
        }"
        tabindex="0"
        @keydown.esc="dropdownVisible = false"
      >
        <NcInput v-if="isSearchable" v-model:value="search" :placeholder="$t('general.search')" class="lookup-search-input">
          <template #prefix>
            <GeneralIcon icon="search" class="text-nc-content-gray-muted" />
          </template>
        </NcInput>
        <div class="flex flex-wrap gap-1 items-start overflow-y-auto px-3 py-2" @click.capture="closeOnRecordChipClick">
          <div
            v-if="search && !filteredArrValues.length"
            class="px-2 text-nc-content-gray-muted flex flex-col items-center gap-6 text-center"
          >
            <img
              src="~assets/img/placeholder/no-search-result-found.png"
              class="!w-[164px] flex-none"
              alt="No search results found"
            />

            {{ $t('title.noResultsMatchedYourSearch') }}
          </div>
          <div
            v-else-if="isAttachmentLeafLookup && arrValue[0] && ncIsObject(arrValue[0])"
            class="nc-lookup-attachment-wrapper"
            @click="handleCloseDropdown"
          >
            <LazySmartsheetCell :model-value="arrValue" :column="lookupLeafColumn" :edit-enabled="false" :read-only="true" />
          </div>
          <VirtualCellComponentsLookupChipScope
            v-else-if="isVirtualCol(lookupColumn) && !isBadgedVirtualColumn && !hasDisplayOverride"
            :unclamp-row-height="lookupColumn.uidt === UITypes.LinkToAnotherRecord && !isSingleRecordLinkLookup"
          >
            <!-- If non-belongs-to and non-one-to-one LTAR column then pass the array value, else iterate and render -->
            <template v-if="lookupColumn.uidt !== UITypes.LinkToAnotherRecord || isSingleRecordLinkLookup">
              <LazySmartsheetVirtualCell
                v-for="(v, i) of filteredArrValues"
                :key="i"
                :edit-enabled="false"
                :model-value="v"
                :column="lookupColumn"
                :read-only="true"
              />
            </template>

            <LazySmartsheetVirtualCell
              v-else
              :edit-enabled="false"
              :read-only="true"
              :model-value="filteredArrValues"
              :column="lookupColumn"
            />
          </VirtualCellComponentsLookupChipScope>
          <template v-else>
            <div
              v-if="isAttachment(lookupColumn) && arrValue[0] && ncIsObject(arrValue[0])"
              class="nc-lookup-attachment-wrapper"
              @click="handleCloseDropdown"
            >
              <LazySmartsheetCell :model-value="arrValue" :column="lookupColumn" :edit-enabled="false" :read-only="true" />
            </div>
            <!-- For attachment cell avoid adding chip style -->
            <template v-else>
              <div
                v-for="(v, i) of filteredArrValues"
                :key="i"
                class="flex-none"
                :class="{
                  'bg-nc-bg-default rounded-md': !isAttachment(lookupColumn),
                  'nc-lookup-chip px-[3px] border-nc-border-gray-medium border-1 max-w-full': ![
                    UITypes.Attachment,
                    UITypes.MultiSelect,
                    UITypes.SingleSelect,
                    UITypes.User,
                    UITypes.CreatedBy,
                    UITypes.LastModifiedBy,
                  ].includes(lookupColumn.uidt),
                  'min-h-0 min-w-0': isAttachment(lookupColumn),
                }"
                @click="handleCloseDropdown"
              >
                <LazySmartsheetCell
                  v-if="hasDisplayOverride"
                  :model-value="linkDisplayColumn ? getLinkRecordDisplayValue(v, linkDisplayColumn) : v"
                  :column="effectiveLookupColumn"
                  :edit-enabled="false"
                  :virtual="true"
                  :read-only="true"
                  :class="smartsheetCellClass"
                />
                <LazySmartsheetVirtualCell
                  v-else-if="lookupColumn.uidt === UITypes.Rollup || isFormulaUrlLookup"
                  :edit-enabled="false"
                  :read-only="true"
                  :model-value="v"
                  :column="lookupColumn"
                  :class="isFormulaUrlLookup ? 'px-2 nc-formula-url-lookup' : 'px-2'"
                />
                <LazySmartsheetCell
                  v-else
                  :model-value="v"
                  :column="lookupColumn"
                  :edit-enabled="false"
                  :virtual="true"
                  :read-only="true"
                  :class="smartsheetCellClass"
                />
              </div>
            </template>
          </template>
        </div>
      </div>
    </template>
  </NcDropdown>
</template>

<style lang="scss">
.nc-cell-lookup-scroll {
  &::-webkit-scrollbar-thumb {
    @apply bg-transparent;
  }
}

.nc-cell-lookup-scroll:hover {
  &::-webkit-scrollbar-thumb {
    @apply bg-nc-bg-gray-medium;
  }
}
// Same text color as the chips the grid draws.
.nc-lookup-chip,
.nc-lookup-chip .nc-cell,
.nc-lookup-chip .nc-cell-field {
  @apply !text-nc-content-gray-subtle;
}

.nc-lookup-cell .nc-text-area-clamped-text {
  @apply !mr-1;
}

.nc-formula-url-lookup .nc-cell-field,
.nc-formula-url-lookup .nc-cell-field-link {
  @apply !py-0;
}

.nc-lookup-cell {
  &:has(.nc-cell-attachment) {
    height: auto !important;
  }

  .nc-cell-checkbox {
    @apply *:pl-0;
    & > div {
      @apply !h-auto;
    }
  }

  .nc-cell-url {
    a {
      @apply !py-0;
    }
  }

  .nc-attachment-image {
    @apply hover:!cursor-pointer;
  }
}
.lookup-dropdown {
  .nc-cell-field > span {
    @apply !text-[13px];
  }
  .lookup-search-input {
    // order matters hence using vanilla css
    border: none;
    border-bottom: 1px solid;
    @apply !shadow-none !px-3 !py-[6.5px] !rounded-[14px_14px_0_0] !border-nc-border-gray-medium;
    input::placeholder {
      @apply !text-nc-content-gray-muted;
    }
    .ant-input-prefix {
      @apply mr-2;
    }
  }

  .nc-lookup-attachment-wrapper {
    .nc-attachment-cell > div:first-of-type {
      @apply !h-auto justify-start pr-6;

      .nc-attachment-image {
        @apply hover:!cursor-pointer;
      }
    }
  }
}
</style>
