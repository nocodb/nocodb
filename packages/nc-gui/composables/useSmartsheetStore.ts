import type { ColumnType, FilterType, KanbanType, SearchState, SortType, TableType, ViewType } from 'nocodb-sdk'
import {
  NcApiVersion,
  ViewLockType,
  ViewTypes,
  extractFilterFromXwhere,
  getFirstNonPersonalView,
  isSystemColumn,
} from 'nocodb-sdk'
import type { Ref } from 'vue'
import type { CanvasEditEnabledType } from '~/lib/types'
import { validateRowFilters } from '~/utils/dataUtils'
import { isInterfaceSyntheticViewId } from '~/lib/interfaceData'
import { flattenFiltersForEval, hasViewerScopedFilter, hasViewerZoneDateFilter } from '~/utils/realtimeUtils'

// Saved-filter loads for roles below Editor, shared by the store instances of one view.
const VIEWER_FILTER_LOAD_SHARE_MS = 1000
const recentViewerFilterLoads = new Map<string, { at: number; list: Promise<FilterType[]> }>()

const [useProvideSmartsheetStore, useSmartsheetStore] = useInjectionState(
  (
    // _view is deprecated, we use viewsStore instead
    _view: Ref<ViewType | undefined>,
    meta: Ref<TableType | KanbanType | undefined>,
    shared = false,
    initialSorts?: Ref<SortType[]>,
    initialFilters?: Ref<FilterType[]>,
    /**
     * Interface LTAR "Show as = View" embeds mount a smartsheet tree INSIDE
     * another (the table page behind the record sheet). The bus is app-global
     * by default, so the embed toolbar's reload events (group/filter/search)
     * would also reload the page behind it. An isolated bus keeps the embed's
     * own events to itself while still receiving app-wide broadcasts.
     */
    isolatedEventBus = false,
  ) => {
    /**
     * In shared view mode, `isPublic` will still be false because both
     * `useProvideSmartsheetStore` and `provide(IsPublicInj)` are called at the same
     * component level, so the inject doesn't see the provided value.
     */
    const isPublic = shared ? ref(shared) : inject(IsPublicInj, ref(false))

    const { $api, $eventBus } = useNuxtApp()

    const { internalGet } = useInternalBatch()

    const router = useRouter()
    const route = router.currentRoute

    const { user, isMobileMode, appInfo } = useGlobal()

    const { isUIAllowed } = useRoles()

    const { activeView: globalActiveView, activeNestedFilters, activeSorts, views } = storeToRefs(useViewsStore())

    /**
     * The store normally resolves its view GLOBALLY (views store / shared-view
     * hijack) and ignores `_view` — fine while only one view is mounted at a
     * time. Interface dashboards mount SEVERAL synthetic-view smartsheets at
     * once, where a single global active view cannot work, so in shared mode
     * an explicitly passed view wins and scopes this injection tree to it.
     * Every pre-existing shared caller passes the same object it hijacks into
     * `sharedView`, so behavior there is unchanged. No consumer writes
     * `view.value` (writes go through the views store), so read-only is safe.
     */
    const view = shared && _view ? computed(() => _view.value ?? globalActiveView.value) : globalActiveView

    const baseStore = useBase()

    const { getBaseType } = baseStore

    const { metas } = useMetas()

    const { sqlUis, base, isSharedBase } = storeToRefs(baseStore)

    const sqlUi = computed(() =>
      (meta.value as TableType)?.source_id ? sqlUis.value[(meta.value as TableType).source_id!] : Object.values(sqlUis.value)[0],
    )

    const { search, getValidSearchQueryForColumn } = useFieldQuery()

    // The rows/count requests still running when the search term changes are already superseded —
    // only the last term's result is ever shown. Hand them a signal so the next term can abort them
    // instead of leaving each one to finish its full row materialisation server-side.
    let searchAbortController: AbortController | null = null
    const searchAbortSignal = ref<AbortSignal | undefined>()

    const abortInflightSearchRequests = () => {
      searchAbortController?.abort()
      searchAbortController = new AbortController()
      searchAbortSignal.value = searchAbortController.signal
    }

    abortInflightSearchRequests()

    watch(
      () => [search.value.query, search.value.field] as const,
      ([query], [prevQuery] = []) => {
        // With no query the rows don't depend on the field, and no reload follows a field change —
        // aborting here would kill the view's own initial load. `field` moves on every view open:
        // loadFieldQuery swaps in an empty object and the displayColumn computed writes the PV id.
        if (!query?.trim() && !prevQuery?.trim()) return

        abortInflightSearchRequests()
      },
      // onSelectOption sets `field` and triggers the reload in the same tick, so the new controller
      // has to exist before any caller can read the signal.
      { flush: 'sync' },
    )

    onScopeDispose(() => searchAbortController?.abort())

    const globalEventBus = $eventBus.smartsheetStoreEventBus
    const eventBus = isolatedEventBus ? useEventBus<SmartsheetStoreEvents>(Symbol('nc-smartsheet-store')) : globalEventBus

    if (isolatedEventBus) {
      const forward = (event: SmartsheetStoreEvents, payload?: any) => eventBus.emit(event, payload)
      globalEventBus.on(forward)
      onScopeDispose(() => globalEventBus.off(forward))
    }

    const isLocked = computed(
      () =>
        (view.value?.lock_type === ViewLockType.Personal && user.value?.id !== view.value?.owned_by) ||
        view.value?.lock_type === ViewLockType.Locked,
    )
    const isPkAvail = computed(() => (meta.value as TableType)?.columns?.some((c) => c.pk))
    const isGrid = computed(() => view.value?.type === ViewTypes.GRID)
    const isForm = computed(() => view.value?.type === ViewTypes.FORM)
    const isGallery = computed(() => view.value?.type === ViewTypes.GALLERY)
    const isCalendar = computed(() => view.value?.type === ViewTypes.CALENDAR)
    const isTimeline = computed(() => view.value?.type === ViewTypes.TIMELINE)
    const isGantt = computed(() => view.value?.type === ViewTypes.GANTT)
    const isKanban = computed(() => view.value?.type === ViewTypes.KANBAN)
    const isMap = computed(() => view.value?.type === ViewTypes.MAP)
    const isList = computed(() => view.value?.type === ViewTypes.LIST)
    const isSharedForm = computed(() => isForm.value && shared)
    const isDefaultView = computed(() => {
      const getFirstGridView = getFirstNonPersonalView(views.value, {
        includeViewType: ViewTypes.GRID,
      })

      return getFirstGridView?.id === view.value?.id
    })
    const gridEditEnabled = ref<CanvasEditEnabledType>(null)

    const isExternalSource = computed(
      () => !!base.value?.sources?.some((s) => s.id === (meta.value as TableType)?.source_id && !s.is_meta && !s.is_local),
    )

    /**
     * View operations (toolbar, aggregation footer, column reorder, column resize, etc.)
     */
    const isViewOperationsAllowed = computed(() => {
      // Allow view operations in shared base and view
      if (isPublic.value || isSharedBase.value) return true

      // Allow view operations only for editor and above roles
      return isUIAllowed('viewOperations')
    })

    const isAlreadyShownUpgradeModal = ref(false)

    const aliasColObjMap = computed(() => {
      const colObj = ((meta.value as TableType)?.columns || [])?.reduce((acc, col) => {
        acc[col.title] = col

        return acc
      }, {} as Record<string, ColumnType>)
      return colObj
    })

    const filtersFromUrlParams = computed(() => {
      if (route.value.query.where && !ncIsEmptyObject(aliasColObjMap.value)) {
        return extractFilterFromXwhere(
          { api_version: NcApiVersion.V1, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
          route.value.query.where as string,
          aliasColObjMap.value,
          false,
        )
      }
    })

    const filtersFromUrlParamsReadableErrors = computed(() => {
      return filtersFromUrlParams.value?.errors
        ?.map((e: any) => e?.message)
        .filter(Boolean)
        .join(',')
    })

    const validFiltersFromUrlParams = computed(() => {
      return !filtersFromUrlParams.value?.errors?.length ? filtersFromUrlParams.value?.filters || [] : []
    })

    const whereQueryFromUrl = computed(() => {
      if (filtersFromUrlParams.value?.errors?.length) {
        return
      }

      return route.value.query.where as string
    })

    const totalRowsWithSearchQuery = ref(0)

    const totalRowsWithoutSearchQuery = ref(0)

    const fetchTotalRowsWithSearchQuery = computed(() => {
      return search.value.query?.trim() && !isMobileMode.value && (isGrid.value || isGallery.value)
    })

    // Present only under an interface page — carries the viewer's ephemeral
    // narrowing for the realtime gate below.
    const interfacePageDataApi = inject(InterfacePageDataInj, undefined)

    // Server-side search over every visible field: Postgres grid and gallery views (grouped or
    // not), unless global search is off on the server. Elsewhere the box searches one field, built
    // into `xWhere` below. A plan without global search gets it too, read live up to its own
    // record limit (`plan_limit` past that). CE reads text fields live on any database.
    //
    // Shared views and interface pages stay out deliberately, not for lack of
    // backend support: the server already applies the search to their group
    // queries. Anonymous shared-view traffic would spend the per-base search
    // slots (NC_SEARCH_MAX_CONCURRENT) that members share, and an interface
    // page's viewer scope is an ephemeral per-viewer narrowing that the search
    // predicate would have to AND with correctly. Both need their own design.
    const isAllFieldsSearchSupported = computed(
      () =>
        (!isEeUI || (!!appInfo.value.globalSearchEnabled && baseStore.isPg((meta.value as TableType)?.source_id))) &&
        !isPublic.value &&
        !interfacePageDataApi &&
        (isGrid.value || isGallery.value),
    )

    const isAllFieldsSearch = computed(() => isAllFieldsSearchSupported.value && search.value.field === ALL_FIELDS_SEARCH_FIELD)

    const allFieldsSearchTerm = computed(() => (isAllFieldsSearch.value ? search.value.query?.trim() || '' : ''))

    /** Spread into data/count/aggregate request params alongside `where: xWhere`. */
    const searchQueryParams = computed<{ search?: string; searchTz?: string }>(() =>
      allFieldsSearchTerm.value ? { search: allFieldsSearchTerm.value, searchTz: getSearchTimezone() } : {},
    )

    /** What the grid highlights in loaded cells; only an all-fields search tints and steps through matches. */
    const searchHighlight = computed<ParsedSearchTerm | null>(() => {
      const term = search.value.query?.trim().toLowerCase()
      if (!term || !isAllFieldsSearch.value) return null
      return parseSearchTerm(term)
    })

    /** Grid row (0-based) the toolbar's next/previous last landed on; -1 before the first jump. */
    const searchCursorRow = ref(-1)

    /** Why the last all-fields search returned no or possibly incomplete rows (from its count). */
    const searchState = ref<SearchState>()

    /** Searched count requests in flight; the search box shows a spinner while any run. */
    const searchCountPending = ref(0)

    /** The current term's search timed out or hit the search limit; shown in the search box. */
    const searchError = ref<'timeout' | 'limit'>()

    const xWhere = computed(() => {
      let where

      // if where is already present in the query, use that
      if (whereQueryFromUrl.value) {
        where = whereQueryFromUrl.value
      }

      if (isAllFieldsSearch.value) {
        search.value.isValidFieldQuery = true
        return where
      }

      const col =
        (meta.value as TableType)?.columns?.find(({ id }) => id === search.value.field) ||
        (meta.value as TableType)?.columns?.find((v) => v.pv)

      const searchQuery = search.value.query.trim()

      if (!col || !searchQuery) {
        search.value.isValidFieldQuery = true

        return where
      }

      const colWhereQuery = getValidSearchQueryForColumn(col, searchQuery, meta.value as TableType, {
        getWhereQueryAs: 'string',
      }) as string

      if (!colWhereQuery) {
        search.value.isValidFieldQuery = false
        return where
      }

      search.value.isValidFieldQuery = true

      return `${where ? `${where}~and` : ''}${colWhereQuery}`
    })

    // The active ad-hoc narrowing (URL `where` + toolbar search) parsed into filters. Unlike
    // saved view filters, the server can't know these (per-client), so realtime handlers AND
    // `rowMatchesSearchAndUrl` in client-side on top of the server's matchedViewIds.
    const xWhereFilters = computed<FilterType[]>(() => {
      if (!xWhere.value || ncIsEmptyObject(aliasColObjMap.value)) return []
      const { filters, errors } = extractFilterFromXwhere(
        { api_version: NcApiVersion.V1, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
        xWhere.value,
        aliasColObjMap.value,
        false,
      )
      if (errors?.length) return []
      // `validateRowFilters` rebuilds nesting from id/fk_parent_id and wipes pre-nested
      // `children`, so a grouped clause — an abbreviated-number search, or a grouped URL
      // `where` — evaluates empty unless it is flattened first.
      return flattenFiltersForEval(filters ?? []).map((f) => ({
        ...f,
        value: f.value ? f.value?.toString().replace(/(^%)(.*?)(%$)/, '$2') : f.value,
      }))
    })

    const isSqlView = computed(() => (meta.value as TableType)?.type === 'view')

    const isSyncedTable = computed(() => !!(meta.value as TableType)?.synced)

    const sorts = ref<SortType[]>(unref(initialSorts) ?? [])
    const nestedFilters = ref<FilterType[]>(unref(initialFilters) ?? [])

    // Interface pages: the scoped realtime room only enforces the builder
    // scope — the viewer's ephemeral narrowing (user-filter tab/dropdown
    // selection + ad-hoc Filter-action filters, which ride `filtersArr` on
    // fetches) must be AND-ed client-side, exactly like toolbar search.
    // Flattened for evaluation (`validateRowFilters` wipes pre-nested
    // `children`) and memoized — realtime handlers evaluate per pushed row.
    const interfaceViewerFilters = computed<FilterType[]>(() =>
      interfacePageDataApi
        ? flattenFiltersForEval([...interfacePageDataApi.viewerScopeFilters(), ...(nestedFilters.value ?? [])])
        : [],
    )

    // A realtime update's prevMatchedViewIds covers saved filters only, so with these
    // active the row's previous membership is unknown.
    const hasClientSideRowFilters = computed(
      () => !!(xWhereFilters.value.length || interfaceViewerFilters.value.length || allFieldsSearchTerm.value),
    )

    const rowMatchesSearchAndUrl = (rowPayload: Record<string, any>) => {
      if (!rowMatchesAllFieldsSearch(rowPayload)) return false
      const allFilters = [...xWhereFilters.value, ...interfaceViewerFilters.value]
      if (!allFilters.length) return true
      return validateRowFilters(
        allFilters,
        rowPayload,
        (meta.value as TableType)?.columns as ColumnType[],
        getBaseType((meta.value as TableType)?.source_id),
        metas.value,
        (meta.value as TableType)?.base_id,
        {
          currentUser: user.value,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      )
    }

    const allFilters = ref<FilterType[]>([])

    // The server matches rows to views without a viewer, so a saved filter on `@me` never matches
    // there. Such a view is evaluated here instead, where the viewer is known.
    // `allFilters` is filled by the toolbar's filter menu, which mounts only for roles that can
    // change view settings; below Editor the saved filters are loaded here for the `@me` check.
    const savedFiltersForViewer = ref<FilterType[]>([])

    const loadSavedFiltersForViewer = useDebounceFn(async () => {
      savedFiltersForViewer.value = []
      const viewValue = view.value
      if (!viewValue?.id || isViewOperationsAllowed.value || isInterfaceSyntheticViewId(viewValue.id)) return
      // A shared-view page has no session for the internal API; stores off the page (chat panel) follow its view too.
      if (isPublic.value || route.value.meta?.pageType === 'shared-view') return
      if (!viewValue.fk_workspace_id || !viewValue.base_id) return
      try {
        // Every store instance on the page (tab, expanded-form panel) asks for the same list
        // View ids repeat across bases (managed-app installs, duplicated bases)
        const loadKey = `${viewValue.base_id}:${viewValue.id}`
        let load = recentViewerFilterLoads.get(loadKey)
        if (!load || Date.now() - load.at > VIEWER_FILTER_LOAD_SHARE_MS) {
          load = {
            at: Date.now(),
            list: internalGet(viewValue.fk_workspace_id, viewValue.base_id, {
              operation: 'filterList',
              viewId: viewValue.id,
              includeAllFilters: 'true',
            }).then(({ list }) => (list ?? []) as FilterType[]),
          }
          recentViewerFilterLoads.set(loadKey, load)
        }
        const list = await load.list
        if (view.value?.id === viewValue.id) savedFiltersForViewer.value = list
      } catch {
        // Without them the view falls back to the server's lists, as before.
      }
    }, 100)

    watch([() => view.value?.id, isViewOperationsAllowed], () => loadSavedFiltersForViewer(), { immediate: true })

    const viewerFilterEventListener = (evt: string, payload: { fk_view_id?: string } | undefined) => {
      if (!evt.startsWith('filter_') || payload?.fk_view_id !== view.value?.id) return
      // The shared list predates this change; the instances still share the refetch via the debounce
      if (payload?.fk_view_id) recentViewerFilterLoads.delete(`${view.value?.base_id}:${payload.fk_view_id}`)
      if (!isViewOperationsAllowed.value) loadSavedFiltersForViewer()
    }
    $eventBus.realtimeViewMetaEventBus.on(viewerFilterEventListener)
    onScopeDispose(() => $eventBus.realtimeViewMetaEventBus.off(viewerFilterEventListener))

    const savedViewFilters = computed(() => (allFilters.value.length ? allFilters.value : savedFiltersForViewer.value))

    const isViewerScopedView = computed(() => hasViewerScopedFilter(savedViewFilters.value))

    const hasZonelessDateFilter = computed(() =>
      hasViewerZoneDateFilter(savedViewFilters.value, ((meta.value as TableType)?.columns ?? []) as ColumnType[]),
    )

    const rowMatchesViewerScopedFilters = (rowPayload: Record<string, any>) =>
      validateRowFilters(
        savedViewFilters.value,
        rowPayload,
        (meta.value as TableType)?.columns as ColumnType[],
        getBaseType((meta.value as TableType)?.source_id),
        metas.value,
        (meta.value as TableType)?.base_id,
        {
          currentUser: user.value,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      )

    watch(
      sorts,
      () => {
        activeSorts.value = sorts.value
      },
      {
        immediate: true,
      },
    )

    watch(
      nestedFilters,
      () => {
        activeNestedFilters.value = nestedFilters.value
      },
      {
        immediate: true,
      },
    )

    const viewColumnsMap = reactive<Record<string, Record<string, any>[]>>({})
    const pendingRequests = new Map()
    // Bumped by view_column events, so a request started before one doesn't cache stale columns
    const viewColumnsGeneration = new Map<string, number>()

    const getViewColumnsKey = (baseId: string, viewId: string) => `${baseId}:${viewId}`

    const getViewColumns = async (baseId: string, viewId: string) => {
      if (isPublic.value) return []

      const key = getViewColumnsKey(baseId, viewId)

      if (viewColumnsMap[key]) return viewColumnsMap[key]

      if (pendingRequests.has(key)) {
        return pendingRequests.get(key)
      }

      const generation = viewColumnsGeneration.get(key) ?? 0
      const isCurrent = () => (viewColumnsGeneration.get(key) ?? 0) === generation

      const promise = (async () => {
        try {
          const workspaceId = base.value?.fk_workspace_id
          if (!workspaceId) {
            throw new Error('Workspace ID not found')
          }
          // Always use internal API for consistency and cross-base support
          const result = await internalGet(workspaceId, baseId, {
            operation: 'viewColumnList',
            viewId,
          })
          const list = result?.list ?? []
          if (isCurrent()) {
            viewColumnsMap[key] = list
            pendingRequests.delete(key)
          }
          return list
        } catch (error) {
          if (isCurrent()) pendingRequests.delete(key)
          throw error
        }
      })()

      pendingRequests.set(key, promise)

      return promise
    }

    // A view's fields changed: drop its cached columns so the next read refetches
    const viewColumnsEventListener = (evt: string, payload: { fk_view_id?: string } | undefined) => {
      if ((evt !== 'view_column_update' && evt !== 'view_column_refresh') || !payload?.fk_view_id) return
      const suffix = `:${payload.fk_view_id}`
      for (const key of new Set([...Object.keys(viewColumnsMap), ...pendingRequests.keys()])) {
        if (!key.endsWith(suffix)) continue
        delete viewColumnsMap[key]
        pendingRequests.delete(key)
        viewColumnsGeneration.set(key, (viewColumnsGeneration.get(key) ?? 0) + 1)
      }
    }
    $eventBus.realtimeViewMetaEventBus.on(viewColumnsEventListener)
    onScopeDispose(() => $eventBus.realtimeViewMetaEventBus.off(viewColumnsEventListener))

    // The fields the server searches: the view's visible ones plus the display value.
    const allFieldsSearchColumns = computed(() => {
      const columns = (meta.value as TableType)?.columns ?? []
      const viewColumns =
        base.value?.id && view.value?.id ? viewColumnsMap[getViewColumnsKey(base.value.id, view.value.id)] : undefined
      const visible = viewColumns?.length ? new Set(viewColumns.filter((vc) => vc.show).map((vc) => vc.fk_column_id)) : undefined
      return columns.filter((c) => c.pv || (!isSystemColumn(c) && (!visible || visible.has(c.id))))
    })

    // The server's displayed-value match, applied to a pushed row.
    function rowMatchesAllFieldsSearch(rowPayload: Record<string, any>) {
      const term = allFieldsSearchTerm.value.toLowerCase()
      if (!term) return true
      const parsed = parseSearchTerm(term)
      return allFieldsSearchColumns.value.some((c) => valueMatchesSearchTerm(c, rowPayload[c.title!], parsed))
    }

    watch(allFieldsSearchTerm, (term) => {
      if (term && base.value?.id && view.value?.id) getViewColumns(base.value.id, view.value.id).catch(() => {})
    })

    return {
      view,
      meta,
      isLocked,
      $api,
      xWhere,
      isPkAvail,
      isForm,
      isGrid,
      isGallery,
      isKanban,
      isMap,
      isList,
      isCalendar,
      isTimeline,
      isGantt,
      isSharedForm,
      sorts,
      nestedFilters,
      isSqlView,
      eventBus,
      sqlUi,
      allFilters,
      isDefaultView,
      viewColumnsMap,
      getViewColumns,
      isExternalSource,
      isAlreadyShownUpgradeModal,
      filtersFromUrlParams,
      filtersFromUrlParamsReadableErrors,
      whereQueryFromUrl,
      validFiltersFromUrlParams,
      rowMatchesSearchAndUrl,
      hasClientSideRowFilters,
      isViewerScopedView,
      hasZonelessDateFilter,
      rowMatchesViewerScopedFilters,
      isSyncedTable,
      totalRowsWithSearchQuery,
      totalRowsWithoutSearchQuery,
      fetchTotalRowsWithSearchQuery,
      gridEditEnabled,
      getValidSearchQueryForColumn,
      searchAbortSignal,
      isAllFieldsSearchSupported,
      isAllFieldsSearch,
      searchQueryParams,
      searchHighlight,
      searchCursorRow,
      searchState,
      searchCountPending,
      searchError,
      isViewOperationsAllowed,
    }
  },
  'smartsheet-store',
)

export { useProvideSmartsheetStore, useSmartsheetStore }

export function useSmartsheetStoreOrThrow() {
  const state = useSmartsheetStore()

  if (!state) throw new Error('Please call `useProvideSmartsheetStore` on the appropriate parent component')

  return state
}
