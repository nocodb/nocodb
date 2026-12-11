import type { Knex } from 'knex';

/**
 * Build the outer-pivot selectors for the consolidated bulk-aggregate path.
 *
 * The caller's bucket alias must never be rendered as a SQL identifier: knex's
 * `??` writes identifiers into the SQL text literally, so a `?` in the alias
 * becomes a live placeholder that steals a later binding, and a `"` closes the
 * identifier and injects SQL (the per-bucket path avoids this the same way).
 * Each bucket is selected under a generated safe identifier instead, and
 * `callerAliasBySafe` restores the caller's alias on read-back. The caller
 * alias stays only a `?`-bound comparison value — what the inner query tagged
 * `__nc_bucket__` with — because a bound value is not an injection vector.
 */
export const buildConsolidatedPivotSelectors = (
  knex: Knex,
  buckets: ReadonlyArray<{ alias: string }>,
  emptyAggs: string,
): { selectors: Knex.Raw[]; callerAliasBySafe: Map<string, string> } => {
  const callerAliasBySafe = new Map<string, string>();
  const selectors = buckets.map((b, index) => {
    const safeAlias = `nc_bulk_agg_${index}`;
    callerAliasBySafe.set(safeAlias, b.alias);
    return knex.raw(`COALESCE(MAX(CASE WHEN ?? = ? THEN ?? END), ?) as ??`, [
      '__nc_bucket__',
      b.alias,
      '__nc_aggs__',
      emptyAggs,
      safeAlias,
    ]);
  });
  return { selectors, callerAliasBySafe };
};
