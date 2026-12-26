import {
  extractFilterFromXwhere,
  FormulaDataTypes,
  getRollupResultUidt,
  isBtLikeV2Junction,
  isFieldTrackingLmbCol,
  isFieldTrackingLmtCol,
  isLinksOrLTAR,
  isMMOrMMLike,
  isVirtualCol,
  UITypes,
} from 'nocodb-sdk';
import type { ClientType } from 'nocodb-sdk';
import type { Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import type { IBaseModelSqlV2 } from '~/db/IBaseModelSqlV2';
import type {
  BarcodeColumn,
  FormulaColumn,
  LinkToAnotherRecordColumn,
  QrCodeColumn,
  RollupColumn,
} from '~/models';
import { DBQueryClient } from '~/dbQueryClient';
import {
  escapeBindingPlaceholders,
  rawFromBuilder,
  sanitize,
} from '~/helpers/sqlSanitize';
import conditionV2 from '~/db/conditionV2';
import { getSearchFilters } from '~/db/search';
import {
  lmbFieldQueryBuilder,
  lmtFieldQueryBuilder,
} from '~/db/formulav2/lmtFieldQueryBuilder';
import generateLookupSelectQuery, {
  getDisplayValueOfRefTable,
} from '~/db/generateLookupSelectQuery';
import genRollupSelectv2 from '~/db/genRollupSelectv2';
import { NcError } from '~/helpers/catchError';
import {
  applyPaginate,
  extractSortsObject,
  getAliasedSoftDeleteFilter,
  getAs,
  getColumnName,
} from '~/helpers/dbHelpers';
import { BaseUser, Column, Filter, Model, Sort, View } from '~/models';
import { isSharedViewAccess } from '~/helpers/accessSource';
import { getViewExposedColumnIds } from '~/helpers/viewVisibleColumns';
import { setModelContext } from '~/helpers/modelContext';
import { getAliasGenerator } from '~/utils';
import { extractDisplayNameFromEmail } from '~/utils/emailUtils';
import {
  getDataQueryTimeout,
  NC_DISABLE_GROUP_BY_LIMIT,
} from '~/utils/nc-config';

// PR review fix #2: Shared helper for UUID group-by to avoid 4x code duplication.
// Casts UUID to text on PostgreSQL (avoids type mismatch), passes through on other DBs.
const buildUuidGroupBySelector = ({
  baseModel,
  columnName,
  alias,
}: {
  baseModel: IBaseModelSqlV2;
  columnName: string;
  alias: string;
}) => {
  if (baseModel.isPg) {
    return baseModel.dbDriver.raw('(??)::text as ??', [columnName, alias]);
  }
  return baseModel.dbDriver.raw('?? as ??', [columnName, alias]);
};

// Oracle TIMESTAMP WITH [LOCAL] TIME ZONE columns must be normalized to UTC
// (SYS_EXTRACT_UTC) before bucketing so group keys match the read path (which
// renders them AT TIME ZONE '+00:00'); plain TIMESTAMP columns already store
// UTC wall time, and SYS_EXTRACT_UTC would raise ORA-30175 on them.
const isWithTimeZone = (column: Column): boolean =>
  (column.dt ?? '').toLowerCase().includes('time zone');

// Returns a SQL expression that converts blank (null or '') values to NULL
const sqlNullIfBlank = ({
  baseModel,
  columnName,
  isStringType = false,
}: {
  baseModel: IBaseModelSqlV2;
  columnName: string | Knex.QueryBuilder | Knex.Raw;
  isStringType?: boolean;
}) => {
  // Positional `??`, not named `:column:` — Knex's named-binding replace drops
  // a `$'` inside a raw value, e.g. a formula string literal " - $".
  if (baseModel.isPg && !isStringType) {
    return baseModel.dbDriver.raw(
      `CASE
        WHEN (pg_typeof(??) = 'text'::regtype
          OR pg_typeof(??) = 'varchar'::regtype
          OR pg_typeof(??) = 'char'::regtype)
          AND (??)::text = ''
        THEN NULL
        ELSE ??
      END`,
      Array(5).fill(columnName),
    );
  }

  if (baseModel.isMssql && !isStringType) {
    return baseModel.dbDriver.raw(
      `CASE WHEN CAST(?? AS NVARCHAR(MAX)) = '' THEN NULL ELSE ?? END`,
      [columnName, columnName],
    );
  }

  // strict MySQL rejects '' against a DATE/DATETIME (ER_WRONG_VALUE)
  if (baseModel.isMySQL && !isStringType) {
    return baseModel.dbDriver.raw(
      `CASE WHEN CAST(?? AS CHAR) = '' THEN NULL ELSE ?? END`,
      [columnName, columnName],
    );
  }

  if (baseModel.isOracle) {
    // Oracle stores '' as NULL, so the blank → NULL normalization is a no-op.
    // It also rejects `NULLIF(col, '')` on non-string columns — the '' literal
    // is typed CHAR, which is incompatible with e.g. a NUMBER column
    // (ORA-00932). Select the raw column verbatim instead; this mirrors the
    // SingleSelect group-by branch in BaseModelSqlv2.ts.
    return baseModel.dbDriver.raw(`??`, [columnName]);
  }

  return baseModel.dbDriver.raw(`NULLIF(??, '')`, [columnName]);
};

// A text-result rollup folds '' into the empty group, as a string formula does;
// undefined for any other rollup.
const textRollupGroupKey = ({
  baseModel,
  column,
  colOptions,
  builder,
}: {
  baseModel: IBaseModelSqlV2;
  column: Column;
  colOptions: RollupColumn;
  builder: Knex.QueryBuilder;
}) => {
  if (
    getRollupResultUidt({ uidt: column.uidt, colOptions }) !==
    UITypes.SingleLineText
  ) {
    return undefined;
  }
  return sqlNullIfBlank({
    baseModel,
    columnName: baseModel.dbDriver.raw(baseModel.isPg ? '(?)::text' : '(?)', [
      builder,
    ]),
    isStringType: true,
  });
};

// NULL and false both render and filter (`notchecked`) as unchecked, so they must share a
// group — otherwise two "Unchecked" groups each fetch the same rows. Returns null when the
// column type can't take either literal (e.g. pg `bit`), leaving the default grouping.
const checkboxGroupKey = ({
  baseModel,
  column,
  columnName,
}: {
  baseModel: IBaseModelSqlV2;
  column: Column;
  columnName: string;
}) => {
  if (column.uidt !== UITypes.Checkbox) return null;
  const dt = (column.dt ?? '').toLowerCase();
  // pg, Snowflake and Databricks booleans reject a numeric literal in COALESCE
  if (
    (baseModel.isPg || baseModel.isSnowflake || baseModel.isDatabricks) &&
    ['bool', 'boolean'].includes(dt)
  ) {
    return baseModel.dbDriver.raw('COALESCE(??, false)', [columnName]);
  }
  if (baseModel.isPg && !/^(int|smallint|bigint)/.test(dt)) return null;
  return baseModel.dbDriver.raw('COALESCE(??, 0)', [columnName]);
};

// Split groups read every linked record at once, up to this many.
const SPLIT_GROUP_MAX = 10000;

// A title can equal another field's column_name (after a rename); the title wins.
export const findColumnByTitleOrName = <
  T extends Pick<Column, 'title' | 'column_name'>,
>(
  columns: T[],
  name: string,
) =>
  columns.find((c) => c.title === name) ??
  columns.find((c) => c.column_name === name);

export const groupBy = (baseModel: IBaseModelSqlV2, logger: Logger) => {
  // knex drops `nulls` for a raw expression, so pg/Oracle would put NULL last
  // on asc. Spell the clause out so groups order like row sorts (NULL smallest).
  const orderByWithNulls = (
    qb: Knex.QueryBuilder,
    expr: Knex.Raw,
    direction: string,
    nulls: 'FIRST' | 'LAST',
  ) => {
    if (
      (baseModel.isPg || baseModel.isOracle) &&
      ['asc', 'desc'].includes(direction)
    ) {
      qb.orderByRaw(`?? ${direction} NULLS ${nulls}`, [expr]);
    } else {
      qb.orderBy(expr as any, direction, nulls);
    }
  };

  // pg ranks NaN above every number, so ordering group keys by the raw value
  // puts the NaN group last while the rows inside it sort NaN first (see
  // FormulaGeneralHandler.applySort). Rank NaN below -Infinity here too, or the
  // group list and its contents disagree about the same column.
  const applyIeeeNanRank = (
    qb: Knex.QueryBuilder,
    column: Column,
    direction: string,
    nulls: 'FIRST' | 'LAST',
  ) => {
    if (!baseModel.isPg || column.uidt !== UITypes.Formula) return;
    if (
      (column.colOptions as FormulaColumn)?.getParsedTree?.()?.dataType !==
      FormulaDataTypes.NUMERIC
    ) {
      return;
    }
    orderByWithNulls(
      qb,
      baseModel.dbDriver.raw(`??.?? <> 'NaN'::double precision`, [
        'g',
        getAs(column),
      ]),
      direction,
      nulls,
    );
  };

  // Wrap a subquery as a derived table with an alias, deferring the dialect's
  // table-alias syntax to the query client (Oracle forbids `AS` on a table
  // alias; the rest use `(..) as ..`).
  const aliasDerivedTable = (
    sub: Knex.QueryBuilder | Knex.Raw,
    alias: string,
  ): Knex.Raw =>
    DBQueryClient.get(baseModel.dbDriver.clientType() as ClientType).tableAlias(
      baseModel.dbDriver,
      baseModel.dbDriver.raw('(??)', [sub]),
      alias,
    );

  // Split groups: one group per linked record of a many-to-many link, keyed by
  // its id, with the rows linked to it (a row with two people counts in both).
  // Rows linked to nobody form the empty group.
  const splitLinkList = async (
    args: { where?: string; filterArr?: Filter[] },
    column: Column,
  ) => {
    const knex = baseModel.dbDriver;
    const relation = await column.getColOptions<LinkToAnotherRecordColumn>();
    const { mmContext, parentContext } = await relation.getParentChildContext(
      column,
    );
    const selfCol = await relation.getChildColumn();
    const relatedCol = await relation.getParentColumn();
    const relatedModel = await relatedCol.getModel();
    const mmModel = await relation.getMMModel();
    const mmSelf = await relation.getMMChildColumn();
    const mmRelated = await relation.getMMParentColumn();
    if (!selfCol || !relatedCol || !relatedModel || !mmModel) return [];

    const mmBaseModel = await Model.getBaseModelSQL(mmContext, {
      model: mmModel,
      dbDriver: knex,
    });
    const relatedBaseModel = await Model.getBaseModelSQL(parentContext, {
      model: relatedModel,
      dbDriver: knex,
    });
    const display = await getDisplayValueOfRefTable(
      baseModel.context,
      column as Column<LinkToAnotherRecordColumn>,
    );
    // A computed display value has no column to read: label by id instead.
    const labelCol = display && !isVirtualCol(display) ? display : relatedCol;
    const pk = baseModel.model.primaryKey;

    // Only live linked records: a trashed one is no group, and a record linked
    // only to trashed ones belongs to the empty group, as its rows filter reads.
    const relatedSoftDelete = await getAliasedSoftDeleteFilter(
      relatedBaseModel,
      '__nc_sr',
    );
    const liveRelated = () => {
      const sub = knex
        .select('*')
        .from(relatedBaseModel.getTnPath(relatedModel.table_name, '__nc_sr'));
      if (relatedSoftDelete) sub.where(relatedSoftDelete);
      return sub.as('__nc_sr');
    };

    const { where } = baseModel._getListArgs(args as any);
    const aliasColObjMap = await baseModel.model.getAliasColObjMap(
      await baseModel.model.getColumns(),
    );
    // Qualified: the joined tables have their own soft-delete column.
    const softDeleteFilter = await getAliasedSoftDeleteFilter(
      baseModel,
      typeof baseModel.tnPath === 'string'
        ? baseModel.tnPath
        : baseModel.model.table_name,
    );
    const applyScope = async (qb: Knex.QueryBuilder) => {
      const { filters: filterObj } = extractFilterFromXwhere(
        baseModel.context,
        where,
        aliasColObjMap,
      );
      await conditionV2(
        baseModel,
        [
          ...(baseModel.viewId
            ? [
                new Filter({
                  children:
                    (await Filter.rootFilterList(baseModel.context, {
                      viewId: baseModel.viewId,
                    })) || [],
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
            children: filterObj,
            is_group: true,
            logical_op: 'and',
          }),
          ...(await getSearchFilters(baseModel, args)),
        ],
        qb,
      );
      if (softDeleteFilter) qb.where(softDeleteFilter);
    };

    const applyScopeIn = async (target: Knex.QueryBuilder) => {
      const scoped = knex(baseModel.tnPath).select(
        knex.raw('??.??', [baseModel.tnPath, pk?.column_name]) as any,
      );
      await applyScope(scoped);
      target.whereIn(
        knex.raw('??.??', [baseModel.tnPath, pk?.column_name]) as any,
        scoped as any,
      );
    };

    const qb = knex(baseModel.tnPath)
      .join(
        mmBaseModel.getTnPath(mmModel.table_name, '__nc_sj'),
        `__nc_sj.${mmSelf.column_name}`,
        knex.raw('??.??', [baseModel.tnPath, selfCol.column_name]) as any,
      )
      .join(
        liveRelated(),
        `__nc_sr.${relatedCol.column_name}`,
        `__nc_sj.${mmRelated.column_name}`,
      )
      .select(
        knex.raw('?? as ??', [`__nc_sr.${relatedCol.column_name}`, 'id']),
        knex.raw('?? as ??', [`__nc_sr.${labelCol.column_name}`, 'label']),
        knex.raw('COUNT(DISTINCT ??) as ??', [
          `${baseModel.tnPath}.${pk?.column_name}`,
          'count',
        ]),
      )
      .groupBy(
        `__nc_sr.${relatedCol.column_name}`,
        `__nc_sr.${labelCol.column_name}`,
      );
    await applyScopeIn(qb);
    // Stable order, matching the client's sort, so the cut is the same on every
    // load; one row past the cap tells the client the list was truncated.
    qb.orderBy(`__nc_sr.${labelCol.column_name}`)
      .orderBy(`__nc_sr.${relatedCol.column_name}`)
      .limit(SPLIT_GROUP_MAX + 1);

    const emptyQb = knex(baseModel.tnPath)
      .select(
        knex.raw('COUNT(DISTINCT ??) as ??', [
          `${baseModel.tnPath}.${pk?.column_name}`,
          'count',
        ]),
      )
      .whereNotExists(
        knex
          .select(knex.raw('1'))
          .from(mmBaseModel.getTnPath(mmModel.table_name, '__nc_sj'))
          .join(
            liveRelated(),
            `__nc_sr.${relatedCol.column_name}`,
            `__nc_sj.${mmRelated.column_name}`,
          )
          .where(
            `__nc_sj.${mmSelf.column_name}`,
            knex.raw('??.??', [baseModel.tnPath, selfCol.column_name]),
          ),
      );
    await applyScopeIn(emptyQb);

    const parseOpts = {
      skipDateConversion: true,
      skipAttachmentConversion: true,
      skipUserConversion: true,
      queryTimeout: getDataQueryTimeout(),
    };
    const [rows, emptyRows] = (await Promise.all([
      baseModel.execAndParse(qb, null, parseOpts),
      baseModel.execAndParse(emptyQb, null, parseOpts),
    ])) as [
      Array<{ id: unknown; label: unknown; count: unknown }>,
      Array<{ count: unknown }>,
    ];
    const emptyCount = Number(emptyRows?.[0]?.count) || 0;
    return [
      ...(emptyCount
        ? [{ count: emptyCount, [column.title]: null, __nc_split_id: null }]
        : []),
      ...rows.map((r) => ({
        count: Number(r.count) || 0,
        [column.title]: JSON.stringify([
          r.label === null || r.label === undefined || r.label === ''
            ? String(r.id)
            : r.label,
        ]),
        __nc_split_id: String(r.id),
      })),
    ];
  };

  // A repeated or bracketed query key arrives as an array or object.
  const assertColumnNameIsText = (columnName: unknown) => {
    if (columnName != null && typeof columnName !== 'string') {
      NcError.get(baseModel.context).badRequest('column_name must be a string');
    }
  };

  const list = async (args: {
    where?: string;
    column_name: string;
    subGroupColumnName?: string;
    limit?;
    offset?;
    sort?: string | string[];
    filterArr?: Filter[];
    sortArr?: Sort[];
    minCount?: number; // Minimum count for groups (e.g., 2 to get only duplicates)
    split_values?: boolean | string;
    search?: string;
  }) => {
    assertColumnNameIsText(args.column_name);
    const { where, ...rest } = baseModel._getListArgs(args as any);

    args.column_name = args.column_name || '';

    // minCount comes from the query string as text; coerce to a number so the
    // HAVING `COUNT(..) >= ?` bind isn't bound as text. SQLite compares
    // INTEGER < TEXT by storage class, so `COUNT(..) >= '2'` is always false
    // (0 groups); pg/mysql/oracle coerce the param, sqlite does not.
    if (args.minCount !== undefined) {
      args.minCount = Number(args.minCount);
    }
    const subGroupColumnName = args.subGroupColumnName;

    const columns = await baseModel.model.getColumns();
    const groupByColumns: Record<string, Column> = {};

    const selectors = [];
    const groupBySelectors = [];
    const getAlias = getAliasGenerator('__nc_gb');
    const _subGroupColumn = findColumnByTitleOrName(
      columns,
      subGroupColumnName,
    );

    // A shared-view caller must not group by a column the view hides — grouping
    // emits the column's distinct values, and sub-grouping emits them via
    // COUNT(DISTINCT ...). `restrictSharedViewColumnReferences` resolves refs
    // through `aliasColObjMap` (title/id only), so a `column_name` reference
    // falls through it as "unknown"; enforce here, where resolution matches the
    // title-OR-column_name lookup the builder actually uses.
    let exposedColumnIds: Set<string> | null = null;
    if (isSharedViewAccess(baseModel.context) && baseModel.viewId) {
      const view = await View.get(baseModel.context, baseModel.viewId);
      if (view) {
        exposedColumnIds = await getViewExposedColumnIds(baseModel.context, {
          model: baseModel.model,
          view,
        });
      }
    }

    // Split groups for a many-to-many link: one per linked record.
    if (
      args.split_values &&
      String(args.split_values) !== 'false' &&
      !args.column_name.includes(',')
    ) {
      const column = findColumnByTitleOrName(columns, args.column_name);
      if (
        column &&
        isLinksOrLTAR(column) &&
        isMMOrMMLike(column) &&
        !isBtLikeV2Junction(column)
      ) {
        if (exposedColumnIds && !exposedColumnIds.has(column.id)) {
          NcError.get(baseModel.context).fieldNotFound(args.column_name);
        }
        return await splitLinkList(args, column);
      }
    }

    const processColumn = async (col: string, isSubGroup: boolean = false) => {
      let column = findColumnByTitleOrName(columns, col);
      if (!column) {
        NcError.get(baseModel.context).fieldNotFound(col);
      }

      // Same response as an unknown field, so a hidden column stays
      // indistinguishable from one that does not exist.
      if (exposedColumnIds && !exposedColumnIds.has(column.id)) {
        NcError.get(baseModel.context).fieldNotFound(col);
      }

      // an errored rollup groups every row under the error sentinel, which the
      // client renders as ERR! and expands with `gb_eq`
      if (column.colOptions?.error && column.uidt !== UITypes.Rollup) {
        NcError.get(baseModel.context).badRequest(
          `Cannot group by column '${column.title}': ${column.colOptions.error}`,
        );
      }

      // if qrCode or Barcode replace it with value column nd keep the alias
      if ([UITypes.QrCode, UITypes.Barcode].includes(column.uidt)) {
        column = setModelContext(
          new Column({
            ...(await column
              .getColOptions<BarcodeColumn | QrCodeColumn>()
              .then((col) => col.getValueColumn())),
            asId: column.id,
          }),
          baseModel.context,
        );
      }

      const alias = getAs(column);
      if (!isSubGroup) {
        groupByColumns[alias] = column;
        groupBySelectors.push(alias);
      }

      let columnQuery;

      // V2 MO/OO are `Links` columns but have single-record semantics, so they
      // group on the linked display value like BT — not on a link count.
      const groupByUidt = isBtLikeV2Junction(column)
        ? UITypes.LinkToAnotherRecord
        : column.uidt;

      switch (groupByUidt) {
        case UITypes.Attachment:
          NcError.get(baseModel.context).badRequest(
            'Group by using attachment column is not supported',
          );
          break;
        case UITypes.Button:
          NcError.get(baseModel.context).badRequest(
            'Group by using Button column is not supported',
          );
          break;
        case UITypes.Links:
        case UITypes.Rollup: {
          const rollupColOptions = await column.getColOptions<RollupColumn>();
          columnQuery = (
            await genRollupSelectv2({
              baseModelSqlv2: baseModel,
              knex: baseModel.dbDriver,
              columnOptions: rollupColOptions,
            })
          ).builder;
          const textKey = textRollupGroupKey({
            baseModel,
            column,
            colOptions: rollupColOptions,
            builder: columnQuery,
          });
          if (textKey) {
            columnQuery = textKey;
            if (!isSubGroup) {
              selectors.push(
                baseModel.dbDriver.raw(`?? as ??`, [columnQuery, alias]),
              );
            }
          } else if (!isSubGroup) {
            selectors.push(columnQuery.as(alias));
          }
          break;
        }
        case UITypes.Formula:
          try {
            const _selectQb = await baseModel.getSelectQueryBuilderForFormula(
              column,
            );
            columnQuery = _selectQb.builder;
            const isStringFormula =
              (column.colOptions as FormulaColumn).getParsedTree().dataType ===
              FormulaDataTypes.STRING;

            // a string formula's '' shares the empty group, as the group count and gb_null do
            if (isStringFormula && baseModel.isPg) {
              // cast to text for consistent output
              columnQuery = sqlNullIfBlank({
                columnName: baseModel.dbDriver.raw(`??::text`, [columnQuery]),
                baseModel,
                isStringType: true,
              });
            } else if (isStringFormula && !baseModel.isOracle) {
              columnQuery = sqlNullIfBlank({
                columnName: columnQuery,
                baseModel,
                isStringType: true,
              });
            } else if (isStringFormula && baseModel.isOracle) {
              // Oracle string formulas compile to CLOB, which can't be a
              // GROUP BY / ORDER BY key (ORA-22848). Shorten to VARCHAR2
              // (4000 = max comparison-key length) for use as a group key.
              columnQuery = baseModel.dbDriver.raw(
                'DBMS_LOB.SUBSTR(TO_CLOB(??), 4000, 1)',
                [columnQuery],
              );
            }
          } catch (e) {
            logger.log(e);
            columnQuery = baseModel.dbDriver.raw(`'ERR'`);
          }
          if (!isSubGroup) {
            selectors.push(
              baseModel.dbDriver.raw(`?? as ??`, [columnQuery, alias]),
            );
          }
          break;
        case UITypes.Lookup:
        case UITypes.LinkToAnotherRecord: {
          const lookupQb = await generateLookupSelectQuery({
            baseModelSqlv2: baseModel,
            column,
            alias: null,
            model: baseModel.model,
            getAlias,
          });
          columnQuery = rawFromBuilder(
            baseModel.dbDriver,
            lookupQb.builder,
          ).wrap('(', ')');
          if (!isSubGroup) {
            selectors.push(
              baseModel.dbDriver.raw(`?? as ??`, [columnQuery, alias]),
            );
          }
          break;
        }
        case UITypes.CreatedTime:
        case UITypes.LastModifiedTime:
        case UITypes.DateTime: {
          const columnName = await getColumnName(
            baseModel.context,
            column,
            columns,
          );
          // a LastModifiedTime column tracking specific fields has no
          // physical column — bucket its synthetic formula expression
          const columnRef = isFieldTrackingLmtCol(column)
            ? (await lmtFieldQueryBuilder({ baseModel, column })).builder
            : columnName;
          if (baseModel.dbDriver.clientType() === 'pg') {
            columnQuery = baseModel.dbDriver.raw(
              "date_trunc('minute', ??) + interval '0 seconds'",
              [columnRef],
            );
          } else if (
            baseModel.dbDriver.clientType() === 'mysql' ||
            baseModel.dbDriver.clientType() === 'mysql2'
          ) {
            columnQuery = baseModel.dbDriver.raw(
              "DATE_SUB(CONVERT_TZ(??, @@GLOBAL.time_zone, '+00:00'), INTERVAL SECOND(??) SECOND)",
              [columnRef, columnRef],
            );
          } else if (baseModel.dbDriver.clientType() === 'sqlite3') {
            columnQuery = baseModel.dbDriver.raw(
              `strftime('%Y-%m-%d %H:%M:00', ??)`,
              [columnRef],
            );
          } else if (baseModel.isMssql) {
            // SQL Server 2022 (major version 16) introduced native DATETRUNC;
            // older versions need a CONVERT round-trip (style 120
            // -> 'yyyy-mm-dd hh:mi:ss'; VARCHAR(16) keeps 'yyyy-mm-dd hh:mi').
            const dbVersion = (await baseModel.getSource())?.meta?.dbVersion;
            const major = parseInt(`${dbVersion ?? ''}`.split('.')[0], 10) || 0;
            const truncSql =
              major >= 16
                ? `DATETRUNC(MINUTE, ??)`
                : `CONVERT(DATETIME, CONVERT(VARCHAR(16), ??, 120))`;
            columnQuery = baseModel.dbDriver.raw(truncSql, [columnName]);
          } else if (baseModel.isOracle) {
            // Oracle has no DATE() function; truncate the timestamp to the
            // minute (matching pg/mysql/sqlite/mssql above) via TRUNC on a DATE
            // cast. DATE(??) below would raise ORA-00904. Keep this in lockstep
            // with the count() datetime branch so list/count group identically.
            // TIMESTAMP WITH [LOCAL] TIME ZONE columns are normalized to UTC
            // first (SYS_EXTRACT_UTC) so buckets match the read path, which
            // renders these AT TIME ZONE '+00:00'; a raw CAST buckets by the
            // value's own offset / session TZ. Mirrors the date-formula fix.
            columnQuery = baseModel.dbDriver.raw(
              isWithTimeZone(column)
                ? "TRUNC(CAST(SYS_EXTRACT_UTC(??) AS DATE), 'MI')"
                : "TRUNC(CAST(?? AS DATE), 'MI')",
              [columnName],
            );
          } else {
            columnQuery = baseModel.dbDriver.raw('DATE(??)', [columnName]);
          }
          if (!isSubGroup) {
            selectors.push(
              baseModel.dbDriver.raw(`?? as ??`, [columnQuery, alias]),
            );
          }
          break;
        }
        case UITypes.JSON: {
          if (baseModel.dbDriver.clientType() === 'pg') {
            const defaultColumnName = await getColumnName(
              baseModel.context,
              column,
              columns,
            );
            columnQuery = baseModel.dbDriver.raw('(??)::jsonb', [
              defaultColumnName,
            ]);
            if (!isSubGroup) {
              selectors.push(
                baseModel.dbDriver.raw(`?? as ??`, [columnQuery, alias]),
              );
            }
          }
          break;
        }
        case UITypes.UUID: {
          // PR review fix #2: Cast UUID to text on PG to avoid type mismatch
          const uuidColumnName = await getColumnName(
            baseModel.context,
            column,
            columns,
          );
          if (baseModel.isPg) {
            columnQuery = baseModel.dbDriver.raw('(??)::text', [
              uuidColumnName,
            ]);
          } else {
            columnQuery = baseModel.dbDriver.raw('??', [uuidColumnName]);
          }
          if (!isSubGroup) {
            selectors.push(
              baseModel.dbDriver.raw(`?? as ??`, [columnQuery, alias]),
            );
          }
          break;
        }
        default: {
          // a belongs-to foreign key naming a trashed record groups as empty
          if (await baseModel.usesGroupingKeyQuery(column)) {
            columnQuery = (await baseModel.getGroupingKeyQuery(column)).sql;
            if (!isSubGroup) {
              selectors.push(
                baseModel.dbDriver.raw(`? as ??`, [columnQuery, alias]),
              );
            }
            break;
          }
          // a LastModifiedBy column tracking specific fields has no
          // physical column — group on its latest-tracked-editor expression
          const defaultColumnName: any = isFieldTrackingLmbCol(column)
            ? (await lmbFieldQueryBuilder({ baseModel, column })).builder
            : await getColumnName(baseModel.context, column, columns);
          const defaultColumnNameQb =
            checkboxGroupKey({
              baseModel,
              column,
              columnName: defaultColumnName,
            }) ??
            sqlNullIfBlank({
              columnName: defaultColumnName,
              baseModel,
            });
          columnQuery = baseModel.dbDriver.raw('??', [defaultColumnNameQb]);
          if (!isSubGroup) {
            selectors.push(
              baseModel.dbDriver.raw(`?? as ??`, [defaultColumnNameQb, alias]),
            );
          }
          break;
        }
      }
      return columnQuery.toQuery(); // Always return the raw query for subgroup
    };

    await Promise.all(
      args.column_name.split(',').map((col) => processColumn(col)),
    );

    const qb = baseModel.dbDriver(baseModel.tnPath);

    // get aggregated count of each group
    // mssql and oracle skip the inner COUNT — they can't push COUNT(*) into a
    // projection that the outer derived table then groups against (it would be
    // an aggregate with no GROUP BY → ORA-00937). Counting is done on the outer
    // derived table for both.
    if (!baseModel.isMssql && !baseModel.isOracle) {
      qb.count(`${baseModel.model.primaryKey?.column_name || '*'} as count`);
    }

    if (subGroupColumnName) {
      // Sanitize at the leaf so the inner `.toSQL()` chain doesn't trip
      // on literal `?` characters from formula string literals.
      const subGroupQuery = escapeBindingPlaceholders(
        await processColumn(subGroupColumnName, true),
      );
      if (baseModel.isMssql) {
        // mssql projects the sub-group expression as a real NVARCHAR column
        // (__nc_sub_group_col__) on the inner derived table; the outer
        // aggregation then computes COUNT(DISTINCT COALESCE(...)).
        qb.select(
          baseModel.dbDriver.raw(`CAST(?? AS NVARCHAR(MAX)) as ??`, [
            baseModel.dbDriver.raw(subGroupQuery),
            '__nc_sub_group_col__',
          ]),
        );
      } else if (baseModel.isOracle) {
        // Oracle counts sub-groups on the OUTER derived table too (see the
        // `isMssql || isOracle` branch below: COUNT(DISTINCT COALESCE(
        // __nc_sub_group_col__, '__null__'))), so it must project the sub-group
        // COLUMN here — NOT the pg-style inline COUNT(DISTINCT) aggregate.
        // Oracle can't aggregate on this ungrouped inner query (ORA-00937), and
        // taking the pg branch meant the outer referenced a __nc_sub_group_col__
        // that was never projected → the sub-group count came back missing/NaN,
        // so nested group expansion couldn't grow the canvas virtual height.
        qb.select(
          baseModel.dbDriver.raw(`TO_CHAR(??) as ??`, [
            baseModel.dbDriver.raw(subGroupQuery),
            '__nc_sub_group_col__',
          ]),
        );
      } else {
        // The template literal below coerces the wrapped Raw via `.toString()`
        // → `.toQuery()`, whose `formatQuery` step unescapes `\?` back to `?`.
        // We must re-sanitize the composed string before feeding it to the
        // outer `raw(...)` — otherwise those bare `?` chars get counted as
        // placeholders and Knex throws "Expected 1 bindings, saw N".
        const innerExpr = escapeBindingPlaceholders(
          `COUNT(DISTINCT COALESCE(${sqlNullIfBlank({
            columnName: baseModel.dbDriver.raw(
              baseModel.isPg ? '(??)::text' : '??',
              [baseModel.dbDriver.raw(subGroupQuery)],
            ),
            baseModel,
            isStringType: true,
          })}, '__null__'))`,
        );
        qb.select(
          baseModel.dbDriver.raw(`${innerExpr} as ??`, ['__sub_group_count__']),
        );
      }
    }

    qb.select(...selectors);

    if (+rest?.shuffle) {
      await baseModel.shuffle({ qb });
    }

    const aliasColObjMap = await baseModel.model.getAliasColObjMap(columns);

    let sorts = extractSortsObject(
      baseModel.context,
      rest?.sort,
      aliasColObjMap,
    );

    const { filters: filterObj } = extractFilterFromXwhere(
      baseModel.context,
      where,
      aliasColObjMap,
    );
    await conditionV2(
      baseModel,
      [
        ...(baseModel.viewId
          ? [
              new Filter({
                children:
                  (await Filter.rootFilterList(baseModel.context, {
                    viewId: baseModel.viewId,
                  })) || [],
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
          children: filterObj,
          is_group: true,
          logical_op: 'and',
        }),
        ...(await getSearchFilters(baseModel, args)),
      ],
      qb,
    );

    // Exclude soft-deleted records
    const softDeleteFilterList = await baseModel.getSoftDeleteFilter();
    if (softDeleteFilterList) {
      qb.where(softDeleteFilterList);
    }

    if (!sorts) {
      if (args.sortArr?.length) {
        sorts = args.sortArr;
      } else if (baseModel.viewId) {
        sorts = await Sort.list(baseModel.context, {
          viewId: baseModel.viewId,
        });
      }
    }

    // group by using the column aliases. mssql cannot GROUP BY a select
    // alias or a correlated subquery (rollup / lookup keys); oracle < 23c
    // can't GROUP BY a select alias either (ORA-00904) and no oracle version
    // can GROUP BY a subquery-valued alias (ORA-22818). For both, the group
    // keys are projected into a derived table and aggregated / grouped by
    // those real columns below.
    if (!baseModel.isMssql && !baseModel.isOracle) {
      qb.groupBy(...groupBySelectors);

      // Add HAVING clause to filter groups by minimum count (e.g., count > 1 for duplicates only)
      if (args.minCount !== undefined && args.minCount > 0) {
        qb.havingRaw('COUNT(??) >= ?', [
          baseModel.model.primaryKey?.column_name || '*',
          args.minCount,
        ]);
      }
    }

    let outerQb: Knex.QueryBuilder;
    if (baseModel.isMssql || baseModel.isOracle) {
      // mssql aggregation: SELECT count(*) [, sub-group COUNT(DISTINCT...)],
      // <aliases> FROM (<qb>) __nc_grp_src__ GROUP BY <aliases>
      // [HAVING COUNT(*) >= minCount]
      const aliasRefs = groupBySelectors.map(() => '??');
      const aliasBindings = groupBySelectors;

      const subGroupCountSelect = subGroupColumnName
        ? `, COUNT(DISTINCT COALESCE(??, '__null__')) as ??`
        : '';
      const subGroupCountBindings = subGroupColumnName
        ? ['__nc_sub_group_col__', '__sub_group_count__']
        : [];

      const grouped = baseModel.dbDriver
        .select(
          baseModel.dbDriver.raw(
            `count(*) as ??${subGroupCountSelect}${
              groupBySelectors.length ? `, ${aliasRefs.join(', ')}` : ''
            }`,
            ['count', ...subGroupCountBindings, ...aliasBindings],
          ),
        )
        .from(aliasDerivedTable(qb, '__nc_grp_src__'));

      if (groupBySelectors.length) {
        grouped.groupByRaw(aliasRefs.join(', '), aliasBindings);
      }

      if (args.minCount !== undefined && args.minCount > 0) {
        grouped.havingRaw('COUNT(*) >= ?', [args.minCount]);
      }

      // Same `WITH grouped AS (...) SELECT *` shape as the default path so
      // the orchestration's order-by block can reference `g.<alias>`.
      // T-SQL forbids wrapping a CTE in a derived table, so the final
      // `__nc_group_alias` wrap is skipped below.
      outerQb = baseModel.dbDriver
        .with('grouped', grouped.clone())
        .select('*')
        .from({ g: 'grouped' });
    } else {
      // Wrap in a CTE to allow referencing grouped/aliased columns in subqueries (esp. for Postgres)
      // We'll use: WITH grouped AS (<qb>) SELECT ... FROM grouped g
      outerQb = baseModel.dbDriver
        .with('grouped', qb.clone())
        .select('*')
        .from({ g: 'grouped' });
    }

    if (!NC_DISABLE_GROUP_BY_LIMIT) {
      applyPaginate(outerQb, rest);
    }

    // Apply order by on the outer query, referencing g.<alias>
    for (const sort of sorts || []) {
      // skip disabled sorts (enabled === false or enabled === 0)
      if (sort.enabled != null && !sort.enabled) continue;
      if (!groupByColumns[sort.fk_column_id]) {
        continue;
      }
      const column = groupByColumns[sort.fk_column_id];
      if (
        [UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy].includes(
          column.uidt as UITypes,
        )
      ) {
        const baseUsers = await BaseUser.getUsersList(baseModel.context, {
          base_id: column.base_id,
          include_internal_user: true,
        });
        // Public responses show the derived name, never the email.
        const sortName = (user: (typeof baseUsers)[number]) =>
          baseModel.context.is_public
            ? extractDisplayNameFromEmail(user.email ?? '', user.display_name)
            : user.display_name || user.email;
        const groupedCol = getAs(column);
        const groupedColQb = sqlNullIfBlank({
          columnName: baseModel.dbDriver.raw('??.??', ['g', groupedCol]),
          baseModel,
          isStringType: true,
        });
        let finalStatement = '';
        if (
          baseModel.dbDriver.clientType() === 'pg' ||
          baseModel.dbDriver.clientType() === 'sqlite3'
        ) {
          finalStatement = `(${DBQueryClient.get(
            baseModel.dbDriver.clientType() as ClientType,
          ).replaceDelimitedWithKeyValue({
            knex: baseModel.dbDriver,
            needleColumn: groupedColQb as any,
            stack: baseUsers.map((user) => ({
              key: user.id,
              value: sortName(user),
            })),
          })})`;
        } else {
          finalStatement = baseUsers.reduce((acc, user) => {
            const qbReplace = baseModel.dbDriver.raw(
              `REPLACE(${escapeBindingPlaceholders(acc)}, ?, ?)`,
              [user.id, sortName(user)],
            );
            return qbReplace.toQuery();
          }, groupedColQb.toQuery());
        }
        finalStatement = escapeBindingPlaceholders(finalStatement);
        if (!['asc', 'desc'].includes(sort.direction)) {
          outerQb.orderBy(
            'g.count',
            sort.direction === 'count-desc' ? 'desc' : 'asc',
            sort.direction === 'count-desc' ? 'LAST' : 'FIRST',
          );
          outerQb.orderBy(
            sanitize(baseModel.dbDriver.raw(finalStatement)),
            sort.direction,
            'FIRST',
          );
        } else if (baseModel.isMssql) {
          // NULL sorts as the smallest value (first on ASC, last on DESC), as
          // in row sorts. Explicit bucket: T-SQL has no NULLS FIRST/LAST.
          outerQb.orderByRaw(
            `CASE WHEN (${finalStatement}) IS NULL THEN 0 ELSE 1 END ${sort.direction}, (${finalStatement}) ${sort.direction}`,
          );
        } else {
          orderByWithNulls(
            outerQb,
            sanitize(baseModel.dbDriver.raw(finalStatement)),
            sort.direction,
            sort.direction === 'desc' ? 'LAST' : 'FIRST',
          );
        }
      } else {
        if (!['asc', 'desc'].includes(sort.direction)) {
          outerQb.orderBy(
            'g.count',
            sort.direction === 'count-desc' ? 'desc' : 'asc',
            sort.direction === 'count-desc' ? 'LAST' : 'FIRST',
          );
          applyIeeeNanRank(outerQb, column, sort.direction, 'FIRST');
          outerQb.orderBy(
            baseModel.dbDriver.raw('??.??', ['g', getAs(column)]) as any,
            sort.direction,
            'FIRST',
          );
        } else if (baseModel.isMssql) {
          // See note above — NULL smallest, matching the other dialects.
          outerQb.orderByRaw(
            `CASE WHEN ??.?? IS NULL THEN 0 ELSE 1 END ${sort.direction}, ??.?? ${sort.direction}`,
            ['g', getAs(column), 'g', getAs(column)],
          );
        } else {
          applyIeeeNanRank(
            outerQb,
            column,
            sort.direction,
            sort.direction === 'desc' ? 'LAST' : 'FIRST',
          );
          orderByWithNulls(
            outerQb,
            baseModel.dbDriver.raw('??.??', ['g', getAs(column)]),
            sort.direction,
            sort.direction === 'desc' ? 'LAST' : 'FIRST',
          );
        }
      }
    }

    if (baseModel.isMssql) {
      // T-SQL requires an ORDER BY whenever OFFSET/FETCH pagination is present
      // (applyPaginate always sets .offset()). The sort loop above only emits
      // an ORDER BY when a sort targets a grouped column, so a sortless
      // group-by — or one whose sorts don't match a group key — would reach
      // page 2+ with OFFSET/FETCH and no ORDER BY → "Invalid usage of NEXT in
      // FETCH". pg/mysql/sqlite tolerate OFFSET without ORDER BY. Append a
      // trailing `(SELECT NULL)` no-op key: it's constant for every row so it
      // never reorders results, it just satisfies the syntax rule. Mirrors
      // ensurePaginationOrderBy in the EE single-query client.
      if (!NC_DISABLE_GROUP_BY_LIMIT) {
        outerQb.orderByRaw('(SELECT NULL)');
      }
      // T-SQL forbids wrapping a CTE in a derived table — skip the outer
      // `__nc_group_alias` wrap.
      return await baseModel.execAndParse(outerQb, null, {
        queryTimeout: getDataQueryTimeout(),
      });
    }

    if (baseModel.isOracle) {
      // Oracle rejects the `) __nc_group_alias` derived-table wrap below — an
      // unquoted identifier can't start with `_` (ORA-00911). knex's oracledb
      // dialect already wraps the paginated query in its own ROWNUM subquery,
      // and the group keys are materialised in the `__nc_grp_src__` derived
      // table above (so no GROUP BY on a select alias), so execute outerQb
      // directly like the mssql path.
      return await baseModel.execAndParse(outerQb, null, {
        queryTimeout: getDataQueryTimeout(),
      });
    }

    return await baseModel.execAndParse(
      baseModel.dbDriver.from(
        rawFromBuilder(baseModel.dbDriver, outerQb).wrap(
          '(',
          ') __nc_group_alias',
        ),
      ),
      null,
      { queryTimeout: getDataQueryTimeout() },
    );
  };

  const count = async (args: {
    where?: string;
    column_name: string;
    limit?;
    offset?;
    filterArr?: Filter[];
    minCount?: number; // Minimum count for groups (e.g., 2 to get only duplicates)
    split_values?: boolean | string;
    search?: string;
  }) => {
    assertColumnNameIsText(args.column_name);
    // Split groups: count the groups the split list returns, not the combinations.
    if (
      args.split_values &&
      String(args.split_values) !== 'false' &&
      args.column_name &&
      !args.column_name.includes(',')
    ) {
      const column = findColumnByTitleOrName(
        await baseModel.model.getColumns(),
        args.column_name,
      );
      if (
        column &&
        isLinksOrLTAR(column) &&
        isMMOrMMLike(column) &&
        !isBtLikeV2Junction(column)
      ) {
        return (await list(args)).length;
      }
    }

    const { where } = baseModel._getListArgs(args as any);

    args.column_name = args.column_name || '';

    // minCount comes from the query string as text; coerce to a number so the
    // HAVING `COUNT(..) >= ?` bind isn't bound as text. SQLite compares
    // INTEGER < TEXT by storage class, so `COUNT(..) >= '2'` is always false
    // (0 groups); pg/mysql/oracle coerce the param, sqlite does not.
    if (args.minCount !== undefined) {
      args.minCount = Number(args.minCount);
    }

    const selectors = [];
    const groupBySelectors = [];
    const getAlias = getAliasGenerator('__nc_gb');

    const columns = await baseModel.model.getColumns();

    // Same shared-view gate as `list` — the group count leaks distinct values too.
    let exposedColumnIds: Set<string> | null = null;
    if (isSharedViewAccess(baseModel.context) && baseModel.viewId) {
      const view = await View.get(baseModel.context, baseModel.viewId);
      if (view) {
        exposedColumnIds = await getViewExposedColumnIds(baseModel.context, {
          model: baseModel.model,
          view,
        });
      }
    }

    // todo: refactor and avoid duplicate code
    await Promise.all(
      args.column_name.split(',').map(async (col) => {
        let column = findColumnByTitleOrName(columns, col);
        if (!column) {
          NcError.get(baseModel.context).fieldNotFound(col);
        }

        if (exposedColumnIds && !exposedColumnIds.has(column.id)) {
          NcError.get(baseModel.context).fieldNotFound(col);
        }

        // if qrCode or Barcode replace it with value column nd keep the alias
        if ([UITypes.QrCode, UITypes.Barcode].includes(column.uidt))
          column = setModelContext(
            new Column({
              ...(await column
                .getColOptions<BarcodeColumn | QrCodeColumn>()
                .then((col) => col.getValueColumn())),
              asId: column.id,
            }),
            baseModel.context,
          );

        // See the equivalent normalization in `list` — V2 MO/OO group on the
        // linked display value, not on a link count.
        const groupByUidt = isBtLikeV2Junction(column)
          ? UITypes.LinkToAnotherRecord
          : column.uidt;

        switch (groupByUidt) {
          case UITypes.Attachment:
            NcError.get(baseModel.context).badRequest(
              'Group by using attachment column is not supported',
            );
            break;
          case UITypes.Button: {
            NcError.get(baseModel.context).badRequest(
              'Group by using Button column is not supported',
            );
            break;
          }
          case UITypes.Rollup:
          case UITypes.Links: {
            const rollupColOptions =
              (await column.getColOptions()) as RollupColumn;
            // a data-flagged rollup compiles to the error value, and heals
            if (rollupColOptions?.error && !rollupColOptions.data_error) {
              selectors.push(
                baseModel.dbDriver.raw(`? as ??`, [null, getAs(column)]),
              );
            } else {
              const builder = (
                await genRollupSelectv2({
                  baseModelSqlv2: baseModel,
                  knex: baseModel.dbDriver,
                  columnOptions: rollupColOptions,
                })
              ).builder;
              const textKey = textRollupGroupKey({
                baseModel,
                column,
                colOptions: rollupColOptions,
                builder,
              });
              selectors.push(
                textKey
                  ? baseModel.dbDriver.raw(`?? as ??`, [textKey, getAs(column)])
                  : builder.as(getAs(column)),
              );
            }
            groupBySelectors.push(getAs(column));
            break;
          }
          case UITypes.Formula: {
            let selectQb;
            try {
              const _selectQb = await baseModel.getSelectQueryBuilderForFormula(
                column,
              );

              let formulaBuilder: any = _selectQb.builder;
              if (
                baseModel.isOracle &&
                (column.colOptions as FormulaColumn).getParsedTree()
                  .dataType === FormulaDataTypes.STRING
              ) {
                // Oracle string formulas are CLOB; CLOB can't be a GROUP BY
                // key (ORA-22848). Shorten to VARCHAR2 — mirrors the list()
                // formula branch so list/count group identically.
                formulaBuilder = baseModel.dbDriver.raw(
                  'DBMS_LOB.SUBSTR(TO_CLOB(??), 4000, 1)',
                  [formulaBuilder],
                );
              }

              selectQb = baseModel.dbDriver.raw(`?? as ??`, [
                sqlNullIfBlank({
                  columnName: formulaBuilder,
                  baseModel,
                }),
                getAs(column),
              ]);
            } catch (e) {
              logger.log(e);
              // return dummy select
              selectQb = baseModel.dbDriver.raw(`'ERR' as ??`, [getAs(column)]);
            }

            selectors.push(selectQb);
            groupBySelectors.push(getAs(column));
            break;
          }
          case UITypes.Lookup:
          case UITypes.LinkToAnotherRecord:
            {
              const _selectQb = await generateLookupSelectQuery({
                baseModelSqlv2: baseModel,
                column,
                alias: null,
                model: baseModel.model,
                getAlias,
              });

              const selectQb = baseModel.dbDriver.raw(`?? as ??`, [
                rawFromBuilder(baseModel.dbDriver, _selectQb.builder).wrap(
                  '(',
                  ')',
                ),
                getAs(column),
              ]);

              selectors.push(selectQb);
              groupBySelectors.push(getAs(column));
            }
            break;
          case UITypes.CreatedTime:
          case UITypes.LastModifiedTime:
          case UITypes.DateTime:
            {
              const columnName = await getColumnName(
                baseModel.context,
                column,
                columns,
              );
              // a LastModifiedTime column tracking specific fields has no
              // physical column — bucket its synthetic formula expression
              const columnRef = isFieldTrackingLmtCol(column)
                ? (await lmtFieldQueryBuilder({ baseModel, column })).builder
                : columnName;
              // ignore seconds part in datetime and group
              if (baseModel.dbDriver.clientType() === 'pg') {
                selectors.push(
                  baseModel.dbDriver.raw(
                    "date_trunc('minute', ??) + interval '0 seconds' as ??",
                    [columnRef, getAs(column)],
                  ),
                );
              } else if (
                baseModel.dbDriver.clientType() === 'mysql' ||
                baseModel.dbDriver.clientType() === 'mysql2'
              ) {
                selectors.push(
                  baseModel.dbDriver.raw(
                    "CONVERT_TZ(DATE_SUB(??, INTERVAL SECOND(??) SECOND), @@GLOBAL.time_zone, '+00:00') as ??",
                    [columnName, columnName, getAs(column)],
                  ),
                );
              } else if (baseModel.dbDriver.clientType() === 'sqlite3') {
                selectors.push(
                  baseModel.dbDriver.raw(
                    `strftime ('%Y-%m-%d %H:%M:00',:column:) ||
  (
  CASE WHEN substr(:column:, 20, 1) = '+' THEN
    printf ('+%s:',
    substr(:column:, 21, 2)) || printf ('%s',
    substr(:column:, 24, 2))
  WHEN substr(:column:, 20, 1) = '-' THEN
    printf ('-%s:',
    substr(:column:, 21, 2)) || printf ('%s',
    substr(:column:, 24, 2))
  ELSE
    '+00:00'
  END) as :id:`,
                    {
                      column: columnName,
                      id: getAs(column),
                    },
                  ),
                );
              } else if (baseModel.isMssql) {
                // SQL Server 2022+ has native DATETRUNC; older versions
                // round-trip through CONVERT to truncate to the minute.
                const dbVersion = (await baseModel.getSource())?.meta
                  ?.dbVersion;
                const major =
                  parseInt(`${dbVersion ?? ''}`.split('.')[0], 10) || 0;
                const truncSql =
                  major >= 16
                    ? `DATETRUNC(MINUTE, ??) as ??`
                    : `CONVERT(DATETIME, CONVERT(VARCHAR(16), ??, 120)) as ??`;
                selectors.push(
                  baseModel.dbDriver.raw(truncSql, [columnName, getAs(column)]),
                );
              } else if (baseModel.isOracle) {
                // Oracle has no DATE() function; truncate the timestamp to the
                // minute (matching pg/mysql/sqlite/mssql above) via TRUNC on a
                // DATE cast. DATE(??) below would raise ORA-00904. TIMESTAMP
                // WITH [LOCAL] TIME ZONE columns are normalized to UTC first
                // (SYS_EXTRACT_UTC) so buckets match the read path — see the
                // list() datetime branch.
                selectors.push(
                  baseModel.dbDriver.raw(
                    isWithTimeZone(column)
                      ? "TRUNC(CAST(SYS_EXTRACT_UTC(??) AS DATE), 'MI') as ??"
                      : "TRUNC(CAST(?? AS DATE), 'MI') as ??",
                    [columnName, getAs(column)],
                  ),
                );
              } else {
                selectors.push(
                  baseModel.dbDriver.raw('DATE(??) as ??', [
                    columnName,
                    getAs(column),
                  ]),
                );
              }
              groupBySelectors.push(getAs(column));
            }
            break;
          case UITypes.JSON: {
            if (baseModel.dbDriver.clientType() === 'pg') {
              const columnName = await getColumnName(
                baseModel.context,
                column,
                columns,
              );
              selectors.push(
                baseModel.dbDriver.raw('(??)::jsonb as ??', [
                  columnName,
                  getAs(column),
                ]),
              );
              groupBySelectors.push(getAs(column));
            }
            break;
          }
          case UITypes.UUID: {
            // PR review fix #2: use shared helper to cast UUID to text on PG
            const columnName = await getColumnName(
              baseModel.context,
              column,
              columns,
            );
            selectors.push(
              buildUuidGroupBySelector({
                baseModel,
                columnName,
                alias: getAs(column),
              }),
            );
            groupBySelectors.push(getAs(column));
            break;
          }
          default:
            {
              if (await baseModel.usesGroupingKeyQuery(column)) {
                selectors.push(
                  baseModel.dbDriver.raw('? as ??', [
                    (await baseModel.getGroupingKeyQuery(column)).sql,
                    getAs(column),
                  ]),
                );
                groupBySelectors.push(getAs(column));
                break;
              }
              // a LastModifiedBy column tracking specific fields has no
              // physical column — group on its latest-tracked-editor
              // expression
              const columnName: any = isFieldTrackingLmbCol(column)
                ? (await lmbFieldQueryBuilder({ baseModel, column })).builder
                : await getColumnName(baseModel.context, column, columns);
              selectors.push(
                baseModel.dbDriver.raw('?? as ??', [
                  checkboxGroupKey({ baseModel, column, columnName }) ??
                    sqlNullIfBlank({ columnName, baseModel }),
                  getAs(column),
                ]),
              );
              groupBySelectors.push(getAs(column));
            }
            break;
        }
      }),
    );

    // Build the group-by query
    const qb = baseModel.dbDriver(baseModel.tnPath);
    // mssql and oracle count via nested derived tables — the inner projection
    // here does NOT add a COUNT aggregate (would conflict with the outer
    // grouping that happens in the derived table).
    if (!baseModel.isMssql && !baseModel.isOracle) {
      qb.count(`${baseModel.model.primaryKey?.column_name || '*'} as count`);
    }
    qb.select(...selectors);

    const aliasColObjMap = await baseModel.model.getAliasColObjMap(columns);

    const { filters: filterObj } = extractFilterFromXwhere(
      baseModel.context,
      where,
      aliasColObjMap,
    );
    await conditionV2(
      baseModel,
      [
        ...(baseModel.viewId
          ? [
              new Filter({
                children:
                  (await Filter.rootFilterList(baseModel.context, {
                    viewId: baseModel.viewId,
                  })) || [],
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
          children: filterObj,
          is_group: true,
          logical_op: 'and',
        }),
        ...(await getSearchFilters(baseModel, args)),
      ],
      qb,
    );

    // Exclude soft-deleted records
    const softDeleteFilterCount = await baseModel.getSoftDeleteFilter();
    if (softDeleteFilterCount) {
      qb.where(softDeleteFilterCount);
    }

    // mssql can't GROUP BY select aliases; oracle < 23c can't either (ORA-00904)
    // and no oracle version can GROUP BY a subquery-valued alias (ORA-22818).
    // For both, grouping is pushed to the outer derived table below. For other
    // engines, GROUP BY + HAVING on `qb`.
    if (!baseModel.isMssql && !baseModel.isOracle) {
      qb.groupBy(...groupBySelectors);

      // Add HAVING clause to filter groups by minimum count (e.g., count > 1 for duplicates only)
      if (args.minCount !== undefined && args.minCount > 0) {
        qb.havingRaw('COUNT(??) >= ?', [
          baseModel.model.primaryKey?.column_name || '*',
          args.minCount,
        ]);
      }
    }

    let qbP: Knex.QueryBuilder;
    if (baseModel.isMssql || baseModel.isOracle) {
      // mssql/oracle: project the group keys into a derived table and GROUP BY
      // those real columns —
      //   SELECT count(*) FROM (
      //     SELECT <aliases> FROM (qb) sub GROUP BY <aliases> [HAVING ...]
      //   ) grouped
      // mssql can't GROUP BY a select alias; oracle < 23c can't either
      // (ORA-00904) and no oracle version can GROUP BY a subquery-valued alias
      // (ORA-22818, lookup/rollup keys). The optimizer merges the inline
      // projection, so the plan matches a direct GROUP BY.
      const aliasRefs = groupBySelectors.map(() => '??').join(', ');
      const inner = baseModel.dbDriver
        .select(
          groupBySelectors.length
            ? baseModel.dbDriver.raw(aliasRefs, groupBySelectors)
            : baseModel.dbDriver.raw('1'),
        )
        .from(aliasDerivedTable(qb, 'sub'));

      if (groupBySelectors.length) {
        inner.groupByRaw(aliasRefs, groupBySelectors);

        // Filter to groups with at least minCount rows (duplicates-only).
        if (args.minCount !== undefined && args.minCount > 0) {
          inner.havingRaw('COUNT(*) >= ?', [args.minCount]);
        }
      }

      qbP = baseModel.dbDriver
        .count('*', { as: 'count' })
        .from(aliasDerivedTable(inner, 'grouped'));
    } else {
      // Wrap in a CTE so that we can reference grouped columns safely in all engines
      // SELECT COUNT(*) FROM (WITH grouped AS (<qb>) SELECT * FROM grouped g) sub
      const groupedCte = baseModel.dbDriver
        .with('grouped', qb.clone())
        .select('*')
        .from({ g: 'grouped' });
      qbP = baseModel.dbDriver
        .count('*', { as: 'count' })
        .from(groupedCte.as('sub'));
    }

    return (
      await baseModel.execAndParse(qbP, null, {
        raw: true,
        first: true,
        queryTimeout: getDataQueryTimeout(),
      })
    )?.count;
  };

  return {
    count,
    list,
  };
};
