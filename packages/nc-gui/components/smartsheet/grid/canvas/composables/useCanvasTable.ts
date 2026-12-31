import {
  CommonAggregations,
  PermissionEntity,
  PermissionKey,
  UITypes,
  computeAggregation,
  isAIPromptCol,
  isLinksOrLTAR,
  isOrderCol,
  isReadonlyVirtualColumn,
  isSystemColumn,
  isVirtualCol,
  ncHasProperties,
} from 'nocodb-sdk'
import type {
  ButtonType,
  ColumnType,
  FormulaType,
  GridType,
  LinkToAnotherRecordType,
  TableType,
  UserType,
  ViewType,
} from 'nocodb-sdk'
import type { WritableComputedRef } from '@vue/reactivity'
import { SpriteLoader } from '../loaders/SpriteLoader'
import { ImageWindowLoader } from '../loaders/ImageLoader'
import { MarkdownLoader } from '../loaders/markdownLoader'
import { getSingleMultiselectColOptions, getUserColOptions, parseCellWidth } from '../utils/cell'
import { getColumnReorderUpdates } from '../utils/headerUtils'
import { extractUserKeys } from '../../../../cell/User/utils'
import { clearTextCache, getAbstractType, selectOptionBgColorCache, selectOptionTextColorCache } from '../utils/canvas'
import {
  CELL_BOTTOM_BORDER_IN_PX,
  COLUMN_HEADER_HEIGHT_IN_PX,
  EDIT_INTERACTABLE,
  FROZEN_AREA_MAX_WIDTH_RATIO,
  GRID_HEADER_FONT,
  MOBILE_ROW_META_COLUMN_WIDTH,
  ROW_COLOR_BORDER_WIDTH,
  ROW_META_COLUMN_WIDTH,
} from '../utils/constants'
import { ActionManager } from '../loaders/ActionManager'
import { useGridCellHandler } from '../cells'
import { TableMetaLoader } from '../loaders/TableMetaLoader'
import type { CanvasGridColumn } from '../../../../../lib/types'
import { CanvasElement } from '../utils/CanvasElement'
import { calculateGroupRowTop, findGroupByPath, isGroupExpanded } from '../utils/groupby'
import { type GroupMoveBlockReason, getGroupLevelBlockReason, resolveGroupMove } from '../utils/groupMove'
import { BaseRoleLoader } from '../loaders/BaseRoleLoader'
import { isAutoFitSupported, measureAutoFitCell } from '../utils/autoFit'
import { useDataFetch } from './useDataFetch'
import { useCanvasRender } from './useCanvasRender'
import { useFreezeDivider } from './useFreezeDivider'
import { useColumnReorder } from './useColumnReorder'
import {
  AUTO_FIT_HEADER_PADDING,
  AUTO_FIT_MAX_WIDTH,
  RESIZE_HANDLE_WIDTH,
  normalizeWidth,
  useColumnResize,
} from './useColumnResize'
import { useKeyboardNavigation } from './useKeyboardNavigation'
import { useMouseSelection } from './useMouseSelection'
import { useFillHandler } from './useFillHandler'
import { type RowDropTarget, useRowReorder } from './useRowReOrder'
import { type BulkLtarOp, useCopyPaste } from './useCopyPaste'

export function useCanvasTable({
  anchorActiveCell,
  commentCell,
  rowHeightEnum,
  cachedRows,
  clearCache,
  chunkStates,
  totalRows,
  actualTotalRows,
  loadData,
  scrollLeft,
  scrollTop,
  width,
  height,
  scrollToCell,
  scrollToLeftEdge,
  aggregations,
  vSelectedAllRecords,
  vSelectedAllRecordsSkipPks,
  selectedRows,
  selectedHeaderColumnIds,
  updateRecordOrder,
  expandRows,
  updateOrSaveRow,
  bulkUpdateRows,
  bulkUpsertRows,
  expandForm,
  addEmptyRow,
  onActiveCellChanged,
  addNewColumn,
  mousePosition,
  setCursor,
  getRows,
  cachedGroups,
  toggleExpand,
  totalGroups,
  groupSyncCount: syncGroupCount,
  groupByColumns,
  fetchMissingGroupChunks,
  fetchMissingGroupAggregations,
  getDataCache,
  maxSelectionLimit,
  moveRowToGroup,
  scrollVerticallyBy,
}: {
  rowHeightEnum?: Ref<number | undefined>
  cachedRows: Ref<Map<number, Row>>
  clearCache: (visibleStartIndex: number, visibleEndIndex: number, path?: Array<number>) => void
  chunkStates: Ref<Array<'loading' | 'loaded' | undefined>>
  totalRows: Ref<number>
  actualTotalRows: Ref<number>
  loadData: (params?: any, shouldShowLoading?: boolean, path?: Array<number>) => Promise<Array<Row>>
  scrollLeft: Ref<number>
  scrollTop: Ref<number>
  width: Ref<number>
  height: Ref<number>
  scrollToCell: CanvasScrollToCellFn
  /** Jump the grid to `scrollLeft: 0` — the freeze divider only previews truthfully there. */
  scrollToLeftEdge: () => void
  aggregations: Ref<Record<string, any>>
  vSelectedAllRecords: WritableComputedRef<boolean>
  vSelectedAllRecordsSkipPks: WritableComputedRef<Record<string, string>>
  selectedRows: Ref<Row[]>
  selectedHeaderColumnIds: Ref<Set<string>>
  mousePosition: { x: number; y: number }
  expandForm: (row: Row, state?: Record<string, any>, fromToolbar?: boolean, path?: Array<number>) => void
  /** Interface pages: select the record-sheet's row when nothing is selected (see useKeyboardNavigation). */
  anchorActiveCell?: () => void
  /** Open a cell's comment thread (keyboard shortcut). */
  commentCell?: (row: Row, column: CanvasGridColumn, path: Array<number>) => void
  updateRecordOrder: (
    originalIndex: number,
    targetIndex: number | null,
    isFailed?: boolean,
    path?: Array<number>,
  ) => Promise<void>
  expandRows: ({
    newRows,
    newColumns,
    cellsOverwritten,
    rowsUpdated,
  }: {
    newRows: number
    newColumns: number
    cellsOverwritten: number
    rowsUpdated: number
  }) => Promise<{
    continue: boolean
    expand: boolean
  }>
  updateOrSaveRow: (
    row: Row,
    property?: string,
    ltarState?: Record<string, any>,
    args?: { metaValue?: TableType; viewMetaValue?: ViewType; allowFormerMembers?: boolean },
    beforeRow?: string,
    path?: Array<number>,
  ) => Promise<any>
  bulkUpsertRows: (
    insertRows: Row[],
    updateRows: Row[],
    props: string[],
    metas?: { metaValue?: TableType; viewMetaValue?: ViewType; skipRefresh?: boolean; allowFormerMembers?: boolean },
    newColumns?: Partial<ColumnType>[],
    path?: Array<number>,
  ) => Promise<Record<string, any>[] | void>
  bulkUpdateRows: (
    rows: Row[],
    props: string[],
    metas?: { metaValue?: TableType; viewMetaValue?: ViewType; skipRefresh?: boolean; allowFormerMembers?: boolean },
    path?: Array<number>,
  ) => Promise<void>
  addEmptyRow: (
    addAfter?: number,
    skipUpdate?: boolean,
    before?: string,
    overwrite?: Record<string, any>,
    path?: Array<number>,
  ) => Row | undefined
  onActiveCellChanged: () => void
  addNewColumn: () => void
  setCursor: SetCursorType
  getRows: (start: number, end: number, path?: Array<number>) => Promise<Row[]>
  cachedGroups: Ref<Map<number, CanvasGroup>>
  totalGroups: Ref<number>
  groupByColumns: ComputedRef<
    Array<{
      column: ColumnType
      order?: number
      sort: string
    }>
  >
  toggleExpand: (group: CanvasGroup) => void
  groupSyncCount: (group?: CanvasGroup) => Promise<void>
  fetchMissingGroupChunks: (startIndex: number, endIndex: number, parentGroup?: CanvasGroup, force?: boolean) => Promise<void>
  fetchMissingGroupAggregations: (groups: CanvasGroup[]) => void
  getDataCache: (path?: Array<number>) => {
    cachedRows: Ref<Map<number, Row>>
    totalRows: Ref<number>
    chunkStates: Ref<Array<'loading' | 'loaded' | undefined>>
    selectedRows: ComputedRef<Array<Row>>
    isRowSortRequiredRows: ComputedRef<Array<Row>>
  }
  maxSelectionLimit: ComputedRef<number>
  moveRowToGroup?: (params: {
    row: Row
    path: number[]
    targetPath: number[]
    patch: Record<string, any>
    changedLevel: number
  }) => Promise<void>
  scrollVerticallyBy: (delta: number) => void
}) {
  const { metas, getMeta, getPartialMeta } = useMetas()
  const { getBaseRoles } = useBases()
  const { isAllowed } = usePermissions()
  const { getColor, themeRepaintVersion } = useTheme()

  const { brandColor } = useBranding()
  const rowSlice = ref({ start: 0, end: 0 })
  const colSlice = ref({ start: 0, end: 0 })
  const activeCell = ref<{
    row?: number
    column?: number
    path?: Array<number>
  }>({ row: -1, column: -1, path: [] })
  const selection = ref(new CellRange())
  const hoverRow = ref<{
    path?: Array<number> | null
    rowIndex: number
  }>({
    path: [],
    rowIndex: -2,
  })
  const editEnabled = ref<CanvasEditEnabledType>(null)
  const isFillMode = ref(false)
  const dragOver = ref<ColumnDragOver | null>(null)
  const attachmentCellDropOver = ref<AttachmentCellDropOverType | null>(null)
  const spriteLoader = new SpriteLoader(() => triggerRefreshCanvas())
  const imageLoader = new ImageWindowLoader(() => triggerRefreshCanvas())
  const markdownLoader = new MarkdownLoader(() => triggerRefreshCanvas())
  const reloadVisibleDataHook = inject(ReloadVisibleDataHookInj, undefined)
  const reloadViewDataHook = inject(ReloadViewDataHookInj, createEventHook())
  const elementMap = new CanvasElement([])

  // Row Reorder related states
  const isDragging = ref(false)
  const draggedRowIndex = ref(-1)
  const draggedRowGroupPath = ref([])
  const targetRowIndex = ref(-1)
  const rowDropTarget = shallowRef<RowDropTarget | null>(null)
  const upgradeModalInlineState = ref({
    isHoveredLearnMore: false,
    isHoveredUpgrade: false,
  })

  const { appInfo, isMobileMode } = useGlobal()
  const { $api } = useNuxtApp()
  const { t } = useI18n()
  const { currentUser } = useUserSync()
  const { gridViewCols, metaColumnById, updateGridViewColumn, updateGridViewColumnWidths } = useViewColumnsOrThrow()
  const {
    eventBus,
    isDefaultView,
    meta,
    allFilters,
    sorts,
    isPkAvail: isPrimaryKeyAvailable,
    view,
    isSqlView,
    isExternalSource,
    isAlreadyShownUpgradeModal,
    gridEditEnabled,
    isViewOperationsAllowed,
  } = useSmartsheetStoreOrThrow()

  // Initialize loaders that need meta.base_id after meta is available
  const tableMetaLoader = new TableMetaLoader(getMeta, () => triggerRefreshCanvas(), (meta.value as TableType)?.base_id)
  const baseRoleLoader = new BaseRoleLoader(getBaseRoles, () => triggerRefreshCanvas())
  const { meta: metaKey, ctrl: ctrlKey } = useMagicKeys()
  const { isDataReadOnly, isUIAllowed } = useRoles()
  // Interface pages answer `isUIAllowed` with the interface role; this adds the base-role half.
  const { canRunInterfaceScripts } = useInterfacePermissions()
  const { isAiFeaturesEnabled, aiIntegrations, isNocoAiAvailable, generateRows: _generateRows } = useNocoAi()
  const { isFeatureEnabled } = useBetaFeatureToggle()
  const scriptStore = useScriptStore()
  const tooltipStore = useTooltipStore()
  const { blockExternalSourceRecordVisibility, blockRowColoring } = useEeConfig()
  const { isRowColouringEnabled } = useViewRowColorRender()

  const fields = inject(FieldsInj, ref([]))

  const baseStore = useBase()

  const { isMysql, isPg } = baseStore

  const { sqlUis, isSharedBase } = storeToRefs(baseStore)

  const { basesUser } = storeToRefs(useBases())

  const rowMetaColumnWidth = computed<number>(() => {
    // Phones show only the row number here (no checkbox, drag handle or comment bubble)
    const baseWidth = isMobileMode.value ? MOBILE_ROW_META_COLUMN_WIDTH : ROW_META_COLUMN_WIDTH
    return !blockRowColoring.value ? baseWidth + ROW_COLOR_BORDER_WIDTH + 4 : baseWidth
  })

  const rowColouringBorderWidth = computed<number>(() => {
    return isRowColouringEnabled.value ? ROW_COLOR_BORDER_WIDTH : 0
  })

  const isPublicView = inject(IsPublicInj, ref(false))

  const { resolvedUsers, resolveUsers } = useResolveUsers()

  const baseCollaborators = computed<(Partial<UserType> | Partial<User>)[]>(() =>
    meta.value?.base_id ? basesUser.value.get(meta.value?.base_id) || [] : [],
  )

  const collaboratorIds = computed(() => new Set((baseCollaborators.value || []).map((u) => u.id)))

  // Collaborators + any resolved external submitters (e.g. captured via a
  // "require sign-in" shared form) so CreatedBy / User cells can display users
  // who are not base members. Externals are display-only and never collaborators.
  const baseUsers = computed<(Partial<UserType> | Partial<User>)[]>(() => {
    const collaborators = baseCollaborators.value

    if (!resolvedUsers.value.size) return collaborators

    const externals: (Partial<UserType> | Partial<User>)[] = []
    for (const user of resolvedUsers.value.values()) {
      if (user?.id && !collaboratorIds.value.has(user.id)) {
        externals.push({ ...user, deleted: false } as Partial<UserType>)
      }
    }

    return externals.length ? [...collaborators, ...externals] : collaborators
  })

  // Column titles that may reference users (incl. CreatedBy / LastModifiedBy).
  const userColumnTitles = computed(() =>
    fields.value
      .filter((f) => f.title && [UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy].includes(f.uidt as UITypes))
      .map((f) => f.title as string),
  )

  // Scan loaded rows for user ids that are not base collaborators and resolve
  // them for display. Debounced — re-runs as chunks load / the user scrolls.
  const resolveExternalUsersFromRows = useDebounceFn(() => {
    // Public/shared views have no session to resolve with.
    if (isPublicView.value) return

    const baseId = meta.value?.base_id
    const tableId = meta.value?.id
    if (!baseId || !tableId || !userColumnTitles.value.length || !cachedRows.value?.size) return

    const keys: string[] = []
    for (const row of cachedRows.value.values()) {
      for (const title of userColumnTitles.value) {
        const value = row?.row?.[title]
        if (value) keys.push(...extractUserKeys(value))
      }
    }

    const unknown = keys.filter((key) => !collaboratorIds.value.has(key))
    if (unknown.length) resolveUsers(baseId, tableId, unknown)
  }, 300)

  watch([() => totalRows.value, () => chunkStates.value, userColumnTitles], () => resolveExternalUsersFromRows(), { deep: true })

  // Resolution lands after the rows have already been painted, and updating
  // `baseUsers` alone does not invalidate the canvas — the cell would stay blank
  // until some unrelated redraw (scroll, resize) happened to repaint it. Same
  // pattern the image/sprite loaders use for their async completions.
  // Same for a member list refresh, e.g. re-inviting a removed user from a cell.
  watch([() => resolvedUsers.value, baseCollaborators], () => triggerRefreshCanvas())

  const { hideTooltip } = tooltipStore

  const readOnly = inject(ReadonlyInj, ref(false))
  const interfaceInlineEditHint = inject(InterfaceInlineEditHintInj, ref(null))
  const readonlyEditNotice = inject(ReadonlyEditNoticeInj, ref(null))

  const { eventBus: scriptEventBus } = useScriptExecutor()

  const { loadScript } = scriptStore
  const actionManager = new ActionManager(
    $api,
    loadScript,
    generateRows,
    meta,
    triggerRefreshCanvas,
    getDataCache,
    scriptEventBus,
    currentUser,
  )

  actionManager.setMetas(metas)

  watch(
    () => [baseStore.base?.id, baseStore.base?.fk_workspace_id] as const,
    ([baseId, workspaceId]) => {
      if (baseId && workspaceId) {
        actionManager.setBaseInfo(baseId, workspaceId)
      }
    },
    { immediate: true },
  )

  const isGroupBy = computed(() => !!groupByColumns.value?.length)

  const removeInlineAddRecord = computed(() => {
    return (
      !isGroupBy.value &&
      blockExternalSourceRecordVisibility(isExternalSource.value) &&
      totalRows.value >= EXTERNAL_SOURCE_VISIBLE_ROWS
    )
  })

  const isOrderColumnExists = computed(() => (meta.value?.columns ?? []).some((col) => isOrderCol(col)))

  const isInsertBelowDisabled = computed(() => !!allFilters.value?.length || !!sorts.value?.length || isPublicView.value)

  const isRowReorderDisabled = computed(() => sorts.value?.length || isPublicView.value || !isPrimaryKeyAvailable.value)

  const isDataEditAllowed = computed(() => isUIAllowed('dataEdit') && !isSqlView.value && !isPublicView.value)

  // Interface pages flag row add/delete separately from cell editing.
  const interfacePageDataApi = inject(InterfacePageDataInj, undefined)

  actionManager.setInterfaceDataApi(interfacePageDataApi)

  // Optimistic frozen count while a divider-drag write is in flight; any
  // upstream change (own write, undo, realtime) clears it.
  const frozenCountOverride = ref<number | null>(null)

  // Interface grids persist the count in the viz config; native grids in view meta.
  const metaFrozenCount = computed(() =>
    clampFrozenFieldCount(
      interfacePageDataApi
        ? interfacePageDataApi.frozenFieldCount?.value
        : parseProp((view.value?.view as GridType)?.meta)?.frozen_column_count,
    ),
  )

  // Persisted frozen field count (frozen fields = first N visible fields,
  // display value hoisted first). Row-number gutter is not counted.
  const savedFrozenCount = computed(() => frozenCountOverride.value ?? metaFrozenCount.value)

  watch(metaFrozenCount, () => {
    frozenCountOverride.value = null
  })

  // Interface builder: the clicked header field (blue border + 3-dot button) —
  // deliberately separate from selectedHeaderColumnIds so no cell range selects.
  const interfaceActiveHeaderFieldId = ref<string | null>(null)

  // Inside an interface page the header field affordance (and the trailing
  // add-column "+") exists only for the builder in edit mode — published /
  // consumer grids draw neither, whatever the viewer's base role.
  const isFieldEditAllowed = computed(
    () => isUIAllowed('fieldAdd') && (!interfacePageDataApi || !!interfacePageDataApi.canConfigureFields?.value),
  )

  // Role term — reorder writes dataMove (editor+) and the optimistic shuffle
  // is not reverted on failure.
  const canReorderWithinGroup = computed(
    () =>
      isDataEditAllowed.value &&
      !readOnly.value &&
      isOrderColumnExists.value &&
      !isRowReorderDisabled.value &&
      !isMobileMode.value,
  )

  function canEditFieldForGroupMove(column: ColumnType) {
    if (interfacePageDataApi?.fieldConfigs?.value?.[column.id!]?.edit_inline === false) return false
    return isAllowed(PermissionEntity.FIELD, column.id, PermissionKey.RECORD_FIELD_EDIT)
  }

  // Moving a record to another group only writes its group-by fields, so sorts and the order column don't apply.
  const isGroupMoveEnabled = computed(
    () =>
      isGroupBy.value &&
      !!moveRowToGroup &&
      isDataEditAllowed.value &&
      !readOnly.value &&
      isPrimaryKeyAvailable.value &&
      !meta.value?.synced &&
      !meta.value?.mm &&
      !isMobileMode.value &&
      groupByColumns.value.some(({ column }) => !getGroupLevelBlockReason(column, canEditFieldForGroupMove)),
  )

  const isRowDraggingEnabled = computed(() => canReorderWithinGroup.value || isGroupMoveEnabled.value)

  const groupMoveBlockedMessageKeys: Record<GroupMoveBlockReason, string> = {
    readonly: 'msg.info.groupMoveBlockedReadonly',
    link: 'msg.info.groupMoveBlockedLink',
    dateTime: 'msg.info.groupMoveBlockedDateTime',
    permission: 'msg.info.groupMoveBlockedPermission',
    required: 'msg.info.groupMoveBlockedRequired',
    missing: 'msg.info.groupMoveBlockedMissing',
  }

  function resolveDropTarget(sourcePath: number[], target: CanvasGroup) {
    const sourceGroup = findGroupByPath(cachedGroups.value, sourcePath)
    if (!sourceGroup) return null

    const result = resolveGroupMove(
      sourceGroup.nestedIn,
      target.nestedIn,
      (meta.value?.columns ?? []) as ColumnType[],
      canEditFieldForGroupMove,
    )

    if (result.blocked) {
      return {
        blockedMessage: t(groupMoveBlockedMessageKeys[result.blocked.reason], { field: result.blocked.column.title }),
      }
    }

    if (!Object.keys(result.patch).length) return null

    return { patch: result.patch, changedLevel: result.changedLevel }
  }

  const isAddingEmptyRowAllowed = computed(
    () =>
      isDataEditAllowed.value &&
      !meta.value?.synced &&
      !meta.value?.mm &&
      (!interfacePageDataApi || interfacePageDataApi.canAddDeleteInline.value),
  )

  const isAddingEmptyRowPermitted = computed(() =>
    meta.value?.id ? isAllowed(PermissionEntity.TABLE, meta.value.id, PermissionKey.TABLE_RECORD_ADD) : true,
  )

  const isAddingColumnAllowed = computed(() => !readOnly.value && isFieldEditAllowed.value && !isSqlView.value)

  const rowHeight = computed(() => (isMobileMode.value ? 40 : rowHeightInPx[`${rowHeightEnum?.value ?? 1}`] ?? 32))

  const partialRowHeight = computed(() => scrollTop.value % rowHeight.value)

  const headerRowHeight = computed(() => (isMobileMode.value ? 40 : COLUMN_HEADER_HEIGHT_IN_PX))

  const isAiFillMode = computed(
    () => (isMac() ? !!metaKey?.value : !!ctrlKey?.value) && isAiFeaturesEnabled && isFeatureEnabled(FEATURE_FLAG.AI_FILL_HANDLE),
  )

  const fetchMetaIds = ref<string[][]>([])
  const isLoadingMetas = ref(false)

  // Override applied during column resize to avoid recomputing the heavy _columnsBase.
  // Set on each resize frame, cleared on mouseup.
  // During an active resize, patch the displayed width of one or more columns
  // without going through the heavy _columnsBase recomputation. When the
  // resized column is part of a multi-field header selection, `columnIds`
  // holds every selected column so they all preview the same width.
  const resizeWidthOverride = ref<{ columnIds: Set<string>; width: string } | null>(null)

  // Multi-field resize guideline: instead of live-resizing every selected column
  // while dragging (which shifts the dragged edge away from the pointer), we draw
  // a single vertical marker at `x` and defer the width change to mouseup.
  // `columnIds` snapshots the co-resize set so it survives the selection being
  // cleared by the canvas-level mouseup that fires alongside the resize mouseup.
  const resizeMarker = ref<{ x: number; columnIds: Set<string> } | null>(null)

  const _columnsBase = computed<CanvasGridColumn[]>(() => {
    // Early return if meta is not available yet
    if (!meta.value?.base_id) {
      return []
    }

    const baseId = meta.value.base_id
    const fetchMetaIdsLocal: Array<[string, string, string]> = [] // [columnId, tableId, baseId]
    const cols = fields.value
      .map((f) => {
        if (!f.id) return false
        const gridViewCol = gridViewCols.value[f.id]
        if (!gridViewCol) return false
        let relatedColObj
        let relatedTableMeta

        /**
         * Add any extra computed things inside extra and use it
         */
        f.extra = {}
        if ([UITypes.Lookup, UITypes.Rollup].includes(f.uidt)) {
          const lookupMetaKey = `${baseId}:${f.fk_model_id!}`
          relatedColObj = metas.value?.[lookupMetaKey]?.columns?.find(
            (c) => c.id === f?.colOptions?.fk_relation_column_id,
          ) as ColumnType

          if (relatedColObj && relatedColObj.colOptions?.fk_related_model_id) {
            // For cross-base links, use fk_related_base_id, otherwise use current baseId
            const relatedBaseId = (relatedColObj.colOptions as any)?.fk_related_base_id || baseId
            const relatedMetaKey = `${relatedBaseId}:${relatedColObj.colOptions.fk_related_model_id}`
            if (!metas.value?.[relatedMetaKey]) {
              fetchMetaIdsLocal.push([relatedColObj.id, relatedColObj.colOptions.fk_related_model_id, relatedBaseId])
            } else {
              relatedTableMeta = metas.value?.[relatedMetaKey]
            }
          }
        } else if (isLTAR(f.uidt, f.colOptions)) {
          if (f.colOptions?.fk_related_model_id) {
            // For cross-base links, use fk_related_base_id, otherwise use current baseId
            const relatedBaseId = (f.colOptions as any)?.fk_related_base_id || baseId
            const ltarMetaKey = `${relatedBaseId}:${f.colOptions.fk_related_model_id}`
            if (!metas.value?.[ltarMetaKey]) {
              fetchMetaIdsLocal.push([f.id, f.colOptions.fk_related_model_id, relatedBaseId])
            } else {
              relatedTableMeta = metas.value?.[ltarMetaKey]
            }
          }
        }

        if ([UITypes.SingleSelect, UITypes.MultiSelect].includes(f.uidt)) {
          f.extra = getSingleMultiselectColOptions(f)
        } else if ([UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy].includes(f.uidt)) {
          f.extra = getUserColOptions(f, baseUsers.value)
        }

        if ([UITypes.LastModifiedTime, UITypes.CreatedTime, UITypes.DateTime].includes(f.uidt)) {
          const meta = parseProp(f.meta)
          f.extra.timezone = appInfo.value.ee ? getTimeZoneFromName(meta?.timezone) : undefined
          f.extra.isDisplayTimezone = appInfo.value.ee ? meta?.isDisplayTimezone : undefined
        }
        if ([UITypes.Formula].includes(f.uidt)) {
          const referencedColumn = (f.colOptions as FormulaType)?.parsed_tree?.referencedColumn
          const displayType = (f.meta as any)?.display_type ?? referencedColumn?.uidt
          let displayColumnConfig: any
          if ((f.meta as any)?.display_type) {
            displayColumnConfig = (f.meta as any)?.display_column_meta
          } else if (referencedColumn) {
            const resolved = resolveFormulaReferencedColumn(f, meta.value as TableType, (b, t) => metas.value?.[`${b}:${t}`])
            resolved.missing.forEach((m) => fetchMetaIdsLocal.push([m.linkColumn.id!, m.tableId, m.baseId]))
            displayColumnConfig = resolved.column
          }

          if ([UITypes.DateTime].includes(displayType)) {
            if (displayColumnConfig?.meta) {
              const displayColumnConfigMeta = displayColumnConfig.meta

              const extra = {
                timezone:
                  appInfo.value.ee && displayColumnConfigMeta.isDisplayTimezone
                    ? getTimeZoneFromName(displayColumnConfigMeta.timezone)
                    : undefined,
                isDisplayTimezone: appInfo.value.ee ? displayColumnConfigMeta.isDisplayTimezone : undefined,
              }
              displayColumnConfig.extra = extra
            }
          }
          f.extra.display_type = displayType
          f.extra.display_column_meta = displayColumnConfig
        }

        const isInvalid = isColumnInvalid({
          col: f,
          aiIntegrations: aiIntegrations.value,
          isReadOnly: isPublicView.value || !isDataEditAllowed.value || isSqlView.value,
          isNocoAiAvailable: isNocoAiAvailable.value,
          columns: meta.value?.columns as ColumnType[],
          isInterfaceUi: !!interfacePageDataApi,
          canRunInterfaceScripts: !!interfacePageDataApi && canRunInterfaceScripts.value && isDataEditAllowed.value,
          isPublic: isPublicView.value,
        })
        const sqlUi = sqlUis.value[f.source_id] ?? Object.values(sqlUis.value)[0]

        // Interface builder: a per-column "Edit this column inline" opt-out
        // (field_configs[id].edit_inline === false) keeps the column read-only.
        // It forces isCellEditable off so paste / fill / bulk-clear skip it, but
        // is tracked separately as `inlineEditDisabled` so the renderer draws the
        // read-only gray border WITHOUT the permission "Edit restricted" tooltip.
        //
        // Only engages when the grid is OTHERWISE editable — mirroring the
        // field-permission gray border, which never shows for viewer / commenter /
        // public / element-editing-off (those go uniformly read-only, no border).
        const inlineEditDisabled =
          !!interfacePageDataApi &&
          isDataEditAllowed.value &&
          !isDataReadOnly.value &&
          !readOnly.value &&
          interfacePageDataApi.fieldConfigs?.value?.[f.id]?.edit_inline === false

        const isCellEditable =
          !inlineEditDisabled &&
          (showReadonlyColumnTooltip(f) ||
            !showEditRestrictedColumnTooltip(f) ||
            isAllowed(PermissionEntity.FIELD, f.id, PermissionKey.RECORD_FIELD_EDIT))

        const isSyncedCol = meta.value?.synced && f.readonly && !isAutoGeneratedColumn(f)

        const aggregation = getFormattedAggrationValue(gridViewCol.aggregation, aggregations.value[f.title!], f, [], {
          col: f,
          meta: meta.value as TableType,
          metas: metas.value,
          isMysql,
          isPg,
        })

        return {
          id: f.id,
          grid_column_id: gridViewCol.id,
          title: f.title,
          uidt: f.uidt,
          width: gridViewCol.width,
          fixed: false,
          readonly:
            f.readonly ||
            isDataReadOnly.value ||
            !isDataEditAllowed.value ||
            isPublicView.value ||
            readOnly.value ||
            !isCellEditable ||
            isSyncedCol,
          isCellEditable,
          inlineEditDisabled,
          pv: !!f.pv,
          virtual: isVirtualCol(f),
          aggregation,
          agg_prefix: gridViewCol.aggregation ? t(`aggregation.${gridViewCol.aggregation}`).replace('Percent ', '') : '',
          agg_fn: gridViewCol.aggregation,
          columnObj: f,
          relatedColObj,
          relatedTableMeta,
          isSyncedColumn: isSyncedCol,
          isInvalidColumn: {
            ...isInvalid,
            tooltip: isInvalid.ignoreTooltip ? null : isInvalid.tooltip && t(isInvalid.tooltip),
            cellTooltip: isInvalid.cellTooltip ? t(isInvalid.cellTooltip) : null,
          },
          isDateDependencyField: isColumnDateDependencyField(meta.value, f.id),
          abstractType: sqlUi?.getAbstractType(f),
        }
      })
      .filter((c): c is Exclude<typeof c, false> => !!c)
      .sort((a, b) => Number(!!b.pv) - Number(!!a.pv))

    // Freeze the first `savedFrozenCount` visible fields, dropping fields from
    // the right while the cumulative frozen width exceeds the viewport ratio.
    // Under group-by the display value always stays frozen (merged group
    // headers/footers render against it).
    if (!isMobileMode.value) {
      const maxFrozenWidth = width.value * FROZEN_AREA_MAX_WIDTH_RATIO
      const minFrozen = isGroupBy.value ? 1 : 0
      let frozenWidth = 0
      let frozenCount = 0
      while (frozenCount < Math.min(savedFrozenCount.value, cols.length)) {
        frozenWidth += parseCellWidth(cols[frozenCount].width)
        if (frozenWidth > maxFrozenWidth && frozenCount >= minFrozen) break
        frozenCount++
      }
      for (let i = 0; i < frozenCount; i++) {
        cols[i].fixed = true
      }
    }

    fetchMetaIds.value.push(...fetchMetaIdsLocal)

    cols.splice(0, 0, {
      id: 'row_number',
      grid_column_id: 'row_number',
      uidt: null,
      title: '#',
      width: `${rowMetaColumnWidth.value + groupByColumns.value?.length * 13}px`,
      fixed: true,
      pv: false,
      columnObj: {
        uidt: UITypes.AutoNumber,
      },
    })
    return cols as unknown as CanvasGridColumn[]
  })

  // Walks the (possibly nested) group tree and returns the full path lineage
  // for every group node — same serialization as generateGroupPath, but
  // collected breadth-first so callers can look up each group's per-path cache.
  const collectGroupPaths = (groups: Map<number, any> | undefined, parent: any[] = [], out: any[][] = []): any[][] => {
    if (!groups) return out
    for (const [, group] of groups) {
      const cur = [...parent, ...(group?.path ?? [])]
      if (cur.length) out.push(cur)
      if (group?.groups?.size > 0) collectGroupPaths(group.groups, cur, out)
    }
    return out
  }

  // Bail-out cap for selection-mode aggregation. Beyond this many cells the
  // JS reducers get expensive and the computed re-fires per mousemove during
  // drag-select. The SQL footer is more accurate for huge selections anyway.
  const MAX_SELECTION_CELLS_FOR_AGG = 50_000

  // Debounced view of `selection` for aggregation computeds only. The raw
  // `selection` ref updates on every mousemove during drag-select; the visual
  // rect needs that immediacy, but recomputing aggregation values per move is
  // wasteful. 60ms is short enough that the footer feels live on drag-end but
  // long enough to coalesce intermediate ticks. Renderers and selection
  // visuals should keep reading `selection` directly.
  const selectionForAgg = refDebounced(selection, 60)

  // Selection-scoped aggregation. When the user has a multi-cell rectangular
  // range or any row-checkbox selection, footer aggregators recompute over the
  // selected cells (per-field), via SDK's computeAggregation. Fields outside
  // the selection scope blank out so the footer reflects only what's selected.
  // Single-cell active is NOT a selection (cellCount === 1 → leaves footer alone).
  /**
   * The rows and fields a selection covers — checked rows (every field) or a multi-cell range
   * (its fields). Null when there is no selection to summarise, or it can't be read reliably.
   */
  function getSelectionScope(): { kind: 'rows' | 'range'; rows: Row[]; columns: ColumnType[] } | null {
    // "Select all records" via the header checkbox sets vSelectedAllRecords
    // true, but the actual selectedRows array only reflects rows currently
    // loaded into the virtualized cache. Computing client-side over that
    // partial set yields a sum that drifts as the user scrolls. The SQL
    // footer already shows the correct total for the all-rows case, so
    // deactivating selection-mode here lets it pass through unchanged.
    if (vSelectedAllRecords.value) return null

    const range = selectionForAgg.value
    const hasRange = !range.isEmpty() && range.cellCount > 1

    // Above this size we'd rather let the SQL footer stand than recompute over
    // tens of thousands of cells on every mousemove during a drag-select.
    if (hasRange && range.cellCount > MAX_SELECTION_CELLS_FOR_AGG) return null

    const topLevelCheckboxRows = selectedRows.value || []

    // In group-by mode each group has its own cachedRows + selectedRows under
    // getDataCache(path). Reading the top-level cache for a grouped selection
    // pulls rows from the wrong index space (which is why the footer summed
    // unrelated values pre-fix). Walk all groups to find any checkbox state.
    const groupCheckboxRows: Row[] = []
    if (isGroupBy.value && cachedGroups?.value) {
      for (const path of collectGroupPaths(cachedGroups.value)) {
        const groupChecked = getDataCache(path as number[]).selectedRows?.value ?? []
        if (groupChecked.length) groupCheckboxRows.push(...groupChecked)
      }
    }

    const hasCheckbox = topLevelCheckboxRows.length > 0 || groupCheckboxRows.length > 0
    if (!hasCheckbox && !hasRange) return null

    if (hasCheckbox) {
      const checkboxRows = topLevelCheckboxRows.length ? topLevelCheckboxRows : groupCheckboxRows
      return { kind: 'rows', rows: checkboxRows, columns: fields.value }
    }

    // Grouped cell-range reads the active cell's group cache; otherwise the root cache.
    const rowCache =
      isGroupBy.value && activeCell.value?.path
        ? getDataCache(activeCell.value.path as number[]).cachedRows.value
        : cachedRows.value

    const rangeRows: Row[] = []
    for (let r = range.start.row; r <= range.end.row; r++) {
      const row = rowCache.get(r)
      if (row) rangeRows.push(row)
    }
    // Bail if the range overlaps unloaded rows — better to keep the SQL
    // footer than display a misleading partial-set sum.
    if (rangeRows.length === 0) return null

    const rangeColumns: ColumnType[] = []
    const baseCols = _columnsBase.value
    for (let c = range.start.col; c <= range.end.col; c++) {
      const colObj = baseCols[c]
      if (!colObj || colObj.id === 'row_number' || !colObj.columnObj) continue
      rangeColumns.push(colObj.columnObj)
    }
    return { kind: 'range', rows: rangeRows, columns: rangeColumns }
  }

  /** `aggregation` over a column's values in `rows`; undefined when it can't be computed. */
  function computeSelectionAggregation(aggregation: string, col: ColumnType, rows: Row[]) {
    try {
      return computeAggregation({
        aggregation,
        values: rows.map((r) => r?.row?.[col.title!]),
        column: col,
        parsedFormulaType: (col.colOptions as any)?.parsed_tree?.dataType,
      })
    } catch {
      // swallow — leaving the field unscored is safer than crashing render
      return undefined
    }
  }

  /** A raw aggregation value as the footer displays it. */
  function formatAggregationValue(aggregation: string, rawValue: unknown, col: ColumnType): string | undefined {
    return getFormattedAggrationValue(aggregation, rawValue, col, [], {
      col,
      meta: meta.value as TableType,
      metas: metas.value,
      isMysql,
      isPg,
    })
  }

  const selectionAggregations = computed<{
    active: boolean
    values: Record<string, any>
    scopedTitles: Set<string>
  }>(() => {
    const scope = getSelectionScope()
    if (!scope) return { active: false, values: {}, scopedTitles: new Set<string>() }

    const values: Record<string, any> = {}
    const scopedTitles = new Set<string>()
    for (const col of scope.columns) {
      if (!col?.id || !col?.title) continue
      scopedTitles.add(col.title)
      const aggType = gridViewCols.value[col.id]?.aggregation
      if (!aggType || aggType === CommonAggregations.None) continue
      const value = computeSelectionAggregation(aggType, col, scope.rows)
      if (value !== undefined) values[col.title] = value
    }

    return { active: true, values, scopedTitles }
  })

  // Per-group selection-scoped aggregations. Keyed by group path joined on
  // '-' (matches the serialization in useInfiniteGroups). Each entry holds
  // pre-formatted display values for that group's columns and the
  // scopedTitles set (column titles in selection scope; others blank).
  // Cell-range selection: only the active group gets an entry. Row-checkbox
  // selection: every group with checked rows gets its own entry.
  const groupSelectionAggregations = computed<
    Map<string, { values: Record<string, string | undefined>; scopedTitles: Set<string> }>
  >(() => {
    const result = new Map<string, { values: Record<string, string | undefined>; scopedTitles: Set<string> }>()
    if (!isGroupBy.value) return result
    // Same loading-state caveat as selectionAggregations: select-all gives a
    // partial selectedRows that grows with scroll. Skip per-group overrides;
    // SQL group totals are correct for the all-rows case.
    if (vSelectedAllRecords.value) return result

    const range = selectionForAgg.value
    const hasRange = !range.isEmpty() && range.cellCount > 1

    // Same bail-out as selectionAggregations — see MAX_SELECTION_CELLS_FOR_AGG.
    if (hasRange && range.cellCount > MAX_SELECTION_CELLS_FOR_AGG) return result

    const formatFor = (col: ColumnType, rawValue: any): string | undefined => {
      const aggType = gridViewCols.value[col.id!]?.aggregation
      if (!aggType || aggType === CommonAggregations.None || rawValue === undefined) return undefined
      return getFormattedAggrationValue(aggType, rawValue, col, [], {
        col,
        meta: meta.value as TableType,
        metas: metas.value,
        isMysql,
        isPg,
      })
    }

    const computePerGroup = (
      rows: Row[],
      colsForScope: ColumnType[],
    ): { values: Record<string, string | undefined>; scopedTitles: Set<string> } => {
      const values: Record<string, string | undefined> = {}
      const scopedTitles = new Set<string>()
      for (const f of colsForScope) {
        if (!f?.id || !f?.title) continue
        scopedTitles.add(f.title)
        const aggType = gridViewCols.value[f.id]?.aggregation
        if (!aggType || aggType === CommonAggregations.None) continue
        const cellValues = rows.map((r) => r?.row?.[f.title!])
        try {
          const raw = computeAggregation({
            aggregation: aggType,
            values: cellValues,
            column: f,
            parsedFormulaType: (f.colOptions as any)?.parsed_tree?.dataType,
          })
          values[f.title] = formatFor(f, raw)
        } catch {
          // swallow — fall back to undefined; renderer treats as blank
        }
      }
      return { values, scopedTitles }
    }

    // Cell-range: scope is the column slice [start.col, end.col] in the active group
    if (hasRange && activeCell.value?.path?.length) {
      const path = activeCell.value.path as number[]
      const dataCache = getDataCache(path)
      const rangeRows: Row[] = []
      for (let r = range.start.row; r <= range.end.row; r++) {
        const row = dataCache.cachedRows.value.get(r)
        if (row) rangeRows.push(row)
      }
      if (rangeRows.length > 0) {
        const baseCols = _columnsBase.value
        const colsForScope: ColumnType[] = []
        for (let c = range.start.col; c <= range.end.col; c++) {
          const colObj = baseCols[c]
          if (!colObj || colObj.id === 'row_number' || !colObj.columnObj) continue
          colsForScope.push(colObj.columnObj)
        }
        result.set(path.join('-'), computePerGroup(rangeRows, colsForScope))
      }
    }

    // Row-checkbox: each group with checked rows scopes ALL fields
    if (cachedGroups?.value) {
      for (const path of collectGroupPaths(cachedGroups.value)) {
        const checked = getDataCache(path as number[]).selectedRows?.value ?? []
        if (!checked.length) continue
        // Only override if not already set by cell-range branch above
        const key = (path as number[]).join('-')
        if (result.has(key)) continue
        result.set(key, computePerGroup(checked, fields.value as ColumnType[]))
      }
    }

    return result
  })

  // Lightweight wrapper: during resize, patches only the resizing column's width
  // without recomputing _columnsBase (which does heavy meta/aggregation/permission work).
  // Also layers the selection-scoped aggregation override on top.
  const columns = computed<CanvasGridColumn[]>(() => {
    const base = _columnsBase.value
    const override = resizeWidthOverride.value
    const widthApplied = override
      ? base.map((col) => (override.columnIds.has(col.id) ? { ...col, width: override.width } : col))
      : base

    const sel = selectionAggregations.value
    if (!sel.active) return widthApplied

    return widthApplied.map((col) => {
      if (col.id === 'row_number') return col

      if (sel.scopedTitles.has(col.title)) {
        // In-selection field: replace footer value with JS-computed selection aggregation.
        // If the column has no aggregation configured (`agg_fn` empty/None), nothing to override —
        // existing "Summary" affordance stays as-is, but suppress hover via the sentinel anyway
        // so the user isn't tempted to configure aggregation while a selection is active.
        const rawValue = sel.values[col.title]
        if (rawValue === undefined || !col.agg_fn || col.agg_fn === CommonAggregations.None) {
          return { ...col, aggregationSuppressed: true } as CanvasGridColumn
        }
        const formatted = getFormattedAggrationValue(col.agg_fn, rawValue, col.columnObj, [], {
          col: col.columnObj,
          meta: meta.value as TableType,
          metas: metas.value,
          isMysql,
          isPg,
        })
        return { ...col, aggregation: formatted ?? '' }
      }

      // Out-of-selection field at the global level: just set the suppression
      // flag. Don't blank agg_fn / agg_prefix / aggregation — per-group
      // rendering is a separate decision and reads them independently.
      return { ...col, aggregationSuppressed: true } as CanvasGridColumn
    })
  })

  // Frozen fields actually rendered fixed right now — may be lower than
  // savedFrozenCount when the viewport-width clamp kicked in.
  const effectiveFrozenCount = computed(() => _columnsBase.value.filter((col) => col.fixed && col.id !== 'row_number').length)

  const columnWidths = computed(() =>
    columns.value.map((col) => {
      if (col.id === 'row_number') {
        return parseCellWidth(col.width) - groupByColumns.value?.length * 13
      }
      return parseCellWidth(col.width)
    }),
  )

  const totalColumnsWidth = computed(() => columnWidths.value.reduce((sum, val) => sum + val, 0))

  const isContextMenuAllowed = computed(() => !isSqlView.value)

  const isSelectedOnlyAI = computed(() => {
    // selectedRange
    if (selection.value.start.col === selection.value.end.col) {
      const column = columns.value[selection.value.start.col]
      const field = column?.columnObj
      if (!field) return { enabled: false, disabled: false }
      return {
        enabled: isAIPromptCol(field) || isAiButton(field),
        disabled: !(field?.colOptions as ButtonType)?.fk_integration_id,
      }
    }

    return {
      enabled: false,
      disabled: false,
    }
  })

  const isSelectedOnlyScript = computed(() => {
    if (interfacePageDataApi) return { enabled: false, disabled: false }

    // selectedRange
    if (selection.value.start.col === selection.value.end.col) {
      const column = columns.value[selection.value.start.col]
      const field = column?.columnObj
      if (!field) return { enabled: false, disabled: false }
      return {
        enabled: isScriptButton(field),
        disabled: false,
      }
    }

    return {
      enabled: false,
      disabled: false,
    }
  })

  const isSelectionReadOnly = computed(() => {
    // if all the selected columns are not readonly

    return (
      (selection.value.isEmpty() && activeCell.value.column && columns.value[activeCell.value.column]?.virtual) ||
      (!selection.value.isEmpty() &&
        Array.from({ length: selection.value.end.col - selection.value.start.col + 1 }).every(
          (_, i) =>
            !columns.value[selection.value.start.col + i]?.isCellEditable ||
            columns.value[selection.value.start.col + i]?.isSyncedColumn,
        ))
    )
  })

  const isFillHandleDisabled = computed(() => {
    const dataCache = getDataCache(activeCell?.value?.path)

    return !(
      !isDataReadOnly.value &&
      !readOnly.value &&
      // Role term — every sibling write path checks it; fill writes rows
      // optimistically, so a 403 would leave data LOOKING saved.
      isDataEditAllowed.value &&
      (!editEnabled.value || EDIT_INTERACTABLE.includes(editEnabled.value?.column?.uidt)) &&
      (!selection.value.isEmpty() || (activeCell.value.row !== null && activeCell.value.column !== null)) &&
      !dataCache.cachedRows.value.get((isNaN(selection.value.end.row) ? activeCell.value.row : selection.value.end.row) ?? -1)
        ?.rowMeta?.new &&
      !!activeCell.value.column &&
      columns.value[activeCell.value.column]?.columnObj &&
      dataCache.totalRows.value &&
      !isSelectionReadOnly.value &&
      !isSqlView.value
    )
  })

  const totalWidth = computed(() => {
    let xOffSet = 0

    if (groupByColumns.value.length) {
      xOffSet += groupByColumns.value.length * 13
    }

    return (
      columns.value.reduce((acc, col) => {
        return acc + parseCellWidth(col.width)
      }, xOffSet) + 256
    )
  })

  const baseColor = computed(() => {
    switch (groupByColumns.value.length) {
      case 1:
        return getColor(themeV4Colors.gray['50'])
      case 2:
        return getColor(themeV4Colors.gray['100'])
      case 3:
        return getColor(themeV4Colors.gray['200'])
      default:
        return getColor(themeV4Colors.gray['50'])
    }
  })

  const findColumnIndex = (target: number, _start = 0, end = columnWidths.value.length) => {
    let accumulatedWidth = 0
    for (let i = 0; i < end; i++) {
      if (accumulatedWidth > target) {
        return Math.max(0, i - 1)
      }
      accumulatedWidth += columnWidths.value[i] ?? 0
    }
    return end - 1
  }

  function findClickedColumn(x: number, scrollLeft = 0): { column: CanvasGridColumn; xOffset: number } {
    // First check fixed columns
    let xOffset = 0

    const fixedCols = columns.value.filter((col) => col.fixed)
    // The frozen area renders the group-by indent too; columnWidths leaves it out
    const groupIndent = groupByColumns.value.length * 13

    for (const [index, column] of fixedCols.entries()) {
      const width = columnWidths.value[columns.value.indexOf(column)] ?? 180
      const hitWidth = index === fixedCols.length - 1 ? width + groupIndent : width
      if (x >= xOffset && x < xOffset + hitWidth) {
        if (!column.uidt) {
          xOffset += width
        }
        return { column, xOffset }
      }
      xOffset += width
    }

    // Then check scrollable columns
    const visibleStart = colSlice.value.start
    const visibleEnd = colSlice.value.end

    const startOffset = columnWidths.value.slice(0, visibleStart).reduce((sum, width) => sum + width, 0)

    xOffset = startOffset - scrollLeft

    if (groupByColumns.value.length) {
      xOffset += groupByColumns.value.length * 13
    }

    for (let i = visibleStart; i < visibleEnd; i++) {
      const width = columnWidths.value[i] ?? 180
      if (x >= xOffset && x < xOffset + width) {
        return { column: columns.value[i], xOffset }
      }
      xOffset += width
    }

    return { column: null, xOffset }
  }

  function findColumnPosition(
    columnId: string,
    scrollLeft = 0,
  ): { column?: CanvasGridColumn | null; xOffset: number; width: string } {
    // First check fixed columns
    let xOffset = 0

    const fixedCols = columns.value.filter((col) => col.fixed)

    for (const column of fixedCols) {
      const width = columnWidths.value[columns.value.indexOf(column)] ?? 180
      if (columnId === column.id) {
        if (!column.uidt) {
          xOffset += width
        }
        return { column, xOffset, width: column.width }
      }
      xOffset += width
    }

    // Then check scrollable columns
    const visibleStart = colSlice.value.start
    const visibleEnd = colSlice.value.end

    const startOffset = columnWidths.value.slice(0, visibleStart).reduce((sum, width) => sum + width, 0)

    xOffset = startOffset - scrollLeft

    if (groupByColumns.value.length) {
      xOffset += groupByColumns.value.length * 13
    }

    for (let i = visibleStart; i < visibleEnd; i++) {
      const width = columnWidths.value[i] ?? 180
      if (columns.value[i] && columnId === columns.value[i]!.id) {
        return { column: columns.value[i], xOffset, width: columns.value[i]!.width }
      }
      xOffset += width
    }

    return { column: null, xOffset, width: '0px' }
  }

  function getCellPosition(targetColumn: CanvasGridColumn, rowIndex: number, path: Array<number> = []) {
    const yOffset =
      calculateGroupRowTop(
        cachedGroups.value,
        path,
        rowIndex,
        rowHeight.value,
        headerRowHeight.value,
        isAddingEmptyRowAllowed.value,
      ) -
      scrollTop.value +
      headerRowHeight.value
    if (targetColumn.fixed) {
      let xOffset = 0
      for (let i = 0; i < columns.value.length; i++) {
        const column = columns.value[i]
        if (column?.id === targetColumn.id) {
          break
        }
        if (column?.fixed) {
          xOffset += parseCellWidth(column?.width)
        }
      }

      return {
        x: xOffset,
        y: yOffset,
        width: parseCellWidth(targetColumn.width),
        height: rowHeight.value,
      }
    }

    let xOffset = CELL_BOTTOM_BORDER_IN_PX

    // Add width of all fixed columns first
    columns.value.forEach((column) => {
      if (column.fixed) {
        xOffset += parseCellWidth(column.width)
      }
    })

    const initialXOffset = xOffset

    for (const column of columns.value) {
      if (column.id === targetColumn.id) {
        break
      }
      if (!column.fixed) {
        xOffset += parseCellWidth(column.width)
      }
    }

    return {
      x: initialXOffset + (xOffset - initialXOffset) - scrollLeft.value,
      y: yOffset,
      width: parseCellWidth(targetColumn.width),
      height: rowHeight.value,
    }
  }

  const getFillHandlerPosition = (): FillHandlerPosition | null => {
    if (isFillHandleDisabled.value) return null

    const groupPath = activeCell?.value.path

    if ((selection.value.end.row < rowSlice.value.start || selection.value.end.row >= rowSlice.value.end) && !isGroupBy.value) {
      return null
    }

    // if group by then check if the group is in expanded state
    if (isGroupBy.value && groupPath && !isGroupExpanded(cachedGroups.value, groupPath as number[])) {
      return null
    }

    // Hide fill handle for cells that can't accept a user-supplied value:
    // virtual/system/AI-prompt (computed or internal) and auto-generated
    // identity columns like AutoNumber/UUID (DB-filled, readonly).
    if (selection.value.isSingleCell()) {
      if (removeInlineAddRecord.value && selection.value.start.row >= EXTERNAL_SOURCE_VISIBLE_ROWS) return null

      const selectedColumn = columns.value[selection.value.end.col]
      if (
        selectedColumn?.virtual ||
        isSystemColumn(selectedColumn?.columnObj) ||
        (selectedColumn?.columnObj && isAIPromptCol(selectedColumn?.columnObj)) ||
        (selectedColumn?.columnObj && isAutoGeneratedColumn(selectedColumn?.columnObj))
      ) {
        return null
      }
    } else {
      // If every selected column is unfillable, hide handle; otherwise show
      // (fill will skip readonly cells during the extend op).
      const selectedColumns = columns.value.slice(selection.value.start.col, selection.value.end.col + 1)
      const allColumnsUnfillable = selectedColumns.every(
        (col) => col?.virtual || (col?.columnObj && isAutoGeneratedColumn(col.columnObj)),
      )

      if (allColumnsUnfillable) {
        return null
      }
    }

    let xPos = 0
    const fixedCols = columns.value.filter((col) => col.fixed)

    for (let i = 0; i <= Math.min(selection.value.end.col, fixedCols.length - 1); i++) {
      if (columns.value[i]?.fixed) {
        xPos += parseCellWidth(columns.value[i]?.width)
      }
    }

    for (let i = fixedCols.length; i <= selection.value.end.col; i++) {
      xPos += parseCellWidth(columns.value[i]?.width)
    }

    if (selection.value.end.col >= fixedCols.length) {
      xPos -= scrollLeft.value
    }

    const startY =
      calculateGroupRowTop(
        cachedGroups.value,
        groupPath,
        selection.value.end.row,
        rowHeight.value,
        headerRowHeight.value,
        isAddingEmptyRowAllowed.value,
      ) -
      scrollTop.value +
      headerRowHeight.value +
      rowHeight.value

    // const startY = -partialRowHeight.value + 33 + (selection.value.end.row - rowSlice.value.start + 1) * rowHeight.value

    return {
      x: xPos,
      y: startY,
      size: isAiFillMode.value ? 8 : 6,
      fixedCol: selection.value.end.col < fixedCols.length,
    }
  }

  const { handleCellClick, renderCell, updateFrameTimestamp, handleCellHover, handleCellKeyDown } = useGridCellHandler({
    getCellPosition,
    actionManager,
    markdownLoader,
    updateOrSaveRow,
    makeCellEditable,
    meta,
    hasEditPermission: isDataEditAllowed,
    setCursor,
    attachmentCellDropOver,
  })

  const getFocusRowPk = (rowIndex: number, path: Array<number> = []) => {
    if (rowIndex == null || rowIndex < 0) return null
    const dataCache = getDataCache(path)
    const row = dataCache?.cachedRows?.value?.get(rowIndex)
    if (!row) return null
    return extractPkFromRow(row.row, (meta.value?.columns ?? []) as ColumnType[])
  }

  const { remoteFocuses, remoteRecords, remoteFields, followedFocus } = useGridFocusPresence({
    view,
    activeCell,
    editEnabled,
    columns,
    getRowPk: getFocusRowPk,
  })

  // Reverse of getFocusRowPk — locate a loaded row by pk so follow-scroll can
  // target it. Flat-view loaded chunks only: an unloaded or grouped row simply
  // doesn't scroll (the remote cursor still renders when it comes into view).
  const findFocusRowIndex = (rowPk: string): number | null => {
    const rows = getDataCache([])?.cachedRows?.value
    if (!rows) return null
    const metaColumns = (meta.value?.columns ?? []) as ColumnType[]
    for (const [index, row] of rows) {
      if (extractPkFromRow(row.row, metaColumns) === rowPk) return index
    }
    return null
  }

  watch([remoteFocuses, remoteRecords, remoteFields], () => triggerRefreshCanvas())

  // repaint with fresh colors when the theme mode or dark palette changes
  watch(themeRepaintVersion, () => {
    clearTextCache()
    selectOptionBgColorCache.clear()
    selectOptionTextColorCache.clear()
    triggerRefreshCanvas()
  })

  const {
    freezeDrag,
    canAdjustFrozen,
    freezeDividerX,
    isFreezeDividerHovered,
    isInFreezeDividerZone,
    handleFreezeDividerMouseDown,
  } = useFreezeDivider({
    columns,
    width,
    height,
    headerRowHeight,
    mousePosition,
    savedFrozenCount,
    effectiveFrozenCount,
    frozenCountOverride,
    view,
    isMobileMode,
    isViewOperationsAllowed,
    getFillHandlerPosition,
    triggerRefreshCanvas,
    scrollToLeftEdge,
  })

  const { canvasRef, renderCanvas, colResizeHoveredColIds, findRemoteRecordMarkAt, findCellCommentMarkAt } = useCanvasRender({
    width,
    interfaceActiveHeaderFieldId,
    mousePosition,
    elementMap,
    height,
    remoteFocuses,
    remoteRecords,
    remoteFields,
    columns,
    colSlice,
    groupByColumns,
    cachedGroups,
    scrollLeft,
    baseColor,
    scrollTop,
    totalGroups,
    rowSlice,
    rowHeight,
    headerRowHeight,
    activeCell,
    dragOver,
    hoverRow,
    selection,
    getFillHandlerPosition,
    isAiFillMode,
    isFillMode,
    imageLoader,
    spriteLoader,
    markdownLoader,
    tableMetaLoader,
    baseRoleLoader,
    partialRowHeight,
    vSelectedAllRecords,
    vSelectedAllRecordsSkipPks,
    isRowDraggingEnabled,
    selectedRows,
    selectedHeaderColumnIds,
    resizeMarker,
    isDragging,
    draggedRowIndex,
    targetRowIndex,
    rowDropTarget,
    actionManager,
    renderCell,
    updateFrameTimestamp,
    meta,
    editEnabled,
    totalWidth,
    totalRows,
    actualTotalRows,
    t,
    isAddingColumnAllowed,
    readOnly,
    isFillHandleDisabled,
    isDataEditAllowed,
    isFieldEditAllowed,
    isPublicView,
    setCursor,
    isGroupBy,
    totalColumnsWidth,
    getDataCache,
    fetchMissingGroupChunks,
    fetchMissingGroupAggregations,
    getRows,
    draggedRowGroupPath,
    isAddingEmptyRowAllowed,
    isAddingEmptyRowPermitted,
    removeInlineAddRecord,
    upgradeModalInlineState,
    rowMetaColumnWidth,
    rowColouringBorderWidth,
    isRecordSelected,
    isViewOperationsAllowed,
    groupSelectionAggregations,
    freezeDrag,
    canAdjustFrozen,
    freezeDividerX,
    isFreezeDividerHovered,
  })

  const { handleDragStart } = useRowReorder({
    canvasRef,
    rowHeight,
    isDragging,
    draggedRowGroupPath,
    draggedRowIndex,
    targetRowIndex,
    partialRowHeight,
    scrollTop,
    scrollToCell,
    totalRows,
    triggerRefreshCanvas,
    updateRecordOrder,
    elementMap,
    getDataCache,
    cachedGroups,
    rowDropTarget,
    canReorderWithinGroup,
    isGroupMoveEnabled,
    resolveDropTarget,
    moveRowToGroup,
    scrollVerticallyBy,
  })

  const { fetchChunk, updateVisibleRows } = useDataFetch({
    cachedRows,
    chunkStates,
    clearCache,
    totalRows,
    loadData,
    rowSlice,
    triggerRefreshCanvas,
    isAlreadyShownUpgradeModal,
    isExternalSource,
    tableColumns: computed(() => (meta.value?.columns ?? []) as ColumnType[]),
  })

  // Paste and fill may carry users removed from the workspace; other writes may not.
  const pasteBulkUpdateRows: typeof bulkUpdateRows = (rows, props, metas, path) =>
    bulkUpdateRows(rows, props, { ...metas, allowFormerMembers: true }, path)

  const { clearCell, copyValue, copyTable, isPasteable, handleAttachmentCellDrop } = useCopyPaste({
    hostEl: canvasRef,
    activeCell,
    selection,
    columns,
    editEnabled,
    scrollToCell,
    expandRows,
    view: view!,
    meta: meta as Ref<TableType>,
    syncCellData: async (ctx: { row: number; column?: number; updatedColumnTitle?: string }, path: Array<number> = []) => {
      const dataCache = getDataCache(path)
      const rowObj = dataCache.cachedRows.value.get(ctx.row)
      // `columns` drops some fields and moves the display value first, so it can't be read as `fields[column - 1]`
      const columnObj = ctx.column !== undefined ? columns.value[ctx.column]?.columnObj ?? null : null

      if (!rowObj || !columnObj) {
        triggerRefreshCanvas()
        return
      }

      if (!ctx.updatedColumnTitle && isVirtualCol(columnObj)) {
        // Reload view data if it is self link column
        if (columnObj.fk_model_id === columnObj.colOptions?.fk_related_model_id) {
          reloadViewDataHook?.trigger({ inPlace: true })
        }
        triggerRefreshCanvas()
        return
      }

      // See DateTimePicker.vue for details
      const row = dataCache.cachedRows.value.get(ctx.row)
      if (row) {
        const updatedRow = {
          ...row,
          rowMeta: {
            ...row.rowMeta,
            isUpdatedFromCopyNPaste: {
              ...(row.rowMeta.isUpdatedFromCopyNPaste || {}),
              [(ctx.updatedColumnTitle || columnObj.title) as string]: true,
            },
          },
        }
        dataCache.cachedRows.value.set(ctx.row, updatedRow)
        triggerRefreshCanvas()
      }

      // update/save cell value
      await updateOrSaveRow?.(
        rowObj,
        ctx.updatedColumnTitle || columnObj.title,
        undefined,
        { allowFormerMembers: true },
        undefined,
        path,
      )
      triggerRefreshCanvas()
    },
    bulkUpdateRows: pasteBulkUpdateRows,
    bulkUpsertRows: (insertRows, updateRows, props, metas, newColumns, path) =>
      bulkUpsertRows(insertRows, updateRows, props, { ...metas, allowFormerMembers: true }, newColumns, path),
    fetchChunk,
    updateOrSaveRow: (row, property, ltarState, args, beforeRow, path) =>
      updateOrSaveRow(row, property, ltarState, { ...args, allowFormerMembers: true }, beforeRow, path),
    getRows,
    getDataCache,
    actionManager,
  })

  const { handleFillEnd, handleFillMove, handleFillStart } = useFillHandler({
    isFillMode,
    isAiFillMode,
    selection,
    canvasRef,
    getFillHandlerPosition,
    triggerReRender: triggerRefreshCanvas,
    getRows,
    meta: meta as Ref<TableType>,
    columns,
    bulkUpdateRows: pasteBulkUpdateRows,
    isPasteable,
    activeCell,
    elementMap,
    getDataCache,
  })

  const handleColumnWidth = (columnId: string, width: number, updateFn: (normalizedWidth: string) => void) => {
    const columnIndex = columns.value.findIndex((col) => col.id === columnId)
    if (columnIndex === -1) return

    const metaCol = metaColumnById.value[columnId]
    if (!metaCol) return

    const normalizedWidth = normalizeWidth(metaCol, width)
    updateFn(`${normalizedWidth}px`)
    reloadVisibleDataHook?.trigger()
  }

  // Saves only widths that changed (a click on a divider changes none); several go as one request and one undo step
  const saveColumnWidths = (widths: Record<string, string>) => {
    const changed: Record<string, string> = {}
    for (const [columnId, width] of Object.entries(widths)) {
      const viewCol = gridViewCols.value[columnId]
      if (!viewCol || parseCellWidth(viewCol.width) === parseCellWidth(width)) continue

      viewCol.width = width
      changed[columnId] = width
    }
    if (Object.keys(changed).length) updateGridViewColumnWidths(changed)
    // redraw with the saved widths; the live resize override is already cleared
    reloadVisibleDataHook?.trigger()
  }

  // When resizing a column that's part of a multi-field selection (size > 1),
  // apply the resize to every selected column. Otherwise just the dragged one.
  const getCoResizeColumnIds = (resizedColumnId: string): Set<string> => {
    const selected = selectedHeaderColumnIds.value
    if (selected.size > 1 && selected.has(resizedColumnId)) {
      return new Set(selected)
    }
    return new Set([resizedColumnId])
  }

  const {
    handleMouseMove: resizeMouseMove,
    handleMouseDown: startResize,
    resizeableColumn,
    findResizeHandleColumn,
    isResizing,
  } = useColumnResize(
    canvasRef,
    columns,
    colSlice,
    scrollLeft,
    isViewOperationsAllowed,
    // onResize (per-frame): set lightweight override instead of mutating gridViewCols,
    // which would trigger the heavy _columnsBase recomputation.
    //
    // Single-column resize previews the new width live. A multi-field resize
    // (the dragged column is part of a header selection) instead shows only a
    // vertical guideline marker and defers the width change to mouseup — live
    // fan-out shifts the columns left of the pointer, dragging the resized edge
    // away from the cursor (Excel / Google Sheets behaviour).
    (columnId, width, leftX) => {
      const metaCol = metaColumnById.value[columnId]
      if (!metaCol) return

      const normalizedWidth = normalizeWidth(metaCol, width)
      const coResizeIds = getCoResizeColumnIds(columnId)

      if (coResizeIds.size > 1) {
        resizeMarker.value = { x: leftX + normalizedWidth, columnIds: coResizeIds }
      } else {
        resizeWidthOverride.value = { columnIds: coResizeIds, width: `${normalizedWidth}px` }
      }
      reloadVisibleDataHook?.trigger()
    },
    // onResizeEnd (mouseup): clear override/marker, flush final width to
    // gridViewCols + persist. For a multi-field resize, apply the same width to
    // every selected column. Each column is normalized against its own type
    // (Attachment has a larger minWidth, etc.) before persisting. We read the
    // co-resize set from the marker / live override (snapshot at drag time)
    // rather than re-reading `selectedHeaderColumnIds` — the canvas-level mouseup
    // that bubbles alongside the resize mouseup clears the selection before we
    // get here.
    (columnId, width) => {
      const coResizeIds = resizeMarker.value?.columnIds ?? resizeWidthOverride.value?.columnIds ?? getCoResizeColumnIds(columnId)
      resizeWidthOverride.value = null
      resizeMarker.value = null
      const widths: Record<string, string> = {}
      for (const id of coResizeIds) {
        handleColumnWidth(id, width, (normalizedWidth) => (widths[id] = normalizedWidth))
      }
      saveColumnWidths(widths)
    },
  )
  // Every row loaded so far, across expanded groups when grouped
  const getLoadedRows = (): Row[] => {
    if (!isGroupBy.value) return [...getDataCache([]).cachedRows.value.values()]

    const rows: Row[] = []
    const walk = (groups: Map<number, CanvasGroup>) => {
      for (const group of groups.values()) {
        if (!group.isExpanded) continue
        if (group.groups?.size) walk(group.groups)
        else rows.push(...getDataCache(group.path).cachedRows.value.values())
      }
    }
    walk(cachedGroups.value)
    return rows
  }

  // Width that fits the header and the loaded cells' text, or null when the type can't be measured
  const measureFitWidth = (columnId: string, ctx: CanvasRenderingContext2D, rows: Row[]): number | null => {
    const metaCol = metaColumnById.value[columnId]
    const column = columns.value.find((c) => c.id === columnId)
    const fitColumn = column?.columnObj ?? metaCol
    if (!metaCol || !column || !fitColumn || !isAutoFitSupported(fitColumn)) return null

    const fitContext = {
      abstractType: getAbstractType(metaCol, sqlUis.value),
      meta: meta.value as TableType,
      metas: metas.value,
      isMysql,
      isXcdbBase: baseStore.isXcdbBase,
      t,
    }

    // mirrors the header layout in useCanvasRender
    ctx.font = GRID_HEADER_FONT
    let headerSpace = AUTO_FIT_HEADER_PADDING + (interfacePageDataApi ? 8 : 26)
    if (metaCol.description?.length) headerSpace += 18
    if (column.isInvalidColumn?.isInvalid && !column.isInvalidColumn?.ignoreTooltip) headerSpace += 18
    if (column.isDateDependencyField && !isPublicView.value) headerSpace += 18
    const isRequired = column.virtual ? isVirtualColRequired(metaCol, meta.value?.columns || []) : metaCol.rqd && !metaCol.cdf
    if (isRequired) headerSpace += 4
    const headerText = interfacePageDataApi?.fieldConfigs?.value?.[metaCol.id!]?.label || column.title || ''
    let width = ctx.measureText(headerText).width + headerSpace

    for (const row of rows) {
      const value = row.row?.[metaCol.title!]
      if (value === null || value === undefined || value === '') continue

      width = Math.max(width, measureAutoFitCell(ctx, fitColumn, value, fitContext))
      if (width >= AUTO_FIT_MAX_WIDTH) break
    }

    return Math.ceil(Math.min(width, AUTO_FIT_MAX_WIDTH))
  }

  // Fits each column to its header and loaded cells; returns false when none could be measured
  const autoFitColumns = (columnIds: string[]): boolean => {
    const ctx = canvasRef.value?.getContext('2d')
    if (!ctx) return false

    const rows = getLoadedRows()
    const originalFont = ctx.font
    const widths: Record<string, string> = {}
    let fitted = false

    for (const columnId of columnIds) {
      const fitWidth = measureFitWidth(columnId, ctx, rows)
      if (fitWidth === null) continue

      fitted = true
      handleColumnWidth(columnId, fitWidth, (normalizedWidth) => (widths[columnId] = normalizedWidth))
    }

    ctx.font = originalFont
    saveColumnWidths(widths)
    return fitted
  }

  // Double-click on a column divider
  const autoFitColumnWidth = (columnId: string): boolean => autoFitColumns([columnId])

  // Double-click on the row-number column's right edge
  const autoFitAllColumnWidths = (): boolean =>
    autoFitColumns(columns.value.filter((col) => col.id !== 'row_number').map((col) => col.id))

  // x of the row-number column's right edge, where a double-click fits every column
  const rowNumberEdgeX = computed(() => {
    const rowNumberCol = columns.value.find((col) => col.id === 'row_number')
    return rowNumberCol ? parseCellWidth(rowNumberCol.width) : null
  })

  const isRowNumberResizeHandle = (x: number) =>
    rowNumberEdgeX.value !== null && Math.abs(x - rowNumberEdgeX.value) <= RESIZE_HANDLE_WIDTH / 2

  const {
    isDragging: isColumnReordering,
    dragStart: columnDragStart,
    startDrag,
    findColumnAtPosition,
    resolveDropTarget: resolveColumnDropTarget,
    displayValueDropColumnId,
  } = useColumnReorder(
    canvasRef,
    columns,
    colSlice,
    scrollLeft,
    triggerRefreshCanvas,
    dragOver,
    (event, fromIndex, toIndex) => {
      const toBeReorderedCol = columns.value[fromIndex]
      const toCol = columns.value[toIndex]
      if (!toBeReorderedCol || !toCol || !meta.value?.columns) return

      const toBeReorderedViewCol = gridViewCols.value[toBeReorderedCol.id]
      const toViewCol = gridViewCols.value[toCol.id]
      if (!toBeReorderedViewCol || !toViewCol) return

      const nextToColField = toIndex < columns.value.length - 1 ? columns.value[toIndex + 1] : null
      const nextToViewCol = nextToColField ? gridViewCols.value[nextToColField.id] : null

      const lastCol = columns.value[columns.value.length - 1]
      const lastViewCol = gridViewCols.value[lastCol.id]

      if (nextToViewCol === null && lastViewCol === null) return
      if (nextToColField?.id === toBeReorderedCol.id) return

      // Insert right before the next visible field, among all of the view's fields (hidden
      // ones included). The display value is pinned first whatever its order, so this
      // also covers dropping right after it.
      const orderUpdates = getColumnReorderUpdates(
        Object.entries(gridViewCols.value).map(([id, col]) => ({ id, order: col.order })),
        toBeReorderedCol.id,
        nextToViewCol ? nextToColField!.id : null,
      )

      const saves: Promise<void>[] = []
      for (const [columnId, newOrder] of Object.entries(orderUpdates)) {
        const viewCol = gridViewCols.value[columnId]
        if (!viewCol) continue

        viewCol.order = newOrder

        if (isDefaultView.value && viewCol.fk_column_id) {
          meta.value.columns = (meta.value?.columns ?? [])?.map((c) => {
            if (c.id !== viewCol.fk_column_id) return c
            c.meta = { ...parseProp(c.meta || {}), defaultViewColOrder: newOrder }
            return c
          })

          if (meta.value?.columnsById?.[viewCol.fk_column_id]) {
            meta.value.columnsById[viewCol.fk_column_id].meta = {
              ...parseProp(meta.value.columnsById[viewCol.fk_column_id].meta),
              defaultViewColOrder: newOrder,
            }
          }
        }

        saves.push(updateGridViewColumn(columnId, { order: newOrder }))
      }
      // reload the fields only once every order is saved, or it can read stale orders back
      Promise.all(saves).finally(() => eventBus.emit(SmartsheetStoreEvents.FIELD_RELOAD))
    },
    isViewOperationsAllowed,
  )

  useKeyboardNavigation({
    anchorActiveCell,
    hostEl: canvasRef,
    activeCell,
    triggerReRender: triggerRefreshCanvas,
    columns,
    scrollToCell,
    selection,
    editEnabled,
    isGroupBy,
    cachedGroups,
    getDataCache,
    copyValue,
    clearCell,
    clearSelectedRangeOfCells,
    makeCellEditable,
    expandForm,
    isAddingEmptyRowAllowed,
    isAddingEmptyRowPermitted,
    addEmptyRow,
    onActiveCellChanged,
    addNewColumn,
    handleCellKeyDown,
    removeInlineAddRecord,
    maxSelectionLimit,
    commentCell,
  })

  const {
    handleMouseDown: onMouseDownSelectionHandler,
    handleMouseMove: onMouseMoveSelectionHandler,
    handleMouseUp: onMouseUpSelectionHandler,
  } = useMouseSelection({
    selection,
    activeCell,
    canvasRef,
    scrollLeft,
    columns,
    triggerReRender: triggerRefreshCanvas,
    scrollToCell,
    elementMap,
    getDataCache,
    maxSelectionLimit,
  })

  async function clearSelectedRangeOfCells(path?: Array<number>, { notify = true } = {}) {
    if (!isDataEditAllowed.value || isDataReadOnly.value) return

    const start = selection.value.start
    const end = selection.value.end

    const startCol = Math.min(start.col, end.col)
    const endCol = Math.max(start.col, end.col)

    const cols = columns.value.slice(startCol, endCol + 1)
    const rows = await getRows(start.row, end.row, path)
    const props = []

    // Collect LTAR cells for bulk delete via single API call
    const bulkLtarDeleteOps: BulkLtarOp[] = []

    for (const row of rows) {
      for (const col of cols) {
        const colObj = col?.columnObj
        if (!row || !colObj || !isVirtualCol(colObj) || !isMMOrMMLike(colObj)) continue
        if (!col.isCellEditable || col.isSyncedColumn) continue
        if (!row.row[colObj.title!]) continue

        const rowPk = extractPkFromRow(row.row, meta.value?.columns as ColumnType[])
        if (!rowPk) continue

        const oldValue = row.row[colObj.title!]

        bulkLtarDeleteOps.push({
          columnId: colObj.id as string,
          columnTitle: colObj.title!,
          rowRef: row,
          oldValue,
          data: [
            {
              operation: 'deleteAll',
              rowId: rowPk,
              columnId: colObj.id as string,
              fk_related_model_id: (colObj.colOptions as LinkToAnotherRecordType)?.fk_related_model_id as string,
            },
          ],
        })
        row.row[colObj.title!] = null
      }
    }
    if (bulkLtarDeleteOps.length) {
      try {
        const bulkPayload = bulkLtarDeleteOps.map(({ columnId, data }) => ({ columnId, data }))

        // Interface pages route through the page-scoped op — the raw
        // internal op 403s for interface collaborators.
        if (interfacePageDataApi?.nestedBulkCopyPaste) {
          await interfacePageDataApi.nestedBulkCopyPaste(bulkPayload as any)
        } else {
          await $api.internal.postOperation(
            meta.value?.fk_workspace_id as string,
            meta.value?.base_id as string,
            {
              operation: 'nestedDataBulkCopyPasteOrDeleteAll',
              tableId: meta.value?.id as string,
            },
            bulkPayload,
          )
        }
      } catch (e: any) {
        for (const op of bulkLtarDeleteOps) {
          op.rowRef.row[op.columnTitle] = op.oldValue
        }
        if (!notify) throw new Error(t('msg.error.failedToDeleteLinkedRecords'))
        message.error({
          title: t('msg.error.failedToDeleteLinkedRecords'),
          content: await extractSdkResponseErrorMsg(e),
        })
      }
    }

    for (const row of rows) {
      for (const col of cols) {
        const colObj = col.columnObj
        if (!row || !colObj || !colObj.title || !col.isCellEditable || col.isSyncedColumn) continue

        if (isVirtualCol(colObj)) continue

        // skip readonly columns
        if (isReadonlyVirtualColumn(colObj) || isAutoGeneratedColumn(colObj) || colObj.readonly) continue

        row.row[colObj.title] = null
        props.push(colObj.title)
      }
    }

    if (props.length === 0) {
      if (!bulkLtarDeleteOps.length) {
        if (!notify) throw new Error(t('msg.info.noEditableCellsToClear'))
        message.info(t('msg.info.noEditableCellsToClear'))
      }
      return
    }

    await bulkUpdateRows(rows, props, undefined, path)
  }

  const cachedCurrentRow = ref<Row>()

  watch(
    () => {
      if (isGroupBy.value && !activeCell.value.path) return null
      const edited = editEnabled.value?.row
      if (!edited) return undefined
      // By record, not index: a refresh can put another record at the editor's index.
      return findEditedRow(edited, getDataCache(activeCell.value.path).cachedRows.value, (row) =>
        extractPkFromRow(row, (meta.value?.columns ?? []) as ColumnType[]),
      )
    },
    (row) => {
      if (row == null) return
      cachedCurrentRow.value = row
    },
    { deep: true },
  )

  watch(
    cachedCurrentRow,
    (cached) => {
      if (editEnabled.value?.row) {
        editEnabled.value.row = cached
      }
    },
    { deep: true },
  )

  watch(editEnabled, (value) => {
    gridEditEnabled.value = value
  })

  function generateRows(columnId: string, rowIds: string[]) {
    return _generateRows(meta.value?.id, columnId, rowIds)
  }

  function makeEditable(row: Row, clickedColumn: CanvasGridColumn) {
    const column = metaColumnById.value[clickedColumn.id]

    const rowIndex = row.rowMeta.rowIndex + 1!
    const path = row.rowMeta.path

    if (isGroupBy.value && !path && !path?.legth) return

    const yOffset =
      calculateGroupRowTop(
        cachedGroups.value,
        path,
        rowIndex,
        rowHeight.value,
        headerRowHeight.value,
        isAddingEmptyRowAllowed.value,
      ) + headerRowHeight.value

    let xOffset = (groupByColumns.value?.length ?? 0) * 13
    const columnIndex = columns.value.findIndex((col) => col.id === clickedColumn.id)

    if (clickedColumn.fixed) {
      const fixedCols = columns.value.filter((col) => col.fixed)
      for (const col of fixedCols) {
        const width = columnWidths.value[columns.value.indexOf(col)] ?? 10
        if (col.id === clickedColumn.id) {
          break
        }
        xOffset += width
      }
    } else {
      const visibleStart = colSlice.value.start
      const startOffset = columnWidths.value.slice(0, visibleStart).reduce((sum, width) => sum + width, 0)

      xOffset += startOffset

      // Add widths until our target column
      for (let i = visibleStart; i < columnIndex; i++) {
        xOffset += columnWidths.value[i] ?? 10
      }
    }

    if (row.rowMeta) {
      delete row.rowMeta.skipPendingAutosave
      delete row.rowMeta.autosavedDuringEdit
      delete row.rowMeta.writeBackOnClose
    }

    editEnabled.value = {
      rowIndex,
      x: xOffset + ([UITypes.LongText, UITypes.Formula].includes(column.uidt) ? -1 : 0),
      y: yOffset - 1,
      column,
      row,
      minHeight: rowHeight.value,
      height: [UITypes.LongText, UITypes.Formula].includes(column.uidt) ? 'auto' : rowHeight.value + 2,
      width: parseCellWidth(clickedColumn.width) + ([UITypes.LongText, UITypes.Formula].includes(column.uidt) ? 2 : 0) + 2,
      fixed: clickedColumn.fixed,
      path,
      isCellEditable: clickedColumn.isCellEditable,
      isSyncedColumn: clickedColumn.isSyncedColumn,
      // Type-to-edit clears row.row before this runs; oldRow still holds the stored value
      originalValue: column.title
        ? deepClone(row.oldRow && column.title in row.oldRow ? row.oldRow[column.title] : row.row?.[column.title])
        : undefined,
    }
    hideTooltip()
    return true
  }

  function makeCellEditable(row: number | Row, clickedColumn: CanvasGridColumn, showEditCellRestrictionTooltip = true) {
    const column = metaColumnById.value[clickedColumn.id]

    row = typeof row === 'number' ? cachedRows.value.get(row)! : row

    if (!row || !column) return null

    // Row is hidden by RLS policy — lock it to prevent edits before it's removed from view
    if (row.rowMeta?.isRlsHidden) return null

    if (removeInlineAddRecord.value && row.rowMeta.rowIndex && row.rowMeta.rowIndex >= EXTERNAL_SOURCE_VISIBLE_ROWS) return

    const isEditRestricted = column.id && !isAllowed(PermissionEntity.FIELD, column.id, PermissionKey.RECORD_FIELD_EDIT)

    // Interface builder: `inlineEditDisabled` (per-column "Edit this column
    // inline" opt-out) behaves like a real read-only field — expandable cells
    // below still open their viewer (read-only, since isCellEditable is off),
    // all other cells stay inert.
    if (
      !isDataEditAllowed.value ||
      readOnly.value ||
      isPublicView.value ||
      !isAddingEmptyRowAllowed.value ||
      isEditRestricted ||
      clickedColumn.inlineEditDisabled
    ) {
      if (
        [
          UITypes.LongText,
          UITypes.Attachment,
          UITypes.JSON,
          UITypes.Links,
          UITypes.Lookup,
          UITypes.Barcode,
          UITypes.QrCode,
          UITypes.LinkToAnotherRecord,
          UITypes.Formula,
        ].includes(column.uidt)
      ) {
        makeEditable(row, clickedColumn)
        return
      }
    }

    const isSystemCol = isSystemColumn(column) && !isLinksOrLTAR(column)

    // Read-only surface with an explanation (read-only interface preview) —
    // surface it on the attempt instead of silently swallowing the gesture.
    // Edit-restricted columns keep their own, more specific field-lock signal.
    if (readOnly.value && readonlyEditNotice.value && !isEditRestricted) {
      message.toast(readonlyEditNotice.value)
      return null
    }

    if (!isDataEditAllowed.value || editEnabled.value || readOnly.value || isSystemCol || clickedColumn.inlineEditDisabled) {
      // Interface builder: the element's "Edit records inline" option is the blocker —
      // surface it instead of dying silently (system columns stay inert regardless).
      if (readOnly.value && !isSystemCol && isDataEditAllowed.value && !editEnabled.value) {
        interfaceInlineEditHint.value?.()
      }
      return null
    }

    if (clickedColumn.isSyncedColumn) {
      message.toast(t('msg.info.syncedFieldsAreNotEditable'))
      return null
    }

    if (!isPrimaryKeyAvailable.value && !row.rowMeta.new) {
      message.info(t('msg.info.updateNotAllowedWithoutPK'))
      return null
    }

    if (column.ai) {
      message.info(t('msg.info.autoIncFieldNotEditable'))
      return null
    }

    if (column.pk && !row.rowMeta.new) {
      message.info(t('msg.info.editingPKnotSupported'))
      return null
    }

    if (isEditRestricted && disableMakeCellEditable(column) && isEditRestricted) {
      if (showEditCellRestrictionTooltip) {
        message.toast(t('objects.permissions.editFieldTooltip'))
      }
      return null
    }

    if (column.readonly) {
      message.info(t('msg.info.fieldReadonly'))
      return null
    }

    makeEditable(row, clickedColumn)
  }

  function isRecordSelectedInSelectedAllRecords(rowIdx?: number) {
    return vSelectedAllRecords.value && (!ncIsNumber(rowIdx) || !ncHasProperties(vSelectedAllRecordsSkipPks.value, rowIdx))
  }

  function isRecordSelected(row: Row) {
    if (!row?.rowMeta) return false

    if (vSelectedAllRecords.value) {
      return isRecordSelectedInSelectedAllRecords(row.rowMeta.rowIndex)
    }

    return !!row.rowMeta.selected
  }

  let _renderRafId: number | null = null

  function triggerRefreshCanvas() {
    // Coalesce multiple render requests into a single frame.
    // Many code paths call triggerRefreshCanvas multiple times per frame
    // (scroll handler, updateVisibleRows, data fetch completion, etc.).
    // Without batching, each call synchronously re-renders the entire canvas.
    if (_renderRafId) return
    _renderRafId = requestAnimationFrame(() => {
      _renderRafId = null
      renderCanvas()
    })
  }

  // Wrapper that renders immediately and cancels any pending deferred render.
  // Used by the scroll handler to avoid the 2-frame lag that triggerRefreshCanvas causes.
  const renderCanvasDirect = () => {
    if (_renderRafId) {
      cancelAnimationFrame(_renderRafId)
      _renderRafId = null
    }
    renderCanvas()
  }

  // Interface builder: redraw headers when a per-column label override changes
  // (the label lives in the viz config, not the column meta, so the render loop
  // has no other dependency on it).
  if (interfacePageDataApi?.fieldConfigs) {
    watch(
      interfacePageDataApi.fieldConfigs,
      () => {
        clearTextCache()
        triggerRefreshCanvas()
      },
      { deep: true },
    )
  }

  watch(rowHeight, () => {
    clearTextCache()
    triggerRefreshCanvas()
  })

  watch(isAiFillMode, () => {
    triggerRefreshCanvas()
  })

  // White-label brand colour changed. The canvas isn't reactively bound to brandColor
  // (it's read only inside _updateRowColors during a render), and useBrandingApply has
  // cleared useTheme's colorCache — so force a repaint to re-resolve the new brand rgb
  // for selection tints, the active-cell border and the fill handle.
  watch(brandColor, () => {
    triggerRefreshCanvas()
  })

  const smartsheetEventHandler = (event) => {
    if ([SmartsheetStoreEvents.TRIGGER_RE_RENDER, SmartsheetStoreEvents.ON_ROW_COLOUR_INFO_UPDATE].includes(event)) {
      forcedNextTick(() => {
        triggerRefreshCanvas()
      })
    }
  }

  eventBus.on(smartsheetEventHandler)

  onBeforeUnmount(() => {
    actionManager.releaseEventListeners()
    eventBus.off(smartsheetEventHandler)
  })

  // load metas and refresh canvas
  watch(
    () => fetchMetaIds.value.length,
    async () => {
      if (!fetchMetaIds.value.length) return

      // Prevent concurrent executions that could cause infinite loops
      if (isLoadingMetas.value) return

      isLoadingMetas.value = true

      // Copy the current fetch list and clear it immediately to prevent re-triggering
      const metaIdsToFetch = [...fetchMetaIds.value]
      fetchMetaIds.value = []

      try {
        await Promise.all(
          metaIdsToFetch.map(async ([colId, tableId, relatedBaseId]) => {
            if (!tableId || !relatedBaseId) return
            // Skip the full-meta call for a cross-base LTAR rendered inside a
            // shared view or shared base — the viewer has no access to the
            // external base there, so getMeta would 401 and kick off a token
            // refresh loop. Fall straight through to partial meta.
            const isCrossBase = relatedBaseId !== meta.value?.base_id
            const skipGetMeta = isCrossBase && (isPublicView.value || isSharedBase.value)
            if (!skipGetMeta) {
              try {
                await getMeta({ baseId: relatedBaseId, tableIdOrTitle: tableId, disableError: true })
              } catch {}
            }
            const metaKey = `${relatedBaseId}:${tableId}`
            if (!metas.value[metaKey]) {
              await getPartialMeta(relatedBaseId, colId, tableId, {
                workspaceId: (meta.value as any)?.fk_workspace_id,
                baseId: meta.value?.base_id,
              })
            }
          }),
        )
        triggerRefreshCanvas()
      } finally {
        isLoadingMetas.value = false
      }
    },
  )

  return {
    getSelectionScope,
    computeSelectionAggregation,
    formatAggregationValue,
    rowSlice,
    colSlice,
    activeCell,
    editEnabled,
    rowHeight,
    headerRowHeight,
    totalWidth,
    columnWidths,
    columns,
    canvasRef,
    isDragging: isColumnReordering,
    dragStart: columnDragStart,
    selection,
    hoverRow,
    resizeableColumn,
    partialRowHeight,
    readOnly,
    dragOver,
    attachmentCellDropOver,

    // columnresize related refs
    colResizeHoveredColIds,
    isResizing,

    // Functions
    findRemoteRecordMarkAt,
    findCellCommentMarkAt,
    fetchChunk,
    updateVisibleRows,
    findColumnIndex,
    triggerRefreshCanvas,
    renderCanvasDirect,
    startDrag,
    findColumnAtPosition,
    resolveColumnDropTarget,
    displayValueDropColumnId,
    findClickedColumn,
    findColumnPosition,
    isRecordSelectedInSelectedAllRecords,
    isRecordSelected,

    // Focus presence (follow mode)
    followedFocus,
    findFocusRowIndex,

    // GroupBy Related
    syncGroupCount,
    totalGroups,
    isGroupBy,
    fetchMissingGroupChunks,
    groupByColumns,
    cachedGroups,
    toggleExpand,
    elementMap,
    makeCellEditable,
    // Handler
    resizeMouseMove,
    startResize,
    findResizeHandleColumn,
    autoFitColumnWidth,
    autoFitAllColumnWidths,
    isRowNumberResizeHandle,
    rowNumberEdgeX,

    // Mouse Selection
    onMouseUpSelectionHandler,
    onMouseMoveSelectionHandler,
    onMouseDownSelectionHandler,

    // Fill Handler
    onMouseDownFillHandlerStart: handleFillStart,
    onMouseMoveFillHandlerMove: handleFillMove,
    onMouseUpFillHandlerEnd: handleFillEnd,
    isFillHandlerActive: isFillMode,
    isFillHandleDisabled,

    // Row Reorder
    isRowReOrderEnabled: isRowDraggingEnabled,
    onMouseDownRowReorderStart: handleDragStart,
    isRowReorderActive: isDragging,

    // Selections
    isSelectedOnlyScript,
    isSelectedOnlyAI,
    isSelectionReadOnly,

    // Insert Anywhere
    isInsertBelowDisabled,
    isOrderColumnExists,

    // Meta Info
    isPrimaryKeyAvailable,
    meta,
    view,
    isAddingEmptyRowAllowed,
    isAddingEmptyRowPermitted,
    isAddingColumnAllowed,
    getCellPosition,

    // Context Actions
    clearCell,
    copyValue,
    copyTable,
    clearSelectedRangeOfCells,

    // attachment cell drop handler
    handleAttachmentCellDrop,

    // Action Manager
    actionManager,
    imageLoader,
    markdownLoader,
    baseRoleLoader,
    handleCellClick,
    handleCellHover,
    renderCell,

    totalColumnsWidth,

    // Frozen fields
    savedFrozenCount,
    effectiveFrozenCount,
    isInFreezeDividerZone,
    handleFreezeDividerMouseDown,
    isFreezeDividerDragging: computed(() => !!freezeDrag.value),

    // permissions
    isFieldEditAllowed,
    interfaceActiveHeaderFieldId,
    isDataEditAllowed,
    isContextMenuAllowed,
    removeInlineAddRecord,
    upgradeModalInlineState,
    isRowDraggingEnabled,
    rowMetaColumnWidth,
    isRowColouringEnabled,
    rowColouringBorderWidth,
    isViewOperationsAllowed,
  }
}
