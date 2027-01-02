import { DatabaseSync } from 'node:sqlite';
import { roundScaledValueSql } from './roundScaleSql';

// Excel rounds away from zero for ROUNDUP and toward zero for ROUNDDOWN.
const expected = (
  name: 'ROUNDUP' | 'ROUNDDOWN',
  value: number,
  precision: number,
) => {
  const factor = 10 ** precision;
  const scaled = Math.round(Math.abs(value) * factor * 1e8) / 1e8;
  const digits =
    name === 'ROUNDUP' ? Math.ceil(scaled - 1e-9) : Math.floor(scaled + 1e-9);
  return (Math.sign(value) * digits) / factor;
};

const sqlOf = (
  name: 'ROUNDUP' | 'ROUNDDOWN',
  value: string,
  precision: string,
  dialect: 'pg' | 'mysql' | 'sqlite',
) =>
  roundScaledValueSql(
    name === 'ROUNDUP' ? 'CEIL' : 'FLOOR',
    value,
    precision,
    dialect,
  );

describe('ROUNDUP / ROUNDDOWN scale on exact numeric', () => {
  const sqlite = new DatabaseSync(':memory:');
  const values = ['1.1', '2.2', '4.35', '19.99', '-1.1', '-4.35'];

  it('sqlite returns the rounded value, not the adjacent float', () => {
    for (const value of values) {
      for (const name of ['ROUNDUP', 'ROUNDDOWN'] as const) {
        const row = sqlite
          .prepare(`SELECT ${sqlOf(name, value, '2', 'sqlite')} AS r`)
          .get() as { r: number };
        expect(row.r).toBeCloseTo(expected(name, Number(value), 2), 8);
      }
    }
  });

  it('sqlite keeps an empty value NULL', () => {
    for (const name of ['ROUNDUP', 'ROUNDDOWN'] as const) {
      const row = sqlite
        .prepare(`SELECT ${sqlOf(name, 'NULL', '2', 'sqlite')} AS r`)
        .get() as { r: number | null };
      expect(row.r).toBeNull();
    }
  });

  it('sqlite rounds a negative precision and keeps extra decimals', () => {
    const up = sqlite
      .prepare(`SELECT ${sqlOf('ROUNDUP', '1250', '-2', 'sqlite')} AS r`)
      .get() as { r: number };
    const down = sqlite
      .prepare(
        `SELECT ${sqlOf('ROUNDDOWN', '0.123456789', '8', 'sqlite')} AS r`,
      )
      .get() as { r: number };
    expect(up.r).toBe(1300);
    expect(down.r).toBeCloseTo(0.12345678, 10);
  });

  it('keeps NULL, negative precision, and the previous result type', () => {
    expect(sqlOf('ROUNDUP', 'NULL', '2', 'sqlite')).toContain(
      'CASE WHEN (NULL) IS NOT NULL',
    );
    expect(sqlOf('ROUNDUP', '1250', '-2', 'mysql')).toBe(
      '(CEIL(CAST((1250) AS DECIMAL(65, 30)) * CAST(POWER(10, -2) AS DECIMAL(65, 30))) / POWER(10, -2))',
    );
    expect(sqlOf('ROUNDDOWN', '0.123456789', '8', 'mysql')).toBe(
      '(FLOOR(CAST((0.123456789) AS DECIMAL(65, 30)) * CAST(POWER(10, 8) AS DECIMAL(65, 30))) / POWER(10, 8))',
    );
    expect(sqlOf('ROUNDDOWN', '4.35', '2', 'pg')).toBe(
      '((FLOOR((4.35)::numeric * POWER(10::numeric, (2)::numeric)) / POWER(10::numeric, (2)::numeric))::double precision)',
    );
    expect(sqlOf('ROUNDUP', '1250', '-2', 'pg')).toContain('(-2)::numeric');
    expect(sqlOf('ROUNDUP', '1250', '-2', 'pg')).toContain('::double precision');
  });
});
