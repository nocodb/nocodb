import UITypes from '~/lib/UITypes';
import { formatExportDateValue } from './export-date';

const dateTimeCol = (meta: Record<string, any>) =>
  ({ uidt: UITypes.DateTime, meta } as any);
const dateCol = (date_format: string) =>
  ({ uidt: UITypes.Date, meta: { date_format } } as any);

describe('formatExportDateValue', () => {
  const stored = '2011-12-31 14:01:00+00:00';

  it('formats DD.MM.YYYY HH:mm:ss', () => {
    expect(
      formatExportDateValue(
        stored,
        dateTimeCol({ date_format: 'DD.MM.YYYY', time_format: 'HH:mm:ss' })
      )
    ).toBe('31.12.2011 14:01:00');
  });

  it('formats MM/DD/YYYY with the 12-hour clock', () => {
    const col = dateTimeCol({
      date_format: 'MM/DD/YYYY',
      time_format: 'HH:mm',
      is12hrFormat: true,
    });
    expect(formatExportDateValue(stored, col)).toBe('12/31/2011 02:01 PM');
    expect(formatExportDateValue('2011-12-31 09:05:00+00:00', col)).toBe(
      '12/31/2011 09:05 AM'
    );
  });

  it('defaults to YYYY-MM-DD HH:mm when the field sets no format', () => {
    expect(formatExportDateValue(stored, dateTimeCol({}))).toBe(
      '2011-12-31 14:01'
    );
  });

  it('reads ISO, offset, naive and Date values as the same instant', () => {
    const col = dateTimeCol({ date_format: 'DD.MM.YYYY' });
    for (const v of [
      '2011-12-31T14:01:00.000Z',
      '2011-12-31 19:31:00+05:30',
      // MySQL/SQLite hand back naive UTC
      '2011-12-31 14:01:00',
      new Date(Date.UTC(2011, 11, 31, 14, 1)),
    ]) {
      expect(formatExportDateValue(v, col)).toBe('31.12.2011 14:01');
    }
  });

  it('reads digit-only strings and numbers as epoch milliseconds, like the grid', () => {
    const col = dateTimeCol({ date_format: 'DD.MM.YYYY' });
    // 2026-07-01 12:00:00 UTC
    expect(formatExportDateValue('1782907200000', col)).toBe(
      '01.07.2026 12:00'
    );
    expect(formatExportDateValue(1782907200000, col)).toBe('01.07.2026 12:00');
  });

  describe('DateTime timezone', () => {
    const fmt = { date_format: 'DD.MM.YYYY', time_format: 'HH:mm:ss' };

    it("uses the field's timezone over the client's", () => {
      const col = dateTimeCol({ ...fmt, timezone: 'Asia/Kolkata' });
      expect(formatExportDateValue(stored, col)).toBe('31.12.2011 19:31:00');
      expect(formatExportDateValue(stored, col, 'America/New_York')).toBe(
        '31.12.2011 19:31:00'
      );
    });

    it("ignores the field's timezone when applyFieldTimezone is false", () => {
      const col = dateTimeCol({ ...fmt, timezone: 'Asia/Kolkata' });
      expect(
        formatExportDateValue(stored, col, 'America/New_York', false)
      ).toBe('31.12.2011 09:01:00');
      expect(formatExportDateValue(stored, col, undefined, false)).toBe(
        '31.12.2011 14:01:00'
      );
    });

    it("falls back to the client's timezone", () => {
      expect(
        formatExportDateValue(stored, dateTimeCol(fmt), 'America/New_York')
      ).toBe('31.12.2011 09:01:00');
      // crosses midnight
      expect(
        formatExportDateValue(
          '2011-12-31 20:00:00+00:00',
          dateTimeCol(fmt),
          'Asia/Tokyo'
        )
      ).toBe('01.01.2012 05:00:00');
    });

    it('uses UTC with neither, or with an unknown zone', () => {
      expect(formatExportDateValue(stored, dateTimeCol(fmt))).toBe(
        '31.12.2011 14:01:00'
      );
      expect(
        formatExportDateValue(
          stored,
          dateTimeCol({ ...fmt, timezone: 'Not/AZone' }),
          'Also/Not'
        )
      ).toBe('31.12.2011 14:01:00');
    });

    it('resolves a legacy zone alias', () => {
      expect(
        formatExportDateValue(stored, dateTimeCol(fmt), 'Asia/Calcutta')
      ).toBe('31.12.2011 19:31:00');
    });
  });

  it('formats CreatedTime / LastModifiedTime like DateTime', () => {
    for (const uidt of [UITypes.CreatedTime, UITypes.LastModifiedTime]) {
      expect(
        formatExportDateValue(stored, {
          uidt,
          meta: { date_format: 'DD/MM/YYYY', time_format: 'HH:mm' },
        } as any)
      ).toBe('31/12/2011 14:01');
    }
  });

  it('formats Date-only values without shifting them by a timezone', () => {
    expect(formatExportDateValue('2011-12-31', dateCol('DD.MM.YYYY'))).toBe(
      '31.12.2011'
    );
    expect(formatExportDateValue('2011-05-06', dateCol('MM/DD/YYYY'))).toBe(
      '05/06/2011'
    );
    expect(
      formatExportDateValue('2011-05-06', { uidt: UITypes.Date } as any)
    ).toBe('2011-05-06');
  });

  it('passes empty and unparseable values through', () => {
    const col = dateTimeCol({ date_format: 'DD.MM.YYYY' });
    expect(formatExportDateValue(null, col)).toBeNull();
    expect(formatExportDateValue(undefined, col)).toBeUndefined();
    expect(formatExportDateValue('', col)).toBe('');
    expect(formatExportDateValue('not a date', col)).toBe('not a date');
    expect(formatExportDateValue('31.12.2011', dateCol('DD.MM.YYYY'))).toBe(
      '31.12.2011'
    );
  });

  it('leaves other field types alone', () => {
    expect(
      formatExportDateValue(stored, { uidt: UITypes.SingleLineText } as any)
    ).toBe(stored);
  });
});
