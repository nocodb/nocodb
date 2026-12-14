import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  await knex.schema.createTable(MetaTable.APP_REPOS, (table) => {
    table.string('id', 20).primary();

    table.string('fk_workspace_id', 20);
    table.string('base_id', 20);
    table.string('fk_app_id', 20);
    table.string('fk_integration_id', 20);

    // The host's own id: survives a rename, unlike full_name.
    table.string('provider_repo_id', 64);
    table.string('full_name', 255);
    table.string('branch', 255);
    table.boolean('is_private').defaultTo(false);

    table.string('status', 20);
    table.string('last_pushed_sha', 64);
    table.timestamp('last_pushed_at');
    table.text('last_error');

    table.text('meta');
    table.string('created_by', 20);

    table.timestamps(true, true);

    // One per app per base: environment instances keep their app ids.
    table.unique(['base_id', 'fk_app_id'], 'nc_app_repos_app_uidx');
    table.index(['fk_workspace_id', 'base_id'], 'nc_app_repos_base_idx');
    // GitHub push webhooks look the row up by repository alone.
    table.index(['provider_repo_id'], 'nc_app_repos_provider_repo_idx');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.dropTableIfExists(MetaTable.APP_REPOS);
};

export { up, down };
