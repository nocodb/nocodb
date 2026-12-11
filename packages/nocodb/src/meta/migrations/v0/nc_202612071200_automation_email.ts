import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  await knex.schema.createTable(MetaTable.AUTOMATION_EMAIL_SENDS, (table) => {
    table.string('id', 20).primary();
    table.string('fk_workspace_id', 20);
    table.string('base_id', 20);
    table.string('source_type', 20);
    table.string('source_id', 20);
    table.string('fk_user_id', 20);
    table.boolean('is_test').defaultTo(false);
    table.string('subject', 255);
    table.integer('recipient_count');
    table.integer('sent_count');
    table.text('message_ids');
    table.timestamps(true, true);
    table.index(['fk_workspace_id', 'created_at'], 'nc_ae_sends_ws_idx');
    // For the retention job.
    table.index('created_at', 'nc_ae_sends_created_idx');
  });

  await knex.schema.createTable(
    MetaTable.AUTOMATION_EMAIL_UNSUBSCRIBES,
    (table) => {
      table.string('base_id', 20);
      table.string('email', 255);
      table.string('fk_workspace_id', 20);
      table.timestamps(true, true);
      table.primary(['base_id', 'email']);
    },
  );

  await knex.schema.alterTable(MetaTable.AUTOMATION_EXECUTIONS, (table) => {
    table.boolean('is_test').defaultTo(false);
  });
};

const down = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.AUTOMATION_EXECUTIONS, (table) => {
    table.dropColumn('is_test');
  });
  await knex.schema.dropTable(MetaTable.AUTOMATION_EMAIL_UNSUBSCRIBES);
  await knex.schema.dropTable(MetaTable.AUTOMATION_EMAIL_SENDS);
};

export { up, down };
