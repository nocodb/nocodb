import type { ColumnType } from '~/lib/Api';
import { parseProp, roundUpToPrecision } from '~/lib/helperFunctions';
import { getNumberFormat } from '~/lib/numberFormat';

export const numberize = (value?: string | number) => {
  if (value === undefined || value === null) {
    return value as undefined;
  }
  if (typeof value === 'number') {
    return value as number;
  } else {
    const result = parseInt(value);
    if (isNaN(result)) {
      return undefined;
    }
    return result;
  }
};

/**
 * The Latin digit of a Unicode decimal digit (`\p{Nd}`), found from its code point alone:
 * a decimal digit block is ten consecutive code points starting at zero, so the value is the
 * digit's offset inside the run of adjacent decimal digits that contains it. No table of
 * blocks to fall out of date. The offset is cached per code point, so a long value costs one
 * walk per distinct digit, not one per digit.
 */
const digitOffsets = new Map<number, number>();

const latinDigit = (codePoint: number): string => {
  // the common case is already ASCII
  if (codePoint >= 0x30 && codePoint <= 0x39) return String(codePoint - 0x30);
  let offset = digitOffsets.get(codePoint);
  if (offset === undefined) {
    let blockStart = codePoint;
    while (
      blockStart > 0 &&
      /\p{Nd}/u.test(String.fromCodePoint(blockStart - 1))
    ) {
      blockStart -= 1;
    }
    offset = (codePoint - blockStart) % 10;
    digitOffsets.set(codePoint, offset);
  }
  return String(offset);
};

/**
 * Fold a value written with another locale's numbers to the ASCII form the parser reads:
 * every Unicode decimal digit becomes its Latin digit (Arabic-Indic `١٢٣`, Persian `۱۲۳`,
 * Bengali `১২৩`, …), and the Arabic decimal and thousands marks become `.` and `,`.
 *
 * `\d` and `Number()` only know Latin digits, so without this a pasted `١٢٬٣٤٥٫٦` was
 * stripped to an empty string and the cell was left blank.
 */
export const normalizeLocalizedDigits = (value: string): string =>
  value
    .replace(/\p{Nd}/gu, (digit) => latinDigit(digit.codePointAt(0)!))
    .replace(/\u066B/g, '.') // ARABIC DECIMAL SEPARATOR
    .replace(/\u066C/g, ','); // ARABIC THOUSANDS SEPARATOR

export const roundTo = (num: unknown, precision = 1) => {
  if (!num || Number.isNaN(num)) return num;
  const factor = 10 ** precision;
  return Math.round(+num * factor) / factor;
};

export const getCurrencyValue = (
  modelValue: string | number | null | undefined,
  col: ColumnType
): string => {
  const currencyMeta = {
    currency_locale: 'en-US',
    currency_code: 'USD',
    precision: 2,
    ...parseProp(col.meta),
  };
  try {
    if (
      modelValue === null ||
      modelValue === undefined ||
      Number.isNaN(modelValue)
    ) {
      return modelValue === null || modelValue === undefined
        ? ''
        : (modelValue as string);
    }

    const roundedValue = roundUpToPrecision(
      Number(modelValue),
      currencyMeta.precision ?? 2
    );

    return getNumberFormat(currencyMeta.currency_locale || 'en-US', {
      style: 'currency',
      currency: currencyMeta.currency_code || 'USD',
      minimumFractionDigits: currencyMeta.precision ?? 2,
      maximumFractionDigits: currencyMeta.precision ?? 2,
    }).format(+roundedValue);
  } catch (e) {
    return modelValue as string;
  }
};
