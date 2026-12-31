import { type ColumnType, UITypes, isAutoSaved, isManualSaved, isNumericCol } from 'nocodb-sdk'
import { NO_EDITABLE_CELL } from '../utils/cell'
import { EDIT_INTERACTABLE } from '../utils/constants'
import { findFirstExpandedGroupWithPath, findGroupByPath, getDefaultGroupData, getGroupSampleRow } from '../utils/groupby'
import { throttleHeldKeys } from '../utils/keyboard'

// column types which support delete even when it's in edit state
const EDIT_MODE_CLEARABLE_TYPES = [UITypes.SingleSelect, UITypes.MultiSelect, UITypes.User, UITypes.GeoData]

const MIN_COLUMN_INDEX = 1

/**
 * Esc cancels the edit. If this edit's autosave already sent a value, restore the value from before
 * editing and write it back on close; otherwise keep the stored value, which may be a teammate's.
 */
function revertEdit(edit: { row: Row; column: ColumnType; originalValue?: unknown }) {
  const title = edit.column?.title
  if (!title || !edit.row?.row || !('originalValue' in edit)) return
  // Fields that save on every change have nothing left to cancel
  if (!isAutoSaved(edit.column) && !isManualSaved(edit.column)) return

  const rowMeta = edit.row.rowMeta
  const autosaved = !!rowMeta.autosavedDuringEdit
  delete rowMeta.autosavedDuringEdit

  const target = autosaved ? edit.originalValue : edit.row.oldRow?.[title]

  if (!autosaved && deepCompare(edit.row.row[title], target)) return

  edit.row.row[title] = deepClone(target)
  rowMeta.changed = false
  rowMeta.skipPendingAutosave = true
  if (autosaved) rowMeta.writeBackOnClose = true
}
export function useKeyboardNavigation({
  activeCell,
  columns,
  triggerReRender,
  scrollToCell,
  selection,
  editEnabled,
  copyValue,
  clearCell,
  clearSelectedRangeOfCells,
  makeCellEditable,
  expandForm,
  cachedGroups,
  isAddingEmptyRowAllowed,
  isAddingEmptyRowPermitted,
  addEmptyRow,
  addNewColumn,
  onActiveCellChanged,
  handleCellKeyDown,
  isGroupBy,
  getDataCache,
  removeInlineAddRecord,
  maxSelectionLimit,
  anchorActiveCell,
  hostEl,
  commentCell,
}: {
  isGroupBy: ComputedRef<boolean>
  /** Open the selected cell's comment thread (Alt+M). */
  commentCell?: (row: Row, column: CanvasGridColumn, path: Array<number>) => void
  activeCell: Ref<{ row: number; column: number; path?: Array<number> }>
  triggerReRender: () => void
  columns: ComputedRef<CanvasGridColumn[]>
  scrollToCell: CanvasScrollToCellFn
  selection: Ref<CellRange>
  editEnabled: Ref<{
    rowIndex: number
    column: ColumnType
    row: Row
    x: number
    y: number
    width: number
    height: number
    originalValue?: unknown
  } | null>
  copyValue: (target?: Cell, path?: Array<number>) => void
  clearCell: (ctx: { row: number; col: number; path?: Array<number> } | null, skipUpdate?: boolean) => Promise<void>
  clearSelectedRangeOfCells: (path?: Array<number>) => Promise<void>
  makeCellEditable: MakeCellEditableFn
  expandForm: (row: Row, state?: Record<string, any>, fromToolbar?: boolean, path?: Array<number>) => void
  cachedGroups: Ref<Map<number, CanvasGroup>>
  isAddingEmptyRowAllowed: ComputedRef<boolean>
  isAddingEmptyRowPermitted: ComputedRef<boolean>
  addNewColumn: () => void
  addEmptyRow: (
    addAfter?: number,
    skipUpdate?: boolean,
    before?: string,
    overwrite?: Record<string, any>,
    path?: Array<number>,
  ) => Row | undefined
  onActiveCellChanged: () => void
  handleCellKeyDown: (ctx: {
    e: KeyboardEvent
    row: Row
    column: CanvasGridColumn
    value: any
    pk: any
    path: Array<number>
  }) => Promise<boolean | void>
  getDataCache: (path?: Array<number>) => {
    cachedRows: Ref<Map<number, Row>>
    totalRows: Ref<number>
    chunkStates: Ref<Array<'loading' | 'loaded' | undefined>>
    selectedRows: ComputedRef<Array<Row>>
    isRowSortRequiredRows: ComputedRef<Array<Row>>
  }
  removeInlineAddRecord: Ref<boolean>
  maxSelectionLimit: ComputedRef<number>
  /** Interface pages: select the record-sheet's row when nothing is selected. */
  anchorActiveCell?: () => void
  /** This grid's element — lets the record-sheet guard tell an embedded grid from the one behind the sheet. */
  hostEl?: Ref<HTMLElement | null>
}) {
  const { isDataReadOnly } = useRoles()
  const { $e } = useNuxtApp()
  const meta = inject(MetaInj, ref())

  const _handleKeyDown = async (e: KeyboardEvent) => {
    // Chromium autofill dispatches keydown events without a key
    if (!e.key) return
    // Skip keyboard handling during IME composition (e.g. Japanese, Chinese, Korean input)
    if (e.isComposing) return
    // An IME is starting in the proxy textarea; its committed text opens the editor on compositionend
    if (isGridImeProxy(e.target) && (e.key === 'Process' || e.keyCode === 229)) return

    if ((e.target as HTMLElement)?.closest?.('.nc-smart-text-panel')) return
    if (isViewSearchActive() || isCreateViewActive() || isActiveElementInsideScriptPane() || isActiveElementInsideExtension())
      return
    // Interface editor: keystrokes belong to the properties panel's inputs,
    // not the grid canvas mounted in the page preview.
    if (isActiveElementInsideInterfacePanel() || isInterfaceRecordSheetOpen(hostEl?.value)) return
    const activeDropdownEl = document.querySelector(
      '.nc-dropdown-single-select-cell.active,.nc-dropdown-multi-select-cell.active',
    )
    if (activeDropdownEl) {
      e.preventDefault()
      return true
    }

    if (isExpandedCellInputExist() || isNcListSearchInputActive()) return
    if (isNcDropdownOpen()) return
    if (isCmdJActive() || cmdKActive()) return

    if (isDrawerOrModalExist() || isLinkDropdownExist() || isGeneralOverlayActive()) {
      // If Extension Pane is Active, ignore
      if (!isExtensionPaneActive()) return
      else if (!isActiveElementInsideExtension() && !isActiveElementInsideScriptPane() && isDrawerOrModalExist()) {
        // If extension pane open and active drawer or modal is not extension modal then we have to return, else it will prevent keyboard events
        return
      }
    }
    const cmdOrCtrl = isMac() ? e.metaKey : e.ctrlKey
    const altOrOptionKey = e.altKey
    // Alt+R/C/M are grid shortcuts; keep them from reaching cell handlers that start editing on any character.
    const isAltShortcut = altOrOptionKey && [67, 77, 82].includes(e.keyCode)

    let groupPath: Array<number> = []
    let group: CanvasGroup

    let defaultData = {}

    // No selection yet (sheet opened by deep link / expand icon) — arrows step from the sheet's record.
    if (activeCell.value.row === -1 && e.key.startsWith('Arrow')) anchorActiveCell?.()

    if (isGroupBy.value) {
      if (activeCell.value.path?.length) {
        groupPath = activeCell.value.path
      } else {
        const group = findFirstExpandedGroupWithPath(cachedGroups.value)
        if (group.path?.length) groupPath = group.path
        else return
      }
      group = findGroupByPath(cachedGroups.value, groupPath)
      defaultData = getDefaultGroupData(group, meta.value?.columns, getGroupSampleRow(getDataCache(groupPath)?.cachedRows.value))
    }

    if (cmdOrCtrl && e.key === 'f' && editEnabled.value) {
      editEnabled.value = null
    }

    const dataCache = getDataCache(groupPath)

    const { cachedRows, totalRows } = dataCache

    if (e.key === ' ' && !e.shiftKey) {
      const isRichModalOpen = isExpandedCellInputExist()

      if (!editEnabled.value && activeCell.value.row !== -1 && !isRichModalOpen) {
        e.preventDefault()
        const row = cachedRows.value.get(activeCell.value.row)

        if (!row) return

        if (removeInlineAddRecord.value && row.rowMeta.rowIndex && row.rowMeta.rowIndex > EXTERNAL_SOURCE_VISIBLE_ROWS) return

        expandForm(row, undefined, false, groupPath)
        return
      }
    }

    if (
      activeCell.value.row !== -1 &&
      activeCell.value.column !== -1 &&
      selection.value.isSingleCell() &&
      !cmdOrCtrl &&
      !isAltShortcut
    ) {
      const column = columns.value[activeCell.value.column]
      const row = cachedRows.value.get(activeCell.value.row)
      if (row && column?.columnObj && !editEnabled.value) {
        if (removeInlineAddRecord.value && row.rowMeta.rowIndex && row.rowMeta.rowIndex >= EXTERNAL_SOURCE_VISIBLE_ROWS) return

        const value = row.row[column.columnObj.title]
        const pk = extractPkFromRow(row.row, meta.value?.columns ?? [])
        const res = await handleCellKeyDown({ e, column, row, pk, value, path: groupPath })

        if (res) {
          return
        }
      }
    }

    let moved = false
    let movedSelection = false

    if (cmdOrCtrl && (!editEnabled.value || EDIT_INTERACTABLE.includes(editEnabled.value?.column?.uidt))) {
      switch (e.key.toLowerCase()) {
        case 'c':
          // If cell is not selected then return
          if (activeCell.value.row === -1 || activeCell.value.column === -1) return

          e.preventDefault()
          copyValue({ row: activeCell.value.row, col: activeCell.value.column }, groupPath)
          return
      }
    }

    if (e.shiftKey && selection.value.isEmpty()) {
      selection.value.startRange({ row: activeCell.value.row, col: activeCell.value.column })
    }

    const moveToExtreme = cmdOrCtrl
    const lastRow = totalRows.value - 1
    const lastCol = columns.value.length - 1

    if (altOrOptionKey) {
      switch (e.keyCode) {
        case 82: {
          // ALT + R
          if (
            isAddingEmptyRowAllowed.value &&
            isAddingEmptyRowPermitted.value &&
            !removeInlineAddRecord.value &&
            isAddingEmptyRowPermitted.value
          ) {
            $e('c:shortcut', { key: 'ALT + R' })
            addEmptyRow(undefined, undefined, undefined, defaultData, groupPath)
            activeCell.value.row = totalRows.value
            activeCell.value.column = 1
            activeCell.value.path = groupPath
            selection.value.clear()
            scrollToCell(activeCell.value.row, 1, groupPath)
          }
          return
        }
        case 67: {
          // ALT + C
          addNewColumn()
          break
        }
        case 77: {
          // ALT + M
          const row = cachedRows.value.get(activeCell.value.row)
          const column = columns.value[activeCell.value.column]
          if (commentCell && row && column?.columnObj?.id && selection.value.isSingleCell()) {
            e.preventDefault()
            $e('c:shortcut', { key: 'ALT + M' })
            commentCell(row, column, groupPath)
          }
          return
        }
      }
    }

    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        if (isDataReadOnly.value) return
        if (
          !editEnabled.value ||
          EDIT_MODE_CLEARABLE_TYPES.includes(columns.value[activeCell.value.column]?.columnObj?.uidt as UITypes)
        ) {
          e.preventDefault()
          if (selection.value.isSingleCell()) {
            if (removeInlineAddRecord.value && activeCell.value.row >= EXTERNAL_SOURCE_VISIBLE_ROWS) {
              return
            }

            await clearCell?.({
              row: activeCell.value.row,
              col: activeCell.value.column,
              path: groupPath,
            })
          } else {
            await clearSelectedRangeOfCells(groupPath)
            selection.value.clear()
          }
          requestAnimationFrame(triggerReRender)
        }
        return

      case 'Enter':
        if (e.shiftKey) return
        if (!editEnabled.value) {
          const column = columns.value[activeCell.value.column]
          // No active cell: leave Enter to the focused button
          if (!column) return
          e.preventDefault()
          if (column?.columnObj?.uidt) {
            if (!NO_EDITABLE_CELL.includes(column.columnObj.uidt as UITypes) && !column.columnObj.readonly) {
              if (removeInlineAddRecord.value && activeCell.value.row && activeCell.value.row >= EXTERNAL_SOURCE_VISIBLE_ROWS) {
                return
              }

              const row = cachedRows.value.get(activeCell.value.row)

              makeCellEditable(row, columns.value[activeCell.value.column]!, true)
              selection.value.clear()
            }
          }
        } else {
          const NO_ENTER_KEY_NAVIGATE_COLUMNS = [UITypes.Attachment, UITypes.Barcode, UITypes.QrCode]
          const column = columns.value[activeCell.value.column]?.columnObj
          if (column && NO_ENTER_KEY_NAVIGATE_COLUMNS.includes(column.uidt as UITypes)) {
            return
          }
          editEnabled.value = null
          activeCell.value.row++
          onActiveCellChanged()
        }
        break

      case 'Escape':
        if (editEnabled.value) {
          revertEdit(editEnabled.value)
          editEnabled.value = null
          selection.value.clear()
          selection.value.startRange({ row: activeCell.value.row, col: activeCell.value.column })
          selection.value.endRange({ row: activeCell.value.row, col: activeCell.value.column })
          requestAnimationFrame(triggerReRender)
        }
        return

      case 'ArrowUp': {
        const currentEndRow = selection.value._end?.row ?? activeCell.value.row
        if (currentEndRow > 0) {
          e.preventDefault()
          const newRow = moveToExtreme ? 0 : currentEndRow - 1
          if (e.shiftKey) {
            const newEnd = {
              row: Math.max((selection.value._start?.row ?? 0) - maxSelectionLimit.value - 1, newRow),
              col: selection.value._end?.col ?? activeCell.value.column,
            }
            selection.value.endRange(newEnd)
            scrollToCell(newEnd.row, newEnd.col, groupPath, false)
            movedSelection = true
          } else {
            activeCell.value.row = newRow
            moved = true
            onActiveCellChanged()
          }
        }
        break
      }

      case 'ArrowDown': {
        const currentEndRow = selection.value._end?.row ?? activeCell.value.row
        if (currentEndRow < lastRow) {
          e.preventDefault()
          const newRow = moveToExtreme ? lastRow : currentEndRow + 1
          if (e.shiftKey) {
            const newEnd = {
              row: Math.min((selection.value._start?.row ?? 0) + maxSelectionLimit.value - 1, newRow),
              col: selection.value._end?.col ?? activeCell.value.column,
            }
            selection.value.endRange(newEnd)
            movedSelection = true
          } else {
            activeCell.value.row = newRow
            moved = true
            onActiveCellChanged()
          }
        }
        break
      }

      case 'ArrowLeft': {
        const currentEndCol = selection.value._end?.col ?? activeCell.value.column
        if (currentEndCol > MIN_COLUMN_INDEX) {
          e.preventDefault()
          const newCol = moveToExtreme ? MIN_COLUMN_INDEX : currentEndCol - 1
          if (e.shiftKey) {
            selection.value.endRange({
              row: selection.value._end?.row ?? activeCell.value.row,
              col: newCol,
            })
            movedSelection = true
          } else {
            activeCell.value.column = newCol
            moved = true
          }
        }
        break
      }

      case 'ArrowRight': {
        const currentEndCol = selection.value._end?.col ?? activeCell.value.column
        if (currentEndCol < lastCol) {
          e.preventDefault()
          const newCol = moveToExtreme ? lastCol : currentEndCol + 1
          if (e.shiftKey) {
            selection.value.endRange({
              row: selection.value._end?.row ?? activeCell.value.row,
              col: newCol,
            })
            movedSelection = true
          } else {
            activeCell.value.column = newCol
            moved = true
          }
        }
        break
      }

      case 'Tab': {
        // No active cell — nothing to walk from, so let the browser move focus
        // instead of stepping onto a phantom cell and scrolling to it. This is
        // what makes Tab behave after an interface-config click deselects: the
        // grid stands down and native focus traversal takes over. Mirrors the
        // `case 'c'` precondition above.
        if (activeCell.value.row === -1 || activeCell.value.column === -1) return

        let isAdded = false
        e.preventDefault()
        if (!e.shiftKey && activeCell.value.row === lastRow && activeCell.value.column === lastCol) {
          if (isAddingEmptyRowAllowed.value && !removeInlineAddRecord.value && isAddingEmptyRowPermitted.value) {
            addEmptyRow(undefined, false, undefined, defaultData, groupPath)
            isAdded = true
          }
        } else if (e.shiftKey && activeCell.value.row === 0 && activeCell.value.column === MIN_COLUMN_INDEX) {
          return
        }

        if (e.shiftKey) {
          if (activeCell.value.column > MIN_COLUMN_INDEX) {
            activeCell.value.column--
          } else if (activeCell.value.row > 0) {
            activeCell.value.row--
            activeCell.value.column = lastCol
          }
        } else {
          if (activeCell.value.column < lastCol) {
            activeCell.value.column++
          } else if (activeCell.value.row < (isAdded ? lastRow + 1 : lastRow)) {
            activeCell.value.row++
            activeCell.value.column = MIN_COLUMN_INDEX
          }
        }
        moved = true
        break
      }
    }

    if (moved || movedSelection) {
      editEnabled.value = null
      if (!e.shiftKey || e.key === 'Tab') {
        selection.value.clear()
        selection.value.startRange({ row: activeCell.value.row, col: activeCell.value.column })
        selection.value.endRange({ row: activeCell.value.row, col: activeCell.value.column })
      }

      const horizontalScroll = e.key !== 'ArrowUp' && e.key !== 'ArrowDown'

      if (moved) {
        scrollToCell(activeCell.value.row, activeCell.value.column, groupPath, horizontalScroll)
      } else if (movedSelection) {
        scrollToCell(selection.value._end!.row, selection.value._end!.col, groupPath, horizontalScroll)
      }
    }
    triggerReRender()
  }

  const handleKeyDown = throttleHeldKeys(_handleKeyDown, 50)

  useEventListener('keydown', handleKeyDown)

  function isImeEditorTarget(el: Element | null, proxy: HTMLTextAreaElement) {
    return (
      el !== proxy &&
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || !!(el as HTMLElement)?.isContentEditable)
    )
  }

  // Some editors (rich text) focus a few frames after they mount
  async function waitForImeEditorFocus(proxy: HTMLTextAreaElement) {
    for (let i = 0; i < 20 && editEnabled.value && !isImeEditorTarget(document.activeElement, proxy); i++) {
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    return editEnabled.value && isImeEditorTarget(document.activeElement, proxy)
  }

  // Committed IME text: open the editor the way a typed key does, then type the text into it
  async function onImeCommit(e: CompositionEvent, proxy: HTMLTextAreaElement) {
    proxy.value = ''
    const columnObj = columns.value[activeCell.value.column]?.columnObj
    // An IME commits full-width digits (e.g. `１` from Windows MS-IME); numeric cells only take ASCII
    const text =
      columnObj && isNumericCol(columnObj)
        ? e.data?.replace(/[０-９．－＋]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        : e.data
    if (!text) return

    // A lone IME space (full-width in Japanese mode) is the Space shortcut, as on develop
    if (!editEnabled.value && /^[ \u3000]+$/.test(text)) {
      await _handleKeyDown(new KeyboardEvent('keydown', { key: ' ' }))
      return
    }

    // Committed while the editor was opening (e.g. Korean starts the next syllable on the same key)
    if (editEnabled.value) {
      if (await waitForImeEditorFocus(proxy)) document.execCommand('insertText', false, text)
      return
    }

    const title = columnObj?.title
    const row = getDataCache(activeCell.value.path).cachedRows.value.get(activeCell.value.row)?.row
    const before = title && row ? row[title] : undefined

    await _handleKeyDown(new KeyboardEvent('keydown', { key: text[0] }))
    if (!editEnabled.value || !(await waitForImeEditorFocus(proxy))) return

    // Handlers that seed the value with the typed key already hold the first character
    const after = title && row ? row[title] : undefined
    const seeded = after !== before && typeof after === 'string' && after.endsWith(text[0]!)
    document.execCommand('insertText', false, seeded ? text.slice(1) : text)
  }

  // One commit at a time, so a commit that lands while the editor opens is typed after the first
  let imeCommitQueue: Promise<void> = Promise.resolve()

  useEventListener('compositionend', (e: CompositionEvent) => {
    const proxy = e.target
    // The proxy sits beside this grid's canvas; another grid's proxy is not ours
    if (!isGridImeProxy(proxy) || (hostEl?.value && !proxy.parentElement?.contains(hostEl.value))) return
    imeCommitQueue = imeCommitQueue.then(() => onImeCommit(e, proxy)).catch(() => {})
  })
}
