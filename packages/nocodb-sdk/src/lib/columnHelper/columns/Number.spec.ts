import { NumberHelper } from './Number';
import { SeparatorType } from '../utils/common';
import { parseIntValue } from '../utils/parser';
import { unsafeIntegerString } from '~/lib/helperFunctions';

// MySQL / pg BIGINT past 2^53 arrives as a string and must keep every digit.
describe('Number past 2^53', () => {
  const BIG = '9007199254740993';
  const helper = new NumberHelper();
  const col = (separator: SeparatorType) =>
    ({ meta: JSON.stringify({ separator }) } as any);

  it('unsafeIntegerString picks only integers Number() would round', () => {
    expect(unsafeIntegerString(BIG)).toBe(BIG);
    expect(unsafeIntegerString(' +009007199254740993 ')).toBe(BIG);
    expect(unsafeIntegerString('-9223372036854775808')).toBe(
      '-9223372036854775808'
    );
    expect(unsafeIntegerString('9007199254740991')).toBeNull();
    expect(unsafeIntegerString('12.5')).toBeNull();
    expect(unsafeIntegerString(9007199254740992)).toBeNull();
    expect(unsafeIntegerString(null)).toBeNull();
  });

  it('displays the exact digits', () => {
    expect(parseIntValue(BIG, col(SeparatorType.NonePeriod))).toBe(BIG);
    expect(
      parseIntValue(BIG, col(SeparatorType.NonePeriod), {
        skipThousandSeparator: true,
      })
    ).toBe(BIG);
    expect(parseIntValue(BIG, col(SeparatorType.CommaPeriod))).toBe(
      '9,007,199,254,740,993'
    );
    expect(parseIntValue(42, col(SeparatorType.NonePeriod))).toBe(42);
  });

  it('pastes the exact digits', () => {
    const params = { col: col(SeparatorType.CommaPeriod) } as any;
    expect(helper.serializeValue(BIG, params)).toBe(BIG);
    expect(helper.serializeValue('9,007,199,254,740,993', params)).toBe(BIG);
    expect(
      helper.serializeValue('x', {
        ...params,
        clipboardItem: { dbCellValue: BIG },
      })
    ).toBe(BIG);
    expect(helper.serializeValue('42', params)).toBe(42);
    // a comma decimal mark is not a digit group
    expect(
      helper.serializeValue('900719925474099,3', {
        col: col(SeparatorType.PeriodComma),
      } as any)
    ).not.toBe(BIG);
  });
});

describe('NumberHelper.populateFillHandle', () => {
  const helper = new NumberHelper();
  const column = (separator: SeparatorType) =>
    ({ meta: JSON.stringify({ separator }) } as any);
  // the grid hands the fill handle the cells as display text ("1,000"),
  // then saves each filled value through serializeValue
  const fill = (
    separator: SeparatorType,
    values: number[],
    numberOfRows: number
  ) => {
    const params = {
      col: column(separator),
      skipAbbreviation: true,
      isMultipleCellPaste: true,
    } as any;
    return helper
      .populateFillHandle({
        column: params.col,
        highlightedData: values.map((value) =>
          helper.parseValue(value, params)
        ),
        numberOfRows,
      })
      .map((value) => helper.serializeValue(value, params));
  };

  it.each([
    SeparatorType.NonePeriod,
    SeparatorType.CommaPeriod,
    SeparatorType.PeriodComma,
    SeparatorType.SpaceComma,
  ])('continues the series with separator %s', (separator) => {
    expect(fill(separator, [1000, 2000], 5)).toEqual([3000, 4000, 5000]);
  });

  it('repeats a single value', () => {
    expect(fill(SeparatorType.CommaPeriod, [1000], 3)).toEqual([1000, 1000]);
  });
});
