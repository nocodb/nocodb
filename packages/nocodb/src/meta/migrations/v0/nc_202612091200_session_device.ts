import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  // What the session list shows for a device, e.g. "Chrome on macOS".
  await knex.schema.alterTable(MetaTable.USER_REFRESH_TOKENS, (table) => {
    table.string('device', 255);
  });
};

const down = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.USER_REFRESH_TOKENS, (table) => {
    table.dropColumn('device');
  });
};

export { up, down };
