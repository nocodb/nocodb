import { knex } from 'knex';

// sqlite.ts pulls in helpers that load the whole app / ESM-only packages;
// the MID mapping only needs knex, so stub the rest out.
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

describe('sqlite MID formula mapping', () => {
  const db: any = knex({
    client: 'sqlite3',
    connection: { filename: ':memory:' },
    useNullAsDefault: true,
  });

  afterAll(async () => {
    await db.destroy();
  });

  const mid = async (source: unknown, start: unknown, length: unknown) => {
    const values = [source, start, length];
    let i = 0;
    const { builder } = await (sqlite3 as any).MID({
      knex: db,
      pt: { arguments: [{}, {}, {}] },
      fn: async () => ({ builder: db.raw('?', [values[i++]]) }),
    });
    const rows = await db.raw(`SELECT ${builder} AS v`);
    return rows[0].v;
  };

  it('returns empty text for a negative length, as on pg/mysql', async () => {
    await expect(mid('abcdef', 3, -2)).resolves.toBe('');
    await expect(mid('abcdef', 3, -1)).resolves.toBe('');
    await expect(mid('abcdef', 3, 0)).resolves.toBe('');
  });

  it('keeps the usual lengths and starts unchanged', async () => {
    await expect(mid('abcdef', 3, 2)).resolves.toBe('cd');
    await expect(mid('abcdef', 2, 9)).resolves.toBe('bcdef');
    await expect(mid('abcdef', -2, 2)).resolves.toBe('ef');
  });

  it('still yields NULL for NULL source, start or length', async () => {
    await expect(mid(null, 3, 2)).resolves.toBeNull();
    await expect(mid('abcdef', null, 2)).resolves.toBeNull();
    await expect(mid('abcdef', 3, null)).resolves.toBeNull();
  });
});
