import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  // Every sign-in is a session: its JWTs carry `session_id` as `sid`. Rows from
  // before it are web sessions and get an id on their next refresh.
  await knex.schema.alterTable(MetaTable.USER_REFRESH_TOKENS, (table) => {
    table.string('session_id', 32);
    // web | mobile | handoff (a pending mobile sign-in code)
    table.string('client', 16);
  });

  // Timeline group-by toggle per view column (mobile timeline grouping).
  await knex.schema.alterTable(MetaTable.TIMELINE_VIEW_COLUMNS, (table) => {
    table.boolean('group_by_enabled');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.USER_REFRESH_TOKENS, (table) => {
    table.dropColumn('session_id');
    table.dropColumn('client');
  });
  await knex.schema.alterTable(MetaTable.TIMELINE_VIEW_COLUMNS, (table) => {
    table.dropColumn('group_by_enabled');
  });
};

export { up, down };
