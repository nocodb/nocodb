import { knex } from 'knex';

// sqlite.ts pulls in helpers that load the whole app / ESM-only packages;
// the RIGHT mapping only needs knex, so stub the rest out.
jest.mock('./commonFns', () => ({
  __esModule: true,
  default: {},
  escapePlaceholders: (s: string) => s,
  extractDatetimeFormat: jest.fn(),
  getDatetimeFormatTimezone: jest.fn(),
  isDatetimeInstantNode: jest.fn(),
  jsonPathFromLiteral: jest.fn(),
  safeDateAddUnitSQL: jest.fn(),
  validateDateAddUnit: jest.fn(),
}));
jest.mock('~/helpers/convertUnits', () => ({ convertUnits: jest.fn() }));
jest.mock('~/helpers/catchError', () => ({ NcError: { badRequest: jest.fn() } }));
jest.mock('~/helpers/formulaFnHelper', () => ({
  getWeekdayByText: jest.fn(),
  getWeekStartOffsetSunday: jest.fn(),
}));
jest.mock('~/db/datetime-format', () => ({
  getDatetimeFormatHandler: jest.fn(),
  getDatetimeParseHandler: jest.fn(),
}));
jest.mock('~/db/functionMappings/workday', () => ({
  workdayFn: jest.fn(),
  workdayDiffFn: jest.fn(),
}));
jest.mock('~/db/functionMappings/dateCompare', () => ({
  isSameFn: jest.fn(),
  isAfterFn: jest.fn(),
  isBeforeFn: jest.fn(),
  parseLiteralDate: jest.fn(),
}));
jest.mock('~/db/functionMappings/textOccurrence', () => ({
  textBeforeFn: jest.fn(),
  textAfterFn: jest.fn(),
  substituteFn: jest.fn(),
}));

import sqlite3 from './sqlite';

describe('sqlite RIGHT formula mapping', () => {
  const db: any = knex({
    client: 'sqlite3',
    connection: { filename: ':memory:' },
    useNullAsDefault: true,
  });

  afterAll(async () => {
    await db.destroy();
  });

  const right = async (source: unknown, count: unknown) => {
    const values = [source, count];
    let i = 0;
    const { builder } = await (sqlite3 as any).RIGHT({
      knex: db,
      pt: { arguments: [{}, {}] },
      fn: async () => ({ builder: db.raw('?', [values[i++]]) }),
    });
    const rows = await db.raw(`SELECT ${builder} AS v`);
    return rows[0].v;
  };

  it('returns empty text for a count below 1, as on pg/mysql', async () => {
    await expect(right('abc', 0)).resolves.toBe('');
    await expect(right('abc', -1)).resolves.toBe('');
    await expect(right('abc', 0.5)).resolves.toBe('');
  });

  it('keeps the usual counts unchanged', async () => {
    await expect(right('abc', 1)).resolves.toBe('c');
    await expect(right('abc', 2)).resolves.toBe('bc');
    await expect(right('abc', 9)).resolves.toBe('abc');
  });

  it('still yields NULL for NULL source or count', async () => {
    await expect(right(null, 2)).resolves.toBeNull();
    await expect(right('abc', null)).resolves.toBeNull();
  });
});
