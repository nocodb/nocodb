import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

const up = async (knex: Knex) => {
  // One row per user and base: what they opened last there (a view, workflow, script…).
  await knex.schema.createTable(MetaTable.USER_RECENT_VIEWS, (table) => {
    table.string('id', 20).primary();
    table.string('fk_user_id', 20);
    table.string('fk_workspace_id', 20);
    table.string('base_id', 20);
    table.string('resource_type', 20);
    table.string('resource_id', 20);
    // A view's table, or an interface page's interface.
    table.string('fk_parent_id', 20);
    table.timestamp('viewed_at');
    table.timestamps(true, true);
    table.unique(['fk_user_id', 'base_id'], {
      indexName: 'nc_user_recent_views_user_base_uq',
    });
    table.index(['base_id'], 'nc_user_recent_views_base_idx');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.dropTable(MetaTable.USER_RECENT_VIEWS);
};

export { up, down };
