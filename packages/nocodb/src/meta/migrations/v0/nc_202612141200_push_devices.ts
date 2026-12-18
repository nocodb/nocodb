import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  // One row per app install; it lives only as long as its mobile session.
  await knex.schema.createTable(MetaTable.PUSH_DEVICES, (table) => {
    table.string('id', 20).primary();
    table.string('fk_user_id', 20);
    table.string('session_id', 64);
    table.string('platform', 16);
    table.string('environment', 16);
    // A device token, or on-prem a handle sealed by NocoDB Cloud (longer).
    table.text('token');
    // Identifies the phone: sha256 of the token, or of a handle's device id.
    table.string('token_hash', 64);
    table.string('app_version', 64);
    table.timestamps(true, true);
    table.unique(['token_hash'], { indexName: 'nc_push_devices_token_uq' });
    table.index(['fk_user_id'], 'nc_push_devices_user_idx');
  });

  // Cloud: a phone signed out of an installation. Handles sealed for that
  // (installation, device) before `not_before` are refused.
  await knex.schema.createTable(MetaTable.PUSH_HANDLE_REVOCATIONS, (table) => {
    table.string('installation_id', 64);
    table.string('device_id', 32);
    table.bigInteger('not_before');
    table.primary(['installation_id', 'device_id']);
    table.index(['not_before'], 'nc_push_handle_rev_nb_idx');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.dropTable(MetaTable.PUSH_HANDLE_REVOCATIONS);
  await knex.schema.dropTable(MetaTable.PUSH_DEVICES);
};

export { up, down };
