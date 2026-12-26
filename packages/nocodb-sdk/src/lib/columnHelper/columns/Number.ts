import { SilentTypeConversionError } from '~/lib/error';
import {
  getSeparatorChars,
  NumberAbbreviationType,
  parseIntValue,
  resolveColumnSeparator,
  SeparatorType,
  serializeIntValue,
} from '..';
import AbstractColumnHelper, {
  SerializerOrParserFnProps,
} from '../column.interface';
import {
  parseProp,
  toSafeInteger,
  unsafeIntegerString,
} from '~/lib/helperFunctions';
import { ColumnType } from '~/lib/Api';
import { populateFillHandleNumber } from '../utils/fill-handler';
import { ncIsNaN } from '~/lib/is';
import { normalizeLocalizedDigits } from '~/lib/numberUtils';

// '9,007,199,254,740,993' -> '9007199254740993', with the column's own separator. A value
// that came in another locale's digits folds to ASCII first, so it keeps every digit too.
const stripDigitGroups = (value: unknown, col?: ColumnType) => {
  if (typeof value !== 'string') return value;
  const separator = resolveColumnSeparator(parseProp(col?.meta));
  const { thousandSeparator } = getSeparatorChars(separator);
  const plain = value.replace(/\s/g, '');
  const normalized = normalizeLocalizedDigits(plain);
  // true when the value carried another locale's digits or the Arabic marks
  const wasLocalized = normalized !== plain;
  // true when the value carried one of the two marks the fold rewrites
  const hadArabicMarks = /[\u066B\u066C]/.test(plain);
  // The same condition `serializeDecimalValue` uses, so the two paths cannot drift: the fold
  // wrote the Arabic marks as the ASCII comma, and a Locale column has no marks of its own to
  // prefer, so those groups are the ASCII ones and the column's own thousand separator is not
  // in the value. In a PeriodComma column that separator is '.', which is the decimal point
  // here, and stripping it first glued `12,345.6` into `123456`. A value whose marks were not
  // rewritten keeps the column's separator as before.
  let text = normalized;
  if (hadArabicMarks || (separator === SeparatorType.Locale && wasLocalized)) {
    text = text.split(',').join('');
  } else if (thousandSeparator) {
    text = text.split(thousandSeparator).join('');
  }
  return text;
};

export class NumberHelper extends AbstractColumnHelper {
  columnDefaultMeta = {
    separator: SeparatorType.NonePeriod,
    abbreviate: NumberAbbreviationType.None,
  };

  serializeValue(
    value: any,
    params: SerializerOrParserFnProps['params']
  ): number | string | null {
    // past 2^53 the integer stays a string so a BIGINT keeps every digit
    const big =
      unsafeIntegerString(params?.clipboardItem?.dbCellValue) ??
      unsafeIntegerString(stripDigitGroups(value, params?.col));
    if (big !== null) return big;

    value = serializeIntValue(value, params);

    if (value === null) {
      if (params.isMultipleCellPaste || params.serializeSearchQuery) {
        return null;
      } else {
        throw new SilentTypeConversionError();
      }
    }

    return toSafeInteger(value);
  }

  parseValue(
    value: any,
    params: SerializerOrParserFnProps['params']
  ): string | number | null {
    // Return empty string for null/undefined values to prevent "null" text when pasting
    if (value === null || value === undefined) {
      return '';
    }
    return parseIntValue(value, params.col, {
      skipAbbreviation: params.skipAbbreviation,
    });
  }

  parsePlainCellValue(
    value: any,
    params: SerializerOrParserFnProps['params']
  ): string {
    if (params.isAggregation && ncIsNaN(value)) {
      value = 0;
    }

    return `${
      parseIntValue(value, params.col, {
        skipAbbreviation: params.skipAbbreviation,
      }) ?? ''
    }`;
  }

  // fill on the numeric values, whatever separator the cells are displayed with
  override populateFillHandle(params: {
    column: ColumnType;
    highlightedData: any[];
    numberOfRows: number;
  }): any[] {
    return populateFillHandleNumber({
      ...params,
      toNumber: (value) =>
        this.serializeValue(value, {
          col: params.column,
          isMultipleCellPaste: true,
        }),
    });
  }
}
