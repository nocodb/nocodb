<script setup lang="ts">
import type { ColumnType } from 'nocodb-sdk'
import { type Ref, ref } from 'vue'
import { forcedNextTick } from '../../utils/browserUtils'
import { LazyVirtualCellComponentsLinkRecordDropdown } from '#components'

// Display surfaces (cards) can't open the link dropdown or reach the hover actions.
const { displayOnly = false } = defineProps<{ displayOnly?: boolean }>()

const column = inject(ColumnInj)!

const row = inject(RowInj)!

const cellValue = inject(CellValueInj)!

const reloadRowTrigger = inject(ReloadRowDataHookInj, createEventHook())

const isForm = inject(IsFormInj, ref(false))

const isExpandedForm = inject(IsExpandedFormOpenInj, ref(false))

const isInterfaceUi = useIsInterfaceUi()

const cellClickHook = inject(CellClickHookInj, null)

const onDivDataCellEventHook = inject(OnDivDataCellEventHookInj, null)

const readOnly = inject(ReadonlyInj, ref(false))

const isUnderLookup = inject(IsUnderLookupInj, ref(false))

// Inject breadcrumbs before dropdown teleport boundary
const parentBreadcrumbs = inject(TemplateBreadcrumbsInj, ref([]))

const listItemsDlg = ref(false)

const childListDlg = ref(false)

const isOpen = ref(false)

const hideBackBtn = ref(false)

const rowHeight = inject(RowHeightInj, ref())

const isCanvasInjected = inject(IsCanvasInjectionInj, false)

const clientMousePosition = inject(ClientMousePositionInj, reactive(clientMousePositionDefaultValue))

const canvasCellEventData = inject(CanvasCellEventDataInj, reactive<CanvasCellEventDataInjType>({}))

const cellEventHook = inject(CellEventHookInj, null)

const { isUIAllowed } = useRoles()

const { state, isNew, removeLTARRef } = useSmartsheetRowStoreOrThrow()

const { relatedTableMeta, loadRelatedTableMeta, relatedTableDisplayValueProp, relatedChipDisplay, unlink, meta } =
  useProvideLTARStore(column as Ref<Required<ColumnType>>, row, isNew, reloadRowTrigger.trigger)

await loadRelatedTableMeta()

const hasEditPermission = computed(() => {
  return (
    ((!readOnly.value && isUIAllowed('dataEdit') && !isUnderLookup.value) || (isForm.value && !readOnly.value)) &&
    !(meta.value?.synced && column.value?.readonly)
  )
})

// Interface grid/list viz provide 'simple' — one compact combined list replaces
// both the linked and the search-to-link classic surfaces.
const { isSimpleLinkRecordList, isSimpleLinkRecordListReadonly } = useLinkRecordDropdownVariant(hasEditPermission)

const localCellValue = computed<any[]>(() => {
  // A to-many LTAR cell value can be a count (number) rather than the records
  // array — e.g. in grid/list responses. Always return an array so consumers
  // like `cells` (which calls `.reduce`) can't hit "reduce is not a function".
  if (cellValue?.value) {
    return ncIsArray(cellValue.value) ? cellValue.value : []
  } else if (isNew.value) {
    const stateValue = state?.value?.[column?.value.title as string]
    return ncIsArray(stateValue) ? stateValue : []
  }
  return []
})

const cells = computed(() =>
  localCellValue.value.reduce((acc, curr) => {
    if (!relatedTableDisplayValueProp.value) return acc

    return [...acc, { ...relatedChipDisplay(curr), item: curr }]
  }, []),
)

const unlinkRef = async (rec: Record<string, any>) => {
  if (isNew.value) {
    await removeLTARRef(rec, column.value)
  } else {
    await unlink(rec)
  }
}

const onAttachRecord = () => {
  childListDlg.value = false
  listItemsDlg.value = true
  hideBackBtn.value = false
}

const onAttachLinkedRecord = () => {
  listItemsDlg.value = false
  childListDlg.value = true
}

const openChildList = () => {
  if (isUnderLookup.value) return

  childListDlg.value = true
  listItemsDlg.value = false

  isOpen.value = true
  hideBackBtn.value = false
}

const openListDlg = () => {
  if (!hasEditPermission.value) return

  listItemsDlg.value = true
  childListDlg.value = false
  isOpen.value = true
  hideBackBtn.value = true
}

useSelectedCellKeydownListener(inject(ActiveCellInj, ref(false)), (e: KeyboardEvent) => {
  switch (e.key) {
    case 'Enter':
      listItemsDlg.value = true
      e.stopPropagation()
      break
  }
})

const m2mColumn = computed(
  () =>
    relatedTableMeta.value?.columns?.find((c: any) => c.title === relatedTableDisplayValueProp.value) as ColumnType | undefined,
)

watch([childListDlg, listItemsDlg], () => {
  isOpen.value = childListDlg.value || listItemsDlg.value
})

watch(
  isOpen,
  (next) => {
    if (!next) {
      listItemsDlg.value = false
      childListDlg.value = false
    }
  },
  { flush: 'post' },
)

const active = inject(ActiveCellInj, ref(false))
function onCellClick(e: Event) {
  if (e.type !== 'click') return
  if (isExpandedForm.value || isForm.value || active.value) {
    // New record with no links yet: open the picker, not the empty linked list. Covers interfaces and every
    // IsFormInj surface but the expanded form: form view and builder, AI button and workflow field editors.
    if (
      (isInterfaceUi.value || (isForm.value && !isExpandedForm.value)) &&
      isNew.value &&
      hasEditPermission.value &&
      !localCellValue.value.length &&
      !isSimpleLinkRecordList.value
    ) {
      return openListDlg()
    }

    openChildList()
  }
}

const onCellEvent = (event?: Event) => {
  if (!(event instanceof KeyboardEvent) || !event.target || isActiveInputElementExist(event)) return

  if (isExpandCellKey(event)) {
    if (childListDlg.value) {
      listItemsDlg.value = false
      childListDlg.value = false
    } else {
      openChildList()
    }

    return true
  }
}

onMounted(() => {
  onDivDataCellEventHook?.on(onCellClick)
  cellClickHook?.on(onCellClick)
  cellEventHook?.on(onCellEvent)

  if (isUnderLookup.value || !isCanvasInjected || isExpandedForm.value || !clientMousePosition) return

  forcedNextTick(() => {
    if (onCellEvent(canvasCellEventData.event)) return

    if (getElementAtMouse('.nc-canvas-table-editable-cell-wrapper .nc-many-to-many-plus-icon', clientMousePosition)) {
      openListDlg()
    } else if (getElementAtMouse('.nc-canvas-table-editable-cell-wrapper .nc-many-to-many-maximize-icon', clientMousePosition)) {
      openChildList()
    } else if (hasEditPermission.value) {
      openListDlg()
    } else {
      openChildList()
    }
  })
})

onUnmounted(() => {
  onDivDataCellEventHook?.off(onCellClick)
  cellClickHook?.off(onCellClick)
  cellEventHook?.off(onCellEvent)
})
</script>

<template>
  <component
    :is="displayOnly ? SlotPassthrough : LazyVirtualCellComponentsLinkRecordDropdown"
    v-model:is-open="isOpen"
    :variant="isSimpleLinkRecordList ? 'simple' : 'classic'"
  >
    <div class="nc-cell-field flex items-center gap-1 w-full chips-wrapper min-h-6.5 relative">
      <div
        class="chips flex items-center img-container flex-1 hm-items min-w-0 overflow-y-auto overflow-x-hidden"
        :class="{ 'flex-wrap': rowHeight !== 1 }"
        :style="{ maxHeight: `${rowHeightInPx[rowHeight]}px` }"
      >
        <template v-if="cells">
          <VirtualCellComponentsItemChip
            v-for="(cell, i) of cells"
            :key="i"
            :item="cell.item"
            :value="cell.value"
            :column="cell.column"
            :show-unlink-button="false"
            :truncate="false"
            @unlink="unlinkRef(cell.item)"
          />

          <span v-if="!isUnderLookup && cells?.length === 10" class="caption pointer ml-1 grey--text" @click.stop="openChildList">
            {{ $t('labels.moreEllipsis') }}
          </span>
        </template>
      </div>

      <div
        v-if="!displayOnly && (!isUnderLookup || isForm)"
        class="flex justify-end gap-[2px] min-h-4 items-center absolute right-0 top-0 bottom-0 many-to-many-actions"
        :class="{ active }"
        @click.stop
      >
        <NcButton
          v-if="hasEditPermission && !isSimpleLinkRecordList"
          size="xxsmall"
          type="secondary"
          class="nc-action-icon nc-many-to-many-plus-icon !h-5 !w-5 !min-w-5"
          :aria-label="$t('activity.linkRecord')"
          @click.stop="openListDlg"
        >
          <GeneralIcon icon="plus" class="text-[14px] nc-plus h-3 w-3" />
        </NcButton>
        <!-- Simple picker context: plain select-style chevron, no button chrome -->
        <GeneralIcon
          v-if="isSimpleLinkRecordList"
          icon="chevronDown"
          class="nc-action-icon nc-many-to-many-maximize-icon select-none text-nc-content-gray-muted cursor-pointer"
          @click.stop="openChildList"
        />
        <NcTooltip v-else :title="$t('tooltip.expandShiftSpace')" :disabled="isExpandedForm" class="flex">
          <NcButton
            size="xxsmall"
            type="secondary"
            class="nc-action-icon nc-many-to-many-maximize-icon !h-5 !w-5 !min-w-5"
            :aria-label="$t('general.expand')"
            @click.stop="openChildList"
          >
            <GeneralIcon icon="maximize" class="!h-3 !w-3" />
          </NcButton>
        </NcTooltip>
      </div>
    </div>

    <template #overlay>
      <LazyVirtualCellComponentsLinkRecordSimpleList
        v-if="isSimpleLinkRecordList && (childListDlg || listItemsDlg)"
        :model-value="childListDlg || listItemsDlg"
        :column="m2mColumn"
        :readonly="isSimpleLinkRecordListReadonly"
        @update:model-value="isOpen = $event"
        @escape="isOpen = false"
      />
      <LazyVirtualCellComponentsLinkedItems
        v-if="!isSimpleLinkRecordList && childListDlg"
        v-model="childListDlg"
        :cell-value="localCellValue"
        :column="m2mColumn"
        :items="cells.length"
        :parent-breadcrumbs="parentBreadcrumbs"
        @attach-record="onAttachRecord"
        @escape="isOpen = false"
      />
      <LazyVirtualCellComponentsUnLinkedItems
        v-if="!isSimpleLinkRecordList && listItemsDlg"
        v-model="listItemsDlg"
        :column="m2mColumn"
        :hide-back-btn="hideBackBtn"
        :parent-breadcrumbs="parentBreadcrumbs"
        @attach-linked-record="onAttachLinkedRecord"
        @escape="isOpen = false"
      />
    </template>
  </component>
</template>

<style lang="scss" scoped>
.many-to-many-actions {
  @apply hidden;
}

.many-to-many-actions.active,
.chips-wrapper:hover .many-to-many-actions {
  @apply flex;
}
</style>

<style lang="scss">
.nc-default-value-wrapper,
.nc-expanded-cell,
.ant-form-item-control-input {
  .many-to-many-actions {
    @apply !flex;
  }
}
</style>
