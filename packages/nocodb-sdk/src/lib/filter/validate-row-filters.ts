import dayjs, { extend } from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat.js';
import isBetween from 'dayjs/plugin/isBetween';
import isSameOrAfter from 'dayjs/plugin/isSameOrAfter';
import isSameOrBefore from 'dayjs/plugin/isSameOrBefore';
import relativeTime from 'dayjs/plugin/relativeTime.js';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import { ColumnType, FilterType, LinkToAnotherRecordType } from '~/lib/Api';
import type { FilterTypeWithMeta } from '~/lib/filterHelpers_withparser';
import { isDateMonthFormat } from '~/lib/dateTimeHelper';
import { buildFilterTree } from '~/lib/filterHelpers';
import { parseProp } from '~/lib/helperFunctions';
import UITypes, { isBtLikeV2Junction } from '~/lib/UITypes';
import { FormulaDataTypes } from '~/lib/formula/enums';
import { resolveFormulaArrayDateRef } from '~/lib/formula/array-date-ref';
import { getRollupResultUidt } from '~/lib/formula/rollupFormula';
import { getLookupColumnType } from '~/lib/columnHelper/utils/get-lookup-column-type';
import { getNodejsTimezone } from '~/lib/timezoneUtils';
import { ColumnHelper } from '~/lib/columnHelper/column-helper';
import { parseCheckboxValue } from '~/lib/columnHelper/utils/parser';
import { CURRENT_USER_TOKEN } from '~/lib/globals';
import { getMetaWithCompositeKey } from '~/lib/helpers/metaHelpers';
import {
  DATE_RANGE_SUB_OP,
  isCalendarPeriodSubOp,
  isDateWithinPeriod,
  parseDateInTimezone,
} from '~/lib/filter/calendarDateRange';
import {
  getTimeCountAnchor,
  isTimeCountSubOp,
  matchTimeCount,
} from '~/lib/filter/relativeTime';
import { formulaDateUidt } from '~/lib/formula/dateOnlyFormula';

extend(utc);
extend(timezone);
extend(relativeTime);
extend(customParseFormat);
extend(isSameOrBefore);
extend(isSameOrAfter);
extend(isBetween);

const ncToString = (value: any) => {
  return value?.toString?.() || '';
};

// `ieq` / `nieq`: null and '' are the same blank value, like the SQL clause.
const ncEqualsIgnoreCase = (a: any, b: any) =>
  ncToString(a).toLowerCase() === ncToString(b).toLowerCase();

const DATE_TYPES = [
  UITypes.Date,
  UITypes.DateTime,
  UITypes.CreatedTime,
  UITypes.LastModifiedTime,
];

const USER_TYPES = [UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy];

const NUMERIC_COMPARE_TYPES = [
  UITypes.Number,
  UITypes.Decimal,
  UITypes.Currency,
  UITypes.Percent,
  UITypes.Rating,
  UITypes.Duration,
  UITypes.Year,
];

// Ops that mean "no value" / "has value" — kept out of the date path (handled
// generically) and used for array (lookup/attachment) emptiness checks.
const BLANK_OPS = ['empty', 'blank', 'notempty', 'notblank', 'gb_null'];

// A value counts as blank when it is null/undefined/'' OR an empty array (e.g.
// an attachment cell with no files, or a lookup that resolved to nothing).
const isBlankValue = (value: any) =>
  value === '' ||
  value === null ||
  value === undefined ||
  (Array.isArray(value) && value.length === 0);

// The options of an allof/anyof/nallof/nanyof filter, trimmed, with empty
// entries dropped — so an unset filter (null / '' / ' , ') yields [].
const splitFilterOptions = (filterValue: any): string[] =>
  ncToString(filterValue)
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');

// Rating columns default to 0 and clearing a star writes 0, so 0 means unrated.
export const isUnratedRating = (uidt: UITypes, value: any) =>
  uidt === UITypes.Rating && Number(value) === 0;

// "HH:mm[:ss]" (or a datetime carrying a time) → seconds since midnight, for
// ordered Time comparisons. Returns NaN when no time component is present.
const timeToSeconds = (value: any): number => {
  const match = ncToString(value).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return NaN;
  return +match[1] * 3600 + +match[2] * 60 + +(match[3] || 0);
};

export class RowFilterValidator {
  dateNow() {
    return new Date();
  }

  /**
   * Resolve the type a column should be *compared as*. Computed / relational
   * columns don't store a plain scalar of their own uidt, so mirror the backend
   * field-handler/dialect routing:
   *  - Formula  → its `parsed_tree.dataType` (numeric / date / boolean / string)
   *  - Lookup   → the leaf looked-up column type (recurses through nested lookups)
   *  - Rollup   → numeric, except min/max which inherit the rolled-up column type
   *  - Links / Count → numeric (a count)
   *  - Barcode / QrCode / Button → their string-ish display value
   */
  protected resolveComparisonType(params: {
    column: ColumnType;
    columns: ColumnType[];
    metas: Record<string, any>;
    baseId?: string;
  }): UITypes {
    const { column, columns, metas, baseId } = params;
    switch (column.uidt as UITypes) {
      case UITypes.Formula: {
        const parsedTree = parseProp(column.colOptions)?.parsed_tree;
        switch (parsedTree?.dataType) {
          case FormulaDataTypes.NUMERIC:
            return UITypes.Decimal;
          case FormulaDataTypes.DATE:
            return formulaDateUidt(parsedTree);
          case FormulaDataTypes.BOOLEAN:
          case FormulaDataTypes.LOGICAL:
            return UITypes.Checkbox;
          default:
            return UITypes.SingleLineText;
        }
      }
      case UITypes.Lookup:
        return (
          (getLookupColumnType({
            col: column,
            meta: { columns, base_id: baseId },
            metas,
            baseId,
          }) as UITypes) ?? UITypes.SingleLineText
        );
      case UITypes.Rollup:
        return this.resolveRollupType({ column, columns, metas, baseId });
      case UITypes.Links:
      case UITypes.Count:
        return UITypes.Decimal;
      case UITypes.Deleted:
        return UITypes.Checkbox;
      case UITypes.Barcode:
      case UITypes.QrCode:
      case UITypes.Button:
        return UITypes.SingleLineText;
      default:
        return column.uidt as UITypes;
    }
  }

  /**
   * Most rollups are numeric (count/sum/avg/…). `min`/`max` inherit the
   * rolled-up column's type (e.g. min of a Date column is a date), so resolve
   * that from the already-loaded related metas; fall back to numeric.
   */
  protected resolveRollupType(params: {
    column: ColumnType;
    columns: ColumnType[];
    metas: Record<string, any>;
    baseId?: string;
  }): UITypes {
    const { column, columns, metas, baseId } = params;
    const resultUidt = getRollupResultUidt(column);
    if (resultUidt) return resultUidt;
    const colOptions = column.colOptions as any;
    const fn = colOptions?.rollup_function;
    if (!['min', 'max'].includes(fn)) return UITypes.Decimal;

    const relationCol = columns.find(
      (c) => c.id === colOptions?.fk_relation_column_id
    );
    const relationOptions = relationCol?.colOptions as any;
    const relatedMeta = getMetaWithCompositeKey(
      metas,
      relationOptions?.fk_related_base_id || baseId,
      relationOptions?.fk_related_model_id
    );
    const rollupCol = relatedMeta?.columns?.find(
      (c: ColumnType) => c.id === colOptions?.fk_rollup_column_id
    );
    // the related meta may be partial (no access to its base); result_uidt is
    // resolved server-side for min/max over a date
    return (
      (rollupCol?.uidt as UITypes) ??
      getRollupResultUidt(column) ??
      UITypes.Decimal
    );
  }

  validateSync(params: {
    filters: (FilterType & { meta?: any })[];
    data: any;
    columns: ColumnType[];
    client: any;
    metas: Record<string, any>;
    baseId?: string;
    options?: {
      currentUser?: {
        id: string;
        email: string;
      };
      timezone?: string;
      /** Fail a condition on a column absent from `columns` instead of skipping it. */
      missingColumnNeverMatches?: boolean;
    };
    /** Internal: input is already a built tree (recursive call). */
    isTree?: boolean;
  }) {
    const {
      filters: _filters,
      data = {},
      columns = [],
      client,
      metas,
      baseId,
    } = params;
    if (!_filters.length) {
      return true;
    }

    // `isTree` marks a recursive call, whose input is a already-built subtree.
    // Re-running buildFilterTree on it would reset `children` to [] on every
    // node (it rebuilds purely from id/fk_parent_id), so a group nested two
    // levels deep would lose its conditions and be skipped as condition-less.
    const filters: (FilterType & { meta?: any })[] = params.isTree
      ? _filters
      : buildFilterTree(_filters);

    let isValid: boolean | null = null;
    for (const filter of filters) {
      let res;
      // if filter is disabled, it is valid
      if (filter.enabled === false || (filter.enabled as any) === 0) {
        res = true;
      } else if (filter.is_group && filter.children?.length) {
        res = validateRowFilters({
          filters: filter.children,
          data: data,
          columns: columns,
          client: client,
          metas: metas,
          baseId: baseId,
          options: params.options,
          isTree: true,
        });
      } else if (
        params.options?.missingColumnNeverMatches &&
        filter.fk_column_id &&
        !columns.some((c) => c.id === filter.fk_column_id)
      ) {
        // The caller's meta omits the column (pruned from a shared view).
        res = false;
      } else {
        const column = columns.find((c) => c.id === filter.fk_column_id);
        if (!column) {
          continue;
        }
        const field = column.title!;
        const rawVal = data[field];
        // `{MultiDateLookup}` filters like the lookup it resolves to (any-match)
        const arrayDateRef =
          column.uidt === UITypes.Formula
            ? resolveFormulaArrayDateRef(column, columns)
            : undefined;
        const effectiveUidt = this.resolveComparisonType({
          column: arrayDateRef ?? column,
          columns,
          metas,
          baseId,
        });

        if (USER_TYPES.includes(effectiveUidt)) {
          // User / CreatedBy / LastModifiedBy — and lookups that resolve to one
          // of them (effectiveUidt is already the leaf type).
          const userIds: string[] = Array.isArray(rawVal)
            ? rawVal.flat(Infinity).map((user) => user?.id)
            : rawVal?.id
            ? [rawVal.id]
            : [];

          const filterValues = (ncToString(filter.value).split(',') || []).map(
            (v) => {
              let result = v.trim();
              if (result === CURRENT_USER_TOKEN) {
                result = params.options?.currentUser?.id ?? result;
              }
              return result;
            }
          );

          switch (filter.comparison_op as any) {
            case 'anyof':
              res = userIds.some((id) => filterValues.includes(id));
              break;
            case 'nanyof':
              res = !userIds.some((id) => filterValues.includes(id));
              break;
            case 'allof':
              res = filterValues.every((id) => userIds.includes(id));
              break;
            case 'nallof':
              res = !filterValues.every((id) => userIds.includes(id));
              break;
            case 'gb_eq':
              res =
                userIds.length === filterValues.length &&
                filterValues.every((id) => userIds.includes(id));
              break;
            case 'gb_null':
            case 'empty':
            case 'blank':
              res = userIds.length === 0;
              break;
            case 'notempty':
            case 'notblank':
              res = userIds.length > 0;
              break;
            default:
              res = false; // Unsupported operation for User fields
          }
        } else if (
          (filter as FilterTypeWithMeta).meta?.ltarSubField &&
          column.uidt === UITypes.Links &&
          !isBtLikeV2Junction(column)
        ) {
          // A many-record Links cell holds a count, not the linked ids: leave `Link.Id` to the server.
          res = true;
        } else if (
          column.uidt === UITypes.LinkToAnotherRecord ||
          (column.uidt === UITypes.Links && isBtLikeV2Junction(column))
        ) {
          // LTAR (and single-record V2 Links) hold the related records
          // themselves; many-record Links is a numeric count and falls
          // through to the scalar path.
          // A single-record link (bt/oo) is an object, or null/undefined when
          // nothing is linked — wrapping that bare would yield `[null]`, which
          // reads as one linked record and inverts every emptiness op below.
          const linkData = (Array.isArray(rawVal) ? rawVal : [rawVal]).filter(
            (v) => v !== null && v !== undefined
          );

          const colOptions = column.colOptions as LinkToAnotherRecordType;

          const relatedModelId = colOptions?.fk_related_model_id;

          // A cross-base link's related table lives under its own base.
          const relatedMeta = getMetaWithCompositeKey(
            metas,
            colOptions?.fk_related_base_id || baseId,
            relatedModelId
          );

          if (!relatedMeta?.columns) {
            res = false;
          } else {
            // `(Link.Id,eq,5)` matches the linked records' primary key, not their display value.
            const childColumn = (filter as FilterTypeWithMeta).meta
              ?.ltarSubField
              ? relatedMeta.columns.find((col) => col.pk)
              : relatedMeta.columns.find((col) => col.pv);
            if (!childColumn) {
              res = false;
            } else {
              const childFieldName = childColumn.title;
              const childValues = linkData
                .map((item) => {
                  return ncToString(item?.[childFieldName]);
                })
                .filter((val) => val !== '');

              switch (filter.comparison_op as any) {
                case 'eq':
                case 'gb_eq':
                  res = childValues.includes(ncToString(filter.value));
                  break;
                case 'neq':
                  res = !childValues.includes(ncToString(filter.value));
                  break;
                case 'ieq':
                  res = childValues.some((val) =>
                    ncEqualsIgnoreCase(val, filter.value)
                  );
                  break;
                case 'nieq':
                  res = !childValues.some((val) =>
                    ncEqualsIgnoreCase(val, filter.value)
                  );
                  break;
                case 'like':
                  res = childValues.some((val) =>
                    val
                      .toLowerCase()
                      .includes(ncToString(filter.value).toLowerCase())
                  );
                  break;
                case 'nlike':
                  res = !childValues.some((val) =>
                    val
                      .toLowerCase()
                      .includes(ncToString(filter.value).toLowerCase())
                  );
                  break;
                case 'anyof': {
                  const filterValues =
                    ncToString(filter.value)
                      .split(',')
                      .map((v) => v.trim()) || [];
                  res = childValues.some((val) => filterValues.includes(val));
                  break;
                }
                case 'nanyof': {
                  const filterValues2 =
                    ncToString(filter.value)
                      .split(',')
                      .map((v) => v.trim()) || [];
                  res = !childValues.some((val) => filterValues2.includes(val));
                  break;
                }
                case 'allof': {
                  const filterValues3 =
                    ncToString(filter.value)
                      .split(',')
                      .map((v) => v.trim()) || [];
                  res = filterValues3.every((filterVal) =>
                    childValues.includes(filterVal)
                  );
                  break;
                }
                case 'nallof': {
                  const filterValues4 =
                    ncToString(filter.value)
                      .split(',')
                      .map((v) => v.trim()) || [];
                  res = !filterValues4.every((filterVal) =>
                    childValues.includes(filterVal)
                  );
                  break;
                }
                case 'gb_null':
                case 'empty':
                case 'blank':
                  res = linkData.length === 0;
                  break;
                case 'notempty':
                case 'notblank':
                  res = linkData.length > 0;
                  break;
                default:
                  res = false;
              }
            }
          }
        } else if (column.uidt === UITypes.Lookup || arrayDateRef) {
          // Non-user lookup: the cell is an array of looked-up scalar values.
          // The formula over one holds them comma-joined.
          res = this.compareLookupArray({
            value:
              arrayDateRef && typeof rawVal === 'string'
                ? rawVal.split(',')
                : rawVal,
            effectiveUidt,
            filter,
            column,
            client,
            options: params.options,
          });
        } else {
          res = this.compareScalar({
            value: rawVal,
            effectiveUidt,
            filter,
            column,
            client,
            options: params.options,
          });
        }
      }

      switch (filter.logical_op) {
        case 'or':
          isValid = isValid || !!res;
          break;
        case 'not':
          isValid = isValid && !res;
          break;
        case 'and':
        default:
          isValid = (isValid ?? true) && res;
          break;
      }
    }
    return isValid;
  }

  /**
   * Compare a single scalar cell value against a filter. Handles the date
   * family, JSON/Time equality, Time ranges, and all generic operators. Reused
   * per-element for lookups, so it must stay value-shape agnostic (no `data`).
   */
  protected compareScalar(args: {
    value: any;
    effectiveUidt: UITypes;
    filter: FilterType & { meta?: any };
    column: ColumnType;
    client: any;
    options?: {
      currentUser?: { id: string; email: string };
      timezone?: string;
    };
  }): boolean | null | undefined {
    const { value, effectiveUidt, filter, column, client, options } = args;
    const op = filter.comparison_op as any;
    let res: boolean | null | undefined;
    let val: any = value;

    // ----- Date family (Date/DateTime/CreatedTime/LastModifiedTime, incl.
    // Formula/Rollup that resolve to a date). Empty-style ops are handled in
    // the generic switch below. -----
    if (DATE_TYPES.includes(effectiveUidt) && !BLANK_OPS.includes(op)) {
      const getTimezone = () => {
        return getNodejsTimezone(
          parseProp(filter.meta).timezone,
          parseProp(column.meta).timezone,
          options?.timezone
        );
      };

      // dayjs.tz() throws on a non-finite date, and Safari can't parse some dates dayjs accepts
      // (3-digit years); an invalid dayjs makes the comparison a no-match instead.
      const toTz = (value: any) => {
        if (!dayjs(value).isValid()) return dayjs(value);
        try {
          return dayjs.tz(value, getTimezone());
        } catch {
          return dayjs(NaN);
        }
      };
      const dateFormat =
        client === 'mysql2' ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD HH:mm:ssZ';

      let now = dayjs.tz(this.dateNow(), getTimezone());
      const dateFormatFromMeta = parseProp(column.meta)?.date_format;
      const dataVal: any = val;
      let filterVal: any = filter.value;
      if (dateFormatFromMeta && isDateMonthFormat(dateFormatFromMeta)) {
        // reset to 1st
        now = now.date(1);
        if (val) val = toTz(val).date(1);
      }
      if (filterVal) res = toTz(filterVal).isSame(dataVal, 'day');

      // hours/minutes compare against the exact instant, not whole days
      const timeSubOp = filter.comparison_sub_op;
      if (isTimeCountSubOp(timeSubOp)) {
        const exactNow = dayjs
          .tz(this.dateNow(), getTimezone())
          .startOf('second');
        const anchor = getTimeCountAnchor(timeSubOp, filter.value, exactNow);
        if (!anchor) return null;
        if (!dataVal) return op === 'neq' || op === 'not';
        const dataDayjs =
          effectiveUidt === UITypes.Date
            ? toTz(dataVal)
            : dayjs.utc(dataVal).tz(getTimezone());
        return matchTimeCount(timeSubOp, op, dataDayjs, anchor, exactNow);
      }

      // handle sub operation
      switch (filter.comparison_sub_op) {
        case 'today':
          filterVal = now;
          break;
        case 'tomorrow':
          filterVal = now.add(1, 'day');
          break;
        case 'yesterday':
          filterVal = now.add(-1, 'day');
          break;
        case 'oneWeekAgo':
          filterVal = now.add(-1, 'week');
          break;
        case 'oneWeekFromNow':
          filterVal = now.add(1, 'week');
          break;
        case 'oneMonthAgo':
          filterVal = now.add(-1, 'month');
          break;
        case 'oneMonthFromNow':
          filterVal = now.add(1, 'month');
          break;
        case 'daysAgo':
          if (!filterVal) return null;
          filterVal = now.add(-filterVal, 'day');
          break;
        case 'daysFromNow':
          if (!filterVal) return null;
          filterVal = now.add(filterVal, 'day');
          break;
        case 'exactDate':
          if (!filterVal) return null;
          break;
        // sub-ops for `isWithin` comparison
        case 'pastWeek':
          filterVal = now.add(-1, 'week');
          break;
        case 'pastMonth':
          filterVal = now.add(-1, 'month');
          break;
        case 'pastYear':
          filterVal = now.add(-1, 'year');
          break;
        case 'nextWeek':
          filterVal = now.add(1, 'week');
          break;
        case 'nextMonth':
          filterVal = now.add(1, 'month');
          break;
        case 'nextYear':
          filterVal = now.add(1, 'year');
          break;
        case 'pastNumberOfDays':
          if (!filterVal) return null;
          filterVal = now.add(-filterVal, 'day');
          break;
        case 'nextNumberOfDays':
          if (!filterVal) return null;
          filterVal = now.add(filterVal, 'day');
          break;
      }

      if (dataVal) {
        const getDayjsDataVal = () => {
          if (effectiveUidt === UITypes.Date) {
            return toTz(dataVal);
          } else {
            return dayjs.utc(dataVal).tz(getTimezone());
          }
        };
        // Sub-ops (today, daysAgo, …) already produce a tz-aware dayjs in
        // `filterVal`; an `exactDate`/no-sub-op filter leaves it a raw
        // string that dayjs would parse in the host's local zone. Coerce
        // raw values through `toTz` so both sides compare in the filter's
        // timezone (matches the backend's parseFilterValue).
        const cmpFilterVal = dayjs.isDayjs(filterVal)
          ? filterVal
          : toTz(filterVal);
        switch (op) {
          case 'eq':
          case 'gb_eq':
            res = getDayjsDataVal().isSame(cmpFilterVal, 'day');
            break;
          case 'neq':
          case 'not':
            res = !getDayjsDataVal().isSame(cmpFilterVal, 'day');
            break;
          case 'gt':
            res = getDayjsDataVal().isAfter(cmpFilterVal, 'day');
            break;
          case 'lt':
            res = getDayjsDataVal().isBefore(cmpFilterVal, 'day');
            break;
          case 'lte':
          case 'le':
            res = getDayjsDataVal().isSameOrBefore(cmpFilterVal, 'day');
            break;
          case 'gte':
          case 'ge':
            res = getDayjsDataVal().isSameOrAfter(cmpFilterVal, 'day');
            break;
          // `btw`/`nbtw` use the raw two-value range in `filter.value`
          // ("from,to"), not the sub-op-derived `filterVal`.
          case 'btw':
          case 'nbtw': {
            const [from, to] = ncToString(filter.value).split(',');
            const dataValDayjs = getDayjsDataVal();
            const within =
              dataValDayjs.isSameOrAfter(toTz(from), 'day') &&
              dataValDayjs.isSameOrBefore(toTz(to), 'day');
            res = op === 'btw' ? within : !within;
            break;
          }
          case 'isWithin': {
            const subOp = filter.comparison_sub_op;
            if (isCalendarPeriodSubOp(subOp) || subOp === DATE_RANGE_SUB_OP) {
              const tz = getTimezone();
              res = isDateWithinPeriod(
                subOp,
                filter.value,
                getDayjsDataVal(),
                dayjs.tz(this.dateNow(), tz),
                (end) => parseDateInTimezone(end, tz)
              );
              break;
            }
            let now = dayjs
              .tz(this.dateNow(), getTimezone())
              .format(dateFormat)
              .toString();
            now = effectiveUidt === UITypes.Date ? now.substring(0, 10) : now;
            switch (filter.comparison_sub_op) {
              case 'pastWeek':
              case 'pastMonth':
              case 'pastYear':
              case 'pastNumberOfDays': {
                // the 'today' need to be included, hence we don't use isBetween
                const dataValDayjs = getDayjsDataVal();
                res =
                  dataValDayjs.isSameOrAfter(filterVal, 'day') &&
                  dataValDayjs.isSameOrBefore(now, 'day');
                break;
              }
              case 'nextWeek':
              case 'nextMonth':
              case 'nextYear':
              case 'nextNumberOfDays': {
                // the 'today' need to be included, hence we don't use isBetween
                const dataValDayjs = getDayjsDataVal();
                res =
                  dataValDayjs.isSameOrAfter(now, 'day') &&
                  dataValDayjs.isSameOrBefore(filterVal, 'day');
                break;
              }
            }
          }
        }
      } else {
        // A missing date value is "not equal to" any concrete date —
        // mirrors the backend `neq`/`not` clause that ORs in `IS NULL`,
        // so realtime updates don't drop rows whose date got cleared.
        // Every other op fails on NULL server-side. Explicit `false`: an
        // `undefined` here resets the AND chain in `validateSync`.
        res = op === 'neq' || op === 'not';
      }
      return res;
    }

    switch (typeof filter.value) {
      case 'boolean':
        val = !!value;
        break;
      case 'number':
        val = +value;
        break;
    }

    // JSON has full operator support (eq/neq/like/nlike/blank/is/…).
    if (effectiveUidt === UITypes.JSON) {
      return this.compareJson({ value, filter, column });
    }

    // Time equality delegates to the column helper's deep comparison.
    if (effectiveUidt === UITypes.Time && op === 'eq') {
      return ColumnHelper.getColumn(UITypes.Time).equalityComparison(
        val,
        filter.value,
        { col: column }
      );
    }

    // Time ordered comparisons — coerce "HH:mm:ss" to seconds (a plain `+`
    // would yield NaN).
    if (
      effectiveUidt === UITypes.Time &&
      ['gt', 'lt', 'gte', 'ge', 'lte', 'le', 'btw', 'nbtw'].includes(op)
    ) {
      const cell = timeToSeconds(value);
      if (op === 'btw' || op === 'nbtw') {
        const [from, to] = ncToString(filter.value).split(',');
        const within =
          !isNaN(cell) &&
          cell >= timeToSeconds(from) &&
          cell <= timeToSeconds(to);
        return op === 'btw' ? within : !isNaN(cell) && !within;
      }
      const other = timeToSeconds(filter.value);
      if (isNaN(cell) || isNaN(other)) return false;
      switch (op) {
        case 'gt':
          return cell > other;
        case 'lt':
          return cell < other;
        case 'gte':
        case 'ge':
          return cell >= other;
        case 'lte':
        case 'le':
          return cell <= other;
      }
    }

    // decimals often arrive as strings ("60.50"), so equality is numeric
    const sameNumber =
      NUMERIC_COMPARE_TYPES.includes(effectiveUidt) &&
      ncToString(value).trim() !== '' &&
      ncToString(filter.value).trim() !== '' &&
      !isNaN(+value) &&
      !isNaN(+filter.value!)
        ? +value === +filter.value!
        : undefined;

    switch (op) {
      case 'eq':
      case 'gb_eq':
        res = sameNumber ?? val == filter.value;
        break;
      case 'neq':
      case 'not':
        res = sameNumber === undefined ? val != filter.value : !sameNumber;
        break;
      case 'ieq':
        res = ncEqualsIgnoreCase(value, filter.value);
        break;
      case 'nieq':
        res = !ncEqualsIgnoreCase(value, filter.value);
        break;
      case 'like':
        res =
          ncToString(value)
            .toLowerCase()
            .indexOf(ncToString(filter.value).toLowerCase()) > -1;
        break;
      case 'nlike':
        res =
          ncToString(value)
            .toLowerCase()
            .indexOf(ncToString(filter.value).toLowerCase()) === -1;
        break;
      case 'empty':
      case 'blank':
        res = isBlankValue(value) || isUnratedRating(effectiveUidt, value);
        break;
      case 'notempty':
      case 'notblank':
        res = !isBlankValue(value) && !isUnratedRating(effectiveUidt, value);
        break;
      // a checkbox may arrive as true / 1 / "1" / "0" depending on the database
      case 'checked':
        res = parseCheckboxValue(value) ?? !!value;
        break;
      case 'notchecked':
        res = !(parseCheckboxValue(value) ?? !!value);
        break;
      case 'null':
      case 'gb_null':
        res = value === null || value === undefined || value === '';
        break;
      case 'notnull':
        res = value !== null;
        break;
      case 'allof':
      case 'anyof':
      case 'nallof':
      case 'nanyof': {
        const filterItems = splitFilterOptions(filter.value);
        // A select filter with no option picked yet constrains nothing: the
        // server builds no membership clause for an empty list, so the row
        // must not be treated as filtered out here either.
        if (!filterItems.length) {
          res = true;
          break;
        }
        const cellItems = ncToString(value).split(',');
        const matches =
          op === 'allof' || op === 'nallof'
            ? filterItems.every((item) => cellItems.includes(item))
            : filterItems.some((item) => cellItems.includes(item));
        res = op === 'allof' || op === 'anyof' ? matches : !matches;
        break;
      }
      case 'lt':
        res = +value < +filter.value;
        break;
      case 'lte':
      case 'le':
        res = +value <= +filter.value;
        break;
      case 'gt':
        res = +value > +filter.value;
        break;
      case 'gte':
      case 'ge':
        res = +value >= +filter.value;
        break;
      case 'btw':
      case 'nbtw': {
        // value is "lower,upper" (inclusive). A missing/blank cell is
        // outside any range — like SQL `BETWEEN`/`NOT BETWEEN` over
        // NULL, neither matches — so both ops are false for it.
        const [lowerRaw, upperRaw] = ncToString(filter.value).split(',');
        const lower = +lowerRaw;
        const upper = +upperRaw;
        const hasVal = !(value === '' || value === null || value === undefined);
        const num = hasVal ? +value : NaN;
        const within =
          !isNaN(num) &&
          !isNaN(lower) &&
          !isNaN(upper) &&
          num >= lower &&
          num <= upper;
        res = op === 'btw' ? within : !isNaN(num) && !within;
        break;
      }
      case 'in': {
        const list = (
          Array.isArray(filter.value)
            ? filter.value
            : ncToString(filter.value).split(',')
        ).map((v) => ncToString(v).trim());
        res = list.includes(ncToString(value).trim());
        break;
      }
      case 'is':
        switch (filter.value) {
          case null:
          case 'null':
            res = value === null || value === undefined;
            break;
          case 'notnull':
            res = !(value === null || value === undefined);
            break;
          case 'empty':
            res = value === '' || value === null || value === undefined;
            break;
          case 'notempty':
            res = !(value === '' || value === null || value === undefined);
            break;
          case 'true':
            res = value === true || value === 1;
            break;
          case 'false':
            res = value === false || value === 0;
            break;
          default:
            res = val == filter.value;
        }
        break;
      case 'isnot':
        switch (filter.value) {
          case null:
          case 'null':
            res = !(value === null || value === undefined);
            break;
          case 'notnull':
            res = value === null || value === undefined;
            break;
          case 'empty':
            res = !(value === '' || value === null || value === undefined);
            break;
          case 'notempty':
            res = value === '' || value === null || value === undefined;
            break;
          case 'true':
            res = !(value === true || value === 1);
            break;
          case 'false':
            res = !(value === false || value === 0);
            break;
          default:
            res = val != filter.value;
        }
        break;
    }
    return res;
  }

  /**
   * Full JSON operator support, mirroring the backend JSON field handler. A JSON
   * cell counts as blank when it is null/'' OR an empty object/array (`{}`/`[]`),
   * matching the dialect's `IS NULL OR = '{}' OR = '[]'`.
   */
  protected compareJson(args: {
    value: any;
    filter: FilterType & { meta?: any };
    column: ColumnType;
  }): boolean {
    const { value, filter, column } = args;
    const op = filter.comparison_op as any;
    const jsonHelper = ColumnHelper.getColumn(UITypes.JSON);
    const hasFilterVal = !(
      filter.value === '' ||
      filter.value === null ||
      filter.value === undefined
    );

    const jsonToStr = (v: any): string | null => {
      if (v === null || v === undefined) return null;
      if (typeof v === 'object') return JSON.stringify(v);
      return ncToString(v);
    };
    const isJsonBlank = (v: any): boolean => {
      const s = jsonToStr(v);
      return s === null || s === '' || s === '{}' || s === '[]';
    };
    const contains = () => {
      const s = jsonToStr(value);
      return (
        s !== null &&
        s.toLowerCase().includes(ncToString(filter.value).toLowerCase())
      );
    };

    switch (op) {
      case 'eq':
      case 'gb_eq':
        if (!hasFilterVal) return isJsonBlank(value);
        if (value === null || value === undefined) return false;
        return jsonHelper.equalityComparison(value, filter.value, {
          col: column,
        });
      case 'neq':
      case 'not':
        if (!hasFilterVal) return !isJsonBlank(value);
        // A null cell is "not equal" to any concrete value (dialect ORs IS NULL).
        if (value === null || value === undefined) return true;
        return !jsonHelper.equalityComparison(value, filter.value, {
          col: column,
        });
      case 'like':
        // empty needle → matches any non-null cell (mirrors backend whereNotNull)
        return hasFilterVal
          ? contains()
          : value !== null && value !== undefined;
      case 'nlike':
        return hasFilterVal
          ? !contains()
          : value !== null && value !== undefined;
      case 'blank':
      case 'empty':
      case 'null':
      case 'gb_null':
        return isJsonBlank(value);
      case 'notblank':
      case 'notempty':
      case 'notnull':
        return !isJsonBlank(value);
      case 'is':
        switch (filter.value) {
          case null:
          case 'null':
          case 'blank':
          case 'empty':
            return isJsonBlank(value);
          case 'notnull':
          case 'notblank':
          case 'notempty':
            return !isJsonBlank(value);
          default:
            return false;
        }
      case 'isnot':
        switch (filter.value) {
          case 'null':
          case 'blank':
          case 'empty':
            return !isJsonBlank(value);
          case 'notnull':
          case 'notblank':
          case 'notempty':
            return isJsonBlank(value);
          default:
            return false;
        }
      default:
        // Ordered/membership ops aren't meaningful for JSON (dialect rejects them).
        return false;
    }
  }

  /**
   * A non-user lookup cell is an array of looked-up scalar values. Match
   * semantics mirror the backend's EXISTS-subquery: emptiness ops check the
   * resolved count, membership ops (eq/like/anyof/…) compare against the set of
   * values, and ordered/typed ops (gt/lt/btw/date/…) match if ANY element
   * satisfies the per-value comparison.
   */
  protected compareLookupArray(args: {
    value: any;
    effectiveUidt: UITypes;
    filter: FilterType & { meta?: any };
    column: ColumnType;
    client: any;
    options?: {
      currentUser?: { id: string; email: string };
      timezone?: string;
    };
  }): boolean | null | undefined {
    const { value, effectiveUidt, filter, column, client, options } = args;
    const op = filter.comparison_op as any;

    const arr = (
      Array.isArray(value)
        ? value
        : value === null || value === undefined
        ? []
        : [value]
    ).flat(Infinity);
    const present = arr.filter(
      (v) => !(v === null || v === undefined || v === '')
    );
    const rated = present.filter((v) => !isUnratedRating(effectiveUidt, v));

    if (['empty', 'blank'].includes(op)) {
      return rated.length === 0;
    }
    if (['notempty', 'notblank'].includes(op)) {
      return rated.length > 0;
    }
    if (['null', 'gb_null'].includes(op)) {
      return present.length === 0;
    }
    if (op === 'notnull') {
      return present.length > 0;
    }

    const childValues = present.map((v) => ncToString(v));
    const splitFilter = () =>
      ncToString(filter.value)
        .split(',')
        .map((v) => v.trim());

    switch (op) {
      case 'eq':
      case 'gb_eq':
        return childValues.includes(ncToString(filter.value));
      case 'neq':
      case 'not':
        return !childValues.includes(ncToString(filter.value));
      case 'ieq':
        return childValues.some((v) => ncEqualsIgnoreCase(v, filter.value));
      case 'nieq':
        return !childValues.some((v) => ncEqualsIgnoreCase(v, filter.value));
      case 'like':
        return childValues.some((v) =>
          v.toLowerCase().includes(ncToString(filter.value).toLowerCase())
        );
      case 'nlike':
        return !childValues.some((v) =>
          v.toLowerCase().includes(ncToString(filter.value).toLowerCase())
        );
      case 'anyof':
        return childValues.some((v) => splitFilter().includes(v));
      case 'nanyof':
        return !childValues.some((v) => splitFilter().includes(v));
      case 'allof':
        return splitFilter().every((f) => childValues.includes(f));
      case 'nallof':
        return !splitFilter().every((f) => childValues.includes(f));
    }

    // Ordered / typed ops (numeric & date comparisons, btw, is/isnot, …):
    // a lookup matches if any of its values satisfies the scalar comparison.
    if (!present.length) return false;
    return present.some(
      (v) =>
        this.compareScalar({
          value: v,
          effectiveUidt,
          filter,
          column,
          client,
          options,
        }) === true
    );
  }
}

export function validateRowFilters(params: {
  filters: (FilterType & { meta?: any })[];
  data: any;
  columns: ColumnType[];
  client: any;
  metas: Record<string, any>;
  baseId?: string;
  options?: {
    currentUser?: {
      id: string;
      email: string;
    };
    timezone?: string;
    /** Fail a condition on a column absent from `columns` instead of skipping it. */
    missingColumnNeverMatches?: boolean;
  };
  /** Internal: input is already a built tree (recursive call). */
  isTree?: boolean;
}) {
  return new RowFilterValidator().validateSync(params);
}
