import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

// MySQL's TEXT holds 64 KB, which a run's state or a large workflow outgrows.
// Other databases' text has no such limit.
const LONG_TEXT_COLUMNS: Record<string, string[]> = {
  [MetaTable.AUTOMATION_EXECUTIONS]: ['workflow_data', 'execution_data'],
  [MetaTable.AUTOMATIONS]: [
    'nodes',
    'edges',
    'draft',
    'meta',
    'config',
    'script',
  ],
};

// Times now compared in the stored form. SQLite compares them as text, so
// rows written earlier as ISO ('…T…Z') would sort after same-day cutoffs.
const TIME_COLUMNS: Record<string, string[]> = {
  [MetaTable.TRASH]: ['deleted_at', 'cleanup_due_at'],
  [MetaTable.AUTOMATION_EXECUTIONS]: [
    'started_at',
    'finished_at',
    'resume_at',
    'heartbeat_at',
    'created_at',
    'updated_at',
  ],
  [MetaTable.AUTOMATIONS]: ['updated_at', 'draft_reminder_sent_at'],
  [MetaTable.SNAPSHOT_SCHEDULE]: ['next_run_at', 'last_run_at'],
  [MetaTable.MANAGED_APPS]: ['first_published_at', 'last_release_at'],
};

const BATCH = 1000;

const client = (knex: Knex) => String(knex.client.config.client);

// Same text as ncMeta.formatDateTime on SQLite: 'YYYY-MM-DD HH:mm:ss.SSS+00:00'.
async function storeSqliteIsoTimes(knex: Knex) {
  for (const [table, columns] of Object.entries(TIME_COLUMNS)) {
    if (!(await knex.schema.hasTable(table))) continue;
    for (const column of columns) {
      if (!(await knex.schema.hasColumn(table, column))) continue;
      const stored = knex.raw(`strftime('%Y-%m-%d %H:%M:%f', ??) || '+00:00'`, [
        column,
      ]);
      for (;;) {
        const ids = knex(table)
          .select('id')
          .where(column, 'like', '____-__-__T%')
          .whereRaw(`strftime('%Y-%m-%d %H:%M:%f', ??) is not null`, [column])
          .limit(BATCH);
        const updated = await knex(table)
          .whereIn('id', ids)
          .update({ [column]: stored });
        if (!updated) break;
      }
    }
  }
}

const up = async (knex: Knex) => {
  if (client(knex).includes('sqlite')) return storeSqliteIsoTimes(knex);
  if (!client(knex).includes('mysql')) return;
  for (const [table, columns] of Object.entries(LONG_TEXT_COLUMNS)) {
    await knex.schema.alterTable(table, (t) => {
      for (const column of columns) t.text(column, 'longtext').alter();
    });
  }
};

const down = async (knex: Knex) => {
  if (!client(knex).includes('mysql')) return;
  for (const [table, columns] of Object.entries(LONG_TEXT_COLUMNS)) {
    await knex.schema.alterTable(table, (t) => {
      for (const column of columns) t.text(column).alter();
    });
  }
};

export { up, down };
