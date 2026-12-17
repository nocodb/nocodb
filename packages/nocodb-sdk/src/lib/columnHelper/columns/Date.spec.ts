import { DateHelper } from './Date';

describe('Date', () => {
  describe('populateFillHandle', () => {
    it('will populate with strict copy because some is empty', () => {
      const highlightedData = ['2025-01-01', '', '2025-01-02', '2025-01-03'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 8,
      });
      expect(result).toEqual(highlightedData);
    });
    it('will populate with strict copy because the modifier is not same', () => {
      const highlightedData = ['2025-01-01', '2025-01-03', '2025-01-04'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 6,
      });
      expect(result).toEqual(highlightedData);
    });
    it('will populate with strict copy because the modifier is 0', () => {
      const highlightedData = ['2025-01-01', '2025-01-01', '2025-01-01'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 6,
      });
      expect(result).toEqual(highlightedData);
    });
    it('will populate with incremental 1 day', () => {
      const highlightedData = ['2025-01-01', '2025-01-02', '2025-01-03'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 6,
      });
      expect(result).toEqual(['2025-01-04', '2025-01-05', '2025-01-06']);
    });
    it('will populate incremental 1 day for a Jalali date column without corruption', () => {
      // Gregorian 2026-07-14/15/16 are displayed as Jalali 1405/04/23/24/25.
      // Before the Jalali-aware parse the display strings were misread as
      // Gregorian year 1405 and the fill produced garbage (e.g. 784/...).
      const highlightedData = ['1405/04/23', '1405/04/24', '1405/04/25'];
      const column = { meta: { date_format: 'jYYYY/jMM/jDD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 6,
      });
      expect(result).toEqual(['1405/04/26', '1405/04/27', '1405/04/28']);
    });
    it('will populate with incremental 2 days', () => {
      const highlightedData = ['2025-01-25', '2025-01-27', '2025-01-29'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 6,
      });
      expect(result).toEqual(['2025-01-31', '2025-02-02', '2025-02-04']);
    });
    it('will populate with incremental 1 month', () => {
      const highlightedData = ['2025-01-02', '2025-02-02', '2025-03-02'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 6,
      });
      expect(result).toEqual(['2025-04-02', '2025-05-02', '2025-06-02']);
    });
    it('will populate with decrement 2 days with MM/DD/YYYY format', () => {
      const highlightedData = ['02/04/2025', '02/02/2025', '01/31/2025'];
      const column = { meta: { date_format: 'MM/DD/YYYY' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 6,
      });
      expect(result).toEqual(['01/29/2025', '01/27/2025', '01/25/2025']);
    });
    it('will populate with decrement 2 days', () => {
      const highlightedData = ['2025-02-04', '2025-02-02', '2025-01-31'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 6,
      });
      expect(result).toEqual(['2025-01-29', '2025-01-27', '2025-01-25']);
    });
    it('will populate with incremental 1 month from February', () => {
      const highlightedData = ['2026-02-15', '2026-03-15'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 4,
      });
      expect(result).toEqual(['2026-04-15', '2026-05-15']);
    });
    it('will populate with decrement 1 month', () => {
      const highlightedData = ['2026-12-01', '2026-11-01'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 4,
      });
      expect(result).toEqual(['2026-10-01', '2026-09-01']);
    });
    it('will populate with decrement 1 year', () => {
      const highlightedData = ['2026-03-10', '2025-03-10'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 4,
      });
      expect(result).toEqual(['2024-03-10', '2023-03-10']);
    });
    it('will populate with incremental 28 days', () => {
      const highlightedData = ['2026-01-01', '2026-01-29'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 4,
      });
      expect(result).toEqual(['2026-02-26', '2026-03-26']);
    });
    it('will populate with incremental 30 days', () => {
      const highlightedData = ['2026-01-01', '2026-01-31'];
      const column = { meta: { date_format: 'YYYY-MM-DD' } };
      const result = new DateHelper().populateFillHandle({
        column: column as any,
        highlightedData,
        numberOfRows: 4,
      });
      expect(result).toEqual(['2026-03-02', '2026-04-01']);
    });
  });
});
