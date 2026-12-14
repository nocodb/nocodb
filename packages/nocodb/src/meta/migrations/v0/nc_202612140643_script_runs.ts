import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  await knex.schema.createTable(MetaTable.SCRIPT_RUNS, (table) => {
    // The run's `execution_id`, as its click and write audit rows carry it.
    table.string('id', 36).primary().notNullable();
    table.string('fk_workspace_id', 20);
    table.string('base_id', 20);
    table.string('fk_script_id', 20).notNullable();
    table.string('fk_column_id', 20);
    table.string('fk_model_id', 20);
    table.string('row_id', 255);
    table.string('triggered_by', 20);

    table.string('status', 20).notNullable();
    table.timestamp('started_at');
    table.timestamp('finished_at');
    table.string('error_code', 100);
    table.text('logs', 'longtext');
    table.boolean('logs_truncated').defaultTo(false);

    table.timestamps(true, true);

    table.index(['base_id', 'fk_workspace_id'], 'nc_script_runs_context_idx');
    table.index(['fk_script_id', 'created_at'], 'nc_script_runs_script_idx');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.dropTable(MetaTable.SCRIPT_RUNS);
};

export { up, down };
