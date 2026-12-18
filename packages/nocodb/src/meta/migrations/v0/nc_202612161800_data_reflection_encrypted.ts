import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

// Existing rows stay plain until initDataSourceEncryption encrypts them at boot.
const up = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.DATA_REFLECTION, (table) => {
    table.boolean('is_encrypted').defaultTo(false);
  });
};

const down = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.DATA_REFLECTION, (table) => {
    table.dropColumn('is_encrypted');
  });
};

export { up, down };
