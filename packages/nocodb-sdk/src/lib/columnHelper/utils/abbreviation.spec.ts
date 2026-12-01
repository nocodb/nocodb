import {
  abbreviateNumber,
  applyNumberAbbreviation,
  extractNumberAbbreviation,
  formatCurrencyValue,
  getAbbreviationSearchHalfWidth,
  NumberAbbreviationType,
  resolveNumberAbbreviation,
  shouldAbbreviateNumber,
} from './abbreviation';
import UITypes from '~/lib/UITypes';
import { parseCurrencyValue, parseDecimalValue, parseIntValue } from './parser';
import {
  serializeCurrencyValue,
  serializeDecimalValue,
  serializeIntValue,
} from './serializer';
import { SeparatorType } from './common';

// Intl emits NBSP/NNBSP between number and symbol in some locales
const normalizeSpaces = (value: string) =>
  value.replace(/[\u00A0\u202F]/g, ' ');

describe('resolveNumberAbbreviation', () => {
  it('maps legacy boolean true to Auto', () => {
    expect(resolveNumberAbbreviation({ abbreviate: true })).toBe(
      NumberAbbreviationType.Auto
    );
  });

  it('accepts valid enum strings', () => {
    expect(resolveNumberAbbreviation({ abbreviate: 'million' })).toBe(
      NumberAbbreviationType.Million
    );
  });

  it('falls back to None for invalid values', () => {
    expect(resolveNumberAbbreviation({ abbreviate: 'bogus' })).toBe(
      NumberAbbreviationType.None
    );
    expect(resolveNumberAbbreviation({ abbreviate: false })).toBe(
      NumberAbbreviationType.None
    );
    expect(resolveNumberAbbreviation({})).toBe(NumberAbbreviationType.None);
    expect(resolveNumberAbbreviation(undefined)).toBe(
      NumberAbbreviationType.None
    );
  });
});

describe('shouldAbbreviateNumber', () => {
  it('is false for None and missing meta', () => {
    expect(shouldAbbreviateNumber({ abbreviate: 'none' })).toBe(false);
    expect(shouldAbbreviateNumber(null)).toBe(false);
  });

  it('is true for Auto and fixed units', () => {
    expect(shouldAbbreviateNumber({ abbreviate: 'auto' })).toBe(true);
    expect(shouldAbbreviateNumber({ abbreviate: 'thousand' })).toBe(true);
  });
});

describe('abbreviateNumber', () => {
  const auto = { abbreviate: NumberAbbreviationType.Auto };

  it('picks the unit by magnitude in Auto mode', () => {
    expect(abbreviateNumber(1500, auto)).toBe('1.5K');
    expect(abbreviateNumber(2_500_000, auto)).toBe('2.5M');
    expect(abbreviateNumber(3_400_000_000, auto)).toBe('3.4B');
    expect(abbreviateNumber(2_000_000_000_000, auto)).toBe('2T');
  });

  it('leaves values below 1000 unabbreviated in Auto mode', () => {
    expect(abbreviateNumber(500, auto)).toBe('500');
    expect(abbreviateNumber(999.4, auto, { precision: 1 })).toBe('999.4');
  });

  it('promotes across the unit boundary after rounding', () => {
    expect(abbreviateNumber(999999, auto, { precision: 1 })).toBe('1M');
    expect(abbreviateNumber(999999999, auto, { precision: 1 })).toBe('1B');
    expect(abbreviateNumber(999.99, auto, { precision: 1 })).toBe('1K');
  });

  it('does not promote when the precision resolves the boundary', () => {
    expect(abbreviateNumber(999.99, auto, { precision: 2 })).toBe('999.99');
  });

  it('handles negative values', () => {
    expect(abbreviateNumber(-1234567, auto, { precision: 1 })).toBe('-1.2M');
    expect(abbreviateNumber(-999999, auto, { precision: 1 })).toBe('-1M');
  });

  it('keeps the configured unit in fixed mode', () => {
    const thousand = { abbreviate: NumberAbbreviationType.Thousand };
    expect(abbreviateNumber(1234567, thousand, { precision: 1 })).toBe(
      '1234.6K'
    );
    expect(abbreviateNumber(999999, thousand, { precision: 1 })).toBe('1000K');
    expect(
      abbreviateNumber(1234567, { abbreviate: NumberAbbreviationType.Billion })
    ).toBe('0B');
  });

  it('drops trailing zeros', () => {
    expect(
      abbreviateNumber(
        1000000,
        { abbreviate: NumberAbbreviationType.Million },
        { precision: 2 }
      )
    ).toBe('1M');
  });

  it('honours the column separator config', () => {
    expect(
      abbreviateNumber(
        1234567890,
        {
          abbreviate: NumberAbbreviationType.Thousand,
          separator: SeparatorType.PeriodComma,
        },
        { precision: 1 }
      )
    ).toBe('1.234.567,9K');
    expect(
      abbreviateNumber(
        1234567890,
        {
          abbreviate: NumberAbbreviationType.Thousand,
          separator: SeparatorType.CommaPeriod,
        },
        { precision: 1 }
      )
    ).toBe('1,234,567.9K');
  });

  it('returns non-finite values as-is', () => {
    expect(abbreviateNumber(Infinity, auto)).toBe('Infinity');
    expect(abbreviateNumber(NaN, auto)).toBe('NaN');
  });
});

describe('formatCurrencyValue', () => {
  const usd = { currency_locale: 'en-US', currency_code: 'USD', precision: 2 };

  it('formats plain currency when abbreviation is off', () => {
    expect(formatCurrencyValue(1234.5, usd)).toBe('$1,234.50');
  });

  it('abbreviates with a fixed unit', () => {
    expect(
      formatCurrencyValue(1234567, { ...usd, abbreviate: 'million' })
    ).toBe('$1.23M');
  });

  it('attaches the suffix to the number for postfix-symbol locales', () => {
    const eur = {
      currency_locale: 'de-DE',
      currency_code: 'EUR',
      precision: 2,
      abbreviate: 'million',
    };
    expect(normalizeSpaces(formatCurrencyValue(1234567, eur))).toBe('1,23M €');
  });

  it('uses the K/M/B/T ladder in Auto mode', () => {
    expect(formatCurrencyValue(1234567, { ...usd, abbreviate: 'auto' })).toBe(
      '$1.23M'
    );
    expect(formatCurrencyValue(1500, { ...usd, abbreviate: 'auto' })).toBe(
      '$1.5K'
    );
    expect(formatCurrencyValue(500, { ...usd, abbreviate: 'auto' })).toBe(
      '$500'
    );
  });

  it('promotes across the unit boundary after rounding in Auto mode', () => {
    expect(formatCurrencyValue(999999999, { ...usd, abbreviate: 'auto' })).toBe(
      '$1B'
    );
  });

  it('treats legacy boolean true as Auto', () => {
    expect(formatCurrencyValue(1234567, { ...usd, abbreviate: true })).toBe(
      '$1.23M'
    );
  });

  it('skips abbreviation when requested', () => {
    expect(
      formatCurrencyValue(
        1234567,
        { ...usd, abbreviate: 'million' },
        {
          skipAbbreviation: true,
        }
      )
    ).toBe('$1,234,567.00');
  });
});

describe('edge cases', () => {
  const autoCurrency = {
    abbreviate: NumberAbbreviationType.Auto,
    currency_code: 'USD',
    currency_locale: 'en-US',
    precision: 2,
  };

  it('keeps the trillion unit when the mantissa exceeds 1000', () => {
    expect(
      abbreviateNumber(
        999999999999999,
        { abbreviate: NumberAbbreviationType.Auto },
        { precision: 1 }
      )
    ).toBe('1000T');
  });

  it('falls back to plain currency for non-finite values', () => {
    expect(formatCurrencyValue(Infinity, autoCurrency)).toBe(
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(Infinity)
    );
  });

  it('parseCurrencyValue abbreviates by default and skips on request', () => {
    const col = { meta: JSON.stringify(autoCurrency) } as any;
    expect(parseCurrencyValue(1234567, col)).toBe('$1.23M');
    expect(parseCurrencyValue(1234567, col, { skipAbbreviation: true })).toBe(
      '$1,234,567.00'
    );
  });
});

describe('parser skipAbbreviation option', () => {
  const col = {
    meta: JSON.stringify({
      abbreviate: NumberAbbreviationType.Million,
      separator: SeparatorType.CommaPeriod,
      precision: 1,
    }),
  } as any;

  it('parseDecimalValue abbreviates by default and skips on request', () => {
    expect(parseDecimalValue(1234567.89, col)).toBe('1.2M');
    expect(parseDecimalValue(1234567.89, col, { skipAbbreviation: true })).toBe(
      '1,234,567.9'
    );
  });

  it('parseIntValue abbreviates by default and skips on request', () => {
    expect(parseIntValue(1234567, col)).toBe('1.2M');
    expect(parseIntValue(1234567, col, { skipAbbreviation: true })).toBe(
      '1,234,567'
    );
  });
});

describe('extractNumberAbbreviation', () => {
  it('splits a unit that follows the number', () => {
    expect(extractNumberAbbreviation('1.2M')).toEqual({
      text: '1.2',
      multiplier: 1e6,
    });
    expect(extractNumberAbbreviation('2.5B')).toEqual({
      text: '2.5',
      multiplier: 1e9,
    });
    expect(extractNumberAbbreviation('-1,000K')).toEqual({
      text: '-1,000',
      multiplier: 1e3,
    });
    expect(extractNumberAbbreviation('1.5 T')).toEqual({
      text: '1.5',
      multiplier: 1e12,
    });
  });

  it('keeps the rest of the string, so currency parsing still runs', () => {
    expect(extractNumberAbbreviation('$1.23M')).toEqual({
      text: '$1.23',
      multiplier: 1e6,
    });
    // de-DE renders the symbol after the number
    expect(extractNumberAbbreviation('1,23M €')).toEqual({
      text: '1,23 €',
      multiplier: 1e6,
    });
  });

  it('leaves a unit-suffixed amount alone', () => {
    // 'Ft' would otherwise read as Trillion, 'BTC' as Billion
    expect(extractNumberAbbreviation('1 234 Ft')).toEqual({
      text: '1 234 Ft',
      multiplier: 1,
    });
    expect(extractNumberAbbreviation('1.5 BTC')).toEqual({
      text: '1.5 BTC',
      multiplier: 1,
    });
    expect(extractNumberAbbreviation('1.2Mio')).toEqual({
      text: '1.2Mio',
      multiplier: 1,
    });
    expect(extractNumberAbbreviation('1.2m')).toEqual({
      text: '1.2m',
      multiplier: 1,
    });
    expect(extractNumberAbbreviation('1,234.56')).toEqual({
      text: '1,234.56',
      multiplier: 1,
    });
  });
});

describe('applyNumberAbbreviation', () => {
  it('trims the float noise a power-of-ten multiply introduces', () => {
    // 8580.69 * 1e6 lands on 8580690000.000001 unrounded
    expect(applyNumberAbbreviation(8580.69, 1e6)).toBe(8580690000);
    expect(applyNumberAbbreviation(4360.56, 1e12)).toBe(4360560000000000);
    expect(applyNumberAbbreviation(1.2, 1e6)).toBe(1200000);
  });

  it('passes the value through when there is no unit', () => {
    expect(applyNumberAbbreviation(1.2, 1)).toBe(1.2);
  });
});

describe('serializer expands abbreviated input', () => {
  const abbreviated = (extra: Record<string, any> = {}) =>
    ({
      meta: JSON.stringify({
        abbreviate: NumberAbbreviationType.Auto,
        separator: SeparatorType.CommaPeriod,
        ...extra,
      }),
    } as any);

  const plain = {
    meta: JSON.stringify({ separator: SeparatorType.CommaPeriod }),
  } as any;

  it('expands the notation the column displays', () => {
    expect(serializeIntValue('1.2M', { col: abbreviated() } as any)).toBe(
      1200000
    );
    expect(
      serializeDecimalValue('2.5B', undefined, { col: abbreviated() } as any)
    ).toBe(2500000000);
    expect(
      serializeDecimalValue('-1.2M', undefined, { col: abbreviated() } as any)
    ).toBe(-1200000);
  });

  it('round-trips a fixed-unit display', () => {
    const col = abbreviated({
      abbreviate: NumberAbbreviationType.Thousand,
      precision: 1,
    });
    expect(parseDecimalValue(1234567.89, col)).toBe('1,234.6K');
    expect(serializeDecimalValue('1,234.6K', undefined, { col } as any)).toBe(
      1234600
    );
  });

  it('expands through currency locale parsing', () => {
    const usd = abbreviated({ currency_code: 'USD', currency_locale: 'en-US' });
    expect(serializeCurrencyValue('$1.23M', { col: usd } as any)).toBe(1230000);

    const eur = abbreviated({ currency_code: 'EUR', currency_locale: 'de-DE' });
    expect(serializeCurrencyValue('1,23M €', { col: eur } as any)).toBe(
      1230000
    );
  });

  it('accepts the legacy boolean meta', () => {
    expect(
      serializeIntValue('1.2M', {
        col: abbreviated({ abbreviate: true }),
      } as any)
    ).toBe(1200000);
  });

  it('leaves a column without abbreviation on its old behaviour', () => {
    expect(serializeIntValue('1.2M', { col: plain } as any)).toBe(1);
    expect(
      serializeDecimalValue('1.2M', undefined, { col: plain } as any)
    ).toBe(1.2);
  });

  it('still parses an unabbreviated value', () => {
    expect(
      serializeDecimalValue('1,234,567.89', undefined, {
        col: abbreviated(),
      } as any)
    ).toBe(1234567.89);
  });
});

describe('getAbbreviationSearchHalfWidth', () => {
  const col = (uidt: UITypes, meta: Record<string, any> = {}) =>
    ({
      uidt,
      meta: JSON.stringify({
        abbreviate: NumberAbbreviationType.Auto,
        ...meta,
      }),
    } as any);

  it('is half an ulp of the displayed precision, scaled by the typed unit', () => {
    // Number renders at precision 1, so `1.2M` covers +/- 0.05M
    expect(getAbbreviationSearchHalfWidth('1.2M', col(UITypes.Number))).toBe(
      50000
    );
    expect(getAbbreviationSearchHalfWidth('900K', col(UITypes.Number))).toBe(
      50
    );
    expect(getAbbreviationSearchHalfWidth('2.5B', col(UITypes.Number))).toBe(
      5e7
    );
    expect(getAbbreviationSearchHalfWidth('1T', col(UITypes.Number))).toBe(
      5e10
    );
  });

  it('follows the column precision for Decimal', () => {
    expect(
      getAbbreviationSearchHalfWidth(
        '1.23M',
        col(UITypes.Decimal, { precision: 2 })
      )
    ).toBe(5000);
    // default when the column carries no precision
    expect(getAbbreviationSearchHalfWidth('1.2M', col(UITypes.Decimal))).toBe(
      50000
    );
  });

  it('caps Currency at the 2 fraction digits it renders', () => {
    expect(
      getAbbreviationSearchHalfWidth(
        '1.23M',
        col(UITypes.Currency, { precision: 2 })
      )
    ).toBe(5000);
    // precision 8 still renders 2 digits abbreviated, so the bucket matches
    expect(
      getAbbreviationSearchHalfWidth(
        '1.23M',
        col(UITypes.Currency, { precision: 8 })
      )
    ).toBe(5000);
  });

  it('is null without a unit, so a plain query stays an exact match', () => {
    expect(getAbbreviationSearchHalfWidth('1200000', col(UITypes.Number))).toBe(
      null
    );
    expect(getAbbreviationSearchHalfWidth('1,234.5', col(UITypes.Number))).toBe(
      null
    );
  });

  it('is null when the column does not abbreviate', () => {
    expect(
      getAbbreviationSearchHalfWidth('1.2M', {
        uidt: UITypes.Number,
        meta: JSON.stringify({ separator: SeparatorType.CommaPeriod }),
      } as any)
    ).toBe(null);
  });

  it('brackets exactly the values that render the searched string', () => {
    const number = col(UITypes.Number);
    const width = getAbbreviationSearchHalfWidth('1.2M', number)!;
    const lower = 1200000 - width;
    const upper = 1200000 + width;

    // the value from the original report renders `1.2M` and falls inside
    expect(
      abbreviateNumber(1234567, { abbreviate: NumberAbbreviationType.Auto })
    ).toBe('1.2M');
    expect(1234567 >= lower && 1234567 < upper).toBe(true);

    // a neighbour that renders differently falls outside
    expect(
      abbreviateNumber(1260000, { abbreviate: NumberAbbreviationType.Auto })
    ).toBe('1.3M');
    expect(1260000 >= lower && 1260000 < upper).toBe(false);
  });

  it('brackets negatives symmetrically', () => {
    const width = getAbbreviationSearchHalfWidth('-1.2M', col(UITypes.Number))!;
    const lower = -1200000 - width;
    const upper = -1200000 + width;

    expect(
      abbreviateNumber(-1234567, { abbreviate: NumberAbbreviationType.Auto })
    ).toBe('-1.2M');
    expect(-1234567 >= lower && -1234567 < upper).toBe(true);
  });

  it('narrows to the typed digits when finer than the display', () => {
    const number = col(UITypes.Number);
    expect(getAbbreviationSearchHalfWidth('1.234M', number, 1234000)).toBe(500);
    // coarser or equal typed precision keeps the display bucket
    expect(getAbbreviationSearchHalfWidth('1M', number, 1000000)).toBe(50000);
    expect(getAbbreviationSearchHalfWidth('1.2M', number, 1200000)).toBe(50000);
  });

  it('rounds ties half up so a cell stays in its own bucket', () => {
    const auto = { abbreviate: NumberAbbreviationType.Auto };
    expect(abbreviateNumber(1150000, auto)).toBe('1.2M');
    expect(abbreviateNumber(1450000, auto)).toBe('1.5M');
    expect(abbreviateNumber(-1250000, auto)).toBe('-1.2M');
    expect(
      formatCurrencyValue(1005000, {
        currency_locale: 'en-US',
        currency_code: 'USD',
        precision: 2,
        abbreviate: 'million',
      })
    ).toBe('$1.01M');
  });
});
