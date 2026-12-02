import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import {
  getTimeCountAnchor,
  getTimeCountRange,
  isTimeCountSubOp,
  matchTimeCount,
  matchTimeCountDate,
} from '~/lib/filter/relativeTime';

dayjs.extend(utc);
dayjs.extend(timezone);

const TZ = 'Asia/Kolkata';
const now = dayjs.tz('2026-01-07 15:30:20', TZ);
const at = (time: string) => dayjs.tz(`2026-01-07 ${time}`, TZ);
const fmt = (d: dayjs.Dayjs) => d.format('YYYY-MM-DD HH:mm:ss');

describe('isTimeCountSubOp', () => {
  it('knows the hour and minute sub-ops only', () => {
    expect(isTimeCountSubOp('hoursAgo')).toBe(true);
    expect(isTimeCountSubOp('nextNumberOfMinutes')).toBe(true);
    expect(isTimeCountSubOp('daysAgo')).toBe(false);
    expect(isTimeCountSubOp(undefined)).toBe(false);
  });
});

describe('getTimeCountAnchor', () => {
  it('moves back for past sub-ops and forward for future ones', () => {
    expect(fmt(getTimeCountAnchor('hoursAgo', 2, now)!)).toBe(
      '2026-01-07 13:30:20'
    );
    expect(fmt(getTimeCountAnchor('minutesFromNow', '15', now)!)).toBe(
      '2026-01-07 15:45:20'
    );
    expect(fmt(getTimeCountAnchor('pastNumberOfMinutes', 10, now)!)).toBe(
      '2026-01-07 15:20:20'
    );
    expect(fmt(getTimeCountAnchor('nextNumberOfHours', 1, now)!)).toBe(
      '2026-01-07 16:30:20'
    );
  });

  it('is null until the value is a number', () => {
    for (const value of [undefined, null, '', '  ', 'abc']) {
      expect(getTimeCountAnchor('hoursAgo', value, now)).toBeNull();
    }
    expect(getTimeCountAnchor('hoursAgo', 0, now)).not.toBeNull();
  });

  it('clamps an anchor past the storable date range', () => {
    // 1e20: Invalid Date; 1e9 hours: a valid Dayjs in year -112053
    for (const value of [1e20, '99999999999999', 1e9]) {
      const past = getTimeCountAnchor('hoursAgo', value, now)!;
      const future = getTimeCountAnchor('hoursFromNow', value, now)!;
      expect(past.year()).toBe(1);
      expect(future.year()).toBe(9999);
      expect(past.utcOffset()).toBe(now.utcOffset());
    }
    expect(getTimeCountAnchor('hoursAgo', -1e9, now)!.year()).toBe(9999);
  });

  it('keeps every op right for an out-of-range count', () => {
    const date = new Date('2026-01-07T10:00:00Z');
    const nowDate = new Date('2026-01-07T10:00:20Z');
    const m = (subOp: 'hoursAgo' | 'pastNumberOfHours', op: string) =>
      matchTimeCountDate(subOp, op, date, 99999999999999, nowDate);
    expect(m('hoursAgo', 'gt')).toBe(true);
    expect(m('hoursAgo', 'gte')).toBe(true);
    expect(m('hoursAgo', 'neq')).toBe(true);
    expect(m('hoursAgo', 'lt')).toBe(false);
    expect(m('hoursAgo', 'lte')).toBe(false);
    expect(m('hoursAgo', 'eq')).toBe(false);
    expect(m('pastNumberOfHours', 'isWithin')).toBe(true);
  });
});

describe('getTimeCountRange', () => {
  it('isWithin is the rolling window between now and the anchor', () => {
    const past = getTimeCountAnchor('pastNumberOfMinutes', 10, now)!;
    expect(
      getTimeCountRange('pastNumberOfMinutes', 'isWithin', past, now).map(fmt)
    ).toEqual(['2026-01-07 15:20:20', '2026-01-07 15:30:20']);
    const next = getTimeCountAnchor('nextNumberOfHours', 2, now)!;
    expect(
      getTimeCountRange('nextNumberOfHours', 'isWithin', next, now).map(fmt)
    ).toEqual(['2026-01-07 15:30:20', '2026-01-07 17:30:20']);
  });

  it('eq is the clock hour or minute of the anchor, in the filter timezone', () => {
    const anchor = getTimeCountAnchor('hoursAgo', 1, now)!;
    // Kolkata is UTC+5:30, so its hour is not a UTC hour
    expect(getTimeCountRange('hoursAgo', 'eq', anchor, now).map(fmt)).toEqual([
      '2026-01-07 14:00:00',
      '2026-01-07 14:59:59',
    ]);
    const minute = getTimeCountAnchor('minutesAgo', 5, now)!;
    expect(getTimeCountRange('minutesAgo', 'eq', minute, now).map(fmt)).toEqual(
      ['2026-01-07 15:25:00', '2026-01-07 15:25:59']
    );
  });
});

describe('matchTimeCount', () => {
  const match = (subOp: any, op: string, value: dayjs.Dayjs, count = 1) =>
    matchTimeCount(
      subOp,
      op,
      value,
      getTimeCountAnchor(subOp, count, now)!,
      now
    );

  it('compares gt / lt against the exact instant', () => {
    // anchor 14:30:20
    expect(match('hoursAgo', 'gt', at('14:30:21'))).toBe(true);
    expect(match('hoursAgo', 'gt', at('14:30:20'))).toBe(false);
    expect(match('hoursAgo', 'gte', at('14:30:20'))).toBe(true);
    expect(match('hoursAgo', 'lt', at('14:30:19'))).toBe(true);
    expect(match('hoursAgo', 'lte', at('14:30:21'))).toBe(false);
    // anchor 15:31:20
    expect(match('minutesFromNow', 'lt', at('15:31:00'))).toBe(true);
    expect(match('minutesFromNow', 'gt', at('15:31:00'))).toBe(false);
  });

  it('isWithin keeps the window bounds', () => {
    expect(match('pastNumberOfMinutes', 'isWithin', at('15:20:20'), 10)).toBe(
      true
    );
    expect(match('pastNumberOfMinutes', 'isWithin', at('15:20:19'), 10)).toBe(
      false
    );
    expect(match('pastNumberOfMinutes', 'isWithin', at('15:30:21'), 10)).toBe(
      false
    );
  });

  it('eq / neq split on the anchor hour', () => {
    expect(match('hoursAgo', 'eq', at('14:00:00'))).toBe(true);
    expect(match('hoursAgo', 'eq', at('14:59:59'))).toBe(true);
    expect(match('hoursAgo', 'eq', at('15:00:00'))).toBe(false);
    expect(match('hoursAgo', 'neq', at('15:00:00'))).toBe(true);
    expect(match('hoursAgo', 'neq', at('14:10:00'))).toBe(false);
  });

  it('never matches an invalid date', () => {
    expect(match('hoursAgo', 'neq', dayjs('nope'))).toBe(false);
  });
});

describe('matchTimeCountDate', () => {
  const nowDate = new Date('2026-01-07T10:00:20.500Z');

  it('matches plain Dates', () => {
    expect(
      matchTimeCountDate(
        'hoursAgo',
        'gt',
        new Date('2026-01-07T09:30:00Z'),
        2,
        nowDate
      )
    ).toBe(true);
    expect(
      matchTimeCountDate(
        'pastNumberOfMinutes',
        'isWithin',
        new Date('2026-01-07T09:50:00Z'),
        5,
        nowDate
      )
    ).toBe(false);
  });

  it('is null for a blank value', () => {
    expect(
      matchTimeCountDate('hoursAgo', 'eq', new Date(), '', nowDate)
    ).toBeNull();
  });
});
