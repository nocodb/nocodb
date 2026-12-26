import type { Knex } from 'knex';
import { MetaTable } from '~/utils/globals';

/** Ids carry no FK: a label outlives the account it is about. */
const up = async (knex: Knex) => {
  await knex.schema.createTable(MetaTable.ABUSE_LABELS, (table) => {
    table.string('id', 20).primary();

    table.string('actor_type', 20).notNullable();
    // A user id or an IP address.
    table.string('actor_id', 64).notNullable();
    table.string('label', 50).notNullable();
    table.string('rule_version', 20).notNullable();
    table.text('evidence');
    table.string('mode', 20).notNullable();
    table.string('action_taken', 50).notNullable();
    // What enforcement blocked and suspended, as JSON.
    table.text('actions');
    table.timestamp('reminded_at', { useTz: true }).nullable();
    table.timestamp('undone_at', { useTz: true }).nullable();

    table.string('reviewer', 64);
    // Explicit: MySQL 5.7 defaults a plain timestamp to NOT NULL.
    table.timestamp('reviewed_at', { useTz: true }).nullable();
    table.string('review_outcome', 20);

    table.timestamps(true, true);

    table.index(['actor_id', 'created_at'], 'nc_abuse_labels_actor_idx');
    table.index(['label', 'created_at'], 'nc_abuse_labels_label_idx');
    table.index(['created_at'], 'nc_abuse_labels_created_idx');
  });

  // Every other index of this small, recent table starts at a base or team.
  await knex.schema.alterTable(MetaTable.APP_TEAM_MEMBERS, (table) => {
    table.index(['fk_workspace_id'], 'nc_app_team_members_workspace_idx');
  });
};

const down = async (knex: Knex) => {
  await knex.schema.alterTable(MetaTable.APP_TEAM_MEMBERS, (table) => {
    table.dropIndex(['fk_workspace_id'], 'nc_app_team_members_workspace_idx');
  });
  await knex.schema.dropTableIfExists(MetaTable.ABUSE_LABELS);
};

export { up, down };
