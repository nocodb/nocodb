import { existsSync } from 'fs';
import knex from 'knex';
import { NcError } from './NcError';
import { decryptText, ENCRYPTED_PREFIX, encryptText } from './crypto';

// Literal names: the EE meta tables this tool re-encrypts.
const MetaTable = {
  SOURCES: 'nc_sources_v2',
  INTEGRATIONS: 'nc_integrations_v2',
  SYNC_SOURCE: 'nc_sync_source_v2',
  PLUGIN: 'nc_plugins_v2',
  USERS: 'nc_users_v2',
  DATA_REFLECTION: 'nc_data_reflection',
  VAULTS: 'nc_vaults',
  INTEGRATION_USER_CONFIGS: 'nc_integration_user_configs',
  INTEGRATION_ENV_CONFIGS: 'nc_integration_env_configs',
  BASE_VARIABLES: 'nc_base_variables',
  BASE_VARIABLE_ENV_VALUES: 'nc_base_variable_env_values',
  FACTORY_MACHINES: 'nc_factory_machines',
  DB_SERVERS: 'nc_db_servers',
  MCP_CONNECTORS: 'nc_mcp_connectors',
  MCP_CONNECTIONS: 'nc_mcp_connections',
  NOTION_IMPORTS: 'nc_notion_imports',
} as const;

/** Every column encrypted with NC_CONNECTION_ENCRYPT_KEY. */
export const SECRET_COLUMNS: { table: string; column: string }[] = [
  { table: MetaTable.SOURCES, column: 'config' },
  { table: MetaTable.INTEGRATIONS, column: 'config' },
  { table: MetaTable.SYNC_SOURCE, column: 'details' },
  { table: MetaTable.PLUGIN, column: 'input' },
  { table: MetaTable.USERS, column: 'totp_secret' },
  { table: MetaTable.DATA_REFLECTION, column: 'password' },
  { table: MetaTable.VAULTS, column: 'config' },
  { table: MetaTable.INTEGRATION_USER_CONFIGS, column: 'config' },
  { table: MetaTable.INTEGRATION_ENV_CONFIGS, column: 'config' },
  { table: MetaTable.BASE_VARIABLES, column: 'value' },
  { table: MetaTable.BASE_VARIABLES, column: 'default_value' },
  { table: MetaTable.BASE_VARIABLE_ENV_VALUES, column: 'value' },
  { table: MetaTable.FACTORY_MACHINES, column: 'env' },
  { table: MetaTable.DB_SERVERS, column: 'config' },
  { table: MetaTable.MCP_CONNECTORS, column: 'oauth_client_secret' },
  { table: MetaTable.MCP_CONNECTIONS, column: 'credentials' },
  { table: MetaTable.NOTION_IMPORTS, column: 'data_key' },
];

export interface SecretRow {
  table: string;
  column: string;
  id: string;
  base_id?: string;
}

export interface SecretUpdate extends SecretRow {
  previous: string;
  text: string;
}

export interface ColumnReport {
  table: string;
  column: string;
  missing: boolean;
  toRotate: number;
  alreadyRotated: number;
  unreadable: number;
}

/** The driver's error code only: driver messages can carry bound values. */
const errorCode = (e: any) => (e?.code ? ` (${e.code})` : '');

export class SecretManager {
  private knex: any;
  private ownsKnex: boolean;

  constructor(
    private prevSecret: string,
    private newSecret: string,
    private config: any,
    private batchSize = 500,
  ) {
    const { knex: given, ...db } = this.config.meta.db;
    if (!given && db.lakebase) {
      // The OAuth mint lives in NocoDB; this tool takes a plain login.
      throw new NcError(
        'NC_DB uses Databricks Lakebase OAuth. Run this tool with a Postgres URL whose password is a database credential generated in Databricks (valid for an hour)',
      );
    }
    this.ownsKnex = !given;
    this.knex = given || knex({ ...db, useNullAsDefault: true });
  }

  // A knex schema builder runs every check queued on it: take a new one each time.
  private schema() {
    return this.knex.schema;
  }

  async validateConfig() {
    if (this.config.meta.db.client === 'sqlite3') {
      if (!existsSync(this.config.meta.db.connection.filename)) {
        throw new NcError(
          'SQLite database file not found at path: ' +
            this.config.meta.db.connection.filename,
        );
      }
    }

    try {
      await this.knex.raw('select 1');
    } catch (e) {
      throw new NcError(
        `Can't connect to the database${errorCode(
          e,
        )}. Please verify your database settings and ensure the database is reachable.`,
      );
    }
  }

  async validateAndExtract() {
    if (!(await this.schema().hasTable(MetaTable.SOURCES))) {
      throw new NcError('Sources table not found');
    }

    if (!(await this.schema().hasTable(MetaTable.INTEGRATIONS))) {
      throw new NcError('Integrations table not found');
    }

    if (
      !(await this.schema().hasColumn(MetaTable.SOURCES, 'is_encrypted')) ||
      !(await this.schema().hasColumn(MetaTable.INTEGRATIONS, 'is_encrypted'))
    ) {
      throw new NcError(
        'Looks like you are using an older version of NocoDB. Please upgrade to the latest version and try again.',
      );
    }

    const updates: SecretUpdate[] = [];
    const unreadable: SecretRow[] = [];
    const report: ColumnReport[] = [];

    for (const { table, column } of SECRET_COLUMNS) {
      const entry: ColumnReport = {
        table,
        column,
        missing: false,
        toRotate: 0,
        alreadyRotated: 0,
        unreadable: 0,
      };
      report.push(entry);

      if (
        !(await this.schema().hasTable(table)) ||
        !(await this.schema().hasColumn(table, column))
      ) {
        entry.missing = true;
        continue;
      }

      const withBaseId = await this.schema().hasColumn(table, 'base_id');
      const columns = ['id', column, ...(withBaseId ? ['base_id'] : [])];

      let lastId: string | undefined;
      for (;;) {
        let rows: any[];
        try {
          const query = this.knex(table)
            .select(columns)
            .where(column, 'like', `${ENCRYPTED_PREFIX}%`)
            .orderBy('id')
            .limit(this.batchSize);
          if (lastId !== undefined) query.where('id', '>', lastId);
          rows = await query;
        } catch (e) {
          throw new NcError(`Can't read ${table}.${column}${errorCode(e)}`);
        }

        for (const row of rows) {
          const secretRow = { table, column, id: row.id, base_id: row.base_id };
          const text = decryptText(row[column], this.prevSecret);

          if (text !== null) {
            updates.push({ ...secretRow, previous: row[column], text });
            entry.toRotate++;
          } else if (decryptText(row[column], this.newSecret) !== null) {
            // An earlier run, perhaps of a version that covered fewer columns.
            entry.alreadyRotated++;
          } else {
            unreadable.push(secretRow);
            entry.unreadable++;
          }
        }

        if (rows.length < this.batchSize) break;
        lastId = rows[rows.length - 1].id;
      }
    }

    const alreadyRotated = report.reduce((n, r) => n + r.alreadyRotated, 0);
    if (!updates.length && !alreadyRotated) {
      throw new NcError('Invalid old secret or no encrypted secrets found');
    }

    return {
      updates,
      unreadable,
      report,
      missing: report.filter((r) => r.missing),
    };
  }

  async updateSecret(updates: SecretUpdate[]) {
    const transaction = await this.knex.transaction();

    try {
      for (const { table, column, id, base_id, previous, text } of updates) {
        let updated: number;
        try {
          updated = await transaction(table)
            .where({
              id,
              [column]: previous,
              ...(base_id ? { base_id } : {}),
            })
            .update({ [column]: encryptText(text, this.newSecret) });
        } catch (e) {
          throw new NcError(
            `Can't update ${table}.${column} (id ${id})${errorCode(
              e,
            )}. Nothing was updated.`,
          );
        }

        if (!updated) {
          throw new NcError(
            `${table}.${column} changed during the run (id ${id}). Nothing was updated. Stop NocoDB and try again.`,
          );
        }
      }

      await transaction.commit();
    } catch (e) {
      await transaction.rollback().catch(() => {});
      throw e;
    }
  }

  async close() {
    if (this.ownsKnex) await this.knex.destroy();
  }
}
