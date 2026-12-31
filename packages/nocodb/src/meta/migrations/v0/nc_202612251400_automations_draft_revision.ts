import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

// Bumped on every draft write, so a V3 write sent with a stale if_revision gets 409.
const up = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.AUTOMATIONS, (table) => {
    table.integer('draft_revision').notNullable().defaultTo(1);
  });
};

const down = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.AUTOMATIONS, (table) => {
    table.dropColumn('draft_revision');
  });
};

export { up, down };
