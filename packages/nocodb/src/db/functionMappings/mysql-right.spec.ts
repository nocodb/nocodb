import { knex } from 'knex';

// mysql.ts pulls in helpers that load the whole app / ESM-only packages;
// the RIGHT mapping only needs knex, so stub the rest out. No MySQL server
// is involved: the spec compiles the generated SQL and checks the guard.
jest.mock('nocodb-sdk', () => ({
  ClientType: {},
  FormulaDataTypes: {},
  JSEPNode: {
    LITERAL: 'Literal',
    IDENTIFIER: 'Identifier',
    MEMBER_EXP: 'MemberExpression',
    UNARY_EXP: 'UnaryExpression',
  },
  UITypes: {},
}));
jest.mock('./commonFns', () => ({
  __esModule: true,
  default: {},
  ALLOWED_DATEADD_UNITS: [],
  escapePlaceholders: (s: string) => s,
  extractDatetimeFormat: jest.fn(),
  isNumericValueArg: jest.fn(),
  jsonPathFromLiteral: jest.fn(),
  validateDateAddUnit: jest.fn(),
}));
jest.mock('~/helpers/convertUnits', () => ({ convertUnits: jest.fn() }));
jest.mock('~/helpers/sqlSanitize', () => ({
  escapeBindingPlaceholders: (s: string) => s,
}));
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
}));
jest.mock('~/db/functionMappings/textOccurrence', () => ({
  textBeforeFn: jest.fn(),
  textAfterFn: jest.fn(),
  substituteFn: jest.fn(),
}));

import mysql from './mysql';

describe('mysql RIGHT formula mapping', () => {
  const db: any = knex({ client: 'mysql2' });

  afterAll(async () => {
    await db.destroy();
  });

  const rightSql = async (source: unknown, count: unknown) => {
    const values = [source, count];
    let i = 0;
    const { builder } = await (mysql as any).RIGHT({
      knex: db,
      pt: { arguments: [{}, {}] },
      fn: async () => ({ builder: db.raw('?', [values[i++]]) }),
    });
    return builder.toQuery() as string;
  };

  it('guards a count below 1 with empty text, as on sqlite', async () => {
    // SUBSTR('abc', -(-1)) is SUBSTR('abc', 1) = 'abc' in MySQL, so the
    // negative-count case needs the explicit guard, not the bare SUBSTR.
    const sql = await rightSql('abc', -1);
    expect(sql).toContain('CASE WHEN');
    expect(sql).toContain('< 1');
    expect(sql).toContain("THEN ''");
    expect(sql).toContain('ELSE SUBSTR(');
  });

  it('keeps the usual counts on the SUBSTR path', async () => {
    const sql = await rightSql('abc', 2);
    expect(sql).toContain('SUBSTR(');
    expect(sql).toContain('-(');
  });
});
