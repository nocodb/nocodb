import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.COL_SELECT_OPTIONS, (table) => {
    table.text('description');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.COL_SELECT_OPTIONS, (table) => {
    table.dropColumn('description');
  });
};

export { up, down };
