import type { MetaTable } from '~/utils/globals';
import type { Logger } from '@nestjs/common';
import type { Knex } from 'knex';

interface MigrationOptions {
  READ_BATCH_SIZE?: number;
  INSERT_BATCH_SIZE?: number;
  whereConditions?: (queryBuilder: Knex.QueryBuilder) => Knex.QueryBuilder;
  selectColumns?: string | string[];
  keyColumn?: string;
}

/**
 * Migrate table data in batches.
 *
 * Paged by key, not OFFSET: an unordered `offset/limit` walk can return rows in
 * a different order between batches, so some are never read and the migration
 * reports success having silently dropped them.
 */
export async function migrateTableInBatches(
  knex: Knex,
  sourceTable: keyof typeof MetaTable | string,
  targetTable: keyof typeof MetaTable | string,
  transformFn: (row: any) => any,
  logger: Logger,
  options: MigrationOptions = {},
) {
  const {
    READ_BATCH_SIZE = 1000,
    INSERT_BATCH_SIZE = 200,
    whereConditions,
    selectColumns = '*',
    keyColumn = 'id',
  } = options;

  let cursor: string | number | null = null;
  let migrated = 0;

  for (;;) {
    let query = knex.select(selectColumns).from(sourceTable as string);

    if (whereConditions) {
      query = whereConditions(query);
    }
    if (cursor !== null) {
      query = query.where(keyColumn, '>', cursor);
    }

    const rows = await query.orderBy(keyColumn, 'asc').limit(READ_BATCH_SIZE);

    if (!rows.length) break;

    const last = rows[rows.length - 1][keyColumn];
    if (last === undefined || last === null) {
      // Would otherwise re-read the same page forever.
      throw new Error(
        `migrateTableInBatches: "${keyColumn}" is not present on rows of ${sourceTable} — it must be selected to page on.`,
      );
    }
    cursor = last;

    const formattedRows = rows.map(transformFn);

    if (formattedRows.length > 0) {
      // Chunked by hand: batchInsert cannot carry an onConflict.
      for (let i = 0; i < formattedRows.length; i += INSERT_BATCH_SIZE) {
        await knex(targetTable as string)
          .insert(formattedRows.slice(i, i + INSERT_BATCH_SIZE))
          .onConflict()
          .ignore();
      }
      migrated += formattedRows.length;
      logger.log(
        `Inserted ${formattedRows.length} rows from ${sourceTable} to ${targetTable}`,
      );
    }

    if (rows.length < READ_BATCH_SIZE) break;
  }

  // The counters only report what was written, so an over-tight filter would
  // otherwise read as success.
  if (whereConditions) {
    const [{ count } = { count: 0 }] = await knex(sourceTable as string).count({
      count: '*',
    });
    const total = Number(count) || 0;
    if (total > migrated) {
      logger.warn(
        `${sourceTable}: ${
          total - migrated
        } of ${total} rows were excluded by the migration filter and not copied to ${targetTable}`,
      );
    }
  }

  logger.log(
    `Data migration from ${sourceTable} to ${targetTable} completed (${migrated} rows)`,
  );
}

const isMysqlClient = (knex: Knex) =>
  ['mysql', 'mysql2'].includes(knex.client.config.client);

// MySQL 8.0.30+ with sql_generate_invisible_primary_key=ON gives every table
// created without a primary key an invisible `my_row_id` key. It is hidden from
// information_schema unless show_gipk_in_create_table_and_information_schema is
// on, but still selectable by name.
export async function hasGeneratedInvisiblePrimaryKey(
  knex: Knex,
  table: string,
): Promise<boolean> {
  if (!isMysqlClient(knex)) return false;
  try {
    await knex.raw('SELECT ?? FROM ?? LIMIT 0', ['my_row_id', table]);
    return true;
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR') return false;
    throw e;
  }
}

async function hasPrimaryKey(knex: Knex, table: string): Promise<boolean> {
  const [rows] = await knex.raw(
    `SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_TYPE = 'PRIMARY KEY'`,
    [table],
  );
  return rows.length > 0;
}

/**
 * Add a primary key, optionally replacing the existing one.
 *
 * On MySQL this is a single ALTER: with sql_generate_invisible_primary_key=ON a
 * table may never be left without a primary key, so dropping one on its own
 * fails, and a generated `my_row_id` key must be dropped along with its column.
 * Other dialects keep the separate knex drop and add.
 */
export async function setPrimaryKey(
  knex: Knex,
  table: string,
  columns: string[],
  options: {
    // replace the existing primary key instead of adding to a keyless table
    replace?: boolean;
    // existing constraint name, for dialects that drop by name
    dropName?: string;
    constraintName?: string;
  } = {},
) {
  const { replace = false, dropName, constraintName } = options;

  if (!isMysqlClient(knex)) {
    if (replace) {
      await knex.schema.alterTable(table, (t) => {
        t.dropPrimary(dropName);
      });
    }
    await knex.schema.alterTable(table, (t) => {
      t.primary(columns, constraintName);
    });
    return;
  }

  const gipk = await hasGeneratedInvisiblePrimaryKey(knex, table);
  const clauses: string[] = [];
  const bindings: string[] = [table];

  if (gipk || (replace && (await hasPrimaryKey(knex, table)))) {
    clauses.push('DROP PRIMARY KEY');
  }
  if (gipk) {
    clauses.push('DROP COLUMN ??');
    bindings.push('my_row_id');
  }
  clauses.push(`ADD PRIMARY KEY (${columns.map(() => '??').join(', ')})`);
  bindings.push(...columns);

  await knex.raw(`ALTER TABLE ?? ${clauses.join(', ')}`, bindings);
}
