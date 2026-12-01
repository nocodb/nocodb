import {
  type ColumnType,
  CommonAggregations,
  type FilterType,
  type GridType,
  type LinkToAnotherRecordType,
  type LookupType,
  type TableType,
  type ViewType,
  isColumnInError,
  isGroupUtilizationOrderActive,
  isSupportedDisplayValueColumn,
  parseProp,
} from 'nocodb-sdk'
import { GROUP_BY_MAX_LEVELS, UITypes, isLinksOrLTAR } from 'nocodb-sdk'
import type { Ref } from 'vue'
import type { Group } from '../lib/types'
import type { InterfacePageDataApi } from '../lib/interfaceData'
import {
  findKeyColor,
  isTimelineGroupSplit,
  rankSplitUserRows,
  splitGroupLabel,
  splitGroupRows,
  splitGroupValue,
  valueToTitle,
} from '../utils/groupbyUtils'

const excludedGroupingUidt = [UITypes.Attachment, UITypes.QrCode, UITypes.Barcode, UITypes.Button]

// Split groups are built from every combination, fetched page by page up to a cap.
const SPLIT_GROUP_FETCH_LIMIT = 1000

const SPLIT_GROUP_MAX_COMBINATIONS = 10000
// The server ranks at most this many groups by utilization (MAX_UTILIZATION_GROUPS).
const RANKED_GROUP_MAX = 10000

const [useProvideViewGroupBy, useViewGroupBy] = useInjectionState(
  (
    view: Ref<ViewType | undefined>,
    meta: Ref<TableType | undefined> | ComputedRef<TableType | undefined>,
    where?: ComputedRef<string | undefined>,
    isPublic = false,
    /**
     * Interface-page data adapter. Normally resolved via `InterfacePageDataInj`,
     * but the interface wrapper both provides that token AND calls this
     * provider from the same component instance — and `inject()` can't see a
     * same-instance `provide()` — so it must pass the adapter explicitly.
     */
    interfaceDataApiParam?: InterfacePageDataApi,
    /** Same-instance-provide workaround as the adapter — the interface hosts' own reload hook. */
    reloadData?: () => void,
  ) => {
    const groupByLimit = GROUP_BY_MAX_LEVELS

    const { t, te } = useI18n()

    const { api } = useApi()

    const { internalGet } = useInternalBatch()

    const { appInfo } = useGlobal()

    // Disabled group-bys are only honored when the toggle feature is
    // available (mirrors Filter.supportToggle: when blocked, apply everything).
    const { blockToggleGroupBy } = useEeConfig()

    const { base } = storeToRefs(useBase())

    const { sharedView, fetchSharedViewData, fetchBulkAggregatedData } = useSharedView()

    const { gridViewCols } = useViewColumnsOrThrow()

    const { getEvaluatedRowMetaRowColorInfo } = useViewRowColorRender()

    const { getMeta, getPartialMeta, metas } = useMetas()

    const sharedViewPassword = inject(SharedViewPasswordInj, ref(null))

    /**
     * Present when mounted inside an interface page — group/row loads are
     * routed through the adapter (interface-scoped ops) instead of the view /
     * shared-view endpoints, and view-scoped extras (aggregations, comment
     * counts) are skipped.
     */
    const interfaceDataApi = interfaceDataApiParam ?? inject(InterfacePageDataInj, undefined)

    const { hasPersonalViewPermission } = usePersonalViewPermissions(view)
    const canSyncGroupBy = hasPersonalViewPermission('groupBySync')

    const localGroupBy = ref<{ column: ColumnType; sort: string; order: number; enabled?: boolean }[] | null>(null)

    // Full synced list — includes disabled group-bys (with their `enabled` flag).
    // The query/render driver `groupBy` filters out disabled ones below.
    const syncedGroupBy = computed<{ column: ColumnType; sort: string; order?: number; enabled?: boolean }[]>(() => {
      const tempGroupBy: { column: ColumnType; sort: string; order?: number; enabled?: boolean }[] = []
      Object.values(gridViewCols.value).forEach((col) => {
        if (col.group_by) {
          const column = meta?.value?.columns?.find((f) => f.id === col.fk_column_id)
          if (column) {
            tempGroupBy.push({
              column,
              sort: col.group_by_sort || 'asc',
              order: col.group_by_order || 1,
              // normalize across DBs: both `false` and `0` mean disabled
              enabled: col.group_by_enabled !== false && col.group_by_enabled !== 0,
            })
          }
        }
      })
      tempGroupBy.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
      return tempGroupBy
    })

    const groupBy = computed<{ column: ColumnType; sort: string; order?: number; enabled?: boolean }[]>(() => {
      // null = no override (use synced), [] = override with empty (no grouping)
      const source =
        localGroupBy.value !== null
          ? localGroupBy.value.map((e, i) => ({
              column: e.column,
              sort: e.sort,
              order: e.order || i + 1,
              enabled: e.enabled,
            }))
          : syncedGroupBy.value

      // Honor disabled group-bys only when the toggle feature is available
      // (mirrors Filter.supportToggle: when blocked, apply everything).
      return blockToggleGroupBy.value ? source : source.filter((g) => g.enabled !== false)
    })

    const isGroupBy = computed(() => !!groupBy.value.length)

    const hideEmptyGroups = ref(parseProp((view.value?.view as GridType)?.meta).hide_empty_groups || false)

    watch(
      () => (view.value?.view as GridType)?.meta,
      (newMeta) => {
        hideEmptyGroups.value = parseProp(newMeta).hide_empty_groups || false
      },
    )

    const { isUIAllowed } = useRoles()

    const { sorts, nestedFilters, eventBus } = useSmartsheetStoreOrThrow()

    const injectedReloadHook = inject(ReloadViewDataHookInj, createEventHook())
    // Groups are rebuilt, so not in place, but without the loader
    const reloadViewData = reloadData ?? (() => injectedReloadHook?.trigger({ shouldShowLoading: false }))

    const groupByGroupLimit = computed(() => {
      return appInfo.value.defaultGroupByLimit?.limitGroup || 25
    })

    const groupByRecordLimit = computed(() => {
      return appInfo.value.defaultGroupByLimit?.limitRecord || 10
    })

    const unsupportedLookups = ref<string[]>([])

    const fieldsToGroupBy = computed(() => {
      return deepClone(meta?.value?.columns || []).map((field) => {
        if (
          isColumnInError(field) ||
          (field.uidt === UITypes.Lookup && field.id && unsupportedLookups.value.includes(field.id)) ||
          excludedGroupingUidt.includes(field.uidt as UITypes)
        ) {
          field.ncItemDisabled = true
          field.ncItemTooltip = isColumnInError(field)
            ? t('tooltip.groupingNotSupportedForFieldsWithErrors')
            : t('tooltip.groupingNotSupportedForField', { type: getColumnTypeI18nName(field, t, te) })
        } else {
          field.ncItemDisabled = false
          field.ncItemTooltip = ''
        }

        return field
      })
    })

    const rootGroup = ref<Group>({
      key: 'root',
      color: 'root',
      count: 0,
      column: {} as any,
      nestedIn: [],
      aggregations: {},
      paginationData: { page: 1, pageSize: groupByGroupLimit.value },
      nested: true,
      children: [],
      root: true,
    })

    async function groupWrapperChangePage(page: number, groupWrapper?: Group) {
      groupWrapper = groupWrapper || rootGroup.value

      if (!groupWrapper) return

      groupWrapper.paginationData.page = page
      await loadGroups(
        {
          offset: (page - 1) * (groupWrapper.paginationData.pageSize || groupByGroupLimit.value),
        } as any,
        groupWrapper,
      )
    }

    const formatData = (list: Record<string, any>[]) =>
      list.map((row) => ({
        row: { ...row },
        oldRow: { ...row },
        rowMeta: {
          ...getEvaluatedRowMetaRowColorInfo(row),
        },
      }))

    // Date-axis bars (Timeline / Gantt) read the colour stamped onto `rowMeta`
    // at load time, so a colour-config change must re-stamp the loaded grouped
    // rows — the flat stores do the same on these events. No-op when the tree
    // is empty (e.g. the canvas grid).
    function reStampGroupRowColors(group: Group) {
      if (group.rows?.length) {
        group.rows = group.rows.map((row) => {
          Object.assign(row.rowMeta, getEvaluatedRowMetaRowColorInfo(row.row))
          return row
        })
      }

      for (const child of group.children ?? []) {
        reStampGroupRowColors(child)
      }
    }

    function onGroupRowColorEvent(event: SmartsheetStoreEvents) {
      if (![SmartsheetStoreEvents.TRIGGER_RE_RENDER, SmartsheetStoreEvents.ON_ROW_COLOUR_INFO_UPDATE].includes(event)) {
        return
      }

      reStampGroupRowColors(rootGroup.value)
    }

    eventBus.on(onGroupRowColorEvent)

    onBeforeUnmount(() => {
      eventBus.off(onGroupRowColorEvent)
    })

    const colors = ref(enumColor.light)

    const nextGroupColor = ref(colors.value[0])

    const getNextColor = () => {
      const tempColor = nextGroupColor.value
      const index = colors.value.indexOf(nextGroupColor.value)
      if (index === colors.value.length - 1) {
        nextGroupColor.value = colors.value[0]
      } else {
        nextGroupColor.value = colors.value[index + 1]
      }
      return tempColor
    }

    // The legacy where parser can't read these in a value; such levels go as filter objects.
    const isUnsafeWhereValue = (curr: GroupNestedIn) =>
      curr.key !== GROUP_BY_VARS.NULL &&
      curr.column_uidt !== UITypes.Checkbox &&
      ![UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy].includes(curr.column_uidt as UITypes) &&
      ![UITypes.Date, UITypes.DateTime, UITypes.CreatedTime, UITypes.LastModifiedTime].includes(curr.column_uidt as UITypes) &&
      !(curr.split && curr.splitId !== undefined) &&
      /[\n\r()~]/.test(curr.split ? `${splitGroupValue(curr.key) ?? ''}` : curr.key ?? '')

    const calculateNestedFilterArr = (nestedIn: GroupNestedIn[]): FilterType[] =>
      nestedIn.filter(isUnsafeWhereValue).map((curr) => ({
        fk_column_id: curr.column_id,
        comparison_op: curr.split ? 'eq' : 'gb_eq',
        value: curr.split ? splitGroupValue(curr.key) : curr.key,
      }))

    /** View filters (unless synced) plus the group levels the where string can't carry. */
    const filtersFor = (nestedIn: GroupNestedIn[], includeViewFilters = true) => [
      ...(includeViewFilters ? nestedFilters.value ?? [] : []),
      ...calculateNestedFilterArr(nestedIn),
    ]

    const filterArrJsonFor = (nestedIn: GroupNestedIn[]) => {
      const filters = filtersFor(nestedIn, !isUIAllowed('filterSync'))
      return isUIAllowed('filterSync') && !filters.length ? {} : { filterArrJson: JSON.stringify(filters) }
    }

    const calculateNestedWhere = (nestedIn: GroupNestedIn[], existing = '') => {
      return nestedIn.reduce((acc, curr) => {
        if (isUnsafeWhereValue(curr)) return acc
        if (curr.key === GROUP_BY_VARS.NULL && curr.split && curr.column_uidt === UITypes.Links) {
          // A Links field holds a count: nobody linked is 0, not null.
          acc += `${acc.length ? '~and' : ''}(${curr.title},eq,0)`
        } else if (curr.key === GROUP_BY_VARS.NULL) {
          acc += `${acc.length ? '~and' : ''}(${curr.title},gb_null)`
        } else if (curr.split && curr.splitId !== undefined) {
          // One linked record among several sharing a display value.
          acc += `${acc.length ? '~and' : ''}(${curr.title}.Id,eq,${curr.splitId})`
        } else if (curr.split) {
          // Rows that contain this value, alongside any others.
          const value = splitGroupValue(curr.key)
          acc +=
            curr.column_uidt === UITypes.User
              ? `${acc.length ? '~and' : ''}(${curr.title},anyof,${value?.id})`
              : `${acc.length ? '~and' : ''}(${curr.title},eq,${value})`
        } else if (curr.column_uidt === UITypes.Checkbox) {
          acc += `${acc.length ? '~and' : ''}(${curr.title},${curr.key === GROUP_BY_VARS.TRUE ? 'checked' : 'notchecked'})`
        } else if (
          [UITypes.Date, UITypes.DateTime, UITypes.CreatedTime, UITypes.LastModifiedTime].includes(curr.column_uidt as UITypes)
        ) {
          acc += `${acc.length ? '~and' : ''}(${curr.title},gb_eq,exactDate,${curr.key})`
        } else if ([UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy].includes(curr.column_uidt as UITypes)) {
          try {
            const value = JSON.parse(curr.key)
            acc += `${acc.length ? '~and' : ''}(${curr.title},gb_eq,${(Array.isArray(value) ? value : [value])
              .map((v: any) => v.id)
              .join(',')})`
          } catch (e) {
            console.error(e)
          }
        } else {
          acc += `${acc.length ? '~and' : ''}(${curr.title},gb_eq,${curr.key})`
        }
        return acc
      }, existing)
    }

    const getSortParams = (sort: string) => {
      if (sort === 'asc') {
        return '+'
      } else if (sort === 'desc') {
        return '-'
      } else if (sort === 'count-asc') {
        return '~+'
      } else if (sort === 'count-desc') {
        return '~-'
      }
    }

    const processGroupData = async (response: any, group?: Group) => {
      group = group || rootGroup.value

      const groupby = groupBy.value[group.nestedIn.length]

      if (!groupby) return group

      const tempList: Group[] = response.list
        .reduce((acc: Group[], curr: Record<string, any>) => {
          const keyExists = acc.find(
            (a) => a.key === valueToTitle(curr[groupby.column.column_name!] ?? curr[groupby.column.title!], groupby.column),
          )
          if (keyExists) {
            keyExists.count += +curr.count
            keyExists.paginationData = {
              page: 1,
              pageSize: group.paginationData.pageSize || groupByGroupLimit.value,
              totalRows: keyExists.count,
            }
            return acc
          }
          if (groupby.column.title && groupby.column.uidt) {
            acc.push({
              key: valueToTitle(curr[groupby.column.title!], groupby.column),
              column: groupby.column,
              count: +curr.count,
              color: findKeyColor(curr[groupby.column.title!], groupby.column, getNextColor),
              nestedIn: [
                ...group!.nestedIn,
                {
                  title: groupby.column.title,
                  column_name: groupby.column.title!,
                  key: valueToTitle(curr[groupby.column.title!], groupby.column),
                  column_uidt: groupby.column.uidt,
                  column_id: groupby.column.id,
                  ...(isTimelineGroupSplit(view.value, groupby.column) ? { split: true } : {}),
                  ...(curr.__nc_split_id !== null && curr.__nc_split_id !== undefined
                    ? { splitId: String(curr.__nc_split_id), splitLabel: String(curr.__nc_split_label ?? '') }
                    : {}),
                },
              ],
              aggregations: curr.aggregations ?? {},
              paginationData: {
                page: 1,
                pageSize:
                  group!.nestedIn.length < groupBy.value.length - 1
                    ? group.paginationData.pageSize || groupByGroupLimit.value
                    : groupByRecordLimit.value,
                totalRows: +curr.count,
              },
              nested: group!.nestedIn.length < groupBy.value.length - 1,
            })
          }
          return acc
        }, [])
        .filter((g: Group) => !hideEmptyGroups.value || g.key !== GROUP_BY_VARS.NULL)

      if (!group.children) group.children = []

      for (const temp of tempList) {
        const keyExists = group.children?.find((a) => a.key === temp.key)
        if (keyExists) {
          temp.paginationData = {
            page: keyExists.paginationData.page || temp.paginationData.page,
            pageSize: keyExists.paginationData.pageSize || temp.paginationData.pageSize,
            totalRows: temp.count,
          }
          // update group
          Object.assign(keyExists, temp)
          continue
        }
        group.children.push(temp)
      }

      group.children = group.children.filter((c) => tempList.find((t) => t.key === c.key))

      if (group.count <= (group.paginationData.pageSize ?? groupByGroupLimit.value)) {
        group.children.sort((a, b) => {
          const orderA = tempList.findIndex((t) => t.key === a.key)
          const orderB = tempList.findIndex((t) => t.key === b.key)
          return orderA - orderB
        })
      }

      group.paginationData = response.pageInfo

      // to cater the case like when querying with a non-zero offset
      // the result page may point to the target page where the actual returned data don't display on
      const expectedPage = Math.max(1, Math.ceil(group.paginationData.totalRows! / group.paginationData.pageSize!))
      if (expectedPage < group.paginationData.page!) {
        await groupWrapperChangePage(expectedPage, group)
      }

      return group
    }

    // Extra query for the top-level group list, set by the view (a timeline's utilization window).
    const groupListParams = ref<(() => Record<string, unknown>) | null>(null)

    // A view and its group list both load the root groups on mount: share one request.
    const groupLoadsInFlight = new WeakMap<Group, Promise<void>>()

    async function loadGroups(
      params: any = {},
      group?: Group,
      options?: {
        triggerChildOnly: boolean
      },
    ) {
      const target = toRaw(group || rootGroup.value)
      const isShareable = !!target && !Object.keys(params ?? {}).length
      const inFlight = isShareable ? groupLoadsInFlight.get(target) : undefined
      if (inFlight) return inFlight
      const load = loadGroupsNow(params, group, options)
      if (isShareable) {
        groupLoadsInFlight.set(target, load)
        load
          .finally(() => {
            if (groupLoadsInFlight.get(target) === load) groupLoadsInFlight.delete(target)
          })
          .catch(() => {})
      }
      return load
    }

    async function loadGroupsNow(
      params: any = {},
      group?: Group,
      _options?: {
        triggerChildOnly: boolean
      },
    ) {
      try {
        group = group || rootGroup.value
        // A public interface page has no base loaded; it fetches through the page instead.
        if ((!base?.value?.id && !interfaceDataApi) || !view.value?.id || !view.value?.fk_model_id || !group) return

        if (groupBy.value.length === 0) {
          group.children = []
          return
        }

        if (group.nestedIn.length > groupBy.value.length) return

        const groupby = groupBy.value[group.nestedIn.length]

        const nestedWhere = calculateNestedWhere(group.nestedIn, where?.value)
        // Same predicate as useInfiniteGroups: every level non-blank, Checkbox skipped.
        const hideEmptyWhere = hideEmptyGroups.value
          ? groupBy.value
              .filter((g) => g?.column?.title && g.column.uidt !== UITypes.Checkbox)
              .map((g) => `(${g.column.title},notblank)`)
              .join('~and')
          : ''
        const effectiveWhere = hideEmptyWhere ? `${nestedWhere}${nestedWhere ? '~and' : ''}${hideEmptyWhere}` : nestedWhere
        if (!groupby || !groupby.column.title) return

        if (!interfaceDataApi && isPublic && !sharedView.value?.uuid) {
          return
        }

        if (isLinksOrLTAR(groupby.column)) {
          const colOptions = groupby.column.colOptions as LinkToAnotherRecordType
          const relatedBaseId = (colOptions.fk_related_base_id || meta.value?.base_id || base.value?.id) as string
          const relatedTableId = colOptions.fk_related_model_id as string
          let relatedTableMeta = await getMeta({ baseId: relatedBaseId, tableIdOrTitle: relatedTableId, disableError: true })
          if (!relatedTableMeta && !isPublic && groupby.column.id) {
            relatedTableMeta = await getPartialMeta(relatedBaseId, groupby.column.id, relatedTableId, {
              workspaceId: base.value?.fk_workspace_id,
              baseId: meta.value?.base_id ?? base.value?.id,
            })
          }
          if (!relatedTableMeta) return
          // Honor the link's custom display value override — server-built group
          // keys use it, and findGroupForRow derives row keys via this prop.
          // Same supported-type guard as the backend's getDisplayValueOfRefTable
          // so client and server fall back to PV in lockstep.
          const displayValueCol = colOptions.fk_display_value_column_id
            ? relatedTableMeta.columns?.find(
                (c) => c.id === colOptions.fk_display_value_column_id && isSupportedDisplayValueColumn(c),
              )
            : undefined
          group.displayValueProp =
            (displayValueCol || relatedTableMeta.columns?.find((c) => c.pv) || relatedTableMeta.columns?.[0])?.title || ''
          group.relatedPkProp = relatedTableMeta.columns?.find((c) => c.pk)?.title
          group.relatedTableMeta = relatedTableMeta
          // load hop metas when the display value is a single-record link
          await resolveDisplayLeafColumn(relatedTableMeta, async (baseId, tableId) =>
            getMeta({ baseId, tableIdOrTitle: tableId, disableError: true }),
          )
        }

        const extraParams = !group.nestedIn.length && !interfaceDataApi ? groupListParams.value?.() ?? {} : {}
        // The server ranks the groups by utilization; split User groups are ranked here.
        const utilizationSetting = Object.keys(extraParams).length
          ? parseProp((view.value?.view as { meta?: unknown } | undefined)?.meta)?.group_by_utilization
          : undefined
        const isRanked = isGroupUtilizationOrderActive(utilizationSetting)

        const isSplit = isTimelineGroupSplit(view.value, groupby.column)
        // A link splits on the server, one group per linked record; a User field splits here.
        const isServerSplit = isSplit && isLinksOrLTAR(groupby.column)
        const groupOffset = isSplit ? 0 : ((group.paginationData.page ?? 0) - 1) * groupByGroupLimit.value
        const groupLimit = isSplit ? SPLIT_GROUP_FETCH_LIMIT : groupByGroupLimit.value

        const fetchGroupPage = async (offset: number) =>
          interfaceDataApi
            ? await interfaceDataApi.fetchGroupBy({
                // A split read pages on its own offset.
                offset: isSplit ? offset : params.offset ?? offset,
                limit: groupLimit,
                where: `${effectiveWhere}`,
                sort: `${getSortParams(groupby.sort)}${groupby.column.title}`,
                column_name: groupby.column.title,
                sortsArr: sorts.value,
                filtersArr: filtersFor(group.nestedIn),
                ...(isServerSplit ? { split_values: true } : {}),
              })
            : !isPublic
            ? await (() => {
                const groupQuery = {
                  offset,
                  limit: groupLimit,
                  ...params,
                  ...extraParams,
                  ...(isSplit ? { offset } : {}),
                  ...(isServerSplit ? { split_values: true } : {}),
                  ...(isUIAllowed('sortSync') ? {} : { sortArrJson: JSON.stringify(sorts.value) }),
                  ...filterArrJsonFor(group.nestedIn),
                  ...searchQueryParams.value,
                  where: `${effectiveWhere}`,
                  sort: `${getSortParams(groupby.sort)}${groupby.column.title}`,
                  column_name: groupby.column.title,
                }
                return groupQuery.search
                  ? searchOperation('dataGroupBy', groupQuery)
                  : api.dbViewRow.groupBy('noco', base.value.id, view.value.fk_model_id, view.value.id, groupQuery as any)
              })()
            : await api.public.dataGroupBy(
                sharedView.value!.uuid!,
                {
                  offset,
                  limit: groupLimit,
                  ...params,
                  ...extraParams,
                  ...(isSplit ? { offset } : {}),
                  ...(isServerSplit ? { split_values: true } : {}),
                  where: effectiveWhere,
                  sort: `${getSortParams(groupby.sort)}${groupby.column.title}`,
                  column_name: groupby.column.title,
                  sortsArr: sorts.value,
                  filtersArr: filtersFor(group.nestedIn),
                },
                {
                  headers: {
                    'xc-password': sharedViewPassword.value,
                  },
                },
              )

        // if (!options?.triggerChildOnly) {
        let response = await fetchGroupPage(groupOffset)

        if (isRanked && !isServerSplit && !groupOffset && 'truncated' in response && response.truncated) {
          message.warning(t('msg.warning.rankedGroupsTruncated', { limit: RANKED_GROUP_MAX }))
        }

        if (isServerSplit) {
          // Keyed by the linked record, so two people sharing a name stay apart.
          let rows: Record<string, any>[] = response.list ?? []
          // The server sends one group past its cap when it cut the list.
          const people = rows.filter((item) => item.__nc_split_id !== null && item.__nc_split_id !== undefined)
          // A ranked list comes already cut, with `truncated` set.
          const cutByServer = 'truncated' in response && !!response.truncated
          if (people.length > SPLIT_GROUP_MAX_COMBINATIONS || cutByServer) {
            message.warning(t('msg.warning.splitGroupsLinkTruncated', { limit: SPLIT_GROUP_MAX_COMBINATIONS }))
            rows = rows.filter((item) => !people.slice(SPLIT_GROUP_MAX_COMBINATIONS).includes(item))
          }
          const list = rows.map((item: Record<string, any>) =>
            item.__nc_split_id === null || item.__nc_split_id === undefined
              ? item
              : {
                  ...item,
                  __nc_split_label: splitGroupValue(item[groupby.column.title!]),
                  [groupby.column.title!]: `${item[groupby.column.title!]}#${item.__nc_split_id}`,
                },
          )
          response = { ...response, list, pageInfo: { page: 1, pageSize: list.length || 1, totalRows: list.length } }
        } else if (isSplit) {
          // A person's group sums every combination they're in, so read them all.
          let combinations = [...(response.list ?? [])]
          let pageInfo = response.pageInfo
          while (
            pageInfo &&
            !pageInfo.isLastPage &&
            response.list?.length &&
            combinations.length < SPLIT_GROUP_MAX_COMBINATIONS
          ) {
            response = await fetchGroupPage(combinations.length)
            combinations = combinations.concat(response.list ?? [])
            pageInfo = response.pageInfo
          }
          if (pageInfo && !pageInfo.isLastPage) {
            message.warning(t('msg.warning.splitGroupsTruncated', { limit: combinations.length }))
          }
          let list = splitGroupRows(combinations, groupby.column)
          if (isRanked) list = rankSplitUserRows(list, groupby.column, utilizationSetting)
          const keys = new Set(list.map((item) => valueToTitle(item[groupby.column.title!], groupby.column)))
          response = { ...response, list, pageInfo: { page: 1, pageSize: keys.size || 1, totalRows: keys.size } }
        }

        group = await processGroupData(response, group)

        if (isRanked && group?.children) {
          // The ranked order, also when a page of groups replaces another.
          const order = new Map<string, number>()
          ;(response.list ?? []).forEach((item: Record<string, any>, i: number) => {
            const key = String(valueToTitle(item[groupby.column.title!], groupby.column))
            if (!order.has(key)) order.set(key, i)
          })
          group.children.sort((a, b) => (order.get(String(a.key)) ?? 0) - (order.get(String(b.key)) ?? 0))
        }

        if (isSplit && group?.children && !isRanked) {
          // Every value's group, in the group-by's order; empty first, as the server sorts it.
          const direction = groupby.sort === 'desc' ? -1 : 1
          group.children.sort((a, b) => {
            if (a.key === GROUP_BY_VARS.NULL || b.key === GROUP_BY_VARS.NULL) {
              return (a.key === GROUP_BY_VARS.NULL ? -1 : 1) * direction
            }
            const label = (g: Group) => g.nestedIn[g.nestedIn.length - 1]?.splitLabel ?? splitGroupLabel(g.key)
            // Same name: by id, so the order holds across reloads.
            const byId = String(a.nestedIn[a.nestedIn.length - 1]?.splitId ?? '').localeCompare(
              String(b.nestedIn[b.nestedIn.length - 1]?.splitId ?? ''),
              undefined,
              { numeric: true },
            )
            return (label(a).localeCompare(label(b)) || byId) * direction
          })
        }
        // }

        // Interface pages have no view-scoped aggregation endpoint — group
        // aggregations are intentionally skipped there (groups render without
        // aggregate footers instead of erroring).
        if (group?.children?.length && !appInfo.value.disableGroupByAggregation && !interfaceDataApi) {
          const aggregationAliasMapper = new AliasMapper()

          const aggregation = Object.values(gridViewCols.value)
            .map((f) => ({
              field: f.fk_column_id!,
              type: f.aggregation ?? CommonAggregations.None,
            }))
            .filter((f) => f.type !== CommonAggregations.None)

          const aggregationParams = (group.children ?? []).map((child) => {
            return {
              where: calculateNestedWhere(child.nestedIn, where?.value),
              alias: aggregationAliasMapper.generateAlias(child.key),
              ...filterArrJsonFor(child.nestedIn),
            }
          })

          let aggResponse = {}

          if (aggregation.length) {
            aggResponse = !isPublic
              ? await api.internal.postOperation(
                  meta.value!.fk_workspace_id!,
                  meta.value!.base_id!,
                  {
                    operation: 'bulkAggregate',
                    tableId: meta.value!.id,
                    viewId: view.value!.id,
                    baseId: meta.value!.base_id!,
                    aggregation,
                  },
                  aggregationParams,
                )
              : await fetchBulkAggregatedData(
                  {
                    aggregation,
                  },
                  aggregationParams,
                )

            await aggregationAliasMapper.process(aggResponse, (originalKey, value) => {
              const child = (group?.children ?? []).find((c) => c.key.toString() === (originalKey as any).toString())
              if (child) {
                Object.assign(child.aggregations, value)
              }
            })
          }
        }
        return true
      } catch (e) {
        console.log(e)
        message.error(await extractSdkResponseErrorMsg(e))
        return false
      }
    }

    /** `lean`: only the view's shown fields, no comment counts (cards that never show them). */
    interface GroupRowsOptions {
      lean?: boolean
    }

    async function fetchGroupRows(group: Group, offset: number, limit: number, params: any = {}, opts: GroupRowsOptions = {}) {
      const nestedWhere = calculateNestedWhere(group.nestedIn, where?.value)

      const query = {
        offset,
        limit,
        where: `${nestedWhere}`,
      }

      return interfaceDataApi
        ? await interfaceDataApi.fetchList({
            offset: query.offset,
            limit: query.limit,
            // search rides `where` (Search-action gated server-side); the
            // group-nesting predicate rides `nestedWhere` (always applied).
            where: where?.value,
            nestedWhere: calculateNestedWhere(group.nestedIn),
            sortsArr: sorts.value,
            filtersArr: filtersFor(group.nestedIn),
          })
        : !isPublic
        ? await api.dbViewRow.list('noco', base.value!.id!, view.value!.fk_model_id!, view.value!.id!, {
            ...query,
            ...params,
            include_row_color: true,
            ...(opts.lean ? {} : { getHiddenColumns: true }),
            ...(isUIAllowed('sortSync') ? {} : { sortArrJson: JSON.stringify(sorts.value) }),
            ...filterArrJsonFor(group.nestedIn),
          } as any)
        : await fetchSharedViewData(
            { sortsArr: sorts.value, filtersArr: filtersFor(group.nestedIn), ...query },
            { isGroupBy: true },
          )
    }

    async function loadGroupData(group: Group, force = false, params: any = {}, opts: GroupRowsOptions = {}) {
      try {
        if ((!base?.value?.id && !interfaceDataApi) || !view.value?.id || !view.value?.fk_model_id) return

        if (group.children && !force) return

        if (!group.paginationData) {
          group.paginationData = { page: 1, pageSize: groupByRecordLimit.value }
        }

        const pageSize = group.paginationData.pageSize ?? groupByRecordLimit.value

        const response = await fetchGroupRows(group, ((group.paginationData.page ?? 0) - 1) * pageSize, pageSize, params, opts)

        group.count = response.pageInfo.totalRows ?? 0
        group.rows = group.nestedIn[group.nestedIn.length - 1]?.split
          ? shareSplitRows(formatData(response.list), group)
          : formatData(response.list)
        if (!opts.lean) await loadAggCommentsCount(group.rows)
        group.paginationData = response.pageInfo
      } catch (e) {
        message.error(await extractSdkResponseErrorMsg(e))
      }
    }

    /** Appends the group's next `limit` rows instead of replacing the page. */
    async function loadMoreGroupRows(group: Group, limit: number, opts: GroupRowsOptions = {}) {
      try {
        if ((!base?.value?.id && !interfaceDataApi) || !view.value?.id || !view.value?.fk_model_id) return true

        const before = group.rows
        const loaded = before ?? []

        const response = await fetchGroupRows(group, loaded.length, limit, {}, opts)

        // A refresh replaced the rows meanwhile: drop this page, the trigger asks again.
        if (group.rows !== before) return true

        const seen = new Set(loaded.map((r) => extractPkFromRow(r.row, meta?.value?.columns ?? [])))
        const next = formatData(response.list).filter((r) => {
          const pk = extractPkFromRow(r.row, meta?.value?.columns ?? [])
          return !pk || !seen.has(pk)
        })

        if (!opts.lean) await loadAggCommentsCount(next)

        group.rows = [...loaded, ...next]
        group.count = response.pageInfo.totalRows ?? group.count
        group.paginationData = { ...response.pageInfo, page: 1, pageSize: group.rows.length }
        return true
      } catch (e) {
        message.error(await extractSdkResponseErrorMsg(e))
        return false
      }
    }

    async function loadGroupAggregation(
      group: Group,
      fields?: Array<{
        field: string
        type: string
      }>,
    ) {
      try {
        // Skipped inside interface pages — no view-scoped aggregation endpoint.
        if (interfaceDataApi) return

        if (!meta?.value?.id || !view.value?.id || !view.value?.fk_model_id || appInfo.value.disableGroupByAggregation) return

        let filteredFields = fields
        if (!fields) {
          filteredFields = Object.values(gridViewCols.value).map((f) => ({
            field: f.fk_column_id!,
            type: f.aggregation ?? CommonAggregations.None,
          }))
        }

        filteredFields = filteredFields?.filter((x) => x.type !== CommonAggregations.None)

        if ((filteredFields && !filteredFields?.length) || !group.children?.length) return

        const aliasMapper = new AliasMapper()

        const aggregationParams = (group.children ?? []).map((child) => {
          return {
            where: calculateNestedWhere(child.nestedIn, where?.value),
            alias: aliasMapper.generateAlias(child.key),
            ...filterArrJsonFor(child.nestedIn),
          }
        })

        const response = !isPublic
          ? await api.internal.postOperation(
              (meta.value as any)!.fk_workspace_id!,
              meta.value!.base_id!,
              {
                operation: 'bulkAggregate',
                tableId: meta.value!.id,
                viewId: view.value!.id,
                baseId: meta.value!.base_id!,
                ...(filteredFields ? { aggregation: filteredFields } : {}),
              },
              aggregationParams,
            )
          : await fetchBulkAggregatedData(
              {
                ...(filteredFields ? { aggregation: filteredFields } : {}),
              },
              aggregationParams,
            )

        await aliasMapper.process(response, (originalKey, value) => {
          const child = (group.children ?? []).find((c) => c.key.toString() === originalKey.toString())
          if (child) {
            Object.assign(child.aggregations, value)
          }
        })
      } catch (e) {
        message.error(await extractSdkResponseErrorMsg(e))
      }
    }

    const loadGroupPage = async (group: Group, p: number) => {
      if (!group.paginationData) {
        group.paginationData = { page: 1, pageSize: groupByRecordLimit.value }
      }
      group.paginationData.page = p
      await loadGroupData(group, true)
    }

    const refreshNested = (group?: Group, nestLevel = 0) => {
      group = group || rootGroup.value
      if (!group) return

      if (nestLevel < groupBy.value.length) {
        group.nested = true
      } else {
        group.nested = false
      }

      if (group.nested) {
        if (group?.rows) {
          group.rows = []
        }
      } else {
        if (group?.children) {
          group.children = []
        }
      }

      if (nestLevel > groupBy.value.length) return

      for (const child of group.children || []) {
        refreshNested(child, nestLevel + 1)
      }
    }

    watch(
      () => groupBy.value.length,
      async () => {
        if (!groupBy.value.length) {
          nextTick(() => reloadViewData())
          return
        }

        // Hard-reset the tree so it rebuilds from scratch for the new grouping.
        // `processGroupData` reuses existing group objects by key via
        // `Object.assign`, which does NOT overwrite their `children`/`nestedIn`
        // sub-tree — so without this, removing or disabling a nesting level
        // leaves stale child groups whose row queries still carry the old
        // level's constraint (e.g. `(Title,..)~and(Label,..)`), and the groups
        // render empty after the change. Clearing children forces a clean
        // rebuild at the new depth.
        rootGroup.value.children = []
        rootGroup.value.rows = []
        rootGroup.value.paginationData = { page: 1, pageSize: groupByGroupLimit.value }
        rootGroup.value.column = {} as any
        refreshNested()
        nextTick(() => reloadViewData())
      },
    )

    // Clear local group-bys on view change
    watch(
      () => view.value?.id,
      () => {
        localGroupBy.value = null
      },
    )

    const findGroupByNestedIn = (nestedIn: GroupNestedIn[], group?: Group, nestLevel = 0): Group => {
      group = group || rootGroup.value
      if (nestLevel >= nestedIn.length) return group
      const child = group.children?.find((g) => g.key === nestedIn[nestLevel].key)
      if (child) {
        if (child.nested) {
          return findGroupByNestedIn(nestedIn, child, nestLevel + 1)
        }
        return child
      }
      return group
    }

    const parentGroup = (group: Group) => {
      const parent = findGroupByNestedIn(group.nestedIn.slice(0, -1))
      return parent
    }

    const modifyCount = (group: Group, countEffect: number) => {
      if (!group) return
      group.count += countEffect
      // remove group if count is 0
      if (group.count === 0) {
        const parent = parentGroup(group)
        if (parent) {
          parent.children = parent.children?.filter((c) => c.key !== group.key)
        }
      }
      if (group.root) return
      modifyCount(parentGroup(group), countEffect)
    }

    /**
     * A record shows in the group of each of its values. Those groups hold the
     * same row object, so an edit in one shows in all of them at once.
     */
    function shareSplitRows(rows: Row[], group: Group) {
      const loaded = new Map<string, Row>()
      for (const other of rootGroup.value.children ?? []) {
        if (other === group) continue
        for (const r of other.rows ?? []) {
          const pk = extractPkFromRow(r.row, meta?.value?.columns ?? [])
          if (pk) loaded.set(pk, r)
        }
      }
      return rows.map((r) => {
        const pk = extractPkFromRow(r.row, meta?.value?.columns ?? [])
        const existing = pk ? loaded.get(pk) : undefined
        if (!existing) return r
        Object.assign(existing.row, r.row)
        existing.oldRow = { ...r.oldRow }
        return existing
      })
    }

    const findGroupForRow = (row: Row, group?: Group, nestLevel = 0): { found: boolean; group: Group } => {
      group = group || rootGroup.value
      if (group.nested) {
        const child = group.children?.find((g) => {
          if (!groupBy.value[nestLevel].column.title) return undefined

          return (
            g.key ===
            valueToTitle(
              row.row[groupBy.value[nestLevel].column.title!],
              groupBy.value[nestLevel].column,
              group.displayValueProp,
              {
                meta: group.relatedTableMeta,
                metas: metas.value,
              },
            )
          )
        })

        if (child) {
          return findGroupForRow(row, child, nestLevel + 1)
        }
        return { found: false, group }
      }
      return { found: true, group }
    }

    const redistributeRows = (group?: Group) => {
      group = group || rootGroup.value
      if (!group) return
      if (!group.nested && group.rows) {
        group.rows.forEach((row) => {
          const properGroup = findGroupForRow(row)
          if (properGroup.found) {
            if (properGroup.group !== group) {
              if (properGroup.group) {
                properGroup.group.rows?.push(row)
                modifyCount(properGroup.group, 1)
              }
              if (group) {
                group.rows?.splice(group!.rows.indexOf(row), 1)
                modifyCount(group, -1)
              }
            }
          } else {
            if (group) {
              group.rows?.splice(group!.rows.indexOf(row), 1)
              modifyCount(group, -1)
            } else {
              rootGroup.value.rows?.splice(rootGroup.value.rows!.indexOf(row), 1)
            }
            // if (properGroup.group?.children) loadGroups({}, properGroup.group)
          }
        })
      } else {
        group.children?.forEach((g) => redistributeRows(g))
      }
    }

    const loadDisallowedLookups = async () => {
      const filteredLookupCols = []
      try {
        for (const col of meta?.value?.columns || []) {
          if (col.uidt !== UITypes.Lookup) continue

          let nextCol: ColumnType = col
          let currentBaseId = meta.value?.base_id as string
          // Check if the lookup column is an unsupported type
          while (nextCol && nextCol.uidt === UITypes.Lookup) {
            // Use the tracked base_id for the current table where nextCol resides
            const lookupRelation = (
              await getMeta({ baseId: currentBaseId, tableIdOrTitle: nextCol.fk_model_id as string })
            )?.columns?.find((c) => c.id === (nextCol?.colOptions as LookupType).fk_relation_column_id)

            if (!lookupRelation?.colOptions) break

            let relatedTableMeta: TableType | null = null
            const lookupRelColOpts = lookupRelation.colOptions as LinkToAnotherRecordType
            const relatedTableId = lookupRelColOpts.fk_related_model_id as string
            const relatedBaseId = lookupRelColOpts.fk_related_base_id || currentBaseId
            // getMeta never throws; a user without access to the related base gets null
            relatedTableMeta = await getMeta({ baseId: relatedBaseId, tableIdOrTitle: relatedTableId, disableError: true })
            if (!relatedTableMeta) {
              relatedTableMeta = await getPartialMeta(relatedBaseId, lookupRelation.id!, relatedTableId, {
                workspaceId: (lookupRelation as any)?.fk_workspace_id,
                baseId: lookupRelation.base_id ?? currentBaseId,
              })
            }

            nextCol = relatedTableMeta?.columns?.find(
              (c) => c.id === ((nextCol?.colOptions as LookupType).fk_lookup_column_id as string),
            ) as ColumnType

            // Update currentBaseId for next iteration
            currentBaseId = relatedBaseId

            // if next column is same as root lookup column then break the loop
            // since it's going to be a circular loop, and ignore the column
            if (nextCol?.id === col.id) {
              break
            }
          }

          // Collect column if the final resolved column is an Attachment or circular/invalid
          if ((nextCol?.uidt === UITypes.Attachment || !nextCol) && col.id) {
            filteredLookupCols.push(col.id)
          }
        }

        unsupportedLookups.value = filteredLookupCols
      } catch (e) {
        console.error(e)
      }
    }

    async function loadAggCommentsCount(formattedData: Array<Row>) {
      if (!isUIAllowed('commentCount') || isPublic || interfaceDataApi) return

      const ids = formattedData
        .filter(({ rowMeta: { new: isNew } }) => !isNew)
        .map(({ row }) => extractPkFromRow(row, meta?.value?.columns as ColumnType[]))
        .filter(Boolean)

      if (!ids.length) return

      try {
        const aggCommentCount = await internalGet((meta.value as any).fk_workspace_id!, meta.value!.base_id!, {
          operation: 'commentCount',
          fk_model_id: meta.value!.id as string,
          ids,
        })

        formattedData.forEach((row) => {
          const id = extractPkFromRow(row.row, meta.value?.columns as ColumnType[])
          const count = aggCommentCount?.find((c: Record<string, any>) => c.row_id === id)?.count || 0
          row.rowMeta = row.rowMeta ?? {}
          row.rowMeta.commentCount = +count
        })
      } catch (e) {
        console.error('Failed to load aggregate comment count:', e)
      }
    }
    return {
      rootGroup,
      groupBy,
      groupListParams,
      syncedGroupBy,
      localGroupBy,
      canSyncGroupBy,
      isGroupBy,
      hideEmptyGroups,
      fieldsToGroupBy,
      groupByLimit,
      loadGroups,
      loadGroupData,
      loadGroupPage,
      loadMoreGroupRows,
      loadGroupAggregation,
      groupWrapperChangePage,
      redistributeRows,
      loadDisallowedLookups,
    }
  },
  'useViewGroupBy',
)

export { useProvideViewGroupBy, useViewGroupBy }

export function useViewGroupByOrThrow() {
  const viewColumns = useViewGroupBy()
  if (viewColumns == null) throw new Error('Please call `useProvideViewGroupBy` on the appropriate parent component')
  return viewColumns
}
