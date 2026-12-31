import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  await knex.schema.createTable(MetaTable.NOTION_IMPORTS, (table) => {
    table.string('id', 20).primary();
    table.string('fk_workspace_id', 20);
    // Null until the import starts: a scan creates no base.
    table.string('base_id', 20);
    // Who started it. Nobody else can see or continue it.
    table.string('fk_user_id', 20);
    table.string('fk_integration_id', 20);
    // The connection was made for this import, so it is deleted with it.
    table.boolean('owns_integration').defaultTo(false);

    // Changes with every start. A job writes only while it holds the current
    // one, so an old job cannot write over its successor.
    table.string('attempt', 20);

    table.string('status', 20);
    table.text('options');
    // MySQL's TEXT holds 64 KB, which a large workspace outgrows.
    table.text('progress', 'longtext');
    table.text('scan', 'longtext');
    // What was agreed to when the import started.
    table.text('plan', 'longtext');
    // How far the import got, to continue from there.
    table.text('state', 'longtext');
    // Opens the import's data. Itself encrypted.
    table.text('data_key');
    table.boolean('stop_requested').defaultTo(false);

    table.timestamp('expires_at');
    table.timestamps(true, true);

    table.index(
      ['fk_workspace_id', 'fk_user_id'],
      'nc_notion_imports_owner_idx',
    );
    table.index(['base_id'], 'nc_notion_imports_base_idx');
    table.index(['expires_at'], 'nc_notion_imports_expiry_idx');
  });

  await knex.schema.createTable(MetaTable.NOTION_IMPORT_DATA, (table) => {
    table.string('id', 20).primary();
    table.string('fk_workspace_id', 20);
    table.string('fk_import_id', 20);
    // rows: a page of a Notion database. issues: lines of the import's log.
    table.string('kind', 20);
    // The Notion database, for rows.
    table.string('source_id', 40);
    table.integer('seq');
    // How many rows or issues the payload holds.
    table.integer('items');
    // Compressed and encrypted.
    table.text('payload', 'longtext');
    table.timestamps(true, true);

    // Of two jobs that both think the import is theirs, one fails.
    table.unique(['fk_import_id', 'kind', 'source_id', 'seq'], {
      indexName: 'nc_notion_import_data_import_idx',
    });
    table.index(['fk_workspace_id'], 'nc_notion_import_data_workspace_idx');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.dropTable(MetaTable.NOTION_IMPORT_DATA);
  await knex.schema.dropTable(MetaTable.NOTION_IMPORTS);
};

export { up, down };
