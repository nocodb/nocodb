import { getNumberFormat } from './numberFormat';
import { formatCurrencyValue } from './columnHelper/utils/abbreviation';

describe('getNumberFormat', () => {
  it('returns the same formatter for the same locale and options', () => {
    const options = { style: 'currency', currency: 'USD' } as const;
    expect(getNumberFormat('en-US', options)).toBe(
      getNumberFormat('en-US', { ...options })
    );
    expect(getNumberFormat('en-US', options)).not.toBe(
      getNumberFormat('de-DE', options)
    );
    expect(getNumberFormat('en-US', options)).not.toBe(
      getNumberFormat('en-US', { ...options, currency: 'EUR' })
    );
    expect(getNumberFormat('en-US')).not.toBe(
      getNumberFormat('en-US', options)
    );
  });

  it('formats like a fresh formatter', () => {
    const options = {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    } as const;
    for (const value of [0, 1234.5, -99.999, 1e9]) {
      expect(getNumberFormat('de-DE', options).format(value)).toBe(
        new Intl.NumberFormat('de-DE', options).format(value)
      );
    }
  });

  it('matches toLocaleString, which the cells used before', () => {
    for (const precision of [0, 1, 2, 5]) {
      const options = {
        minimumFractionDigits: precision,
        maximumFractionDigits: precision,
      };
      for (const value of [0, -0.5, 1234.5678, 1e7 + 0.004, -98765.4321]) {
        for (const locale of [undefined, 'en-US', 'de-DE', 'en-IN']) {
          expect(getNumberFormat(locale, options).format(value)).toBe(
            value.toLocaleString(locale, options)
          );
        }
      }
    }
  });

  it('throws for an invalid currency every time, without caching it', () => {
    const bad = { style: 'currency', currency: 'NOPE!' } as const;
    expect(() => getNumberFormat('en-US', bad)).toThrow(RangeError);
    expect(() => getNumberFormat('en-US', bad)).toThrow(RangeError);
  });

  it('keeps formatCurrencyValue output per column settings', () => {
    const usd = { currency_locale: 'en-US', currency_code: 'USD' };
    expect(formatCurrencyValue(1234.5, usd)).toBe('$1,234.50');
    expect(formatCurrencyValue(1234.5, { ...usd, precision: 0 })).toBe(
      '$1,235'
    );
    expect(formatCurrencyValue(1234.5, usd)).toBe('$1,234.50');
  });
});
