<script setup lang="ts">
import type { ColumnType, LinkToAnotherRecordType, LookupType, TableType } from 'nocodb-sdk'
import {
  PlanFeatureTypes,
  UITypes,
  getLookupChainMissingMeta,
  getLookupResultType,
  getUITypesForLookupResultType,
} from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const meta = inject(MetaInj, ref())

const { t } = useI18n()

const { $e } = useNuxtApp()

const { showEEFeatures, getMinPlanTitleForFeature } = useEeConfig()

const {
  setAdditionalValidations,
  setAvoidShowingToastMsgForValidations,
  validateInfos,
  onDataTypeChange,
  isEdit,
  disableSubmitBtn,
  updateFieldName,
} = useColumnCreateStoreOrThrow()

const baseStore = useBase()

const { isPg } = baseStore

const { tables } = storeToRefs(baseStore)

const { getMeta, getMetaByKey, metasWithIdAsKey } = useMetas()

const filterRef = ref()

// conditions carried over from a Rollup of a new field
// seeds the first mount only: a remount (conditions off and on) must not bring them back
const initialFilters = ref(isEdit.value ? undefined : vModel.value.filters)

// Lookup sort builder — mirrors filterRef: the child owns a local, status-tagged
// sort set which we sync into `vModel.value.sorts`; the column save persists it.
const sortRef = ref()

const activeTabKey = ref<'configuration' | 'formatting'>('configuration')

setAdditionalValidations({
  fk_relation_column_id: [{ required: true, message: t('general.required') }],
  fk_lookup_column_id: [{ required: true, message: t('general.required') }],
})

setAvoidShowingToastMsgForValidations({
  fk_relation_column_id: true,
  fk_lookup_column_id: true,
})

if (!vModel.value.fk_relation_column_id) vModel.value.fk_relation_column_id = null
if (!vModel.value.fk_lookup_column_id) vModel.value.fk_lookup_column_id = null

// initialise formatting meta (display_type / display_column_meta), preserving any
// existing meta keys (enableConditions, useRecursiveEvaluation, saved formatting)
vModel.value.meta = {
  display_type: null,
  display_column_meta: { meta: {}, custom: {} },
  ...(vModel.value.meta || {}),
}

const refTables = computed(() => {
  if (!tables.value || !tables.value.length || !meta.value || !meta.value.columns) {
    return []
  }

  const _refTables = meta.value.columns
    .filter((column) => canUseForLookupLinkField(column, meta.value?.source_id))
    .map((column) => {
      const relatedBaseId = (column.colOptions as any)?.fk_related_base_id || meta.value?.base_id
      return {
        col: column.colOptions,
        column,
        ...(tables.value.find((table) => table.id === (column.colOptions as LinkToAnotherRecordType).fk_related_model_id) ||
          getMetaByKey(relatedBaseId, (column.colOptions as LinkToAnotherRecordType).fk_related_model_id!) ||
          {}),
      }
    })
    .filter((table) => (table.col as LinkToAnotherRecordType)?.fk_related_model_id === table.id && !table.mm)
    .sort((a, b) => (a.column.title ?? '').localeCompare(b.column.title ?? '', undefined, { sensitivity: 'base' }))
  return _refTables as Required<TableType & { column: ColumnType; col: Required<LinkToAnotherRecordType> }>[]
})

const selectedTable = computed(() => {
  return refTables.value.find((t) => t.column.id === vModel.value.fk_relation_column_id)
})

// Target table meta (with columns) for the lookup sort builder.
const lookupTargetMeta = computed(() =>
  selectedTable.value ? getMetaByKey(selectedTable.value.base_id, selectedTable.value.id) : undefined,
)

// Synthetic lookup column built from the live form selections — used to resolve the
// looked-up result type (following nested-lookup chains and unwrapping Formula/Rollup).
const lookupColForResolution = computed(
  () =>
    ({
      ...vModel.value,
      uidt: UITypes.Lookup,
      colOptions: {
        fk_relation_column_id: vModel.value.fk_relation_column_id,
        fk_lookup_column_id: vModel.value.fk_lookup_column_id,
      },
    } as ColumnType),
)

const lookupResultType = computed(() => {
  if (!vModel.value.fk_relation_column_id || !vModel.value.fk_lookup_column_id) return null
  if (!meta.value?.columns) return null

  return getLookupResultType({
    col: lookupColForResolution.value,
    meta: meta.value,
    metas: metasWithIdAsKey.value,
  })
})

// Tables the result type depends on (nested hops, a Link's related table) that aren't loaded yet
const missingLookupMeta = computed(() => {
  if (!vModel.value.fk_relation_column_id || !vModel.value.fk_lookup_column_id || !meta.value?.columns) return undefined

  return getLookupChainMissingMeta({
    col: lookupColForResolution.value,
    meta: meta.value,
    metas: metasWithIdAsKey.value,
  })
})

// keyed by table, so a table that fails to load isn't requested again on every edit
watch(
  () => (missingLookupMeta.value?.baseId ? `${missingLookupMeta.value.baseId}:${missingLookupMeta.value.modelId}` : undefined),
  async (key) => {
    const missing = missingLookupMeta.value
    if (!key || !missing?.baseId) return

    await getMeta({ baseId: missing.baseId, tableIdOrTitle: missing.modelId, disableError: true })
  },
  { immediate: true },
)

const displayTypeOptions = computed(() =>
  getUITypesForLookupResultType(lookupResultType.value).map((uidt) => ({
    value: uidt,
    label: t(`datatype.${uidt}`),
    icon: h(resolveComponent('SmartsheetHeaderIcon'), { column: { uidt } }),
  })),
)

const isFormattable = computed(() => displayTypeOptions.value.length > 0)

// Check if recursive evaluation should be available (EE + PostgreSQL + self-referencing HM/BT relation)
const canUseRecursiveEvaluation = computed(() => {
  // TODO: [recursive lookup]
  // remove this and uncomment code below
  // when ltar v2 is ready and recursive is adjusted to it
  return false
  /*
  if (!selectedTable.value) return false
  const relationCol = selectedTable.value.column
  const relation = relationCol.colOptions as LinkToAnotherRecordType
  return lookupCanHaveRecursiveEvaluation({
    isEeUI,
    relationCol,
    relationType: relation.type as any,
    dbClientType: getBaseType(meta.value?.source_id),
  })
  */
})

const useRecursiveEvaluation = computed({
  get: () => {
    return vModel.value.meta?.useRecursiveEvaluation ?? false
  },
  set: (value: boolean) => {
    vModel.value.meta = vModel.value.meta ?? {}
    vModel.value.meta.useRecursiveEvaluation = value
  },
})

const columns = computed<ColumnType[]>(() => {
  if (!selectedTable.value?.id) {
    return []
  }
  return getMetaByKey(selectedTable.value.base_id, selectedTable.value.id)?.columns.filter(
    (c: ColumnType) =>
      vModel.value.fk_lookup_column_id === c.id ||
      getValidLookupColumn({
        column: c,
        lookupColumnId: vModel.value.id,
      }),
  )
})

const limitRecToCond = computed({
  get() {
    return !!vModel.value.meta?.enableConditions
  },
  set(value) {
    vModel.value.meta = vModel.value.meta || {}
    vModel.value.meta.enableConditions = value

    $e('c:lookup:limit-record-by-filter', { status: value })
  },
})

// ── Lookup Limit (EE, licensed) — "limit items shown", persisted to column meta. ──
// NOTE: lookup *sort* is NOT stored in meta; it lives in the Sort table scoped by
// `fk_lookup_col_id` (like lookup conditions use the Filter table), edited by the
// reusable LookupSort component below and applied by the backend via
// applyLookupSortAndLimit + sortV2.
const lookupLimitEnabled = computed({
  get: () => !!vModel.value.meta?.lookup_limit?.value,
  set(value: boolean) {
    vModel.value.meta = vModel.value.meta || {}
    if (value) {
      vModel.value.meta.lookup_limit = { type: vModel.value.meta.lookup_limit?.type || 'first', value: 1 }
    } else {
      delete vModel.value.meta.lookup_limit
    }
  },
})
const lookupLimitType = computed({
  get: () => vModel.value.meta?.lookup_limit?.type || 'first',
  set(v: 'first' | 'last') {
    vModel.value.meta = vModel.value.meta || {}
    vModel.value.meta.lookup_limit = { type: v, value: vModel.value.meta.lookup_limit?.value || 1 }
  },
})
const lookupLimitValue = computed({
  get: () => vModel.value.meta?.lookup_limit?.value || 1,
  set(v: number) {
    vModel.value.meta = vModel.value.meta || {}
    vModel.value.meta.lookup_limit = { type: vModel.value.meta.lookup_limit?.type || 'first', value: Math.max(1, +v || 1) }
  },
})

// Provide related table meta for filter conditions
provide(
  MetaInj,
  computed(() => {
    if (!selectedTable.value) return {}

    return getMetaByKey(selectedTable.value.base_id, selectedTable.value.id) || {}
  }),
)

// Eagerly load the related table meta so the filter column dropdown is populated.
watch(
  selectedTable,
  async (table) => {
    if (table?.base_id && table?.id) {
      await getMeta({ baseId: table.base_id, tableIdOrTitle: table.id })
    }
  },
  { immediate: true },
)

onMounted(() => {
  if (isEdit.value) {
    vModel.value.fk_lookup_column_id = vModel.value.colOptions?.fk_lookup_column_id
    vModel.value.fk_relation_column_id = vModel.value.colOptions?.fk_relation_column_id
  }
})

watch(
  () => filterRef.value?.filters,
  (next) => {
    if (!vModel.value) return
    vModel.value.filters = next ? [...next] : pendingFilterDeletes(vModel.value.filters)
  },
  { deep: true },
)

watch(filterRef, (filterComponent) => {
  if (filterComponent) initialFilters.value = undefined
})

// Sync the lookup sort builder's local, status-tagged set into the column body so
// postColumnAdd/postColumnUpdate persist it against fk_lookup_col_id on save.
watch(
  () => sortRef.value?.sorts,
  (next) => {
    if (!vModel.value) return
    vModel.value.sorts = next ? [...next] : []
  },
  { deep: true },
)

// Sort is a toggle like Filter and Limit. The builder stays mounted while off so it can
// load persisted sorts and carry their deletion into the column body on save.
const isSortEnabled = ref(false)

const hasLookupSorts = computed(() => (sortRef.value?.sorts || []).some((s: { status?: string }) => s.status !== 'delete'))

watch(hasLookupSorts, (has) => {
  // Removing the last sort turns the option off
  isSortEnabled.value = has
})

// Sorts as they were before the switch went off, so turning it back on before saving restores them
const sortsBeforeOff = ref<Record<string, any>[] | null>(null)

function onSortToggle(value: boolean) {
  isSortEnabled.value = value
  if (!sortRef.value) return

  // On: bring back the sorts it was switched off with, else start with one sort, like filters
  if (value) {
    if (sortsBeforeOff.value) {
      sortRef.value.sorts = sortsBeforeOff.value
      sortsBeforeOff.value = null
    }
    if (!hasLookupSorts.value) sortRef.value.addSort()
    return
  }

  // Off: persisted sorts are tagged for deletion, unsaved ones dropped
  sortsBeforeOff.value = (sortRef.value.sorts || []).map((sort: Record<string, any>) => ({ ...sort }))
  sortRef.value.sorts = (sortRef.value.sorts || [])
    .filter((sort: { id?: string }) => sort.id)
    .map((sort: Record<string, any>) => ({ ...sort, status: 'delete' }))
}

// The kept sorts point at the old target table
watch(
  () => vModel.value?.fk_relation_column_id,
  () => {
    sortsBeforeOff.value = null
  },
)

const getNextColumnId = () => {
  const usedLookupColumnIds = (meta.value?.columns || [])
    .filter((c) => c.uidt === UITypes.Lookup)
    .map((c) => (c.colOptions as LookupType)?.fk_lookup_column_id)

  return columns.value.find((c) => !usedLookupColumnIds.includes(c.id))?.id
}

const onRelationColChange = async () => {
  if (selectedTable.value) {
    await getMeta({ baseId: selectedTable.value.base_id, tableIdOrTitle: selectedTable.value.id })
  }
  vModel.value.fk_lookup_column_id = getNextColumnId() || columns.value?.[0]?.id
  onDataTypeChange()
}

// a target carried over from a Rollup is kept only if it can be looked up;
// checked once the linked table's fields have loaded
let isCarriedTargetPending = !isEdit.value && !!vModel.value.fk_relation_column_id && !!vModel.value.fk_lookup_column_id

watch(
  () => lookupTargetMeta.value?.columns,
  (cols) => {
    if (!isCarriedTargetPending || !cols?.length) return
    isCarriedTargetPending = false

    const target = cols.find((c) => c.id === vModel.value.fk_lookup_column_id)
    if (target && getValidLookupColumn({ column: target, lookupColumnId: vModel.value.id })) {
      vModel.value.lookupColumnTitle = target.title || target.column_name
      updateFieldName()
    } else {
      // cleared first: `columns` always lists the current target, valid or not
      vModel.value.fk_lookup_column_id = null
      vModel.value.fk_lookup_column_id = getNextColumnId() || columns.value?.[0]?.id
    }

    onDataTypeChange()
  },
  { immediate: true },
)

watchEffect(() => {
  if (!refTables.value.length) {
    disableSubmitBtn.value = true
  } else if (refTables.value.length && disableSubmitBtn.value) {
    disableSubmitBtn.value = false
  }
})

watch(
  () => vModel.value.fk_relation_column_id,
  (newValue) => {
    if (!newValue) return

    const selectedTable = refTables.value.find((t) => t.col.fk_column_id === newValue)
    if (selectedTable) {
      vModel.value.lookupTableTitle = selectedTable?.title || selectedTable.table_name
    }
  },
)

watch(
  () => vModel.value.fk_lookup_column_id,
  (newValue) => {
    if (!newValue) return

    const selectedColumn = columns.value.find((c) => c.id === newValue)
    if (selectedColumn) {
      vModel.value.lookupColumnTitle = selectedColumn?.title || selectedColumn.column_name

      updateFieldName()
    }
  },
)

// Reset the format options object whenever the display type is cleared (mirrors Formula).
watch(
  () => vModel.value.meta?.display_type,
  (value, oldValue) => {
    if (oldValue === undefined && !value) {
      vModel.value.meta.display_column_meta = { meta: {}, custom: {} }
    }
  },
  { immediate: true },
)

// Drop a stale display type when the resolved result type no longer supports it
// (e.g. the looked-up field was changed from a number to a text column).
watch(lookupResultType, () => {
  // until every table is loaded, the result type is a partial one
  if (missingLookupMeta.value) return

  const allowed = getUITypesForLookupResultType(lookupResultType.value)
  if (vModel.value.meta?.display_type && !allowed.includes(vModel.value.meta.display_type)) {
    vModel.value.meta.display_type = null
  }
})

const onFilterLabelClick = () => {
  if (!selectedTable.value) return

  limitRecToCond.value = !limitRecToCond.value
}

const handleScrollIntoView = () => {
  filterRef.value?.$el?.scrollIntoView({
    behavior: 'smooth',
    block: 'start',
    inline: 'nearest',
  })
}
</script>

<template>
  <div v-if="refTables.length" class="w-full">
    <NcTabs v-model:active-key="activeTabKey" class="nc-lookup-options-tabs">
      <NcTabPane key="configuration">
        <template #tab>
          <div class="tab" data-testid="nc-lookup-tab-configuration">{{ $t('general.general') }}</div>
        </template>
        <div class="w-full flex flex-col gap-4 pt-4">
          <div class="grid grid-cols-2 gap-3">
            <NcFormItem :label="$t('labels.linkField')" v-bind="validateInfos.fk_relation_column_id">
              <NcSelectBase
                v-model:value="vModel.fk_relation_column_id"
                :placeholder="$t('labels.fieldEditor.selectAField')"
                :dropdown-match-select-width="false"
                dropdown-class-name="!w-80 !rounded-lg nc-dropdown-relation-table nc-field-editor-menu"
                @change="onRelationColChange"
              >
                <template #suffixIcon>
                  <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
                </template>
                <NcSelectOption v-for="(table, i) of refTables" :key="i" :value="table.col.fk_column_id">
                  <div class="flex gap-2 w-full justify-between truncate items-center">
                    <div class="nc-relation-title flex-none max-w-[75%] min-w-0 flex items-center gap-2">
                      <SmartsheetHeaderIcon :column="table.column" />

                      <NcTooltip class="truncate min-w-0" show-on-truncate-only>
                        <template #title>{{ table.column.title }}</template>
                        {{ table.column.title }}
                      </NcTooltip>
                    </div>
                    <div class="min-w-0 inline-flex items-center gap-2">
                      <div class="text-[11px] leading-4 flex-1 truncate text-nc-content-gray-subtle2 nc-relation-details">
                        <NcTooltip class="truncate" show-on-truncate-only>
                          <template #title>{{ table.title || table.table_name }}</template>
                          {{ table.title || table.table_name }}
                        </NcTooltip>
                      </div>
                      <component
                        :is="iconMap.check"
                        v-if="vModel.fk_relation_column_id === table.col.fk_column_id"
                        id="nc-selected-item-icon"
                        class="text-nc-content-brand w-4 h-4"
                      />
                    </div>
                  </div>
                </NcSelectOption>
              </NcSelectBase>
            </NcFormItem>

            <NcFormItem
              :label="$t('labels.fieldEditor.lookupField')"
              v-bind="vModel.fk_relation_column_id ? validateInfos.fk_lookup_column_id : undefined"
            >
              <NcSelectBase
                v-model:value="vModel.fk_lookup_column_id"
                name="fk_lookup_column_id"
                :placeholder="$t('labels.fieldEditor.selectAField')"
                :disabled="!vModel.fk_relation_column_id"
                show-search
                :filter-option="antSelectFilterOption"
                dropdown-class-name="nc-dropdown-relation-column nc-field-editor-menu"
                @change="onDataTypeChange"
              >
                <template #suffixIcon>
                  <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
                </template>
                <NcSelectOption v-for="column of columns" :key="column.title" :value="column.id">
                  <div class="w-full flex gap-2 truncate items-center justify-between">
                    <div class="inline-flex items-center gap-2 flex-1 truncate">
                      <SmartsheetHeaderIcon :column="column" />

                      <div class="truncate flex-1">{{ column.title }}</div>
                    </div>

                    <component
                      :is="iconMap.check"
                      v-if="vModel.fk_lookup_column_id === column.id"
                      id="nc-selected-item-icon"
                      class="text-nc-content-brand w-4 h-4"
                    />
                  </div>
                </NcSelectOption>
              </NcSelectBase>
            </NcFormItem>
          </div>

          <!-- Optional settings appear once a link field is picked -->
          <div v-if="selectedTable && (canUseRecursiveEvaluation || showEEFeatures)" class="flex flex-col gap-3">
            <SmartsheetColumnOptionToggle
              v-if="canUseRecursiveEvaluation"
              v-model:checked="useRecursiveEvaluation"
              :label="$t('msg.evaluateRecursively')"
              :helper="$t('labels.fieldEditor.evaluateRecursivelyHelper')"
            />

            <template v-if="showEEFeatures">
              <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_LOOKUP_LIMIT_RECORDS_BY_FILTER">
                <template #default="{ click }">
                  <SmartsheetColumnOptionToggle
                    :checked="limitRecToCond"
                    data-testid="nc-lookup-limit-record-filters"
                    @change="
                      (value: boolean) => {
                        if (value && click(PlanFeatureTypes.FEATURE_LOOKUP_LIMIT_RECORDS_BY_FILTER)) return
                        onFilterLabelClick()
                      }
                    "
                  >
                    {{ $t('labels.fieldEditor.filterRecords') }}
                    <PaymentUpgradeBadge
                      v-if="!limitRecToCond"
                      :feature="PlanFeatureTypes.FEATURE_LOOKUP_LIMIT_RECORDS_BY_FILTER"
                      :content="
                        $t('upgrade.upgradeToIncludeLinkedRecordsThatMeetSpecificConditions', {
                          plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_LOOKUP_LIMIT_RECORDS_BY_FILTER),
                        })
                      "
                    />
                  </SmartsheetColumnOptionToggle>
                </template>
              </PaymentUpgradeBadgeProvider>

              <div v-if="limitRecToCond" class="nc-field-option-filters nc-scrollbar-thin">
                <LazySmartsheetToolbarColumnFilter
                  ref="filterRef"
                  :show-empty-placeholder="false"
                  hide-checkbox
                  add-filter-when-empty
                  :model-value="initialFilters"
                  class="!p-0"
                  :auto-save="false"
                  :show-loading="false"
                  link
                  flush
                  hide-sole-where
                  :show-dynamic-condition="false"
                  :root-meta="meta"
                  :link-col-id="vModel.id"
                  @update:filters-length="(count: number) => !count && (limitRecToCond = false)"
                  @add-filter="handleScrollIntoView"
                  @add-filter-group="handleScrollIntoView"
                />
              </div>

              <!-- Lookup Sort + Limit (EE, licensed) — persisted to column meta.
                   PG-only: the ordered/limited read lives in the PG query path
                   (ee/dbQueryClient/pg.ts) and is a no-op on mysql/sqlite/oracle/
                   external sources, so don't surface the option there. -->
              <template v-if="isPg(meta?.source_id)">
                <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_LOOKUP_SORT_LIMIT">
                  <template #default="{ click }">
                    <SmartsheetColumnOptionToggle
                      :checked="lookupLimitEnabled"
                      data-testid="nc-lookup-limit-items"
                      @change="
                        (value: boolean) => {
                          if (value && click(PlanFeatureTypes.FEATURE_LOOKUP_SORT_LIMIT)) return
                          lookupLimitEnabled = value
                        }
                      "
                    >
                      {{ $t('labels.fieldEditor.limitRecords') }}
                      <PaymentUpgradeBadge
                        v-if="!lookupLimitEnabled"
                        :feature="PlanFeatureTypes.FEATURE_LOOKUP_SORT_LIMIT"
                        :content="
                          $t('upgrade.upgradeToSortAndLimitLookupValues', {
                            plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_LOOKUP_SORT_LIMIT),
                          })
                        "
                      />
                    </SmartsheetColumnOptionToggle>
                    <div v-if="lookupLimitEnabled" class="flex items-center gap-2 pl-9 text-sm text-nc-content-gray">
                      <span>{{ $t('labels.fieldEditor.showThe') }}</span>
                      <NcSelect
                        v-model:value="lookupLimitType"
                        class="!w-24 nc-lookup-limit-type nc-select-shadow"
                        data-testid="nc-lookup-limit-type"
                        dropdown-class-name="nc-dropdown-lookup-limit-type nc-field-editor-menu"
                      >
                        <NcSelectOption value="first">{{ $t('general.first').toLowerCase() }}</NcSelectOption>
                        <NcSelectOption value="last">{{ $t('general.last').toLowerCase() }}</NcSelectOption>
                      </NcSelect>
                      <div data-testid="nc-lookup-limit-value">
                        <NcInputNumber
                          v-model:value="lookupLimitValue"
                          :min="1"
                          class="!w-16 nc-lookup-limit-value nc-input-shadow"
                        />
                      </div>
                    </div>

                    <!-- Sort records (lookup-scoped, backed by the Sort table). Held
                         locally and persisted with the column on save. Gated (like the
                         limit toggle) behind FEATURE_LOOKUP_SORT_LIMIT. -->
                    <SmartsheetColumnOptionToggle
                      :checked="isSortEnabled"
                      data-testid="nc-lookup-sort-records"
                      @change="
                        (value: boolean) => {
                          if (value && click(PlanFeatureTypes.FEATURE_LOOKUP_SORT_LIMIT)) return
                          onSortToggle(value)
                        }
                      "
                    >
                      {{ $t('labels.fieldEditor.sortRecords') }}
                      <PaymentUpgradeBadge
                        v-if="!isSortEnabled"
                        :feature="PlanFeatureTypes.FEATURE_LOOKUP_SORT_LIMIT"
                        :content="
                          $t('upgrade.upgradeToSortAndLimitLookupValues', {
                            plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_LOOKUP_SORT_LIMIT),
                          })
                        "
                      />
                    </SmartsheetColumnOptionToggle>
                    <div v-show="isSortEnabled" class="pl-9">
                      <LazySmartsheetColumnLookupSort ref="sortRef" :column-id="vModel.id" :target-meta="lookupTargetMeta" />
                    </div>
                  </template>
                </PaymentUpgradeBadgeProvider>
              </template>
            </template>
          </div>
        </div>
      </NcTabPane>

      <NcTabPane key="formatting" :disabled="!vModel.fk_lookup_column_id">
        <template #tab>
          <div class="tab" data-testid="nc-lookup-tab-formatting">{{ $t('labels.formatting') }}</div>
        </template>
        <div class="w-full flex flex-col gap-4 pt-4">
          <template v-if="isFormattable">
            <NcFormItem class="!mb-0" :label="$t('general.format')">
              <NcSelect
                v-model:value="vModel.meta.display_type"
                v-e="['c:lookup:format-type:select']"
                class="w-full nc-select-shadow"
                :placeholder="$t('labels.selectAFormatType')"
                allow-clear
                data-testid="nc-lookup-format-type"
                dropdown-class-name="nc-field-editor-menu"
              >
                <NcSelectOption v-for="option in displayTypeOptions" :key="option.value" :value="option.value">
                  <div class="flex w-full items-center gap-2 justify-between">
                    <div class="w-full flex items-center gap-2">
                      <component :is="option.icon" class="nc-field-icon" />
                      {{ option.label }}
                    </div>
                    <component
                      :is="iconMap.check"
                      v-if="option.value === vModel.meta?.display_type"
                      id="nc-selected-item-icon"
                      class="text-nc-content-brand w-4 h-4"
                    />
                  </div>
                </NcSelectOption>
              </NcSelect>
            </NcFormItem>

            <SmartsheetColumnCurrencyOptions
              v-if="vModel.meta.display_type === UITypes.Currency"
              :value="vModel.meta.display_column_meta"
            />
            <SmartsheetColumnDecimalOptions
              v-else-if="vModel.meta.display_type === UITypes.Decimal"
              :value="vModel.meta.display_column_meta"
            />
            <SmartsheetColumnPercentOptions
              v-else-if="vModel.meta.display_type === UITypes.Percent"
              :value="vModel.meta.display_column_meta"
            />
            <SmartsheetColumnDateOptions
              v-else-if="vModel.meta.display_type === UITypes.Date"
              :value="vModel.meta.display_column_meta"
            />
            <SmartsheetColumnDateTimeOptions
              v-else-if="vModel.meta.display_type === UITypes.DateTime"
              :value="vModel.meta.display_column_meta"
            />
            <SmartsheetColumnTimeOptions
              v-else-if="vModel.meta.display_type === UITypes.Time"
              :value="vModel.meta.display_column_meta"
            />
          </template>

          <div v-else class="text-nc-content-gray-subtle2 text-bodySm max-w-[440px]" data-testid="nc-lookup-not-formattable">
            {{ $t('msg.info.lookupResultTypeNotFormattable') }}
          </div>
        </div>
      </NcTabPane>
    </NcTabs>
  </div>
  <div v-else>
    <NcInlineAlert type="warning" show-icon>
      <template #icon><GeneralIcon icon="alertTriangle" class="h-6 w-6" width="24" height="24" /></template>
      <template #message> {{ $t('objects.ncMessage.warning') }} </template>
      <template #description>
        {{
          $t('msg.linkColumnClearNotSupportedYet', {
            type: 'Lookup',
          })
        }}
      </template>
    </NcInlineAlert>
  </div>
</template>

<style scoped lang="scss">
// Details are hidden in the closed select, so the name can use the full width
:deep(.ant-select-selector .ant-select-selection-item .nc-relation-title) {
  @apply !max-w-full;
}

:deep(.ant-select-selector .ant-select-selection-item .nc-relation-details) {
  @apply hidden;
}

:deep(.nc-filter-grid) {
  @apply !pr-0;
}

// Keep the "Limit to the [First/Last] [N]" controls visually consistent — the
// NcSelect and the number input should share the same height + corner radius.
:deep(.nc-lookup-limit-value) {
  @apply !h-8 !rounded-lg;

  .ant-input-number-input-wrap,
  .ant-input-number-input {
    @apply !h-full;
  }
}

.nc-lookup-options-tabs {
  :deep(.ant-tabs-nav) {
    @apply !mb-0 !pl-0;
  }

  :deep(.ant-tabs-nav-wrap) {
    @apply !pl-0;
  }

  :deep(.ant-tabs-tab) {
    @apply !pt-1 !pb-0;
  }

  :deep(.ant-tabs-tab-btn) {
    @apply !mb-1;
  }
}
</style>
