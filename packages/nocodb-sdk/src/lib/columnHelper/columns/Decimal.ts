import { SilentTypeConversionError } from '~/lib/error';
import {
  NumberAbbreviationType,
  parseDecimalValue,
  precisionFormats,
  SeparatorType,
  serializeDecimalValue,
} from '..';
import AbstractColumnHelper, {
  SerializerOrParserFnProps,
} from '../column.interface';
import { populateFillHandleNumber } from '../utils/fill-handler';
import { ColumnType } from '~/lib/Api';
import { ncIsNaN } from '~/lib/is';

export class DecimalHelper extends AbstractColumnHelper {
  columnDefaultMeta = {
    precision: precisionFormats[1],
    separator: SeparatorType.NonePeriod,
    abbreviate: NumberAbbreviationType.None,
  };

  serializeValue(
    value: any,
    params: SerializerOrParserFnProps['params']
  ): number | null {
    value = serializeDecimalValue(value, undefined, params);

    if (value === null) {
      if (params.isMultipleCellPaste || params.serializeSearchQuery) {
        return null;
      } else {
        throw new SilentTypeConversionError();
      }
    }

    return value;
  }

  parseValue(
    value: any,
    params: SerializerOrParserFnProps['params']
  ): string | number | null {
    // Return empty string for null/undefined values to prevent "null" text when pasting
    if (value === null || value === undefined) {
      return '';
    }
    return parseDecimalValue(value, params.col, {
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
      parseDecimalValue(value, params.col, {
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
