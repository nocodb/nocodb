import {
  serializeCurrencyValue,
  serializeDecimalValue,
  serializeExcelDateValue,
  serializeImportValue,
  serializeIntValue,
  serializeTimeValue,
} from './serializer';
import { parseCurrencyValue, parseDecimalValue } from './parser';
import { SeparatorType } from './common';
import UITypes from '~/lib/UITypes';
import { NumberHelper } from '../columns/Number';

function makeParams(separator: SeparatorType) {
  return {
    col: {
      meta: JSON.stringify({ separator }),
    },
  } as any;
}

describe('serializeDecimalValue', () => {
  describe('basic values', () => {
    it('returns number for numeric input', () => {
      expect(serializeDecimalValue(42)).toBe(42);
    });

    it('returns null for empty string', () => {
      expect(serializeDecimalValue('')).toBeNull();
    });

    it('returns null for null', () => {
      expect(serializeDecimalValue(null)).toBeNull();
    });

    it('returns null for pure non-numeric string', () => {
      expect(
        serializeDecimalValue(
          'abc',
          undefined,
          makeParams(SeparatorType.NonePeriod)
        )
      ).toBeNull();
    });
  });

  describe('NonePeriod (no thousand sep, "." decimal)', () => {
    const params = makeParams(SeparatorType.NonePeriod);

    it('parses simple decimal', () => {
      expect(serializeDecimalValue('1234.56', undefined, params)).toBe(1234.56);
    });

    it('strips non-numeric characters', () => {
      expect(serializeDecimalValue('$1234.56', undefined, params)).toBe(
        1234.56
      );
    });

    it('handles negative', () => {
      expect(serializeDecimalValue('-99.5', undefined, params)).toBe(-99.5);
    });

    it('handles a U+2212 minus sign', () => {
      expect(serializeDecimalValue('\u221299.5', undefined, params)).toBe(
        -99.5
      );
    });

    it('keeps a leading minus padded with whitespace', () => {
      expect(serializeDecimalValue(' -99.5 ', undefined, params)).toBe(-99.5);
    });

    it('truncates at second decimal separator and strips non-numeric', () => {
      // a1,234.5678,45 → no thousand sep removal → first "." at index 6
      // no second "." → stays a1,234.5678,45 → regex removes a and commas → 1234.567845
      expect(serializeDecimalValue('a1,234.5678,45', undefined, params)).toBe(
        1234.567845
      );
    });

    it('truncates at second dot', () => {
      // 123.456.789 → first "." at 3, second "." at 7 → truncate to 123.456
      // regex cleanup → 123.456
      expect(serializeDecimalValue('123.456.789', undefined, params)).toBe(
        123.456
      );
    });

    it('handles multiple dots by keeping only up to second', () => {
      expect(serializeDecimalValue('1.2.3.4', undefined, params)).toBe(1.2);
    });
  });

  describe('NoneComma (no thousand sep, "," decimal)', () => {
    const params = makeParams(SeparatorType.NoneComma);

    it('parses comma as decimal', () => {
      expect(serializeDecimalValue('1234,56', undefined, params)).toBe(1234.56);
    });

    it('truncates at second comma and cleans non-numeric', () => {
      // a1,234.5678,45 → no thousand sep → first "," at 2, second "," at 12
      // truncate → a1,234.5678 → replace "," with "." → a1.234.5678
      // regex removes "a" → 1.234.5678 → remove duplicate dots → 1.2345678
      expect(serializeDecimalValue('a1,234.5678,45', undefined, params)).toBe(
        1.2345678
      );
    });

    it('handles simple value with non-numeric prefix', () => {
      expect(serializeDecimalValue('$100,50', undefined, params)).toBe(100.5);
    });

    it('handles multiple commas', () => {
      // 1,2,3,4 → first "," at 1, second at 3 → truncate to 1,2
      // replace "," with "." → 1.2
      expect(serializeDecimalValue('1,2,3,4', undefined, params)).toBe(1.2);
    });

    it('treats period as noise when separator is NoneComma', () => {
      // For NoneComma, "," is the decimal separator and "." is not part of the
      // allowed char set — the strip regex removes it as noise. So "123.46"
      // becomes "12346". This matches the keystroke handler in DecimalInput.vue,
      // which also strips dots first when the column's decimal separator is ",".
      expect(serializeDecimalValue('123.46', undefined, params)).toBe(12346);
    });
  });

  describe('CommaPeriod ("," thousand, "." decimal)', () => {
    const params = makeParams(SeparatorType.CommaPeriod);

    it('strips thousand separator commas', () => {
      expect(serializeDecimalValue('1,234,567.89', undefined, params)).toBe(
        1234567.89
      );
    });

    it('handles value with non-numeric chars', () => {
      // a1,234.5678,45 → remove commas → a1234.567845 → no second "."
      // regex removes "a" → 1234.567845
      expect(serializeDecimalValue('a1,234.5678,45', undefined, params)).toBe(
        1234.567845
      );
    });

    it('handles negative with thousand separators', () => {
      expect(serializeDecimalValue('-1,000,000.50', undefined, params)).toBe(
        -1000000.5
      );
    });

    // a minus ahead of the digits is the sign, wherever the symbol sits
    it('keeps a minus that follows the currency symbol', () => {
      expect(serializeDecimalValue('$-100.50', undefined, params)).toBe(-100.5);
      expect(serializeDecimalValue('$ -1,234.56', undefined, params)).toBe(
        -1234.56
      );
    });
  });

  describe('PeriodComma ("." thousand, "," decimal)', () => {
    const params = makeParams(SeparatorType.PeriodComma);

    it('strips period thousand separators and uses comma as decimal', () => {
      expect(serializeDecimalValue('1.234.567,89', undefined, params)).toBe(
        1234567.89
      );
    });

    it('handles mixed input', () => {
      // a1.234,5678 → remove "." → a1234,5678 → replace "," with "." → a1234.5678
      // regex removes "a" → 1234.5678
      expect(serializeDecimalValue('a1.234,5678', undefined, params)).toBe(
        1234.5678
      );
    });
  });

  describe('SpacePeriod (NBSP thousand, "." decimal)', () => {
    const params = makeParams(SeparatorType.SpacePeriod);

    it('strips non-breaking space thousand separators', () => {
      expect(
        serializeDecimalValue('1\u00A0234\u00A0567.89', undefined, params)
      ).toBe(1234567.89);
    });
  });

  describe('SpaceComma (NBSP thousand, "," decimal)', () => {
    const params = makeParams(SeparatorType.SpaceComma);

    it('strips non-breaking space and uses comma as decimal', () => {
      expect(
        serializeDecimalValue('1\u00A0234\u00A0567,89', undefined, params)
      ).toBe(1234567.89);
    });
  });

  describe('no params (fallback path)', () => {
    it('strips whitespace and non-numeric chars', () => {
      expect(serializeDecimalValue('$1,234.56')).toBe(1234.56);
    });

    it('handles negative', () => {
      expect(serializeDecimalValue('-42.5')).toBe(-42.5);
    });

    it('handles a U+2212 minus sign', () => {
      expect(serializeDecimalValue('\u221242.5')).toBe(-42.5);
    });

    it('drops a minus that follows the digits', () => {
      expect(serializeDecimalValue('100-50')).toBe(10050);
      expect(serializeDecimalValue('1,234.56-')).toBe(1234.56);
    });
  });

  describe('scientific notation', () => {
    it.each([
      ['1E+03', 1000],
      ['1.5E+03', 1500],
      ['2.5E-03', 0.0025],
      ['7E+00', 7],
      ['-1.2e3', -1200],
      [' 1e3 ', 1000],
    ])('reads %s as %d', (value, expected) => {
      expect(
        serializeDecimalValue(
          value,
          undefined,
          makeParams(SeparatorType.CommaPeriod)
        )
      ).toBe(expected);
      expect(serializeDecimalValue(value)).toBe(expected);
    });

    it('returns null when the value is out of range', () => {
      expect(serializeDecimalValue('1E+400')).toBeNull();
    });
  });

  describe('clipboard data shortcut', () => {
    it('uses dbCellValue from clipboard when available', () => {
      const params = {
        col: { meta: '{}' },
        clipboardItem: { dbCellValue: 99.99 },
      } as any;
      expect(serializeDecimalValue('ignored', undefined, params)).toBe(99.99);
    });

    it('uses dbCellValue even when source and target separators differ', () => {
      const params = {
        col: { meta: JSON.stringify({ separator: SeparatorType.NoneComma }) },
        clipboardItem: {
          dbCellValue: 1.23,
          column: {
            meta: JSON.stringify({ separator: SeparatorType.NonePeriod }),
          },
        },
      } as any;
      expect(serializeDecimalValue('1.23', undefined, params)).toBe(1.23);
    });
  });
  describe('localized digits', () => {
    // A value can arrive with any locale's digits and marks. Fold them to ASCII before the
    // separators are applied, or `١٢٬٣٤٥٫٦` is stripped to an empty string and the cell is left
    // blank. A folded value is read as ASCII whatever the column is set to, because folding is
    // what turned its marks into ',' and '.'. A value that arrived in ASCII keeps the column's
    // separators, which for the Locale separator means the host's, so those cases pin the host.
    const RealNumberFormat = Intl.NumberFormat;
    // a spy left behind by a failing assertion would pin the host for the tests after it
    afterEach(() => jest.restoreAllMocks());
    const pinHost = (locale: string) =>
      jest
        .spyOn(Intl, 'NumberFormat')
        .mockImplementation(
          (locales?: any, options?: any) =>
            new RealNumberFormat(locales ?? locale, options)
        );

    it('reads Arabic-Indic digits and the Arabic decimal separator', () => {
      expect(
        serializeDecimalValue(
          '١٢٬٣٤٥٫٦',
          undefined,
          makeParams(SeparatorType.Locale)
        )
      ).toBe(12345.6);
    });

    it('reads Persian digits', () => {
      expect(
        serializeDecimalValue(
          '۱۲٬۳۴۵٫۶',
          undefined,
          makeParams(SeparatorType.Locale)
        )
      ).toBe(12345.6);
    });

    it('reads Bengali digits', () => {
      expect(
        serializeDecimalValue(
          '১২,৩৪৫.৬',
          undefined,
          makeParams(SeparatorType.Locale)
        )
      ).toBe(12345.6);
    });

    it('reads the formatter’s own ar/fa output instead of gluing it', () => {
      // 12,345.6 written with the Arabic marks; stripping them as noise gave 123456
      expect(
        serializeDecimalValue(
          '12٬345٫6',
          undefined,
          makeParams(SeparatorType.Locale)
        )
      ).toBe(12345.6);
    });

    it('keeps a negative sign and a fraction', () => {
      expect(
        serializeDecimalValue(
          '-١٢٬٣٤٥٫٦٧',
          undefined,
          makeParams(SeparatorType.Locale)
        )
      ).toBe(-12345.67);
    });

    it('keeps an integer past 2^53 exact', () => {
      expect(
        new NumberHelper().serializeValue(
          '٩٬٠٠٧٬١٩٩٬٢٥٤٬٧٤٠٬٩٩٣',
          makeParams(SeparatorType.Locale)
        )
      ).toBe('9007199254740993');
    });

    it('reads a value carrying the Arabic marks as ASCII whatever the column is set to', () => {
      // the folded marks say where the decimal is, and the column's own marks are not in the
      // value any more, so the column's separator setting cannot change the reading
      for (const separator of [
        SeparatorType.Locale,
        SeparatorType.PeriodComma,
        SeparatorType.NoneComma,
        SeparatorType.NonePeriod,
        SeparatorType.SpaceComma,
      ]) {
        expect(
          serializeDecimalValue('١٢٬٣٤٥٫٦', undefined, makeParams(separator))
        ).toBe(12345.6);
        expect(
          serializeDecimalValue('١٢٬٣٤٥', undefined, makeParams(separator))
        ).toBe(12345);
        // a decimal and no grouping: a PeriodComma column would read the folded `12.5` as 125
        expect(
          serializeDecimalValue('١٢٫٥', undefined, makeParams(separator))
        ).toBe(12.5);
      }

      // the integer helper folds before it looks at the column's thousand separator, so a
      // decimal value is not glued into a bigint
      expect(
        new NumberHelper().serializeValue(
          '١٢٬٣٤٥٫٦',
          makeParams(SeparatorType.PeriodComma)
        )
      ).toBe(12345);
    });

    it('reads another language’s digits with the column’s own marks', () => {
      // only the digits were folded here; the marks are the column's own, so they still say
      // where the decimal is. On a Locale column there are no marks of its own to prefer, so
      // the value is read as ASCII, and `١٢,٥` -> 125 is the old defect, left as it was.
      for (const separator of [
        SeparatorType.PeriodComma,
        SeparatorType.NoneComma,
        SeparatorType.SpaceComma,
      ]) {
        expect(
          serializeDecimalValue('١٢,٥', undefined, makeParams(separator))
        ).toBe(12.5);
        expect(
          serializeDecimalValue('١٢,٣٤٥', undefined, makeParams(separator))
        ).toBe(12.345);
        expect(
          serializeDecimalValue('١٢٣٤,٥', undefined, makeParams(separator))
        ).toBe(1234.5);
      }
      expect(
        serializeDecimalValue(
          '١٢.٣٤٥,٦',
          undefined,
          makeParams(SeparatorType.PeriodComma)
        )
      ).toBe(12345.6);
      // the same reading the ASCII `12345.6` gets in that column, which is the point of folding
      expect(
        serializeDecimalValue(
          '١٢٣٤٥.٦',
          undefined,
          makeParams(SeparatorType.PeriodComma)
        )
      ).toBe(123456);
      expect(
        serializeDecimalValue(
          '١٢,٥',
          undefined,
          makeParams(SeparatorType.Locale)
        )
      ).toBe(125);
    });

    it('reads an integer the same way the decimal path does', () => {
      // localized digits and no Arabic mark: the two paths share one condition, so an Integer
      // column cannot drift from the decimal one, and a grouped integer past 2^53 keeps every
      // digit on every host instead of rounding through Number()
      for (const value of ['١٢,٣٤٥', '১২,৩৪৫', '۱۲,۳۴۵']) {
        expect(
          new NumberHelper().serializeValue(
            value,
            makeParams(SeparatorType.Locale)
          )
        ).toBe(12345);
      }
      expect(
        new NumberHelper().serializeValue(
          '٩,٠٠٧,١٩٩,٢٥٤,٧٤٠,٩٩٣',
          makeParams(SeparatorType.Locale)
        )
      ).toBe('9007199254740993');
    });

    it('reads a localized value on a host that reads another language', () => {
      const spy = pinHost('de-DE');
      try {
        expect(
          serializeDecimalValue(
            '١٢٬٣٤٥٫٦',
            undefined,
            makeParams(SeparatorType.Locale)
          )
        ).toBe(12345.6);
        expect(
          serializeDecimalValue(
            '١٢٬٣٤٥٫٦',
            undefined,
            makeParams(SeparatorType.PeriodComma)
          )
        ).toBe(12345.6);
      } finally {
        spy.mockRestore();
      }
    });

    it('reads an ASCII value with the host’s separators, not the column’s', () => {
      const spy = pinHost('en-US');
      try {
        for (const [value, expected] of [
          ['1,234', 1234],
          ['1,500', 1500],
          ['0,001', 1],
          ['1.234', 1.234],
          ['12.345,6', 12.3456],
          ['1,234.5', 1234.5],
          ['12,345.6', 12345.6],
        ] as [string, number][]) {
          expect(
            serializeDecimalValue(
              value,
              undefined,
              makeParams(SeparatorType.Locale)
            )
          ).toBe(expected);
        }
        // an ASCII value keeps the column's own separators, exactly as before: in this column
        // the dot is the thousands mark, so 12.345,6 is 12345.6 and 1.234 is 1234
        expect(
          serializeDecimalValue(
            '12.345,6',
            undefined,
            makeParams(SeparatorType.PeriodComma)
          )
        ).toBe(12345.6);
        expect(
          serializeDecimalValue(
            '1.234',
            undefined,
            makeParams(SeparatorType.PeriodComma)
          )
        ).toBe(1234);
      } finally {
        spy.mockRestore();
      }
    });

    it('follows the host when the host reads another language', () => {
      // the same ASCII values where the host groups with U+066C and marks the decimal with U+066B
      const spy = pinHost('ar-EG');
      try {
        for (const [value, expected] of [
          ['1,234', 1234],
          ['1.234', 1234],
          ['12.345,6', 123456],
          ['12,345.6', 123456],
        ] as [string, number][]) {
          expect(
            serializeDecimalValue(
              value,
              undefined,
              makeParams(SeparatorType.Locale)
            )
          ).toBe(expected);
        }
      } finally {
        spy.mockRestore();
      }
    });

    it('reads back what the display formatter wrote', () => {
      const col = {
        meta: JSON.stringify({ separator: SeparatorType.Locale }),
      } as any;
      for (const locale of ['ar-EG', 'fa-IR', 'bn-IN']) {
        const shown = parseDecimalValue(12345.6, col, { locale });
        expect(
          serializeDecimalValue(
            shown as string,
            undefined,
            makeParams(SeparatorType.Locale)
          )
        ).toBe(12345.6);
      }
    });
  });
});

describe('serializeIntValue', () => {
  const params = makeParams(SeparatorType.CommaPeriod);

  it('truncates the fractional part', () => {
    expect(serializeIntValue('1,234.56', params)).toBe(1234);
  });

  it('keeps a leading minus', () => {
    expect(serializeIntValue('-1,234.56', params)).toBe(-1234);
  });

  it('keeps a leading minus padded with whitespace', () => {
    expect(serializeIntValue(' -1,234.56 ', params)).toBe(-1234);
  });

  it('keeps a U+2212 minus sign', () => {
    expect(serializeIntValue('\u22121,234.56', params)).toBe(-1234);
  });

  it('keeps a minus that follows the currency symbol', () => {
    expect(serializeIntValue('$-1,234.56', params)).toBe(-1234);
  });

  it('drops a minus that follows the digits', () => {
    expect(serializeIntValue('1,234.56-', params)).toBe(1234);
  });

  it('returns null for a non-numeric string', () => {
    expect(serializeIntValue('abc', params)).toBeNull();
  });

  it('reads scientific notation', () => {
    expect(serializeIntValue('1E+03', params)).toBe(1000);
    expect(serializeIntValue('2.5E+04', params)).toBe(25000);
    expect(serializeIntValue('1.2E+10', params)).toBe(12000000000);
    expect(serializeIntValue('1E-07', params)).toBe(0);
  });
});

describe('serializeCurrencyValue', () => {
  function currencyParams(currency_locale?: string) {
    return {
      col: {
        meta: JSON.stringify({ currency_locale, currency_code: 'USD' }),
      },
    } as any;
  }

  describe('en-US (fast path)', () => {
    const params = currencyParams('en-US');

    it('keeps a leading minus', () => {
      expect(serializeCurrencyValue('-100.50', params)).toBe(-100.5);
    });

    it('keeps a leading minus ahead of the currency symbol', () => {
      expect(serializeCurrencyValue('-$1,234.56', params)).toBe(-1234.56);
    });

    it('keeps a leading minus padded with whitespace', () => {
      expect(serializeCurrencyValue(' -100.50 ', params)).toBe(-100.5);
    });

    it('keeps a U+2212 minus sign', () => {
      expect(serializeCurrencyValue('\u2212100.50', params)).toBe(-100.5);
    });

    it('strips symbols and group separators from positive values', () => {
      expect(serializeCurrencyValue('$1,234.56', params)).toBe(1234.56);
    });

    it('keeps a minus that follows the currency symbol', () => {
      expect(serializeCurrencyValue('$-100.50', params)).toBe(-100.5);
      expect(serializeCurrencyValue('$ -1,234.56', params)).toBe(-1234.56);
    });

    it('drops a minus that follows the digits', () => {
      expect(serializeCurrencyValue('100-50', params)).toBe(10050);
    });

    it('returns null for a non-numeric string', () => {
      expect(serializeCurrencyValue('abc', params)).toBeNull();
    });

    it('reads scientific notation', () => {
      expect(serializeCurrencyValue('2E+3', params)).toBe(2000);
    });
  });

  it('applies the same rule when no locale is set', () => {
    expect(serializeCurrencyValue('-100.50', currencyParams())).toBe(-100.5);
  });

  it('keeps a leading minus on the locale-aware path', () => {
    expect(serializeCurrencyValue('-1.234,56', currencyParams('de-DE'))).toBe(
      -1234.56
    );
  });

  // sv-SE is one of 36 selectable locales whose Intl.NumberFormat output uses
  // U+2212 for the sign (also fi, nb, nn, hr, et, sl, lt, eu, fo, gsw, se, ksh).
  it('round-trips a negative value rendered by a U+2212 locale', () => {
    const params = currencyParams('sv-SE');
    const rendered = parseCurrencyValue(-1234.56, params.col) as string;

    expect(rendered).toContain('\u2212');
    expect(serializeCurrencyValue(rendered, params)).toBe(-1234.56);
  });

  it('prefers a numeric clipboard dbCellValue over the string', () => {
    const params = {
      ...currencyParams('en-US'),
      clipboardItem: { dbCellValue: -42.5 },
    } as any;
    expect(serializeCurrencyValue('ignored', params)).toBe(-42.5);
  });
});

describe('serializeExcelDateValue', () => {
  const dateCol = { uidt: UITypes.Date } as any;
  const dateTimeCol = { uidt: UITypes.DateTime } as any;

  describe('empty values', () => {
    it('returns null for null', () => {
      expect(serializeExcelDateValue(null, dateCol)).toBeNull();
    });

    it('returns null for undefined', () => {
      expect(serializeExcelDateValue(undefined, dateCol)).toBeNull();
    });

    it('returns null for empty string', () => {
      expect(serializeExcelDateValue('', dateCol)).toBeNull();
    });
  });

  describe('non-numeric values are passed through untouched', () => {
    it('returns a Date instance as-is', () => {
      const d = new Date('2023-01-01T00:00:00Z');
      expect(serializeExcelDateValue(d, dateCol)).toBe(d);
    });

    it('returns an already-formatted date string as-is', () => {
      expect(serializeExcelDateValue('2023-01-01', dateCol)).toBe('2023-01-01');
    });
  });

  describe('Date column — serial → YYYY-MM-DD', () => {
    it('converts the Excel epoch serial (25569) to 1970-01-01', () => {
      expect(serializeExcelDateValue(25569, dateCol)).toBe('1970-01-01');
    });

    it('converts a modern serial (44927) to 2023-01-01', () => {
      expect(serializeExcelDateValue(44927, dateCol)).toBe('2023-01-01');
    });

    it('drops the time component for a fractional serial', () => {
      expect(serializeExcelDateValue(44927.5, dateCol)).toBe('2023-01-01');
    });

    it('handles pre-1970 serials (positive integers below the epoch)', () => {
      // serial 1 = 1899-12-31 in the Excel 1900 date system
      expect(serializeExcelDateValue(1, dateCol)).toBe('1899-12-31');
    });
  });

  describe('DateTime column — serial → YYYY-MM-DD HH:mm:ss+00:00', () => {
    it('converts a whole-day serial at midnight UTC', () => {
      expect(serializeExcelDateValue(44927, dateTimeCol)).toBe(
        '2023-01-01 00:00:00+00:00'
      );
    });

    it('converts a fractional serial to the matching UTC time', () => {
      expect(serializeExcelDateValue(44927.5, dateTimeCol)).toBe(
        '2023-01-01 12:00:00+00:00'
      );
    });

    it('converts a three-quarter-day serial (18:00 UTC)', () => {
      expect(serializeExcelDateValue(45658.75, dateTimeCol)).toBe(
        '2025-01-01 18:00:00+00:00'
      );
    });
  });
});

describe('serializeTimeValue', () => {
  const params = { col: { uidt: UITypes.Time, meta: {} } } as any;

  it.each(['25:61', '24:00', '12:60', '10:61 PM', '13:00 PM'])(
    'returns null for the impossible time %s',
    (value) => {
      expect(serializeTimeValue(value, params)).toBeNull();
    }
  );

  it.each([
    ['23:59', '23:59'],
    ['0:05', '00:05'],
    ['09:30:15', '09:30'],
    ['10:30', '10:30'],
    ['10:30 PM', '22:30'],
    ['12:15 AM', '00:15'],
    ['9:05 am', '09:05'],
  ])('keeps the real time %s', (value, expected) => {
    expect(serializeTimeValue(value, params)).toContain(` ${expected}:`);
  });
});

describe('serializeImportValue — Date/DateTime in the field format', () => {
  const dateTimeCol = (date_format: string, time_format = 'HH:mm:ss') =>
    ({ uidt: UITypes.DateTime, meta: { date_format, time_format } } as any);
  const dateCol = (date_format: string) =>
    ({ uidt: UITypes.Date, meta: { date_format } } as any);

  it('parses DD.MM.YYYY HH:mm:ss', () => {
    expect(
      serializeImportValue('31.12.2011 14:01:00', dateTimeCol('DD.MM.YYYY'))
    ).toBe('2011-12-31 14:01:00+00:00');
  });

  it('parses a value with a different time precision than the field', () => {
    expect(
      serializeImportValue(
        '31.12.2011 14:01',
        dateTimeCol('DD.MM.YYYY', 'HH:mm:ss')
      )
    ).toBe('2011-12-31 14:01:00+00:00');
  });

  it('parses MM/DD/YYYY, padded or not', () => {
    const col = dateTimeCol('MM/DD/YYYY', 'HH:mm');
    expect(serializeImportValue('12/31/2011 09:05', col)).toBe(
      '2011-12-31 09:05:00+00:00'
    );
    expect(serializeImportValue('5/6/2011 9:05', col)).toBe(
      '2011-05-06 09:05:00+00:00'
    );
  });

  it('parses a date-only column', () => {
    expect(serializeImportValue('31.12.2011', dateCol('DD.MM.YYYY'))).toBe(
      '2011-12-31'
    );
    expect(serializeImportValue('06/05/2011', dateCol('DD/MM/YYYY'))).toBe(
      '2011-05-06'
    );
  });

  it('leaves ISO values untouched', () => {
    expect(
      serializeImportValue('2011-12-31 14:01:00', dateTimeCol('DD.MM.YYYY'))
    ).toBe('2011-12-31 14:01:00');
    expect(
      serializeImportValue(
        '2011-12-31T14:01:00.000Z',
        dateTimeCol('YYYY-MM-DD')
      )
    ).toBe('2011-12-31T14:01:00.000Z');
    expect(serializeImportValue('2011-12-31', dateCol('DD.MM.YYYY'))).toBe(
      '2011-12-31'
    );
  });

  describe('DateTime timezone', () => {
    const kolkataCol = {
      uidt: UITypes.DateTime,
      meta: {
        date_format: 'DD.MM.YYYY',
        time_format: 'HH:mm:ss',
        timezone: 'Asia/Kolkata',
      },
    } as any;

    it("reads the value in the column's display timezone", () => {
      expect(serializeImportValue('31.12.2011 14:01:00', kolkataCol)).toBe(
        '2011-12-31 08:31:00+00:00'
      );
      // the column's zone wins over the client's
      expect(
        serializeImportValue('31.12.2011 14:01:00', kolkataCol, {
          timezone: 'America/New_York',
        })
      ).toBe('2011-12-31 08:31:00+00:00');
    });

    it("ignores the column's timezone when applyFieldTimezone is false", () => {
      expect(
        serializeImportValue('31.12.2011 14:01:00', kolkataCol, {
          timezone: 'America/New_York',
          applyFieldTimezone: false,
        })
      ).toBe('2011-12-31 19:01:00+00:00');
      expect(
        serializeImportValue('31.12.2011 14:01:00', kolkataCol, {
          applyFieldTimezone: false,
        })
      ).toBe('2011-12-31 14:01:00+00:00');
    });

    it("falls back to the client's timezone", () => {
      expect(
        serializeImportValue('31.12.2011 14:01:00', dateTimeCol('DD.MM.YYYY'), {
          timezone: 'Asia/Kolkata',
        })
      ).toBe('2011-12-31 08:31:00+00:00');
    });

    it('reads it as UTC with neither, or with an unknown zone', () => {
      expect(
        serializeImportValue('31.12.2011 14:01:00', dateTimeCol('DD.MM.YYYY'))
      ).toBe('2011-12-31 14:01:00+00:00');
      expect(
        serializeImportValue('31.12.2011 14:01:00', dateTimeCol('DD.MM.YYYY'), {
          timezone: 'Not/AZone',
        })
      ).toBe('2011-12-31 14:01:00+00:00');
    });

    it('leaves Date-only and ISO values alone', () => {
      const opts = { timezone: 'Asia/Kolkata' };
      expect(
        serializeImportValue('31.12.2011', dateCol('DD.MM.YYYY'), opts)
      ).toBe('2011-12-31');
      expect(
        serializeImportValue('2011-12-31 14:01:00', kolkataCol, opts)
      ).toBe('2011-12-31 14:01:00');
      expect(
        serializeImportValue('2011-12-31T14:01:00.000Z', kolkataCol, opts)
      ).toBe('2011-12-31T14:01:00.000Z');
    });
  });

  it('passes through values that do not fit the field format', () => {
    // month 31 in a DD/MM field: not rolled over into a different date
    expect(serializeImportValue('12/31/2011', dateCol('DD/MM/YYYY'))).toBe(
      '12/31/2011'
    );
    expect(serializeImportValue('31.02.2011', dateCol('DD.MM.YYYY'))).toBe(
      '31.02.2011'
    );
    expect(serializeImportValue('not a date', dateTimeCol('DD.MM.YYYY'))).toBe(
      'not a date'
    );
    expect(serializeImportValue('', dateCol('DD.MM.YYYY'))).toBeNull();
  });
});
