import { Logger } from '@nestjs/common';
import {
  CircularRefContext,
  FormulaDataTypes,
  isBtLikeV2Junction,
  isFieldTrackingLmbCol,
  isFieldTrackingLmtCol,
  JSEPNode,
  LongTextAiMetaProp,
  NcErrorType,
  UITypes,
  validateFormulaAndExtractTreeWithType,
} from 'nocodb-sdk';
import { getColumnName } from 'src/helpers/dbHelpers';
import { DBErrorExtractor } from 'src/helpers/db-error/extractor';
import { stripQueryFromDbMessage } from 'src/helpers/db-error/utils';
import genRollupSelectv2 from '../genRollupSelectv2';
import { assertParsedTreeFunctions } from './assertParsedTreeFunctions';
import { runWithFormulaTimezone } from './formula-timezone-scope';
import { getLmtSyntheticFormula } from './lmtSyntheticFormula';
import { lmbFieldQueryBuilder } from './lmbFieldQueryBuilder';
import { lookupOrLtarBuilder } from './lookup-or-ltar-builder';
import { dotPathBuilder } from './dot-path-builder';
import {
  binaryExpressionBuilder,
  callExpressionBuilder,
} from './parsed-tree-builder';
import {
  formulaDbErrorMessage,
  formulaOutputsRawJson,
  getFormulaOutputMaxLength,
  isListAggregateCall,
  wrapFormulaWithMaxLength,
} from './formula-query-builder.helpers';
import type {
  ButtonActionsType,
  ClientType,
  IdentifierNode,
  LiteralNode,
} from 'nocodb-sdk';
import type { Knex } from 'knex';
import type { IBaseModelSqlV2 } from '~/db/IBaseModelSqlV2';
import type { BarcodeColumn, Model, QrCodeColumn, User } from '~/models';
import type Column from '~/models/Column';
import type RollupColumn from '~/models/RollupColumn';
import type { NcContext } from '~/interface/config';
import type { MetaService } from '~/meta/meta.service';
import type {
  FnParsedTreeNode,
  FormulaQueryBuilderBaseParams,
  TAliasToColumn,
  TAliasToColumnParam,
} from './formula-query-builder.types';
import { DBQueryClient } from '~/dbQueryClient';
import { FORMULA_TOO_LONG_MARKER } from '~/helpers/formulaHelpers';
import {
  isExternalSourceError,
  isTransientError,
} from '~/helpers/db-error/utils';
import { getRefColumnIfAlias } from '~/helpers';
import { extractDisplayNameFromEmail } from '~/utils/emailUtils';
import { NcBaseErrorv2, NcError } from '~/helpers/catchError';
import {
  escapeBindingPlaceholders,
  questionFreeLiteral,
  rawFromBuilder,
} from '~/helpers/sqlSanitize';
import { BaseUser, ButtonColumn, View } from '~/models';
import FormulaColumn from '~/models/FormulaColumn';
import LmtTrackedField from '~/models/LmtTrackedField';
import { TelemetryHandlerService } from '~/services/telemetry-handler.service';
import {
  getRelatedModelMap,
  getRelatedModelResolver,
} from '~/utils/getRelatedModelMap';

const logger = new Logger('FormulaQueryBuilderv2');

// Sentinel thrown by the dry-run short-circuit below. It is internal control
// flow, not a real formula error, so callers (e.g. select-object.ts) must not
// log it — logging it per record/column is the noise that overwhelms the
// instance when an external source is unreachable.
export const FORMULA_DRY_RUN_SKIPPED_MESSAGE =
  'Skipping formula dry-run: a previous validation already failed';

const DRY_RUN_ALIAS = '__dry_run_alias';

// The dry-run query from its alias on (`__dry_run_alias" from "t" limit 1`):
// no formula SQL in it, so it appears verbatim in knex's error prefix.
function dryRunSqlEnd(dryRunQb?: Knex.QueryBuilder): string | undefined {
  try {
    const sql = dryRunQb?.toQuery();
    const at = sql?.lastIndexOf(DRY_RUN_ALIAS) ?? -1;
    return at >= 0 ? sql.slice(at) : undefined;
  } catch {
    return undefined;
  }
}

async function _formulaQueryBuilder(params: FormulaQueryBuilderBaseParams) {
  const {
    baseModelSqlv2,
    _tree,
    model,
    aliasToColumn = {},
    columnIdToUidt = {},
    tableAlias,
    parsedTree,
    column = null,
    columns,
    getAliasCount,
    formulaBuilderCache,
  } = params;

  let { baseUsers = null } = params;

  const knex = baseModelSqlv2.dbDriver;

  const context = baseModelSqlv2.context;

  let tree = parsedTree;
  if (tree) {
    // A reused stored tree skips the validation below, so re-check its function
    // names against the same whitelist — a poisoned tree (GHSA-frqc) is the only
    // way an invalid callee reaches the unbound knex.raw sink downstream.
    assertParsedTreeFunctions(tree);
  }
  if (!tree) {
    const relatedModels: Map<string, Model> = await getRelatedModelMap(
      context,
      model,
    );
    // formula may include double curly brackets in previous version
    // convert to single curly bracket here for compatibility
    // const _tree1 = jsep(_tree.replaceAll('{{', '{').replaceAll('}}', '}'));
    tree = await validateFormulaAndExtractTreeWithType({
      formula: _tree.replaceAll('{{', '{').replaceAll('}}', '}'),
      columns,
      column,
      clientOrSqlUi: baseModelSqlv2.clientType as
        | 'mysql'
        | 'pg'
        | 'sqlite3'
        | 'mysql2'
        | 'mariadb'
        | 'sqlite'
        | 'snowflake',
      getMeta: getRelatedModelResolver(context, relatedModels),
    });

    // populate and save parsedTree to column if not exist
    if (column) {
      if (column.uidt === UITypes.Formula) {
        FormulaColumn.update(context, column.id, { parsed_tree: tree }).then(
          () => {
            // ignore
          },
          (err) => {
            logger.error(err);
          },
        );
      } else {
        ButtonColumn.update(context, column.id, { parsed_tree: tree }).then(
          () => {
            // ignore
          },
          (err) => {
            logger.error(err);
          },
        );
      }
    }
  }

  // todo: improve - implement a common solution for filter, sort, formula, etc
  for (const col of columns) {
    columnIdToUidt[col.id] = col.uidt;
    if (col.id in aliasToColumn) continue;
    switch (col.uidt) {
      case UITypes.Formula:
      case UITypes.Button:
        {
          aliasToColumn[col.id] = async ({
            tableAlias,
            parentColumns,
            userIds,
          }: TAliasToColumnParam) => {
            // `{Copy}` of a User field: hand ARRAYCOUNT's stored-id request on
            if (userIds) {
              const tree = (
                await col.getColOptions<FormulaColumn | ButtonColumn>()
              ).getParsedTree();
              if (tree?.type === JSEPNode.IDENTIFIER) {
                const resolved = await aliasToColumn[
                  (tree as IdentifierNode).name
                ]?.({
                  tableAlias,
                  parentColumns: (
                    parentColumns ?? CircularRefContext.make()
                  ).cloneAndAdd({
                    id: col.id,
                    title: col.title,
                    table: model.title,
                  }),
                  userIds,
                });
                if (resolved) return resolved;
              }
            }

            // Memoized per (column, tableAlias) — see formulaBuilderCache.
            // Keyed by tableAlias because leaf resolvers embed it. A hit cannot
            // mask a cycle: CircularRefContext throws during the first
            // expansion, so a cyclic column never reaches the cache.
            const cacheKey = `${col.id}::${tableAlias ?? ''}`;
            const cached = formulaBuilderCache?.get(cacheKey);
            if (cached) {
              return { builder: cached };
            }

            parentColumns = (
              parentColumns ?? CircularRefContext.make()
            ).cloneAndAdd({
              id: col.id,
              title: col.title,
              table: model.title,
            });

            const formulOption = await col.getColOptions<
              FormulaColumn | ButtonColumn
            >();
            const { builder } = await _formulaQueryBuilder({
              baseModelSqlv2,
              _tree: formulOption.formula,
              model,
              aliasToColumn: { ...aliasToColumn, [col.id]: null },
              tableAlias,
              parsedTree: formulOption.getParsedTree(),
              baseUsers,
              parentColumns,
              getAliasCount,
              column: col,
              columns,
              formulaBuilderCache,
            });

            builder.sql = '(' + builder.sql + ')';

            // Cache the Raw itself, not {sql, bindings} — re-inflating via
            // knex.raw(sql, bindings) flips knex into placeholder-scanning, and
            // this pipeline emits bare `?` on purpose (hence the `\?` escapes),
            // so any array — even [] — throws "Expected 0 bindings, saw N".
            // Sharing one Raw is safe: the wrap above is the last write to it.
            formulaBuilderCache?.set(cacheKey, builder);

            return {
              builder,
            };
          };
        }
        break;
      case UITypes.Lookup:
      case UITypes.LinkToAnotherRecord:
        aliasToColumn[col.id] = lookupOrLtarBuilder({
          ...params,
          column: col,
          _formulaQueryBuilder,
          knex,
        });
        break;
      case UITypes.Rollup:
      case UITypes.Links:
        if (col.uidt === UITypes.Links && isBtLikeV2Junction(col)) {
          aliasToColumn[col.id] = lookupOrLtarBuilder({
            ...params,
            column: col,
            _formulaQueryBuilder,
            knex,
          });
          break;
        }
        aliasToColumn[col.id] = async ({
          tableAlias,
          parentColumns: parentColumns,
        }: TAliasToColumnParam) => {
          const columnOptions = (await col.getColOptions()) as RollupColumn;
          const qb = await genRollupSelectv2({
            baseModelSqlv2,
            knex,
            columnOptions,
            alias: tableAlias,
            parentColumns,
          });
          // A rollup flagged from its data reads as blank here, not as the
          // error text: `'ERR!' * 2` would fail this formula's check and
          // store an error on it that the rollup's heal never clears.
          if (columnOptions?.data_error) {
            return { builder: knex.raw('NULL') };
          }
          return { builder: rawFromBuilder(knex, qb.builder).wrap('(', ')') };
        };
        break;
      case UITypes.CreatedTime:
      case UITypes.LastModifiedTime:
      case UITypes.DateTime:
        {
          // a LastModifiedTime column tracking specific fields has no
          // physical column — resolve it to its synthetic
          // LAST_MODIFIED_TIME({colId}, …) expression instead of the
          // system updated_at column
          if (isFieldTrackingLmtCol(col)) {
            aliasToColumn[col.id] = async (): Promise<any> => {
              const trackedIds = await LmtTrackedField.getTrackedFieldIds(
                context,
                col.id,
              );
              const synthetic = getLmtSyntheticFormula(trackedIds, columns);
              if (!synthetic) return { builder: knex.raw('NULL') };
              const { builder } = await formulaQueryBuilderv2({
                baseModel: baseModelSqlv2,
                tree: synthetic,
                model,
                column: col,
                tableAlias,
                parentColumns: params.parentColumns,
              });
              return { builder: rawFromBuilder(knex, builder).wrap('(', ')') };
            };
            break;
          }
          const refCol = await getRefColumnIfAlias(context, col, columns);

          if (refCol.id in aliasToColumn) {
            aliasToColumn[col.id] = aliasToColumn[refCol.id];
            break;
          }
          if (knex.clientType().startsWith('mysql')) {
            aliasToColumn[col.id] = async ({
              tableAlias,
            }: TAliasToColumnParam) => {
              return {
                // convert from DB timezone to UTC
                builder: knex.raw(
                  `CONVERT_TZ(??.??, @@GLOBAL.time_zone, '+00:00')`,
                  [
                    tableAlias ?? baseModelSqlv2.getTnPath(model.table_name),
                    refCol.column_name,
                  ],
                ),
              };
            };
          } else if (
            knex.clientType() === 'pg' &&
            refCol.dt !== 'timestamp with time zone' &&
            refCol.dt !== 'timestamptz'
          ) {
            aliasToColumn[col.id] = async ({
              tableAlias,
            }: TAliasToColumnParam) => {
              return {
                // convert from DB timezone to UTC
                builder: knex
                  .raw(
                    `??.?? AT TIME ZONE CURRENT_SETTING('timezone') AT TIME ZONE 'UTC'`,
                    [
                      tableAlias ?? baseModelSqlv2.getTnPath(model.table_name),
                      refCol.column_name,
                    ],
                  )
                  .wrap('(', ')'),
              };
            };
          } else if (
            knex.clientType() === 'oracledb' &&
            (refCol.dt ?? '').toLowerCase().includes('time zone')
          ) {
            aliasToColumn[col.id] = async ({
              tableAlias,
            }: TAliasToColumnParam) => {
              return {
                // Oracle TIMESTAMP WITH [LOCAL] TIME ZONE: normalize to a plain
                // UTC timestamp so date formulas (DATEADD, …) operate on the UTC
                // instant — mirroring the read path and pg/mysql. Referencing the
                // column raw makes the formula compute on the stored
                // wall-clock+offset, so the result renders an offset off in the
                // browser timezone.
                builder: knex
                  .raw(`SYS_EXTRACT_UTC(??.??)`, [
                    tableAlias ?? baseModelSqlv2.getTnPath(model.table_name),
                    refCol.column_name,
                  ])
                  .wrap('(', ')'),
              };
            };
          } else {
            aliasToColumn[col.id] = ({ tableAlias }: TAliasToColumnParam) =>
              Promise.resolve({
                builder: knex.raw(`??.??`, [
                  tableAlias ?? baseModelSqlv2.getTnPath(model.table_name),
                  refCol.column_name,
                ]),
              });
          }
          aliasToColumn[refCol.id] = aliasToColumn[col.id];
        }
        break;
      case UITypes.User:
      case UITypes.CreatedBy:
      case UITypes.LastModifiedBy:
        {
          aliasToColumn[col.id] = async ({
            tableAlias,
            userIds,
          }: TAliasToColumnParam) => {
            baseUsers =
              baseUsers ??
              (await BaseUser.getUsersList(context, {
                base_id: model.base_id,
                include_internal_user: true,
              }));

            let finalStatement = '';

            // CreatedBy and LastModifiedBy with system = false has no column_name
            // need to get it from siblings
            // a LastModifiedBy column tracking specific fields resolves to
            // its latest-tracked-editor expression from the row-meta column
            const columnName: any = isFieldTrackingLmbCol(col)
              ? (
                  await lmbFieldQueryBuilder({
                    baseModel: baseModelSqlv2,
                    column: col,
                    model,
                    tableAlias,
                  })
                ).builder
              : `${
                  tableAlias ?? baseModelSqlv2.getTnPath(model.table_name)
                }.${await getColumnName(context, col, columns)}`;

            if (userIds) {
              return {
                builder:
                  typeof columnName === 'string'
                    ? knex.raw('??', [columnName])
                    : columnName,
              };
            }

            // Public responses redact user emails; a formula must not re-derive them.
            const userValue = (user: Partial<User>) =>
              context.is_public
                ? extractDisplayNameFromEmail(
                    user.email ?? '',
                    user.display_name,
                  )
                : user.email;

            // create nested replace statement for each user
            if (knex.clientType() === 'pg' || knex.clientType() === 'sqlite3') {
              finalStatement = `(${DBQueryClient.get(
                knex.clientType() as ClientType,
              ).replaceDelimitedWithKeyValue({
                knex,
                needleColumn: columnName,
                stack: baseUsers.map((user) => ({
                  key: user.id,
                  value: `${userValue(user)}`,
                })),
              })})`;
            } else {
              finalStatement = baseUsers.reduce((acc, user) => {
                const qb = knex.raw(
                  `REPLACE(${escapeBindingPlaceholders(acc)}, ?, ?)`,
                  [user.id, userValue(user)],
                );
                return qb.toQuery();
              }, knex.raw(`??`, [columnName]).toQuery());
            }

            return {
              builder: knex
                .raw(escapeBindingPlaceholders(finalStatement))
                .wrap('(', ')'),
            };
          };
        }
        break;
      case UITypes.LongText: {
        // value extraction around the qualified column, per dialect
        const valueSql =
          col.meta?.[LongTextAiMetaProp] === true
            ? knex.clientType() === 'pg'
              ? `TRIM('"' FROM (??.??::jsonb->>'value'))`
              : knex.clientType().startsWith('mysql')
              ? `JSON_UNQUOTE(JSON_EXTRACT(??.??, '$.value'))`
              : knex.clientType() === 'sqlite3'
              ? `json_extract(??.??, '$.value')`
              : knex.clientType() === 'mssql'
              ? `JSON_VALUE(??.??, '$.value')`
              : null
            : `??.??`;
        if (valueSql) {
          aliasToColumn[col.id] = ({ tableAlias }: TAliasToColumnParam) =>
            Promise.resolve({
              builder: knex.raw(valueSql, [
                tableAlias ?? baseModelSqlv2.getTnPath(model.table_name),
                col.column_name,
              ]),
            });
        }
        break;
      }
      case UITypes.QrCode:
      case UITypes.Barcode: {
        const referencedColumn = await (
          await col.getColOptions<BarcodeColumn | QrCodeColumn>()
        ).getValueColumn();
        aliasToColumn[col.id] = ({ tableAlias }: TAliasToColumnParam) =>
          Promise.resolve({
            builder: knex.raw(`??.??`, [
              tableAlias ?? baseModelSqlv2.getTnPath(model.table_name),
              referencedColumn.column_name,
            ]),
          });
        break;
      }
      default:
        aliasToColumn[col.id] = ({ tableAlias }: TAliasToColumnParam) =>
          Promise.resolve({
            builder: knex.raw(`??.??`, [
              tableAlias ?? baseModelSqlv2.getTnPath(model.table_name),
              col.column_name,
            ]),
          });
        break;
    }
  }

  // `{Field}` and `{Link}.{Field}` compile to a value, or for a list to a
  // function taking the aggregate the enclosing call asks for
  const resolveReference = async (
    pt: FnParsedTreeNode,
  ): Promise<{ builder?: any }> => {
    if (pt.type === JSEPNode.MEMBER_EXP) {
      return dotPathBuilder({ ...params, pt, knex, _formulaQueryBuilder })({
        tableAlias,
        parentColumns: params.parentColumns,
      });
    }
    return (
      (await aliasToColumn?.[(pt as IdentifierNode).name]?.({
        tableAlias,
        parentColumns: params.parentColumns,
        userIds: pt.fnName === 'ARRAYCOUNT',
      })) || {}
    );
  };

  const fn = async (pt: FnParsedTreeNode, prevBinaryOp?) => {
    if (pt.type === JSEPNode.CALL_EXP) {
      pt.arguments?.forEach?.((arg: FnParsedTreeNode) => {
        if (arg.fnName) return;
        arg.fnName = pt.callee.name.toUpperCase();
        arg.argsCount = pt.arguments?.length;
      });
    }

    // if cast is string, then wrap with STRING() function
    if (pt.cast === FormulaDataTypes.STRING) {
      return fn(
        {
          type: JSEPNode.CALL_EXP,
          arguments: [{ ...pt, cast: null }],
          callee: {
            type: 'Identifier',
            name: 'STRING',
          },
        },
        prevBinaryOp,
      );
    }

    if (pt.type === JSEPNode.CALL_EXP) {
      // SUM({Tasks}.{Hours}) — aggregate the list itself, on every database
      if (isListAggregateCall(pt)) {
        const fnName = pt.callee.name.toUpperCase();
        const { dataType } = pt.arguments[0];
        // same as the scalar COUNT: only numbers count
        if (
          fnName === 'COUNT' &&
          dataType &&
          dataType !== FormulaDataTypes.NUMERIC
        ) {
          return { builder: knex.raw('0') };
        }
        const { builder } = await resolveReference(pt.arguments[0]);
        if (typeof builder === 'function') {
          // same as the scalar COUNTA: empty text doesn't count
          const aggregated = builder(
            fnName === 'COUNTA' && dataType === FormulaDataTypes.STRING
              ? 'COUNTA_TEXT'
              : fnName,
          );
          return {
            builder: ['SUM', 'COUNT', 'COUNTA', 'COUNTALL'].includes(fnName)
              ? knex.raw('COALESCE(??, 0)', [aggregated])
              : aggregated,
          };
        }
      }
      return await callExpressionBuilder({
        context,
        pt,
        fn,
        aliasToColumn,
        columnIdToUidt,
        knex,
        model,
        prevBinaryOp,
      });
    } else if (pt.type === 'Literal') {
      // Inline text: a `?` in it would be read as a binding by every later
      // pass, so it is spelled as a character. MSSQL also keeps `N'…'`.
      if (
        typeof pt.value === 'string' &&
        (knex.clientType() === 'mssql' || pt.value.includes('?'))
      ) {
        return { builder: knex.raw(questionFreeLiteral(knex, pt.value)) };
      }
      if (knex.clientType() === 'mssql' && typeof pt.value === 'boolean') {
        return { builder: knex.raw(pt.value ? '1' : '0') };
      }
      return { builder: knex.raw(`?`, [pt.value]) };
    } else if (pt.type === 'Identifier' || pt.type === JSEPNode.MEMBER_EXP) {
      const { builder } = await resolveReference(pt);
      if (typeof builder === 'function') {
        return { builder: knex.raw(`??`, builder(pt.fnName)) };
      }

      if (
        knex.clientType() === 'databricks' &&
        builder.toQuery().endsWith(')')
      ) {
        // limit 1 for subquery
        return {
          builder: rawFromBuilder(
            knex,
            `${builder.toQuery().replace(/\)$/, '')} LIMIT 1)`,
          ),
        };
      }

      return {
        builder: knex.raw(`??`, [builder || (pt as IdentifierNode).name]),
      };
    } else if (pt.type === 'BinaryExpression') {
      return await binaryExpressionBuilder({
        context,
        pt,
        fn,
        columnIdToUidt,
        knex,
        prevBinaryOp,
        aliasToColumn,
        model,
      });
    } else if (pt.type === 'UnaryExpression') {
      let query;
      if (
        (pt.operator === '-' || pt.operator === '+') &&
        pt.dataType === FormulaDataTypes.NUMERIC
      ) {
        query = knex.raw('?', [
          (pt.operator === '-' ? -1 : 1) *
            ((pt.argument as LiteralNode).value as number),
        ]);
      } else {
        query = rawFromBuilder(
          knex,
          // parenthesised so a nested minus can't become a `--` comment
          `${pt.operator}(${(
            await fn(pt.argument, pt.operator)
          ).builder.toQuery()})`,
        );
      }

      if (prevBinaryOp && pt.operator !== prevBinaryOp) {
        query.wrap('(', ')');
      }
      return { builder: query };
    }
  };
  const builder = (await fn(tree)).builder;
  return { builder, parsedTree: tree };
}

/** Drop a stored formula/button column error. Throws if the meta write fails. */
async function clearFormulaColumnError(
  context: NcContext,
  column: Column,
  colOptions: { error?: string | null; type?: ButtonActionsType },
  ncMeta?: MetaService,
) {
  if (column.uidt === UITypes.Button) {
    // ButtonColumn.update picks the updatable props off `type`, so it has to
    // be passed along or `error` is dropped from the update. Without a type
    // the write would resolve having changed nothing, and the caller would
    // retry the clear on every later read.
    if (!colOptions?.type) {
      throw new Error(`Button column ${column.id} has no resolvable type`);
    }
    await ButtonColumn.update(
      context,
      column.id,
      {
        error: null,
        type: colOptions.type,
      },
      ncMeta,
    );
  } else {
    await FormulaColumn.update(context, column.id, { error: null }, ncMeta);
  }

  // both models write through to NocoCache, so only the caller's already
  // resolved copies are stale
  if (colOptions) colOptions.error = null;
  if (column.colOptions) (column.colOptions as { error?: string }).error = null;

  await invalidateSingleQueryPlans(context, column, ncMeta);
}

/**
 * Drop the compiled singleQuery plans for the column's model.
 *
 * `error` shapes the SQL — a flagged column compiles to `'ERR' as …` (or is
 * dropped, for Button) — but `FormulaColumn.update` / `ButtonColumn.update` are
 * the only column writers that don't clear the plan cache, unlike
 * `Column.update`. Harmless while they only ran at edit time; on the read path
 * the stale plan is exactly what the caller is about to serve, for up to
 * NC_REDIS_TTL.
 *
 * Best-effort: both call sites have already committed the meta write, and the
 * clear runs inside the dry-run try whose catch persists errors.
 */
async function invalidateSingleQueryPlans(
  context: NcContext,
  column: Column,
  ncMeta?: MetaService,
) {
  if (!column.fk_model_id) return;
  try {
    await View.clearSingleQueryCache(context, column.fk_model_id, null, ncMeta);
  } catch (e) {
    logger.warn(
      `Failed to clear singleQuery cache for model ${column.fk_model_id} after a formula error change: ${e?.message}`,
    );
  }
}

/**
 * Store a formula/button column error so later reads surface it.
 *
 * Both models write the update through to NocoCache, so there is no separate
 * cache write — a separate one is how the Button branch used to end up with
 * `error` in the cache but never in the row.
 */
async function persistFormulaColumnError(
  context: NcContext,
  column: Column,
  message: string,
) {
  if (column.uidt !== UITypes.Button) {
    await FormulaColumn.update(context, column.id, { error: message });
    await invalidateSingleQueryPlans(context, column);
    return;
  }

  // ButtonColumn.update derives its updatable props from `type`, so `error` is
  // filtered straight back out without it
  let type = (column.colOptions as { type?: ButtonActionsType })?.type;
  if (!type) {
    try {
      type = (await column.getColOptions<ButtonColumn>())?.type;
    } catch {
      // this path is usually reached because the source is unreachable — the
      // lookup must not replace the error being reported
    }
  }

  if (!type) {
    logger.warn(
      `Button column ${column.id} has no resolvable type — formula error not stored`,
    );
    return;
  }

  await ButtonColumn.update(context, column.id, { error: message, type });
  await invalidateSingleQueryPlans(context, column);
}

/**
 * Decide what a stored formula/button error means for a read.
 *
 * A validation run persists whatever the dry-run threw, including failures
 * that say nothing about the formula (an unreachable source, a control-plane
 * hiccup). Nothing clears those afterwards — the only self-heal is a
 * *successful validated* dry-run, and reads don't validate — so the column
 * keeps failing every request long after the infrastructure recovered.
 *
 * `blocking` callers render `ERR` / skip the column as before. `revalidate`
 * asks the caller to build this one formula with `validateFormula`, so a
 * formula that really is broken re-persists its error instead of silently
 * losing the diagnostic.
 *
 * Deciding is all this does — nothing is written here. The stored error is
 * cleared only by the success-path clear after the revalidating dry-run has
 * actually proven the formula, so a revalidation cut short by another
 * transient failure leaves the column flagged rather than unproven with a
 * clean row (a Button column has no retry ladder to ever re-flag it).
 */
export async function checkStoredFormulaError(
  context: NcContext,
  column: Column,
  colOptions: { error?: string | null; type?: ButtonActionsType },
): Promise<{ blocking: boolean; revalidate: boolean }> {
  if (!colOptions?.error) return { blocking: false, revalidate: false };

  if (
    !isTransientError(colOptions.error) &&
    !isExternalSourceError(colOptions.error)
  ) {
    return { blocking: true, revalidate: false };
  }

  logger.warn(
    `Stale transient formula error on column ${column.id} (${column.title}) — revalidating`,
  );
  return { blocking: false, revalidate: true };
}

/**
 * A broken formula is already surfaced to the user — the cell renders `ERR` —
 * and it fails identically on every read, so a stack per column per read is
 * pure noise: one bulk update alone re-reads the parent row for every record
 * it touches. Log the message without the stack, and keep full logging for
 * anything unexpected. `debug` is not an option: pino runs at `info` in every
 * deployment, so it would silence the message entirely.
 */
export function logFormulaBuildError(logger: Logger, e: any, column?: Column) {
  // internal control flow, not a real formula error
  if (e?.message === FORMULA_DRY_RUN_SKIPPED_MESSAGE) return;

  // Without this the line is often just the driver message (`Control plane
  // request failed`) and names no column — unactionable, and more so now that
  // the self-heal can clear and re-flag errors underneath the operator.
  const where = column ? `column ${column.id} (${column.title}): ` : '';

  if (
    e instanceof NcBaseErrorv2 &&
    [NcErrorType.ERR_FORMULA, NcErrorType.ERR_CIRCULAR_REF_IN_FORMULA].includes(
      e.error,
    )
  ) {
    logger.warn(`${where}${e.message}`);
    return;
  }

  // unexpected — keep the full stack, but still name the column
  logger.error(`${where}${e?.message}`, e?.stack);
}

export default async function formulaQueryBuilderv2({
  baseModel: baseModelSqlv2,
  tree: _tree,
  model,
  column,
  aliasToColumn = {},
  columnIdToUidt = {},
  tableAlias,
  validateFormula = false,
  persistError = true,
  dryRunLimit,
  parsedTree,
  baseUsers,
  parentColumns,
  columns,
}: {
  baseModel: IBaseModelSqlV2;
  tree;
  model: Model;
  column?: Column;
  aliasToColumn?: TAliasToColumn;
  columnIdToUidt?: Record<string, UITypes>;
  tableAlias?: string;
  validateFormula?: boolean;
  /**
   * Store a validation failure on `column`. Off when validating a candidate
   * formula for an existing column: a rejected edit must not flag the
   * formula that stays saved.
   */
  persistError?: boolean;
  /**
   * Bound the validation dry-run to this many rows. Set (to 1) ONLY by the
   * read-path self-heal probe, where "does this expression compile and
   * execute" is the whole question. Column create/update stays unbounded so
   * row-dependent failures (a bad cast on row 500) are still caught and
   * persisted at edit time.
   */
  dryRunLimit?: number;
  parsedTree?: any;
  baseUsers?: (Partial<User> & BaseUser)[];
  parentColumns?: CircularRefContext;
  columns?: Column[];
}) {
  const knex = baseModelSqlv2.dbDriver;

  const context = baseModelSqlv2.context;

  columns = columns ?? (await model.getColumns());

  const formulaContext = {
    count: 0,
  };
  const getAliasCount = () => {
    const result = formulaContext.count++;
    return result;
  };

  // Scoped to this build — see formulaBuilderCache docs.
  const formulaBuilderCache = new Map<string, Knex.Raw>();

  let qb;
  let dryRunQb: Knex.QueryBuilder | undefined;
  try {
    parentColumns = parentColumns ?? CircularRefContext.make();
    if (column) {
      parentColumns = parentColumns.cloneAndAdd({
        id: column.id,
        title: column.title,
        table: model?.title,
      });
    }
    // generate qb
    qb = await runWithFormulaTimezone(context, columns, async () =>
      _formulaQueryBuilder({
        baseModelSqlv2,
        _tree,
        model,
        aliasToColumn,
        tableAlias,
        columnIdToUidt,
        column,
        parsedTree:
          parsedTree ??
          (await column
            ?.getColOptions<FormulaColumn | ButtonColumn>()
            .then((formula) => formula?.getParsedTree())),
        baseUsers,
        parentColumns,
        columns,
        getAliasCount,
        formulaBuilderCache,
      }),
    );
    let sqlLength = 0;
    try {
      sqlLength = qb?.builder?.toSQL?.().sql?.length ?? 0;
    } catch (ex) {}

    // we limit the formula length to 500k to prevent server crashing
    if (sqlLength > 500 * 1000) {
      const columnInfo = {
        title: column?.title ? `column ${column.title}` : 'new column',
        id: column?.id ? ` (${column.id})` : '',
      };
      TelemetryHandlerService.sendPriorityError(context, {
        trigger: 'formulaQueryBuilder',
        error_type: 'FORMULA_TOO_LONG_ERROR',
        message: `Generated query too long for ${columnInfo.title}${columnInfo.id}`,
      });
      const message = `The generated query for ${columnInfo.title} ${FORMULA_TOO_LONG_MARKER}. Try simplifying the formula by reducing the number of referenced fields, lookup chains, or nested formula references.`;
      // Stored so later reads skip the build: it costs seconds of CPU and fails the same way each time.
      if (column?.id && persistError && !validateFormula) {
        await persistFormulaColumnError(context, column, message).catch((e) =>
          logger.warn(
            `Failed to store the too-long error on column ${column.id}: ${e?.message}`,
          ),
        );
      }
      NcError.get(context).formulaError(message);
    }

    // Cap the rendered length of string-typed formula output at the database
    // level. Formula functions can produce arbitrarily large strings at
    // execution time (the query text itself stays short), which can crash the
    // Node process with ERR_STRING_TOO_LONG when the driver materializes the
    // value. Wrapping the final expression in a SUBSTR enforces an upper limit
    // per cell across all database platforms. Applied only at the outermost
    // formula (nested formula references go through `_formulaQueryBuilder`
    // directly), and only for string output to avoid altering numeric/date
    // typing. JSON-producing formulas (e.g. JSON_EXTRACT) are skipped — they
    // come back as jsonb whose representation a text cast would corrupt, and
    // they can't grow unbounded since they only read already-stored JSON.
    if (
      qb?.parsedTree?.dataType === FormulaDataTypes.STRING &&
      qb.builder &&
      !formulaOutputsRawJson(qb.parsedTree)
    ) {
      qb.builder = wrapFormulaWithMaxLength({
        knex,
        builder: qb.builder,
        maxLength: getFormulaOutputMaxLength(),
      });
    }

    if (!validateFormula) return qb;

    // Short-circuit if a previous dry-run already failed for this base model,
    // to avoid amplifying requests to an overwhelmed external source
    if (baseModelSqlv2.formulaDryRunFailed) {
      throw new Error(FORMULA_DRY_RUN_SKIPPED_MESSAGE);
    }

    // dry run qb.builder to see if it will break the grid view or not
    // if so, set formula error and show empty selectQb instead.
    //
    // `dryRunLimit` bounds the scan ONLY for the read-path self-heal probe —
    // there an unbounded scan would evaluate the formula for every row on the
    // first read after infra recovery, concurrently across every request that
    // observes the stored error. Validation from column create/update stays
    // unbounded: it is the product's only pre-flight formula feedback, and a
    // row-dependent failure (bad cast on row 500) must fail the edit, not
    // resurface later as an unexplained read error.
    //
    // `skipBinding` inlines the LIMIT literal instead of adding a binding.
    // Formula SQL is full of escaped/literal `?` (sanitize, lookup subquery
    // re-escaping), and a trailing real binding is exactly the shape that
    // shifts positional interpolation onto them (see the mssql client's
    // `TOP (?)` note) — CI hit `limit ?` reaching SQLite unbound
    // (SQLITE_MISMATCH) when this was a plain `.limit(1)`.
    dryRunQb = knex(baseModelSqlv2.getTnPath(model, tableAlias)).select(
      knex.raw(`?? as ??`, [qb.builder, DRY_RUN_ALIAS]),
    );
    if (dryRunLimit) dryRunQb.limit(dryRunLimit, { skipBinding: true });
    // Parsing the result loads the model's columns when it has none. A new
    // formula's caller passes the table's current columns: lend them.
    if (
      !column &&
      !dryRunLimit &&
      !baseModelSqlv2.model.columns &&
      baseModelSqlv2.model.id === model.id
    ) {
      baseModelSqlv2.model.columns = columns;
    }
    await baseModelSqlv2.execAndParse(dryRunQb.as('dry-run-only'), null, {
      raw: true,
    });

    // if column is provided, i.e. formula has been created
    if (column) {
      // clean the previous formula error if the formula works this time.
      // Best-effort, and the try covers the colOptions read too: this sits
      // inside the outer try whose catch *persists* errors, so any throw here
      // (a missing colOptions row, a Button column with no resolvable type,
      // the meta write failing) would misreport a formula that just validated
      // successfully as broken.
      try {
        const formula = await column.getColOptions<
          FormulaColumn | ButtonColumn
        >();
        if (formula.error) {
          await clearFormulaColumnError(
            { ...context, cache: false },
            column,
            formula,
          );
        }
      } catch (clearErr) {
        logger.warn(
          `Failed to clear formula error on column ${column.id} after a successful dry run: ${clearErr?.message}`,
        );
      }
      // clear context cache if present since metadata has changed
      context.cacheMap?.clear();
    }
  } catch (e) {
    // A failure at the source says nothing about the formula, whether it is a
    // connection/timeout issue or a query the source refused to run.
    const isSourceFailure = isTransientError(e) || isExternalSourceError(e);

    // The dry-run short-circuit above re-throws a sentinel error only because an
    // earlier source failure set `formulaDryRunFailed` (the flag's sole write
    // site is guarded by `isSourceFailure`), and no real validation runs once
    // it's set. That sentinel is not a real formula error, so it must never be
    // persisted as the column's `error` — doing so poisons every later read with
    // ERR_FORMULA and never self-heals.
    const skipMarkingColumn =
      isSourceFailure || !!baseModelSqlv2.formulaDryRunFailed;

    // Mark formula error if formula validation is invoked
    // or if a circular reference error occurs and a column is provided
    // BUT skip marking for source failures (and the failure-induced
    // dry-run short-circuit, see skipMarkingColumn above)
    if (
      !skipMarkingColumn &&
      (validateFormula ||
        (column?.id &&
          e instanceof NcBaseErrorv2 &&
          e.error === NcErrorType.ERR_CIRCULAR_REF_IN_FORMULA))
    ) {
      logger.error(e?.message, e?.stack);

      // the client and the stored column error get the server's reason, never
      // the knex-prefixed SQL (the full error is in the log above)
      let message = e?.message;
      if (!(e instanceof NcBaseErrorv2)) {
        const dbError = DBErrorExtractor.get().extractDbError(e, {
          clientType: baseModelSqlv2.clientType as ClientType,
          ignoreDefault: true,
        });
        message =
          formulaDbErrorMessage(e) ??
          dbError?.message ??
          stripQueryFromDbMessage(e?.message, dryRunSqlEnd(dryRunQb));
      }

      if (column && persistError) {
        // show the error in the UI, and keep it for later reads
        await persistFormulaColumnError(context, column, message);
      }

      // if it's a formula error, throw it
      if (e instanceof NcBaseErrorv2) {
        throw e;
      }
      NcError.get(context).formulaError(message);
    } else {
      // Mark dry-run as failed so subsequent formula validations on the same
      // base model short-circuit instead of hammering an unreachable source
      if (isSourceFailure && validateFormula) {
        baseModelSqlv2.formulaDryRunFailed = true;
      }
      throw e;
    }
  }
  return qb;
}
