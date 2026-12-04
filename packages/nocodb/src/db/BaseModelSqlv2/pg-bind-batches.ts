import type { Knex } from 'knex';

// A pg statement carries at most 65535 bind parameters (the count is an int16).
export const PG_MAX_BINDINGS = 65535;

const isKnexSql = (v: unknown): v is Knex.Raw =>
  !!v && typeof v === 'object' && typeof (v as Knex.Raw).toSQL === 'function';

// Bindings one row adds to a multi-row insert; a missing or undefined key becomes DEFAULT.
function rowBindings(row: Record<string, unknown>) {
  let n = 0;
  for (const v of Object.values(row)) {
    if (v === undefined) continue;
    n += isKnexSql(v) ? v.toSQL().bindings.length : 1;
  }
  return n;
}

// Up to `maxRows` rows per batch, fewer when a wide table would pass the binding cap.
export function pgBindBatches<T extends Record<string, unknown>>(
  rows: T[],
  maxRows: number,
  maxBindings = PG_MAX_BINDINGS,
): T[][] {
  const batches: T[][] = [];
  let batch: T[] = [];
  let bindings = 0;
  for (const row of rows) {
    const n = rowBindings(row);
    if (
      batch.length &&
      (batch.length >= maxRows || bindings + n > maxBindings)
    ) {
      batches.push(batch);
      batch = [];
      bindings = 0;
    }
    batch.push(row);
    bindings += n;
  }
  if (batch.length) batches.push(batch);
  return batches;
}
