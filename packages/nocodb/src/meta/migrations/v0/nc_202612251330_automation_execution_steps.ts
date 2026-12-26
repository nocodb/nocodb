import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

// Version-2 runs keep their graph once per distinct graph and one row per step.
// nc_automation_executions is in the prod logical-replication publication with
// an explicit column list: mirror the new columns on the replica.
const RUN_COLUMNS = [
  'version',
  'fk_snapshot_id',
  'trigger_data',
  'error_code',
  'error_message',
  'skip_reason',
  'skipped_count',
  'meta',
];

const up = async (knex: Knex) => {
  await knex.schema.createTable(MetaTable.AUTOMATION_SNAPSHOTS, (table) => {
    table.string('id', 20).primary();
    table.string('fk_workspace_id', 20);
    table.string('base_id', 20);
    table.string('fk_workflow_id', 20).notNullable();
    table.string('hash', 64).notNullable();
    table.text('workflow_data', 'longtext');
    table.timestamps(true, true);
    // Copied bases keep workflow ids, so a snapshot is per base.
    table.unique(['base_id', 'fk_workflow_id', 'hash'], {
      indexName: 'nc_automation_snapshots_wf_hash_uniq',
    });
  });

  await knex.schema.createTable(MetaTable.AUTOMATION_STEPS, (table) => {
    table.string('id', 32).primary();
    table.string('fk_workspace_id', 20);
    table.string('base_id', 20);
    table.string('fk_execution_id', 20).notNullable();
    // The run's created_at in epoch ms; ops can range-partition pg by it later.
    table.bigInteger('run_created_at').notNullable();
    // Run-wide and increasing: a step takes a new one each time it is written.
    table.integer('seq').notNullable();
    table.string('node_id', 255);
    // The loop step whose iteration holds this step; null at the top level.
    table.string('parent_id', 32);
    table.integer('iteration');
    // The engine's address: `loopNodeId:index` per loop level joined by '/',
    // hashed when longer. 191 fits MySQL's utf8mb4 index key limit.
    table.string('loop_path', 191);
    table.string('status', 20);
    // Epoch ms, as the result's own startTime/endTime.
    table.bigInteger('started_at');
    table.bigInteger('ended_at');
    table.integer('data_version').notNullable().defaultTo(1);
    table.text('data', 'longtext');
    // For payloads kept outside the table; not written yet.
    table.string('data_ref', 255);
    table.timestamps(true, true);
    // A run's steps by seq: the stream, its backlog and deletes.
    table.unique(['fk_execution_id', 'run_created_at', 'seq'], {
      indexName: 'nc_automation_steps_exec_seq_uniq',
    });
    // A resume reads the top level and the run's current iterations.
    table.index(
      ['fk_execution_id', 'run_created_at', 'loop_path'],
      'nc_automation_steps_exec_path_idx',
    );
    // Paging: the top level, a loop's steps, one iteration's steps.
    table.index(
      ['fk_execution_id', 'parent_id', 'iteration', 'seq'],
      'nc_automation_steps_exec_parent_idx',
    );
    table.index(['base_id'], 'nc_automation_steps_base_idx');
  });

  await knex.schema.alterTable(MetaTable.AUTOMATION_EXECUTIONS, (table) => {
    // Storage format; NULL is 1 (graph and state as JSON on the row).
    table.integer('version');
    table.string('fk_snapshot_id', 20);
    table.text('trigger_data', 'longtext');
    table.string('error_code', 64);
    table.text('error_message');
    table.string('skip_reason', 64);
    table.integer('skipped_count');
    table.text('meta', 'longtext');
  });

  // The published graph's snapshot, so its runs never hash it.
  await knex.schema.alterTable(MetaTable.AUTOMATIONS, (table) => {
    table.string('fk_snapshot_id', 20);
  });
};

const down = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.AUTOMATION_EXECUTIONS, (table) => {
    for (const column of RUN_COLUMNS) table.dropColumn(column);
  });
  await knex.schema.alterTable(MetaTable.AUTOMATIONS, (table) => {
    table.dropColumn('fk_snapshot_id');
  });
  await knex.schema.dropTable(MetaTable.AUTOMATION_STEPS);
  await knex.schema.dropTable(MetaTable.AUTOMATION_SNAPSHOTS);
};

export { up, down };
