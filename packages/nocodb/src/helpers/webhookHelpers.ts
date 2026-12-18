import { Logger } from '@nestjs/common';
import axios from 'axios';
import dayjs from 'dayjs';
import isBetween from 'dayjs/plugin/isBetween';
import isSameOrAfter from 'dayjs/plugin/isSameOrAfter';
import isSameOrBefore from 'dayjs/plugin/isSameOrBefore';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import Handlebars from 'handlebars';
import handlebarsHelpers from 'handlebars-helpers-v2';
import {
  ColumnHelper,
  DATE_RANGE_SUB_OP,
  formulaDateUidt,
  getColumnResultType,
  getNodejsTimezone,
  getTimeCountAnchor,
  HookOperationCode,
  isCalendarPeriodSubOp,
  isDateMonthFormat,
  isDateWithinPeriod,
  isLinksOrLTAR,
  isTimeCountSubOp,
  isUnratedRating,
  matchTimeCount,
  parseDateInTimezone,
  parseProp,
  UITypes,
  validateEmail,
} from 'nocodb-sdk';
import type {
  ColumnType,
  FormColumnType,
  HookType,
  LinkToAnotherRecordType,
  TableType,
  UpdatePayload,
} from 'nocodb-sdk';
import type { AxiosResponse } from 'axios';
import type { NcContext } from '~/interface/config';
import type {
  Column,
  FormulaColumn,
  FormView,
  Hook,
  Model,
  View,
} from '~/models';
import type { WebhookAddJob, WebhookRetryState } from '~/interface/Jobs';
import { Filter, Source } from '~/models';
import { populateUpdatePayloadDiff } from '~/utils';
import { WebhookInvoker } from '~/utils/webhook-invoker';
import { getWebhookMaxBodySize } from '~/utils/nc-config/constants';
import { travelLookupColumn } from '~/helpers/columnHelpers';
import { hardenHandlebarsPathHelpers } from '~/helpers/handlebarsProtoGuard';
import { getModelContext, setModelContext } from '~/helpers/modelContext';

handlebarsHelpers({ handlebars: Handlebars });

dayjs.extend(isBetween);
dayjs.extend(isSameOrBefore);
dayjs.extend(isSameOrAfter);
dayjs.extend(utc);
dayjs.extend(timezone);

Handlebars.registerHelper('json', function (context, pretty = false) {
  if (pretty === true || pretty === 'true') {
    // Pretty print with 2-space indentation
    return JSON.stringify(context, null, 2);
  }
  return JSON.stringify(context);
});

hardenHandlebarsPathHelpers(Handlebars);

const logger = new Logger('webhookHelpers');

export function parseBody(
  template: string,
  data: any,
  vars?: Record<string, string>,
  { escape = false }: { escape?: boolean } = {},
): string {
  if (!template) {
    return template;
  }

  // Base variables are written by base editors: they are not escaped.
  const ctxVars = escape
    ? Object.fromEntries(
        Object.entries(vars || {}).map(([k, v]) => [
          k,
          new Handlebars.SafeString(v),
        ]),
      )
    : vars || {};

  try {
    return Handlebars.compile(template, { noEscape: !escape })({
      data,
      event: data,
      vars: ctxVars,
    });
  } catch (e) {
    // if parsing fails then return the original template
    return template;
  }
}

// `addr` or `Name <addr>` (quoted or plain name); no line breaks, no stray <>"
const EMAIL_RECIPIENT_RE =
  /^(?:(?:"(?:[^"\\\r\n]|\\[^\r\n])*"|[^<>"@\\\r\n]*?)\s*<([^<>\s"]+)>|([^<>\s"]+))$/;

const isValidRecipient = (part: string) => {
  const match = part.match(EMAIL_RECIPIENT_RE);
  return !!match && validateEmail(match[1] ?? match[2]);
};

// Record data can come from anyone who can add a row (e.g. a public form), so a
// text value may fill at most one recipient: one holding a separator or address
// syntax renders empty. Arrays still give one recipient per element.
const oneRecipientPerValue = (v: any): any => {
  if (typeof v === 'string') return /[,;<>"\r\n]/.test(v) ? '' : v;
  if (Array.isArray(v)) return v.map(oneRecipientPerValue);
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, oneRecipientPerValue(x)]),
    );
  }
  return v;
};

// Renders the whole `to` first so templates can span commas (#each, lists, Name <addr>).
// Only recipients that validate are kept; the body and subject are rendered separately.
function parseEmailRecipients(
  template: string,
  data: any,
  vars?: Record<string, string>,
): string {
  if (!template) return template;

  const parts = parseBody(template, oneRecipientPerValue(data), vars)
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const valid = parts.filter(isValidRecipient);
  if (valid.length < parts.length) {
    logger.warn(
      `Dropped ${parts.length - valid.length} invalid email recipient(s)`,
    );
  }
  return valid.join(', ');
}

export function parseEmailPayload(
  payload: { to?: string; subject?: string; body?: string },
  data: any,
  vars?: Record<string, string>,
) {
  return {
    to: parseEmailRecipients(payload?.to, data, vars),
    subject: parseBody(payload?.subject, data, vars),
    html: parseBody(payload?.body, data, vars, { escape: true }),
  };
}

const DATE_UIDTS = [
  UITypes.Date,
  UITypes.DateTime,
  UITypes.CreatedTime,
  UITypes.LastModifiedTime,
];

// Ops a computed date field (Lookup, Rollup, Formula) compares as a date
const COMPUTED_DATE_OPS = [
  'eq',
  'neq',
  'gt',
  'lt',
  'gte',
  'ge',
  'lte',
  'le',
  'isWithin',
];

// Date type a condition column compares as: Lookup follows to its target, Rollup and Formula use their result type.
async function resolveConditionDateType(
  column: Column,
  comparisonOp: string,
): Promise<{ uidt?: UITypes; column?: Column }> {
  if (DATE_UIDTS.includes(column.uidt)) return { uidt: column.uidt, column };
  if (!COMPUTED_DATE_OPS.includes(comparisonOp)) return {};
  try {
    let target = column;
    if (target.uidt === UITypes.Lookup) {
      target = await travelLookupColumn({ context: column.context, column });
    }
    let colOptions: FormulaColumn | undefined;
    if (target && [UITypes.Formula, UITypes.Rollup].includes(target.uidt)) {
      colOptions = await target.getColOptions<FormulaColumn>();
    }
    let uidt = getColumnResultType(target);
    // as the view's SQL: a date formula filters by its result, not display_type
    if (target.uidt === UITypes.Formula) {
      uidt = formulaDateUidt(colOptions?.getParsedTree?.()) ?? uidt;
    }
    return DATE_UIDTS.includes(uidt) ? { uidt, column: target } : {};
  } catch {
    // broken lookup/relation: keep the generic comparison
    return {};
  }
}

export async function validateCondition(
  context: NcContext,
  filters: Filter[],
  data: any = {},
  {
    client,
    skipFetchingChildren = false,
  }: {
    client: string;
    skipFetchingChildren?: boolean;
  },
) {
  if (!filters.length) {
    return true;
  }

  let isValid = null;
  for (const _filter of filters) {
    const filter = _filter instanceof Filter ? _filter : new Filter(_filter);
    if (!getModelContext(filter)) setModelContext(filter, context);
    let res;
    if (filter.is_group) {
      // If skipFetchingChildren is true, only use children from the object
      // This is useful for filters stored in JSON (like workflow configs) that aren't in the database
      filter.children = skipFetchingChildren
        ? filter.children || []
        : filter.children || (await filter.getChildren());
      res = await validateCondition(context, filter.children, data, {
        client,
        skipFetchingChildren,
      });
    } else {
      const column = await filter.getColumn();
      const field = column.title;
      let val = data[field];
      const { uidt: dateUidt, column: dateColumn } =
        await resolveConditionDateType(column, filter.comparison_op);
      if (
        dateUidt &&
        !['empty', 'blank', 'notempty', 'notblank'].includes(
          filter.comparison_op,
        )
      ) {
        const dateFormat =
          client === 'mysql2' ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD HH:mm:ssZ';

        let now = dayjs(new Date());
        const dateFormatFromMeta = dateColumn?.meta?.date_format;
        const dataVal: any = val;
        const rawFilterVal: any = filter.value;
        let filterVal: any = rawFilterVal;
        if (dateFormatFromMeta && isDateMonthFormat(dateFormatFromMeta)) {
          // reset to 1st
          now = dayjs(now).date(1);
          if (val) val = dayjs(val).date(1);
        }

        // hours/minutes compare against the exact instant, not whole days
        const timeSubOp = filter.comparison_sub_op;
        let timeCount:
          | { tz: string; now: dayjs.Dayjs; anchor: dayjs.Dayjs }
          | undefined;
        if (isTimeCountSubOp(timeSubOp)) {
          const tz = getNodejsTimezone(
            parseProp(filter.meta).timezone,
            parseProp(dateColumn?.meta).timezone,
            context.timezone,
          );
          const exactNow = dayjs().tz(tz).startOf('second');
          const anchor = getTimeCountAnchor(timeSubOp, rawFilterVal, exactNow);
          if (!anchor) return;
          timeCount = { tz, now: exactNow, anchor };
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
            if (!filterVal) return;
            filterVal = now.add(-filterVal, 'day');
            break;
          case 'daysFromNow':
            if (!filterVal) return;
            filterVal = now.add(filterVal, 'day');
            break;
          case 'exactDate':
            if (!filterVal) return;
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
            if (!filterVal) return;
            filterVal = now.add(-filterVal, 'day');
            break;
          case 'nextNumberOfDays':
            if (!filterVal) return;
            filterVal = now.add(filterVal, 'day');
            break;
        }

        const matchDate = (dataVal: any) => {
          if (timeCount && isTimeCountSubOp(timeSubOp)) {
            if (!dataVal) return filter.comparison_op === 'neq';
            return matchTimeCount(
              timeSubOp,
              filter.comparison_op,
              dateUidt === UITypes.Date && typeof dataVal === 'string'
                ? parseDateInTimezone(dataVal.slice(0, 10), timeCount.tz)
                : dayjs.utc(dataVal).tz(timeCount.tz),
              timeCount.anchor,
              timeCount.now,
            );
          }
          // a Date is its wall date, even as pg's midnight +00:00
          const day =
            dateUidt === UITypes.Date && typeof dataVal === 'string'
              ? dayjs(dataVal.slice(0, 10))
              : dayjs(dataVal);
          let res;
          if (rawFilterVal) res = dayjs(rawFilterVal).isSame(day, 'day');
          if (!dataVal) return res;
          switch (filter.comparison_op) {
            case 'eq':
              res = day.isSame(filterVal, 'day');
              break;
            case 'neq':
              res = !day.isSame(filterVal, 'day');
              break;
            case 'gt':
              res = day.isAfter(filterVal, 'day');
              break;
            case 'lt':
              res = day.isBefore(filterVal, 'day');
              break;
            case 'lte':
            case 'le':
              res = day.isSameOrBefore(filterVal, 'day');
              break;
            case 'gte':
            case 'ge':
              res = day.isSameOrAfter(filterVal, 'day');
              break;
            case 'empty':
            case 'blank':
              res = dataVal === '' || dataVal === null || dataVal === undefined;
              break;
            case 'notempty':
            case 'notblank':
              res = !(
                dataVal === '' ||
                dataVal === null ||
                dataVal === undefined
              );
              break;
            case 'isWithin': {
              const subOp = filter.comparison_sub_op;
              if (isCalendarPeriodSubOp(subOp) || subOp === DATE_RANGE_SUB_OP) {
                // same timezone as the view's SQL filter
                const tz = getNodejsTimezone(
                  parseProp(filter.meta).timezone,
                  parseProp(dateColumn?.meta).timezone,
                  context.timezone,
                );
                const toTz = (v: string) => parseDateInTimezone(v, tz);
                // as the row validator: a Date is a wall date (a date-only
                // formula on pg arrives as midnight +00:00), other types are
                // stored in UTC
                res = isDateWithinPeriod(
                  subOp,
                  filter.value,
                  dateUidt === UITypes.Date && typeof dataVal === 'string'
                    ? toTz(dataVal.slice(0, 10))
                    : dayjs.utc(dataVal).tz(tz),
                  dayjs().tz(tz),
                  toTz,
                );
                break;
              }
              let now = dayjs(new Date()).format(dateFormat).toString();
              now = dateUidt === UITypes.Date ? now.substring(0, 10) : now;
              switch (filter.comparison_sub_op) {
                case 'pastWeek':
                case 'pastMonth':
                case 'pastYear':
                case 'pastNumberOfDays':
                  res = day.isBetween(filterVal, now, 'day');
                  break;
                case 'nextWeek':
                case 'nextMonth':
                case 'nextYear':
                case 'nextNumberOfDays':
                  res = day.isBetween(now, filterVal, 'day');
                  break;
              }
            }
          }
          return res;
        };

        if (Array.isArray(dataVal)) {
          // multi-value lookup: match if any value matches, `neq` if none equal
          const values = dataVal
            .flat(Infinity)
            .filter((v) => v !== null && v !== undefined && v !== '');
          // empty lookup is like a null date: only `neq` matches
          if (!values.length)
            res = filter.comparison_op === 'neq' ? true : matchDate(null);
          else if (filter.comparison_op === 'neq')
            res = values.every((v) => matchDate(v));
          else res = values.some((v) => matchDate(v));
        } else {
          res = matchDate(dataVal);
        }
      } else {
        switch (typeof filter.value) {
          case 'boolean':
            val = !!data[field];
            break;
          case 'number':
            val = +data[field];
            break;
        }

        if (
          [UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy].includes(
            column.uidt,
          )
        ) {
          const userIds = Array.isArray(data[field])
            ? data[field].map((user) => user.id)
            : data[field]?.id
            ? [data[field].id]
            : [];

          const filterValues =
            filter.value?.split(',').map((v) => v.trim()) ?? [];
          switch (filter.comparison_op) {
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
        } else {
          const isBlank = (dataValue: any) => {
            if (
              dataValue === '' ||
              dataValue === null ||
              dataValue === undefined
            ) {
              return true;
            } else if (Array.isArray(dataValue)) {
              return dataValue.filter((v) => !isBlank(v)).length === 0;
            }
            return false;
          };
          switch (filter.comparison_op) {
            case 'eq':
              res = val == filter.value;
              break;
            case 'neq':
              res = val != filter.value;
              break;
            case 'ieq':
            case 'nieq': {
              const same =
                (data[field]?.toString?.() ?? '').toLowerCase() ===
                (filter.value?.toString?.() ?? '').toLowerCase();
              res = filter.comparison_op === 'ieq' ? same : !same;
              break;
            }
            case 'like':
              res =
                data[field]
                  ?.toString?.()
                  ?.toLowerCase()
                  ?.indexOf(filter.value?.toLowerCase()) > -1;
              break;
            case 'nlike':
              res =
                data[field]
                  ?.toString?.()
                  ?.toLowerCase()
                  ?.indexOf(filter.value?.toLowerCase()) === -1;
              break;
            case 'empty':
            case 'blank':
              res =
                isBlank(data[field]) ||
                isUnratedRating(column.uidt, data[field]);
              break;
            case 'notempty':
            case 'notblank':
              res =
                !isBlank(data[field]) &&
                !isUnratedRating(column.uidt, data[field]);
              break;
            case 'checked':
              res = !!data[field];
              break;
            case 'notchecked':
              res = !data[field];
              break;
            case 'null':
              res = data[field] === null;
              break;
            case 'notnull':
              res = data[field] !== null;
              break;
            case 'allof':
              res = (
                filter.value?.split(',').map((item) => item.trim()) ?? []
              ).every((item) => (data[field]?.split(',') ?? []).includes(item));
              break;
            case 'anyof':
              res = (
                filter.value?.split(',').map((item) => item.trim()) ?? []
              ).some((item) => (data[field]?.split(',') ?? []).includes(item));
              break;
            case 'nallof':
              res = !(
                filter.value?.split(',').map((item) => item.trim()) ?? []
              ).every((item) => (data[field]?.split(',') ?? []).includes(item));
              break;
            case 'nanyof':
              res = !(
                filter.value?.split(',').map((item) => item.trim()) ?? []
              ).some((item) => (data[field]?.split(',') ?? []).includes(item));
              break;
            case 'lt':
              res = +data[field] < +filter.value;
              break;
            case 'lte':
            case 'le':
              res = +data[field] <= +filter.value;
              break;
            case 'gt':
              res = +data[field] > +filter.value;
              break;
            case 'gte':
            case 'ge':
              res = +data[field] >= +filter.value;
              break;
          }
        }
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
 * Sanitizes user object to include only safe, non-sensitive information
 */
export function sanitizeUserForHook(user: any) {
  if (!user || !user.id || !user.email) return null;

  return {
    id: user.id,
    email: user.email,
    display_name: user.display_name,
    // Explicitly exclude sensitive fields like:
    // - tokens
    // - password hashes
    // - api tokens
    // - personal information not needed in webhooks
  };
}

const MAX_LOGGED_BODY_SIZE = 1024 * 1024;

function bodyAsText(data: unknown): string | null {
  if (data === null || data === undefined) return null;
  if (typeof data === 'string') return data;
  try {
    return JSON.stringify(data) ?? null;
  } catch {
    return null;
  }
}

function bodyByteLength(data: unknown) {
  if (Buffer.isBuffer(data)) return data.length;
  const text = bodyAsText(data);
  return text === null ? 0 : Buffer.byteLength(text);
}

const toMB = (bytes: number) => (bytes / 1024 / 1024).toFixed(2);

const truncated = (head: string, size: number) =>
  `${head}… [truncated, ${toMB(size)} MB]`;

// A hook log is inserted per delivery; a full multi-MB body in each exhausted the worker heap.
export function capBodyForLog(data: unknown) {
  const limit = Math.min(getWebhookMaxBodySize(), MAX_LOGGED_BODY_SIZE);
  if (Buffer.isBuffer(data)) {
    return data.length <= limit
      ? data
      : truncated(data.toString('utf8', 0, limit), data.length);
  }
  const text = bodyAsText(data);
  if (text === null) return data;
  const size = Buffer.byteLength(text);
  if (size <= limit) return data;
  // limit is in bytes; a char is 1-3 bytes, so cut chars first and re-cut by bytes
  return truncated(
    Buffer.from(text.slice(0, limit)).toString('utf8', 0, limit),
    size,
  );
}

// AxiosError#toJSON includes config, whose data is the whole request body.
export function serializeWebhookError(e: any) {
  const {
    config: _config,
    request: _request,
    response: _response,
    ...rest
  } = typeof e?.toJSON === 'function' ? e.toJSON() : { ...e };
  return JSON.stringify(rest);
}

// No response and a code outside the retryable set, so it is never retried.
function assertBodyWithinLimit(reqPayload: any) {
  const limit = reqPayload?.maxBodyLength;
  if (!(limit > 0)) return;
  const size = bodyByteLength(reqPayload.data);
  if (size > limit) {
    throw Object.assign(
      new Error(
        `Webhook payload is ${toMB(size)} MB, over the ${toMB(limit)} MB limit`,
      ),
      { code: 'ERR_WEBHOOK_PAYLOAD_TOO_LARGE' },
    );
  }
}

function extractReqPayloadForLog(reqPayload, response?: AxiosResponse<any>) {
  return {
    ...reqPayload,
    data: capBodyForLog(reqPayload.data),
    headers: {
      ...(response?.config?.headers || {}),
      ...(reqPayload.headers || {}),
    },
    // exclude http/https agent filters
    httpAgent: undefined,
    httpsAgent: undefined,
    proxy: undefined,
    timeout: undefined,
    withCredentials: undefined,
  };
}

function extractResPayloadForLog(response: AxiosResponse<any>) {
  return {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
    data: capBodyForLog(response.data),
  };
}

export async function handleHttpWebHook({
  reqPayload,
}: {
  reqPayload: any;
}): Promise<any> {
  assertBodyWithinLimit(reqPayload);
  const response = await axios(reqPayload);
  return {
    response,
    requestPayload: extractReqPayloadForLog(reqPayload, response),
    responsePayload: extractResPayloadForLog(response),
  };
}

export async function invokeWebhook(
  context: NcContext,
  param: {
    hook: Hook;
    model: Model;
    view: View;
    hookName: string;
    prevData;
    newData;
    user;
    testFilters?;
    throwErrorOnFailure?: boolean;
    testHook?: boolean;
    ncSiteUrl?: string;
    addJob?: WebhookAddJob;
  },
) {
  // backward compatibility
  return new WebhookInvoker().invoke(context, param);
}

export async function retryWebhook(
  context: NcContext,
  param: {
    hook: Hook;
    retry: WebhookRetryState;
    ncSiteUrl?: string;
    addJob?: WebhookAddJob;
  },
) {
  return new WebhookInvoker().retryUrlDelivery(context, param);
}

export function _transformSubmittedFormDataForEmail(
  data,
  // @ts-ignore
  formView,
  // @ts-ignore
  columns: (Column<any> & FormView<any>)[],
) {
  const transformedData = { ...data };

  for (const col of columns) {
    if (col.uidt === 'Attachment') {
      if (typeof transformedData[col.title] === 'string') {
        transformedData[col.title] = JSON.parse(transformedData[col.title]);
      }
      transformedData[col.title] = (transformedData[col.title] || [])
        .map((attachment) => {
          return attachment.title;
        })
        .join('<br/>');
    } else if (
      transformedData[col.title] &&
      typeof transformedData[col.title] === 'object'
    ) {
      transformedData[col.title] = JSON.stringify(transformedData[col.title]);
    }
  }
  return transformedData;
}

export function transformDataForMailRendering(
  data: Record<string, any>,
  columns: (ColumnType & FormColumnType)[],
  source: Source,
  model: Model,
  models: Record<string, TableType>,
) {
  const transformedData: Array<{
    parsedValue?: any;
    columnTitle: string;
    uidt: UITypes | string;
  }> = [];

  columns.map((col) => {
    let serializedValue: string | undefined;

    try {
      serializedValue = ColumnHelper.parsePlainCellValue(data[col.title], {
        col,
        isMysql: () => source.type.startsWith('mysql'),
        isPg: () => source.type === 'pg',
        isXcdbBase: () => !!source.isMeta(),
        meta: model,
        metas: models,
      });

      if (col.uidt === 'Attachment') {
        let attachments = data[col.title] || [];
        if (typeof data[col.title] === 'string') {
          try {
            attachments = JSON.parse(data[col.title]);
          } catch (e) {
            attachments = [];
          }
        }
        serializedValue = Array.isArray(attachments)
          ? attachments
              .map((attachment) => attachment?.title || '')
              .filter(Boolean)
              .join(', ')
          : '';
      }
    } catch (error) {
      logger.error(`Error processing column ${col.title}:`, error);
      serializedValue = data[col.title]?.toString() || '';
    }

    // Guarantee a string reaches the email template — a non-string value here
    // (e.g. an object that slipped through a parser) would throw
    // "Objects are not valid as a React child" and fail the whole email.
    if (
      serializedValue !== null &&
      serializedValue !== undefined &&
      typeof serializedValue !== 'string'
    ) {
      serializedValue =
        typeof serializedValue === 'object'
          ? JSON.stringify(serializedValue)
          : String(serializedValue);
    }

    transformedData.push({
      parsedValue: serializedValue,
      uidt: col.uidt,
      columnTitle: col.title,
    });
  });

  return transformedData;
}

/**
 * A form submission's rows for the FORM_SUBMISSION mail. Single-record links
 * (LinkToAnotherRecord, and Links of a bt-like relation) render the related
 * record's display value, which needs the related table's columns loaded
 * (getModels returns them without columns). Multi-record Links render a count.
 */
export async function formSubmissionMailData(
  context: NcContext,
  param: {
    model: Model;
    columns: (ColumnType & FormColumnType)[];
    data: Record<string, any>;
  },
) {
  const { model, columns, data } = param;

  const source = await Source.get(context, model.source_id);

  const models = await source.getModels();

  const metas = models.reduce((o, m) => {
    return Object.assign(o, { [m.id]: m });
  }, {});

  const relatedModelIds = new Set(
    columns
      .filter((c) => isLinksOrLTAR(c))
      .map(
        (c) => (c.colOptions as LinkToAnotherRecordType)?.fk_related_model_id,
      )
      .filter((id): id is string => !!id),
  );

  await Promise.all(
    models.filter((m) => relatedModelIds.has(m.id)).map((m) => m.getColumns()),
  );

  return transformDataForMailRendering(data, columns, source, model, metas);
}

export function operationArrToCode(value: HookType['operation']) {
  let result = 0;
  for (const operation of value) {
    result += HookOperationCode[operation];
  }
  return result.toString();
}
export function operationCodeToArr(code: number | string) {
  const numberCode = typeof code === 'number' ? code : Number(code);
  const result: HookType['operation'] = [];
  for (const operation of Object.keys(HookOperationCode)) {
    const operationCode = HookOperationCode[operation];
    if ((numberCode & operationCode) === operationCode) {
      result.push(operation as any);
    }
  }
  return result;
}
export function compareOperationCode(param: {
  code: string | number;
  operation: string;
}) {
  const numberCode =
    typeof param.code === 'number' ? param.code : Number(param.code);
  return (
    (HookOperationCode[param.operation] & numberCode) ===
    HookOperationCode[param.operation]
  );
}

export async function getAffectedColumns(
  context: NcContext,
  {
    hookName,
    prevData,
    newData,
    model,
  }: {
    hookName: string;
    prevData: any;
    newData: any;
    model: Model;
  },
) {
  if (hookName !== 'after.update' && hookName !== 'after.bulkUpdate') {
    return undefined;
  }
  let affectedCols = [];
  if (typeof prevData === 'undefined' || prevData === null) {
    return undefined;
  }
  const compareSingle = (prev, next) => {
    const updatePayload = populateUpdatePayloadDiff({
      prev,
      next,
      keepUnderModified: true,
    }) as UpdatePayload;
    if (updatePayload) {
      affectedCols = affectedCols.concat(
        Object.keys(updatePayload.modifications),
      );
    }
  };
  if (Array.isArray(prevData)) {
    for (let i = 0; i < prevData.length; i++) {
      compareSingle(prevData[i], newData[i]);
    }
  } else {
    compareSingle(prevData, newData);
  }
  if (affectedCols.length) {
    affectedCols = [...new Set(affectedCols)];
    const columns = model.columns ?? (await model.getColumns());
    return affectedCols
      .map((title) => columns.find((col) => col.title === title)?.id)
      .filter(Boolean);
  }
  // An update with no changes: `[]`, not `undefined` (unknown), so
  // field-filtered triggers skip it.
  return [];
}
