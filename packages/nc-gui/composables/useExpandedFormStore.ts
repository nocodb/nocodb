import type {
  AuditType,
  ColumnType,
  CommentPayload,
  DataPayload,
  LinkToAnotherRecordType,
  MetaType,
  PlanLimitExceededDetailsType,
  TableType,
} from 'nocodb-sdk'
import {
  EventType,
  PermissionEntity,
  PermissionKey,
  PlanLimitTypes,
  ViewTypes,
  isAIPromptCol,
  isHiddenCol,
  isLinksOrLTAR,
  isReadOnlyColumn,
  isSingleRecordLinkColumn,
  isSystemColumn,
  isVirtualCol,
} from 'nocodb-sdk'
import type { Ref } from 'vue'
import dayjs from 'dayjs'
import { dataEventSubscriptionKey } from '~/utils/realtimeUtils'
import {
  type RecordAuditFilter,
  dropNoopRecordAuditFields,
  getRecordAuditFieldTitles,
  mergeRecordUpdateAuditDetails,
  withRecordAuditFieldTitles,
} from '~/utils/recordAuditUtils'
import { ltarCellCount, ltarCellShapeOf, resolveDeferredCellValue } from '~/utils/ltarDeferredOps'
import { createLtarBlueprints, foldFkOnRowLtarOps, splitLtarBlueprints, validateLtarBlueprints } from '~/utils/dataUtils'

interface AuditTypeExtended extends AuditType {
  fk_user_id?: string
  created_display_name?: string
  created_display_name_short?: string
  created_by_email?: string
  created_by_meta?: MetaType
}

const [useProvideExpandedFormStore, useExpandedFormStore] = useInjectionState(
  (
    meta: Ref<TableType>,
    _row: Ref<Row>,
    maintainDefaultViewOrder: Ref<boolean>,
    useMetaFields: boolean,
    allowNullFieldIds?: string[],
    // The view an opening link field is limited to: its show/order replace the default view's
    viewColumns?: Ref<ColumnType[] | undefined>,
  ) => {
    const { $e, $state, $api, $ncSocket } = useNuxtApp()

    const { internalGet } = useInternalBatch()

    const { t } = useI18n()

    const isPublic = inject(IsPublicInj, ref(false))

    const interfaceDataApi = inject(InterfacePageDataInj, undefined)

    // Interface record overlay: route revision history through the injected
    // record-sidebar adapter (grant + revision_history-toggle + record-scope
    // gated) so consumers without base ACL can view it.
    const ifaceSidebar = inject(InterfaceRecordSidebarInj, undefined)

    const audits = ref<Array<AuditTypeExtended>>([])

    // What the revision history is narrowed to; reset when the record changes.
    const auditFilter = ref<RecordAuditFilter>({ fields: [], people: [] })

    // Everyone in the record's history, and the fields seen in it (key -> title): a filtered list no longer
    // has them all. Empty on interface pages, which filter in the browser.
    const auditPeople = ref<Array<AuditTypeExtended>>([])
    const auditFields = ref(new Map<string, string>())

    const isAuditLoading = ref(false)

    const commentsDrawer = ref(true)

    // Cmd+K asks the sidebar to switch feeds; the sidebar applies it and resets it.
    const requestedSidebarFeed = ref<'comments' | 'audits' | null>(null)

    const saveRowAndStay = ref(0)

    const isSaving = ref(false)

    const changedColumns = shallowRef<Set<string>>(new Set<string>())

    const localOnlyChanges = ref<Record<string, any>>({})

    // Set when the open record is deleted elsewhere (realtime event or a 404 on save).
    const isRecordDeleted = ref(false)

    // Typing in a field editor teleported out of the form's DOM (e.g. the long-text
    // expand popup), keyed by column id.
    const fieldInputHook = createEventHook<string>()

    const basesStore = useBases()

    const { basesUser } = storeToRefs(basesStore)

    const { base, isSharedBase } = storeToRefs(useBase())

    // Record audit is unavailable in public/shared bases — the backend blocks
    // `recordAuditList` there (CVE GHSA-6297-qpqf-235w). Drives the audit tab
    // visibility, the discussion-mode feed, and the fetch guard so the UI
    // never offers audit (and never fires a request that would 403).
    const isAuditEnabled = computed(() => !isPublic.value && !isSharedBase.value)

    const baseUsers = computed(() => (meta.value.base_id ? basesUser.value.get(meta.value.base_id) || [] : []))

    const { sharedView } = useSharedView()

    const row = ref<Row>(
      !sharedView.value ||
        sharedView.value?.type === ViewTypes.GALLERY ||
        sharedView.value?.type === ViewTypes.KANBAN ||
        _row.value?.rowMeta?.new
        ? _row.value
        : ({ row: {}, oldRow: {}, rowMeta: {} } as Row),
    )

    // Ensure `.row` is always a plain object — a caller passing a non-object
    // (or a non-object surviving from a prior load) would make cell edits throw
    // `can't assign to property ... not an object` (#9365).
    if (!row.value.row || typeof row.value.row !== 'object' || Array.isArray(row.value.row)) {
      row.value.row = {}
    }

    if (row.value?.rowMeta?.fromExpandedForm) {
      row.value.rowMeta.fromExpandedForm = true
    }
    const rowStore = useProvideSmartsheetRowStore(row, changedColumns)

    const { getMetaByKey } = useMetas()

    const activeView = inject(ActiveViewInj, ref())
    const { comments, reactions, resolveComment, loadComments, updateComment, deleteComment, saveComment, isCommentsLoading } =
      useProvideRowComments(meta, row)

    const { isUIAllowed } = useRoles()

    const { flushSmartTextDrafts } = useSmartTextDraftFlush()

    const { handleUpgradePlan, isPaymentEnabled } = useEeConfig()

    const { isAllowed } = usePermissions()

    const isAllowedAddNewRecord = computed(() => {
      if (!isEeUI) return true

      return meta.value?.id && isAllowed(PermissionEntity.TABLE, meta.value.id, PermissionKey.TABLE_RECORD_ADD)
    })

    const getIsAllowedEditField = (fieldId: string) => {
      if (!isEeUI) return true

      return fieldId && isAllowed(PermissionEntity.FIELD, fieldId, PermissionKey.RECORD_FIELD_EDIT)
    }

    const { metas: metasMap } = useMetas()
    const { ensureLinkedMetas } = useLinkedRecordMetas()

    watch(
      () => [row?.value?.row, meta?.value?.id],
      () => {
        const col = meta?.value?.columns?.find((c) => c.pv)
        if (col && isSingleRecordLinkColumn(col)) ensureLinkedMetas(row.value?.row, meta.value)
      },
      { immediate: true },
    )

    // getters
    const displayValue = computed(() => {
      if (row?.value?.row) {
        const col = meta?.value?.columns?.find((c) => c.pv)

        if (!col) {
          return
        }

        // a single-record link pv resolves to its leaf text
        if (isSingleRecordLinkColumn(col)) return recordTitleOf(row.value.row, meta.value, metasMap.value)

        return row.value.row?.[col.title as string]
      }
    })

    const { fieldsMap, isLocalMode, showSystemFields, hasViewFieldDataEditPermission } = useViewColumnsOrThrow()

    const isHiddenColumnInNewRecord = (col: ColumnType) => {
      return isReadOnlyColumn(col) || isAIPromptCol(col)
    }

    /**
     * Injects the fields from the parent component if available.
     * Uses a ref to ensure reactivity.
     */
    const fieldsFromParent = inject<Ref<ColumnType[] | null>>(FieldsInj, ref(null))

    /**
     * Computes the list of fields to be used based on the given conditions.
     *
     * - Prefers `props.useMetaFields` over `fieldsFromParent` if enabled.
     * - Filters out system columns and readonly fields for new records.
     * - Maintains default view order if `maintainDefaultViewOrder` is enabled.
     *
     * @returns {ColumnType[]} The computed list of fields.
     */
    const viewColumnsById = computed(() => {
      if (!viewColumns?.value?.length) return null
      return viewColumns.value.reduce((map, col) => {
        map[col.fk_column_id!] = col
        return map
      }, {} as Record<string, ColumnType>)
    })

    const isMetaFieldVisible = (col: ColumnType) => {
      if (viewColumnsById.value) {
        const viewCol = viewColumnsById.value[col.id!]
        return viewCol ? !!viewCol.show : true
      }
      return !!(col.meta?.defaultViewColVisibility ?? true)
    }

    const metaFieldOrder = (col: ColumnType) => {
      if (viewColumnsById.value) return viewColumnsById.value[col.id!]?.order ?? Infinity
      return col.meta?.defaultViewColOrder ?? Infinity
    }

    const fields = computed(() => {
      // Give preference to props.useMetaFields instead of fieldsFromParent
      if (useMetaFields) {
        if (maintainDefaultViewOrder.value) {
          return (meta.value.columns ?? [])
            .filter(
              (col) =>
                !isHiddenCol(col, meta.value ?? {}) &&
                !isSystemColumn(col) &&
                isMetaFieldVisible(col) &&
                // if new record, then hide readonly fields
                (!rowStore.isNew.value || !isHiddenColumnInNewRecord(col)),
            )
            .sort((a, b) => metaFieldOrder(a) - metaFieldOrder(b))
        }

        return (meta.value.columns ?? []).filter(
          (col) =>
            !isHiddenCol(col, meta.value ?? {}) &&
            // if new record, then hide readonly fields
            (!rowStore.isNew.value || !isHiddenColumnInNewRecord(col)) &&
            // exclude system columns
            !isSystemColumn(col) &&
            // exclude hidden columns
            isMetaFieldVisible(col),
        )
      }

      // If `props.useMetaFields` is not enabled, use fields from the parent component
      if (fieldsFromParent.value) {
        if (rowStore.isNew.value) {
          return fieldsFromParent.value.filter((col) => !isHiddenColumnInNewRecord(col))
        }

        return fieldsFromParent.value
      }

      return []
    })

    const hiddenFields = computed(() => {
      // todo: figure out when meta.value is undefined
      const _hiddenFields = (meta.value?.columns ?? []).filter(
        (col) =>
          !isHiddenCol(col, meta.value ?? {}) &&
          (!useMetaFields || !isSystemColumn(col)) &&
          !fields.value?.includes(col) &&
          (isLocalMode.value && !hasViewFieldDataEditPermission.value && col?.id && fieldsMap.value[col.id]
            ? fieldsMap.value[col.id]?.initialShow
            : true) &&
          // exclude readonly fields from hidden fields if new record creation
          (!rowStore.isNew.value || !isHiddenColumnInNewRecord(col)),
      )

      if (useMetaFields) {
        return maintainDefaultViewOrder.value
          ? _hiddenFields.sort((a, b) => metaFieldOrder(a) - metaFieldOrder(b))
          : _hiddenFields
      }
      // record from same view and same table (not linked)
      else {
        return _hiddenFields
          .filter((col) => {
            if (rowStore.isNew.value || !showSystemFields.value) {
              return !isSystemColumn(col)
            }

            return true
          })
          .sort((a, b) => {
            return (fieldsMap.value[a.id]?.order ?? Infinity) - (fieldsMap.value[b.id]?.order ?? Infinity)
          })
      }
    })

    const auditToCursor = (audit: any) => {
      return `${audit.id}|${audit.created_at}`
    }

    const primaryKey = computed(() => {
      return extractPkFromRow(row.value.row, meta.value.columns as ColumnType[])
    })

    // Moving to another record (prev/next) starts fresh; remote values seen here must not carry over.
    watch(primaryKey, () => {
      isRecordDeleted.value = false
      localOnlyChanges.value = {}
      auditFilter.value = { fields: [], people: [] }
      auditPeople.value = []
      auditFields.value = new Map()
    })

    const currentAuditCursor = ref('')
    const hasMoreAudits = ref(false)
    // The record whose history `audits` holds; set once a page has loaded, even an empty one.
    const loadedAuditsRowId = ref<string | null>(null)

    // An interface page's history is filtered in the browser: the server strips its hidden fields after paging.
    const auditFilterParams = computed(() => {
      const { fields, people } = auditFilter.value
      if (ifaceSidebar) return {}

      // Changes from before user ids were recorded have only an email.
      const emails = auditPeople.value.filter((it) => it.fk_user_id && people.includes(it.fk_user_id)).map((it) => it.user)

      return {
        ...(fields.length ? { filter_fields: withRecordAuditFieldTitles(fields, meta.value.columns) } : {}),
        ...(people.length ? { filter_users: [...new Set([...people, ...emails])].filter(Boolean) } : {}),
      }
    })

    const auditFilterKey = computed(() => JSON.stringify(auditFilterParams.value))

    const requestAudits = (rowId: string, cursor: string) =>
      ifaceSidebar
        ? ifaceSidebar.recordAuditList(rowId, cursor)
        : internalGet(base.value.fk_workspace_id ?? NO_SCOPE, (meta.value.base_id as string) ?? (base.value.id as string), {
            operation: 'recordAuditList',
            fk_model_id: meta.value.id as string,
            row_id: rowId,
            cursor,
            ...auditFilterParams.value,
          })

    const withAuditUser = (audit: AuditTypeExtended): AuditTypeExtended => {
      const user =
        baseUsers.value.find((u) => u.id === audit.fk_user_id || u.email === audit.user) ??
        findServiceUser(audit.fk_user_id) ??
        findServiceUser(audit.user)
      return {
        ...audit,
        created_display_name: user?.display_name,
        created_display_name_short: extractUserDisplayNameOrEmail(user),
        created_by_email: user?.email,
        created_by_meta: user?.meta,
      }
    }

    const rememberAuditOptions = (people: AuditTypeExtended[] = [], list: AuditTypeExtended[] = []) => {
      if (ifaceSidebar) return

      const known = new Map<string, AuditTypeExtended>()
      for (const { fk_user_id, user } of [...people, ...auditPeople.value, ...list]) {
        const key = JSON.stringify([fk_user_id, user])
        if (!known.has(key)) known.set(key, withAuditUser({ fk_user_id, user } as AuditTypeExtended))
      }
      auditPeople.value = [...known.values()]

      // Newest first, so a field keeps its latest title
      for (const audit of list) {
        for (const [key, title] of getRecordAuditFieldTitles(audit)) {
          if (!auditFields.value.has(key)) auditFields.value.set(key, title)
        }
      }
    }

    const fetchAudits = async (_rowId?: string, showLoading = true) => {
      // No audit in public/shared bases — the backend 403s recordAuditList
      // there, and the audit tab + discussion entries are hidden accordingly.
      if (!isAuditEnabled.value) return
      // Interface consumers lack base ACL — the adapter's op is grant/toggle gated.
      if ((!ifaceSidebar && !isUIAllowed('recordAuditList')) || (!row.value && !_rowId)) return

      const rowId = _rowId ?? extractPkFromRow(row.value.row, meta.value.columns as ColumnType[])

      if (!rowId || !meta.value.base_id) return

      const cursor = currentAuditCursor.value
      const filterKey = auditFilterKey.value
      // The filter or the open record can change meanwhile; that has its own request.
      const isStale = () =>
        filterKey !== auditFilterKey.value || (!!primaryKey.value && String(primaryKey.value) !== String(rowId))

      try {
        if (showLoading) {
          isAuditLoading.value = true
        }

        const response = await requestAudits(rowId, cursor)

        if (isStale()) return

        rememberAuditOptions(response.people, response.list)

        const lastRecord = response.list?.[response.list.length - 1]

        if (lastRecord) {
          currentAuditCursor.value = auditToCursor(lastRecord)
        }

        hasMoreAudits.value = !response.pageInfo?.isLastPage

        const res = response.list?.reverse?.() || []

        audits.value = [...res.map(withAuditUser), ...(cursor ? audits.value : [])]
        loadedAuditsRowId.value = String(rowId)
      } catch (e: any) {
        console.error(e)
        if (isStale()) return

        const errorInfo = await extractSdkResponseErrorMsgv2(e)

        if (isPaymentEnabled.value && errorInfo.error === NcErrorType.ERR_PLAN_LIMIT_EXCEEDED) {
          const details = errorInfo.details as PlanLimitExceededDetailsType

          handleUpgradePlan({
            title: t('upgrade.updateToExtendRecordHistory'),
            content: t('upgrade.updateToExtendRecordHistorySubtitle', {
              activePlan: details.plan,
              plan: details.higherPlan,
              period: formatDurationFromDays(+(details.limit ?? 14)),
            }),
            limitOrFeature: PlanLimitTypes.LIMIT_RECORD_AUDIT_RETENTION,
            triggerSource: 'record-audit',
          })
        } else {
          message.error(errorInfo.message)
        }
      }
    }

    // The form and the Discussion view can both ask for the same page; share the request.
    let auditLoadInFlight: { key: string; promise: Promise<void> } | null = null

    const loadAudits = (_rowId?: string, showLoading = true) => {
      const pk = _rowId ?? (row.value ? extractPkFromRow(row.value.row, meta.value?.columns as ColumnType[]) : undefined)
      const key = `${pk ?? ''}|${currentAuditCursor.value}|${auditFilterKey.value}`
      if (auditLoadInFlight?.key === key) return auditLoadInFlight.promise

      const promise = fetchAudits(_rowId, showLoading).finally(() => {
        // A newer request still shows as loading
        if (auditLoadInFlight?.promise !== promise) return
        auditLoadInFlight = null
        isAuditLoading.value = false
      })
      auditLoadInFlight = { key, promise }
      return promise
    }

    function formatDurationFromDays(days: number): string {
      if (days === Infinity) {
        return '3+ years'
      }

      if (days < 14) {
        return `${days} day${days === 1 ? '' : 's'}`
      } else if (days < 30) {
        const weeks = Math.floor(days / 7)
        return `${weeks} week${weeks === 1 ? '' : 's'}`
      } else if (days < 365) {
        const months = Math.floor(days / 30)
        return `${months} month${months === 1 ? '' : 's'}`
      } else {
        const years = Math.floor(days / 365)
        return years > 3 ? `${years}+ years` : `${years} year${years === 1 ? '' : 's'}`
      }
    }

    const loadMoreAudits = async () => {
      if (!hasMoreAudits.value) {
        return
      }
      await loadAudits()
    }

    const resetAuditPages = async () => {
      currentAuditCursor.value = ''
      audits.value = []
      hasMoreAudits.value = false
      loadedAuditsRowId.value = null
      await loadAudits()
    }

    // Keeps the shown changes until the filtered ones arrive.
    watch(auditFilterKey, () => {
      currentAuditCursor.value = ''
      hasMoreAudits.value = false
      loadAudits()
    })

    /**
     * Appends history newer than what's shown (a button click changes no field, so nothing
     * else reloads it). Keeps older pages and shows no spinner; only when this record's
     * history has loaded. Resolves to the number of entries added, or undefined when skipped.
     */
    const loadNewerAudits = async (): Promise<number | undefined> => {
      const rowId = row.value ? extractPkFromRow(row.value.row, meta.value.columns as ColumnType[]) : undefined
      if (!rowId || loadedAuditsRowId.value !== String(rowId)) return

      try {
        const response = await requestAudits(String(rowId), '')
        const shown = new Set(audits.value.map((audit) => audit.id))
        // Newest first from the API; the list is oldest first.
        const newer = (response.list ?? []).filter((audit) => !shown.has(audit.id)).reverse()
        if (newer.length) audits.value.push(...newer.map(withAuditUser))
        return newer.length
      } catch (e) {
        console.error(e)
      }
    }

    const isYou = (email: string) => {
      return $state.user?.value?.email === email
    }

    // Replay queued relation (LTAR) edits for an existing record on save, using the nested
    // link/unlink API — the deferred counterpart of useLTARStore's immediate calls (#14013/#14058).
    // Drained one-by-one so a mid-way failure leaves the rest queued (and the record dirty) for
    // retry, while already-applied ops are not re-sent.
    const applyPendingLtarOps = async () => {
      const queue = rowStore.pendingLtarOps
      while (queue.value.length) {
        const op = queue.value[0]
        if (op.op === 'link') {
          await $api.dbTableRow.nestedAdd(
            NOCO,
            op.baseId,
            op.tableId,
            encodeURIComponent(op.rowId),
            op.type,
            op.columnId,
            encodeURIComponent(op.relatedRowId),
          )
        } else {
          await $api.dbTableRow.nestedRemove(
            NOCO,
            op.baseId,
            op.tableId,
            encodeURIComponent(op.rowId),
            op.type,
            op.columnId,
            encodeURIComponent(op.relatedRowId),
          )
        }
        queue.value.shift()
      }
    }

    const heldLtarBlueprints = rowStore.heldLtarBlueprints

    // Create records held on this row (blueprints) once it is saved. Ones that fail stay held so the
    // next Save retries them. The row itself is saved, so failures are reported, not thrown.
    const createHeldLtarBlueprints = async (record: Record<string, any>, blueprints: Record<string, Record<string, any>[]>) => {
      if (!Object.keys(blueprints).length) return

      const { getMeta } = useMetas()
      const { created, errors, failed } = await createLtarBlueprints({
        meta: meta.value,
        record,
        blueprints,
        getMeta,
        createRecord: (relatedMeta, data) => $api.dbTableRow.create('noco', relatedMeta.base_id!, relatedMeta.id!, data),
      })

      // Count the created records in until the view reload brings them, so the link cell
      // doesn't drop back to its old value when they stop being held.
      for (const [title, records] of Object.entries(created)) {
        const column = (meta.value.columns as ColumnType[] | undefined)?.find((c) => c.title === title)
        if (!column) continue
        const shape = ltarCellShapeOf(column)
        for (const target of [row.value.row, row.value.oldRow]) {
          if (!target) continue
          const value = target[title]
          target[title] =
            // A has-many cell can hold a bare count instead of records
            shape === 'count' || typeof value === 'number'
              ? ltarCellCount(value) + records.length
              : shape === 'records'
              ? [...(Array.isArray(value) ? value : []), ...records]
              : records[0]
        }
      }

      heldLtarBlueprints.value = failed
      if (!errors.length) return

      const details = await Promise.all(
        errors.map(
          async ({ table, record: name, error }) =>
            `${name ? `${table} "${name}"` : table}: ${await extractSdkResponseErrorMsg(error as Error)}`,
        ),
      )
      message.warning(t('msg.error.linkedRecordsNotCreated', { details: details.join('; ') }))
    }

    const save = async (
      ltarState: Record<string, any> = {},
      // TODO: Hack. Remove this when kanban injection store issue is resolved
      {
        kanbanClbk,
      }: {
        kanbanClbk?: (row: Row, isNewRow: boolean) => void
      } = {},
    ) => {
      if (!meta.value.id) return

      let data

      const isNewRow = row.value.rowMeta?.new ?? false

      if (isNewRow) {
        const { getMeta } = useMetas()

        // Records created from a link field wait for this row to exist (blueprints).
        const { links, blueprints } = splitLtarBlueprints(ltarState)
        await validateLtarBlueprints({ meta: meta.value, blueprints, getMeta })

        const { missingRequiredColumns, insertObj } = await populateInsertObject({
          meta: meta.value,
          ltarState: links,
          getMeta,
          row: row.value.row,
          throwError: true,
          allowNullFieldIds,
        })

        if (missingRequiredColumns.size) return

        // Defaults are prefilled into a new record, so an empty one was cleared: send it as null,
        // or the database would put the default back.
        for (const title of Object.keys(rowDefaultData(meta.value.columns))) {
          const value = row.value.row[title]
          if (value === null || value === undefined) insertObj[title] = null
        }

        data = await $api.dbTableRow.create('noco', meta.value.base_id, meta.value.id, {
          ...insertObj,
          ...links,
        })

        // Persist any SmartText (LongText + smartMode) drafts that were staged while
        // the record was still new — the editor's rowId-keyed backend op couldn't run
        // until the row existed (#9954). Awaited here so it completes before the form
        // closes/reloads. Drafts whose flush fails are kept buffered so the SmartText
        // modal can restore and re-save them instead of the rich content being lost.
        const smartTextDrafts = row.value.rowMeta?.smartTextDrafts
        let unflushedSmartTextDrafts: Record<string, Record<string, any> | null> = {}
        if (smartTextDrafts && Object.keys(smartTextDrafts).length) {
          const newRowId = extractPkFromRow(data, meta.value.columns as ColumnType[])
          unflushedSmartTextDrafts = newRowId
            ? await flushSmartTextDrafts(meta.value, newRowId, smartTextDrafts, data)
            : smartTextDrafts
        }

        Object.assign(row.value, {
          row: data,
          rowMeta: {
            ...row.value.rowMeta,
            new: false,
            // The grid's failed-save marker, when the row was opened from it
            saveError: undefined,
            // Links were persisted via the create payload — clear the buffer so the
            // record is no longer flagged as having unsaved relational changes (#14013).
            ltarState: {},
            // SmartText drafts have been flushed to the backend — drop the buffer,
            // keeping only drafts whose flush failed (recovered via the modal).
            smartTextDrafts: unflushedSmartTextDrafts,
          },
          oldRow: { ...data },
        })

        await createHeldLtarBlueprints(data, blueprints)
      } else {
        const updateOrInsertObj = [...changedColumns.value].reduce((obj, col) => {
          obj[col] = row.value.row[col]
          return obj
        }, {} as Record<string, any>)

        // SmartText columns are persisted via their own rowId-keyed op below (#10261) —
        // strip their interim markdown preview from the payload so a failed flush
        // can't leave the client-derived preview as the stored value.
        const smartTextDrafts = row.value.rowMeta?.smartTextDrafts ?? {}
        const hasSmartTextDrafts = Object.values(smartTextDrafts).some(Boolean)
        for (const [columnId, draft] of Object.entries(smartTextDrafts)) {
          if (!draft) continue
          const colTitle = (meta.value.columns as ColumnType[])?.find((c) => c.id === columnId)?.title
          if (colTitle) delete updateOrInsertObj[colTitle]
        }

        // Relational fields queue their changes (#14013/#14058) and are persisted here on
        // save, not on each link/unlink. A record can be "modified" via links alone.
        const hasLtarChanges = rowStore.hasLtarChanges.value

        // Records left held by a save whose linked-record creation failed.
        const heldBlueprints = heldLtarBlueprints.value
        const hasHeldBlueprints = Object.keys(heldBlueprints).length > 0
        if (hasHeldBlueprints) {
          const { getMeta } = useMetas()
          await validateLtarBlueprints({ meta: meta.value, blueprints: heldBlueprints, getMeta })
        }

        if (Object.keys(updateOrInsertObj).length || hasLtarChanges || hasSmartTextDrafts || hasHeldBlueprints) {
          const id = extractPkFromRow(row.value.row, meta.value.columns as ColumnType[])

          if (!id) {
            return message.info(t('msg.info.updateNotAllowedWithoutPK'))
          }

          // Links whose FK is on this row go in the same UPDATE as the other fields (#9281).
          const folded = await foldFkOnRowLtarOps({
            meta: meta.value,
            queue: rowStore.pendingLtarOps.value,
            hasOtherFields: Object.keys(updateOrInsertObj).length > 0,
            getMeta: useMetas().getMeta,
            readRelatedRecord: (relatedMeta, relatedRowId) =>
              $api.dbTableRow.read(NOCO, relatedMeta.base_id!, relatedMeta.id!, encodeURIComponent(relatedRowId), {
                getHiddenColumn: true,
              }),
          })
          Object.assign(updateOrInsertObj, folded.payload)

          if (Object.keys(updateOrInsertObj).length) {
            const updatedData = await $api.dbTableRow.update(
              NOCO,
              meta.value.base_id ?? (base.value.id as string),
              meta.value.id,
              encodeURIComponent(id),
              updateOrInsertObj,
            )

            // If the updated row is now hidden by RLS policy, mark it
            if (updatedData?.__nc_rls_hidden) {
              row.value.row.__nc_rls_hidden = true
            }

            if (folded.columnIds.length) {
              // The links are saved: make them the persisted value and drop their queued ops.
              Object.assign(row.value.row, folded.payload)
              if (row.value.oldRow) Object.assign(row.value.oldRow, folded.payload, folded.linked)
              rowStore.pendingLtarOps.value = rowStore.pendingLtarOps.value.filter((o) => !folded.columnIds.includes(o.columnId))
            }
          }

          // Persist buffered SmartText drafts — deferred to the form's Save (#10261).
          // Failed flushes stay buffered so the modal can restore and re-save them.
          if (hasSmartTextDrafts) {
            const unflushedSmartTextDrafts = await flushSmartTextDrafts(meta.value, id, smartTextDrafts, row.value.row)
            if (row.value.rowMeta) row.value.rowMeta.smartTextDrafts = unflushedSmartTextDrafts
          }

          // Persist queued link/unlink changes after the row update.
          if (hasLtarChanges) {
            await applyPendingLtarOps()
          }

          await createHeldLtarBlueprints(row.value.row, heldBlueprints)

          if (commentsDrawer.value) {
            await Promise.all([loadComments()])
          }

          // The server writes the history entry without waiting for it, so look once more if it isn't there yet.
          loadNewerAudits().then((added) => {
            if (added === 0) setTimeout(loadNewerAudits, 1000)
          })
        } else {
          // No columns to update
          message.info(t('msg.info.noColumnsToUpdate'))
          return
        }
      }

      if (activeView.value?.type === ViewTypes.KANBAN && kanbanClbk) {
        kanbanClbk(row.value, isNewRow)
      }

      for (const col of changedColumns.value) delete localOnlyChanges.value[col]
      changedColumns.value = new Set()
      $e('a:row-expand:add')
      return data
    }

    /** Columns edited here that someone else also changed since the record was opened. */
    // Object.keys is tracked by Vue; hasOwnProperty on the proxy is not, which left this list stale.
    const conflictingColumns = computed(() => {
      const remote = Object.keys(localOnlyChanges.value)
      return [...changedColumns.value].filter((col) => remote.includes(col))
    })

    /** Resolves false when the user declines to overwrite another person's change. */
    const confirmOverwriteConflicts = () =>
      new Promise<boolean>((resolve) => {
        if (!conflictingColumns.value.length) return resolve(true)

        const { showWarningModal } = useNcConfirmModal()
        showWarningModal({
          title: t('title.overwriteOthersChanges'),
          content: t('msg.info.fieldsChangedByOthers', { fields: conflictingColumns.value.join(', ') }),
          okText: t('labels.saveMine'),
          showCancelBtn: true,
          okCallback: async () => resolve(true),
          cancelCallback: () => resolve(false),
        })
      })

    /**
     * Build the save-failure toast message — same copy used by both modal and panel.
     * Centralised here so all callers stay in sync if the wording or i18n keys change.
     */
    const formatSaveError = async (e: any, isNewRow = rowStore.isNew.value) => {
      if (!isNewRow && e?.response?.data?.error === NcErrorType.ERR_RECORD_NOT_FOUND) isRecordDeleted.value = true

      // Title + content: the toast clamps the content to 2 lines, so keep the prefix out of it.
      return {
        title: isNewRow ? t('msg.error.rowInsertFailed') : t('msg.error.rowUpdateFailed'),
        content: await extractSdkResponseErrorMsg(e),
      }
    }

    const clearColumns = () => {
      changedColumns.value = new Set()
      localOnlyChanges.value = {}
    }

    // A reload (e.g. after Create & Link) returns persisted links only; keep the relation
    // edits still queued for Save visible on top of them.
    const withPendingLtarOps = (record: Record<string, any>) => {
      const queue = rowStore.pendingLtarOps.value
      if (!queue.length) return record

      const next = { ...record }
      for (const columnId of new Set(queue.map((o) => o.columnId))) {
        const column = (meta.value.columns as ColumnType[] | undefined)?.find((c) => c.id === columnId)
        if (!column?.title || !(column.title in next)) continue

        const colOptions = column.colOptions as LinkToAnotherRecordType | undefined
        const relatedMeta = getMetaByKey(colOptions?.fk_related_base_id || meta.value.base_id, colOptions?.fk_related_model_id)

        next[column.title] = resolveDeferredCellValue({
          queue,
          columnId,
          shape: ltarCellShapeOf(column),
          base: next[column.title],
          getRelatedRowId: (r) => extractPkFromRow(r, relatedMeta?.columns as ColumnType[]),
        })
      }
      return next
    }

    /** Takes the other person's value for every field that clashes, and the saved links. */
    const takeRemoteChanges = async () => {
      for (const col of conflictingColumns.value) {
        row.value.row[col] = localOnlyChanges.value[col]
        changedColumns.value.delete(col)
        delete localOnlyChanges.value[col]
      }
      triggerRef(changedColumns)

      // Link edits wait in a queue until Save and are drawn over the saved links: drop them and re-read the links.
      rowStore.pendingLtarOps.value = []

      const recordId = extractPkFromRow(row.value.row, meta.value.columns as ColumnType[])
      if (!recordId || !meta.value?.id) return

      try {
        const record = await $api.dbTableRow.read(
          NOCO,
          ((meta.value?.base_id ?? base?.value?.id) || (sharedView.value?.view as any)?.base_id) as string,
          meta.value.id as string,
          encodeURIComponent(recordId),
          { getHiddenColumn: true },
        )
        // A link edit made while the read was in flight is queued again: draw it over the fresh links.
        const shown = withPendingLtarOps(record)
        for (const col of (meta.value.columns ?? []) as ColumnType[]) {
          if (!col.title || !isLinksOrLTAR(col) || !(col.title in record)) continue
          row.value.row[col.title] = shown[col.title]
          if (row.value.oldRow) row.value.oldRow[col.title] = record[col.title]
        }
      } catch (e: any) {
        message.error(await extractSdkResponseErrorMsg(e))
      }
    }

    const loadRow = async (rowId?: string, onlyVirtual = false, onlyNewColumns = false) => {
      if (row?.value?.rowMeta?.new || isPublic.value || !meta.value?.id) return

      // Row is hidden by RLS policy — skip read to avoid 404
      if (row?.value?.row?.__nc_rls_hidden) return

      const recordId = rowId ?? extractPkFromRow(row.value.row, meta.value.columns as ColumnType[])

      if (!recordId) return

      let record: Record<string, any> = {}
      try {
        record = await $api.dbTableRow.read(
          NOCO,
          // todo: base_id missing on view type
          ((meta.value?.base_id ?? base?.value?.id) || (sharedView.value?.view as any)?.base_id) as string,
          meta.value.id as string,
          encodeURIComponent(recordId),
          {
            getHiddenColumn: true,
          },
        )
      } catch (err: any) {
        if (err.response?.status === 404) {
          const router = useRouter()
          message.error(t('msg.noRecordFound'))
          router.replace({ query: {} })
        } else {
          message.error(`${await extractSdkResponseErrorMsg(err)}`)
        }
      }

      // Guard against a non-object response body (e.g. an empty 200/204 yields
      // "" from the HTTP client). Assigning it to `row.value.row` would later
      // make cell edits throw `can't assign to property ... not an object` (#9365).
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        record = {}
      }

      try {
        // update only virtual columns value if `onlyVirtual` is true
        if (onlyVirtual) {
          record = {
            ...row.value.row,
            ...(meta.value.columns ?? []).reduce((partialRecord, col) => {
              if (isVirtualCol(col) && col.title && col.title in record) {
                partialRecord[col.title] = (record as Record<string, any>)[col.title as string]
              }
              return partialRecord
            }, {} as Record<string, any>),
          }
        }

        // update only new/duplicated/renamed columns value if `onlyNewColumns` is true
        if (onlyNewColumns) {
          const pendingLtarTitles = new Set(
            rowStore.pendingLtarOps.value.map(
              (o) => (meta.value.columns as ColumnType[] | undefined)?.find((c) => c.id === o.columnId)?.title,
            ),
          )
          record = Object.keys(record).reduce((acc, curr) => {
            if (!Object.prototype.hasOwnProperty.call(row.value.row, curr)) {
              acc[curr] = record[curr]
            } else if (pendingLtarTitles.has(curr)) {
              // row.row already has the queued link edits; withPendingLtarOps re-applies them to the saved value.
              acc[curr] = row.value.oldRow?.[curr] ?? record[curr]
            } else {
              acc[curr] = row.value.row[curr]
            }
            return acc
          }, {} as Record<string, any>)
        }

        Object.assign(row.value, {
          row: withPendingLtarOps(record),
          oldRow: { ...record },
          rowMeta: {
            ...row.value.rowMeta,
          },
        })
      } catch (e: any) {
        message.error(`${t('msg.error.errorLoadingRecord')}`)
      }
    }

    const deleteRowById = async (rowId?: string) => {
      try {
        const recordId = rowId ?? extractPkFromRow(row.value.row, meta.value.columns as ColumnType[])

        const res: { message?: string[] } | number = await $api.dbTableRow.delete(
          NOCO,
          meta.value?.base_id ?? (base.value.id as string),
          meta.value.id as string,
          encodeURIComponent(recordId),
        )

        if (res.message) {
          message.info(
            `Record delete failed: ${`Unable to delete record with ID ${rowId} because of the following:
              \n${res.message.join('\n')}.\n
              Clear the data first & try again`})}`,
          )
          return false
        }
      } catch (e: any) {
        message.error(`${t('msg.error.deleteFailed')}: ${await extractSdkResponseErrorMsg(e)}`)
      }
    }

    const processedAudits = computed(() => {
      const result: typeof audits.value = []

      try {
        const allAudits = JSON.parse(JSON.stringify(audits.value))

        for (const audit of allAudits) {
          if (audit.op_type !== 'DATA_UPDATE' && audit.op_type !== 'DATA_CASCADE_UPDATE') {
            result.push(audit)
            continue
          }

          const details = JSON.parse(audit.details)

          for (const columnKey of Object.keys(details.data || {})) {
            if (!details.column_meta?.[columnKey]) {
              delete details.data[columnKey]
              delete details.old_data[columnKey]
              delete details.column_meta[columnKey]
              continue
            }

            if (
              ['CreatedTime', 'CreatedBy', 'LastModifiedTime', 'LastModifiedBy'].includes(details.column_meta?.[columnKey]?.type)
            ) {
              delete details.data[columnKey]
              delete details.old_data[columnKey]
              delete details.column_meta[columnKey]
              continue
            }
          }

          dropNoopRecordAuditFields(details)

          if (Object.values(details.column_meta || {}).length > 0) {
            audit.details = JSON.stringify(details)
            result.push(audit)
          }
        }
      } catch (e) {
        console.error(e)
      }

      return result
    })

    const consolidatedAudits = computed(() => {
      const result: typeof audits.value = []

      const applyLinkAuditValue = (detail: any, refRowId: string, value: string, type: 'link' | 'unlink') => {
        if (!detail.consolidated_ref_display_values_links) detail.consolidated_ref_display_values_links = []
        if (!detail.consolidated_ref_display_values_unlinks) detail.consolidated_ref_display_values_unlinks = []

        if (type === 'link') {
          if (!detail.consolidated_ref_display_values_unlinks.find((it: any) => it.refRowId === refRowId)) {
            if (!detail.consolidated_ref_display_values_links.find((it: any) => it.refRowId === refRowId)) {
              detail.consolidated_ref_display_values_links.push({ refRowId, value })
            }
          } else {
            detail.consolidated_ref_display_values_unlinks.splice(
              detail.consolidated_ref_display_values_unlinks.findIndex((it: any) => it.refRowId === refRowId),
              1,
            )
          }
        } else {
          if (!detail.consolidated_ref_display_values_links.find((it: any) => it.refRowId === refRowId)) {
            if (!detail.consolidated_ref_display_values_unlinks.find((it: any) => it.refRowId === refRowId)) {
              detail.consolidated_ref_display_values_unlinks.push({ refRowId, value })
            }
          } else {
            detail.consolidated_ref_display_values_links.splice(
              detail.consolidated_ref_display_values_links.findIndex((it: any) => it.refRowId === refRowId),
              1,
            )
          }
        }
      }

      try {
        const allAudits = JSON.parse(JSON.stringify(processedAudits.value))

        while (allAudits.length > 0) {
          const current = allAudits.shift()!
          if (current.op_type === 'DATA_LINK' || current.op_type === 'DATA_UNLINK') {
            const last = result.findLast((it) => it.op_type === 'DATA_LINK' || it.op_type === 'DATA_UNLINK')
            const details = JSON.parse(current.details)
            if (!last) {
              applyLinkAuditValue(
                details,
                details.ref_row_id,
                details.ref_display_value,
                current.op_type === 'DATA_LINK' ? 'link' : 'unlink',
              )
              current.details = JSON.stringify(details)
              result.push(current)
            } else {
              const lastDetails = JSON.parse(last.details)
              if (
                last.user === current.user &&
                auditOriginKey(last) === auditOriginKey(current) &&
                dayjs(current.created_at).diff(dayjs(last.created_at), 'second') <= 30 &&
                lastDetails.link_field_id === details.link_field_id &&
                lastDetails.ref_table_title === details.ref_table_title
              ) {
                applyLinkAuditValue(
                  lastDetails,
                  details.ref_row_id,
                  details.ref_display_value,
                  current.op_type === 'DATA_LINK' ? 'link' : 'unlink',
                )
                if (
                  lastDetails.consolidated_ref_display_values_links?.length > 0 ||
                  lastDetails.consolidated_ref_display_values_unlinks?.length
                ) {
                  last.details = JSON.stringify(lastDetails)
                } else {
                  result.pop()
                }
              } else {
                applyLinkAuditValue(
                  details,
                  details.ref_row_id,
                  details.ref_display_value,
                  current.op_type === 'DATA_LINK' ? 'link' : 'unlink',
                )
                current.details = JSON.stringify(details)
                result.push(current)
              }
            }
          } else if (current.op_type === 'DATA_UPDATE' || current.op_type === 'DATA_CASCADE_UPDATE') {
            const last = result.findLast((it) => it.op_type === current.op_type)
            if (
              !last ||
              last.user !== current.user ||
              auditOriginKey(last) !== auditOriginKey(current) ||
              dayjs(current.created_at).diff(dayjs(last.created_at), 'second') > 30
            ) {
              result.push(current)
              continue
            }
            const lastDetails = JSON.parse(last.details)
            mergeRecordUpdateAuditDetails(lastDetails, JSON.parse(current.details))
            if (Object.keys(lastDetails.column_meta).length > 0) {
              last.details = JSON.stringify(lastDetails)
            } else {
              result.splice(result.lastIndexOf(last), 1)
            }
          } else {
            result.push(current)
          }
        }
      } catch (e) {
        console.error(e)
      }

      return result
    })

    const auditCommentGroups = computed(() => {
      const adts = [...consolidatedAudits.value].map((it) => ({
        user: it.user,
        displayName: it.created_display_name,
        displayNameShort: it.created_display_name_short,
        created_at: it.created_at,
        type: 'audit',
        audit: it,
      }))

      const cmnts = [...comments.value].map((it) => ({
        ...it,
        user: it.created_by_email,
        displayName: it.created_display_name,
        displayNameShort: it.created_display_name_short,
        type: 'comment',
      }))

      const groups = [...adts, ...cmnts]

      return groups.sort((a, b) => {
        return dayjs(a.created_at).isBefore(dayjs(b.created_at)) ? -1 : 1
      })
    })

    const baseRoles = computedAsync(async () => {
      // if active base id and meta base id is different, then extract the base roles of the meta base
      if (meta.value?.base_id !== base.value?.id) {
        return await basesStore.getBaseRoles(meta.value?.base_id, {
          skipUpdatingUser: true,
        })
      }
    })

    const activeDataListener = ref<string | null>(null)
    const activeCommentListener = ref<string | null>(null)

    watch(
      meta,
      (newMeta, oldMeta) => {
        if (newMeta?.fk_workspace_id && newMeta?.base_id && newMeta?.id) {
          if (oldMeta?.id && oldMeta.id === newMeta.id) return

          if (activeDataListener.value) {
            $ncSocket.offMessage(activeDataListener.value)
          }

          if (activeCommentListener.value) {
            $ncSocket.offMessage(activeCommentListener.value)
          }

          activeDataListener.value = $ncSocket.onMessage(
            dataEventSubscriptionKey(newMeta, interfaceDataApi),
            function onDataEvent(data: DataPayload) {
              // Bulk writes (e.g. a workflow's Update record step) wrap per-row events.
              if (data.action === 'bulk') {
                if (Array.isArray(data.rows)) data.rows.forEach(onDataEvent)
                return
              }

              const { id, action, payload } = data

              const activePk = extractPkFromRow(row.value.row, meta.value?.columns as ColumnType[])

              if (`${id}` === activePk) {
                if (action === 'update') {
                  try {
                    if (payload) {
                      // Merge payload with local row, but preserve locally changed columns
                      const mergedRow = { ...row.value.row, ...payload }
                      // oldRow keeps the last server values, so a full-row payload only flags fields it changed
                      const mergedOldRow = { ...row.value.oldRow, ...payload }
                      for (const col of changedColumns.value) {
                        if (Object.prototype.hasOwnProperty.call(row.value.row, col)) {
                          mergedRow[col] = row.value.row[col]
                          if (!Object.prototype.hasOwnProperty.call(payload, col)) continue
                          if (deepCompare(row.value.row[col], payload[col])) {
                            delete localOnlyChanges.value[col]
                          } else if (!deepCompare(row.value.oldRow?.[col], payload[col])) {
                            localOnlyChanges.value[col] = payload[col]
                          }
                        }
                      }
                      Object.assign(row.value, {
                        // keep link edits still queued for Save visible on top of the incoming links
                        row: withPendingLtarOps(mergedRow),
                        oldRow: mergedOldRow,
                      })
                      // Do NOT clear changedColumns here, as we want to preserve local changes
                    } else {
                      console.warn('No payload provided for update action')
                    }
                  } catch (e) {
                    console.error('Failed to update cached row on socket event', e)
                  }
                } else if (action === 'delete') {
                  isRecordDeleted.value = true
                }
              }
            },
          )

          activeCommentListener.value = $ncSocket.onMessage(
            `${EventType.COMMENT_EVENT}:${newMeta.fk_workspace_id}:${newMeta.base_id}:${newMeta.id}`,
            (data: CommentPayload) => {
              const { action, id, payload } = data

              if (primaryKey.value && `${id}` === `${primaryKey.value}`) {
                const commentId = payload.id

                if (action === 'reaction') {
                  reactions.value = { ...reactions.value, [commentId]: payload.reactions ?? [] }
                  return
                }

                const user = baseUsers.value.find((u) => u.id === payload.created_by)
                const resolvedUser = payload.resolved_by ? baseUsers.value.find((u) => u.id === payload.resolved_by) : undefined
                const finalPayload = {
                  ...payload,
                  created_display_name: user?.display_name,
                  created_display_name_short: extractUserDisplayNameOrEmail(user),
                  created_by_email: user?.email,
                  created_by_meta: user?.meta,
                  resolved_display_name: resolvedUser?.display_name,
                  resolved_display_name_short: extractUserDisplayNameOrEmail(resolvedUser),
                  resolved_by_meta: resolvedUser?.meta,
                }

                if (action === 'add') {
                  comments.value.push(finalPayload)
                } else if (action === 'update') {
                  const index = comments.value.findIndex((comment) => comment.id === commentId)
                  if (index !== -1) {
                    comments.value[index] = finalPayload
                  }
                } else if (action === 'delete') {
                  comments.value = comments.value.filter((comment) => comment.id !== commentId)
                }
              }
            },
          )
        }
      },
      { immediate: true },
    )

    const unsubscribeActiveChannels = (): void => {
      ;[activeDataListener.value, activeCommentListener.value].filter(Boolean).forEach((channel) => {
        $ncSocket.offMessage(channel!)
      })
    }

    onBeforeUnmount(() => {
      unsubscribeActiveChannels()
    })

    return {
      ...rowStore,
      loadComments,
      deleteComment,
      loadAudits,
      isAuditEnabled,
      comments,
      audits,
      auditFilter,
      auditPeople,
      auditFields,
      isAuditLoading,
      clearColumns,
      auditCommentGroups,
      consolidatedAudits,
      hasMoreAudits,
      loadMoreAudits,
      resetAuditPages,
      loadNewerAudits,
      resolveComment,
      isCommentsLoading,
      saveComment,
      requestedSidebarFeed,
      isYou,
      commentsDrawer,
      row,
      deleteRowById,
      displayValue,
      save,
      isSaving,
      formatSaveError,
      changedColumns,
      hasLtarChanges: rowStore.hasLtarChanges,
      heldLtarBlueprints,
      pendingLtarOps: rowStore.pendingLtarOps,
      localOnlyChanges,
      takeRemoteChanges,
      isRecordDeleted,
      conflictingColumns,
      confirmOverwriteConflicts,
      onFieldInput: fieldInputHook.on,
      notifyFieldInput: fieldInputHook.trigger,
      loadRow,
      primaryKey,
      saveRowAndStay,
      updateComment,
      baseRoles,
      fieldsFromParent,
      fields,
      hiddenFields,
      isAllowedAddNewRecord,
      getIsAllowedEditField,
      meta,
    }
  },
  'expanded-form-store',
)

// The non-throw consumer is exported too: hosts that may mount OUTSIDE an
// expanded form (e.g. the comment typing indicator inside the interface
// record sidebar) probe for the store and degrade gracefully.
export { useProvideExpandedFormStore, useExpandedFormStore }

export function useExpandedFormStoreOrThrow() {
  const expandedFormStore = useExpandedFormStore()

  if (expandedFormStore == null) throw new Error('Please call `useExpandedFormStore` on the appropriate parent component')

  return expandedFormStore
}
