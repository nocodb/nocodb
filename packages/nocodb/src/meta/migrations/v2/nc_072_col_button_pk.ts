import type { Knex } from 'knex';
import { setPrimaryKey } from '~/utils/migrationUtils';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  await setPrimaryKey(knex, MetaTable.COL_BUTTON, ['id']);
};

const down = async (knex) => {
  await knex.schema.alterTable(MetaTable.COL_BUTTON, (table) => {
    table.dropPrimary(['id']);
  });
};

export { up, down };
