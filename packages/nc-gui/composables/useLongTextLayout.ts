// Size and clamping of a Long Text cell, shared by the full cell and its read-only preview.
export function useLongTextLayout() {
  const column = inject(ColumnInj, ref())

  const readOnlyInj = inject(ReadonlyInj, ref(false))

  const rowHeight = inject(RowHeightInj, ref(1 as const))

  const isExpandedFormOpen = inject(IsExpandedFormOpenInj, ref(false))

  const isEditColumn = inject(EditColumnInj, ref(false))

  const isForm = inject(IsFormInj, ref(false))

  const isGallery = inject(IsGalleryInj, ref(false))

  const isKanban = inject(IsKanbanInj, ref(false))

  const isUnderLookup = inject(IsUnderLookupInj, ref(false))

  const extensionConfig = inject(ExtensionConfigInj, ref({ isPageDesignerPreviewPanel: false }))

  const readOnly = computed(() => readOnlyInj.value || column.value?.readonly)

  const height = computed(() => {
    if (isExpandedFormOpen.value) return 36 * 4

    if (!rowHeight.value || rowHeight.value === 1 || isEditColumn.value) return 36

    return rowHeight.value * 36
  })

  const localRowHeight = computed(() => {
    if (readOnly.value && !isExpandedFormOpen.value && (isGallery.value || isKanban.value)) return 4

    return rowHeight.value
  })

  const isPageDesignerPreviewPanel = computed(() => extensionConfig.value.isPageDesignerPreviewPanel)

  const isFullHeight = computed(() => isForm.value || isPageDesignerPreviewPanel.value)

  const clampedLines = computed(() =>
    isUnderLookup.value && (isGallery.value || isKanban.value) && !isExpandedFormOpen.value
      ? 1
      : rowHeightTruncateLines(localRowHeight.value),
  )

  return {
    rowHeight,
    isExpandedFormOpen,
    isForm,
    height,
    localRowHeight,
    isPageDesignerPreviewPanel,
    isFullHeight,
    clampedLines,
  }
}
