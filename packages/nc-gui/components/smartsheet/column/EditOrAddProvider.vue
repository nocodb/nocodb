<script lang="ts" setup>
// todo: Remove this "Provider" component and use the "EditOrAdd" component directly
import type { ColumnReqType, ColumnType } from 'nocodb-sdk'

interface Props {
  column?: ColumnType
  columnPosition?: Pick<ColumnReqType, 'column_order'>
  preload?: Partial<ColumnType>
  tableExplorerColumns?: ColumnType[]
  editDescription?: boolean
  fromTableExplorer?: boolean
  isColumnValid?: (value: Partial<ColumnType>) => boolean
  disableTitleFocus?: boolean
  interfaceNote?: boolean
}

const props = defineProps<Props>()

const emit = defineEmits(['submit', 'cancel', 'mounted'])

const meta = inject(MetaInj, ref())

const { column, preload, tableExplorerColumns, fromTableExplorer, isColumnValid, editDescription } = toRefs(props)

const { isSaving } = useProvideColumnCreateStore(meta, column, tableExplorerColumns, fromTableExplorer, isColumnValid)

const { isWebhookCreateModalOpen, isAiButtonConfigModalOpen, isConvertLinkV2ModalOpen } = useColumnCreateStoreOrThrow()

const { isUpgradeDialogOpen } = useEeConfig()

/**
 * Determines whether the root dropdown should remain open.
 *
 * This function prevents the root dropdown from closing when certain modals are open.
 * The current implementation checks if either the Webhook Create Modal / the AI Button Config Modal
 * / the Convert Link V2 Modal / a plan upgrade dialog is active / Saving column, but developers can extend this logic to include more modals as needed.
 *
 * @returns {boolean} - Returns `true` if any of the specified modals (e.g., Webhook Create Modal, AI Button Config Modal) are open, otherwise `false`.
 */
const shouldKeepModalOpen = (): boolean => {
  return (
    isSaving.value ||
    isWebhookCreateModalOpen.value ||
    isAiButtonConfigModalOpen.value ||
    isConvertLinkV2ModalOpen.value ||
    isUpgradeDialogOpen.value ||
    // The Smart text default value is edited in its modal, outside the dropdown
    !!document.querySelector('.nc-smart-text-modal .ant-modal.active')
  )
}

defineExpose({
  shouldKeepModalOpen,
})
</script>

<template>
  <SmartsheetColumnEditOrAdd
    :preload="preload"
    :column-position="props.columnPosition"
    :edit-description="editDescription"
    :from-table-explorer="props.fromTableExplorer || false"
    :disable-title-focus="disableTitleFocus"
    :interface-note="props.interfaceNote"
    @submit="emit('submit', $event)"
    @cancel="emit('cancel')"
    @mounted="emit('mounted')"
  />
</template>
