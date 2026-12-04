import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc.js';
import customParseFormat from 'dayjs/plugin/customParseFormat.js';
import {
  COMPARISON_SUB_OPS,
  DATE_RANGE_PENDING,
  DATE_RANGE_SUB_OP,
  DAY_COUNT_COMPARISON_SUB_OPS,
  getCalendarPeriodRange,
  getNodejsTimezone,
  getTimeCountAnchor,
  getTimeCountRange,
  IS_WITHIN_COMPARISON_SUB_OPS,
  isCalendarPeriodSubOp,
  isDateTimeStringHasTimezone,
  isFieldTrackingLmtCol,
  isTimeCountSubOp,
  parseDateInTimezone,
  parseDateRangeValue,
  parseDateTimeValue,
  parseProp,
  UITypes,
} from 'nocodb-sdk';
import debug from 'debug';
import type { NcContext, TimeCountSubOp } from 'nocodb-sdk';
import type { IBaseModelSqlV2 } from '~/db/IBaseModelSqlV2';
import type { MetaService } from '~/meta/meta.service';
import type {
  FilterOperationResult,
  FilterOptions,
  FilterVerificationResult,
  SortOptions,
} from '~/db/field-handler/field-handler.interface';
import type { Filter } from '~/models';
import type CustomKnex from '~/db/CustomKnex';
import type { Knex } from '~/db/CustomKnex';
import type { Column } from '~/models';
import { NcError } from '~/helpers/catchError';
import { GenericFieldHandler } from '~/db/field-handler/handlers/generic';
import { lmtFieldQueryBuilder } from '~/db/formulav2/lmtFieldQueryBuilder';
import { padShortFraction } from '~/helpers/dateTimePrecision';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(customParseFormat);

const dateTimeHandlerDebug = debug('nc:DateTimeGeneralHandler');

/**
 * Why a raw DateTime/Date input cannot be read, or null when it can.
 * dayjs rolls an out-of-range clock ("25:00:00") into the next day instead of
 * failing, and a number is read as epoch seconds, so epoch milliseconds land
 * far outside the calendar.
 */
export const dateTimeInputProblem = (value: unknown): string | null => {
  if (typeof value === 'number') {
    const year = dayjs.unix(value).utc().year();
    return year < 1000 || year > 9999
      ? 'numbers are read as epoch seconds; send an ISO date-time string'
      : null;
  }
  if (typeof value === 'string') {
    const clock = value.match(/(?:^|[T\s])(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (
      clock &&
      (+clock[1] > 23 ||
        +clock[2] > 59 ||
        (clock[3] !== undefined && +clock[3] > 59))
    ) {
      return 'the time is out of range';
    }
  }
  return null;
};

/** A string in the field's own `date_format`, as ISO, or null if it does not match. */
export const dateTimeFromFormat = (
  value: unknown,
  format: unknown,
): string | null => {
  if (typeof value !== 'string' || typeof format !== 'string' || !format) {
    return null;
  }
  const parsed = dayjs.utc(value, format, true);
  return parsed.isValid() ? parsed.format('YYYY-MM-DD HH:mm:ssZ') : null;
};

const isWithinSubOp = (subOp: string) =>
  (IS_WITHIN_COMPARISON_SUB_OPS as readonly string[]).includes(subOp);

// Calendar periods and date ranges: bounds, not an anchor day for eq/lt/...
const isIsWithinOnlyPeriod = (filter: Filter) =>
  isCalendarPeriodSubOp(filter.comparison_sub_op) ||
  filter.comparison_sub_op === DATE_RANGE_SUB_OP;

// operations a date field filters with
export const DATE_TIME_FILTER_OPERATIONS: string[] = [
  'gb_eq',
  'gb_null',
  'eq',
  'neq',
  'not',
  'empty',
  'notempty',
  'null',
  'notnull',
  'blank',
  'notblank',
  'gt',
  'lt',
  'gte',
  'lte',
  'ge',
  'le',
  'isnot',
  'is',
  'isWithin',
  'in',
];

const NULL_CHECK_OPS = [
  'blank',
  'notblank',
  'null',
  'notnull',
  'empty',
  'notempty',
  'gb_null',
];

/**
 * Why a date filter's sub-op or value can't be evaluated, or null. An unknown
 * sub-op otherwise yields no clause and matches every row.
 */
export const dateFilterSubOpProblem = (
  filter: Pick<Filter, 'comparison_op' | 'comparison_sub_op' | 'value'>,
): string | null => {
  const op = filter.comparison_op as string;
  if (NULL_CHECK_OPS.includes(op) || op === 'in') return null;

  const subOp = filter.comparison_sub_op as string;
  const value = filter.value as unknown;
  const hasValue = value !== null && value !== undefined && value !== '';

  if (subOp && !(COMPARISON_SUB_OPS as readonly string[]).includes(subOp)) {
    return `Sub-operation '${subOp}' is not supported`;
  }
  if (
    hasValue &&
    (DAY_COUNT_COMPARISON_SUB_OPS as readonly string[]).includes(subOp) &&
    !(
      (typeof value === 'number' || typeof value === 'string') &&
      `${value}`.trim() !== '' &&
      Number.isFinite(Number(value))
    )
  ) {
    return `Value '${value}' for '${subOp}' must be a number of days`;
  }
  if (
    hasValue &&
    isTimeCountSubOp(subOp) &&
    !(
      (typeof value === 'number' || typeof value === 'string') &&
      `${value}`.trim() !== '' &&
      Number.isFinite(Number(value))
    )
  ) {
    return `Value '${value}' for '${subOp}' must be a number of ${
      /hour/i.test(subOp) ? 'hours' : 'minutes'
    }`;
  }
  // the v3 where parser leaves an unrecognised sub-op in an array value
  if (Array.isArray(value)) {
    return `Value '${value.join(',')}' is not a date`;
  }
  return null;
};

export class DateTimeGeneralHandler extends GenericFieldHandler {
  dateValueFormat = 'YYYY-MM-DD HH:mm:ss';

  override async verifyFilter(filter: Filter, column: Column) {
    if (!DATE_TIME_FILTER_OPERATIONS.includes(filter.comparison_op)) {
      return {
        isValid: false,
        errors: [
          `Operation ${filter.comparison_op} is not supported for type ${column.uidt} on column ${column.title}`,
        ],
      } as FilterVerificationResult;
    }
    // `is`/`isnot` with a blank/null keyword maps to a NULL check, not a date
    // comparison — accept it as-is instead of trying to parse the keyword
    // (e.g. 'null') as a date value.
    if (
      ['is', 'isnot'].includes(filter.comparison_op) &&
      ['blank', 'notblank', 'null', 'notnull', 'empty', 'notempty'].includes(
        filter.value,
      )
    ) {
      return {
        isValid: true,
      } as FilterVerificationResult;
    }

    const subOpProblem = dateFilterSubOpProblem(filter);
    if (subOpProblem) {
      return {
        isValid: false,
        errors: [`${subOpProblem} on column ${column.title}`],
      } as FilterVerificationResult;
    }

    if (isTimeCountSubOp(filter.comparison_sub_op)) {
      if (column.uidt === UITypes.Date) {
        return {
          isValid: false,
          errors: [
            `Sub-operation ${filter.comparison_sub_op} is not supported for type ${column.uidt} on column ${column.title}`,
          ],
        } as FilterVerificationResult;
      }
      if (
        (filter.comparison_op === 'isWithin') !==
        isWithinSubOp(filter.comparison_sub_op)
      ) {
        return {
          isValid: false,
          errors: [
            `Sub-operation ${filter.comparison_sub_op} is not supported with ${filter.comparison_op} on column ${column.title}`,
          ],
        } as FilterVerificationResult;
      }
    }

    // older mismatched pairs (eq + pastWeek) may be saved: reject only these
    if (isIsWithinOnlyPeriod(filter) && filter.comparison_op !== 'isWithin') {
      return {
        isValid: false,
        errors: [
          `Sub-operation ${filter.comparison_sub_op} is only supported with isWithin on column ${column.title}`,
        ],
      } as FilterVerificationResult;
    }

    if (filter.comparison_sub_op === DATE_RANGE_SUB_OP) {
      if (!parseDateRangeValue(filter.value)) {
        return {
          isValid: false,
          errors: [
            `Value ${filter.value} is not a valid date range for column ${column.title}`,
          ],
        } as FilterVerificationResult;
      }
    }

    if (filter.comparison_sub_op === 'exactDate' || !filter.comparison_sub_op) {
      // check if value is not null or empty
      if (
        !(
          filter.value === null ||
          typeof filter.value === 'undefined' ||
          filter.value === '' ||
          (filter.comparison_op === 'in' && Array.isArray(filter.value))
        )
      ) {
        const dateTimeValue = await parseDateTimeValue(filter.value, {
          col: column,
        });
        if (dateTimeValue === null || typeof dateTimeValue === 'undefined') {
          return {
            isValid: false,
            errors: [
              `Value ${filter.value} is not supported for type ${column.uidt} on column ${column.title}`,
            ],
          } as FilterVerificationResult;
        }
      }
    }
    return {
      isValid: true,
    } as FilterVerificationResult;
  }

  protected parseDateTime(params: {
    value: any;
    row: any;
    column: Column;
    options?: {
      baseModel?: IBaseModelSqlV2;
      context?: NcContext;
      metaService?: MetaService;
    };
  }) {
    // Allow null/undefined/empty values
    if (
      params.value === null ||
      params.value === undefined ||
      params.value === ''
    ) {
      return { value: null };
    }

    const problem = dateTimeInputProblem(params.value);
    if (problem) {
      NcError.invalidValueForField({
        value: params.value,
        column: params.column.title,
        type: params.column.uidt,
        reason: problem,
      });
    }

    let dayjsUtcValue: dayjs.Dayjs;
    if (
      params.value instanceof Date ||
      typeof params.value === 'string' ||
      typeof params.value === 'number'
    ) {
      if (params.value instanceof Date) {
        dayjsUtcValue = dayjs(params.value).utc();
      } else if (typeof params.value === 'string') {
        let strVal: any = params.value;
        const dateFormat = params.column.meta?.date_format;
        // A known format wins over the default guess: "10/03/2026" is Oct 3
        // to dayjs, but 10 Mar under DD/MM/YYYY.
        const byFormat = dateFormat
          ? dayjs.utc(params.value, dateFormat, true)
          : null;
        if (byFormat?.isValid()) {
          return { value: byFormat };
        }
        if (
          strVal.indexOf('-') < 0 &&
          strVal.indexOf('+') < 0 &&
          strVal.slice(-1) !== 'Z'
        ) {
          // if no timezone is given,
          // then append +00:00 to make it as UTC
          strVal += '+00:00';
        }
        dayjsUtcValue = dayjs(padShortFraction(strVal)).utc();
        if (!dayjsUtcValue.isValid() && dateFormat) {
          dayjsUtcValue = dayjs(strVal, dateFormat).utc();
        }
      } else if (typeof params.value === 'number') {
        dayjsUtcValue = dayjs.unix(params.value).utc();
      }
    }
    if (!dayjsUtcValue || !dayjsUtcValue.isValid()) {
      NcError.invalidValueForField({
        value: params.value,
        column: params.column.title,
        type: params.column.uidt,
      });
    }
    return { value: dayjsUtcValue };
  }

  override async parseUserInput(params: {
    value: any;
    row: any;
    column: Column;
    options?: {
      baseModel?: IBaseModelSqlV2;
      context?: NcContext;
      metaService?: MetaService;
    };
  }): Promise<{ value: any }> {
    return {
      value: this.parseDateTime(params).value?.format('YYYY-MM-DD HH:mm:ssZ'),
    };
  }

  protected getTimezone(
    _knex: CustomKnex,
    filter: Filter,
    column: Column,
    options: FilterOptions,
  ) {
    const { context } = options;

    const timezone = getNodejsTimezone(
      parseProp(filter.meta).timezone,
      parseProp(column.meta).timezone,
      context.timezone,
    );
    dateTimeHandlerDebug(
      'timezone: ' +
        JSON.stringify([
          parseProp(filter.meta).timezone,
          parseProp(column.meta).timezone,
          context.timezone,
        ]),
    );
    return timezone;
  }

  protected parseFilterValue(
    value: string,
    _knex: CustomKnex,
    filter: Filter,
    column: Column,
    options: FilterOptions,
  ) {
    const result = parseDateInTimezone(
      value,
      this.getTimezone(_knex, filter, column, options),
    );
    dateTimeHandlerDebug(
      'parseFilterValue ' +
        value +
        (isDateTimeStringHasTimezone(value)
          ? ' DateTimeStringHasTimezone: '
          : ' withoutTimezone: ') +
        result +
        ' ' +
        result.format(this.dateValueFormat),
    );
    return result;
  }

  // tests stub this to pin "now"
  dateNow(): Date {
    return new Date();
  }

  protected getNow(
    _knex: CustomKnex,
    filter: Filter & { groupby?: boolean },
    column: Column,
    options: FilterOptions,
  ) {
    const now = dayjs.tz(
      new Date(),
      this.getTimezone(_knex, filter, column, options),
    );
    if (filter.groupby) {
      return now.startOf('minute');
    }
    // the val will be start of day in timezone
    return now.startOf('day');
  }

  protected comparisonBetween(
    {
      sourceField,
      anchorDate,
      rangeDate,
      qb,
    }: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
      anchorDate: dayjs.Dayjs;
      rangeDate: dayjs.Dayjs;
      qb: Knex.QueryBuilder;
    },
    { knex }: { knex: CustomKnex; filter: Filter; column: Column },
    _options: FilterOptions,
  ) {
    // an end-of-day bound written without milliseconds drops 23:59:59.4;
    // the next instant as an exclusive bound keeps it
    if (rangeDate.millisecond() === 999) {
      qb.where(
        knex.raw('?? >= ? and ?? < ?', [
          sourceField,
          anchorDate.utc().format(this.dateValueFormat),
          sourceField,
          rangeDate.add(1, 'millisecond').utc().format(this.dateValueFormat),
        ]),
      );
      return;
    }
    qb.where(
      knex.raw('?? between ? and ?', [
        sourceField,
        anchorDate.utc().format(this.dateValueFormat),
        rangeDate.utc().format(this.dateValueFormat),
      ]),
    );
  }

  protected comparisonOp(
    {
      sourceField,
      val,
      qb,
      comparisonOp,
    }: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: dayjs.Dayjs;
      qb: Knex.QueryBuilder;
      comparisonOp: '<' | '<=' | '>' | '>=';
    },
    { knex }: { knex: CustomKnex; filter: Filter; column: Column },
    _options: FilterOptions,
  ) {
    // an end-of-day bound (…59.999) against the next instant, as
    // comparisonBetween does, so eq / neq / lte / gt agree on 23:59:59.4
    if (
      val.millisecond() === 999 &&
      (comparisonOp === '>' || comparisonOp === '<=')
    ) {
      val = val.add(1, 'millisecond');
      comparisonOp = comparisonOp === '>' ? '>=' : '<';
    }
    qb.where(
      knex.raw(`?? ${comparisonOp} ?`, [
        sourceField,
        val.utc().format(this.dateValueFormat),
      ]),
    );
  }

  override async applySort(
    qb: Knex.QueryBuilder,
    column: Column,
    direction: 'asc' | 'desc',
    options: SortOptions,
  ): Promise<void> {
    // a LastModifiedTime column tracking specific fields has no physical
    // column — sort on its synthetic formula expression
    if (isFieldTrackingLmtCol(column)) {
      const { alias, nulls, baseModel } = options;
      const builder = (
        await lmtFieldQueryBuilder({
          baseModel,
          column,
          model: await column.getModel(),
          tableAlias: alias,
        })
      ).builder;
      // knex silently drops its `nulls` argument when the order-by target is a
      // raw expression, which would leave blank rows at the opposite end from
      // where a physical LastModifiedTime column puts them — spell it out
      const dir = direction === 'desc' ? 'desc' : 'asc';
      qb.orderByRaw(
        `?? ${dir}${
          nulls === 'FIRST' || nulls === 'LAST'
            ? ` nulls ${nulls.toLowerCase()}`
            : ''
        }`,
        [builder],
      );
      return;
    }
    return super.applySort(qb, column, direction, options);
  }

  override async filter(
    knex: CustomKnex,
    filter: Filter & { groupby?: boolean },
    column: Column,
    options: FilterOptions,
  ) {
    const { alias } = options;
    const field =
      options.customWhereClause ??
      (isFieldTrackingLmtCol(column)
        ? // a LastModifiedTime column tracking specific fields has no
          // physical column — filter on its synthetic formula expression
          (
            await lmtFieldQueryBuilder({
              baseModel: options.baseModel,
              column,
              model: await column.getModel(),
              tableAlias: alias,
            })
          ).builder
        : alias
        ? `${alias}.${column.column_name}`
        : column.column_name);

    // `in` with an array value is an internal raw-value batch (e.g. the
    // BelongsTo DataLoader keyed on raw values) — pass it through untouched.
    // A string value is a user filter of comma-separated datetimes: normalize
    // each entry to the offset-less UTC wall-clock form used by eq/between
    // (`dateValueFormat`) before building the IN list. Without this the raw
    // values keep their `+00:00` offset token, which dialects that pin a
    // session datetime format — Oracle's NLS formats — reject outright
    // (ORA-01830 / ORA-01861), turning the read into a 400. Non-date entries
    // are left as-is so the clause still works for malformed input.
    if (filter.comparison_op === 'in') {
      let inValue: string | string[] = filter.value;
      if (typeof inValue === 'string') {
        inValue = inValue.split(',').map((raw) => {
          const trimmed = raw.trim();
          const parsed = dayjs.utc(trimmed);
          return parsed.isValid()
            ? parsed.format(this.dateValueFormat)
            : trimmed;
        });
      }
      return await this.handleFilter(
        { val: inValue, sourceField: field },
        { knex, filter, column },
        options,
      );
    }

    // `is`/`isnot` with a blank/null keyword is a NULL check — route straight to
    // the generic handler so the keyword (e.g. 'null') is not parsed as a date,
    // which previously yielded an empty clause and silently returned all rows.
    if (
      ['is', 'isnot'].includes(filter.comparison_op) &&
      ['blank', 'notblank', 'null', 'notnull', 'empty', 'notempty'].includes(
        filter.value,
      )
    ) {
      return await this.handleFilter(
        { val: filter.value, sourceField: field },
        { knex, filter, column },
        options,
      );
    }

    // top-level NULL-check operators carry no date value — route straight to the
    // generic handler. Otherwise they fall through to the date-parsing path below
    // where the missing anchorDate short-circuits to an empty clause (all rows).
    if (
      ['blank', 'notblank', 'null', 'notnull', 'empty', 'notempty'].includes(
        filter.comparison_op,
      )
    ) {
      return await this.handleFilter(
        { val: filter.value, sourceField: field },
        { knex, filter, column },
        options,
      );
    }

    if (isTimeCountSubOp(filter.comparison_sub_op)) {
      return this.filterTimeCount(
        field,
        filter.comparison_sub_op,
        { knex, filter, column },
        options,
      );
    }

    const now = this.getNow(knex, filter, column, options);
    let anchorDate: dayjs.Dayjs;
    const emptyResult = { clause: () => {} } as FilterOperationResult;

    if (isIsWithinOnlyPeriod(filter)) {
      // nested filters skip verifyFilter. A request's filter is rejected; a
      // saved one (lookup/link filters aren't verified on save) matches no
      // rows, so it can't break every later read of the view
      const invalid = (detail: string) => {
        if (!filter.id) NcError.get(options.context).invalidFilter(detail);
        return { clause: (qb: Knex.QueryBuilder) => qb.whereRaw('1 = 0') };
      };
      // without isWithin no anchor is set and the empty clause would match
      // every row
      if (filter.comparison_op !== 'isWithin') {
        return invalid(
          `${column.title} ${filter.comparison_op} ${filter.comparison_sub_op}`,
        );
      }
      let bounds: [dayjs.Dayjs, dayjs.Dayjs];
      if (isCalendarPeriodSubOp(filter.comparison_sub_op)) {
        bounds = getCalendarPeriodRange(filter.comparison_sub_op, now);
      } else {
        const range = parseDateRangeValue(filter.value);
        // a blank end on a saved/UI filter is still being picked: any dated
        // row matches, as in the row validator (the `where` parser rejects it)
        if (range === DATE_RANGE_PENDING) {
          return {
            clause: (qb) => qb.where(knex.raw('?? is not null', [field])),
          };
        }
        if (!range) {
          return invalid(`${column.title} dateRange ${filter.value}`);
        }
        const [from, to] = range.map((v) =>
          this.parseFilterValue(v, knex, filter, column, options),
        );
        bounds = [from.startOf('day'), to.endOf('day')];
      }
      return {
        rootApply: undefined,
        clause: (qb: Knex.QueryBuilder) => {
          qb.where((nestedQb) => {
            this.comparisonBetween(
              {
                sourceField: field,
                val: undefined,
                anchorDate: bounds[0],
                rangeDate: bounds[1],
                qb: nestedQb,
              },
              { knex, filter, column },
              options,
            );
          });
        },
      };
    }

    // handle sub operation
    switch (filter.comparison_sub_op) {
      case 'today':
        anchorDate = now;
        break;
      case 'tomorrow':
        anchorDate = now.add(1, 'day');
        break;
      case 'yesterday':
        anchorDate = now.add(-1, 'day');
        break;
      case 'oneWeekAgo':
        anchorDate = now.add(-1, 'week');
        break;
      case 'oneWeekFromNow':
        anchorDate = now.add(1, 'week');
        break;
      case 'oneMonthAgo':
        anchorDate = now.add(-1, 'month');
        break;
      case 'oneMonthFromNow':
        anchorDate = now.add(1, 'month');
        break;
      case 'daysAgo':
        if (!filter.value) return emptyResult;
        anchorDate = now.add(-filter.value, 'day');
        break;
      case 'daysFromNow':
        if (!filter.value) return emptyResult;
        anchorDate = now.add(Number(filter.value), 'day');
        break;
      case 'exactDate':
        if (!filter.value) return emptyResult;
        anchorDate = this.parseFilterValue(
          filter.value,
          knex,
          filter,
          column,
          options,
        );
        anchorDate = filter.groupby ? anchorDate : anchorDate.startOf('day');
        dateTimeHandlerDebug(
          'exactDate anchorDate ' + anchorDate.format(this.dateValueFormat),
        );
        break;
      // sub-ops for `isWithin` comparison
      case 'pastWeek':
        anchorDate = now.add(-1, 'week');
        break;
      case 'pastMonth':
        anchorDate = now.add(-1, 'month');
        break;
      case 'pastYear':
        anchorDate = now.add(-1, 'year');
        break;
      case 'nextWeek':
        anchorDate = now.add(1, 'week');
        break;
      case 'nextMonth':
        anchorDate = now.add(1, 'month');
        break;
      case 'nextYear':
        anchorDate = now.add(1, 'year');
        break;
      case 'pastNumberOfDays':
        if (!filter.value) return emptyResult;
        anchorDate = now.add(-filter.value, 'day');
        break;
      case 'nextNumberOfDays':
        if (!filter.value) return emptyResult;
        anchorDate = now.add(Number(filter.value), 'day');
        break;
    }
    // for straight date value without sub op
    if (!filter.comparison_sub_op && filter.value) {
      try {
        anchorDate = this.parseFilterValue(
          filter.value,
          knex,
          filter,
          column,
          options,
        );
      } catch {
        anchorDate = undefined;
      }
      // No date equals a non-date. An empty clause here returned every row for
      // filters nested under a link, which skip top-level validation (#10695).
      if (!anchorDate?.isValid()) {
        return { clause: (qb) => qb.whereRaw('1 = 0') };
      }
      anchorDate = filter.groupby ? anchorDate : anchorDate.startOf('day');
    }
    if (!anchorDate) {
      return emptyResult;
    }
    if (filter.comparison_op === 'isWithin') {
      return await this.filterIsWithin(
        { val: anchorDate.valueOf(), sourceField: field },
        { knex, filter, column },
        options,
      );
    }

    return await this.handleFilter(
      { val: anchorDate?.valueOf(), sourceField: field },
      { knex, filter, column },
      options,
    );
  }

  // hoursAgo, pastNumberOfMinutes, ...: from the exact instant, not whole days
  protected filterTimeCount(
    sourceField: string | Knex.QueryBuilder | Knex.RawBuilder,
    subOp: TimeCountSubOp,
    rootArgs: { knex: CustomKnex; filter: Filter; column: Column },
    options: FilterOptions,
  ): FilterOperationResult {
    const { knex, filter, column } = rootArgs;
    const op = filter.comparison_op as string;
    const now = dayjs
      .tz(this.dateNow(), this.getTimezone(knex, filter, column, options))
      .startOf('second');
    const anchor = getTimeCountAnchor(subOp, filter.value, now);
    // no number yet: the filter is still being filled in
    if (!anchor) return { clause: () => {} };

    // nested filters skip verifyFilter: reject a request's, a saved one
    // matches no rows
    const invalid = () => {
      if (!filter.id) {
        NcError.get(options.context).invalidFilter(
          `${column.title} ${op} ${subOp}`,
        );
      }
      return { clause: (qb: Knex.QueryBuilder) => qb.whereRaw('1 = 0') };
    };
    if ((op === 'isWithin') !== isWithinSubOp(subOp)) return invalid();

    const [from, to] = getTimeCountRange(subOp, op, anchor, now);
    const compare = (
      qb: Knex.QueryBuilder,
      comparisonOp: '<' | '<=' | '>' | '>=',
      val: dayjs.Dayjs,
    ) =>
      this.comparisonOp(
        { sourceField, val, qb, comparisonOp },
        rootArgs,
        options,
      );
    const where =
      (apply: (qb: Knex.QueryBuilder) => void) => (qb: Knex.QueryBuilder) =>
        qb.where((nestedQb) => apply(nestedQb));

    switch (op) {
      case 'isWithin':
      case 'eq':
      case 'gb_eq':
        return {
          clause: where((qb) =>
            this.comparisonBetween(
              {
                sourceField,
                val: undefined,
                anchorDate: from,
                rangeDate: to,
                qb,
              },
              rootArgs,
              options,
            ),
          ),
        };
      case 'neq':
      case 'not':
        return {
          clause: where((qb) => {
            compare(qb, '<', from);
            qb.orWhere((nestedQb) => compare(nestedQb, '>', to));
            qb.orWhereNull(sourceField as any);
          }),
        };
      case 'gt':
        return { clause: where((qb) => compare(qb, '>', anchor)) };
      case 'gte':
      case 'ge':
        return { clause: where((qb) => compare(qb, '>=', anchor)) };
      case 'lt':
        return { clause: where((qb) => compare(qb, '<', anchor)) };
      case 'lte':
      case 'le':
        return { clause: where((qb) => compare(qb, '<=', anchor)) };
      default:
        return invalid();
    }
  }

  override async filterEq(
    args: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
    },
    rootArgs: {
      knex: CustomKnex;
      filter: Filter & { groupby?: boolean };
      column: Column;
    },
    _options: FilterOptions,
  ) {
    const { knex, filter, column } = rootArgs;
    const anchorDate = dayjs.tz(
      args.val,
      this.getTimezone(knex, filter, column, _options),
    );
    const rangeDate = filter.groupby
      ? anchorDate.add(1, 'minute').add(-1, 'milliseconds')
      : anchorDate.add(24, 'hours').add(-1, 'milliseconds');

    return {
      rootApply: undefined,
      clause: (qb: Knex.QueryBuilder) => {
        qb.where((nestedQb) => {
          this.comparisonBetween(
            { ...args, anchorDate, rangeDate, qb: nestedQb },
            rootArgs,
            _options,
          );
        });
      },
    };
  }

  override async filterNeq(
    args: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
    },
    rootArgs: { knex: CustomKnex; filter: Filter; column: Column },
    _options: FilterOptions,
  ) {
    const anchorDate = dayjs(args.val);
    const rangeDate = anchorDate.add(24, 'hours').add(-1, 'milliseconds');

    return {
      rootApply: undefined,
      clause: (qb: Knex.QueryBuilder) => {
        // is earlier than anchor date
        // or later than range date
        // or null
        qb.where((nestedQb) => {
          this.comparisonOp(
            { ...args, val: anchorDate, qb: nestedQb, comparisonOp: '<' },
            rootArgs,
            _options,
          );
          nestedQb.orWhere((nestedQb2) => {
            this.comparisonOp(
              { ...args, val: rangeDate, qb: nestedQb2, comparisonOp: '>' },
              rootArgs,
              _options,
            );
          });
          nestedQb.orWhereNull(args.sourceField as any);
        });
      },
    };
  }

  override async filterGt(
    args: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
    },
    rootArgs: { knex: CustomKnex; filter: Filter; column: Column },
    _options: FilterOptions,
  ): Promise<{ rootApply: any; clause: (qb: Knex.QueryBuilder) => void }> {
    const anchorDate = dayjs(args.val);
    let rangeDate = anchorDate.add(24, 'hours').add(-1, 'milliseconds');

    // when the given filter value has time component,
    // we use it raw as comparison
    if (
      typeof rootArgs.filter.value === 'string' &&
      rootArgs.filter.value?.replace('T', ' ').split(' ')[1]
    ) {
      rangeDate = this.parseFilterValue(
        rootArgs.filter.value,
        rootArgs.knex,
        rootArgs.filter,
        rootArgs.column,
        _options,
      );
    }

    return {
      rootApply: undefined,
      clause: (qb: Knex.QueryBuilder) => {
        qb.where((nestedQb) => {
          this.comparisonOp(
            { ...args, val: rangeDate, qb: nestedQb, comparisonOp: '>' },
            rootArgs,
            _options,
          );
        });
      },
    };
  }

  override async filterGte(
    args: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
    },
    rootArgs: { knex: CustomKnex; filter: Filter; column: Column },
    _options: FilterOptions,
  ): Promise<{ rootApply: any; clause: (qb: Knex.QueryBuilder) => void }> {
    const anchorDate = dayjs(args.val);
    let rangeDate = anchorDate;

    // when the given filter value has time component,
    // we use it raw as comparison
    if (
      typeof rootArgs.filter.value === 'string' &&
      rootArgs.filter.value?.replace('T', ' ').split(' ')[1]
    ) {
      rangeDate = this.parseFilterValue(
        rootArgs.filter.value,
        rootArgs.knex,
        rootArgs.filter,
        rootArgs.column,
        _options,
      );
    }

    return {
      rootApply: undefined,
      clause: (qb: Knex.QueryBuilder) => {
        qb.where((nestedQb) => {
          this.comparisonOp(
            { ...args, val: rangeDate, qb: nestedQb, comparisonOp: '>=' },
            rootArgs,
            _options,
          );
        });
      },
    };
  }

  override async filterLte(
    args: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
    },
    rootArgs: { knex: CustomKnex; filter: Filter; column: Column },
    _options: FilterOptions,
  ): Promise<{ rootApply: any; clause: (qb: Knex.QueryBuilder) => void }> {
    const anchorDate = dayjs(args.val);
    let rangeDate = anchorDate.add(24, 'hours').add(-1, 'milliseconds');

    // when the given filter value has time component,
    // we use it raw as comparison
    if (
      typeof rootArgs.filter.value === 'string' &&
      rootArgs.filter.value?.replace('T', ' ').split(' ')[1]
    ) {
      rangeDate = this.parseFilterValue(
        rootArgs.filter.value,
        rootArgs.knex,
        rootArgs.filter,
        rootArgs.column,
        _options,
      );
    }

    return {
      rootApply: undefined,
      clause: (qb: Knex.QueryBuilder) => {
        qb.where((nestedQb) => {
          this.comparisonOp(
            { ...args, val: rangeDate, qb: nestedQb, comparisonOp: '<=' },
            rootArgs,
            _options,
          );
        });
      },
    };
  }

  override async filterLt(
    args: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
    },
    rootArgs: { knex: CustomKnex; filter: Filter; column: Column },
    _options: FilterOptions,
  ): Promise<{ rootApply: any; clause: (qb: Knex.QueryBuilder) => void }> {
    const anchorDate = dayjs(args.val);
    let rangeDate = anchorDate;

    // when the given filter value has time component,
    // we use it raw as comparison
    if (
      typeof rootArgs.filter.value === 'string' &&
      rootArgs.filter.value?.replace('T', ' ').split(' ')[1]
    ) {
      rangeDate = this.parseFilterValue(
        rootArgs.filter.value,
        rootArgs.knex,
        rootArgs.filter,
        rootArgs.column,
        _options,
      );
    }

    return {
      rootApply: undefined,
      clause: (qb: Knex.QueryBuilder) => {
        qb.where((nestedQb) => {
          this.comparisonOp(
            { ...args, val: rangeDate, qb: nestedQb, comparisonOp: '<' },
            rootArgs,
            _options,
          );
        });
      },
    };
  }

  override async filterBlank(
    args: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
    },
    _rootArgs: {
      knex: CustomKnex;
      filter: Filter;
      column: Column;
    },
    _options: FilterOptions,
  ) {
    const { sourceField } = args;

    return {
      rootApply: undefined,
      clause: (qb: Knex.QueryBuilder) => {
        qb.where((nestedQb) => {
          nestedQb.whereNull(sourceField as any);
        });
      },
    };
  }

  override async filterNotblank(
    args: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
    },
    _rootArgs: {
      knex: CustomKnex;
      filter: Filter;
      column: Column;
    },
    _options: FilterOptions,
  ) {
    const { sourceField } = args;

    return {
      rootApply: undefined,
      clause: (qb: Knex.QueryBuilder) => {
        qb.where((nestedQb) => {
          nestedQb.whereNotNull(sourceField as any);
        });
      },
    };
  }

  async filterIsWithin(
    args: {
      sourceField: string | Knex.QueryBuilder | Knex.RawBuilder;
      val: any;
    },
    rootArgs: { knex: CustomKnex; filter: Filter; column: Column },
    _options: FilterOptions,
  ): Promise<{ rootApply: any; clause: (qb: Knex.QueryBuilder) => void }> {
    const { knex, filter, column } = rootArgs;
    const anchorDate = dayjs(args.val);
    const now = this.getNow(knex, filter, column, _options);
    let firstArg: dayjs.Dayjs;
    let secondArg: dayjs.Dayjs;
    if (now.isBefore(anchorDate)) {
      firstArg = now.startOf('day');
      secondArg = anchorDate.add(24, 'hours').add(-1, 'millisecond');
    } else {
      firstArg = anchorDate;
      secondArg = now.startOf('day').add(24, 'hours').add(-1, 'millisecond');
    }

    return {
      rootApply: undefined,
      clause: (qb: Knex.QueryBuilder) => {
        qb.where((nestedQb) => {
          this.comparisonBetween(
            {
              ...args,
              anchorDate: firstArg,
              rangeDate: secondArg,
              qb: nestedQb,
            },
            rootArgs,
            _options,
          );
        });
      },
    };
  }
}
