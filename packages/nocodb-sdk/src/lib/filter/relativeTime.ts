import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import { TIME_COUNT_COMPARISON_SUB_OPS } from '~/lib/parser/queryFilter/query-filter-ops';

dayjs.extend(utc);

export { TIME_COUNT_COMPARISON_SUB_OPS };

export type TimeCountSubOp = (typeof TIME_COUNT_COMPARISON_SUB_OPS)[number];

export const isTimeCountSubOp = (subOp: unknown): subOp is TimeCountSubOp =>
  TIME_COUNT_COMPARISON_SUB_OPS.includes(subOp as TimeCountSubOp);

export const getTimeCountSubOpUnit = (
  subOp: TimeCountSubOp
): 'hour' | 'minute' => (/hour/i.test(subOp) ? 'hour' : 'minute');

const isFutureTimeCountSubOp = (subOp: TimeCountSubOp) =>
  subOp.endsWith('FromNow') || subOp.startsWith('next');

// A day inside years 1-9999 (what every supported database can store), so
// the bound stays in range in any timezone.
const MIN_ANCHOR_MS = Date.parse('0001-01-02T00:00:00Z');
const MAX_ANCHOR_MS = Date.parse('9999-12-30T23:59:59Z');

/**
 * The instant `value` hours/minutes before or after `now`, or null when the
 * value isn't a number yet. A count past years 1-9999 is clamped to that
 * range, so every op still compares as it would against the real instant.
 * `now` must be in the filter's timezone.
 */
export const getTimeCountAnchor = (
  subOp: TimeCountSubOp,
  value: unknown,
  now: Dayjs
): Dayjs | null => {
  if (value === null || value === undefined || `${value}`.trim() === '')
    return null;
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  const delta = isFutureTimeCountSubOp(subOp) ? amount : -amount;
  const anchor = now.add(delta, getTimeCountSubOpUnit(subOp));
  if (anchor.isValid() && anchor.year() >= 1 && anchor.year() <= 9999)
    return anchor;
  const bound = delta < 0 ? MIN_ANCHOR_MS : MAX_ANCHOR_MS;
  return now.add(bound - now.valueOf(), 'millisecond');
};

/**
 * First and last instant a time-count sub-op matches for `op`: `isWithin` is
 * the rolling window between now and the anchor; `eq` is the clock hour or
 * minute the anchor falls in. Other ops compare against the anchor itself.
 */
export const getTimeCountRange = (
  subOp: TimeCountSubOp,
  op: string,
  anchor: Dayjs,
  now: Dayjs
): [Dayjs, Dayjs] => {
  if (op === 'isWithin') {
    return anchor.isBefore(now) ? [anchor, now] : [now, anchor];
  }
  const unit = getTimeCountSubOpUnit(subOp);
  return [anchor.startOf(unit), anchor.endOf(unit)];
};

/** Whether `value` (in the filter's timezone) matches a time-count filter. */
export const matchTimeCount = (
  subOp: TimeCountSubOp,
  op: string,
  value: Dayjs,
  anchor: Dayjs,
  now: Dayjs
): boolean => {
  if (!value.isValid()) return false;
  const [from, to] = getTimeCountRange(subOp, op, anchor, now);
  const inRange = !value.isBefore(from) && !value.isAfter(to);
  switch (op) {
    case 'isWithin':
    case 'eq':
    case 'gb_eq':
      return inRange;
    case 'neq':
    case 'not':
      return !inRange;
    case 'gt':
      return value.isAfter(anchor);
    case 'gte':
    case 'ge':
      return !value.isBefore(anchor);
    case 'lt':
      return value.isBefore(anchor);
    case 'lte':
    case 'le':
      return !value.isAfter(anchor);
    default:
      return false;
  }
};

/**
 * matchTimeCount for plain Dates, bucketed in UTC. Null when the
 * filter value isn't a number yet, i.e. the condition doesn't apply.
 */
export const matchTimeCountDate = (
  subOp: TimeCountSubOp,
  op: string,
  value: Date,
  filterValue: unknown,
  now: Date
): boolean | null => {
  const exactNow = dayjs.utc(now).startOf('second');
  const anchor = getTimeCountAnchor(subOp, filterValue, exactNow);
  if (!anchor) return null;
  return matchTimeCount(subOp, op, dayjs.utc(value), anchor, exactNow);
};
