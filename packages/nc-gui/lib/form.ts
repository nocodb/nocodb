import type { ColumnType } from 'ant-design-vue/lib/table'
import dayjs from 'dayjs'
import {
  DATE_RANGE_SUB_OP,
  type FilterType,
  type LinkToAnotherRecordType,
  type LookupType,
  type TableType,
  UITypes,
  getTimeCountAnchor,
  isBtLikeV2Junction,
  isCalendarPeriodSubOp,
  isDateMonthFormat,
  isDateWithinPeriod,
  isLTAR,
  isLink,
  isSingleRecordLinkColumn,
  isTimeCountSubOp,
  isUnratedRating,
  matchTimeCount,
} from 'nocodb-sdk'
import type { GetMetaParams } from '~/composables/useMetas'
import { resolveDisplayLeafColumn, resolveLinkedRecordDisplay } from '~/utils/linkedRecordDisplay'

type FormViewColumn = ColumnType & Record<string, any>

/**
 * Build the set of columns that can be used as a "Show on conditions" source in a
 * form view. This is the rendered form columns plus any Lookup column whose relation
 * link field is itself a form field — those resolve to a value client-side from the
 * linked record the user selects while filling the form (mirroring how LTAR sources
 * are evaluated), so visibility can be driven by a value pulled through a link.
 *
 * The synthesized Lookup entry inherits its form position (`order`), `show` and edit
 * `permissions` from the link field it resolves through (the lookup itself is never
 * rendered as an editable form input), and keeps a back-reference to that link column
 * so cascading visibility can follow the link field's computed visibility.
 */
export function buildFormConditionSourceColumns(formColumns: FormViewColumn[], metaColumns?: ColumnType[]): FormViewColumn[] {
  if (!metaColumns?.length) return formColumns

  const formColByColId = new Map<string, FormViewColumn>()
  for (const c of formColumns) {
    if (c.fk_column_id) formColByColId.set(c.fk_column_id, c)
  }

  const lookupSources: FormViewColumn[] = []
  for (const col of metaColumns) {
    if (col.uidt !== UITypes.Lookup) continue

    // Already a rendered form field — it's in the map keyed by its own fk_column_id
    // with its real order/show. Don't append a synthesized entry with the same
    // fk_column_id, which would override it in localColumnsMapByFkColumnId.
    if (col.id && formColByColId.has(col.id)) continue

    const relationColId = (col.colOptions as LookupType | undefined)?.fk_relation_column_id
    if (!relationColId) continue

    // the link field the lookup resolves through must be present in the form so its
    // selected record (and hence the looked-up value) is available client-side
    const relationFormCol = formColByColId.get(relationColId)
    if (!relationFormCol) continue

    lookupSources.push({
      ...(col as FormViewColumn),
      fk_column_id: col.id,
      order: relationFormCol.order,
      show: relationFormCol.show,
      visible: relationFormCol.visible ?? true,
      permissions: relationFormCol.permissions,
      isFormConditionLookup: true,
      fk_relation_column_id: relationColId,
    })
  }

  if (!lookupSources.length) return formColumns

  return [...formColumns, ...lookupSources]
}

// Shallow-compare two visibility-error maps so validateVisibility can skip
// reassigning `column.meta` when nothing changed (a no-op reassignment still
// invalidates the validators/rules computeds and re-renders the cell).
function isSameVisibilityErrors(a: Record<string, string>, b: Record<string, string>): boolean {
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every((key) => a[key] === b[key])
}

export class FormFilters {
  allViewFilters: FilterType[]
  protected groupedFilters: Record<string, FilterType[]>
  nestedGroupedFilters: Record<string, FilterType[]>
  formViewColumns: FormViewColumn[]
  formViewColumnsMapByFkColumnId: Record<string, FormViewColumn>
  formState: Record<string, any>
  value: any
  isSharedForm: boolean
  isMysql?: (sourceId?: string) => boolean
  getMeta?: (params: GetMetaParams) => Promise<TableType | null>
  baseId?: string

  constructor({
    data = [],
    nestedGroupedFilters = {},
    formViewColumns = [],
    formViewColumnsMapByFkColumnId = {},
    formState = {},
    isMysql = undefined,
    isSharedForm = false,
    getMeta = undefined,
    baseId = undefined,
  }: {
    data?: FilterType[]
    nestedGroupedFilters?: Record<string, FilterType[]>
    formViewColumns?: FormViewColumn[]
    formViewColumnsMapByFkColumnId?: Record<string, FormViewColumn>
    formState?: Record<string, any>
    isMysql?: (sourceId?: string) => boolean
    isSharedForm?: boolean
    getMeta?: (params: GetMetaParams) => Promise<TableType | null>
    baseId?: string
  } = {}) {
    this.allViewFilters = data
    this.groupedFilters = {}
    this.nestedGroupedFilters = nestedGroupedFilters
    this.formViewColumns = formViewColumns
    this.formViewColumnsMapByFkColumnId = formViewColumnsMapByFkColumnId
    this.formState = formState
    this.isSharedForm = isSharedForm
    this.isMysql = isMysql
    this.getMeta = getMeta
    this.baseId = baseId
  }

  setFilters(filters: FilterType[]) {
    this.allViewFilters = filters
  }

  getRootFilters(parentColId: string) {
    return (this.groupedFilters[parentColId] || [])
      .filter((f) => !f.fk_parent_id)
      .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
  }

  getParentFilters(parentColId: string, parentId: string) {
    return (this.groupedFilters[parentColId] || [])
      .filter((f) => f.fk_parent_id === parentId)
      .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
  }

  getAllChildFilters(filters: FilterType[], parentColId: string): any {
    return filters.map((filter) => {
      if (filter.id && filter.is_group) {
        const childFilters = this.getParentFilters(parentColId, filter.id)
        filter.children = this.getAllChildFilters(childFilters, parentColId)
      }

      return filter
    })
  }

  loadFilters() {
    for (const parentColId in this.groupedFilters) {
      const rootFilters = this.getRootFilters(parentColId)

      this.nestedGroupedFilters[parentColId] = this.getAllChildFilters(rootFilters, parentColId)
    }
    return this.nestedGroupedFilters
  }

  // Method to group filters by fk_parent_column_id
  getNestedGroupedFilters() {
    const groupedFilters = this.allViewFilters.reduce((acc, filter) => {
      const groupingKey = filter.fk_parent_column_id || 'ungrouped'

      if (!acc[groupingKey]) {
        acc[groupingKey] = []
      }

      acc[groupingKey].push(filter)

      return acc
    }, {} as typeof this.groupedFilters)

    this.groupedFilters = groupedFilters

    const nestedGroupedFilters = this.loadFilters()

    return nestedGroupedFilters
  }

  toString(value: any) {
    return `${value || ''}`
  }

  isFieldAboveParentColumn(column: FormViewColumn, parentColumn: FormViewColumn) {
    if (column?.order == null || parentColumn?.order == null) return false

    return column.order < parentColumn.order
  }

  // Extract display value(s) from an LTAR cell for filter comparisons.
  // Handles both single-row objects (bt / oo / mo) and arrays of rows (hm / mm / om).
  async getLtarDisplayValue(column: FormViewColumn): Promise<string | null> {
    const colOptions = column?.colOptions as LinkToAnotherRecordType | undefined
    const fk_related_model_id = colOptions?.fk_related_model_id

    if (!fk_related_model_id || typeof this.getMeta !== 'function' || !this.baseId) return null

    const relatedBaseId = colOptions?.fk_related_base_id || this.baseId
    const relatedTableMeta = await this.getMeta({ baseId: relatedBaseId, tableIdOrTitle: fk_related_model_id })

    if (!relatedTableMeta || !Array.isArray(relatedTableMeta?.columns)) return null

    const customDisplayColId = colOptions?.fk_display_value_column_id
    const customDisplayCol = customDisplayColId ? relatedTableMeta.columns.find((c) => c.id === customDisplayColId) : undefined
    const displayValTitle =
      (customDisplayCol || relatedTableMeta.columns.find((c) => c.pv) || relatedTableMeta.columns?.[0])?.title || ''

    if (!displayValTitle) return null

    const value = this.formState[column.title] as Record<string, any> | Record<string, any>[] | null | undefined

    if (value === null || value === undefined) return null

    // A display value that is a single-record link nests the leaf record; resolve it to the leaf text
    const displayCol = customDisplayCol || relatedTableMeta.columns.find((c) => c.pv) || relatedTableMeta.columns?.[0]
    let titleOf = (record: Record<string, any>): string | undefined => {
      const v = record?.[displayValTitle]
      return v !== undefined && v !== null ? `${v}` : undefined
    }

    if (displayCol && isSingleRecordLinkColumn(displayCol)) {
      const getMeta = this.getMeta
      const loaded: Record<string, TableType> = {}
      await resolveDisplayLeafColumn(
        relatedTableMeta,
        async (baseId, tableId) => {
          const hopMeta = await getMeta({ baseId, tableIdOrTitle: tableId, disableError: true })
          if (hopMeta) loaded[`${baseId}:${tableId}`] = hopMeta
          return hopMeta
        },
        colOptions?.fk_display_value_column_id,
      )
      titleOf = (record) =>
        resolveLinkedRecordDisplay(record, relatedTableMeta, {
          metas: loaded,
          overrideColumnId: colOptions?.fk_display_value_column_id,
        }).text || undefined
    }

    // Multi-record relations (mm / om) — value is an array of linked rows
    if (Array.isArray(value)) {
      const displayValues = value
        .map((row) => (row && typeof row === 'object' ? titleOf(row) : undefined))
        .filter((v): v is string => v !== undefined)

      return displayValues.length ? displayValues.join(', ') : null
    }

    // Single-record relations (mo / oo) — value is a single linked row
    if (typeof value === 'object') {
      return titleOf(value) ?? null
    }

    return null
  }

  // Resolve a Lookup column's value for a form condition from the linked record(s)
  // selected in the form. The lookup's relation link field is read from `formState`,
  // then the lookup target column is pulled out of the linked row(s). Single-record
  // relations (bt / oo / mo) return the raw value (so numeric comparisons work);
  // multi-record relations (hm / mm / om) return the joined display values.
  async getLookupValue(column: FormViewColumn): Promise<any> {
    const colOptions = column?.colOptions as LookupType | undefined
    const relationColId = colOptions?.fk_relation_column_id
    const lookupColId = colOptions?.fk_lookup_column_id

    if (!relationColId || !lookupColId) return null

    const relationCol = this.formViewColumnsMapByFkColumnId[relationColId]
    if (!relationCol) return null

    const relColOptions = relationCol.colOptions as LinkToAnotherRecordType | undefined
    const fk_related_model_id = relColOptions?.fk_related_model_id

    if (!fk_related_model_id || typeof this.getMeta !== 'function' || !this.baseId) return null

    const relatedBaseId = relColOptions?.fk_related_base_id || this.baseId
    const relatedTableMeta = await this.getMeta({ baseId: relatedBaseId, tableIdOrTitle: fk_related_model_id })

    if (!relatedTableMeta || !Array.isArray(relatedTableMeta?.columns)) return null

    const targetCol = relatedTableMeta.columns.find((c) => c.id === lookupColId)
    const targetTitle = targetCol?.title
    if (!targetTitle) return null

    const value = this.formState[relationCol.title] as Record<string, any> | Record<string, any>[] | null | undefined

    if (value === null || value === undefined) return null

    // Multi-record relations — value is an array of linked rows
    if (Array.isArray(value)) {
      const lookedUpValues = value
        .map((row) => (row && typeof row === 'object' ? row[targetTitle] : undefined))
        .filter((v) => v !== undefined && v !== null)
        .map((v) => `${v}`)

      return lookedUpValues.length ? lookedUpValues.join(', ') : null
    }

    // Single-record relation — value is a single linked row
    if (typeof value === 'object') {
      return value[targetTitle] ?? null
    }

    return null
  }

  async validateCondition(
    filters: FilterType[] = [],
    parentCol: FormViewColumn,
    errors: Record<string, string>,
    visibilityState?: Record<string, boolean>,
  ): Promise<boolean | undefined> {
    if (!filters.length) {
      return true
    }

    let isValid

    for (const filter of filters) {
      let res

      if (filter.is_group) {
        res = await this.validateCondition(filter.children, parentCol, errors, visibilityState)
      } else if (!filter.fk_column_id || !this.formViewColumnsMapByFkColumnId[filter.fk_column_id]) {
        if (filter.fk_column_id) {
          errors[filter.fk_column_id] = `Condition references a field that no longer exists in the form.`
        }
        res = false
      } else {
        const column = this.formViewColumnsMapByFkColumnId[filter.fk_column_id]!
        // If the filter condition col is below parent column then this will be invalid condition so return false
        if (!this.isFieldAboveParentColumn(column, parentCol)) {
          errors[column.fk_column_id] = `Condition references a field (${column.title}) that comes later in the form.`
          res = true
        }

        if (!column.show) {
          errors[column.fk_column_id] = `Condition references a field (${column.title}) that was removed from the form.`

          res = true
        }

        if (!column.permissions?.isAllowedToEdit) {
          errors[
            column.fk_column_id
          ] = `Condition references a field (${column.title}) that is not editable and will be hidden in shared form.`

          res = true
        }

        // Read the freshly-computed visibility from the in-progress local map
        // when available (so cascading conditions are correct), falling back to
        // the reactive value outside a validateVisibility pass. A Lookup source is
        // not iterated itself, so follow the visibility of the link field it
        // resolves through — if that link field is conditionally hidden, the lookup
        // value can't be filled and the condition must not hold.
        const visibilityKey =
          column.uidt === UITypes.Lookup && column.fk_relation_column_id ? column.fk_relation_column_id : column.fk_column_id
        const isReferencedColVisible = visibilityState ? visibilityState[visibilityKey] ?? !!column.visible : column.visible
        if (!isReferencedColVisible) {
          res = false
        }

        const field = column.title

        let val = this.formState[field]

        if (res === undefined) {
          if (
            [UITypes.Date, UITypes.DateTime, UITypes.CreatedTime, UITypes.LastModifiedTime].includes(column.uidt) &&
            !['empty', 'blank', 'notempty', 'notblank'].includes(filter.comparison_op)
          ) {
            const dateFormat = this.isMysql?.(column.source_id) ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD HH:mm:ssZ'

            let now = dayjs(new Date())
            const dateFormatFromMeta = column?.meta?.date_format
            const dataVal: any = val
            let filterVal: any = filter.value
            if (dateFormatFromMeta && isDateMonthFormat(dateFormatFromMeta)) {
              // reset to 1st
              now = dayjs(now).date(1)
              if (val) val = dayjs(val).date(1)
            }
            if (filterVal) res = dayjs(filterVal).isSame(dataVal, 'day')

            // hours/minutes compare against the exact instant, not whole days
            const timeSubOp = filter.comparison_sub_op
            const exactNow = dayjs().startOf('second')
            const timeAnchor = isTimeCountSubOp(timeSubOp) ? getTimeCountAnchor(timeSubOp, filter.value, exactNow) : undefined
            if (timeAnchor === null) return

            // handle sub operation
            switch (filter.comparison_sub_op) {
              case 'today':
                filterVal = now
                break
              case 'tomorrow':
                filterVal = now.add(1, 'day')
                break
              case 'yesterday':
                filterVal = now.add(-1, 'day')
                break
              case 'oneWeekAgo':
                filterVal = now.add(-1, 'week')
                break
              case 'oneWeekFromNow':
                filterVal = now.add(1, 'week')
                break
              case 'oneMonthAgo':
                filterVal = now.add(-1, 'month')
                break
              case 'oneMonthFromNow':
                filterVal = now.add(1, 'month')
                break
              case 'daysAgo':
                if (!filterVal) return
                filterVal = now.add(-filterVal, 'day')
                break
              case 'daysFromNow':
                if (!filterVal) return
                filterVal = now.add(filterVal, 'day')
                break
              case 'exactDate':
                if (!filterVal) return
                break
              // sub-ops for `isWithin` comparison
              case 'pastWeek':
                filterVal = now.add(-1, 'week')
                break
              case 'pastMonth':
                filterVal = now.add(-1, 'month')
                break
              case 'pastYear':
                filterVal = now.add(-1, 'year')
                break
              case 'nextWeek':
                filterVal = now.add(1, 'week')
                break
              case 'nextMonth':
                filterVal = now.add(1, 'month')
                break
              case 'nextYear':
                filterVal = now.add(1, 'year')
                break
              case 'pastNumberOfDays':
                if (!filterVal) return
                filterVal = now.add(-filterVal, 'day')
                break
              case 'nextNumberOfDays':
                if (!filterVal) return
                filterVal = now.add(filterVal, 'day')
                break
            }

            if (timeAnchor && isTimeCountSubOp(timeSubOp)) {
              res = dataVal
                ? matchTimeCount(timeSubOp, filter.comparison_op!, dayjs(dataVal), timeAnchor, exactNow)
                : filter.comparison_op === 'neq' || filter.comparison_op === 'not'
            } else if (dataVal) {
              switch (filter.comparison_op) {
                case 'eq':
                  res = dayjs(dataVal).isSame(filterVal, 'day')
                  break
                case 'neq':
                  res = !dayjs(dataVal).isSame(filterVal, 'day')
                  break
                case 'gt':
                  res = dayjs(dataVal).isAfter(filterVal, 'day')
                  break
                case 'lt':
                  res = dayjs(dataVal).isBefore(filterVal, 'day')
                  break
                case 'lte':
                case 'le':
                  res = dayjs(dataVal).isSameOrBefore(filterVal, 'day')
                  break
                case 'gte':
                case 'ge':
                  res = dayjs(dataVal).isSameOrAfter(filterVal, 'day')
                  break
                case 'empty':
                case 'blank':
                  res = dataVal === '' || dataVal === null || dataVal === undefined
                  break
                case 'notempty':
                case 'notblank':
                  res = !(dataVal === '' || dataVal === null || dataVal === undefined)
                  break
                case 'isWithin': {
                  const subOp = filter.comparison_sub_op
                  if (isCalendarPeriodSubOp(subOp) || subOp === DATE_RANGE_SUB_OP) {
                    res = isDateWithinPeriod(subOp, filter.value, dayjs(dataVal), dayjs(), (end) => dayjs(end))
                    break
                  }
                  let now = dayjs(new Date()).format(dateFormat).toString()
                  now = column.uidt === UITypes.Date ? now.substring(0, 10) : now
                  switch (filter.comparison_sub_op) {
                    case 'pastWeek':
                    case 'pastMonth':
                    case 'pastYear':
                    case 'pastNumberOfDays':
                      res = dayjs(dataVal).isBetween(filterVal, now, 'day')
                      break
                    case 'nextWeek':
                    case 'nextMonth':
                    case 'nextYear':
                    case 'nextNumberOfDays':
                      res = dayjs(dataVal).isBetween(now, filterVal, 'day')
                      break
                  }
                }
              }
            } else {
              // As validate-row-filters: an empty date only passes neq/not. An explicit false, since
              // undefined lets the next AND filter reset the chain.
              res = filter.comparison_op === 'neq' || filter.comparison_op === 'not'
            }
          } else {
            switch (typeof filter.value) {
              case 'boolean':
                val = !!this.formState[field]
                break
              case 'number':
                val = Number.isNaN(parseFloat(this.formState[field])) ? this.formState[field] : +this.formState[field]
                break
            }

            // Lookup source → value resolved from the linked record selected in the form.
            // Match VirtualCell.vue's dispatch: V2 single-record junction → chip (display value);
            // uidt=Links → count cell; everything else LTAR → linked-row display value(s).
            if (column.uidt === UITypes.Lookup) {
              val = await this.getLookupValue(column)
            } else if (isBtLikeV2Junction(column)) {
              val = await this.getLtarDisplayValue(column)
            } else if (isLink(column)) {
              val = (this.formState[field] ?? []).length
            } else if (isLTAR(column.uidt, column.colOptions)) {
              val = await this.getLtarDisplayValue(column)
            }

            switch (filter.comparison_op) {
              case 'eq':
                // eslint-disable-next-line eqeqeq
                res = val == filter.value
                break
              case 'neq':
                // eslint-disable-next-line eqeqeq
                res = val != filter.value
                break
              case 'ieq':
                res = this.toString(val).toLowerCase() === this.toString(filter.value).toLowerCase()
                break
              case 'nieq':
                res = this.toString(val).toLowerCase() !== this.toString(filter.value).toLowerCase()
                break
              case 'like':
                res = this.toString(val).toLowerCase()?.includes(filter.value?.toLowerCase())
                break
              case 'nlike':
                res = !this.toString(val).toLowerCase()?.includes(filter.value?.toLowerCase())
                break
              case 'empty':
              case 'blank':
                res = val === '' || val === null || val === undefined || isUnratedRating(column.uidt, val)
                break
              case 'notempty':
              case 'notblank':
                res = !(val === '' || val === null || val === undefined || isUnratedRating(column.uidt, val))
                break
              case 'checked':
                res = !!val
                break
              case 'notchecked':
                res = !val
                break
              case 'null':
                res = val === null
                break
              case 'notnull':
                res = val !== null
                break
              case 'allof':
                res = (
                  this.toString(filter.value)
                    .split(',')
                    .map((item) => item.trim()) ?? []
                ).every((item) => (this.toString(val).split(',') ?? []).includes(item))
                break
              case 'anyof':
                res = (
                  this.toString(filter.value)
                    .split(',')
                    .map((item) => item.trim()) ?? []
                ).some((item) => (this.toString(val).split(',') ?? []).includes(item))
                break
              case 'nallof':
                res = !(
                  this.toString(filter.value)
                    .split(',')
                    .map((item) => item.trim()) ?? []
                ).every((item) => (this.toString(val).split(',') ?? []).includes(item))
                break
              case 'nanyof':
                res = !(
                  this.toString(filter.value)
                    .split(',')
                    .map((item) => item.trim()) ?? []
                ).some((item) => (this.toString(val).split(',') ?? []).includes(item))
                break
              case 'lt':
                res = parseFloat(val) < +filter.value
                break
              case 'lte':
              case 'le':
                res = parseFloat(val) <= +filter.value
                break
              case 'gt':
                res = parseFloat(val) > +filter.value
                break
              case 'gte':
              case 'ge':
                res = parseFloat(val) >= +filter.value
                break
            }
          }
        }
      }

      switch (filter.logical_op) {
        case 'or':
          isValid = isValid || !!res
          break
        case 'not':
          isValid = isValid && !res
          break
        case 'and':
        default:
          isValid = (isValid ?? true) && res
          break
      }
    }
    return isValid
  }

  async validateVisibility() {
    const res: Record<string, boolean> = {}

    // Phase 1 (async, NO reactive writes): evaluate each column's conditions in
    // form order, tracking the result in a local map so cascading conditions
    // still observe the freshly-computed visibility of earlier fields. Writing to
    // reactive `column.visible`/`column.meta` here — interleaved with the `await`s
    // inside validateCondition — would flush Vue between every column and trigger
    // an O(n²) validators/rules rebuild storm.
    const localVisible: Record<string, boolean> = {}
    for (const column of this.formViewColumns) {
      localVisible[column.fk_column_id] = !!column.visible
    }

    const evaluated: Array<{ column: FormViewColumn; nextVisible: boolean; errors: Record<string, string> }> = []
    for (const column of this.formViewColumns) {
      const columnFilters = this.nestedGroupedFilters[column.fk_column_id] ?? []

      const errors: Record<string, string> = {}

      const isValid = await this.validateCondition(columnFilters, column, errors, localVisible)

      const nextVisible = !!isValid
      localVisible[column.fk_column_id] = nextVisible
      evaluated.push({ column, nextVisible, errors })
    }

    // Phase 2 (synchronous, batched): apply only the values that actually
    // changed. Skipping no-op writes avoids re-rendering unaffected cells; doing
    // it in one synchronous pass lets Vue batch the dependent computeds into a
    // single rebuild instead of one rebuild per column.
    for (const { column, nextVisible, errors } of evaluated) {
      if (this.isSharedForm) {
        if (!column.meta?.preFilledHiddenField && column.visible !== nextVisible) {
          column.visible = nextVisible
        }
      } else {
        if (column.visible !== nextVisible) {
          column.visible = nextVisible
        }

        const prevErrors = parseProp(column.meta)?.visibility?.errors ?? {}
        if (!isSameVisibilityErrors(prevErrors, errors)) {
          column.meta = {
            ...parseProp(column.meta),
            visibility: {
              errors,
            },
          }
        }
      }
    }

    return res
  }

  validateErrors() {}
}
