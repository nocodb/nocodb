import UITypes from './UITypes';
import {
  formatBytes,
  getAvailableRollupForColumn,
  isRollupAggregatableColumn,
} from './helperFunctions';

describe('isRollupAggregatableColumn', () => {
  it('accepts physical columns', () => {
    for (const uidt of [
      UITypes.SingleLineText,
      UITypes.Number,
      UITypes.Attachment,
      UITypes.SingleSelect,
      UITypes.Checkbox,
    ]) {
      expect(isRollupAggregatableColumn({ uidt })).toBe(true);
    }
  });

  it('accepts the virtual types the rollup query builder lowers to a subquery', () => {
    for (const uidt of [
      UITypes.Formula,
      UITypes.Rollup,
      UITypes.CreatedTime,
      UITypes.CreatedBy,
      UITypes.LastModifiedTime,
      UITypes.LastModifiedBy,
    ]) {
      expect(isRollupAggregatableColumn({ uidt })).toBe(true);
    }
  });

  it('rejects virtual types that have no underlying column to aggregate', () => {
    for (const uidt of [
      UITypes.LinkToAnotherRecord,
      UITypes.Links,
      UITypes.Lookup,
      UITypes.Barcode,
      UITypes.QrCode,
      UITypes.Button,
    ]) {
      expect(isRollupAggregatableColumn({ uidt })).toBe(false);
    }
  });

  it('accepts a bare UIType as well as a column', () => {
    expect(isRollupAggregatableColumn(UITypes.Number)).toBe(true);
    expect(isRollupAggregatableColumn(UITypes.Lookup)).toBe(false);
  });
});

describe('getAvailableRollupForColumn', () => {
  it('offers the date functions for a min/max date rollup', () => {
    expect(
      getAvailableRollupForColumn({
        uidt: UITypes.Rollup,
        colOptions: { rollup_function: 'max', result_uidt: UITypes.Date },
      })
    ).toEqual(['count', 'countAll', 'min', 'max', 'countDistinct']);
  });

  it('offers the numeric functions for any other plain rollup', () => {
    expect(
      getAvailableRollupForColumn({
        uidt: UITypes.Rollup,
        colOptions: { rollup_function: 'count' },
      })
    ).toContain('sum');
  });
});

describe('formatBytes', () => {
  it('formats sizes inside a unit', () => {
    expect(formatBytes(1500)).toBe('1.50 KB');
    expect(formatBytes(999)).toBe('999.00 Bytes');
    expect(formatBytes(2048, 1, 1024)).toBe('2.0 KB');
  });

  it('moves to the next unit when rounding reaches it', () => {
    expect(formatBytes(999999)).toBe('1.00 MB');
    expect(formatBytes(999600, 0)).toBe('1 MB');
    expect(formatBytes(1048575, 0, 1024)).toBe('1 MB');
    expect(formatBytes(999499, 0)).toBe('999 KB');
  });
});
