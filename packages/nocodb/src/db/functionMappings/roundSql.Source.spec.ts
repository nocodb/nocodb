import { DatabaseSync } from 'node:sqlite';
import { roundScaledValueSql } from './roundScaleSql';

// Excel rounds away from zero for ROUNDUP and toward zero for ROUNDDOWN.
const expected = (name: 'ROUNDUP' | 'ROUNDDOWN', value: number) => {
  const scaled = Math.round(Math.abs(value) * 100 * 1e8) / 1e8;
  const digits =
    name === 'ROUNDUP' ? Math.ceil(scaled - 1e-9) : Math.floor(scaled + 1e-9);
  return (Math.sign(value) * digits) / 100;
};

const sqlOf = (name: 'ROUNDUP' | 'ROUNDDOWN', value: string) =>
  roundScaledValueSql(
    name === 'ROUNDUP' ? 'CEIL' : 'FLOOR',
    value,
    '2',
    'sqlite',
  );

describe('ROUNDUP / ROUNDDOWN scale on exact numeric', () => {
  const sqlite = new DatabaseSync(':memory:');
  const values = ['1.1', '2.2', '4.35', '19.99', '-1.1', '-4.35'];

  it('sqlite returns the rounded value, not the adjacent float', () => {
    for (const value of values) {
      for (const name of ['ROUNDUP', 'ROUNDDOWN'] as const) {
        const row = sqlite
          .prepare(`SELECT ${sqlOf(name, value)} AS r`)
          .get() as { r: number };
        expect(row.r).toBeCloseTo(expected(name, Number(value)), 8);
      }
    }
  });
});
