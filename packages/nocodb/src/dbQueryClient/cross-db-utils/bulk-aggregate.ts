import { Logger } from '@nestjs/common';
import {
  AllAggregations,
  ClientType,
  extractFilterFromXwhere,
} from 'nocodb-sdk';
import type { FilterType } from 'nocodb-sdk';
import type { Knex } from 'knex';
import type { NcContext } from '~/interface/config';
import type { BulkAggregateCtx, DBQueryClient } from '~/dbQueryClient/types';
import { applyAggregation } from '~/dbQueryClient/cross-db-utils/applyAggregation';
import { buildConsolidatedPivotSelectors } from '~/dbQueryClient/cross-db-utils/bulk-aggregate-pivot';
import conditionV2 from '~/db/conditionV2';
import { getSearchFilters } from '~/db/search';
import { Filter, Model } from '~/models';
import { parseFilterArrJson } from '~/helpers/filterArrJsonHelper';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { resolveAggregateColumns } from '~/dbQueryClient/cross-db-utils/aggregate';
import {
  getDataQueryTimeout,
  NC_DISABLE_BULK_AGG_CONSOLIDATION,
} from '~/utils/nc-config';
import { NcError } from '~/helpers/ncError';
import { defaultGroupByLimitConfig } from '~/helpers/extractLimitAndOffset';

const defaultLogger = new Logger('bulkAggregate');

// JSON_BUILD_OBJECT takes 2 args per aggregate and PG caps function calls at
// 100 arguments — above this the consolidated path can't pack a bucket row.
const MAX_CONSOLIDATED_AGG_COLUMNS = 50;

/**
 * Outcome of the consolidation attempt, logged on every bulkAggregate call.
 *
 * The consolidated and legacy paths are observationally identical — same
 * response shape, same numbers — so nothing in a test or a production log can
 * otherwise tell which one ran, and the optimization could stop engaging
 * without anything going red. These strings are the signal: tests spy on
 * `Logger.prototype.debug` and assert the path, and `declined:<reason>` says
 * which guard sent a real workload back to the per-bucket path.
 */
export const BULK_AGG_CONSOLIDATION = {
  engaged: 'bulkAggregate consolidation engaged',
  declined: 'bulkAggregate consolidation declined',
  failed: 'bulkAggregate consolidation failed',
} as const;

export const BulkAggDecline = {
  Disabled: 'disabled',
  NotPg: 'non-pg',
  AggColumnCap: 'agg-column-cap',
  NoBuckets: 'no-buckets',
  NotAPartition: 'not-a-partition',
  MixedPartitionColumns: 'mixed-partition-columns',
  OverlappingBuckets: 'overlapping-buckets',
  UnslicableCondition: 'unslicable-condition',
  EmptyCondition: 'empty-condition',
  BackslashBinding: 'backslash-binding',
  NoAggExpressions: 'no-agg-expressions',
  EmptyResult: 'empty-result',
} as const;

export type BulkAggDeclineReason =
  (typeof BulkAggDecline)[keyof typeof BulkAggDecline];

// Ops the grid's group-by emits (nc-gui `buildNestedFilterArr`). Each pins a
// column to one bucket, so distinct tuples of them cannot share a row.
const PARTITIONING_OPS = new Set(['gb_eq', 'gb_null', 'checked', 'notchecked']);

// Bucket keys compare `gb_eq` values as JSON, but SQL compares them by column
// semantics: 10, '10', ' 10', '010' and '+10' all select the same numeric rows.
// Fold anything numeric to one canonical form so such buckets collide in
// `seenKeys` and decline. Over-folding only costs the optimization (text '1' and
// '1.0' fall back), never correctness; under-folding hands the shared rows to
// whichever bucket the CASE reaches first and silently zeroes the rest.
const canonicalEqKey = (value: unknown): string => {
  const raw = `${value ?? ''}`.trim();
  const num = Number(raw);
  return raw !== '' && Number.isFinite(num) ? `n:${num}` : `s:${raw}`;
};

// Each bucket appends a fully-filtered correlated subquery to one SELECT, so the
// query string grows with buckets × columns × filter-tree size. Tracks the client
// page size the way MAX_PUBLIC_BULK_ENTRIES does rather than hardcoding: raising
// NC_DB_QUERY_LIMIT_GROUP_BY_GROUP grows the batches useViewGroupBy sends, and
// `limitGroup` is floor-clamped only, so a fixed number would 400 real requests.
const MAX_BULK_AGGREGATE_BUCKETS = Math.max(
  500,
  defaultGroupByLimitConfig.limitGroup,
);

/**
 * Shared, dialect-agnostic bulk aggregation orchestration.
 *
 * For each entry in `bulkFilterList` it builds a fresh, fully-filtered `tQb`,
 * then generates the aggregate expressions PER filter-set (passing `baseQuery: tQb`) — so
 * median / attachment-size / std_dev honor each set's filters instead of
 * running over the whole table.
 *
 * The only per-dialect spot is `client.bulkAggregateRowSelector(...)`, which
 * packs the per-set row into a `{...}` JSON string the caller picks up via
 * `execAndParse({ bulkAggregate: true })`.
 */
export const bulkAggregate =
  (client: DBQueryClient, logger: Logger = defaultLogger) =>
  async (
    context: NcContext,
    ctx: BulkAggregateCtx,
  ): Promise<Record<string, Record<string, unknown>>> => {
    const { model, view, source, args, bulkFilterList } = ctx;

    // Enforced before the try below so it surfaces as a 400 the client can act on.
    if ((bulkFilterList?.length ?? 0) > MAX_BULK_AGGREGATE_BUCKETS) {
      NcError.get(context).badRequest(
        `Too many aggregation buckets requested (${bulkFilterList.length} > ${MAX_BULK_AGGREGATE_BUCKETS}). Reduce the group-by page size.`,
      );
    }

    // Validate every bucket's filterArrJson up-front, before the try below, so a
    // malformed filter surfaces as a 400 instead of being silently dropped
    // (which would run the aggregation unfiltered). Keyed by the bucket's unique alias for reuse in the loop.
    const parsedFilterArrJsonByAlias = new Map(
      (bulkFilterList ?? []).map((f): [string, Filter[] | undefined] => [
        f.alias,
        parseFilterArrJson(
          context,
          f.filterArrJson,
          `bulk-aggregate bucket "${f.alias}"`,
        ),
      ]),
    );

    if (!bulkFilterList?.length) {
      return {};
    }

    const knex = await NcConnectionMgrv2.get(source);
    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: knex,
      model,
      source,
    });

    const { where, aggregation } = baseModel._getListArgs(args);
    const searchFilters = await getSearchFilters(baseModel, args);

    // Loads the column map `resolveAggregateColumns` reads.
    const columns = await baseModel.model.getColumns();

    // Also outside the try: a result-key collision must reach the client as a 400.
    const aggregateColumns = await resolveAggregateColumns({
      baseModel,
      view,
      aggregation,
    });

    try {
      if (!aggregateColumns.length) {
        return {};
      }

      // execAndParse's `bulkAggregate` pass rewrites bare column-id keys to
      // field titles; a suffixed key (a field asked for more than one
      // aggregation) matches no column and is relabelled here instead.
      const suffixedLabels = new Map(
        aggregateColumns
          .filter((spec) => spec.displayKey)
          .map((spec) => [spec.resultKey, spec.displayKey]),
      );
      const relabel = <T>(buckets: T): T => {
        if (!suffixedLabels.size || !buckets || typeof buckets !== 'object') {
          return buckets;
        }
        for (const bucket of Object.values(
          buckets as Record<string, unknown>,
        )) {
          if (!bucket || typeof bucket !== 'object') continue;
          const row = bucket as Record<string, unknown>;
          for (const [key, label] of suffixedLabels) {
            if (!(key in row)) continue;
            row[label] = row[key];
            delete row[key];
          }
        }
        return buckets;
      };

      const aliasColObjMap = await baseModel.model.getAliasColObjMap(columns);

      const qb = baseModel.dbDriver(baseModel.tnPath);

      let viewFilterList: Filter[] = [];
      if (baseModel.viewId) {
        viewFilterList = await Filter.rootFilterList(baseModel.context, {
          viewId: baseModel.viewId,
        });
      }

      const rlsConditions = await baseModel.getRlsConditions();
      const rlsFilterGroup = rlsConditions.length
        ? [new Filter({ children: rlsConditions, is_group: true })]
        : [];

      /**
       * Cheap, sound proof that a bucket is one branch of a partition.
       *
       * Nothing upstream guarantees disjointness: the grid batches several
       * group-by levels into one request (a parent's rows are a superset of
       * its children's), and the REST/MCP/AI callers document their filter
       * groups as independent. So require every bucket to be an AND-chain of
       * the ops the group-by flow emits (`buildNestedFilterArr`), and (by the
       * caller) over the same columns with a distinct value tuple — distinct
       * equality/null/checkbox tuples on identical columns cannot both match
       * one row, whatever else is ANDed alongside. Returns null when that
       * can't be established.
       */
      const provePartition = (
        // FilterType, not Filter: xwhere yields plain FilterType objects while
        // filterArrJson yields Filter models, and only the shared fields are read.
        filterGroups: Array<FilterType[] | undefined>,
      ): { cols: string; key: string } | null => {
        const cols: string[] = [];
        const conds: string[] = [];

        for (const filters of filterGroups) {
          const entries = filters ?? [];
          for (let i = 0; i < entries.length; i++) {
            const f = entries[i];
            // A top-level OR makes the chain a disjunction and voids the proof.
            if (i > 0 && `${f.logical_op ?? 'and'}`.toLowerCase() === 'or') {
              return null;
            }
            if (f.is_group) continue;

            const op = f.comparison_op as string;
            if (!PARTITIONING_OPS.has(op)) continue;
            if (!f.fk_column_id) return null;

            // Sub-op rides the column signature: two buckets bucketing the same
            // date column at different granularities are not a partition.
            const subOp = f.comparison_sub_op ?? '';

            // `gb_null` matches NULL *and* '', so it overlaps a `gb_eq` on ''
            // over the same column. Fold both to one op so two such buckets
            // produce the same key and collide in `seenKeys` — otherwise they
            // read as distinct and CASE hands the shared rows to whichever
            // bucket is listed first, zeroing the other.
            const isBlank =
              op === 'gb_null' || (op === 'gb_eq' && (f.value ?? '') === '');
            const normalizedOp = isBlank ? 'gb_blank' : op;

            cols.push(`${f.fk_column_id}:${subOp}`);
            conds.push(
              JSON.stringify([
                f.fk_column_id,
                normalizedOp,
                subOp,
                normalizedOp === 'gb_eq' ? canonicalEqKey(f.value) : null,
              ]),
            );
          }
        }

        if (!conds.length) return null;

        return {
          cols: [...cols].sort().join('|'),
          key: [...conds].sort().join('|'),
        };
      };

      const decline = (reason: BulkAggDeclineReason) => {
        logger.debug(`${BULK_AGG_CONSOLIDATION.declined}: ${reason}`);
        return null;
      };

      /**
       * Single-scan consolidation (PG only). The legacy path below builds one
       * fully-filtered derived subquery PER bucket — N buckets = N scans of the
       * table inside one statement, which is what melts large tables when the
       * grid requests aggregations for many groups.
       *
       * Instead: tag each row with the alias of the bucket it belongs to via a
       * CASE over the buckets' conditions, GROUP BY that tag, pack the
       * aggregates per bucket with JSON_BUILD_OBJECT, then pivot back to the
       * legacy single-row `{alias: json}` shape so `execAndParse` post-
       * processing and the response contract stay identical.
       *
       * A CASE puts each row in exactly ONE bucket, so this is only equivalent
       * to the per-bucket path when the buckets are mutually exclusive — see
       * `provePartition`, which bails out unless that can be proven.
       *
       * PG's aggregation handler emits plain aggregate expressions (internal
       * `FILTER (WHERE ...)` clauses and correlated-subquery arguments are
       * valid in a grouped context, and it never uses `baseQuery`), so the
       * expressions ride GROUP BY unchanged. MySQL/SQLite emulate median &co.
       * with self-contained subqueries over `baseQuery` — those would silently
       * aggregate the whole table under GROUP BY, so they stay on the legacy
       * path. Any bail-out (dialect, arg cap, un-extractable bucket condition,
       * error) returns null and the legacy path runs.
       */
      const tryConsolidated = async (): Promise<Record<
        string,
        Record<string, unknown>
      > | null> => {
        if (NC_DISABLE_BULK_AGG_CONSOLIDATION)
          return decline(BulkAggDecline.Disabled);
        if (client.clientType !== ClientType.PG)
          return decline(BulkAggDecline.NotPg);
        if (aggregateColumns.length > MAX_CONSOLIDATED_AGG_COLUMNS)
          return decline(BulkAggDecline.AggColumnCap);

        try {
          // Deterministic prefix used to slice each bucket's WHERE fragment out
          // of a throwaway builder — bail out if the shape ever diverges.
          const emptyPrefix = knex(baseModel.tnPath).toSQL().sql;
          const wherePrefix = `${emptyPrefix} where `;

          const buckets: Array<{
            alias: string;
            cond: string;
            bindings: readonly unknown[];
          }> = [];
          // Every bucket must key on the same columns with a distinct value
          // tuple, else the buckets may overlap and CASE would drop rows.
          const seenKeys = new Set<string>();
          let partitionCols: string | null = null;

          for (const f of bulkFilterList) {
            const condQb = knex(baseModel.tnPath);
            const { filters: bucketFilter } = extractFilterFromXwhere(
              baseModel.context,
              f.where,
              aliasColObjMap,
            );
            const parsedFilterArrJson = parsedFilterArrJsonByAlias.get(f.alias);

            const partition = provePartition([
              bucketFilter,
              parsedFilterArrJson,
            ]);
            if (!partition) return decline(BulkAggDecline.NotAPartition);
            if (partitionCols === null) {
              partitionCols = partition.cols;
            } else if (partitionCols !== partition.cols) {
              return decline(BulkAggDecline.MixedPartitionColumns);
            }
            if (seenKeys.has(partition.key))
              return decline(BulkAggDecline.OverlappingBuckets);
            seenKeys.add(partition.key);

            await conditionV2(
              baseModel,
              [
                new Filter({
                  children: bucketFilter,
                  is_group: true,
                  logical_op: 'and',
                }),
                ...(parsedFilterArrJson
                  ? [
                      new Filter({
                        children: parsedFilterArrJson,
                        is_group: true,
                      }),
                    ]
                  : []),
              ],
              condQb,
            );

            // toSQL(), not toQuery(): the fragment must keep its `?`
            // placeholders and carry its values as bindings. Splicing
            // interpolated SQL instead lets a `?` inside a group value be read
            // as a placeholder downstream — it steals execAndParse's `limit ?`.
            const { sql, bindings } = condQb.toSQL();
            // A bucket with no distinguishing predicate can't be CASE-tagged.
            if (!sql.startsWith(wherePrefix))
              return decline(BulkAggDecline.UnslicableCondition);
            const cond = sql.slice(wherePrefix.length).trim();
            if (!cond) return decline(BulkAggDecline.EmptyCondition);

            // execAndParse renders this query via toQuery() and then re-escapes
            // it (`sanitizeQuery`) before knex re-scans it for placeholders. A
            // backslash in a value survives that round-trip as an even-numbered
            // escape and gets eaten as a placeholder, so such a bucket can't be
            // consolidated — hand the whole request to the legacy path. `eq`
            // spells such a value as `?`-free SQL (#10249), which lands the
            // backslash in `cond` rather than in a binding; keep declining on
            // either, so consolidation never carries one.
            if (
              cond.includes('\\') ||
              bindings.some((b) => typeof b === 'string' && b.includes('\\'))
            )
              return decline(BulkAggDecline.BackslashBinding);

            buckets.push({ alias: f.alias, cond, bindings });
          }

          if (!buckets.length) return decline(BulkAggDecline.NoBuckets);

          // PG ignores `baseQuery`, so one expression set serves every bucket.
          const expressions: Record<string, string> = {};
          for (const {
            col,
            aggregation: agg,
            resultKey,
            fromSavedView,
          } of aggregateColumns) {
            const aggSql = await applyAggregation({
              baseModelSqlv2: baseModel,
              aggregation: agg,
              column: col,
              skipStaleRollup: fromSavedView,
            });
            if (aggSql) expressions[resultKey] = aggSql;
          }
          if (!Object.keys(expressions).length)
            return decline(BulkAggDecline.NoAggExpressions);

          const innerQb = knex(baseModel.tnPath);

          await conditionV2(
            baseModel,
            [
              ...rlsFilterGroup,
              ...(baseModel.viewId
                ? [
                    new Filter({
                      children: viewFilterList || [],
                      is_group: true,
                    }),
                  ]
                : []),
              new Filter({
                children: args.filterArr || [],
                is_group: true,
                logical_op: 'and',
              }),
              new Filter({
                children: extractFilterFromXwhere(
                  baseModel.context,
                  where,
                  aliasColObjMap,
                ).filters,
                is_group: true,
                logical_op: 'and',
              }),
              ...searchFilters,
            ],
            innerQb,
          );

          const softDeleteFilterC = await baseModel.getSoftDeleteFilter();
          if (softDeleteFilterC) {
            innerQb.where(softDeleteFilterC);
          }

          // Restrict the scan to rows belonging to a requested bucket.
          innerQb.whereRaw(
            `(${buckets.map((b) => `(${b.cond})`).join(' OR ')})`,
            buckets.flatMap((b) => [...b.bindings]),
          );

          // Bindings run in placeholder order: each bucket's own values, then
          // its alias for the THEN.
          const caseSql = `CASE ${buckets
            .map((b) => `WHEN ${b.cond} THEN ?`)
            .join(' ')} END`;
          const caseBindings = buckets.flatMap((b) => [...b.bindings, b.alias]);
          const jsonPack = `JSON_BUILD_OBJECT(${Object.keys(expressions)
            .map((k) => `'${k}', ${expressions[k]}`)
            .join(', ')})`;

          innerQb.select(knex.raw(`${caseSql} as __nc_bucket__`, caseBindings));
          // ::text so the outer MAX() pivot can aggregate it (json has no max).
          innerQb.select(knex.raw(`(${jsonPack})::text as __nc_aggs__`));
          innerQb.groupByRaw('1');

          // A bucket matching no rows produces no grouped row at all. Legacy
          // still returns every key (its aggregates are COALESCE(??, 0)-wrapped
          // by the handler, except the two date ones), so mirror that shape —
          // '{}' would leave the caller's `Object.assign` a no-op and render
          // blank instead of 0.
          const emptyAggs = JSON.stringify(
            Object.fromEntries(
              aggregateColumns
                .filter(({ resultKey }) => expressions[resultKey])
                .map(({ resultKey, aggregation: agg }) => [
                  resultKey,
                  (
                    [
                      AllAggregations.EarliestDate,
                      AllAggregations.LatestDate,
                    ] as string[]
                  ).includes(agg)
                    ? null
                    : 0,
                ]),
            ),
          );

          // Pivot the bucket rows back into the legacy one-row shape. The
          // caller's alias is rendered only as a bound value, never as a SQL
          // identifier — see buildConsolidatedPivotSelectors.
          const { selectors: pivotSelectors, callerAliasBySafe } =
            buildConsolidatedPivotSelectors(knex, buckets, emptyAggs);
          const outerQb = knex
            .select(...pivotSelectors)
            .from(innerQb.as('__nc_bulk_agg__'));

          // a cancelled scan falls back to the per-bucket path, capped too
          const result = await baseModel.execAndParse(outerQb, null, {
            first: true,
            bulkAggregate: true,
            queryTimeout: getDataQueryTimeout(),
          });

          // Falsy would fall through to the legacy path below, so it isn't an
          // "engaged" outcome however unreachable it is.
          if (!result) return decline(BulkAggDecline.EmptyResult);

          logger.debug(
            `${BULK_AGG_CONSOLIDATION.engaged}: ${buckets.length} buckets, ${
              Object.keys(expressions).length
            } aggregates`,
          );

          // Restore each caller's alias on its bucket (selected under a safe
          // identifier above). COALESCE guarantees every key is present.
          return Object.fromEntries(
            Object.entries(
              result as Record<string, Record<string, unknown>>,
            ).map(([key, value]) => [callerAliasBySafe.get(key) ?? key, value]),
          );
        } catch (err) {
          logger.warn(
            `${
              BULK_AGG_CONSOLIDATION.failed
            }, falling back to per-bucket path: ${(err as Error).message}`,
          );
          return null;
        }
      };

      const consolidated = await tryConsolidated();
      if (consolidated) {
        return relabel(consolidated);
      }

      const selectors: Knex.Raw[] = [];

      // The caller's alias is not safe as an identifier: knex splits `??` on
      // dots, so a bucket called "Dr. Amara Chen" builds a two-part name and
      // the whole statement fails.
      // Select under a generated name and put the caller's back afterwards.
      const callerAliasBySafe = new Map<string, string>();

      for (const [index, f] of bulkFilterList.entries()) {
        const safeAlias = `nc_bulk_agg_${index}`;
        callerAliasBySafe.set(safeAlias, f.alias);
        const tQb = baseModel.dbDriver(baseModel.tnPath);
        const { filters: aggFilter } = extractFilterFromXwhere(
          baseModel.context,
          f.where,
          aliasColObjMap,
        );

        // Parsed and validated up-front (see parsedFilterArrJsonByAlias).
        const parsedFilterArrJson = parsedFilterArrJsonByAlias.get(f.alias);

        await conditionV2(
          baseModel,
          [
            ...rlsFilterGroup,
            ...(baseModel.viewId
              ? [
                  new Filter({
                    children: viewFilterList || [],
                    is_group: true,
                  }),
                ]
              : []),
            new Filter({
              children: args.filterArr || [],
              is_group: true,
              logical_op: 'and',
            }),
            new Filter({
              children: extractFilterFromXwhere(
                baseModel.context,
                where,
                aliasColObjMap,
              ).filters,
              is_group: true,
              logical_op: 'and',
            }),
            ...searchFilters,
            new Filter({
              children: aggFilter,
              is_group: true,
              logical_op: 'and',
            }),
            ...(parsedFilterArrJson
              ? [
                  new Filter({
                    children: parsedFilterArrJson,
                    is_group: true,
                  }),
                ]
              : []),
          ],
          tQb,
        );

        const softDeleteFilter = await baseModel.getSoftDeleteFilter();
        if (softDeleteFilter) {
          tQb.where(softDeleteFilter);
        }

        // Per-filter-set expressions. baseQuery=tQb so median/attachment-size
        // materialize over the filtered rows (Phase 2 correctness invariant).
        const expressions: Record<string, string> = {};
        for (const {
          col,
          aggregation: agg,
          resultKey,
          fromSavedView,
        } of aggregateColumns) {
          const aggSql = await applyAggregation({
            baseModelSqlv2: baseModel,
            aggregation: agg,
            column: col,
            baseQuery: tQb,
            skipStaleRollup: fromSavedView,
          });
          if (aggSql) expressions[resultKey] = aggSql;
        }

        if (Object.keys(expressions).length === 0) {
          // Nothing to aggregate (e.g. aggregation type 'none'). The scalar
          // subquery wrapper around JSON_BUILD_OBJECT() then matches >1 row and
          // PG errors "more than one row returned by a subquery".
          // Emit the empty-object literal rather than SQL NULL — NULL survives
          // the parser as JS null and crashes AliasMapper's Object.keys().
          selectors.push(baseModel.dbDriver.raw('? as ??', ['{}', safeAlias]));
        } else {
          selectors.push(
            client.bulkAggregateRowSelector(
              baseModel,
              tQb,
              expressions,
              safeAlias,
            ),
          );
        }
      }

      qb.select(...selectors);
      qb.limit(1);

      const row = await baseModel.execAndParse(qb, null, {
        first: true,
        bulkAggregate: true,
        queryTimeout: getDataQueryTimeout(),
      });

      if (!row || typeof row !== 'object') return {};

      // Two independent relabellings, at different levels: `relabel` rewrites
      // the aggregation keys inside each bucket, and the map below restores the
      // caller's own alias on the bucket itself.
      relabel(row);

      return Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          callerAliasBySafe.get(key) ?? key,
          value,
        ]),
      ) as Record<string, Record<string, unknown>>;
    } catch (err) {
      // rethrow like the single aggregate: an empty 201 reads as "no data"
      logger.error((err as Error).message, (err as Error).stack);
      throw err;
    }
  };
