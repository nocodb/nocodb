import { Logger } from '@nestjs/common';
import { customAlphabet } from 'nanoid';
import type { Knex } from 'knex';
import Noco from '~/Noco';
import { MetaTable } from '~/utils/globals';

const logger = new Logger('basePrefix');

const randomPrefixId = customAlphabet(
  '1234567890abcdefghijklmnopqrstuvwxyz_',
  4,
);

const MAX_ATTEMPTS = 10;

// Where each dialect lists the current schema's tables. `!` escapes the prefix's `_` in LIKE.
const TABLE_LIST_QUERIES: Record<string, string> = {
  pg: `SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name LIKE ? ESCAPE '!'`,
  mysql: `SELECT 1 FROM information_schema.tables WHERE table_schema = database() AND table_name LIKE ? ESCAPE '!' LIMIT 1`,
  mysql2: `SELECT 1 FROM information_schema.tables WHERE table_schema = database() AND table_name LIKE ? ESCAPE '!' LIMIT 1`,
  mssql: `SELECT TOP 1 1 AS found FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME LIKE ? ESCAPE '!'`,
  sqlite3: `SELECT 1 FROM sqlite_master WHERE type = 'table' AND name LIKE ? ESCAPE '!' LIMIT 1`,
  'better-sqlite3': `SELECT 1 FROM sqlite_master WHERE type = 'table' AND name LIKE ? ESCAPE '!' LIMIT 1`,
  oracledb: `SELECT 1 FROM USER_TABLES WHERE TABLE_NAME LIKE ? ESCAPE '!' AND ROWNUM = 1`,
};

function rowsOf(result: any): unknown[] {
  if (Array.isArray(result)) {
    // mysql returns [rows, fields]
    return Array.isArray(result[0]) ? result[0] : result;
  }
  return result?.rows ?? [];
}

export async function isPrefixInUse(dataKnex: Knex, prefix: string) {
  const usedByBase = await Noco.ncMeta
    .knex(MetaTable.PROJECT)
    .where('prefix', prefix)
    .first('id');
  if (usedByBase) return true;

  const query = TABLE_LIST_QUERIES[dataKnex.client?.config?.client];
  if (!query) return false;

  try {
    const result = await dataKnex.raw(query, [
      `${prefix.replace(/_/g, '!_')}%`,
    ]);
    return rowsOf(result).length > 0;
  } catch (e) {
    // The check only avoids a collision; it never blocks creating the base.
    logger.warn(`Table prefix check failed: ${e.message}`);
    return false;
  }
}

/**
 * A `nc_xxxx__` table prefix for a base whose tables share the data DB with other bases.
 * Four random characters repeat often enough on a long-lived or test data DB that a new
 * base's first table can already exist, so a prefix in use by a base or a table is redrawn.
 */
export async function pickBasePrefix(
  dataKnex: Knex,
  draw: () => string = randomPrefixId,
): Promise<string> {
  let prefix = '';

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    prefix = `nc_${draw()}__`;
    if (!(await isPrefixInUse(dataKnex, prefix))) return prefix;
  }

  logger.warn(`No unused table prefix after ${MAX_ATTEMPTS} attempts`);
  return prefix;
}
