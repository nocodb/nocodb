import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  await knex.schema.createTable(MetaTable.IDEMPOTENCY_KEYS, (table) => {
    table.string('id', 20).primary();
    table.string('fk_workspace_id', 20);
    table.string('base_id', 20).notNullable();
    table.string('fk_user_id', 20).notNullable();
    table.string('key', 255).notNullable();
    table.string('request_hash', 64).notNullable();
    table.string('status', 20).notNullable();
    table.integer('response_status');
    table.text('response', 'mediumtext');
    table.timestamp('expires_at').notNullable();
    table.timestamps(true, true);
    table.unique(['base_id', 'fk_user_id', 'key'], {
      indexName: 'nc_idem_scope_key_uq',
    });
    table.index('expires_at', 'nc_idem_expires_idx');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.dropTable(MetaTable.IDEMPOTENCY_KEYS);
};

export { up, down };
