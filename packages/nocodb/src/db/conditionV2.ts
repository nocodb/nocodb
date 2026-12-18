import { AsyncLocalStorage } from 'node:async_hooks';
import {
  FormulaDataTypes,
  getEquivalentUIType,
  getRollupResultUidt,
  isNumericCol,
  isVirtualCol,
  UITypes,
} from 'nocodb-sdk';
import { FieldHandler } from './field-handler';
import type { FilterOperationResult } from './field-handler/field-handler.interface';
import type { FilterType, NcContext } from 'nocodb-sdk';
import type { Knex } from 'knex';
import type { IBaseModelSqlV2 } from '~/db/IBaseModelSqlV2';
import type {
  BarcodeColumn,
  FormulaColumn,
  QrCodeColumn,
  RollupColumn,
} from '~/models';
import { Column, Model } from '~/models';
import generateLookupSelectQuery from '~/db/generateLookupSelectQuery';
import { getRefColumnIfAlias } from '~/helpers';
import { NcError } from '~/helpers/catchError';
import {
  _wherePk,
  getAliasedSoftDeleteFilter,
  getColumnName,
} from '~/helpers/dbHelpers';
import {
  escapeSafeLiteral,
  rawFromBuilder,
  sanitize,
} from '~/helpers/sqlSanitize';
import {
  isLinkedRecordColumn,
  resolveLinkedRecordDynamicFilter,
} from '~/db/linkedRecordDynamicFilter';
import Filter, {
  FILTER_CROSS_TABLE_ROW_ID,
  FILTER_ENFORCED,
  FILTER_FROM_CONFIG,
  FILTER_RAW_CLAUSE,
  FILTER_STORED_BASE,
  markEnforcedFilters,
} from '~/models/Filter';
import { getModelContext, setModelContext } from '~/helpers/modelContext';
import { getAliasGenerator } from '~/utils';
import { handleCurrentUserFilter } from '~/helpers/conditionHelpers';
import { compilesStoredConditionWithEmails } from '~/helpers/accessSource';
import { readsHiddenTable } from '~/helpers/tableHelpers';
import { allowsCaseInsensitiveFilters } from '~/helpers/caseInsensitiveFilterScope';
import {
  ncIsKnexRawOrRef,
  ncIsLikeEscapedOperand,
  ncLikeContainsPattern,
  ncLikeEscapeClause,
  ncLikePatternForRef,
  ncSplitFilterValue,
  ncTextFilterValue,
  ncWhereEqualsIgnoreCase,
} from '~/db/field-handler/utils/handlerUtils';

export default async function conditionV2(
  baseModelSqlv2: IBaseModelSqlV2,
  conditionObj: Filter | FilterType | FilterType[] | Filter[],
  qb: Knex.QueryBuilder,
  alias?: string,
  throwErrorIfInvalid = false,
) {
  if (!conditionObj || typeof conditionObj !== 'object') {
    return;
  }
  await assertRequestLeavesOnModel(
    baseModelSqlv2,
    Array.isArray(conditionObj) ? conditionObj : [conditionObj],
  );
  await FieldHandler.fromBaseModel(baseModelSqlv2).verifyFilters(
    Array.isArray(conditionObj)
      ? (conditionObj as Filter[])
      : ([conditionObj] as Filter[]),
  );
  const filterOperationResult = await parseConditionV2(
    baseModelSqlv2,
    // A group no longer applies its own logical op (see the group branch in
    // parseConditionV2) — the caller that joins it in does. A lone group has
    // no such caller, so wrap it in an array to keep the array branch as its
    // joiner; without this a root-level `not` group would lose its negation.
    !Array.isArray(conditionObj) && (conditionObj as Filter)?.is_group
      ? [conditionObj as Filter]
      : conditionObj,
    { count: 0 },
    alias,
    undefined,
    throwErrorIfInvalid,
  );

  filterOperationResult.clause(qb);
  filterOperationResult.rootApply?.(qb);
}

type FilterNode = (Filter | FilterType) & { fk_value_col_id?: string };

/**
 * A leaf that is not stored, server-enforced or built from saved config came
 * from the request, and compiles as a bare column of this model's table — so
 * it may only name this model's columns. Rejected like an unknown field, with
 * the same message.
 */
async function assertRequestLeavesOnModel(
  baseModelSqlv2: IBaseModelSqlV2,
  filters: FilterNode[],
) {
  const context = baseModelSqlv2.context;
  const model = baseModelSqlv2.model;
  const ownIds = new Set(
    (model.columns ?? (await model.getColumns())).map((c) => c.id),
  );
  const errors: string[] = [];

  const isOwn = async (colId: unknown) => {
    // A non-string id can stringify to a real one in the column cache key.
    if (typeof colId !== 'string') return false;
    if (ownIds.has(colId)) return true;
    const column = await Column.get(context, { colId });
    // A case-insensitive meta collation can match a variant of another id.
    if (column && column.id !== colId) return false;
    // unknown fk_column_id: verifyFilters 422s it; unknown fk_value_col_id: resolveDynamicFilterValue drops the leaf
    return !column || column.fk_model_id === model.id;
  };

  // `untrusted`: under a request group, so stored children it pulls in by id count as the request's.
  const visit = async (nodes: unknown, untrusted = false) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes as (FilterNode | FilterNode[])[]) {
      if (!node) continue;
      if (Array.isArray(node)) {
        await visit(node, untrusted);
        continue;
      }
      if (
        !untrusted &&
        ((node as Filter)[FILTER_STORED_BASE] ||
          (node as Filter)[FILTER_ENFORCED] ||
          (node as Filter)[FILTER_FROM_CONFIG])
      ) {
        continue;
      }
      if (node.is_group) {
        if (Array.isArray(node.children)) {
          await visit(node.children, untrusted);
        } else if (node.id) {
          await visit(
            await Filter.parentFilterList(context, { parentId: node.id }),
            true,
          );
        }
        continue;
      }
      for (const key of ['fk_column_id', 'fk_value_col_id'] as const) {
        if (node[key] && !(await isOwn(node[key]))) {
          errors.push(
            `Filter references a non-existent field (${key}: ${node[key]})`,
          );
        }
      }
    }
  };
  await visit(filters);

  if (errors.length) NcError.get(context).filterVerificationFailed(errors);
}

// Cast a formula's compiled SQL expression to text so empty-string comparisons
// (`<> ''` / `= ''`) survive when the underlying type isn't text — JSON_EXTRACT
// returns jsonb on PG and JSON on MySQL, which would otherwise produce a type-
// mismatch error. SQLite is already typeless-text for these expressions, but
// the explicit cast is a no-op there. See nocodb/nocodb#12695.
function formulaToTextCast(knex: any, expr: any) {
  const client = knex.clientType();
  if (client === 'pg') {
    return knex.raw('(?)::text', [expr]);
  }
  if (client.startsWith('mysql')) {
    return knex.raw('CAST((?) AS CHAR)', [expr]);
  }
  if (client === 'mssql') {
    // T-SQL has no `CAST(x AS TEXT)` target — `text` is the deprecated
    // legacy type and isn't a valid CAST target. `NVARCHAR(MAX)` is the
    // documented replacement.
    return knex.raw('CAST((?) AS NVARCHAR(MAX))', [expr]);
  }
  if (client === 'oracledb') {
    // Oracle has no TEXT type (ORA-00902).
    return knex.raw('CAST((?) AS VARCHAR2(4000))', [expr]);
  }
  return knex.raw('CAST((?) AS TEXT)', [expr]);
}

// Oracle: a STRING formula's compiled output is a CLOB — wrapFormulaWithMaxLength
// wraps every string formula in `SUBSTR(TO_CLOB(...), 1, n)`. A CLOB can't be an
// equality / ordering comparison key (ORA-22848: "cannot use CLOB type as
// comparison key"), so `<formula> = 'x'` fails. Narrow it to a VARCHAR2 for the
// comparison with DBMS_LOB.SUBSTR — the same proven CLOB→VARCHAR2 idiom used by
// oracleWidgetCategoryExpr (4000 = the SQL VARCHAR2 limit, far beyond any label).
// LIKE already accepts a CLOB operand, so only equality / ordering ops need this.
// Caller gates this to Oracle (`clientType() === 'oracledb'`); only the
// is-this-a-CLOB check (STRING formula) lives here, so a non-formula operand
// (e.g. a numeric Rollup) is returned untouched.
function oracleNarrowFormulaClobForCompare(
  knex: any,
  column: any,
  expr: any,
): any {
  if (
    column?.uidt === UITypes.Formula &&
    (column?.colOptions as any)?.parsed_tree?.dataType ===
      FormulaDataTypes.STRING
  ) {
    return knex.raw('DBMS_LOB.SUBSTR((?), 4000, 1)', [expr]);
  }
  return expr;
}

// like / nlike for a computed column — Formula, Rollup or Links, which re-enter
// parseConditionV2 with their compiled expression as customWhereClause and the
// search operand as a knex Raw: `knex.raw('?', [literal])` for a static filter,
// the column reference itself for a dynamic (field-to-field) one.
//
// Concatenating the wildcards in SQL covers both — a literal renders inline, and
// a reference stays a reference instead of being stringified into the literal
// `%"Needle"%`, which matched nothing (and on Rollup nlike reached
// `val.startsWith` and threw a 500). The expression is parenthesised because a
// Rollup's is a bare subquery builder that `??` splices in unwrapped, producing
// invalid SQL.
//
// Only a static operand escaped by the Formula/Rollup handler gets an ESCAPE
// clause; a column reference (same- or cross-table) is matched as stored.
function computedLikeClause(
  knex: any,
  expr: any,
  operand: Knex.Raw,
  { negate = false } = {},
): Knex.Raw {
  const pattern = ncLikePatternForRef(knex, operand);
  const not = negate ? 'not ' : '';
  const escape = ncIsLikeEscapedOperand(operand)
    ? ncLikeEscapeClause(knex)
    : '';
  if (knex.clientType() === 'pg') {
    return knex.raw(`(?)::text ${not}ilike ?`, [expr, pattern]);
  }
  if (knex.clientType() === 'oracledb') {
    return knex.raw(`UPPER((?)) ${not}like UPPER(?)${escape}`, [expr, pattern]);
  }
  return knex.raw(`(?) ${not}like ?${escape}`, [expr, pattern]);
}

function getLogicalOpMethod(filter: Filter) {
  switch (filter.logical_op?.toLowerCase()) {
    case 'or':
      return 'orWhere';
    case 'and':
      return 'andWhere';
    case 'not':
      return 'whereNot';
    default:
      return 'where';
  }
}

// A filter is disabled when the toggle-filter feature is enabled and its
// `enabled` flag is explicitly off. `enabled` may be a boolean or a 0/1 int
// depending on the DB driver, so both forms are treated as disabled.
function isFilterDisabled(
  filter: Filter | FilterType,
  supportToggle: boolean,
): boolean {
  return supportToggle && (filter.enabled === false || filter.enabled === 0);
}

// Resolve a btw/nbtw filter value into the [lower, upper] range that
// whereBetween/whereNotBetween expect. The value is normally a "lower,upper"
// CSV string, but a non-string value (array/number) can reach here via
// filterArrJson or the numeric coercion in the clause builder — guarding here
// keeps `.split` from throwing at query-compile time. An array is used as-is;
// anything else is stringified before splitting.
function extractArray(val: unknown): [Knex.Value, Knex.Value] {
  const arr = Array.isArray(val) ? val : `${val ?? ''}`.split(',');
  return [arr[0], arr[1]];
}

// Ops a blank value satisfies.
const BLANK_MATCHING_OPS = new Set<string>([
  'blank',
  'null',
  'empty',
  'notchecked',
  'neq',
  'nieq',
  'not',
  'nlike',
  'nallof',
  'nanyof',
  'isnot',
  'nbtw',
]);

// Legacy-path types that take `ieq` / `nieq` (plus text Formula / Rollup).
const IGNORE_CASE_EQ_LEGACY_UIDTS = new Set<UITypes>([
  UITypes.SingleLineText,
  UITypes.Email,
  UITypes.URL,
  UITypes.PhoneNumber,
]);

// Text types an app action's caller-supplied eq/neq may compare ignoring case.
const CASE_INSENSITIVE_UIDTS = new Set<UITypes>([
  UITypes.SingleLineText,
  UITypes.LongText,
  UITypes.Email,
  UITypes.URL,
  UITypes.PhoneNumber,
  UITypes.SingleSelect,
]);

// Text types that compile below rather than through FieldHandler (LongText
// does; its handler applies the same conversion).
const PLAIN_TEXT_UIDTS = new Set<UITypes>([
  UITypes.SingleLineText,
  UITypes.Email,
  UITypes.URL,
  UITypes.PhoneNumber,
]);

const parseConditionV2 = async (
  baseModelSqlv2: IBaseModelSqlV2,
  _filter: Filter | FilterType | FilterType[] | Filter[],
  aliasCount = { count: 0 },
  alias?,
  customWhereClause?,
  throwErrorIfInvalid = false,
): Promise<FilterOperationResult> => {
  // A stored (view, RLS, link) condition and its subtree compile as for a
  // signed-in user, so user formulas compare on emails (except in shared-base
  // sessions that can edit; see compilesStoredConditionWithEmails).
  if (
    !Array.isArray(_filter) &&
    (_filter as Filter)?.[FILTER_STORED_BASE] &&
    compilesStoredConditionWithEmails(
      baseModelSqlv2.context,
      !!(_filter as Filter).fk_rls_policy_id,
    )
  ) {
    baseModelSqlv2 = baseModelSqlv2.getNonPublicClone();
  }

  const knex = baseModelSqlv2.dbDriver;

  const context = baseModelSqlv2.context;

  let filter: Filter & { groupby?: boolean };
  if (!Array.isArray(_filter)) {
    if (!(_filter instanceof Filter)) {
      filter = new Filter(_filter as Filter);
    } else {
      filter = _filter;
    }
    if (!getModelContext(filter)) setModelContext(filter, context);
  }
  // A plan lookup, and this recurses per filter group: only resolve it when a
  // filter handled in this call is flagged disabled, the only case it decides.
  const supportToggle = (Array.isArray(_filter) ? _filter : [filter]).some(
    (f) => f && isFilterDisabled(f, true),
  )
    ? await Filter.supportToggle(baseModelSqlv2.context)
    : false;
  if (Array.isArray(_filter)) {
    // Drop null/undefined entries (e.g. a malformed `filterArr` such as
    // `[null]` spread in from a count/list query) and any disabled filters
    // before processing.
    const enabledFilters = _filter.filter(
      (f) => f && !isFilterDisabled(f, supportToggle),
    );

    const qbs = await Promise.all(
      enabledFilters.map((child) =>
        parseConditionV2(
          baseModelSqlv2,
          child,
          aliasCount,
          alias,
          undefined,
          throwErrorIfInvalid,
        ),
      ),
    );

    return {
      rootApply: (qbP) => {
        for (const qb1 of qbs) {
          qb1?.rootApply?.(qbP);
        }
      },
      clause: (qbP) => {
        qbP.where((qb) => {
          for (const [i, qb1] of Object.entries(qbs)) {
            if (qb1) {
              qb[getLogicalOpMethod(enabledFilters[i])](qb1.clause);
            }
          }
        });
      },
    };
  } else if (filter.is_group) {
    // Skip disabled filter groups entirely (cascade disable)
    if (isFilterDisabled(filter, supportToggle)) {
      return { clause: () => {}, rootApply: () => {} };
    }

    const children = await filter.getChildren();
    if (filter[FILTER_ENFORCED]) markEnforcedFilters(children);

    const qbs = await Promise.all(
      (children || []).map((child) =>
        parseConditionV2(
          baseModelSqlv2,
          child,
          aliasCount,
          alias,
          undefined,
          throwErrorIfInvalid,
        ),
      ),
    );

    return {
      rootApply: (qbP) => {
        for (const qb1 of qbs) {
          qb1?.rootApply?.(qbP);
        }
      },
      // A group's own logical op is applied by whoever joins it in (the array
      // branch above, or the sibling loop here) — never here as well. Applying
      // it at both ends is harmless for `and`/`or`, which are idempotent, but
      // it makes `not` cancel itself: `~not((A)~or(B))` compiled to
      // `not (not (A or B))` and silently returned the un-negated rows.
      clause: (qbP) => {
        qbP.where((qb) => {
          for (const [i, qb1] of Object.entries(qbs)) {
            if (qb1) {
              qb[getLogicalOpMethod(children[i])](qb1.clause);
            }
          }
        });
      },
    };
  } else {
    if (!filter.fk_column_id) return;

    // Skip disabled leaf filters
    if (isFilterDisabled(filter, supportToggle)) {
      return { clause: () => {}, rootApply: () => {} };
    }

    const rawClause = filter[FILTER_RAW_CLAUSE];
    if (rawClause) {
      return { clause: (qbP) => rawClause(qbP, alias) };
    }

    // handle group by filter separately,
    // `gb_eq` is equivalent to `eq` but for lookup it compares on aggregated value returns in group by api
    // aggregated value will be either json array or `___` separated string
    // `gb_null` is equivalent to `blank` but for lookup it compares on aggregated value is null
    if (
      (filter.comparison_op as any) === 'gb_eq' ||
      (filter.comparison_op as any) === 'gb_null'
    ) {
      filter.groupby = true;

      const column = await getRefColumnIfAlias(
        context,
        await filter.getColumn(),
      );

      if (!column) {
        if (throwErrorIfInvalid) {
          NcError.get(context).fieldNotFound(filter.fk_column_id);
        }
        return { clause: () => {}, rootApply: () => {} };
      }

      if (
        column.uidt === UITypes.Lookup ||
        column.uidt === UITypes.LinkToAnotherRecord
      ) {
        const model = await column.getModel();
        const lkQb = await generateLookupSelectQuery({
          baseModelSqlv2,
          alias: alias,
          model,
          column,
          getAlias: getAliasGenerator('__gb_filter_lk'),
        });
        return {
          rootApply: undefined,
          clause: (qb) => {
            if ((filter.comparison_op as any) === 'gb_eq')
              qb.where(knex.raw('?', [filter.value]) as any, lkQb.builder);
            else
              qb.whereNull(
                rawFromBuilder(knex, lkQb.builder).wrap('(', ')') as any,
              );
          },
        };
      } else {
        const isGbEq = (filter.comparison_op as any) === 'gb_eq';
        // A foreign key's empty group is NULL: `blank` also compares to ''
        const emptyOp = column.uidt === UITypes.ForeignKey ? 'null' : 'blank';
        // A belongs-to foreign key naming a trashed record groups as empty
        // (getGroupingKeyQuery): its group filters match the same rows
        const fkParent =
          column.fk_model_id === baseModelSqlv2.model.id
            ? await baseModelSqlv2.getTrashAwareFkGroupParent(column)
            : null;
        if (fkParent) {
          const plain = await parseConditionV2(
            baseModelSqlv2,
            new Filter({
              ...filter,
              comparison_op: isGbEq ? 'eq' : emptyOp,
            }),
            aliasCount,
            alias,
            undefined,
            throwErrorIfInvalid,
          );
          if (!plain) return plain;
          const live = () => fkParent.liveParent(alias).select(knex.raw('1'));
          return {
            rootApply: plain.rootApply,
            clause: (qb) =>
              qb.where((inner) => {
                if (isGbEq) inner.where(plain.clause).whereExists(live());
                else inner.where(plain.clause).orWhereNotExists(live());
              }),
          };
        }
        filter.comparison_op = isGbEq ? 'eq' : emptyOp;
        // if qrCode or Barcode replace it with value column
        if ([UITypes.QrCode, UITypes.Barcode].includes(column.uidt))
          filter.fk_column_id = await column
            .getColOptions<BarcodeColumn | QrCodeColumn>()
            .then((col) => col.fk_column_id);
      }
    }

    if (!filter.fk_column_id) {
      return;
    }

    const filterColumn = await filter.getColumn();
    if (!filterColumn) {
      if (throwErrorIfInvalid) {
        NcError.get(context).fieldNotFound(filter.fk_column_id);
      }
      return { clause: () => {}, rootApply: () => {} };
    }
    const column = await getRefColumnIfAlias(context, filterColumn);
    if (!column) {
      if (throwErrorIfInvalid) {
        NcError.get(context).fieldNotFound(filter.fk_column_id);
      }
      return { clause: () => {}, rootApply: () => {} };
    }

    // A field that reads a table hidden from the requester compares as blank,
    // except in conditions the server enforces (RLS policy, link condition).
    if (!filter[FILTER_ENFORCED] && (await readsHiddenTable(context, column))) {
      const matches = BLANK_MATCHING_OPS.has(filter.comparison_op);
      return {
        clause: (qb) => qb.whereRaw(matches ? '1 = 1' : '1 = 0'),
        rootApply: () => {},
      };
    }

    // Handle dynamic filters (field-to-field comparison):
    // resolve fk_value_col_id to a knex.ref() so the normal conditionV2
    // comparison logic compares column-to-column instead of column-to-literal.
    // Cross-table dynamic filters return a FilterOperationResult directly.
    if (filter.fk_value_col_id) {
      const resolved = await resolveDynamicFilterValue(
        context,
        knex,
        filter,
        column,
        alias,
        baseModelSqlv2,
        aliasCount,
      );
      if (resolved === false) {
        return { clause: () => {}, rootApply: () => {} };
      }
      // Cross-table dynamic filter — returns a complete FilterOperationResult
      if (typeof resolved === 'object') {
        return resolved;
      }
    }

    if (
      filter.case_insensitive === true &&
      allowsCaseInsensitiveFilters() &&
      !customWhereClause &&
      !filter.fk_value_col_id &&
      CASE_INSENSITIVE_UIDTS.has(column.uidt) &&
      (filter.comparison_op === 'eq' || filter.comparison_op === 'neq') &&
      typeof filter.value === 'string' &&
      filter.value.trim() !== '' &&
      ['pg', 'mysql', 'mysql2', 'sqlite3', 'oracledb'].includes(
        knex.clientType(),
      )
    ) {
      const field = alias
        ? `${alias}.${column.column_name}`
        : column.column_name;
      // an Oracle LongText is a CLOB, which `=` cannot compare
      const isClob =
        knex.clientType() === 'oracledb' && column.uidt === UITypes.LongText;
      const value = filter.value;
      const negate = filter.comparison_op === 'neq';
      return {
        rootApply: undefined,
        clause: (qb: Knex.QueryBuilder) => {
          ncWhereEqualsIgnoreCase(knex, qb, {
            field,
            val: value,
            negate,
            isClob,
          });
        },
      };
    }

    if (
      [
        UITypes.JSON,
        UITypes.LinkToAnotherRecord,
        UITypes.Lookup,
        UITypes.Decimal,
        UITypes.Number,
        UITypes.Rating,
        UITypes.Percent,
        UITypes.Currency,
        UITypes.Duration,
        UITypes.Year,
        UITypes.Time,
        UITypes.User,
        UITypes.CreatedBy,
        UITypes.LastModifiedBy,
        UITypes.DateTime,
        UITypes.Date,
        UITypes.CreatedTime,
        UITypes.LastModifiedTime,
        UITypes.UUID,
        UITypes.Checkbox,
        UITypes.Attachment,
        UITypes.MultiSelect,
        UITypes.SingleSelect,
        UITypes.LongText,
      ].includes(column.uidt) ||
      ([UITypes.Rollup, UITypes.Formula, UITypes.Links].includes(column.uidt) &&
        !customWhereClause)
    ) {
      return FieldHandler.fromBaseModel(baseModelSqlv2).applyFilter(
        filter,
        column,
        {
          alias,
          conditionParser: parseConditionV2,
          depth: aliasCount,
          context,
          throwErrorIfInvalid,
          customWhereClause,
        },
      );
    }
    const formulaDateUidt =
      column.uidt === UITypes.Formula &&
      customWhereClause &&
      getEquivalentUIType({ formulaColumn: column });
    if (
      formulaDateUidt === UITypes.DateTime ||
      formulaDateUidt === UITypes.Date
    ) {
      // a date-only group key is its wall date: expand it by that day, as a
      // Date column does (a 1-minute window loses its end on a pg `date`)
      if (
        filter.groupby &&
        formulaDateUidt === UITypes.Date &&
        typeof filter.value === 'string' &&
        /^\d{4}-\d{2}-\d{2}/.test(filter.value)
      ) {
        filter.value = filter.value.slice(0, 10);
      }
      return FieldHandler.fromBaseModel(baseModelSqlv2).applyFilter(
        filter,
        setModelContext(
          new Column({
            ...column,
            // a date-only result compares by its own day
            uidt: formulaDateUidt,
          }),
          context,
        ),
        {
          alias,
          conditionParser: parseConditionV2,
          depth: aliasCount,
          context,
          throwErrorIfInvalid,
          customWhereClause: knex.raw('(?)', [customWhereClause]),
        },
      );
    }

    // a rollup returning a date compares as one
    if (column.uidt === UITypes.Rollup && customWhereClause) {
      const rollupResultUidt = getRollupResultUidt({
        uidt: column.uidt,
        colOptions: await column.getColOptions<RollupColumn>(),
      });
      if (
        rollupResultUidt === UITypes.Date ||
        rollupResultUidt === UITypes.DateTime
      ) {
        return FieldHandler.fromBaseModel(baseModelSqlv2).applyFilter(
          filter,
          setModelContext(
            new Column({
              ...column,
              uidt: rollupResultUidt,
            }),
            context,
          ),
          {
            alias,
            conditionParser: parseConditionV2,
            depth: aliasCount,
            context,
            throwErrorIfInvalid,
            // the date handlers bind it with `??`, which leaves a subquery
            // unparenthesised
            customWhereClause: knex.raw('?', [customWhereClause]),
          },
        );
      }
    }

    {
      if (
        filter.comparison_op === 'empty' ||
        filter.comparison_op === 'notempty'
      )
        filter.value = '';
      let _field = sanitize(
        customWhereClause
          ? filter.value
          : alias
          ? `${alias}.${column.column_name}`
          : column.column_name,
      );
      let _val = customWhereClause
        ? customWhereClause
        : PLAIN_TEXT_UIDTS.has(column.uidt)
        ? ncTextFilterValue(filter.value)
        : filter.value;
      handleCurrentUserFilter(context, {
        column,
        filter,
        setVal: (val) => {
          if (customWhereClause) {
            _field = val;
          } else {
            _val = val;
          }
        },
      });

      // get column name for CreateTime, LastModifiedTime
      column.column_name = await getColumnName(context, column);

      // compares case-sensitively on MySQL, as a string formula does
      const isTextRollup =
        column.uidt === UITypes.Rollup &&
        getRollupResultUidt({
          uidt: column.uidt,
          colOptions: await column.getColOptions<RollupColumn>(),
        }) === UITypes.SingleLineText;

      const isIgnoreCaseEq =
        filter.comparison_op === 'ieq' || filter.comparison_op === 'nieq';
      if (
        isIgnoreCaseEq &&
        !(
          IGNORE_CASE_EQ_LEGACY_UIDTS.has(column.uidt) ||
          isTextRollup ||
          (column.uidt === UITypes.Formula &&
            (await column.getColOptions<FormulaColumn>())?.getParsedTree()
              ?.dataType === FormulaDataTypes.STRING)
        )
      ) {
        NcError.get(context).unsupportedFilterOperation(filter.comparison_op);
      }

      return {
        rootApply: undefined,
        clause: (qb: Knex.QueryBuilder) => {
          let [field, val] = [_field, _val];

          // based on custom where clause(builder), we need to change the field and val
          // todo: refactor this to use a better approach to make it more readable and clean
          let genVal = customWhereClause ? field : val;

          if (
            isNumericCol(column.uidt) &&
            typeof genVal === 'string' &&
            !isNaN(+genVal)
          ) {
            // convert to number
            genVal = +genVal;
          }

          // if customWhereClause(builder) is provided, replace field with raw value
          // or assign value to val
          if (customWhereClause) {
            field = knex.raw('?', [genVal]);
          } else {
            val = genVal;
          }

          switch (filter.comparison_op) {
            case 'eq': {
              // Date/DateTime/CreatedTime/LastModifiedTime + Formula-with-
              // DateTime-equivalent (when customWhereClause is set) all
              // route through FieldHandler above. MySQL's `column.ct` date
              // branch is dead too — those uidts route. What reaches here:
              //   - MySQL string columns → BINARY for case-sensitive compare
              //   - Rollup / Links with customWhereClause → plain eq
              //   - Everything else → generic plain eq
              const isMysqlClient =
                knex.clientType() === 'mysql2' || knex.clientType() === 'mysql';
              // mysql compares strings case-insensitively; BINARY keeps `eq`
              // case-sensitive, as the binding form below does
              const binaryEq =
                isMysqlClient &&
                !(
                  [UITypes.Rollup, UITypes.Links].includes(column.uidt) &&
                  !isTextRollup
                );
              // A value holding `\` before `?` loses the backslash to the
              // escape round-trip in execAndParse, comparing as the escaped
              // form — inline it as `?`-free SQL instead (#10249).
              const literal = escapeSafeLiteral(knex, val);
              if (literal) {
                qb = qb.where(
                  knex.raw(`${binaryEq ? 'BINARY ' : ''}?? = ${literal}`, [
                    field,
                  ]),
                );
                break;
              }
              if (isMysqlClient) {
                if (!binaryEq) {
                  qb = qb.where(field, val);
                } else {
                  qb = qb.where(knex.raw('BINARY ?? = ?', [field, val]));
                }
              } else if (knex.clientType() === 'oracledb') {
                // Oracle: `val` holds a STRING formula's CLOB expression — narrow
                // it so `'x' = <formula>` isn't a CLOB equality key (ORA-22848).
                qb = qb.where(
                  field,
                  oracleNarrowFormulaClobForCompare(knex, column, val),
                );
              } else {
                qb = qb.where(field, val);
              }
              break;
            }
            case 'neq':
            case 'not':
              // JSON / Rating / Number / Decimal / Percent / User /
              // Currency / Duration / Year / Time route to FieldHandler —
              // only Rollup-CWC / Links-CWC reach here.
              if (knex.clientType() === 'mysql2') {
                if (
                  [UITypes.Rollup, UITypes.Links].includes(column.uidt) &&
                  !isTextRollup
                ) {
                  qb = qb.where((nestedQb) => {
                    nestedQb.whereNot(field, val);
                    if (column.uidt !== UITypes.Links)
                      nestedQb.orWhereNull(customWhereClause ? _val : _field);
                  });
                } else {
                  qb = qb.where((nestedQb) => {
                    nestedQb.where(knex.raw('BINARY ?? != ?', [field, val]));
                    nestedQb.orWhereNull(customWhereClause ? _val : _field);
                  });
                }
              } else {
                // Oracle: narrow a STRING formula's CLOB so `<> 'x'` isn't a
                // CLOB comparison key (ORA-22848). IS NULL still accepts a CLOB,
                // so only the whereNot operand changes.
                const cmpVal =
                  knex.clientType() === 'oracledb'
                    ? oracleNarrowFormulaClobForCompare(knex, column, val)
                    : val;
                qb = qb.where((nestedQb) => {
                  nestedQb.whereNot(field, cmpVal);
                  if (column.uidt !== UITypes.Links)
                    nestedQb.orWhereNull(customWhereClause ? _val : _field);
                });
              }
              break;
            case 'ieq':
            case 'nieq':
              // on the computed-column pass `val` is the expression and
              // `genVal` the literal
              ncWhereEqualsIgnoreCase(knex, qb, {
                field: customWhereClause
                  ? knex.clientType() === 'oracledb'
                    ? oracleNarrowFormulaClobForCompare(knex, column, val)
                    : val
                  : field,
                val: customWhereClause ? genVal : val,
                negate: filter.comparison_op === 'nieq',
              });
              break;
            case 'like':
              // JSON / Attachment route to FieldHandler above. The two operand
              // layouts are handled separately: on the computed-column pass
              // (Formula/Rollup/Links) `val` is the compiled expression, while on
              // a plain column it is the search term. Sharing one branch made the
              // computed pass compare backwards — see computedLikeClause.
              if (customWhereClause && ncIsKnexRawOrRef(filter.value)) {
                qb = qb.where(
                  computedLikeClause(knex, val, filter.value as any),
                );
              } else if (!customWhereClause && ncIsKnexRawOrRef(val)) {
                // Dynamic field-to-field: val is a column reference. Concatenate
                // the wildcards in SQL so the reference isn't stringified into a
                // literal (which would never match).
                const pattern = ncLikePatternForRef(knex, val);
                if (knex.clientType() === 'pg') {
                  qb = qb.where(knex.raw('??::text ilike ?', [field, pattern]));
                } else if (knex.clientType() === 'oracledb') {
                  qb = qb.where(
                    knex.raw('UPPER(??) like UPPER(?)', [field, pattern]),
                  );
                } else {
                  qb = qb.where(knex.raw('?? like ?', [field, pattern]));
                }
              } else if (!val) {
                // val is empty -> all values including empty strings but NULL
                qb.where(field, '');
                qb.orWhereNotNull(field);
              } else {
                val = ncLikeContainsPattern(knex, val);
                const escape = ncLikeEscapeClause(knex);
                if (knex.clientType() === 'pg') {
                  qb = qb.where(knex.raw('??::text ilike ?', [field, val]));
                } else if (knex.clientType() === 'oracledb') {
                  qb = qb.where(
                    knex.raw(`UPPER(??) like UPPER(?)${escape}`, [field, val]),
                  );
                } else {
                  qb = qb.where(knex.raw(`?? like ?${escape}`, [field, val]));
                }
              }
              break;
            case 'nlike':
              // JSON / Attachment route to FieldHandler above.
              // Same two operand layouts as `like` above.
              if (customWhereClause && ncIsKnexRawOrRef(filter.value)) {
                // Computed column — mirror of `like` above.
                qb.where((nestedQb) => {
                  nestedQb.where(
                    computedLikeClause(knex, val, filter.value as any, {
                      negate: true,
                    }),
                  );
                  // a non-matching filter should still surface empty/null
                  // expressions; both terms cast so a numeric Rollup doesn't
                  // hit a type error comparing to ''
                  nestedQb.orWhereRaw('? = ?', [
                    formulaToTextCast(knex, val),
                    '',
                  ]);
                  nestedQb.orWhereRaw('(?) is null', [val]);
                });
              } else if (!customWhereClause && ncIsKnexRawOrRef(val)) {
                // Dynamic field-to-field: val is a column reference. Concatenate
                // the wildcards in SQL so the reference isn't stringified into a
                // literal (which would never match).
                const pattern = ncLikePatternForRef(knex, val);
                qb.where((nestedQb) => {
                  if (knex.clientType() === 'pg') {
                    nestedQb.where(
                      knex.raw('??::text not ilike ?', [field, pattern]),
                    );
                  } else if (knex.clientType() === 'oracledb') {
                    nestedQb.whereNot(
                      knex.raw('UPPER(??) like UPPER(?)', [field, pattern]),
                    );
                  } else {
                    nestedQb.whereNot(knex.raw('?? like ?', [field, pattern]));
                  }
                  // a non-matching (non-empty) filter should still surface
                  // empty/null values
                  nestedQb.orWhere(field, '');
                  nestedQb.orWhereNull(field);
                });
              } else if (!val) {
                // val is empty -> all values including NULL but empty strings
                qb.whereNot(field, '');
                qb.orWhereNull(field);
              } else {
                val = ncLikeContainsPattern(knex, val);
                const escape = ncLikeEscapeClause(knex);
                qb.where((nestedQb) => {
                  if (knex.clientType() === 'pg') {
                    nestedQb.where(
                      knex.raw('??::text not ilike ?', [field, val]),
                    );
                  } else if (knex.clientType() === 'oracledb') {
                    // Case-insensitive to match pg/MySQL — see `like` above.
                    nestedQb.whereNot(
                      knex.raw(`UPPER(??) like UPPER(?)${escape}`, [
                        field,
                        val,
                      ]),
                    );
                  } else {
                    nestedQb.whereNot(
                      knex.raw(`?? like ?${escape}`, [field, val]),
                    );
                  }
                  if (val !== '%%') {
                    // if value is not empty, empty or null should be included
                    nestedQb.orWhere(field, '');
                    nestedQb.orWhereNull(field);
                  } else {
                    // if value is empty, then only null is included
                    nestedQb.orWhereNull(field);
                  }
                });
              }
              break;
            // MultiSelect/SingleSelect handlers consume allof/anyof/nallof/
            // nanyof via FieldHandler (early-route above). Plain string columns
            // — SingleLineText/Email/URL/PhoneNumber/etc. — and other types
            // that are NOT in the early-route list still need the comma-CSV
            // membership check here, otherwise the filter falls through to
            // the end of the switch with no condition and silently returns
            // every row (or zero, depending on logical_op). RLS uses `anyof`
            // on a SingleLineText OwnedBy column with a CSV of allowed user
            // ids, so dropping these cases caused RLS to deny everything.
            case 'allof':
            case 'anyof':
            case 'nallof':
            case 'nanyof': {
              const condition = (builder: Knex.QueryBuilder) => {
                let items = ncSplitFilterValue(val, filter.comparison_op);
                if (
                  ['mysql2', 'mysql'].includes(knex.clientType()) &&
                  ['enum', 'set'].includes(column.dt?.toLowerCase())
                ) {
                  items = items.map((item) => item.trimEnd());
                }
                for (let i = 0; i < items?.length; i++) {
                  let sql: string;
                  const bindings = [
                    field,
                    `%,${items[i]},%`,
                    field,
                    `%, ${items[i]},%`,
                  ];
                  if (knex.clientType() === 'pg') {
                    sql =
                      "((',' || ??::text || ',') ilike ? OR (',' || ??::text || ',') ilike ?)";
                  } else if (knex.clientType() === 'sqlite3') {
                    sql =
                      "((',' || ?? || ',') like ? OR (',' || ?? || ',') like ?)";
                  } else if (knex.clientType() === 'mssql') {
                    // T-SQL: `+` is the string concat operator; CONCAT() also
                    // works but `+` keeps the cast contract identical to pg.
                    sql =
                      "((',' + CAST(?? AS NVARCHAR(MAX)) + ',') like ? OR (',' + CAST(?? AS NVARCHAR(MAX)) + ',') like ?)";
                  } else {
                    sql =
                      "(CONCAT(',', ??, ',') like ? OR CONCAT(',', ??, ',') like ?)";
                  }
                  if (i === 0) {
                    builder = builder.where(knex.raw(sql, bindings));
                  } else {
                    if (
                      filter.comparison_op === 'allof' ||
                      filter.comparison_op === 'nallof'
                    ) {
                      builder = builder.andWhere(knex.raw(sql, bindings));
                    } else {
                      builder = builder.orWhere(knex.raw(sql, bindings));
                    }
                  }
                }
              };
              if (
                filter.comparison_op === 'allof' ||
                filter.comparison_op === 'anyof'
              ) {
                qb = qb.where(condition);
              } else {
                qb = qb.whereNot(condition).orWhereNull(field);
              }
              break;
            }
            case 'gt':
              qb = qb.where(field, customWhereClause ? '<' : '>', val);
              break;
            case 'ge':
            case 'gte':
              qb = qb.where(field, customWhereClause ? '<=' : '>=', val);
              break;
            case 'lt':
              qb = qb.where(field, customWhereClause ? '>' : '<', val);
              break;
            case 'le':
            case 'lte':
              qb = qb.where(field, customWhereClause ? '>=' : '<=', val);
              break;
            case 'in': {
              // Formula/Rollup/Links: `val` is the computed expression and the
              // list is the filter value — `val.split` used to yield undefined.
              let target = field;
              let list = val;
              if (customWhereClause) {
                target = knex.raw('(?)', [
                  knex.clientType() === 'oracledb'
                    ? oracleNarrowFormulaClobForCompare(knex, column, val)
                    : val,
                ]);
                list = filter.value;
              }
              qb = qb.whereIn(
                target,
                Array.isArray(list) ? list : `${list ?? ''}`.split(','),
              );
              break;
            }
            case 'is':
              if (filter.value === 'null' || filter.value === null)
                qb = qb.whereNull(customWhereClause || field);
              else if (filter.value === 'notnull')
                qb = qb.whereNotNull(customWhereClause || field);
              else if (filter.value === 'empty')
                qb = qb.where(customWhereClause || field, '');
              else if (filter.value === 'notempty')
                qb = qb
                  .whereNot(customWhereClause || field, '')
                  .orWhereNull(field);
              else if (filter.value === 'true')
                qb = qb.where(customWhereClause || field, true);
              else if (filter.value === 'false')
                qb = qb.where(customWhereClause || field, false);
              break;
            case 'isnot':
              if (filter.value === 'null')
                qb = qb.whereNotNull(customWhereClause || field);
              else if (filter.value === 'notnull')
                qb = qb.whereNull(customWhereClause || field);
              else if (filter.value === 'empty')
                qb = qb.whereNot(customWhereClause || field, '');
              else if (filter.value === 'notempty')
                qb = qb.where(customWhereClause || field, '');
              else if (filter.value === 'true')
                qb = qb.whereNot(customWhereClause || field, true);
              else if (filter.value === 'false')
                qb = qb.whereNot(customWhereClause || field, false);
              break;
            case 'empty':
              // A non-text formula cannot hold '' (PG/MSSQL reject the compare),
              // so empty is blank's IS NULL here, as in the `blank` branch below.
              if (
                column.uidt === UITypes.Formula &&
                (column?.colOptions as any).parsed_tree?.dataType !==
                  FormulaDataTypes.STRING
              ) {
                qb = qb.whereNull(customWhereClause || field);
                break;
              }
              if (column.uidt === UITypes.Formula) {
                [field, val] = [val, field];
              }
              qb = qb.where(field, val);
              break;
            case 'notempty':
              // Non-text formula: notempty is notblank's IS NOT NULL.
              if (
                column.uidt === UITypes.Formula &&
                (column?.colOptions as any).parsed_tree?.dataType !==
                  FormulaDataTypes.STRING
              ) {
                qb = qb.whereNotNull(customWhereClause || field);
                break;
              }
              // Oracle stores '' as NULL, so no row can hold the empty string —
              // excluding '' excludes nothing and every row qualifies. The
              // generic `<> '' OR IS NULL` shape would instead match only NULL
              // rows (`field <> NULL` is never true), so it silently drops all
              // non-null values. Mirror GenericFieldHandler.filterNotempty's
              // Oracle branch and match every row. (`1 = 1`, not `TRUE` —
              // Oracle has no boolean literal before 23ai.)
              if (knex.clientType() === 'oracledb') {
                qb = qb.whereRaw('1 = 1');
                break;
              }
              if (column.uidt === UITypes.Formula) {
                [field, val] = [val, field];
              }
              qb = qb.whereNot(field, val).orWhereNull(field);
              break;
            case 'null':
              qb = qb.whereNull(customWhereClause || field);
              break;
            case 'notnull':
              qb = qb.whereNotNull(customWhereClause || field);
              break;
            case 'blank':
              // Attachment / JSON / Date-family / numerics route to
              // FieldHandler — only Formula-with-CWC and string-like
              // columns (SingleLineText, LongText, Email, PhoneNumber,
              // URL, Colour) reach here.
              // Oracle stores '' as NULL, so the IS [NOT] NULL check alone is
              // complete there — the empty-string arm is never true for
              // `blank`, evaluates UNKNOWN for `notblank` (`NOT (x = NULL)`)
              // which would filter out every row, and throws ORA-00932 on
              // CLOB (LongText) columns.
              if (column.uidt === UITypes.Formula) {
                qb = qb.whereNull(customWhereClause || field);
                if (
                  (column?.colOptions as any).parsed_tree?.dataType ===
                    FormulaDataTypes.STRING &&
                  knex.clientType() !== 'oracledb'
                ) {
                  // The formula's compiled SQL may return non-text types — e.g.
                  // JSON_EXTRACT yields jsonb on PG and JSON on MySQL. A direct
                  // `<> ''` then errors with a type mismatch. Cast to text so
                  // the empty-string check is type-safe regardless of the
                  // underlying SQL type. Cf. nocodb/nocodb#12695.
                  qb = qb.orWhere(
                    formulaToTextCast(knex, customWhereClause || field),
                    '',
                  );
                }
              } else {
                qb = qb.whereNull(customWhereClause || field);
                if (
                  !isNumericCol(column.uidt) &&
                  ![
                    UITypes.Date,
                    UITypes.CreatedTime,
                    UITypes.LastModifiedTime,
                    UITypes.DateTime,
                    UITypes.Time,
                  ].includes(column.uidt) &&
                  knex.clientType() !== 'oracledb'
                ) {
                  qb = qb.orWhere(field, '');
                }
              }
              break;
            case 'notblank':
              // Attachment / JSON / Date-family route to FieldHandler.
              // Oracle: see the `blank` note — IS NOT NULL alone is complete.
              if (column.uidt === UITypes.Formula) {
                qb = qb.whereNotNull(customWhereClause || field);
                if (
                  (column?.colOptions as any).parsed_tree?.dataType ===
                    FormulaDataTypes.STRING &&
                  knex.clientType() !== 'oracledb'
                ) {
                  // See `blank` branch above for the rationale.
                  qb = qb.whereNot(
                    formulaToTextCast(knex, customWhereClause || field),
                    '',
                  );
                }
              } else {
                qb = qb.whereNotNull(customWhereClause || field);
                if (
                  !isNumericCol(column.uidt) &&
                  ![
                    UITypes.Date,
                    UITypes.DateTime,
                    UITypes.CreatedTime,
                    UITypes.LastModifiedTime,
                    UITypes.Time,
                  ].includes(column.uidt) &&
                  knex.clientType() !== 'oracledb'
                ) {
                  qb = qb.whereNot(field, '');
                }
              }
              break;
            case 'checked':
              qb = qb.where(customWhereClause || field, true);
              break;
            case 'notchecked':
              qb = qb.where((grpdQb) => {
                grpdQb
                  .whereNull(customWhereClause || field)
                  .orWhere(customWhereClause || field, false);
              });
              break;
            case 'btw':
              // `val` is normally a "lower,upper" CSV string; extractArray
              // guards against a non-string value reaching `.split` and passes
              // an array straight through (whereBetween already wants
              // [lower, upper]).
              // with customWhereClause, `field` holds the bounds and `val` the column
              qb = customWhereClause
                ? qb.whereBetween(val, extractArray(genVal))
                : qb.whereBetween(field, extractArray(val));
              break;
            case 'nbtw':
              qb = customWhereClause
                ? qb.whereNotBetween(val, extractArray(genVal))
                : qb.whereNotBetween(field, extractArray(val));
              break;
            // `isWithin` is date-only (pastWeek/Month/Year/NumberOfDays and
            // nextWeek/Month/Year/NumberOfDays). DateTime/Date/CreatedTime/
            // LastModifiedTime all route through DateTimeGeneralHandler.filter
            // which implements isWithin via comparisonBetween, so this case
            // is unreachable here.
          }
        },
      };
    }
  }
};

/**
 * Resolve dynamic filter value column reference.
 * When fk_value_col_id is set, replaces filter.value with a knex.ref()
 * pointing to the target column, so the normal conditionV2 comparison
 * logic produces column-to-column SQL (e.g. "FieldA" = "FieldB").
 *
 * Returns:
 *  - true: same-table — filter.value replaced with knex.ref(), caller continues normal flow
 *  - false: cannot resolve — caller should skip (empty clause)
 *  - FilterOperationResult: cross-table — caller returns this directly
 *
 * Link / Lookup-of-Link columns compare linked records; other virtual
 * columns (Rollup, Formula, etc.) are not supported.
 */
async function resolveDynamicFilterValue(
  context: NcContext,
  knex: Knex,
  filter: Filter,
  filterColumn: Column,
  alias?: string,
  baseModelSqlv2?: IBaseModelSqlV2,
  aliasCount?: { count: number },
): Promise<boolean | FilterOperationResult> {
  // Link conditions run on the related model, but a "current record" value
  // column belongs to the link's own table — resolve it in the stored filter's
  // base. Request-supplied filters only ever resolve in the request base.
  const storedBase = filter[FILTER_STORED_BASE];
  const filterContext =
    storedBase && storedBase !== context.base_id
      ? { ...context, base_id: storedBase }
      : context;
  const valueColumn =
    (await Column.get(filterContext, { colId: filter.fk_value_col_id })) ??
    (filterContext !== context
      ? await Column.get(context, { colId: filter.fk_value_col_id })
      : null);
  if (!valueColumn) {
    return false;
  }

  // Link / Lookup-of-Link on both sides: match on the linked record itself.
  if (isLinkedRecordColumn(valueColumn) && isLinkedRecordColumn(filterColumn)) {
    if (!baseModelSqlv2 || !aliasCount) return false;
    return resolveLinkedRecordDynamicFilter(
      valueColumn.context,
      knex,
      filter,
      filterColumn,
      valueColumn,
      alias,
      baseModelSqlv2,
      aliasCount,
    );
  }

  // Virtual columns (Lookup, Rollup, Formula, etc.) don't have a physical
  // DB column — skip so the filter is silently ignored rather than producing
  // invalid SQL.
  if (isVirtualCol(valueColumn)) {
    return false;
  }

  // Same-table: simple column ref
  // Skip when a source row is pinned — self-referencing links need the
  // cross-table EXISTS path to pin the comparison to a specific linked row.
  if (
    valueColumn.fk_model_id === filterColumn.fk_model_id &&
    !filter[FILTER_CROSS_TABLE_ROW_ID]
  ) {
    const valueField = alias
      ? `${alias}.${valueColumn.column_name}`
      : valueColumn.column_name;

    filter.value = knex.ref(valueField) as any;
    return true;
  }

  // Cross-table: need baseModelSqlv2 to build subquery
  if (!baseModelSqlv2 || !aliasCount) {
    return false;
  }

  return resolveCrossTableDynamicFilter(
    knex,
    filter,
    filterColumn,
    valueColumn,
    alias,
    baseModelSqlv2,
    aliasCount,
  );
}

/**
 * Build a cross-table dynamic filter.
 * Generates an EXISTS subquery on the value column's table and delegates
 * the comparison to parseConditionV2 so all operators are supported.
 *
 * No LTAR join is needed — the value column's table is known from
 * valueColumn.fk_model_id. The EXISTS simply checks whether any record
 * in the related table satisfies: relatedTable.valueCol <op> sourceTable.filterCol.
 */
async function resolveCrossTableDynamicFilter(
  knex: Knex,
  filter: Filter,
  filterColumn: Column,
  valueColumn: Column,
  alias: string | undefined,
  baseModelSqlv2: IBaseModelSqlV2,
  aliasCount: { count: number },
): Promise<false | FilterOperationResult> {
  const relatedModel = await valueColumn.getModel();
  if (!relatedModel) {
    return false;
  }
  await relatedModel.getColumns();

  const relatedBaseModel = await Model.getBaseModelSQL(valueColumn.context, {
    model: relatedModel,
    dbDriver: baseModelSqlv2.dbDriver,
  });

  const relatedAlias = `__nc_df${aliasCount.count++}`;

  // EXISTS (SELECT 1 FROM relatedTable WHERE pk = rowId AND <comparison> AND <soft-delete>)
  const existsQb = knex(
    relatedBaseModel.getTnPath(relatedModel.table_name, relatedAlias),
  ).select(knex.raw('1'));

  // Filter to the specific source row when rowId is available
  // (set by replaceDynamicFieldWithValue in EE for cross-table filters)
  //
  // crossTableRowId is the parent/reference row's PK.
  // relatedModel is always the parent/reference table here because:
  // - fk_value_col_id can only point to source or reference table columns
  // - same-table columns are resolved inline by replaceDynamicFieldWithValue
  // - so cross-table always means the value column is in the reference table
  const crossTableRowId = filter[FILTER_CROSS_TABLE_ROW_ID];

  // Without a row context or primary keys the EXISTS would match ANY row in
  // the related table, producing meaningless results. Silently skip.
  if (!crossTableRowId || !relatedModel.primaryKeys?.length) {
    return false;
  }

  const pkWhere = _wherePk(relatedModel.primaryKeys, crossTableRowId);
  if (typeof pkWhere === 'function') {
    existsQb.where(pkWhere);
  } else {
    // Qualify PK columns with the alias
    for (const [col, val] of Object.entries(pkWhere)) {
      existsQb.where(`${relatedAlias}.${col}`, val);
    }
  }

  const softDeleteFilter = await getAliasedSoftDeleteFilter(
    relatedBaseModel,
    relatedAlias,
  );
  if (softDeleteFilter) {
    existsQb.where(softDeleteFilter);
  }

  // Delegate comparison to parseConditionV2 — supports all operators/types.
  // Keep the original filterColumn as fk_column_id and reference the value
  // column (in the related table) as the literal value. This preserves the
  // original operator direction so asymmetric ops (gt, lt, gte, lte, like)
  // are not accidentally inverted.
  const valueColumnRef = knex.raw('??.??', [
    relatedAlias,
    valueColumn.column_name,
  ]) as any;

  const comparisonFilter = new Filter({
    ...filter,
    fk_column_id: filterColumn.id,
    fk_model_id: filterColumn.fk_model_id,
    fk_value_col_id: null,
  });
  comparisonFilter.value = valueColumnRef;

  // Always qualify the source column — when alias is undefined, unqualified
  // column names inside the EXISTS resolve to the inner table first, which
  // produces wrong results if both tables share a column name.
  const sourceAlias =
    alias || baseModelSqlv2.getTnPath(baseModelSqlv2.model.table_name);

  const compResult = await parseConditionV2(
    baseModelSqlv2,
    comparisonFilter,
    aliasCount,
    sourceAlias,
  );
  compResult.clause(existsQb);

  return {
    clause: (qb: Knex.QueryBuilder) => {
      qb.whereExists(existsQb);
    },
    rootApply: (qb: Knex.QueryBuilder) => {
      compResult.rootApply?.(qb);
    },
  };
}

// Tables whose RLS is being compiled up the current async chain. Scoped to the
// chain, not the request, so sibling compiles of the same table never collide.
const rlsCompileScope = new AsyncLocalStorage<ReadonlySet<string>>();

// Restrict a related-table read to the rows its RLS lets the requester see.
// A policy that reaches back into a table already being compiled (a Rollup
// over a self-link, or two policies that roll up each other) hides those rows
// instead of recursing.
export async function applyRelatedRls(
  baseModel: IBaseModelSqlV2,
  qb: Knex.QueryBuilder,
  alias?: string,
) {
  const tableId = baseModel.model.id;
  const active = rlsCompileScope.getStore();
  if (active?.has(tableId)) {
    qb.whereRaw('1 = 0');
    return;
  }
  const rlsConditions = await baseModel.getRlsConditions();
  if (!rlsConditions.length) return;
  await rlsCompileScope.run(new Set(active).add(tableId), () =>
    conditionV2(
      baseModel,
      [new Filter({ children: rlsConditions, is_group: true })],
      qb,
      alias,
    ),
  );
}

export async function extractLinkRelFiltersAndApply(_: {
  qb: Knex.QueryBuilder & Knex.QueryInterface;
  column: Column<any>;
  alias?: string;
  table: Model;
  context: NcContext;
  baseModel: IBaseModelSqlV2;
}) {
  // do nothing, it's just a placeholder
}

// A Lookup/Rollup's own link conditions; EE only.
export async function getLinkRelFilters(_: {
  column: Column<any>;
  table: Model;
  context: NcContext;
}): Promise<Filter[]> {
  return [];
}
