import dayjs from 'dayjs';
import { knex } from 'knex';
import { NcApiVersion, UITypes } from 'nocodb-sdk';
import { BaseModelSqlv2 } from '~/db/BaseModelSqlv2';
import Model from '~/models/Model';

// BaseModelSqlv2 pulls in the whole app through Noco
jest.mock('~/Noco', () => ({ __esModule: true, default: {} }));
// These load ESM-only packages, which jest cannot parse here
jest.mock('nanoid', () => ({ customAlphabet: () => () => 'id' }));
jest.mock('~/utils/ssrf', () => ({}));
jest.mock('minio', () => ({}));
// Needs the separately built integrations package
jest.mock('~/models/Integration', () => ({ __esModule: true, default: {} }));

const context = {
  workspace_id: 'ws',
  base_id: 'base',
  api_version: NcApiVersion.V2,
} as any;

const column = {
  id: 'cl_shipped',
  title: 'Shipped',
  column_name: 'shipped',
  uidt: UITypes.DateTime,
  meta: { date_format: 'DD/MM/YYYY', time_format: 'HH:mm' },
} as any;

const REFUSED = 'ERR_INVALID_VALUE_FOR_FIELD';

// an offset-less ISO value is read in the server's timezone
const stored = (value: string) =>
  dayjs(value).utc().format('YYYY-MM-DD HH:mm:ss.SSSZ');

const setup = (client: 'sqlite3' | 'pg') => {
  const dbDriver: any = knex({ client, useNullAsDefault: true });
  dbDriver.clientType = () => client;
  const model = new Model({
    id: 'md',
    title: 'T',
    table_name: 't',
    fk_workspace_id: context.workspace_id,
    base_id: context.base_id,
  } as any);
  model.columns = [column];
  return new BaseModelSqlv2({ dbDriver, model, context } as any);
};

const outcome = async (write: () => Promise<any>) => {
  try {
    return await write();
  } catch (e) {
    return e.error ?? e;
  }
};

const insert = (baseModel: any, value: unknown) =>
  outcome(async () => {
    const row = await baseModel.handleValidateBulkInsert({ Shipped: value }, [
      column,
    ]);
    await baseModel.prepareNocoData(row, true);
    return row.shipped;
  });

const update = (baseModel: any, value: unknown) =>
  outcome(async () => {
    const row = await baseModel.model.mapAliasToColumn(
      { Shipped: value },
      baseModel.clientMeta,
      baseModel.dbDriver,
      [column],
    );
    await baseModel.prepareNocoData(row, false);
    return row.shipped;
  });

describe('DateTime values written through the v1/v2 API', () => {
  const expected: [unknown, unknown][] = [
    ['31/12/2026', REFUSED],
    ['05/12/2026', REFUSED],
    ['31/12/2026 14:30', REFUSED],
    ['2026-12-31', stored('2026-12-31')],
    ['2026-12-31 14:30:00+00:00', '2026-12-31 14:30:00.000+00:00'],
    ['', ''],
    [null, null],
  ];

  it.each([
    ['insert', insert],
    ['update', update],
  ])(
    '%s on SQLite refuses day-first text and keeps readable or empty values',
    async (_name, write) => {
      const baseModel = setup('sqlite3');
      const actual = [];
      for (const [value] of expected) {
        actual.push([value, await write(baseModel, value)]);
      }
      expect(actual).toEqual(expected);
    },
  );

  it.each([
    ['insert', insert],
    ['update', update],
  ])(
    '%s on Postgres leaves text dayjs cannot read to the database',
    async (_name, write) => {
      const baseModel = setup('pg');
      expect(await write(baseModel, 'now')).toBe('now');
      expect(await write(baseModel, '20261231T143000Z')).toBe(
        '20261231T143000Z',
      );
    },
  );
});
