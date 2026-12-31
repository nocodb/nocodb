/** Asks before deleting several records; a single record is deleted right away, with Undo as the way back. */
export function useConfirmDeleteRecords() {
  const { t } = useI18n()

  const { showWarningModal } = useNcConfirmModal()

  async function confirmDeleteRecords(count: number, remove: () => unknown) {
    if (count <= 1) {
      await remove()
      return
    }

    showWarningModal({
      title: t('labels.commandPalette.confirmDeleteRecords', { count }, count),
      // Only EE keeps deleted records in the trash
      content: isEeUI ? t('labels.commandPalette.confirmDeleteRecordsBody') : undefined,
      showCancelBtn: true,
      okText: t('general.delete'),
      okProps: { type: 'danger' },
      okCallback: async () => {
        await remove()
      },
    })
  }

  return { confirmDeleteRecords }
}
