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
  id: 'cl_dec',
  title: 'Dec',
  column_name: 'dec',
  uidt: UITypes.Decimal,
} as any;

const REFUSED = 'ERR_INVALID_VALUE_FOR_FIELD';

const setup = () => {
  const dbDriver: any = knex({ client: 'sqlite3', useNullAsDefault: true });
  dbDriver.clientType = () => 'sqlite3';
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

// prepareNocoData takes rows keyed by column_name
const write = (baseModel: any, value: unknown, extra?: any) =>
  outcome(async () => {
    const row = { dec: value };
    await baseModel.prepareNocoData(row, true, undefined, undefined, {
      skipXssSignal: true,
      ...extra,
    });
    return row.dec;
  });

describe('Decimal values written through the v1/v2 API', () => {
  it('refuses non-numeric text and keeps valid or empty values', async () => {
    const baseModel = setup();
    const expected: [unknown, unknown][] = [
      ['abc', REFUSED],
      ['12abc', REFUSED],
      ['1,5', REFUSED],
      ['1.5.5', REFUSED],
      [true, REFUSED],
      // valid values are kept verbatim, precision included
      ['1.5', '1.5'],
      ['1e3', '1e3'],
      ['7.25', '7.25'],
      [1.5, 1.5],
      ['', null],
      // whitespace-only text is null, matching the v3 Decimal handler
      ['   ', null],
      [null, null],
    ];
    const actual = [];
    for (const [value] of expected) {
      actual.push([value, await write(baseModel, value)]);
    }
    expect(actual).toEqual(expected);
  });

  it('keeps bad text stored before the check on trusted internal copies', async () => {
    const baseModel = setup();
    // Duplicating a table re-inserts stored rows with skipPermissionCheck;
    // a Decimal column holding pre-fix bad text must not fail the copy.
    expect(
      await write(baseModel, 'abc', { skipPermissionCheck: true }),
    ).toBe('abc');
  });
});
