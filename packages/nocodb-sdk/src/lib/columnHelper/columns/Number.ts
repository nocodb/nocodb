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

// '9,007,199,254,740,993' -> '9007199254740993', with the column's own separator
const stripDigitGroups = (value: unknown, col?: ColumnType) => {
  if (typeof value !== 'string') return value;
  const { thousandSeparator } = getSeparatorChars(
    resolveColumnSeparator(parseProp(col?.meta))
  );
  let text = value.replace(/\s/g, '');
  if (thousandSeparator) text = text.split(thousandSeparator).join('');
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
