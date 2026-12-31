<script setup lang="ts">
import Draggable from 'vuedraggable'
import tinycolor from 'tinycolor2'
import { Pane, Splitpanes } from 'splitpanes'
import 'splitpanes/dist/splitpanes.css'

import {
  type AttachmentResType,
  type ColumnType,
  FORM_ROW_FULL_WIDTH_UI_TYPES,
  FORM_ROW_MAX_FIELDS,
  type LinkToAnotherRecordType,
  PermissionEntity,
  PermissionKey,
  PlanFeatureTypes,
  PlanLimitTypes,
  ProjectRoles,
  RelationTypes,
  UITypes,
  ViewTypes,
  getSystemColumns,
  isBtLikeV2Junction,
  isLinksOrLTAR,
  isVirtualCol,
} from 'nocodb-sdk'
import { estimateRowHeightPx } from './form/formRowEstimate'
import type { ValidateInfo } from '~/composables/useForm'
import type { ImageCropperConfig } from '#imports'

provide(IsFormInj, ref(true))
provide(IsGalleryInj, ref(false))

// todo: generate hideCols based on default values
const hiddenCols = ['created_at', 'updated_at']

const hiddenBubbleMenuOptions = [
  RichTextBubbleMenuOptions.code,
  RichTextBubbleMenuOptions.blockQuote,
  RichTextBubbleMenuOptions.bulletList,
  RichTextBubbleMenuOptions.numberedList,
  RichTextBubbleMenuOptions.taskList,
  RichTextBubbleMenuOptions.image,
  RichTextBubbleMenuOptions.table,
]

const enum FormTextField {
  heading = 'nc-form-heading',
  subheading = 'nc-form-sub-heading',
}

const { isMobileMode, user, appInfo } = useGlobal()

const { $api, $e, $eventBus } = useNuxtApp()

const { isUIAllowed } = useRoles()

const { getMeta, getMetaByKey } = useMetas()

const { isDark } = useTheme()

const { isWhiteLabelled } = useBranding()

const { base, showBaseAccessRequestOverlay } = storeToRefs(useBase())

const { getPossibleAttachmentSrc } = useAttachment()

const { isAllowed } = usePermissions()

const secondsRemain = ref(0)

const isLocked = inject(IsLockedInj, ref(false))

const isEditable = isUIAllowed('viewFieldEdit' as Permission)

const meta = inject(MetaInj, ref())

const view = inject(ActiveViewInj, ref())

const { dashboardUrl } = useDashboard()

const sharedFormUrl = computed(() => {
  if (!view.value?.uuid) return undefined

  const viewMeta = parseProp(view.value.meta)
  const survey = viewMeta?.surveyMode ? '/survey' : ''
  // Same shape as the share dialog's link (SharePage.vue sharedViewUrl).
  const theme = viewMeta?.defaultTheme ? `?nc-theme=${viewMeta.defaultTheme}` : ''

  return `${encodeURI(`${dashboardUrl.value}/nc/form/${view.value.uuid}${survey}`)}${theme}`
})

const isPublic = inject(IsPublicInj, ref(false))

const { loadFormView, insertRow, formColumnData, formViewData, updateFormView } = useViewData(meta, view)

const {
  formState,
  localColumns,
  visibleColumns,
  activeRow,
  activeField,
  activeColumn,
  isRequired,
  updateView,
  updateColMeta,
  bulkUpdateColumns,
  rows,
  validate,
  clearValidate,
  fieldMappings,
  isValidRedirectUrl,
  loadAllviewFilters,
  allViewFilters,
  checkFieldVisibility,
} = useProvideFormViewStore(meta, view, formViewData, updateFormView, isEditable)

// Recompute conditional field visibility once per change (debounced). Previously
// this ran once-per-field as a validation side-effect, which triggered an O(n²)
// validators/rules rebuild storm on every keystroke.
const checkFieldVisibilityDebounced = useDebounceFn(() => checkFieldVisibility(), 100)

const { isSyncedTable, eventBus } = useSmartsheetStoreOrThrow()

const { preFillFormSearchParams } = storeToRefs(useViewsStore())

const reloadEventHook = inject(ReloadViewDataHookInj, createEventHook())
const { withLoading } = useLoadingTrigger()

const reloadEventHookHandler = withLoading(async (params) => {
  if (params?.isFormFieldFilters) {
    setTimeout(() => {
      checkFieldVisibility()
    }, 100)
  } else {
    await Promise.all([loadFormView(), loadReleatedMetas()])
    setFormData()
    resetRowRenderCache()
  }
})

reloadEventHook.on(reloadEventHookHandler)

const smartsheetEventHandler = (event: SmartsheetStoreEvents) => {
  if (event === SmartsheetStoreEvents.COPIED_VIEW_CONFIG) {
    reloadEventHook.trigger()
  }
}

eventBus.on(smartsheetEventHandler)

// Server-applied undo/redo doesn't touch the local form state.
const undoRedoSub = useUndoRedo().onUndoRedoApplied(() => reloadEventHook.trigger())

onBeforeUnmount(() => {
  eventBus.off(smartsheetEventHandler)
  reloadEventHook.off(reloadEventHookHandler)
  undoRedoSub.off()
})

const { fields, showAll, hideAll } = useViewColumnsOrThrow()

const { state } = useProvideSmartsheetRowStore(
  ref({
    row: formState.value,
    oldRow: {},
    rowMeta: { new: true },
  }),
)

const {
  blockAddNewRecord,
  blockFormRequireSignin,
  showUpgradeToUseFormRequireSignin,
  navigateToPricing,
  getPlanTitle,
  activePlan,
  isWsOwner,
  showEEFeatures,
  blockFormGridLayout,
  getMinPlanTitleForFeature,
} = useEeConfig()

const columns = computed(() => meta?.value?.columns || [])

// Only a user-added "Created by" field counts. Every table also carries the
// system `nc_created_by` column, which matches on uidt alone and would make
// this always true — leaving the option enabled on tables with nowhere to show
// the submitter, and its "add a Created by field" hint permanently unreachable.
const hasCreatedByField = computed(() => meta.value?.columns?.some((c) => c.uidt === UITypes.CreatedBy && !c.system) ?? false)

const easterEgg = ref(false)

const easterEggCount = ref(0)

const onEasterEgg = () => {
  easterEggCount.value += 1
  if (easterEggCount.value >= 2) {
    easterEgg.value = true
  }
}

const isSidebarVisible = ref(ncIsPlaywright())

const draggableRef = ref()

const systemFieldsIds = ref<Record<string, any>[]>([])

const dropdownStates = ref({
  showColumnMenu: false,
  showEditColumn: false,
  showAddColumn: false,
})
const drag = ref(false)

const submitted = ref(false)

const isLoadingFormView = ref(false)

const showCropper = ref(false)

const imageCropperData = ref<{
  imageConfig: {
    src: string
    type: string
    name: string
  }
  cropperConfig: ImageCropperConfig
  uploadConfig?: {
    path?: string
  }
  cropFor: 'banner' | 'logo'
}>({
  imageConfig: {
    src: '',
    type: '',
    name: '',
  },
  cropperConfig: {
    stencilProps: {},
    minHeight: 0,
    minWidth: 0,
    imageRestriction: 'none',
  },
  uploadConfig: {
    path: '',
  },
  cropFor: 'banner',
})

const focusLabel = ref<HTMLTextAreaElement>()

const searchQuery = ref('')

const autoScrollFormField = ref(false)

const { t } = useI18n()

const { open, onChange: onChangeFile } = useFileDialog({
  accept: 'image/*',
  multiple: false,
  reset: true,
})

const isAllowedToAddRecord = computed(
  () =>
    !meta?.value?.id ||
    isAllowed(PermissionEntity.TABLE, meta.value.id, PermissionKey.TABLE_RECORD_ADD, {
      isFormView: true,
    }),
)

const disableFormSubmit = computed(
  () =>
    !isUIAllowed('dataInsert') ||
    !visibleColumns.value.length ||
    blockAddNewRecord.value ||
    isSyncedTable.value ||
    !isAllowedToAddRecord.value,
)

const editOrAddProviderRef = ref()

const onVisibilityChange = (state: 'showAddColumn' | 'showEditColumn') => {
  dropdownStates.value[state] = true

  if (editOrAddProviderRef.value && !editOrAddProviderRef.value?.shouldKeepModalOpen?.()) {
    dropdownStates.value[state] = false
  }
}

const getFormLogoSrc = computed(() => getPossibleAttachmentSrc(parseProp(formViewData.value?.logo_url)))

const isOpenRedirectUrlOption = ref(false)

const redirectLinkValidation = ref<ValidateInfo>({
  validateStatus: '',
  help: undefined,
})

const isOpenRedirectUrl = computed({
  get: () => {
    return typeof formViewData.value?.redirect_url === 'string'
  },
  set: (value: boolean) => {
    isOpenRedirectUrlOption.value = value
    if (value) {
      formViewData.value = {
        ...formViewData.value,
        redirect_url: '',
      }
    } else {
      formViewData.value = {
        ...formViewData.value,
        redirect_url: null,
      }

      redirectLinkValidation.value = {
        validateStatus: '',
        help: undefined,
      }
    }
    updateView()
  },
})

const handleUpdateRedirectUrl = () => {
  const validStatus = isValidRedirectUrl()

  redirectLinkValidation.value = {
    ...validStatus,
  }

  if (validStatus.validateStatus === 'error') {
    return
  }

  updateView()
}

const getPrefillValue = (c: ColumnType, value: any) => {
  let preFillValue: any

  switch (c.uidt) {
    case UITypes.LinkToAnotherRecord:
    case UITypes.Links: {
      const values = Array.isArray(value) ? value : [value]
      const fk_related_model_id = (c?.colOptions as LinkToAnotherRecordType)?.fk_related_model_id
      const relatedBaseId = (c?.colOptions as LinkToAnotherRecordType)?.fk_related_base_id || meta.value?.base_id

      if (!fk_related_model_id) return

      const rowIds = values
        .map((row) => {
          return extractPkFromRow(row, getMetaByKey(relatedBaseId, fk_related_model_id)?.columns || [])
        })
        .filter((rowId) => !!rowId)

      preFillValue = rowIds.join(',') || undefined
      // Single-record links take one id (not the first character of the joined list).
      if (isBt(c) || isOo(c) || isBtLikeV2Junction(c)) {
        preFillValue = rowIds[0]
      }

      break
    }

    default: {
      return value
    }
  }

  return preFillValue
}

const updatePreFillFormSearchParams = useDebounceFn(() => {
  if (isLocked.value || disableFormSubmit.value) return

  const preFilledData = { ...formState.value, ...state.value }

  const searchParams = new URLSearchParams()

  for (const c of visibleColumns.value) {
    if (
      !c.title ||
      !isValidValue(preFilledData[c.title]) ||
      (isVirtualCol(c) && !isLinksOrLTAR(c)) ||
      isAttachment(c) ||
      c.uidt === UITypes.SpecificDBType
    ) {
      continue
    }

    const preFillValue = getPrefillValue(c, preFilledData[c.title])

    if (preFillValue !== undefined) {
      searchParams.append(c.title, preFillValue)
    }
  }

  preFillFormSearchParams.value = searchParams.toString()
}, 250)

const isFormSubmitting = ref(false)

async function submitForm() {
  if (disableFormSubmit.value) return

  isFormSubmitting.value = true

  // Ensure conditional visibility reflects the latest form values before we strip
  // hidden-field data and run required-field validation — both are gated on
  // `col.visible`. The live recompute is debounced, so force a fresh awaited pass
  // here to keep submit deterministic regardless of debounce timing.
  await checkFieldVisibility()

  for (const col of localColumns.value) {
    if (col.show && col.title && isRequired(col, col.required) && formState.value[col.title] === undefined) {
      formState.value[col.title] = null
    }

    // handle filter out conditionally hidden field data
    if ((!col.visible || !col.show || !col.permissions?.isAllowedToEdit) && col.title) {
      delete formState.value[col.title]
      delete state.value[col.title]
    }
  }

  try {
    await validate(
      Object.keys(formState.value)
        .map((title) => fieldMappings.value[title])
        .filter((v) => v !== undefined),
    )
  } catch (e: any) {
    console.error(e)

    if (e?.errorFields?.length) {
      message.error(getFormValidationErrorMessage(e.errorFields))
      isFormSubmitting.value = false
      return
    }
  }

  const res = await insertRow({
    row: { ...formState.value, ...state.value },
    oldRow: {},
    rowMeta: { new: true },
  })

  isFormSubmitting.value = false

  if (res) {
    submitted.value = true
  }
}

async function clearForm() {
  if (!isUIAllowed('dataInsert')) return

  formState.value = {}
  state.value = {}
  clearValidate()
  reloadEventHook.trigger()
}

function isDbRequired(column: Record<string, any>) {
  if (hiddenCols.includes(column.fk_column_id)) {
    return false
  }

  let isRequired =
    // confirm column is not virtual
    (!isVirtualCol(column) &&
      // column required / not null
      column.rqd &&
      // column default value
      !isValidValue(column?.cdf) &&
      // confirm it's not foreign key
      !columns.value.some(
        (c: Record<string, any>) =>
          isLinksOrLTAR(c.uidt) &&
          c?.colOptions?.type === RelationTypes.BELONGS_TO &&
          column.fk_column_id === c.colOptions.fk_child_column_id,
      )) ||
    // primary column
    (column.pk && !column.ai && !column.cdf && !column.readonly)
  if (column.uidt === UITypes.LinkToAnotherRecord && column.colOptions?.type === RelationTypes.BELONGS_TO) {
    const col = columns.value.find((c: Record<string, any>) => c.id === column.colOptions.fk_child_column_id) as Record<
      string,
      any
    >
    if (col.rqd && !col.default) {
      isRequired = true
    }
  }

  return isRequired
}

/** Block user from drag n drop required column to hidden fields */
function onMoveCallback(event: any) {
  if (event.from !== event.to && shouldSkipColumn(event.draggedContext.element)) {
    return false
  }
}

async function onMove(event: any, isVisibleFormFields = false) {
  if (isLocked.value || !isEditable || !view.value) return

  let { newIndex, element } = event.moved

  const fieldIndex = fields.value?.findIndex((f) => f?.fk_column_id === element.fk_column_id)

  if (
    fieldIndex === -1 ||
    fieldIndex === undefined ||
    !fields.value?.[fieldIndex] ||
    (isVisibleFormFields && !visibleColumns.value[newIndex])
  ) {
    return
  }

  if (isVisibleFormFields) {
    element = localColumns.value[localColumns.value?.findIndex((c) => c.fk_column_id === element.fk_column_id)]
    newIndex = localColumns.value.findIndex((c) => c.fk_column_id === visibleColumns.value[newIndex]!.fk_column_id)
  }

  if (!localColumns.value.length || localColumns.value.length === 1) {
    element.order = 1
  } else if (localColumns.value.length - 1 === newIndex) {
    element.order = Math.max(...localColumns.value.map((e) => e?.order ?? 0)) + 1
  } else if (newIndex === 0) {
    element.order = Math.min(...localColumns.value.map((e) => e?.order ?? 0)) / 2
  } else {
    element.order = ((localColumns.value[newIndex - 1]?.order ?? 0) + (localColumns.value[newIndex + 1].order ?? 0)) / 2
  }

  await $api.internal.postOperation(
    view.value!.fk_workspace_id!,
    view.value!.base_id!,
    { operation: 'formColumnUpdate', formColumnId: element.id },
    pickFormColumnUpdateBody(element as Record<string, any>),
  )

  fields.value[fieldIndex] = element as any

  localColumns.value = [...localColumns.value].sort((a, b) => {
    if (a.order !== undefined && b.order !== undefined) {
      return a.order - b.order
    }
    return 0
  })

  checkFieldVisibility()

  $e('a:form-view:reorder')
}

// ─── Grid layout (multi-field rows) ────────────────────────────────────

function makeRowId() {
  return `fr_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`
}

function isFullWidthField(col: Record<string, any>) {
  return col?.uidt != null && (FORM_ROW_FULL_WIDTH_UI_TYPES as readonly string[]).includes(col.uidt)
}

const rowsWithKey = computed(() =>
  (rows.value as any[][]).map((fields: any[], idx: number) => ({
    _key: fields[0]?.row_id || `_solo_${fields[0]?.id || idx}`,
    row_id: (fields[0]?.row_id ?? null) as string | null,
    fields,
  })),
)

// ── Lazy-render off-screen field rows (replaces `content-visibility`, which churned
// add/remove-from-layout ~1100x on every activation). Each grid row keeps a lightweight,
// sized placeholder until it scrolls near the viewport, so off-screen heavy cells aren't
// mounted/restyled. The row WRAPPER stays in the DOM so drag-drop targets + ordering are
// unaffected; during an active drag (`drag`) every row renders fully, and the active row
// always renders so its editor never unmounts mid-edit.
const renderedRowKeys = reactive(new Set<string>())

// Real rendered height (px) per row, captured the moment a row scrolls out of view —
// reused as the collapsed placeholder's min-height so re-collapsing a tall row (filled
// long text, long option lists, error states) doesn't snap back to a rough estimate and
// shift the scroll position. Falls back to `estimateRowHeightPx` until a row has been
// measured once. Plain Map (not reactive): it's read only when `isRowRendered` flips to
// false — which the reactive `renderedRowKeys` already triggers — and it's always written
// just before that flip, so the placeholder binding sees the fresh value.
const rowHeightCache = new Map<string, number>()

let rowVisibilityObserver: IntersectionObserver | null = null

// Pre-render margin (px) above/below the viewport: rows within this band of the scroller are
// rendered ahead of time so fast scrolling never reveals a blank placeholder. Shared by the
// IntersectionObserver's `rootMargin` and the synchronous `isRowElementNearViewport` seed so
// the two always agree on what "near the viewport" means.
const ROW_PRERENDER_MARGIN_PX = 900

function ensureRowObserver(el: HTMLElement) {
  if (rowVisibilityObserver) return
  const root = el.closest('.nc-form-preview-scroller') as HTMLElement | null
  rowVisibilityObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const key = (entry.target as HTMLElement).dataset.rowKey
        if (!key) continue
        if (entry.isIntersecting) {
          renderedRowKeys.add(key)
        } else {
          // Only cache on a genuine rendered→collapsed transition: the row's content is
          // still mounted at this instant, so the rect is its real height. (The initial
          // off-screen callback fires before the row was ever rendered, where the rect is
          // just the placeholder estimate — skip those so we never cache an estimate.)
          if (renderedRowKeys.has(key) && entry.boundingClientRect.height > 0) {
            rowHeightCache.set(key, entry.boundingClientRect.height)
          }
          renderedRowKeys.delete(key)
        }
      }
    },
    // Pre-render a generous margin above/below so fast scrolling never reveals blanks.
    { root, rootMargin: `${ROW_PRERENDER_MARGIN_PX}px 0px`, threshold: 0 },
  )
}

// Synchronous first-paint check: is this row inside (or within the pre-render margin of) the
// scroller's viewport right now? Forces a layout read, so it's reliable inside the directive's
// `mounted` hook.
function isRowElementNearViewport(el: HTMLElement) {
  const root = el.closest('.nc-form-preview-scroller') as HTMLElement | null
  const rect = el.getBoundingClientRect()
  const top = root ? root.getBoundingClientRect().top : 0
  const bottom = root ? root.getBoundingClientRect().bottom : window.innerHeight || document.documentElement.clientHeight
  return rect.bottom >= top - ROW_PRERENDER_MARGIN_PX && rect.top <= bottom + ROW_PRERENDER_MARGIN_PX
}

const vObserveRow = {
  mounted(el: HTMLElement) {
    ensureRowObserver(el)
    rowVisibilityObserver?.observe(el)

    // Seed on-screen rows synchronously instead of waiting for the async IntersectionObserver
    // callback. The observer fires on a later task and can be coalesced/delayed (notably in
    // headless CI), which left freshly re-laid-out on-screen rows (e.g. right after
    // removeAllFields or a layout re-key) stuck as placeholders — their heavy cells never
    // mounted until a scroll nudged the observer. Off-screen rows fail this check and stay
    // placeholders, so the perf win is preserved; the observer still handles later scrolling.
    const key = el.dataset.rowKey
    if (key && !renderedRowKeys.has(key) && isRowElementNearViewport(el)) {
      renderedRowKeys.add(key)
    }
  },
  beforeUnmount(el: HTMLElement) {
    rowVisibilityObserver?.unobserve(el)
    const key = el.dataset.rowKey
    if (key) renderedRowKeys.delete(key)
  },
}

// Disconnect the shared observer when the component scope is torn down — cleaner across
// HMR and remounts than leaving it for GC.
onScopeDispose(() => {
  rowVisibilityObserver?.disconnect()
  rowVisibilityObserver = null
})

// Intentionally does NOT read `activeRow` — doing so made the whole Form render effect
// re-run (and re-walk every preview row) on each field switch. The active field's row is
// on-screen when clicked (sidebar activation scrolls it in via handleAutoScrollFormField),
// so the IntersectionObserver/synchronous seed already keeps it rendered.
function isRowRendered(formRow: { _key: string; fields: any[] }) {
  return drag.value || renderedRowKeys.has(formRow._key)
}

// Collapsed-row placeholder height: the last real measured height when we have it, else a
// rough type-based estimate (used the first time a row is rendered, before measurement).
function rowPlaceholderHeightPx(formRow: { _key: string; fields: any[] }) {
  return rowHeightCache.get(formRow._key) ?? estimateRowHeightPx(formRow.fields)
}

// Drop measured heights on a full reload: the layout can change while a `row_id` (= `_key`)
// persists, so a cached height would otherwise be applied as a stale off-screen placeholder
// until that row is next scrolled into view and re-measured.
//
// Do NOT clear `renderedRowKeys` here. A reused on-screen row node (same `_key`, e.g. the
// lone required field left after hiding all others) does not re-fire the directive's
// `mounted` hook, so it would never be re-seeded, and the IntersectionObserver does not
// re-fire for a row whose intersection didn't change — leaving visible rows stuck as blank
// placeholders. Stale keys for rows that went away are harmless (they match no row); newly
// mounted rows are seeded by the directive; scroll in/out is handled by the observer.
function resetRowRenderCache() {
  rowHeightCache.clear()
}

// Serializes drag-drop re-layouts: blocks new drags while a bulk update
// is in flight so rapid consecutive moves can't race each other and
// ship inconsistent projected states to the server.
const gridUpdatePending = ref(false)

function snapshotGridState() {
  return localColumns.value.map((c: any) => ({
    id: c.id,
    order: c.order,
    row_id: c.row_id ?? null,
  }))
}

function restoreGridState(snap: Array<{ id: string; order: number; row_id: string | null }>) {
  for (const s of snap) {
    const lc = localColumns.value.find((c: any) => c.id === s.id) as any
    if (lc) {
      lc.order = s.order
      lc.row_id = s.row_id
    }
    const fc = fields.value?.find((f: any) => f?.id === s.id) as any
    if (fc) {
      fc.order = s.order
      fc.row_id = s.row_id
    }
  }
}

/**
 * Reject drops that would violate grid-layout invariants we cannot recover
 * from — full-width fields must stay alone. Capacity overflow (dropping a
 * 6th field into a 5-field row) is NOT rejected here; `onFieldMove` catches
 * it and silently splits the incoming field into a fresh row below.
 */
function onFieldMoveCallback(event: any, targetRow: Record<string, any>[]) {
  if (gridUpdatePending.value) return false

  const dragged = event.draggedContext?.element
  if (!dragged) return true

  if (event.from === event.to) return true

  // vuedraggable's `:move` fires on the source Draggable, so the closure's
  // `targetRow` is the SOURCE row's fields. Use event.relatedContext.list to
  // read the actual destination row's fields.
  const destFields: any[] = event.relatedContext?.list ?? targetRow

  if (isFullWidthField(dragged) && destFields.length >= 1) return false

  if (destFields.some((f) => isFullWidthField(f))) return false

  return true
}

async function onFieldMove(event: any, targetRowKey: string) {
  if (isLocked.value || !isEditable) return

  // We only handle @change events that affect THIS row as a destination:
  //  • `added`  — a field was moved INTO this row from another
  //  • `moved`  — a field was reordered WITHIN this row
  // `removed` fires on the source row — ignore it; the destination row's
  // event will reassign all affected fields in one write.
  const destEvent = event.added || event.moved
  if (!destEvent) return

  const movedId = destEvent.element?.id
  const newIndexInRow = destEvent.newIndex
  if (!movedId || typeof newIndexInRow !== 'number') return

  const targetIdx = rowsWithKey.value.findIndex((r) => r._key === targetRowKey)
  if (targetIdx === -1) return

  // Work on shallow clones so row_id reassignment below doesn't mutate
  // localColumns before we can diff against it.
  const workingRows: any[][] = (rows.value as any[][]).map((r: any[]) => r.map((c: any) => ({ ...c })))

  let movedFieldCopy: any = null
  for (const r of workingRows) {
    const i = r.findIndex((c: any) => c.id === movedId)
    if (i >= 0) {
      movedFieldCopy = r.splice(i, 1)[0]
      break
    }
  }
  if (!movedFieldCopy) return

  // Capacity overflow: if the target row is already full, don't force the
  // drop into it — split the incoming field into a new row right below.
  const targetOverflow = workingRows[targetIdx].length >= FORM_ROW_MAX_FIELDS
  if (targetOverflow) {
    workingRows.splice(targetIdx + 1, 0, [movedFieldCopy])
  } else {
    workingRows[targetIdx].splice(newIndexInRow, 0, movedFieldCopy)
  }

  const pruned: any[][] = workingRows.filter((r: any[]) => r.length > 0)

  // Assign row_ids: multi-field rows share one id; solo rows get null
  // (they may carry a stale row_id from their previous shared row).
  // Reject the move if it would land any full-width field (LongText,
  // Attachment, JSON) in a multi-field row — the backend rejects this with
  // 'Field type X must occupy its own row', and onFieldMoveCallback may not
  // catch it if the source uidt isn't on the form-column object.
  for (const r of pruned) {
    if (r.length >= 2 && r.some((c: any) => isFullWidthField(c))) {
      return
    }
  }

  for (const r of pruned) {
    if (r.length >= 2) {
      const existing = r.find((c: any) => c.row_id)?.row_id
      const rowId = existing || makeRowId()
      for (const c of r) c.row_id = rowId
    } else if (r.length === 1) {
      r[0].row_id = null
    }
  }

  // Snapshot BEFORE the diff/apply loop — the loop mutates localColumns
  // and fields in place, so capturing after would record the post-mutation
  // state and make restoreGridState() a no-op on rollback.
  const snapshot = snapshotGridState()

  // Diff projected state against current localColumns, then apply.
  const flat = pruned.flat() as any[]
  const updates: Array<{ id: string; row_id?: string | null; order?: number }> = []
  for (let i = 0; i < flat.length; i++) {
    const newCol = flat[i]
    const newOrder = i + 1
    const original = localColumns.value.find((c: any) => c.id === newCol.id) as any
    if (!original) continue
    const orderChanged = (original.order ?? null) !== newOrder
    const rowIdChanged = (original.row_id ?? null) !== (newCol.row_id ?? null)
    if (orderChanged || rowIdChanged) {
      updates.push({ id: newCol.id, row_id: newCol.row_id ?? null, order: newOrder })
      original.order = newOrder
      original.row_id = newCol.row_id ?? null
      const fc = fields.value?.find((f: any) => f?.id === newCol.id) as any
      if (fc) {
        fc.order = newOrder
        fc.row_id = newCol.row_id ?? null
      }
    }
  }

  if (!updates.length) return

  gridUpdatePending.value = true
  try {
    await bulkUpdateColumns(updates)
  } catch (e: any) {
    restoreGridState(snapshot)
    message.error(await extractSdkResponseErrorMsg(e))
    return
  } finally {
    gridUpdatePending.value = false
  }
  checkFieldVisibility()

  const finalRow = pruned.find((r: any[]) => r.some((c: any) => c.id === movedId))
  $e('a:form-view:grid:field-move', { fieldCount: finalRow?.length ?? 1 })
}

function onFieldMoveToNewRowCallback(event: any) {
  if (gridUpdatePending.value) return false
  const dragged = event.draggedContext?.element
  if (!dragged) return false
  // Always allowed — incoming field gets its own fresh row
  return true
}

async function onFieldMoveToNewRow(event: any, beforeRowKey?: string) {
  if (isLocked.value || !isEditable) return
  const added = event.added
  if (!added?.element) return

  const fieldId = added.element.id
  const movedField = localColumns.value.find((c: any) => c.id === fieldId) as any
  if (!movedField) return

  // Resolve the anchor BEFORE removing the field — index math has to account
  // for the source row collapsing if it had only the dragged field.
  const beforeIdxOriginal = typeof beforeRowKey === 'string' ? rowsWithKey.value.findIndex((r) => r._key === beforeRowKey) : -1
  const sourceIdx = rowsWithKey.value.findIndex((r) => r.fields.some((f: any) => f.id === fieldId))
  const sourceCollapses = sourceIdx >= 0 && rowsWithKey.value[sourceIdx].fields.length === 1

  // Rebuild rows: pull field out of its source row, splice as a new solo row
  // at the anchor position (or append if no anchor).
  const next: any[][] = (rows.value as any[][]).map((r: any[]) => [...r])
  for (const r of next) {
    const i = r.findIndex((c: any) => c.id === fieldId)
    if (i >= 0) r.splice(i, 1)
  }
  const pruned: any[][] = next.filter((r: any[]) => r.length > 0)

  if (beforeIdxOriginal === -1) {
    pruned.push([{ ...movedField, row_id: null } as any])
  } else {
    let insertIdx = beforeIdxOriginal
    if (sourceCollapses && sourceIdx < beforeIdxOriginal) insertIdx -= 1
    insertIdx = Math.max(0, Math.min(insertIdx, pruned.length))
    pruned.splice(insertIdx, 0, [{ ...movedField, row_id: null } as any])
  }

  // Snapshot BEFORE the diff/apply loop (loop mutates localColumns/fields).
  const snapshot = snapshotGridState()

  const flat = pruned.flat() as any[]
  const updates: Array<{ id: string; row_id?: string | null; order?: number }> = []
  for (let i = 0; i < flat.length; i++) {
    const col = flat[i]
    const newOrder = i + 1
    const prev = localColumns.value.find((c: any) => c.id === col.id) as any
    if (!prev) continue
    if ((prev.order ?? null) !== newOrder || (prev.row_id ?? null) !== (col.row_id ?? null)) {
      updates.push({ id: col.id, row_id: col.row_id ?? null, order: newOrder })
      prev.order = newOrder
      prev.row_id = col.row_id ?? null
      const fc = fields.value?.find((f: any) => f?.id === col.id) as any
      if (fc) {
        fc.order = newOrder
        fc.row_id = col.row_id ?? null
      }
    }
  }

  if (!updates.length) return

  gridUpdatePending.value = true
  try {
    await bulkUpdateColumns(updates)
  } catch (e: any) {
    restoreGridState(snapshot)
    message.error(await extractSdkResponseErrorMsg(e))
    return
  } finally {
    gridUpdatePending.value = false
  }
  checkFieldVisibility()
  $e('a:form-view:grid:new-row')
}

async function showOrHideColumn(column: Record<string, any>, show: boolean, isFormSettings = false) {
  if (isLocked.value || !isEditable || !view.value) return

  if (shouldSkipColumn(column)) {
    // Required field can't be moved
    !isFormSettings && message.info(t('msg.info.requriedFieldsCantBeMoved'))
    return
  }
  const fieldIndex = fields.value?.findIndex((f) => f?.fk_column_id === column.fk_column_id)

  if (fieldIndex !== -1 && fieldIndex !== undefined && fields.value?.[fieldIndex]) {
    column.show = show
    await $api.internal.postOperation(
      view.value!.fk_workspace_id!,
      view.value!.base_id!,
      { operation: 'formColumnUpdate', formColumnId: column.id },
      pickFormColumnUpdateBody(column as Record<string, any>),
    )

    fields.value[fieldIndex] = column as any

    reloadEventHook.trigger()

    if (show) {
      $e('a:form-view:show-columns')
    } else {
      $e('a:form-view:hide-columns')
    }
  }
  if (!show && !isFormSettings && activeRow.value) {
    activeRow.value = ''
  }
}

function shouldSkipColumn(col: Record<string, any>) {
  return (
    isDbRequired(col) || !!col.required || (!!col.rqd && !col.cdf) || col.uidt === UITypes.QrCode || col.uidt === UITypes.Barcode
  )
}

async function handleAddOrRemoveAllColumns<T>(value: T) {
  if (isLocked.value || !isEditable) return

  if (value) {
    for (const col of (localColumns as Record<string, any>)?.value) {
      col.show = true
    }
    await showAll(systemFieldsIds.value)
    $e('a:form-view:add-all')
  } else {
    for (const col of (localColumns as Record<string, any>)?.value) {
      if (!shouldSkipColumn(col)) col.show = false
    }
    await hideAll(
      (localColumns as Record<string, any>)?.value
        .filter((col: Record<string, any>) => shouldSkipColumn(col))
        .map((col: Record<string, any>) => col.fk_column_id),
    )
    $e('a:form-view:remove-all')
  }
}

function setFormData() {
  const col = formColumnData?.value || []
  systemFieldsIds.value = getSystemColumns(col).map((c) => c.fk_column_id)

  formViewData.value = {
    banner_image_url: null,
    logo_url: null,
    ...formViewData.value,
    submit_another_form: !!(formViewData.value?.submit_another_form ?? 0),
    show_blank_form: !!(formViewData.value?.show_blank_form ?? 0),
    save_draft_to_browser: !!(formViewData.value?.save_draft_to_browser ?? 1),
    meta: {
      hide_branding: false,
      background_color: DEFAULT_FORM_BACKGROUND_COLOR,
      hide_banner: false,
      ...(parseProp(formViewData.value?.meta) ?? {}),
    },
  }

  localColumns.value = col
    .filter(
      (f) =>
        !isFormViewHiddenCol(f) && !isFormHiddenReadonlyCol(f, meta.value) && !systemFieldsIds.value.includes(f.fk_column_id),
    )
    .sort((a, b) => a.order - b.order)
    .map((c) => ({ ...c, required: !!c.required }))

  checkFieldVisibility()
}

function resetFormFieldState() {
  if (!activeField.value) return

  // Reset the formstate if column type is changed or if column is deleted
  delete formState.value[activeField.value.title]
  if (isVirtualCol(activeField.value)) {
    delete state.value[activeField.value.title]
  }
}

async function addColumnCallback() {
  dropdownStates.value.showAddColumn = false

  reloadEventHook.trigger()
}

async function editColumnCallback() {
  dropdownStates.value.showEditColumn = false

  if (activeField.value && activeField.value.uidt !== activeColumn.value?.uidt) {
    resetFormFieldState()
  }

  reloadEventHook.trigger()
}

async function deleteColumnCallback() {
  resetFormFieldState()
  reloadEventHook.trigger()
}

const onFormItemClick = (element: any, sidebarClick = false) => {
  if (isLocked.value || !isEditable) return

  if (sidebarClick) {
    autoScrollFormField.value = true
  }

  activeRow.value = element.id
}

/**
 * Form page background. The stored default (#F9F9FA) is light gray-50 — in dark mode it must
 * follow the palette token instead of an adaptive tint, otherwise every dark palette renders
 * the same computed gray. Colors the user actually picked still adapt.
 */
const formBackground = computed(() => {
  const color = parseProp(formViewData.value?.meta)?.background_color

  if (!color || color.toLowerCase() === DEFAULT_FORM_BACKGROUND_COLOR.toLowerCase()) {
    return 'var(--nc-bg-gray-extralight)'
  }

  return getDarkModeCompatibleBgColor({ color, isDark: isDark.value, shade: 0 })
})

const handleChangeBackground = (color: string) => {
  if (isLocked.value || !isEditable) return

  const tcolor = tinycolor(color)
  if (tcolor.isValid()) {
    ;(formViewData.value?.meta as Record<string, any>).background_color = color
    updateView()
  }
}

const openUploadImage = (isUploadBanner: boolean) => {
  if (!isEditable || !appInfo.value.ee) return

  imageCropperData.value.uploadConfig = {
    path: [NOCO, base.value.id, meta.value?.id, formViewData.value?.id].join('/'),
  }
  if (isUploadBanner) {
    imageCropperData.value.cropperConfig = {
      ...imageCropperData.value.cropperConfig,
      stencilProps: {
        aspectRatio: 4 / 1,
      },
      minHeight: 100,
      minWidth: 0,
    }
    imageCropperData.value.cropFor = 'banner'
  } else {
    imageCropperData.value.cropperConfig = {
      ...imageCropperData.value.cropperConfig,
      stencilProps: {
        aspectRatio: undefined,
      },
      minHeight: 150,
      minWidth: 150,
    }
    imageCropperData.value.cropFor = 'logo'
  }

  open()
}

onChangeFile((files) => {
  if (files && files[0]) {
    // 1. Revoke the object URL, to allow the garbage collector to destroy the uploaded before file
    if (imageCropperData.value.imageConfig.src) {
      URL.revokeObjectURL(imageCropperData.value.imageConfig.src)
    }
    // 2. Create the blob link to the file to optimize performance:
    const blob = URL.createObjectURL(files[0])

    // 3. Update the image. The type will be derived from the extension
    imageCropperData.value.imageConfig = {
      src: blob,
      type: files[0].type,
      name: files[0].name,
    }

    showCropper.value = true
  }
})

const handleOnUploadImage = (data: AttachmentResType = null) => {
  if (imageCropperData.value.cropFor === 'banner') {
    formViewData.value!.banner_image_url = data
  } else {
    formViewData.value!.logo_url = data
  }
  updateView()
}

const isFocusedFieldLabel = ref(false)

const onFocusActiveFieldLabel = (e: FocusEvent) => {
  isFocusedFieldLabel.value = true

  if (activeField.value && !activeField.value.label) {
    activeField.value.label = activeField.value?.title ?? ''
  }

  ;(e.target as HTMLTextAreaElement).select()
}

const activeFieldLabel = computed(() => {
  if (!isFocusedFieldLabel.value && !activeField.value?.label) {
    return activeField.value?.title
  }

  return activeField.value?.label ?? ''
})

onClickOutside(focusLabel, () => {
  isFocusedFieldLabel.value = false
})

const updateFieldTitle = (value: string) => {
  if (!activeField.value) return

  activeField.value.label = value.trimStart()

  updateColMeta(activeField.value)
}

const handleAutoScrollFormField = (title: string, isSidebar: boolean) => {
  const field = document.querySelector(
    `${isSidebar ? '.nc-form-field-item-' : '.nc-form-drag-'}${CSS.escape(toSafeClassName(title))}`,
  )

  if (field) {
    setTimeout(() => {
      if (!field.isConnected) return

      // Only scroll when the field is actually off-screen. A smooth scroll-to-center
      // animates across many rows, and each row the scroll reveals gets rendered/
      // restyled per frame — re-centering an already-visible field on every activation
      // caused a ~350ms style-recalc storm (56 recalcs of ~2.5k elements).
      const rect = field.getBoundingClientRect()
      const viewportH = window.innerHeight || document.documentElement.clientHeight
      const fullyVisible = rect.top >= 0 && rect.bottom <= viewportH
      if (fullyVisible) return

      field.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 50)
  }
}

async function loadReleatedMetas() {
  await Promise.all(
    (localColumns.value || []).map(async (c: ColumnType) => {
      const fk_related_model_id = (c?.colOptions as LinkToAnotherRecordType)?.fk_related_model_id
      const relatedBaseId = (c?.colOptions as LinkToAnotherRecordType)?.fk_related_base_id || meta?.value?.base_id

      if (isVirtualCol(c) && isLinksOrLTAR(c) && fk_related_model_id) {
        await getMeta({ baseId: relatedBaseId as string, tableIdOrTitle: fk_related_model_id })
      }
      return c
    }),
  )
}

const updateActiveFieldDescription = (value) => {
  if (!activeField.value || activeField.value?.description === value) return

  activeField.value.description = value
  updateColMeta(activeField.value)
}

onMounted(async () => {
  if (imageCropperData.value.src) {
    URL.revokeObjectURL(imageCropperData.value.imageConfig.src)
  }

  preFillFormSearchParams.value = ''

  isLoadingFormView.value = true

  await Promise.all([loadFormView(), loadReleatedMetas(), loadAllviewFilters()])

  setFormData()

  isLoadingFormView.value = false
})

watch(submitted, (v) => {
  if (v && formViewData.value?.show_blank_form) {
    secondsRemain.value = 5
    const intvl = setInterval(() => {
      if (--secondsRemain.value < 0) {
        submitted.value = false
        clearForm()
        clearInterval(intvl)
      }
    }, 1000)
  }
})

watch(view, (nextView, oldView) => {
  if (nextView?.type === ViewTypes.FORM && nextView?.id !== oldView?.id) {
    reloadEventHook.trigger()
  }
})

watch(
  [formState, state],
  () => {
    for (const virtualField in state.value) {
      formState.value[virtualField] = state.value[virtualField]
    }
    updatePreFillFormSearchParams()

    // Conditional field visibility recomputes once (debounced) per value change.
    checkFieldVisibilityDebounced()

    // Validation is handled sectionally by the form's own model
    // watcher (debounced via the useForm `debounce` option) — it diffs the model
    // and validates only the changed field. We intentionally don't validate the
    // whole form here: that was redundant with the form's auto-validation and
    // re-rendered every touched field's error state on each keystroke, forcing a
    // full-form reflow. Submit still runs an explicit awaited validate().
  },
  {
    deep: true,
  },
)

watch(activeField, (newValue, oldValue) => {
  if (newValue && !isSidebarVisible.value) {
    isSidebarVisible.value = true
  }
  if (newValue && autoScrollFormField.value) {
    nextTick(() => {
      handleAutoScrollFormField(newValue.title, false)
    })
  } else if (oldValue) {
    nextTick(() => {
      handleAutoScrollFormField(oldValue.title, true)
    })
  }

  autoScrollFormField.value = false

  dropdownStates.value = {
    ...dropdownStates.value,
    showColumnMenu: false,
    showEditColumn: false,
  }
})

watch(focusLabel, () => {
  if (activeField.value && focusLabel.value) {
    nextTick(() => {
      focusLabel.value?.focus()
    })
  }
})

watch(isLocked, (newValue) => {
  if (newValue) {
    activeRow.value = ''
  }

  clearForm()
})

useEventListener(
  document,
  'keydown',
  (e: KeyboardEvent) => {
    const cmdOrCtrl = isMac() ? e.metaKey : e.ctrlKey

    switch (e.key?.toLowerCase()) {
      case 's':
        if (
          cmdOrCtrl &&
          !(
            ['input', 'textarea'].includes((e.target as any).nodeName.toLowerCase()) ||
            (e.target as any)?.getAttribute('contenteditable')
          )
        ) {
          e.preventDefault()
          updateView()
        }
        break
    }
  },
  true,
)

useEventListener(
  document,
  'mousedown',
  (e: MouseEvent) => {
    if (
      (draggableRef.value?.targetDomElement && draggableRef.value?.targetDomElement.contains(e.target)) ||
      (e.target as HTMLElement)?.closest(
        // `[data-testid="nc-form-fields"]` (a preview field cell, both grid + single-column
        // layouts) and `[class*="nc-form-field-item-"]` (a sidebar field-list row) are field
        // selections — the field's own click handler will switch `activeRow`. Deselecting here
        // first would set `activeRow = ''`, unmounting the config panel + its rich-text editor,
        // which then remount on the click — destroying/recreating the ProseMirror editor on
        // every field switch (the dominant ~400ms field-switch cost).
        '.nc-form-right-panel, [data-testid="nc-form-fields"], [class*="nc-form-field-item-"], [class*="dropdown"], .nc-form-rich-text-field, .ant-modal, .ant-modal-wrap, .nc-share-base-button, .nc-form-right-sidebar-content-resizable-wrapper .splitpanes__splitter, .nc-sidebar-toggle-btn, .nc-form-field-hide',
      )
    ) {
      return
    }

    activeRow.value = ''
  },
  true,
)

const handleOnClick = (e: MouseEvent) => {
  if (isSidebarVisible.value) return

  const target = e.target as HTMLElement
  const parentPreview = target.closest('.nc-form-preview')

  const isChildOfPreview = parentPreview && target !== parentPreview

  if (isChildOfPreview) {
    isSidebarVisible.value = true
  }
}
// Another client edited this form. The field being edited here keeps its local
// values, and a layout mid-drag isn't reloaded under the pointer.
const isFormBusy = computed(() => !!activeRow.value || drag.value || gridUpdatePending.value)

let isPeerReloadPending = false

function peerFormReload() {
  if (isFormBusy.value) isPeerReloadPending = true
  else reloadEventHook.trigger()
}

watch(isFormBusy, (busy) => {
  if (busy || !isPeerReloadPending) return
  isPeerReloadPending = false
  reloadEventHook.trigger()
})

const formColumnEventListener = (evt: string, payload: Record<string, any> | undefined) => {
  if (payload?.fk_view_id !== view.value?.id) return

  if (evt === 'view_column_refresh') {
    peerFormReload()
    return
  }
  if (evt !== 'view_column_update' || !payload?.fk_column_id) return

  const col = localColumns.value.find((c) => c.fk_column_id === payload.fk_column_id)
  if (!col || col.id === activeRow.value || drag.value) return

  const columnMeta = columns.value.find((c) => c.id === payload.fk_column_id)?.meta
  Object.assign(col, {
    label: payload.label,
    description: payload.description,
    required: !!payload.required,
    show: payload.show,
    order: payload.order,
    row_id: payload.row_id,
    meta: { ...parseProp(col.meta), ...parseProp(payload.meta), ...parseProp(columnMeta) },
  })
  localColumns.value = [...localColumns.value].sort((a, b) => a.order - b.order)
  checkFieldVisibilityDebounced()
}

$eventBus.realtimeViewMetaEventBus.on(formColumnEventListener)
onBeforeUnmount(() => $eventBus.realtimeViewMetaEventBus.off(formColumnEventListener))

const { message: templatedMessage } = useTemplatedMessage(
  computed(() => formViewData?.value?.success_msg),
  computed(() => formState.value),
  localColumns,
  meta,
)

useFormCommands({
  activeField,
  activeColumn,
  isEditable,
  isLocked,
  isSidebarVisible,
  canHide: (field) => !shouldSkipColumn(field),
  saveField: updateColMeta,
  hideField: (field) => showOrHideColumn(field, false, false),
  setAllFields: handleAddOrRemoveAllColumns,
})
</script>

<template>
  <div class="h-full relative">
    <template v-if="isMobileMode">
      <SmartsheetMobileUnsupported :message="$t('msg.formViewNotSupportedOnMobile')" :form-url="sharedFormUrl" />
    </template>
    <template v-else>
      <div
        v-if="submitted"
        class="h-full p-6 overflow-auto nc-scrollbar-thin"
        :style="{ background: formBackground }"
        data-testid="nc-form-wrapper-submit"
      >
        <div class="max-w-[max(33%,688px)] mx-auto">
          <GeneralFormBanner
            v-if="!parseProp(formViewData?.meta).hide_banner"
            :banner-image-url="formViewData?.banner_image_url"
          />

          <div
            class="transition-all duration-300 ease-in relative my-6 bg-nc-bg-default rounded-3xl border-1 border-nc-border-gray-medium px-4 py-8 lg:p-12 md:p-8"
          >
            <div v-if="formViewData" class="items-center justify-center text-left mt-2">
              <div>
                <h1 class="text-2xl font-bold text-nc-content-gray-emphasis mb-4">
                  {{ formViewData.heading }}
                </h1>

                <div v-if="formViewData.subheading?.trim()">
                  <CellRichText
                    :value="formViewData.subheading"
                    class="font-medium text-base text-nc-content-gray-muted !h-auto mb-4 -ml-1"
                    is-form-field
                    read-only
                    sync-value-change
                  />
                </div>
              </div>

              <div class="flex justify-center">
                <div class="w-full">
                  <NcInlineAlert class="nc-form-success-msg !my-4 !py-4 text-left !rounded-lg" type="success">
                    <template #message>
                      <CellRichText
                        v-if="templatedMessage"
                        :value="templatedMessage"
                        class="!h-auto -ml-1"
                        is-form-field
                        read-only
                        sync-value-change
                      />
                      <span v-else> {{ $t('msg.successfullySubmittedFormData') }} </span>
                    </template>
                  </NcInlineAlert>

                  <div class="mt-16 w-full flex justify-between items-center gap-3">
                    <div v-if="formViewData.show_blank_form" class="text-nc-content-gray-disabled">
                      {{
                        $t('msg.newFormWillBeLoaded', {
                          seconds: secondsRemain,
                        })
                      }}
                    </div>

                    <div v-if="formViewData.submit_another_form || !isPublic" class="flex-1 flex justify-end">
                      <NcButton
                        type="primary"
                        size="small"
                        @click="
                          () => {
                            submitted = false
                            clearForm()
                          }
                        "
                      >
                        {{ $t('activity.submitAnotherForm') }}
                      </NcButton>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-else class="nc-form-wrapper h-full w-full flex relative" data-testid="nc-form-wrapper">
        <div v-if="isLoadingFormView" class="flex-1 flex items-center justify-center text-center h-full">
          <div>
            <GeneralLoader size="xlarge" />
            <div class="mt-2">
              {{ $t('general.loading') }}
            </div>
          </div>
        </div>
        <template v-else-if="formViewData">
          <SmartsheetFormLayout :is-sidebar-visible="isSidebarVisible">
            <template #preview>
              <div
                class="nc-form-preview-scroller w-full h-full overflow-auto nc-scrollbar-thin p-6"
                :style="{ background: formBackground }"
              >
                <Transition
                  enter-active-class="transition-opacity delay-300 duration-300"
                  enter-from-class="opacity-0"
                  enter-to-class="opacity-100"
                  leave-active-class="transition-opacity duration-0"
                  leave-from-class="opacity-0"
                  leave-to-class="opacity-0"
                >
                  <div v-show="!isSidebarVisible" class="absolute top-4 right-4 rtl:left-4 rtl:right-auto z-499">
                    <NcTooltip placement="topRight" class="nc-sidebar-toggle-btn">
                      <template #title> {{ $t('activity.toggleSidebar') }}</template>
                      <NcButton
                        :aria-label="$t('activity.toggleSidebar')"
                        icon-only
                        size="small"
                        type="secondary"
                        @click.stop="isSidebarVisible = true"
                      >
                        <template #icon>
                          <GeneralIcon icon="sidebar" class="w-4 h-4" />
                        </template>
                      </NcButton>
                    </NcTooltip>
                  </div>
                </Transition>
                <div class="nc-form-preview min-w-0 md:min-w-[616px] overflow-x-auto nc-scrollbar-thin" @click="handleOnClick">
                  <div v-if="!isAllowedToAddRecord" class="mb-6">
                    <NcAlert
                      type="warning"
                      show-icon
                      background
                      class="mt-6 max-w-[max(33%,688px)] mx-auto"
                      :message="$t('objects.permissions.formCannotAcceptSubmissions')"
                      :description="$t('objects.permissions.formCannotAcceptSubmissionsDescription')"
                    />
                  </div>

                  <GeneralImageCropper
                    v-if="isEditable"
                    v-model:show-cropper="showCropper"
                    :image-config="imageCropperData.imageConfig"
                    :cropper-config="imageCropperData.cropperConfig"
                    :upload-config="imageCropperData.uploadConfig"
                    @submit="handleOnUploadImage"
                  ></GeneralImageCropper>
                  <!-- cover image -->
                  <div v-if="!parseProp(formViewData?.meta).hide_banner" class="group relative max-w-[max(33%,688px)] mx-auto">
                    <GeneralFormBanner
                      :key="formViewData.banner_image_url?.path"
                      :banner-image-url="formViewData.banner_image_url"
                    />
                    <div class="absolute bottom-0 right-0 hidden group-hover:block">
                      <div class="flex items-center space-x-1 m-2">
                        <NcTooltip :disabled="showEEFeatures || isLocked">
                          <template #title>
                            <div class="text-center">
                              {{ $t('msg.info.thisFeatureIsOnlyAvailableInEnterpriseEdition') }}
                            </div>
                          </template>
                          <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_FORM_CUSTOM_LOGO">
                            <template #default="{ click }">
                              <NcButton
                                type="secondary"
                                size="small"
                                class="nc-form-upload-banner-btn"
                                data-testid="nc-form-upload-banner-btn"
                                :disabled="!isEeUI || isLocked || !showEEFeatures"
                                @click.stop="click(PlanFeatureTypes.FEATURE_FORM_CUSTOM_LOGO, () => openUploadImage(true))"
                              >
                                <div class="flex gap-2 items-center">
                                  <component :is="iconMap.upload" class="w-4 h-4" />
                                  <span>
                                    {{ formViewData.banner_image_url ? $t('general.replace') : $t('general.upload') }}
                                    {{ $t('general.banner') }}
                                  </span>
                                  <PaymentUpgradeBadge
                                    v-if="!isLocked && showEEFeatures"
                                    :feature="PlanFeatureTypes.FEATURE_FORM_CUSTOM_LOGO"
                                    :content="
                                      $t('upgrade.upgradeToAddCustomBannerSubtitle', {
                                        plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_FORM_CUSTOM_LOGO),
                                      })
                                    "
                                  />
                                </div>
                              </NcButton>
                            </template>
                          </PaymentUpgradeBadgeProvider>
                        </NcTooltip>
                        <NcTooltip v-if="isEeUI && formViewData.banner_image_url" :disabled="isLocked">
                          <template #title> {{ $t('general.delete') }} {{ toMidSentence($t('general.banner')) }} </template>
                          <NcButton
                            type="secondary"
                            size="small"
                            class="nc-form-delete-banner-btn"
                            data-testid="nc-form-delete-banner-btn"
                            :disabled="isLocked"
                            @click.stop="
                              () => {
                                if (isEditable) {
                                  formViewData!.banner_image_url = null
                                  updateView()
                                }
                              }
                            "
                          >
                            <div class="flex gap-2 items-center">
                              <component :is="iconMap.delete" class="w-4 h-4" />
                            </div>
                          </NcButton>
                        </NcTooltip>
                      </div>
                    </div>
                  </div>
                  <SmartsheetFormSchedulingAlert
                    v-if="isEeUI"
                    :starts-at="formViewData?.starts_at"
                    :expires-at="formViewData?.expires_at"
                    class="mt-6 max-w-[max(33%,688px)] mx-auto"
                  />
                  <NcAlert
                    v-if="blockAddNewRecord"
                    type="warning"
                    show-icon
                    background
                    class="mt-6 max-w-[max(33%,688px)] mx-auto"
                    :message="$t('upgrade.updateToAddRecordFormView')"
                    :description="
                      $t('upgrade.updateToAddRecordFormViewSubtitle', {
                        activePlan: getPlanTitle(activePlan?.title),
                      })
                    "
                  >
                    <template #action>
                      <NcButton
                        class="nc-upgrade-plan-btn"
                        type="primary"
                        size="small"
                        @click.stop="navigateToPricing({ limitOrFeature: PlanLimitTypes.LIMIT_RECORD_PER_WORKSPACE })"
                      >
                        {{ isWsOwner ? $t('labels.upgradePlan') : $t('general.requestUpgrade') }}
                      </NcButton>
                    </template>
                  </NcAlert>
                  <NcCard
                    class="!py-8 lg:!py-12 !border-nc-border-gray-medium !rounded-3xl !mt-6 !max-w-[max(33%,688px)] !mx-auto"
                    :body-style="{
                      margin: '0 auto',
                      padding: '0px !important',
                    }"
                  >
                    <NcForm :model="formState" class="nc-form" no-style>
                      <!-- form header -->
                      <div class="flex flex-col px-4 lg:px-6">
                        <!-- Form logo  -->
                        <div class="mb-4">
                          <div
                            class="nc-form-logo-wrapper mx-6 group relative h-[56px] overflow-hidden inline-flex items-center"
                            :class="
                              formViewData.logo_url
                                ? 'max-w-[189px] hover:w-full hover:bg-nc-bg-gray-light hover:rounded-xl '
                                : 'bg-nc-bg-gray-light  rounded-xl'
                            "
                            style="transition: all 0.3s ease-in"
                          >
                            <CellAttachmentPreviewImage
                              v-if="formViewData.logo_url"
                              :key="formViewData.logo_url?.path"
                              :srcs="getFormLogoSrc"
                              class="flex-none nc-form-logo !object-contain object-left max-h-full max-w-full !m-0"
                              :is-cell-preview="false"
                            />
                            <div
                              class="items-center space-x-1 flex-nowrap m-3"
                              :class="formViewData.logo_url ? 'hidden absolute top-0 left-0 group-hover:flex' : 'flex'"
                            >
                              <NcTooltip :disabled="showEEFeatures || isLocked">
                                <template #title>
                                  <div class="text-center">
                                    {{ $t('msg.info.thisFeatureIsOnlyAvailableInEnterpriseEdition') }}
                                  </div>
                                </template>
                                <PaymentUpgradeBadgeProvider
                                  v-if="isEditable"
                                  :feature="PlanFeatureTypes.FEATURE_FORM_CUSTOM_LOGO"
                                >
                                  <template #default="{ click }">
                                    <NcButton
                                      type="secondary"
                                      size="small"
                                      class="nc-form-upload-logo-btn group"
                                      data-testid="nc-form-upload-log-btn"
                                      :disabled="!isEeUI || isLocked || !showEEFeatures"
                                      @click.stop="click(PlanFeatureTypes.FEATURE_FORM_CUSTOM_LOGO, () => openUploadImage(false))"
                                    >
                                      <div class="flex gap-2 items-center">
                                        <component :is="iconMap.upload" class="w-4 h-4" />
                                        <span>
                                          {{ formViewData.logo_url ? $t('general.replace') : $t('general.upload') }}
                                          {{ $t('general.logo') }}</span
                                        >
                                        <PaymentUpgradeBadge
                                          v-if="!isLocked && showEEFeatures"
                                          :feature="PlanFeatureTypes.FEATURE_FORM_CUSTOM_LOGO"
                                          :content="
                                            $t('upgrade.upgradeToAddCustomLogoSubtitle', {
                                              plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_FORM_CUSTOM_LOGO),
                                            })
                                          "
                                          class="-my-1"
                                        />
                                      </div>
                                    </NcButton>
                                  </template>
                                </PaymentUpgradeBadgeProvider>
                              </NcTooltip>
                              <NcTooltip v-if="isEeUI && formViewData.logo_url" :disabled="isLocked">
                                <template #title> {{ $t('general.delete') }} {{ toMidSentence($t('general.logo')) }} </template>
                                <NcButton
                                  type="secondary"
                                  size="small"
                                  class="nc-form-delete-logo-btn"
                                  data-testid="nc-form-delete-logo-btn"
                                  :disabled="isLocked"
                                  @click.stop="
                                    () => {
                                      if (isEditable) {
                                        formViewData!.logo_url = null
                                        updateView()
                                      }
                                  }"
                                >
                                  <div class="flex gap-2 items-center">
                                    <component :is="iconMap.delete" class="w-4 h-4" />
                                  </div>
                                </NcButton>
                              </NcTooltip>
                            </div>
                          </div>
                        </div>

                        <!-- form title -->
                        <div
                          class="border-transparent px-4 lg:px-6"
                          :class="[
                            {
                              'overflow-hidden border-2 cursor-pointer mb-1 py-4 lg:py-6 focus-within:bg-nc-bg-gray-extralight':
                                isEditable,
                            },
                            isEditable && (blockFormGridLayout ? 'rounded-2xl' : 'rounded-xl'),
                            {
                              'mb-4 py-0 lg:py-0': !isEditable,
                            },
                            {
                              'hover:bg-nc-bg-gray-extralight': activeRow !== FormTextField.heading && isEditable,
                            },
                            {
                              'bg-nc-bg-gray-extralight': activeRow === FormTextField.heading && isEditable,
                            },
                            {
                              'hover:!bg-nc-bg-default !ring-0 !cursor-auto': isLocked,
                            },
                          ]"
                          @click.stop="onFormItemClick({ id: FormTextField.heading })"
                        >
                          <NcFormItem v-if="isEditable" class="!my-0">
                            <NcAutoSizeTextarea
                              v-model:model-value="formViewData.heading"
                              class="nc-form-focus-element !p-0 !m-0 w-full !font-bold !text-2xl !bg-transparent !text-nc-content-gray-emphasis"
                              :placeholder="$t('title.formTitle')"
                              :bordered="false"
                              :data-testid="FormTextField.heading"
                              :data-title="FormTextField.heading"
                              @input="updateView"
                              @focus="activeRow = FormTextField.heading"
                              @blur="activeRow = ''"
                            />
                          </NcFormItem>

                          <div v-else class="font-bold text-2xl text-nc-content-gray-emphasis">
                            {{ formViewData.heading }}
                          </div>
                        </div>

                        <!-- form description  -->
                        <div
                          class="border-transparent px-4 lg:px-6 empty:hidden"
                          :class="[
                            {
                              'border-2 cursor-pointer mb-1 py-4 lg:py-6 focus-within:bg-nc-bg-gray-extralight': isEditable,
                            },
                            isEditable && (blockFormGridLayout ? 'rounded-2xl' : 'rounded-xl'),
                            {
                              'mb-4 py-0 lg:py-0': !isEditable,
                            },
                            {
                              'hover:bg-nc-bg-gray-extralight': activeRow !== FormTextField.subheading && isEditable,
                            },
                            {
                              'bg-nc-bg-gray-extralight': activeRow === FormTextField.subheading && isEditable,
                            },
                            {
                              'hover:!bg-nc-bg-default !ring-0 !cursor-auto': isLocked,
                            },
                          ]"
                          @click.stop="onFormItemClick({ id: FormTextField.subheading })"
                        >
                          <LazyCellRichText
                            v-if="isEditable && !isLocked"
                            v-model:value="formViewData.subheading"
                            :placeholder="$t('msg.info.formDesc')"
                            class="nc-form-description nc-form-focus-element font-medium text-base !text-nc-content-gray-muted -ml-1"
                            is-form-field
                            :autofocus="activeRow === FormTextField.subheading"
                            :data-testid="FormTextField.subheading"
                            :data-title="FormTextField.subheading"
                            hide-mention
                            @update:value="updateView"
                            @focus="activeRow = FormTextField.subheading"
                            @blur="activeRow = ''"
                          />
                          <LazyCellRichText
                            v-else-if="formViewData.subheading"
                            :value="formViewData.subheading"
                            class="font-medium text-base !text-nc-content-gray-muted -ml-1"
                            is-form-field
                            read-only
                            sync-value-change
                          />
                        </div>
                      </div>

                      <!-- Signed-in user indicator in form preview -->
                      <div
                        v-if="isEeUI && parseProp(formViewData?.meta)?.require_signin && user?.email"
                        class="px-4 lg:px-6"
                        data-testid="nc-form-preview-signin-banner"
                      >
                        <SharedViewSignedInUserBanner
                          preview
                          :email="user.email"
                          :display-name="user.display_name"
                          :user-meta="user.meta"
                        />
                      </div>

                      <!-- EE: multi-column grid layout (gated by plan feature) -->
                      <div v-if="!blockFormGridLayout" class="h-full px-4 lg:px-6 nc-form-rows">
                        <template v-for="formRow in rowsWithKey" :key="formRow._key">
                          <!--
                            Inter-row drop zone: lets the user extract a field
                            from a row and drop it as a new solo row at this
                            position. Without it the only way to make a solo
                            row is to drop at the very end.
                          -->
                          <Draggable
                            v-if="isEditable && !isLocked"
                            :model-value="[]"
                            item-key="id"
                            group="form-inputs"
                            class="nc-form-row-gap min-h-0"
                            :move="onFieldMoveToNewRowCallback"
                            @change="onFieldMoveToNewRow($event, formRow._key)"
                          >
                            <template #item>
                              <div />
                            </template>
                          </Draggable>
                          <div
                            v-observe-row
                            :data-row-key="formRow._key"
                            class="nc-form-row flex items-stretch gap-1 min-w-0"
                            :style="isRowRendered(formRow) ? undefined : { minHeight: `${rowPlaceholderHeightPx(formRow)}px` }"
                          >
                            <Draggable
                              v-if="isRowRendered(formRow)"
                              :model-value="formRow.fields"
                              item-key="id"
                              draggable=".item"
                              handle=".nc-form-field-drag-handler"
                              group="form-inputs"
                              ghost-class="nc-form-field-ghost"
                              class="flex items-stretch gap-1 flex-1 min-w-0 nc-form-row-fields"
                              :move="(ev: any) => onFieldMoveCallback(ev, formRow.fields)"
                              :disabled="isLocked || !isEditable || gridUpdatePending"
                              @start="drag = true"
                              @end="drag = false"
                              @change="onFieldMove($event, formRow._key)"
                            >
                              <template #item="{ element }">
                                <SmartsheetFormGridField
                                  v-if="!isLocked || (isLocked && element?.visible)"
                                  :key="element.id"
                                  :field="element"
                                  :is-editable="isEditable"
                                  :is-locked="isLocked"
                                  @activate="onFormItemClick(element)"
                                  @hide="showOrHideColumn(element, false, false)"
                                  @update-meta="updateColMeta(element)"
                                />
                              </template>
                            </Draggable>
                          </div>
                        </template>

                        <div
                          v-if="!visibleColumns.length && isEditable"
                          class="mt-4 border-dashed border-2 border-nc-border-gray-extradark py-3 text-nc-content-gray-disabled text-center"
                        >
                          {{ $t('title.selectFieldsFromRightPannelToAddHere') }}
                        </div>
                        <div v-if="isEditable && !isLocked && visibleColumns.length" class="relative mt-2">
                          <Draggable
                            :model-value="[]"
                            item-key="id"
                            group="form-inputs"
                            class="nc-form-new-row-zone relative min-h-8 rounded-md border border-dashed border-nc-border-gray-medium"
                            :move="onFieldMoveToNewRowCallback"
                            @change="onFieldMoveToNewRow($event)"
                          >
                            <template #item>
                              <div />
                            </template>
                            <template #footer>
                              <span
                                class="nc-form-new-row-caption pointer-events-none text-nc-content-gray-muted absolute inset-0 flex items-center justify-center text-xs"
                              >
                                {{ $t('title.dropHereToStartNewRow') }}
                              </span>
                            </template>
                          </Draggable>
                        </div>
                      </div>

                      <!-- CE: single-column stacked layout -->
                      <Draggable
                        v-else
                        ref="draggableRef"
                        v-bind="getDraggableAutoScrollOptions({ scrollSensitivity: 100 })"
                        :model-value="visibleColumns"
                        item-key="fk_column_id"
                        draggable=".item"
                        handle=".nc-form-field-drag-handler"
                        group="form-inputs"
                        ghost-class="nc-form-field-ghost"
                        class="h-full px-4 lg:px-6"
                        :move="onMoveCallback"
                        :disabled="isLocked || !isEditable"
                        @change="onMove($event, true)"
                      >
                        <template #item="{ element }">
                          <div
                            v-if="!isLocked || (isLocked && element?.visible)"
                            :key="element.id"
                            class="nc-editable nc-form-focus-element item relative bg-nc-bg-default p-4 lg:p-6"
                            :class="[
                              `nc-form-drag-${toSafeClassName(element.title)}`,
                              {
                                'rounded-2xl border-2 my-1': isEditable,
                              },
                              {
                                'border-transparent my-0': !isEditable,
                              },
                              {
                                'nc-form-field-drag-handler border-transparent hover:bg-nc-bg-gray-extralight cursor-pointer':
                                  activeRow !== element.id && isEditable,
                              },

                              {
                                'border-nc-border-brand': activeRow === element.id,
                              },
                              {
                                'hover:!bg-nc-bg-default !ring-0 !cursor-auto': isLocked,
                              },
                            ]"
                            :data-title="element.title"
                            data-testid="nc-form-fields"
                            @click.stop="onFormItemClick(element)"
                          >
                            <template v-if="activeRow === element.id">
                              <div class="absolute -left-3 top-6">
                                <NcButton
                                  type="primary"
                                  size="small"
                                  class="nc-form-field-drag-handler !cursor-move !p-1 !min-w-6 !h-auto !rounded"
                                >
                                  <component
                                    :is="iconMap.drag"
                                    class="nc-form-field-drag-handler flex-none !h-4 !w-4 text-white font-bold"
                                  />
                                </NcButton>
                              </div>
                              <div class="absolute right-1 rtl:right-auto rtl:left-1 top-1">
                                <NcTooltip
                                  :title="
                                    isRequired(element, element.required)
                                      ? $t('tooltip.youCantRemoveARequiredField')
                                      : $t('tooltip.removeFromForm')
                                  "
                                >
                                  <NcButton
                                    type="link"
                                    size="xsmall"
                                    class="nc-form-field-hide !bg-transparent !h-6 !w-6"
                                    :class="{
                                      '!text-nc-content-gray-muted hover:!text-nc-content-brand': !isRequired(
                                        element,
                                        element.required,
                                      ),
                                    }"
                                    icon-only
                                    :disabled="isRequired(element, element.required)"
                                    @click="showOrHideColumn(element, false, false)"
                                  >
                                    <template #icon>
                                      <GeneralIcon icon="close" class="!w-4 !h-4" />
                                    </template>
                                  </NcButton>
                                </NcTooltip>
                              </div>
                            </template>
                            <div class="flex items-center gap-3">
                              <NcTooltip
                                v-if="allViewFilters[element.fk_column_id]?.length && !isLocked"
                                class="relative h-3.5 w-3.5 flex cursor-pointer"
                                placement="topLeft"
                              >
                                <template #title> {{ $t('tooltip.conditionallyVisibleField') }} </template>
                                <Transition name="icon-fade" :duration="500">
                                  <GeneralIcon
                                    v-if="element?.visible"
                                    icon="eye"
                                    class="nc-field-visibility-icon nc-field-visible w-3.5 h-3.5 flex-none text-nc-content-gray-muted"
                                  />
                                  <GeneralIcon
                                    v-else
                                    icon="eyeSlash"
                                    class="nc-field-visibility-icon w-3.5 h-3.5 flex-none text-nc-content-gray-muted"
                                  />
                                </Transition>
                              </NcTooltip>
                              <div class="text-sm font-semibold text-nc-content-gray">
                                <span data-testid="nc-form-input-label">
                                  {{ element.label || element.title }}
                                </span>
                                <span
                                  v-if="isRequired(element, element.required)"
                                  class="text-nc-content-red-medium text-base leading-[18px]"
                                >
                                  &nbsp;*
                                </span>
                              </div>
                            </div>

                            <LazyCellRichText
                              v-if="element.description"
                              :value="element.description"
                              is-form-field
                              read-only
                              sync-value-change
                              class="nc-form-help-text text-nc-content-gray-muted text-sm mt-2 -ml-1"
                              data-testid="nc-form-help-text"
                              @update:value="updateColMeta(element)"
                            />

                            <SmartsheetFormFieldBody :field="element" />
                          </div>
                        </template>

                        <template #footer>
                          <div
                            v-if="!visibleColumns.length && isEditable"
                            class="mt-4 border-dashed border-2 border-nc-border-gray-extradark py-3 text-nc-content-gray-disabled text-center"
                          >
                            {{ $t('title.selectFieldsFromRightPannelToAddHere') }}
                          </div>
                        </template>
                      </Draggable>

                      <div class="flex justify-between items-center mt-6 !px-8 lg:!px-12">
                        <div></div>

                        <NcButton
                          type="primary"
                          size="small"
                          :disabled="disableFormSubmit"
                          :loading="isFormSubmitting"
                          class="nc-form-submit nc-form-focus-element"
                          data-testid="nc-form-submit"
                          data-title="nc-form-submit"
                          @click.stop="submitForm"
                        >
                          {{
                            parseProp(formViewData?.meta)?.custom_submit_enabled
                              ? parseProp(formViewData?.meta)?.submit_button_label || $t('general.submit')
                              : $t('general.submit')
                          }}
                        </NcButton>
                      </div>
                    </NcForm>

                    <div v-if="!parseProp(formViewData?.meta).hide_branding" class="px-8 lg:px-12">
                      <NcDivider class="!my-8" />
                      <!-- NocoDB Branding  -->
                      <div class="inline-block">
                        <GeneralFormBranding @click.stop />
                      </div>
                    </div>
                  </NcCard>
                </div>
              </div>
            </template>
            <template #sidebar>
              <!-- Right Panel -->
              <div
                class="nc-form-right-panel h-full flex-grow max-w-full"
                :class="{
                  'overflow-y-auto nc-scrollbar-thin': activeField,
                  'relative': isLocked,
                }"
              >
                <!-- Form Field settings -->
                <div v-if="activeField && activeColumn" class="nc-form-field-right-panel">
                  <!-- Field header -->
                  <div class="px-4 pt-4 pb-2 flex items-center border-b border-nc-border-gray-medium font-medium">
                    <div
                      class="text-nc-content-gray-subtle2 font-medium cursor-pointer select-none hover:underline"
                      @click="activeRow = ''"
                    >
                      {{ $t('objects.viewType.form') }}
                    </div>
                    <div class="px-1.75 text-nc-content-gray-muted text-xl font-normal">/</div>

                    <div class="flex items-center py-1.5">
                      <SmartsheetHeaderIcon :column="activeField" class="text-nc-content-gray" />
                    </div>

                    <NcTooltip class="truncate flex-1 text-sm font-semibold pr-1" show-on-truncate-only>
                      <template #title>
                        <div class="text-center">
                          {{ activeField.title }}
                        </div>
                      </template>

                      <span data-testid="nc-form-input-label text-nc-content-gray">
                        {{ activeField.title }}
                      </span>
                    </NcTooltip>

                    <div class="flex items-center space-x-2">
                      <NcDropdown
                        v-model:visible="dropdownStates.showEditColumn"
                        bare
                        :trigger="['click']"
                        overlay-class-name="nc-dropdown-form-edit-column rounded-xl"
                        :disabled="!isUIAllowed('fieldEdit') || isLocked"
                        @visible-change="onVisibilityChange('showEditColumn')"
                      >
                        <NcButton type="secondary" size="small" class="nc-form-add-field" data-testid="nc-form-add-field">
                          {{ $t('general.edit') }} {{ toMidSentence($t('objects.field')) }}
                        </NcButton>
                        <template #overlay>
                          <div class="nc-edit-or-add-provider-wrapper">
                            <LazySmartsheetColumnEditOrAddProvider
                              v-if="dropdownStates.showEditColumn"
                              ref="editOrAddProviderRef"
                              :column="activeColumn"
                              @submit="editColumnCallback"
                              @cancel="dropdownStates.showEditColumn = false"
                              @click.stop
                              @keydown.stop
                            />
                          </div>
                        </template>
                      </NcDropdown>
                      <SmartsheetFormFieldMenu
                        v-model:is-open="dropdownStates.showColumnMenu"
                        :column="activeColumn"
                        :form-column="activeField"
                        :is-required="isRequired(activeField, activeField.required)"
                        :on-delete="
                          () => {
                            deleteColumnCallback()
                          }
                        "
                        @hide-field="showOrHideColumn(activeField, false, false)"
                      />
                      <NcTooltip placement="topRight" class="nc-sidebar-toggle-btn">
                        <template #title> {{ $t('activity.toggleSidebar') }}</template>
                        <NcButton
                          :aria-label="$t('activity.toggleSidebar')"
                          icon-only
                          size="small"
                          type="secondary"
                          @click.stop="isSidebarVisible = !isSidebarVisible"
                        >
                          <template #icon>
                            <GeneralIcon icon="sidebar" class="w-4 h-4" />
                          </template>
                        </NcButton>
                      </NcTooltip>
                    </div>
                  </div>
                  <!-- Field text -->
                  <div class="nc-form-field-text p-4 flex flex-col gap-4 border-b border-nc-border-gray-medium">
                    <div class="text-sm font-bold text-nc-content-gray">
                      {{ $t('objects.field') }} {{ $t('general.text').toLowerCase() }}
                    </div>

                    <NcAutoSizeTextarea
                      ref="focusLabel"
                      :model-value="activeFieldLabel"
                      :rows="1"
                      :hide-scrollbar="false"
                      class="form-meta-input nc-form-input-label !max-h-[7.5rem] nc-scrollbar-thin hover:border-nc-brand-400"
                      data-testid="nc-form-input-label"
                      :placeholder="$t('msg.info.formInput')"
                      @focus="onFocusActiveFieldLabel"
                      @blur="isFocusedFieldLabel = false"
                      @keydown.enter.prevent
                      @input="updateFieldTitle($event.target.value)"
                      @change="updateColMeta(activeField)"
                    />

                    <!--
                      Stable key + sync-value-change so this editor PERSISTS across field
                      switches instead of being torn down and recreated each time. Building a
                      Tiptap/ProseMirror EditorView (createView + createNodeViews + DOMObserver)
                      was ~200ms per switch and the dominant cause of the field-switch lag. Now
                      switching a field just pushes the new description into the existing editor;
                      sync-value-change skips while focused so the caret never jumps mid-edit.
                    -->
                    <LazyCellRichText
                      key="nc-form-help-text-editor"
                      :value="activeField.description"
                      :placeholder="$t('msg.info.formHelpText')"
                      class="form-meta-input nc-form-input-help-text"
                      is-form-field
                      sync-value-change
                      :hidden-bubble-menu-options="hiddenBubbleMenuOptions"
                      hide-mention
                      data-testid="nc-form-input-help-text"
                      @update:value="updateActiveFieldDescription"
                    />
                  </div>
                  <LazySmartsheetFormFieldSettings v-if="activeField"></LazySmartsheetFormFieldSettings>
                </div>

                <!-- Form Settings -->
                <template v-else>
                  <Splitpanes v-if="formViewData" horizontal class="nc-form-settings w-full nc-form-right-splitpane">
                    <Pane min-size="30" size="50" class="nc-form-right-splitpane-item p-4 flex flex-col space-y-4 !min-h-[200px]">
                      <div class="flex flex-wrap justify-between items-center gap-2">
                        <div class="text-sm font-bold text-nc-content-gray">
                          {{ $t('objects.viewType.form') }} {{ $t('objects.fields') }}
                        </div>

                        <div class="flex items-center gap-2">
                          <NcDropdown
                            v-if="isUIAllowed('fieldAdd')"
                            v-model:visible="dropdownStates.showAddColumn"
                            bare
                            :trigger="['click']"
                            :disabled="isLocked"
                            overlay-class-name="nc-dropdown-form-add-column rounded-xl"
                            @visible-change="onVisibilityChange('showAddColumn')"
                          >
                            <NcButton type="secondary" size="small" class="nc-form-add-field" data-testid="nc-form-add-field">
                              <div class="flex gap-2 items-center">
                                <component :is="iconMap.plus" class="w-4 h-4" />
                                <span> {{ $t('activity.addFieldFromFormView') }} </span>
                              </div>
                            </NcButton>

                            <template #overlay>
                              <div class="nc-edit-or-add-provider-wrapper">
                                <LazySmartsheetColumnEditOrAddProvider
                                  v-if="dropdownStates.showAddColumn"
                                  ref="editOrAddProviderRef"
                                  @submit="addColumnCallback"
                                  @cancel="dropdownStates.showAddColumn = false"
                                  @click.stop
                                  @keydown.stop
                                />
                              </div>
                            </template>
                          </NcDropdown>
                          <NcTooltip placement="topRight" class="nc-sidebar-toggle-btn">
                            <template #title> {{ $t('activity.toggleSidebar') }}</template>
                            <NcButton
                              :aria-label="$t('activity.toggleSidebar')"
                              icon-only
                              size="small"
                              type="secondary"
                              @click.stop="isSidebarVisible = !isSidebarVisible"
                            >
                              <template #icon>
                                <GeneralIcon icon="sidebar" class="w-4 h-4" />
                              </template>
                            </NcButton>
                          </NcTooltip>
                        </div>
                      </div>

                      <form autocomplete="off">
                        <NcInput
                          key="nc-form-field-search-input"
                          v-model:value="searchQuery"
                          type="text"
                          autocomplete="off"
                          class="!h-8 !px-3 !py-1 !rounded-lg"
                          :placeholder="`${$t('placeholder.searchFields')}...`"
                          name="nc-form-field-search-input"
                          data-testid="nc-form-field-search-input"
                        >
                          <template #prefix>
                            <GeneralIcon
                              icon="search"
                              class="mr-2 h-4 w-4 text-nc-content-gray-muted group-hover:text-nc-content-gray-extreme"
                            />
                          </template>
                          <template #suffix>
                            <GeneralIcon
                              v-if="searchQuery.length > 0"
                              icon="close"
                              class="ml-2 h-4 w-4 text-nc-content-gray-muted group-hover:text-nc-content-gray-extreme"
                              data-testid="nc-form-field-clear-search"
                              @click="searchQuery = ''"
                            />
                          </template>
                        </NcInput>
                      </form>

                      <div
                        class="nc-form-fields-list border-1 border-nc-border-gray-medium rounded-lg overflow-y-auto nc-scrollbar-thin"
                      >
                        <div v-if="!localColumns.length" class="px-0.5 py-2 text-nc-content-gray-muted text-center">
                          {{ $t('title.noFieldsFound') }}
                        </div>
                        <template v-if="localColumns.length">
                          <div
                            key="nc-form-show-all-fields"
                            class="w-full flex items-center border-b-1 rounded-t-lg border-nc-border-gray-medium bg-nc-bg-gray-extralight sticky top-0 z-49"
                            data-testid="nc-form-show-all-fields"
                            @click.stop
                          >
                            <div class="flex-none mx-2 text-nc-content-brand">
                              {{ visibleColumns.length }}/{{ localColumns.length }} {{ $t('general.selected') }}
                            </div>

                            <div class="flex-1 flex items-center justify-end truncate">
                              <div class="flex items-center px-2">
                                <NcSwitch
                                  :checked="visibleColumns.length === localColumns.length"
                                  size="small"
                                  class="nc-switch"
                                  :disabled="isLocked"
                                  placement="right"
                                  @change="handleAddOrRemoveAllColumns"
                                >
                                  <div class="font-normal my-1.5 select-none">{{ $t('activity.selectAllFields') }}</div>
                                </NcSwitch>
                              </div>
                            </div>
                          </div>
                          <Draggable
                            v-bind="getDraggableAutoScrollOptions({ scrollSensitivity: 50 })"
                            :list="localColumns"
                            item-key="id"
                            ghost-class="nc-form-field-ghost"
                            :style="{ height: 'calc(100% - 64px)' }"
                            :disabled="isLocked || !isEditable"
                            @change="onMove($event)"
                            @start="drag = true"
                            @end="drag = false"
                          >
                            <template #item="{ element: field }">
                              <SmartsheetFormSidebarFieldItem
                                v-if="field.title.toLowerCase().includes(searchQuery.toLowerCase())"
                                :key="field.id"
                                :field="field"
                                :is-editable="isEditable"
                                :is-locked="isLocked"
                                :drag="drag"
                                @activate="onFormItemClick(field, true)"
                                @toggle-show="(value) => showOrHideColumn(field, value, true)"
                              />
                            </template>
                            <template
                              v-if="
                                !localColumns?.filter((el) => el.title.toLowerCase().includes(searchQuery.toLowerCase())).length
                              "
                              #footer
                            >
                              <div class="px-0.5 py-2 text-nc-content-gray-muted text-center">
                                {{ $t('title.noFieldsFound') }} {{ $t('labels.withTitle') }} `{{ searchQuery }}`
                              </div>
                            </template>
                          </Draggable>
                        </template>
                      </div>
                    </Pane>
                    <Pane min-size="20" size="50" class="nc-form-right-splitpane-item !overflow-y-auto nc-scrollbar-thin">
                      <div class="p-4 flex flex-col space-y-4 border-b border-nc-border-gray-medium">
                        <!-- Appearance Settings -->
                        <div class="text-sm font-bold text-nc-content-gray">{{ $t('labels.appearanceSettings') }}</div>

                        <div class="flex flex-col space-y-3">
                          <div :class="isLocked || !isEditable ? 'pointer-events-none' : ''">
                            <div class="text-nc-content-gray">{{ $t('labels.backgroundColor') }}</div>
                            <div class="flex justify-start">
                              <LazyGeneralColorPicker
                                :model-value="(formViewData.meta as Record<string,any>).background_color"
                                :colors="[
                                  '#FFFFFF',
                                  '#FFDBD9',
                                  '#FEE6D6',
                                  '#FFF0D1',
                                  '#D4F7E0',
                                  '#D7F2FF',
                                  '#FED8F4',
                                  '#E5D4F5',
                                  '#FFCFE6',
                                ]"
                                color-box-border
                                is-new-design
                                invert-in-dark-mode
                                class="nc-form-theme-color-picker !pb-0 !pl-0 -ml-1"
                                @input="handleChangeBackground"
                              />
                            </div>
                          </div>

                          <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_HIDE_BRANDING">
                            <template #default="{ click }">
                              <div class="flex items-center justify-between gap-3">
                                <!-- Hide NocoDB Branding -->

                                <span class="flex items-center gap-3">
                                  {{ isWhiteLabelled ? $t('labels.hideBranding') : $t('labels.hideNocodbBranding') }}

                                  <PaymentUpgradeBadge
                                    v-if="showEEFeatures"
                                    :feature="PlanFeatureTypes.FEATURE_HIDE_BRANDING"
                                    :content="
                                      $t('upgrade.upgradeToHideFormBrandingSubtitle', {
                                        plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_HIDE_BRANDING),
                                      })
                                    "
                                  />
                                </span>

                                <NcSwitch
                                  v-if="showEEFeatures"
                                  v-e="[`a:form-view:hide-branding`]"
                                  :checked="parseProp(formViewData.meta)?.hide_branding"
                                  size="small"
                                  class="nc-form-hide-branding"
                                  data-testid="nc-form-hide-branding"
                                  :disabled="isLocked || !isEditable"
                                  @change="(value) => {
                                    if (click(PlanFeatureTypes.FEATURE_HIDE_BRANDING)) return

                                    (formViewData!.meta as Record<string,any>).hide_branding = value
                                    updateView()
                                  }"
                                />

                                <NcTooltip v-else placement="topRight">
                                  <template #title>
                                    <div class="text-center">
                                      {{ $t('msg.info.thisFeatureIsOnlyAvailableInEnterpriseEdition') }}
                                    </div>
                                  </template>
                                  <NcSwitch :checked="false" size="small" :disabled="true" />
                                </NcTooltip>
                              </div>
                            </template>
                          </PaymentUpgradeBadgeProvider>
                          <div class="flex items-center justify-between gap-3">
                            <!-- Hide Banner -->
                            <span>{{ $t('general.hide') }} {{ toMidSentence($t('general.banner')) }}</span>
                            <NcSwitch
                              v-e="[`a:form-view:hide-banner`]"
                              :checked="parseProp(formViewData.meta)?.hide_banner"
                              size="small"
                              class="nc-form-hide-banner"
                              data-testid="nc-form-hide-banner"
                              :disabled="isLocked || !isEditable"
                              @change="(value) => {
                                  if (isLocked || !isEditable) return

                                  (formViewData!.meta as Record<string,any>).hide_banner = value
                                  updateView()
                                }"
                            />
                          </div>
                          <!-- Submit Button Customization -->
                          <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_FORM_CUSTOM_SUBMIT_LABEL">
                            <template #default="{ click, isFeatureEnabled }">
                              <div class="flex flex-col gap-3">
                                <div class="flex items-center justify-between gap-3">
                                  <span class="flex items-center gap-3">
                                    {{ $t('activity.customizeSubmitButton') }}
                                    <PaymentUpgradeBadge
                                      v-if="showEEFeatures"
                                      :feature="PlanFeatureTypes.FEATURE_FORM_CUSTOM_SUBMIT_LABEL"
                                      :content="
                                        $t('upgrade.upgradeToCustomizeSubmitButtonSubtitle', {
                                          plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_FORM_CUSTOM_SUBMIT_LABEL),
                                        })
                                      "
                                    />
                                  </span>
                                  <NcSwitch
                                    v-if="showEEFeatures"
                                    v-e="[`a:form-view:custom-submit-label`]"
                                    :checked="parseProp(formViewData.meta)?.custom_submit_enabled"
                                    size="small"
                                    class="nc-form-custom-submit-enabled"
                                    data-testid="nc-form-custom-submit-enabled"
                                    :disabled="isLocked || !isEditable"
                                    @change="
                                    (value) => {
                                      if (!parseProp(formViewData.meta)?.custom_submit_enabled && click(PlanFeatureTypes.FEATURE_FORM_CUSTOM_SUBMIT_LABEL)) return

                                      const meta = parseProp(formViewData!.meta) || {}
                                      meta.custom_submit_enabled = value
                                      formViewData!.meta = meta
                                      updateView()
                                    }
                                  "
                                  />
                                  <NcTooltip v-else placement="topRight">
                                    <template #title>
                                      <div class="text-center">
                                        {{ $t('msg.info.thisFeatureIsOnlyAvailableInEnterpriseEdition') }}
                                      </div>
                                    </template>
                                    <NcSwitch :checked="false" size="small" :disabled="true" />
                                  </NcTooltip>
                                </div>

                                <div
                                  v-if="isEeUI && parseProp(formViewData.meta)?.custom_submit_enabled"
                                  class="flex flex-col gap-2"
                                >
                                  <NcInput
                                    :value="parseProp(formViewData.meta)?.submit_button_label || $t('general.submit')"
                                    class="!h-8 !px-3 !py-1 !rounded-lg"
                                    :placeholder="$t('general.submit')"
                                    data-testid="nc-form-submit-button-label"
                                    :disabled="isLocked || !isEditable || !isFeatureEnabled"
                                    :maxlength="50"
                                    @update:value="
                                    (value) => {
                                      const meta = parseProp(formViewData!.meta) || {}
                                      meta.submit_button_label = value
                                      formViewData!.meta = meta
                                      updateView()
                                    }
                                  "
                                  />
                                </div>
                              </div>
                            </template>
                          </PaymentUpgradeBadgeProvider>
                        </div>
                      </div>

                      <SmartsheetFormSchedulingSection
                        v-if="isEeUI"
                        :form-view-data="formViewData"
                        :is-locked="isLocked"
                        :is-editable="isEditable"
                        @update-view="updateView"
                      />

                      <div class="p-4 flex flex-col space-y-4">
                        <!-- Post Form Submission Settings -->
                        <div class="flex items-center justify-between">
                          <div class="text-sm font-bold text-nc-content-gray">
                            {{ $t('msg.info.postFormSubmissionSettings') }}
                          </div>
                          <div
                            class="w-[15px] h-[15px] cursor-pointer"
                            data-testid="nc-form-require-signin-easter-egg"
                            @dblclick="onEasterEgg"
                          ></div>
                        </div>

                        <div class="flex flex-col gap-3">
                          <div class="flex flex-col gap-3">
                            <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_FORM_URL_REDIRECTION">
                              <template #default="{ click }">
                                <div class="flex items-center justify-between gap-3">
                                  <!-- Redirect to URL -->

                                  <span class="flex items-center gap-3">
                                    {{ $t('labels.redirectToUrl') }}

                                    <PaymentUpgradeBadge
                                      v-if="!isOpenRedirectUrl && !appInfo.isOnPrem"
                                      :feature="PlanFeatureTypes.FEATURE_FORM_URL_REDIRECTION"
                                      :content="
                                        $t('upgrade.upgradeToAddRedirectUrlSubtitle', {
                                          plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_FORM_URL_REDIRECTION),
                                        })
                                      "
                                    />
                                  </span>
                                  <NcSwitch
                                    v-if="isEeUI"
                                    v-e="[`a:form-view:redirect-url`]"
                                    :checked="isOpenRedirectUrl"
                                    size="small"
                                    class="nc-form-checkbox-redirect-url"
                                    data-testid="nc-form-checkbox-redirect-url"
                                    :disabled="isLocked || !isEditable"
                                    @change="
                                      (value) => {
                                        if (value && !appInfo.isOnPrem && click(PlanFeatureTypes.FEATURE_FORM_URL_REDIRECTION))
                                          return

                                        isOpenRedirectUrl = !!value
                                        updateView()
                                      }
                                    "
                                  />
                                  <NcTooltip v-else placement="topRight">
                                    <template #title>
                                      <div class="text-center">
                                        {{ $t('msg.info.thisFeatureIsOnlyAvailableInEnterpriseEdition') }}
                                      </div>
                                    </template>
                                    <NcSwitch :checked="false" size="small" :disabled="true" />
                                  </NcTooltip>
                                </div>
                              </template>
                            </PaymentUpgradeBadgeProvider>
                            <div v-if="isOpenRedirectUrl" class="flex flex-col gap-2 max-w-[calc(100%_-_40px)]">
                              <NcFormItem class="!my-0" v-bind="redirectLinkValidation">
                                <NcInput
                                  v-model:value="formViewData.redirect_url"
                                  type="text"
                                  class="!h-8 !px-3 !py-1 !rounded-lg"
                                  :placeholder="$t('placeholder.pasteRedirectUrlHere')"
                                  data-testid="nc-form-redirect-url-input"
                                  @input="handleUpdateRedirectUrl"
                                ></NcInput>
                              </NcFormItem>
                              <div class="text-small leading-[18px] text-nc-content-gray-disabled pl-3">
                                {{ $t('msg.info.useRecordIdInRedirectUrl') }}
                                <a
                                  href="https://nocodb.com/docs/product-docs/views/view-types/form#redirect-url"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  class="!no-underline hover:!underline"
                                >
                                  {{ $t('msg.learnMore') }}
                                </a>
                              </div>
                            </div>
                          </div>
                          <template v-if="!isOpenRedirectUrl">
                            <div class="flex items-center justify-between gap-3">
                              <!-- Show "Submit Another Form" button -->
                              <span>{{ $t('msg.info.submitAnotherForm') }}</span>
                              <NcSwitch
                                v-model:checked="formViewData.submit_another_form"
                                v-e="[`a:form-view:submit-another-form`]"
                                size="small"
                                class="nc-form-checkbox-submit-another-form"
                                data-testid="nc-form-checkbox-submit-another-form"
                                :disabled="isLocked || !isEditable"
                                @change="updateView"
                              />
                            </div>

                            <div class="flex items-center justify-between gap-3">
                              <!-- Show a blank form after 5 seconds -->
                              <span>{{ $t('msg.info.showBlankForm') }}</span>
                              <NcSwitch
                                v-model:checked="formViewData.show_blank_form"
                                v-e="[`a:form-view:show-blank-form`]"
                                size="small"
                                class="nc-form-checkbox-show-blank-form"
                                data-testid="nc-form-checkbox-show-blank-form"
                                :disabled="isLocked || !isEditable"
                                @change="updateView"
                              />
                            </div>

                            <div class="flex items-center justify-between gap-3">
                              <!-- Save draft in browser -->
                              <div class="flex items-center">
                                {{ $t('msg.info.saveDraftToBrowser') }}
                                <NcTooltip>
                                  <template #title>
                                    {{ $t('tooltip.saveDraftToBrowser') }}
                                  </template>
                                  <GeneralIcon icon="info" class="text-nc-content-gray-disabled ml-1" />
                                </NcTooltip>
                              </div>
                              <NcSwitch
                                v-model:checked="formViewData.save_draft_to_browser"
                                v-e="[`a:form-view:save-draft-to-browser`]"
                                size="small"
                                class="nc-form-checkbox-save-draft-to-browser"
                                data-testid="nc-form-checkbox-save-draft-to-browser"
                                :disabled="isLocked || !isEditable"
                                @change="updateView"
                              />
                            </div>
                          </template>

                          <div class="flex items-center justify-between gap-3">
                            <!-- Email responses to selected base collaborators -->
                            <span>{{ $t('labels.emailResponses') }}</span>
                            <SmartsheetFormEmailResponses
                              v-if="formViewData"
                              :model-value="formViewData.email"
                              :base-id="base?.id"
                              :disabled="isLocked || !isEditable"
                              class="nc-form-email-responses"
                              @update:model-value="(val) => (formViewData!.email = val)"
                              @change="updateView"
                            />
                          </div>

                          <!-- See who submitted a response -->
                          <div
                            v-if="isEeUI && (easterEgg || !!parseProp(formViewData.meta)?.require_signin)"
                            class="flex items-start justify-between gap-3"
                          >
                            <div class="flex flex-col">
                              <span>{{ $t('msg.info.seeWhoSubmitted') }}</span>
                              <span class="text-xs text-nc-content-gray-subtle2">
                                {{
                                  hasCreatedByField
                                    ? $t('msg.info.seeWhoSubmittedSubtitle')
                                    : $t('msg.info.seeWhoSubmittedDisabledHint')
                                }}
                              </span>
                            </div>
                            <div class="flex items-center gap-2 h-6">
                              <PaymentUpgradeBadge :feature="PlanFeatureTypes.FEATURE_FORM_REQUIRE_SIGNIN" />
                              <NcSwitch
                                v-e="[`a:form-view:require-signin`]"
                                :checked="!!parseProp(formViewData.meta)?.require_signin"
                                size="small"
                                class="nc-form-checkbox-require-signin"
                                data-testid="nc-form-checkbox-require-signin"
                                :disabled="
                                  isLocked ||
                                  !isEditable ||
                                  (!parseProp(formViewData.meta)?.require_signin &&
                                    (blockFormRequireSignin || !hasCreatedByField))
                                "
                                @change="(value: boolean) => {
                                  // Turning OFF is always allowed, so a flag stored on a plan
                                  // that no longer has the feature can still be cleared.
                                  if (value && blockFormRequireSignin) {
                                    showUpgradeToUseFormRequireSignin()
                                    return
                                  }
                                  (formViewData!.meta as Record<string,any>).require_signin = value
                                  updateView()
                                }"
                              />
                            </div>
                          </div>

                          <!-- Email the signed-in submitter a copy of their response -->
                          <div
                            v-if="isEeUI && (easterEgg || !!parseProp(formViewData.meta)?.require_signin)"
                            class="flex items-start justify-between gap-3"
                          >
                            <div class="flex flex-col">
                              <span>{{ $t('msg.info.sendResponseCopy') }}</span>
                              <span class="text-xs text-nc-content-gray-subtle2">
                                {{ $t('msg.info.sendResponseCopySubtitle') }}
                              </span>
                            </div>
                            <div class="flex items-center gap-2 h-6">
                              <PaymentUpgradeBadge :feature="PlanFeatureTypes.FEATURE_FORM_REQUIRE_SIGNIN" />
                              <NcTooltip placement="topRight" :disabled="!!parseProp(formViewData.meta)?.require_signin">
                                <template #title>{{ $t('msg.info.sendResponseCopyNeedsSignin') }}</template>
                                <NcSwitch
                                  v-e="['c:form-view:response-copy:toggle']"
                                  :checked="
                                    !!parseProp(formViewData.meta)?.require_signin &&
                                    !!parseProp(formViewData.meta)?.send_response_copy
                                  "
                                  size="small"
                                  class="nc-form-checkbox-send-response-copy"
                                  data-testid="nc-form-checkbox-send-response-copy"
                                  :disabled="
                                    isLocked ||
                                    !isEditable ||
                                    !parseProp(formViewData.meta)?.require_signin ||
                                    (!parseProp(formViewData.meta)?.send_response_copy && blockFormRequireSignin)
                                  "
                                  @change="(value: boolean) => {
                                    if (value && blockFormRequireSignin) {
                                      showUpgradeToUseFormRequireSignin()
                                      return
                                    }
                                    (formViewData!.meta as Record<string,any>).send_response_copy = value
                                    updateView()
                                  }"
                                />
                              </NcTooltip>
                            </div>
                          </div>
                        </div>

                        <!-- Show this message -->
                        <div v-if="!isOpenRedirectUrl" class="pb-10">
                          <div class="text-nc-content-gray mb-2 flex items-center">
                            {{ $t('msg.info.formDisplayMessage') }}
                            <NcTooltip>
                              <template #title>
                                {{ $t('tooltip.formDisplayMessageTemplating') }}
                              </template>
                              <GeneralIcon icon="info" class="text-nc-content-gray-disabled ml-1" />
                            </NcTooltip>
                          </div>
                          <NcFormItem class="!my-0">
                            <LazyCellRichText
                              v-if="!isLocked && isEditable"
                              v-model:value="formViewData.success_msg"
                              class="nc-form-after-submit-msg editable"
                              is-form-field
                              :hidden-bubble-menu-options="hiddenBubbleMenuOptions"
                              hide-mention
                              data-testid="nc-form-after-submit-msg"
                              @update:value="updateView" />
                            <LazyCellRichText
                              v-else
                              :value="formViewData.success_msg"
                              class="nc-form-after-submit-msg"
                              is-form-field
                              read-only
                              data-testid="nc-form-after-submit-msg"
                          /></NcFormItem>
                        </div>
                      </div>
                    </Pane>
                  </Splitpanes>
                </template>

                <div v-if="isLocked" class="absolute inset-0 bg-black/12 z-500 grid place-items-center px-6">
                  <LazyDlgLockView />
                </div>
              </div>
            </template>
          </SmartsheetFormLayout>
        </template>
      </div>
    </template>
    <div
      v-if="!showBaseAccessRequestOverlay && (user?.base_roles?.viewer || user?.base_roles?.commenter) && !isMobileMode"
      class="absolute inset-0 bg-black/40 z-500 grid place-items-center"
    >
      <div class="text-center bg-nc-bg-default px-6 py-8 rounded-xl max-w-lg">
        <div class="text-2xl text-nc-content-gray font-bold">
          {{ $t('msg.info.yourCurrentRoleIs') }}
          '<span class="capitalize"> {{ Object.keys(user?.base_roles ?? {})?.[0] ?? ProjectRoles.NO_ACCESS }}</span
          >'.
        </div>
        <div class="text-sm text-nc-content-inverted-secondary pt-6">
          {{ $t('msg.info.pleaseRequestAccessForView', { viewName: 'form view' }) }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.nc-editable:hover {
  :deep(.nc-field-remove-icon) {
    @apply opacity-100;
  }
}

.nc-form-input-label {
  @apply !px-4 !py-2 !font-semibold !text-nc-content-gray !rounded-lg !text-sm;
}

// Field description help text — also styled in the extracted FieldBody/GridField
// components; this copy covers the CE single-column path's inline help text.
.nc-form-help-text {
  max-width: 100%;
  white-space: pre-line;
}

.nc-form-input-enable-scanner-form-item {
  :deep(.ant-form-item-control-input) {
    @apply min-h-max;
  }
}
:deep(.nc-form-right-splitpane .splitpanes__splitter) {
  @apply !border-t-1 !border-nc-border-gray-medium !relative !w-auto;

  &::before {
    @apply content-[':::'] block h-4 leading-[12px] px-2 font-bold text-nc-content-gray border-1 border-nc-border-gray-medium rounded bg-nc-bg-default absolute -top-2.5 z-49 !left-[calc(50%_-_16px)] !w-auto;
  }

  &:hover::before {
    @apply !w-auto !left-[calc(50%_-_16px)];
  }
}

:deep(.nc-form-theme-color-picker .color-selector) {
  @apply !text-nc-content-inverted-primary;
}

// The dragged field takes the caption's place
.nc-form-new-row-zone:has(.nc-form-field-ghost) .nc-form-new-row-caption {
  display: none;
}

.nc-form-field-ghost {
  @apply bg-nc-bg-gray-extralight;
}
:deep(.nc-form-input-required + button):focus-visible {
  @apply shadow-focus;
}
:deep(.nc-form-switch-focus):focus-visible {
  @apply shadow-focus;
}
.nc-form-field-layout {
  @apply !flex !items-center w-full space-x-3;

  :deep(.ant-radio-wrapper) {
    @apply border-1 border-nc-border-gray-medium rounded-lg !py-2 !px-3 basis-full !mr-0 !items-center bg-nc-bg-default;
    .ant-radio {
      @apply !top-0;

      .ant-radio-input:focus-visible + .ant-radio-inner {
        @apply shadow-focus;
      }
    }
  }
}
</style>

<style lang="scss">
.form-meta-input {
  .nc-textarea-rich-editor {
    @apply pl-3 pr-4 !rounded-lg !text-sm border-1 border-nc-border-gray-medium focus-within:border-nc-border-brand;

    &:hover:not(:focus-within) {
      @apply border-nc-brand-400;
    }
    &:focus-within {
      @apply shadow-selected;
    }
  }

  &.nc-form-input-label .nc-textarea-rich-editor {
    @apply pt-2 pb-1 font-semibold text-nc-content-gray;
  }
  &.nc-form-input-help-text .nc-textarea-rich-editor {
    @apply pt-1 text-nc-content-inverted-secondary;
    .ProseMirror {
      max-height: 7.5rem !important;
    }
  }
}
.nc-form-after-submit-msg {
  .editable {
    .nc-textarea-rich-editor {
      &:hover:not(:focus-within) {
        @apply border-nc-brand-400;
      }
    }
  }
  .nc-textarea-rich-editor {
    @apply pl-1 pr-2 pt-2 pb-1 !rounded-lg !text-sm border-1 border-nc-border-gray-medium focus-within:border-nc-border-brand;

    &:focus-within {
      @apply shadow-selected;
    }

    .ProseMirror {
      min-height: 5rem;
      max-height: 7.5rem !important;
    }
  }
}
.nc-form-description {
  .nc-form-field-bubble-menu-wrapper {
    @apply -bottom-12;
  }
}
</style>
