import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.USERS, (table) => {
    // JSON, a key per feature: { onboarding: { version, skipped, … } }. Kept
    // out of `meta` because that is sent to other members.
    table.text('internal_meta');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.USERS, (table) => {
    table.dropColumn('internal_meta');
  });
};

export { up, down };
