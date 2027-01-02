import {
  populateFillHandleStrictCopy,
  populateFillHandleStringNumber,
} from './fill-handler';

describe('fill-handler.utils', () => {
  describe('populateFillHandleStringNumber', () => {
    it('will populate single number value', () => {
      const data = [33];
      const result = populateFillHandleStringNumber({
        highlightedData: data,
        column: {} as any,
        numberOfRows: 3,
      });
      expect(result).toEqual(['33', '33']);
    });
    it('copies the same number typed as text', () => {
      for (const value of ['9876543203', '007', '2.50']) {
        const result = populateFillHandleStringNumber({
          highlightedData: [value],
          column: {} as any,
          numberOfRows: 4,
        });
        expect(result).toEqual([value, value, value]);

        const fromTwo = populateFillHandleStringNumber({
          highlightedData: [value, value],
          column: {} as any,
          numberOfRows: 4,
        });
        expect(fromTwo).toEqual([value, value]);
      }
    });
    it('will populate number value', () => {
      const data = ['2', '4', '6', 8];
      const result = populateFillHandleStringNumber({
        highlightedData: data,
        column: {} as any,
        numberOfRows: 8,
      });
      expect(result).toEqual(['10', '12', '14', '16']);
    });
    it('will populate combined string value', () => {
      const data = ['1A1', '2', '4', '1A2', '6', 8, '1A3'];
      const result = populateFillHandleStringNumber({
        highlightedData: data,
        column: {} as any,
        numberOfRows: 16,
      });
      expect(result).toEqual([
        '1A4',
        '10',
        '12',
        '1A5',
        '14',
        '16',
        '1A6',
        '1A7',
        '18',
      ]);
    });
    it('will populate combined string value without suffix', () => {
      const data = ['1A1', '1A2', '1A3', '1A', '1A4'];
      const result = populateFillHandleStringNumber({
        highlightedData: data,
        column: {} as any,
        numberOfRows: 16,
      });

      expect(result).toEqual([
        '1A1',
        '1A2',
        '1A3',
        '1A',
        '1A4',
        '1A1',
        '1A2',
        '1A3',
        '1A',
        '1A4',
        '1A1',
      ]);
    });
    it('will populate combined value with empty cell', () => {
      const data = ['1A1', '1A2', '', null, undefined, '1A3'];
      const result = populateFillHandleStringNumber({
        highlightedData: data,
        column: {} as any,
        numberOfRows: 16,
      });

      expect(result).toEqual([
        '1A4',
        '1A5',
        null,
        null,
        null,
        '1A6',
        '1A7',
        '1A8',
        null,
        null,
      ]);
    });
    it('will populate descending combined string value', () => {
      const data = ['1A4', '4', '3', '1A3', '2', 1, '1A2'];
      const result = populateFillHandleStringNumber({
        highlightedData: data,
        column: {} as any,
        numberOfRows: 16,
      });
      expect(result).toEqual([
        '1A1',
        '0',
        '-1',
        '1A0',
        '-2',
        '-3',
        '1A1',
        '1A2',
        '-4',
      ]);
    });
    it('will keep the sign on descending number series', () => {
      const fill = (highlightedData: any[], numberOfRows: number) =>
        populateFillHandleStringNumber({
          highlightedData,
          column: {} as any,
          numberOfRows,
        });
      expect(fill([33, 12], 5)).toEqual(['-9', '-30', '-51']);
      expect(fill(['5', '3'], 4)).toEqual(['1', '-1']);
      expect(fill(['-1.5', '-3'], 4)).toEqual(['-4.5', '-6']);
    });
    it('will populate decimal value', () => {
      const data = ['33.11', '33.12', '33.13'];
      const result = populateFillHandleStringNumber({
        highlightedData: data,
        column: {} as any,
        numberOfRows: 14,
      });
      expect(result).toEqual([
        '33.14',
        '33.15',
        '33.16',
        '33.17',
        '33.18',
        '33.19',
        '33.2',
        '33.21',
        '33.22',
        '33.23',
        '33.24',
      ]);
    });
    it('keeps decimal places beyond 2 (#15422)', () => {
      const fill = (highlightedData: any[], numberOfRows: number) =>
        populateFillHandleStringNumber({
          highlightedData,
          column: {} as any,
          numberOfRows,
        });
      expect(fill(['0.001', '0.002'], 5)).toEqual(['0.003', '0.004', '0.005']);
      expect(fill([10.125, 10.25], 5)).toEqual(['10.375', '10.5', '10.625']);
      expect(fill([12.345, 12.35], 5)).toEqual(['12.355', '12.36', '12.365']);
      expect(fill(['1.005', '1.01'], 4)).toEqual(['1.015', '1.02']);
      expect(fill(['0.0000001', '0.0000002'], 4)).toEqual(['3e-7', '4e-7']);
      // an average step keeps its own decimals
      expect(fill(['1', '2', '4'], 5)).toEqual(['5.5', '7']);
      expect(fill(['0.1', '0.2'], 4)).toEqual(['0.3', '0.4']);
    });
  });

  describe('populateFillHandleStrictCopy', () => {
    it('will populate number value by strict copy', () => {
      const data = ['2', '4', '6', 8];
      const result = populateFillHandleStrictCopy({
        highlightedData: data,
        column: {} as any,
        numberOfRows: 8,
      });
      expect(result).toEqual(['2', '4', '6', 8]);
    });
    it('will populate number value by strict copy with combination and null values', () => {
      const data = ['2', '4', '6', 8, '1A', '1B', null, undefined, ''];
      const result = populateFillHandleStrictCopy({
        highlightedData: data,
        column: {} as any,
        numberOfRows: 20,
      });
      expect(result).toEqual([
        '2',
        '4',
        '6',
        8,
        '1A',
        '1B',
        null,
        undefined,
        '',
        '2',
        '4',
      ]);
    });
  });
});
