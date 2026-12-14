import {
  countMultiSelectValues,
  getMaxSelections,
  normalizeMaxSelections,
} from './multi-select-limit';
import UITypes from '~/lib/UITypes';

describe('normalizeMaxSelections', () => {
  it.each([
    [3, 3],
    ['3', 3],
    [1, 1],
    [' 3 ', 3],
  ])('keeps a whole number >= 1: %p', (input, expected) => {
    expect(normalizeMaxSelections(input)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    '',
    0,
    -1,
    2.5,
    'abc',
    '1e1',
    '99999999999999999999',
    '0x10',
    '2.5',
    '-1',
    NaN,
    true,
    {},
  ])('treats %p as no limit', (input) => {
    expect(normalizeMaxSelections(input)).toBeNull();
  });
});

describe('getMaxSelections', () => {
  it('reads the cap from object or stringified meta', () => {
    expect(
      getMaxSelections({
        uidt: UITypes.MultiSelect,
        meta: { maxSelections: 2 },
      })
    ).toBe(2);
    expect(
      getMaxSelections({
        uidt: UITypes.MultiSelect,
        meta: JSON.stringify({ maxSelections: 4 }),
      })
    ).toBe(4);
  });

  it('is null without a cap or on other field types', () => {
    expect(
      getMaxSelections({ uidt: UITypes.MultiSelect, meta: {} })
    ).toBeNull();
    expect(getMaxSelections({ uidt: UITypes.MultiSelect })).toBeNull();
    expect(
      getMaxSelections({
        uidt: UITypes.SingleSelect,
        meta: { maxSelections: 2 },
      })
    ).toBeNull();
    expect(getMaxSelections(null)).toBeNull();
  });
});

describe('countMultiSelectValues', () => {
  it('counts array and comma-separated values', () => {
    expect(countMultiSelectValues(['a', 'b', 'c'])).toBe(3);
    expect(countMultiSelectValues('a,b,c')).toBe(3);
    expect(countMultiSelectValues('a, b')).toBe(2);
  });

  it('ignores blanks but counts repeats, so duplicates cannot hide extra options', () => {
    expect(countMultiSelectValues('a,,b,')).toBe(2);
    expect(countMultiSelectValues('a,a,b')).toBe(3);
    expect(countMultiSelectValues(['a', 'a', 'a'])).toBe(3);
    expect(countMultiSelectValues(['a,b,c'])).toBe(3);
    expect(countMultiSelectValues(['a,b', 'c', ''])).toBe(3);
  });

  it('is 0 for empty values', () => {
    expect(countMultiSelectValues(null)).toBe(0);
    expect(countMultiSelectValues(undefined)).toBe(0);
    expect(countMultiSelectValues('')).toBe(0);
    expect(countMultiSelectValues([])).toBe(0);
  });
});
