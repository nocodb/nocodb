/**
 * Timeline "Utilization" summary — allocated hours ÷ available hours per
 * resource, per visible time bucket.
 *
 * Everything is normalised to a per-day amount and summed over the days of a
 * bucket, so a weekly rate on a task that covers three days of a week adds
 * 3/7 (or 3/5 with a Monday–Friday working week) of that rate to the week.
 */

import type { ColumnType, LinkToAnotherRecordType } from './Api';
import type { DateAxisSummaryConfig } from './interface/pageConfigs';
import { RelationTypes } from './globals';
import { parseProp } from './helperFunctions';
import UITypes, {
  isBtLikeV2Junction,
  isLinksOrLTAR,
  isLinkV2,
  isMMOrMMLike,
} from './UITypes';

export const UTILIZATION_AGGREGATION = 'utilization';

/** Groups a timeline ranks by utilization; past this the list is cut (`truncated`). */
export const UTILIZATION_RANKED_GROUP_MAX = 10_000;

export type UtilizationAllocatedRate = 'total' | 'day' | 'week' | 'month';

export type UtilizationAvailableRate = 'day' | 'week' | 'month';

/** How a task assigned to several resources is counted. */
export type UtilizationMultiResourceMode = 'split' | 'full';

export type UtilizationColor =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'gray';

export interface UtilizationColorCondition {
  /** Applies when the percentage is >= this value. */
  gte: number;
  color: UtilizationColor;
}

/** How a time-off amount reads: hours off per counted day, or a share of the day (0.5 = half). */
export type UtilizationTimeOffAmountUnit = 'hours' | 'fraction';

export interface UtilizationTimeOffConfig {
  /** Table holding the time-off records. */
  fk_model_id: string;
  /** Link field on the time-off table pointing at the resource table. */
  fk_link_column_id: string;
  fk_start_column_id: string;
  /** Absent → each record is a single day. */
  fk_end_column_id?: string | null;
  /** Amount off on each counted day of a record; absent, or empty on a record → the whole day. */
  fk_amount_column_id?: string | null;
  /** Absent → 'hours'. */
  amount_unit?: UtilizationTimeOffAmountUnit;
  label?: string;
}

export interface DateAxisUtilizationConfig {
  /** Rate of the allocated-hours field (`DateAxisSummaryConfig.fk_column_id`). */
  allocated_rate: UtilizationAllocatedRate;
  /** Link (belongs-to) or User field naming who does the work. */
  fk_resource_column_id: string;
  /** Field holding each resource's working hours (e.g. a lookup). */
  fk_available_column_id?: string | null;
  /** Fixed working hours, used when no field is picked. */
  available_value?: number | null;
  available_rate: UtilizationAvailableRate;
  /** Weekdays that count (0 = Sunday … 6 = Saturday). Absent → every day. */
  working_days?: number[] | null;
  multiple_resources?: UtilizationMultiResourceMode;
  time_off?: UtilizationTimeOffConfig | null;
  color_conditions?: UtilizationColorCondition[];
  default_color?: UtilizationColor;
}

/**
 * Timeline groups ordered or filtered by their utilization over the loaded
 * window. Saved in the timeline view's meta (`group_by_utilization`).
 */
export interface TimelineGroupUtilizationSetting {
  sort?: 'asc' | 'desc' | null;
  /** Only groups at or above this percentage. */
  gte?: number | null;
  /** Only groups at or below this percentage. */
  lte?: number | null;
}

type LinkColumn = Pick<ColumnType, 'uidt' | 'colOptions' | 'meta'>;

const linkType = (col: LinkColumn) =>
  (col.colOptions as LinkToAnotherRecordType | undefined)?.type;

/** V1 belongs-to: the link's own table holds the foreign key. */
export function isFkBelongsToLink(col: LinkColumn): boolean {
  if (!isLinksOrLTAR(col) || !col.colOptions || isLinkV2(col)) return false;
  const type = linkType(col);
  return (
    type === RelationTypes.BELONGS_TO ||
    (type === RelationTypes.ONE_TO_ONE && !!parseProp(col.meta)?.bt)
  );
}

/** A link (LTAR or Links, V1 or V2) naming one record per row. */
export function isUtilizationResourceLink(col?: LinkColumn | null): boolean {
  if (!col || !isLinksOrLTAR(col) || !col.colOptions) return false;
  return isBtLikeV2Junction(col) || isFkBelongsToLink(col);
}

/** A many-to-many link: several resources per row. */
export function isUtilizationMultiResourceLink(
  col?: LinkColumn | null
): boolean {
  if (!col || !isLinksOrLTAR(col) || !col.colOptions) return false;
  return linkType(col) === RelationTypes.MANY_TO_MANY;
}

/** A field that can name the resource: a User field or a single- or many-record link. */
export function isUtilizationResourceColumn(col?: LinkColumn | null): boolean {
  if (!col) return false;
  return (
    col.uidt === UITypes.User ||
    isUtilizationResourceLink(col) ||
    isUtilizationMultiResourceLink(col)
  );
}

/**
 * How a row's hours divide among several resources when the setup doesn't say.
 * Many-to-many links split; User fields keep the full amount, as setups saved
 * before the option was shown did.
 */
export function defaultMultipleResources(
  col?: LinkColumn | null
): UtilizationMultiResourceMode {
  return isUtilizationMultiResourceLink(col) ? 'split' : 'full';
}

/** A time-off table's link to the resource table: a foreign key or a junction. */
export function isUtilizationTimeOffLink(col?: LinkColumn | null): boolean {
  if (!col || !isLinksOrLTAR(col) || !col.colOptions) return false;
  return isMMOrMMLike(col) || isFkBelongsToLink(col);
}

/** A resource-table link whose other side can be a time-off link. */
export function isUtilizationTimeOffSource(col?: LinkColumn | null): boolean {
  if (!col || !isLinksOrLTAR(col) || !col.colOptions) return false;
  const type = linkType(col);
  return (
    isMMOrMMLike(col) ||
    type === RelationTypes.HAS_MANY ||
    (type === RelationTypes.ONE_TO_ONE && !parseProp(col.meta)?.bt)
  );
}

export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

export const MONDAY_TO_FRIDAY = [1, 2, 3, 4, 5];

/** Per-bucket (or total) utilization cell returned by the server. */
export interface UtilizationValue {
  allocated: number;
  available: number;
  /**
   * Days in the bucket that are time off and have work scheduled. A day with
   * partial time off counts only once nothing of it is left.
   */
  time_off?: number;
}

export const UTILIZATION_DEFAULT_COLOR_CONDITIONS: UtilizationColorCondition[] =
  [
    { gte: 100, color: 'red' },
    { gte: 75, color: 'orange' },
  ];

export const UTILIZATION_DEFAULT_COLOR: UtilizationColor = 'green';

export const UTILIZATION_DEFAULT_TIME_OFF_LABEL = 'PTO';

const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a `YYYY-MM-DD` date. */
export function dateStringToDayNumber(value: string): number {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

/**
 * Day number of an instant, in the timezone given by `offsetMinutes`
 * (minutes east of UTC).
 */
export function instantToDayNumber(ms: number, offsetMinutes: number): number {
  return Math.floor((ms + offsetMinutes * 60_000) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday. 1970-01-01 was a Thursday. */
export function dayNumberWeekday(day: number): number {
  return (((day + 4) % 7) + 7) % 7;
}

/** Weekday mask (index = weekday); an empty or absent list counts every day. */
export function workingDayMask(workingDays?: number[] | null): boolean[] {
  const days = (workingDays ?? []).filter(
    (d) => Number.isInteger(d) && d >= 0 && d <= 6
  );
  const set = new Set(days.length ? days : ALL_WEEKDAYS);
  return ALL_WEEKDAYS.map((d) => set.has(d));
}

export function isCountedDay(day: number, mask: boolean[]): boolean {
  return mask[dayNumberWeekday(day)];
}

/** Share of a recurring rate that falls on one counted day. */
export function perDayFactor(
  rate: UtilizationAvailableRate | Exclude<UtilizationAllocatedRate, 'total'>,
  mask: boolean[]
): number {
  const perWeek = mask.filter(Boolean).length || 7;
  switch (rate) {
    case 'day':
      return 1;
    case 'week':
      return 1 / perWeek;
    case 'month':
      // 12 months over the year's counted days (52 weeks + a day).
      return 12 / ((365 / 7) * perWeek);
  }
  return 0;
}

export function countCountedDays(
  fromDay: number,
  toDay: number,
  mask: boolean[]
): number {
  if (toDay < fromDay) return 0;
  const total = toDay - fromDay + 1;
  const perWeek = mask.filter(Boolean).length;
  const fullWeeks = Math.floor(total / 7);
  let count = fullWeeks * perWeek;
  for (let d = fromDay + fullWeeks * 7; d <= toDay; d++) {
    if (isCountedDay(d, mask)) count++;
  }
  return count;
}

/**
 * A working-hours value as read from a field. A lookup through a has-many
 * link yields several values; the largest is taken, as across tasks.
 */
export function toCapacity(value: unknown): number | null {
  let v = value;
  if (typeof v === 'string' && v.trim().startsWith('[')) {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (Array.isArray(v)) {
    const nums = v
      .flat(Infinity)
      .map((x) => (x === null || x === '' ? NaN : Number(x)))
      .filter(Number.isFinite);
    return nums.length ? Math.max(...nums) : null;
  }
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export interface UtilizationTask {
  fromDay: number;
  /** Inclusive; defaults to `fromDay`. */
  toDay?: number | null;
  allocated: number;
  resources: string[];
  /** Working hours read from the task (lookup of the resource's capacity); see `toCapacity`. */
  available?: unknown;
}

export interface UtilizationTimeOff {
  resource: string;
  fromDay: number;
  toDay?: number | null;
  /** Off on each counted day, in `timeOffUnit`; absent → the whole day. */
  amount?: number | null;
}

/** A record's time-off amount: `null` = the whole day, `0` = nothing off. */
export function toTimeOffAmount(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(n, 0);
}

export interface UtilizationBucketDays {
  /** Inclusive. */
  startDay: number;
  /** Exclusive. */
  endDay: number;
}

export interface ComputeUtilizationParams {
  buckets: UtilizationBucketDays[];
  tasks: UtilizationTask[];
  timeOff?: UtilizationTimeOff[];
  /** Unit of `UtilizationTimeOff.amount`; absent → 'hours'. */
  timeOffUnit?: UtilizationTimeOffAmountUnit;
  allocatedRate: UtilizationAllocatedRate;
  availableRate: UtilizationAvailableRate;
  /** Working hours when a task carries none. */
  availableValue?: number | null;
  /** Weekdays that count; absent → every day. */
  workingDays?: number[] | null;
  multipleResources?: UtilizationMultiResourceMode;
  /** Working hours per resource, read off the resource itself; wins over task values. */
  resourceCapacity?: Record<string, number | null>;
  /** Resources reported even with no task in the window, so their capacity counts. */
  resources?: string[];
}

export interface ComputeUtilizationResult {
  /** Across every resource, indexed to `buckets`. */
  buckets: UtilizationValue[];
  groups: Array<{
    key: string;
    total: UtilizationValue;
    buckets: UtilizationValue[];
  }>;
  grandTotal: UtilizationValue;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export function computeUtilization(
  params: ComputeUtilizationParams
): ComputeUtilizationResult {
  const { buckets } = params;
  const mask = workingDayMask(params.workingDays);

  const emptyResult = (): ComputeUtilizationResult => ({
    buckets: buckets.map(() => ({ allocated: 0, available: 0 })),
    groups: [],
    grandTotal: { allocated: 0, available: 0 },
  });

  if (!buckets.length) return emptyResult();

  const windowStart = buckets[0].startDay;
  const windowEnd = buckets[buckets.length - 1].endDay; // exclusive
  const dayCount = windowEnd - windowStart;
  if (dayCount <= 0) return emptyResult();

  // day offset → bucket index, and whether the day counts at all
  const bucketOfDay = new Int32Array(dayCount).fill(-1);
  buckets.forEach((b, i) => {
    const end = Math.min(b.endDay, windowEnd);
    for (let d = Math.max(b.startDay, windowStart); d < end; d++) {
      bucketOfDay[d - windowStart] = i;
    }
  });
  const counted = new Uint8Array(dayCount);
  for (let i = 0; i < dayCount; i++) {
    counted[i] = isCountedDay(windowStart + i, mask) ? 1 : 0;
  }

  // Spans are added as difference arrays (+ at the first day, − after the
  // last) and summed in one pass per resource, so cost is O(tasks + days)
  // per resource rather than O(tasks × span).
  interface ResourceAcc {
    allocated: Float64Array;
    /** Hours of tasks with no counted day, kept on the days they cover. */
    uncounted: Float64Array | null;
    work: Int32Array;
    /** Records off for the whole day. */
    off: Int32Array | null;
    /** Partial time off, in `timeOffUnit`. */
    part: Float64Array | null;
    capacity: number | null;
  }

  const byResource = new Map<string, ResourceAcc>();
  const accFor = (key: string) => {
    let acc = byResource.get(key);
    if (!acc) {
      acc = {
        allocated: new Float64Array(dayCount + 1),
        uncounted: null,
        work: new Int32Array(dayCount + 1),
        off: null,
        part: null,
        capacity: null,
      };
      byResource.set(key, acc);
    }
    return acc;
  };

  const allocFactor =
    params.allocatedRate === 'total'
      ? null
      : perDayFactor(params.allocatedRate, mask);

  for (const task of params.tasks) {
    const resources = Array.from(new Set(task.resources.filter(Boolean)));
    if (!resources.length) continue;

    const fromDay = task.fromDay;
    const toDay = Math.max(task.toDay ?? fromDay, fromDay);
    const allocated = Number(task.allocated) || 0;
    const share =
      params.multipleResources === 'split' ? 1 / resources.length : 1;

    let perDay: number;
    // A total on a task with no counted day (a Saturday-only task on a
    // Mon–Fri week) is spread over its calendar days rather than dropped.
    let onUncounted = false;
    if (allocFactor === null) {
      const days = countCountedDays(fromDay, toDay, mask);
      onUncounted = !days;
      perDay = allocated / (days || toDay - fromDay + 1);
    } else {
      perDay = allocated * allocFactor;
    }
    perDay *= share;

    const from = Math.max(fromDay, windowStart) - windowStart;
    const to = Math.min(toDay, windowEnd - 1) - windowStart;
    const taskCapacity = toCapacity(task.available);
    const hasCapacity = taskCapacity !== null;

    for (const key of resources) {
      const acc = accFor(key);
      if (hasCapacity) {
        acc.capacity = Math.max(acc.capacity ?? 0, taskCapacity);
      }
      if (to < from) continue;
      if (onUncounted) {
        if (!acc.uncounted) acc.uncounted = new Float64Array(dayCount + 1);
        acc.uncounted[from] += perDay;
        acc.uncounted[to + 1] -= perDay;
      } else {
        acc.allocated[from] += perDay;
        acc.allocated[to + 1] -= perDay;
      }
      acc.work[from] += 1;
      acc.work[to + 1] -= 1;
    }
  }

  for (const key of params.resources ?? []) {
    if (key) accFor(key);
  }

  for (const t of params.timeOff ?? []) {
    const acc = t.resource ? byResource.get(t.resource) : undefined;
    if (!acc) continue;
    const from = Math.max(t.fromDay, windowStart) - windowStart;
    const to =
      Math.min(Math.max(t.toDay ?? t.fromDay, t.fromDay), windowEnd - 1) -
      windowStart;
    if (to < from) continue;
    const amount = toTimeOffAmount(t.amount);
    if (amount === null) {
      if (!acc.off) acc.off = new Int32Array(dayCount + 1);
      acc.off[from] += 1;
      acc.off[to + 1] -= 1;
    } else if (amount > 0) {
      if (!acc.part) acc.part = new Float64Array(dayCount + 1);
      acc.part[from] += amount;
      acc.part[to + 1] -= amount;
    }
  }
  const byFraction = params.timeOffUnit === 'fraction';

  const capFactor = perDayFactor(params.availableRate, mask);
  const fallbackCapacity = Number(params.availableValue) || 0;

  const teamBuckets = buckets.map(() => ({
    allocated: 0,
    available: 0,
    time_off: 0,
  }));
  const grandTotal = { allocated: 0, available: 0, time_off: 0 };

  const groups: ComputeUtilizationResult['groups'] = [];

  for (const [key, acc] of byResource) {
    const capacityPerDay =
      (params.resourceCapacity?.[key] ?? acc.capacity ?? fallbackCapacity) *
      capFactor;
    const groupBuckets = buckets.map(() => ({
      allocated: 0,
      available: 0,
      time_off: 0,
    }));
    const total = { allocated: 0, available: 0, time_off: 0 };

    let allocated = 0;
    let uncounted = 0;
    let work = 0;
    let off = 0;
    let part = 0;
    for (let i = 0; i < dayCount; i++) {
      allocated += acc.allocated[i];
      if (acc.uncounted) uncounted += acc.uncounted[i];
      work += acc.work[i];
      if (acc.off) off += acc.off[i];
      if (acc.part) part += acc.part[i];
      const b = bucketOfDay[i];
      if (b < 0) continue;
      const cell = groupBuckets[b];
      cell.allocated += uncounted;
      if (counted[i]) {
        cell.allocated += allocated;
        let left = off > 0 ? 0 : capacityPerDay;
        // Overlapping partial records add up, to at most the whole day.
        if (left > 0 && part > 1e-9) {
          left -= byFraction
            ? capacityPerDay * Math.min(part, 1)
            : Math.min(part, capacityPerDay);
        }
        // A partial record only takes a day off a day that has hours to take.
        const dayOff =
          off > 0 || (capacityPerDay > 1e-9 && part > 1e-9 && left <= 1e-9);
        if (!dayOff) cell.available += left;
        if (dayOff && work > 0) cell.time_off++;
      }
    }

    groupBuckets.forEach((cell, i) => {
      // Difference-array sums can leave float dust around zero.
      cell.allocated = round(Math.max(cell.allocated, 0));
      cell.available = round(cell.available);
      total.allocated += cell.allocated;
      total.available += cell.available;
      total.time_off += cell.time_off;
      teamBuckets[i].allocated += cell.allocated;
      teamBuckets[i].available += cell.available;
      teamBuckets[i].time_off += cell.time_off;
    });

    total.allocated = round(total.allocated);
    total.available = round(total.available);
    grandTotal.allocated += total.allocated;
    grandTotal.available += total.available;
    grandTotal.time_off += total.time_off;

    groups.push({ key, total, buckets: groupBuckets });
  }

  return {
    buckets: teamBuckets.map((b) => ({
      ...b,
      allocated: round(b.allocated),
      available: round(b.available),
    })),
    groups,
    grandTotal: {
      ...grandTotal,
      allocated: round(grandTotal.allocated),
      available: round(grandTotal.available),
    },
  };
}

/**
 * `allocated ÷ available` as a percentage. `Infinity` when work is scheduled
 * while nothing is available; `null` when there is neither.
 */
export function utilizationPercent(
  value?: Partial<UtilizationValue> | null
): number | null {
  const allocated = Number(value?.allocated) || 0;
  const available = Number(value?.available) || 0;
  if (available <= 0) return allocated > 0 ? Infinity : null;
  return (allocated / available) * 100;
}

const toFiniteOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Whether a timeline's groups are ordered or filtered by utilization. */
export function isGroupUtilizationOrderActive(
  setting?: TimelineGroupUtilizationSetting | null
): boolean {
  if (!setting) return false;
  return (
    setting.sort === 'asc' ||
    setting.sort === 'desc' ||
    toFiniteOrNull(setting.gte) !== null ||
    toFiniteOrNull(setting.lte) !== null
  );
}

/**
 * Utilization of a group holding these resources (several when people share
 * a name). No resource → `null`; resources with no work in the window → 0%.
 */
export function groupUtilizationPercent(
  keys: string[],
  totals: Map<string, UtilizationValue>
): number | null {
  if (!keys.length) return null;
  let allocated = 0;
  let available = 0;
  let found = false;
  for (const key of keys) {
    const t = totals.get(key);
    if (!t) continue;
    found = true;
    allocated += Number(t.allocated) || 0;
    available += Number(t.available) || 0;
  }
  if (!found) return 0;
  return utilizationPercent({ allocated, available });
}

/**
 * Orders and filters groups by utilization, keeping their current order on
 * ties. A group without a value (`null`) goes last and fails any filter.
 */
export function orderGroupsByUtilization<T>(
  items: T[],
  percentOf: (item: T) => number | null | undefined,
  setting?: TimelineGroupUtilizationSetting | null
): T[] {
  if (!isGroupUtilizationOrderActive(setting)) return items;
  const gte = toFiniteOrNull(setting?.gte);
  const lte = toFiniteOrNull(setting?.lte);
  const rows = items.map((item, index) => {
    const p = percentOf(item);
    return {
      item,
      index,
      percent: p === undefined || Number.isNaN(p) ? null : p,
    };
  });
  const kept = rows.filter(
    (r) =>
      (gte === null && lte === null) ||
      (r.percent !== null &&
        (gte === null || r.percent >= gte) &&
        (lte === null || r.percent <= lte))
  );
  const direction =
    setting?.sort === 'desc' ? -1 : setting?.sort === 'asc' ? 1 : 0;
  if (direction) {
    kept.sort((a, b) => {
      if (a.percent === null || b.percent === null) {
        if (a.percent === b.percent) return a.index - b.index;
        return a.percent === null ? 1 : -1;
      }
      if (a.percent === b.percent) return a.index - b.index;
      return (a.percent < b.percent ? -1 : 1) * direction;
    });
  }
  return kept.map((r) => r.item);
}

export function utilizationColor(
  percent: number | null,
  conditions: UtilizationColorCondition[] = UTILIZATION_DEFAULT_COLOR_CONDITIONS,
  defaultColor: UtilizationColor = UTILIZATION_DEFAULT_COLOR
): UtilizationColor | null {
  if (percent === null) return null;
  const match = [...conditions]
    .filter((c) => Number.isFinite(Number(c.gte)))
    .sort((a, b) => b.gte - a.gte)
    .find((c) => percent >= c.gte);
  return match?.color ?? defaultColor;
}

export function formatUtilizationPercent(percent: number | null): string {
  if (percent === null) return '';
  if (percent === Infinity) return '∞%';
  return `${Math.round(percent)}%`;
}

/**
 * Whether a utilization summary has everything it needs to compute. An
 * unfinished one is still saved on the view so its setup isn't lost.
 */
export function isUtilizationSummaryComplete(
  summary?: DateAxisSummaryConfig | null
): boolean {
  const util = summary?.utilization;
  if (!summary?.fk_column_id || !util?.fk_resource_column_id) return false;
  if (!util.fk_available_column_id && !(Number(util.available_value) > 0))
    return false;
  const off = util.time_off;
  return (
    !off ||
    !!(off.fk_model_id && off.fk_link_column_id && off.fk_start_column_id)
  );
}

/**
 * Re-points a saved date-axis summary at another copy of the base (duplicate
 * / import). Returns `undefined` when a field it needs has no counterpart;
 * time off is dropped alone when only its table or fields are missing.
 */
export function remapDateAxisSummaryIds(
  summary: DateAxisSummaryConfig | undefined | null,
  mapId: (id: string) => string | undefined | null
): DateAxisSummaryConfig | undefined {
  if (!summary?.fk_column_id) return undefined;
  const fkColumnId = mapId(summary.fk_column_id);
  if (!fkColumnId) return undefined;

  const next: DateAxisSummaryConfig = { ...summary, fk_column_id: fkColumnId };
  const util = summary.utilization;
  if (!util) return next;

  const resource = util.fk_resource_column_id
    ? mapId(util.fk_resource_column_id)
    : undefined;
  if (!resource) return undefined;

  let available: string | null = null;
  if (util.fk_available_column_id) {
    available = mapId(util.fk_available_column_id) ?? null;
    if (!available) return undefined;
  }

  let timeOff: UtilizationTimeOffConfig | null = null;
  if (util.time_off) {
    const off = util.time_off;
    const model = mapId(off.fk_model_id);
    const link = mapId(off.fk_link_column_id);
    const start = mapId(off.fk_start_column_id);
    const end = off.fk_end_column_id ? mapId(off.fk_end_column_id) : null;
    const amount = off.fk_amount_column_id
      ? mapId(off.fk_amount_column_id)
      : null;
    timeOff =
      model &&
      link &&
      start &&
      (!off.fk_end_column_id || end) &&
      (!off.fk_amount_column_id || amount)
        ? {
            ...off,
            fk_model_id: model,
            fk_link_column_id: link,
            fk_start_column_id: start,
            fk_end_column_id: end,
            ...(off.fk_amount_column_id ? { fk_amount_column_id: amount } : {}),
          }
        : null;
  }

  next.utilization = {
    ...util,
    fk_resource_column_id: resource,
    fk_available_column_id: available,
    time_off: timeOff,
  };
  return next;
}

/**
 * "Preview utilization" on a link field of a record page: each candidate's
 * utilization over the record's own dates, before and after linking it.
 */
export interface LinkUtilizationPreviewConfig {
  /** Start of the record's work (this table); the window the preview measures. */
  fk_from_column_id?: string | null;
  fk_to_column_id?: string | null;
  /** Hours each record needs (this table). */
  fk_hours_column_id?: string | null;
  allocated_rate: UtilizationAllocatedRate;
  /** Working hours read off the linked record, e.g. a person's weekly hours. */
  fk_available_column_id?: string | null;
  /** Fixed working hours, used when no field is picked. */
  available_value?: number | null;
  available_rate: UtilizationAvailableRate;
  working_days?: number[] | null;
  color_conditions?: UtilizationColorCondition[];
  default_color?: UtilizationColor;
  sort_least_utilized?: boolean;
}

/** Per-candidate value attached to each link-picker row. */
export interface LinkUtilizationPreviewValue {
  current: UtilizationValue;
  /** With this record linked to the candidate. */
  after: UtilizationValue;
  /** Already linked: `after` equals `current`. */
  linked?: boolean;
  /** The element's colour setup, when it has one; absent = defaults. */
  color_conditions?: UtilizationColorCondition[];
  default_color?: UtilizationColor;
}

/** Key a picker row carries its `LinkUtilizationPreviewValue` under. */
export const LINK_UTILIZATION_ROW_KEY = '__nc_utilization';

export function isLinkUtilizationPreviewComplete(
  config?: LinkUtilizationPreviewConfig | null
): boolean {
  if (!config?.fk_from_column_id || !config.fk_hours_column_id) return false;
  return !!config.fk_available_column_id || Number(config.available_value) > 0;
}
