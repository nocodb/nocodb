import { knex } from 'knex';

// pg.ts pulls in helpers that load the whole app / ESM-only packages; the
// LEFT/RIGHT/REPEAT mappings only need knex, so stub the rest out. No
// PostgreSQL server is involved: the spec compiles the generated SQL and
// checks the negative-count clamp.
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
jest.mock('nanoid', () => ({ customAlphabet: () => () => 'id' }));
jest.mock('./commonFns', () => ({
  __esModule: true,
  default: {},
  escapePlaceholders: (s: string) => s,
  extractDatetimeFormat: jest.fn(),
  getFormulaTimezone: jest.fn(),
  isDatetimeInstantNode: jest.fn(),
  isNumericValueArg: jest.fn(),
  jsonPathFromLiteral: jest.fn(),
  safeDateAddUnitSQL: jest.fn(),
  treatArgAsConditionalExp: jest.fn(),
  validateDateAddUnit: jest.fn(),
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
jest.mock('~/helpers/sqlSanitize', () => ({
  escapeBindingPlaceholders: (s: string) => s,
  questionFreeLiteral: jest.fn(),
  rawFromBuilder: jest.fn(),
}));
jest.mock('~/db/formulav2/pg-ieee', () => ({
  guardedLogBaseSql: jest.fn(),
  guardedLogSql: jest.fn(),
  guardedPowerSql: jest.fn(),
  guardedSqrtSql: jest.fn(),
  ieeeLogBaseSql: jest.fn(),
  ieeeLogSql: jest.fn(),
  ieeeModuloSql: jest.fn(),
  ieeePowerSql: jest.fn(),
  ieeeSqrtSql: jest.fn(),
  isFiniteSql: jest.fn(),
  isPgIeeeEnabled: jest.fn(() => false),
  stripNaNSql: jest.fn(),
}));
jest.mock('~/db/formulav2/formula-query-builder.helpers', () => ({
  isBooleanFormulaType: jest.fn(() => false),
  pgBooleanAsNumberSql: jest.fn(),
}));
jest.mock('~/helpers/convertUnits', () => ({ convertUnits: jest.fn() }));
jest.mock('~/helpers/formulaFnHelper', () => ({
  getWeekdayByText: jest.fn(),
  getWeekStartOffsetSunday: jest.fn(),
}));
jest.mock('~/helpers/ncError', () => ({ NcError: { badRequest: jest.fn() } }));
jest.mock('~/db/datetime-format', () => ({
  getDatetimeFormatHandler: jest.fn(),
  getDatetimeParseHandler: jest.fn(),
}));
jest.mock(
  '~/db/datetime-format/handlers/datetime-parse.pg.handler',
  () => ({ pgLenientTextInstant: jest.fn() }),
);
jest.mock(
  '~/db/datetime-format/handlers/datetime-format.general.handler',
  () => ({ sqlString: jest.fn() }),
);
jest.mock('~/db/functionMappings/workday', () => ({
  workdayFn: jest.fn(),
  workdayDiffFn: jest.fn(),
}));

import pg from './pg';

describe('pg LEFT/RIGHT formula mappings', () => {
  const db: any = knex({ client: 'pg' });

  afterAll(async () => {
    await db.destroy();
  });

  const sqlFor = async (name: string, source: unknown, count: unknown) => {
    const values = [source, count];
    let i = 0;
    const { builder } = await (pg as any)[name]({
      knex: db,
      // a field reference, not a literal, so pgIntArg takes its SQL path
      pt: { arguments: [{ type: 'Identifier' }, { type: 'Identifier' }] },
      fn: async () => ({ builder: db.raw('?', [values[i++]]) }),
    });
    return builder.toQuery() as string;
  };

  it.each(['LEFT', 'RIGHT'])(
    'clamps a negative %s count to 0, as on mysql/sqlite',
    async (name) => {
      // pg's left('abcdef', -2) is 'abcd' and right('abcdef', -2) is
      // 'cdef' (drop from the other end), so the count needs the clamp;
      // mysql/sqlite return '' for a negative count.
      const sql = await sqlFor(name, 'abcdef', -2);
      expect(sql).toContain(`${name}(`);
      expect(sql).toContain('CASE WHEN');
      expect(sql).toContain('< 0 THEN 0');
    },
  );

  it('leaves REPEAT unclamped (pg already returns empty text)', async () => {
    const sql = await sqlFor('REPEAT', 'ab', -1);
    expect(sql).toContain('REPEAT(');
    expect(sql).not.toContain('< 0 THEN 0');
  });
});
