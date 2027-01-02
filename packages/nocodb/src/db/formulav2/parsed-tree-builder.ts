import {
  type CallExpressionNode,
  ComparisonOperators,
  FormulaDataTypes,
  JSEPNode,
  type ParsedFormulaNode,
  UITypes,
  validateDateWithUnknownFormat,
} from 'nocodb-sdk';
import { convertDateFormatForConcat } from 'src/helpers/formulaFnHelper';
import mapFunctionName from '../mapFunctionName';
import {
  isBooleanFormulaType,
  pgBooleanAsNumberSql,
} from './formula-query-builder.helpers';
import {
  coalesceNumericOperand,
  ieeeDivisionSql,
  ieeeModuloSql,
  isPgIeeeEnabled,
  stripNaNSql,
} from './pg-ieee';
import type {
  BinaryExpressionNode,
  ComparisonOperator,
  IdentifierNode,
  LiteralNode,
  NcContext,
} from 'nocodb-sdk';
import type { Model } from 'src/models';
import type {
  FnParsedTreeNode,
  TAliasToColumn,
} from './formula-query-builder.types';
import type CustomKnex from '../CustomKnex';

const assignFnName = (pt: FnParsedTreeNode) => {
  if (pt.fnName) return;
  if (pt.dataType === FormulaDataTypes.STRING) {
    pt.fnName = 'CONCAT';
  } else {
    pt.fnName = 'ARITH';
  }
};

export const callExpressionBuilder = async ({
  context,
  pt,
  fn,
  prevBinaryOp,
  aliasToColumn,
  knex,
  model,
  columnIdToUidt,
}: {
  context: NcContext;
  pt: CallExpressionNode;
  fn: (
    pt: FnParsedTreeNode,
    prevBinaryOp?: string,
  ) => undefined | Promise<{ builder: any }>;
  prevBinaryOp: string;
  aliasToColumn: TAliasToColumn;
  knex: CustomKnex;
  model: Model;
  columnIdToUidt: Record<string, UITypes>;
}): Promise<{ builder: any }> => {
  switch (pt.callee.name.toUpperCase()) {
    case 'ADD':
    case 'SUM':
      if (pt.arguments.length > 1) {
        return fn(
          {
            type: JSEPNode.BINARY_EXP,
            operator: '+',
            // Preserve the numeric dataType from the original ADD/SUM call so
            // the MSSQL FLOAT-cast (see binaryExpressionBuilder) still fires —
            // otherwise `ADD({Num}, 10)` surfaces as the string '10' on mssql.
            dataType: pt.dataType,
            left: {
              type: JSEPNode.CALL_EXP,
              callee: { type: 'Identifier', name: 'COALESCE' },
              arguments: [
                pt.arguments[0],
                { type: JSEPNode.LITERAL, value: 0 } as ParsedFormulaNode,
              ],
            },
            right: { ...pt, arguments: pt.arguments.slice(1) },
          },
          prevBinaryOp,
        );
      } else {
        return fn(
          {
            type: JSEPNode.CALL_EXP,
            callee: { type: 'Identifier', name: 'COALESCE' },
            dataType: pt.dataType,
            arguments: [
              pt.arguments[0],
              { type: JSEPNode.LITERAL, value: 0 } as ParsedFormulaNode,
            ],
          },
          prevBinaryOp,
        );
      }
      break;
    case 'CONCAT':
      if (knex.clientType() === 'sqlite3') {
        if (pt.arguments.length > 1) {
          return fn(
            {
              type: JSEPNode.BINARY_EXP,
              operator: '||',
              left: pt.arguments[0],
              right: { ...pt, arguments: pt.arguments.slice(1) },
            },
            prevBinaryOp,
          );
        } else {
          return fn(pt.arguments[0], prevBinaryOp);
        }
      } else if (knex.clientType() === 'databricks') {
        const res = await mapFunctionName({
          pt,
          knex,
          aliasToCol: aliasToColumn,
          fn,
          prevBinaryOp,
          model,
        });
        if (res) return res;
      } else if (knex.clientType() === 'oracledb') {
        // The generic assembler below emits a literal n-ary `CONCAT(a, b, …)`.
        // Oracle 23ai accepts that syntax, but it returns VARCHAR2 (capped at
        // 4000 / 32767 bytes), so a large concatenation raises ORA-01489
        // ("result of string concatenation is too long") — whereas pg/mysql
        // build an unlimited TEXT result. Route through the oracle function
        // mapping instead, which chains the operands with `||` and wraps each
        // in TO_CLOB() so the result is an (unlimited) CLOB.
        const res = await mapFunctionName({
          pt,
          knex,
          aliasToCol: aliasToColumn,
          fn,
          prevBinaryOp,
          model,
        });
        if (res) return res;
      } else if (knex.clientType() === 'mssql' && pt.arguments.length === 1) {
        // The generic assembler below emits a literal n-ary `CONCAT(a, b, …)`,
        // but T-SQL's CONCAT takes 2 to 254 arguments and rejects a single one
        // ("The concat function requires 2 to 254 arguments"). The formula
        // spec allows one (`CONCAT(str1, [str2, ...])`, validation min: 1) and
        // pg/mysql accept it, so `CONCAT({Field})` is a valid formula that
        // only breaks on an MSSQL source. Pad with an empty string: CONCAT
        // coerces its operands to string and treats NULL as '', so the result
        // is unchanged — which `+` would not be, since NULL + '' is NULL.
        pt.arguments.push({
          type: 'Literal',
          value: '',
          raw: "''",
        } as (typeof pt.arguments)[number]);
      }
      break;
    case 'URL':
      /**
       * Added extra whitespace around URI and LABEL content to avoid conflicts during regex parsing.
       *
       * Reason for Adding Whitespace:
       * - Our URI syntax uses parentheses `(` and `)` to wrap URL and label content.
       * - Escaped parentheses `\(` and `\)` are allowed inside content, but without extra space,
       *   trailing backslashes (e.g., `\)`) near the closing parenthesis can cause incomplete group matches.
       * - Adding leading and trailing spaces around the content (`URI::( ` and ` )`) ensures that
       *   closing parentheses after escaped characters are parsed correctly.
       *
       * Example Case:
       * - Without space: `URI::(https://github.com/nocodb/nocodb/pull/10707\)`
       *   - Results in incomplete or invalid group matches.
       * - With space: `URI::( https://github.com/nocodb/nocodb/pull/10707\ )`
       *   - Handles escaped characters and parses content as expected.
       *
       * How It Works:
       * - The backend adds a leading space after `URI::(` and before the closing `)`.
       * - For labels, a leading space is added after `LABEL::(` and before `)`.
       * - The frontend regex is updated to accommodate these changes.
       *
       */
      return fn(
        {
          type: JSEPNode.CALL_EXP,
          arguments: [
            {
              type: JSEPNode.LITERAL,
              value: 'URI::( ',
              raw: '"URI::( "',
            },
            // wrap with replace function to escape parenthesis since it has special meaning in our URI syntax
            {
              type: JSEPNode.CALL_EXP,
              arguments: [
                {
                  type: JSEPNode.CALL_EXP,
                  arguments: [
                    pt.arguments[0],
                    {
                      type: JSEPNode.LITERAL,
                      value: '(',
                      raw: '"("',
                    },
                    {
                      type: JSEPNode.LITERAL,
                      value: '\\(',
                      raw: '"\\("',
                    },
                  ],
                  callee: {
                    type: 'Identifier',
                    name: 'REPLACE',
                  },
                },
                {
                  type: JSEPNode.LITERAL,
                  value: ')',
                  raw: '")"',
                },
                {
                  type: JSEPNode.LITERAL,
                  value: '\\)',
                  raw: '"\\)"',
                },
              ],
              callee: {
                type: 'Identifier',
                name: 'REPLACE',
              },
            },
            {
              type: JSEPNode.LITERAL,
              value: ' )',
              raw: '" )"',
            },
            ...(pt.arguments[1]
              ? ([
                  {
                    type: JSEPNode.LITERAL,
                    value: ' LABEL::( ',
                    raw: ' LABEL::( ',
                  },

                  // wrap with replace function to escape parenthesis since it has special meaning in our URI syntax
                  {
                    type: JSEPNode.CALL_EXP,
                    arguments: [
                      {
                        type: JSEPNode.CALL_EXP,
                        arguments: [
                          pt.arguments[1],
                          {
                            type: JSEPNode.LITERAL,
                            value: '(',
                            raw: '"("',
                          },
                          {
                            type: JSEPNode.LITERAL,
                            value: '\\(',
                            raw: '"\\("',
                          },
                        ],
                        callee: {
                          type: 'Identifier',
                          name: 'REPLACE',
                        },
                      },
                      {
                        type: JSEPNode.LITERAL,
                        value: ')',
                        raw: '")"',
                      },
                      {
                        type: JSEPNode.LITERAL,
                        value: '\\)',
                        raw: '"\\)"',
                      },
                    ],
                    callee: {
                      type: 'Identifier',
                      name: 'REPLACE',
                    },
                  },
                  {
                    type: JSEPNode.LITERAL,
                    value: ' )',
                    raw: '" )"',
                  },
                ] as ParsedFormulaNode[])
              : ([] as ParsedFormulaNode[])),
          ],
          callee: {
            type: 'Identifier',
            name: 'CONCAT',
          },
        },
        prevBinaryOp,
      );
      break;
    default:
      {
        const res = await mapFunctionName({
          pt,
          knex,
          aliasToCol: aliasToColumn,
          fn,
          prevBinaryOp,
          model,
        });
        if (res) return res;
      }
      break;
  }

  const calleeName = pt.callee.name.toUpperCase();
  const callArgs = (
    await Promise.all(
      pt.arguments.map(async (arg) => {
        let query = (await fn(arg)).builder.toQuery();
        if (calleeName === 'CONCAT') {
          if (
            knex.clientType() === 'pg' &&
            isBooleanFormulaType((arg as FnParsedTreeNode).dataType)
          ) {
            query = pgBooleanAsNumberSql(query);
          }
          if (knex.clientType() !== 'sqlite3') {
            query = await convertDateFormatForConcat(
              context,
              arg,
              columnIdToUidt,
              query,
              knex.clientType(),
            );
          } else {
            // sqlite3: special handling - See BinaryExpression
          }

          if (knex.clientType() === 'mysql2') {
            // mysql2: CONCAT() returns NULL if any argument is NULL.
            // adding IFNULL to convert NULL values to empty strings
            return `IFNULL(${query}, '')`;
          } else {
            // do nothing
            // pg: Concatenate all arguments. NULL arguments are ignored.
            // sqlite3: special handling - See BinaryExpression
          }
        }
        return query;
      }),
    )
  ).join();
  return {
    builder: knex.raw(`${calleeName}(${callArgs})`.replace(/\?/g, '\\?')),
  };
};

export const binaryExpressionBuilder = async ({
  context,
  pt,
  fn,
  prevBinaryOp,
  knex,
  columnIdToUidt,
  aliasToColumn,
  model,
}: {
  context: NcContext;
  pt: BinaryExpressionNode;
  fn: (
    pt: FnParsedTreeNode,
    prevBinaryOp?: string,
  ) => undefined | Promise<{ builder: any }>;
  prevBinaryOp: string;
  knex: CustomKnex;
  columnIdToUidt: Record<string, UITypes>;
  aliasToColumn: TAliasToColumn;
  model: Model;
}) => {
  // treat `&` as shortcut for concat
  if (pt.operator === '&') {
    return fn(
      {
        type: JSEPNode.CALL_EXP,
        arguments: [pt.left, pt.right],
        callee: {
          type: 'Identifier',
          name: 'CONCAT',
        },
      },
      prevBinaryOp,
    );
  }

  // if operator is + and expected return type is string, convert to concat
  if (pt.operator === '+' && pt.dataType === FormulaDataTypes.STRING) {
    return fn(
      {
        type: JSEPNode.CALL_EXP,
        arguments: [pt.left, pt.right],
        callee: {
          type: 'Identifier',
          name: 'CONCAT',
        },
      },
      prevBinaryOp,
    );
  }

  // pg: a boolean operand of arithmetic, an ordering comparison or an equality
  // against a number is used as 1/0. `/` gets it through FLOAT().
  const boolAsNumber = { left: false, right: false };
  if (knex.clientType() === 'pg') {
    for (const [side, other] of [
      ['left', 'right'],
      ['right', 'left'],
    ] as const) {
      boolAsNumber[side] =
        isBooleanFormulaType(pt[side].dataType) &&
        (['+', '-', '*', '%', '<', '>', '<=', '>='].includes(pt.operator) ||
          (['==', '=', '!='].includes(pt.operator) &&
            pt[other].dataType === FormulaDataTypes.NUMERIC));
    }
  }
  // `=` too: the tree is built more than once and `==` is rewritten in place.
  const isBoolNumberEquality =
    ['==', '=', '!='].includes(pt.operator) &&
    (boolAsNumber.left || boolAsNumber.right);

  // if operator is == or !=, then handle comparison with BLANK which should accept NULL and empty string
  if (pt.operator === '==' || pt.operator === '!=') {
    for (const operand of isBoolNumberEquality ? [] : ['left', 'right']) {
      if (
        pt[operand].dataType === FormulaDataTypes.BOOLEAN &&
        pt[operand === 'left' ? 'right' : 'left'].dataType ===
          FormulaDataTypes.NUMERIC
      ) {
        pt[operand === 'left' ? 'right' : 'left'] = {
          type: JSEPNode.CALL_EXP,
          arguments: [pt[operand === 'left' ? 'right' : 'left']],
          callee: {
            type: 'Identifier',
            name: 'BOOLEAN',
          },
          dataType: FormulaDataTypes.BOOLEAN,
        };
      }
    }
    if (
      (pt.left as CallExpressionNode).callee?.name !==
      (pt.right as CallExpressionNode).callee?.name
    ) {
      // if left/right is BLANK, accept both NULL and empty string
      for (const operand of ['left', 'right']) {
        if (
          pt[operand].type === 'CallExpression' &&
          pt[operand].callee.name === 'BLANK'
        ) {
          const isString =
            pt[operand === 'left' ? 'right' : 'left'].dataType ===
            FormulaDataTypes.STRING;
          let calleeName;

          if (pt.operator === '==') {
            calleeName = isString ? 'ISBLANK' : 'ISNULL';
          } else {
            calleeName = isString ? 'ISNOTBLANK' : 'ISNOTNULL';
          }

          return fn(
            {
              type: JSEPNode.CALL_EXP,
              arguments: [operand === 'left' ? pt.right : pt.left],
              callee: {
                type: 'Identifier',
                name: calleeName,
              },
            },
            prevBinaryOp,
          );
        }
      }
    }
  }

  if (pt.operator === '==') {
    pt.operator = '=';
    // if left/right is of different type, convert to string and compare
    if (
      !isBoolNumberEquality &&
      pt.left.dataType !== pt.right.dataType &&
      [pt.left.dataType, pt.right.dataType].every(
        (type) => type !== FormulaDataTypes.NULL,
      )
    ) {
      pt.left = {
        type: JSEPNode.CALL_EXP,
        arguments: [pt.left],
        callee: {
          type: 'Identifier',
          name: 'STRING',
        },
      };
      pt.right = {
        type: JSEPNode.CALL_EXP,
        arguments: [pt.right],
        callee: {
          type: 'Identifier',
          name: 'STRING',
        },
      };
    }
  }

  // The `/` rewrite below replaces the operand nodes with FLOAT() wrappers that
  // carry no dataType, so capture the operand types first.
  const leftDataType = pt.left.dataType;
  const rightDataType = pt.right.dataType;

  if (pt.operator === '/') {
    pt.left = {
      callee: { name: 'FLOAT' },
      type: JSEPNode.CALL_EXP,
      arguments: [pt.left],
    };
    pt.right = {
      callee: { name: 'FLOAT' },
      type: JSEPNode.CALL_EXP,
      arguments: [pt.right],
    };
  }
  assignFnName(pt.left as FnParsedTreeNode);
  assignFnName(pt.right as FnParsedTreeNode);

  let left = (await fn(pt.left, pt.operator)).builder.toQuery();
  let right = (await fn(pt.right, pt.operator)).builder.toQuery();
  // A same-operator child is not wrapped by fn, so `a - (b - c)` would emit `a - b - c`.
  if (
    ['-', '%'].includes(pt.operator) &&
    pt.right.type === JSEPNode.BINARY_EXP &&
    (pt.right as BinaryExpressionNode).operator === pt.operator
  ) {
    right = `(${right})`;
  }

  if (boolAsNumber.left) left = pgBooleanAsNumberSql(left);
  if (boolAsNumber.right) right = pgBooleanAsNumberSql(right);

  // Blank numerics behave as 0 in arithmetic and comparisons (pg only).
  // Applied in every mode, not just display: if display coalesced but sort did
  // not, a blank operand would render as a number yet sort as NULL.
  if (
    isPgIeeeEnabled(knex) &&
    ['+', '-', '*', '/', '%', '<', '>', '<=', '>=', '=', '!='].includes(
      pt.operator,
    )
  ) {
    // `/` operands are numeric by construction — FLOAT()-wrapped above.
    const isDivision = pt.operator === '/';
    if (isDivision || leftDataType === FormulaDataTypes.NUMERIC) {
      left = coalesceNumericOperand(left, knex);
    }
    if (isDivision || rightDataType === FormulaDataTypes.NUMERIC) {
      right = coalesceNumericOperand(right, knex);
    }
  }

  // Ordering comparisons (<, <=, >, >=) need numeric operands. A formula can put
  // a text-typed expression on one side — e.g. IF(cond, "", <number>), whose
  // mixed string/numeric branches the IF mapper unifies to text (`(?)::text`) —
  // while the other side is a number. On strict-typed DBs `text <= 1` fails
  // (Postgres `42883 operator does not exist: text <= integer`), surfacing as a
  // 500 on the formula dry-run / list. Coerce the text operand to a NULL-safe
  // numeric so a blank/non-numeric value becomes NULL (row excluded) rather than
  // erroring, matching the numeric intent of the comparison.
  const isOrderingComparison = ['<', '<=', '>', '>='].includes(pt.operator);
  let coercedToNumber = false;
  if (isOrderingComparison) {
    const toSafeNumeric = (expr: string): string => {
      switch (knex.clientType()) {
        case 'pg':
          // btrim + regex guard so non-numeric/empty text yields NULL instead of
          // an "invalid input syntax for type double precision" runtime error.
          return `(CASE WHEN btrim((${expr})::text) ~ '^[-+]?[0-9]+(\\.[0-9]+)?$' THEN (${expr})::double precision END)`;
        case 'mssql':
          // TRY_CAST('' AS FLOAT) is 0, not NULL
          return `TRY_CAST(NULLIF(LTRIM(RTRIM(${expr})), '') AS FLOAT)`;
        case 'oracledb':
          return `CAST(${expr} AS BINARY_DOUBLE DEFAULT NULL ON CONVERSION ERROR)`;
        // mysql reads 'x' as 0 and sqlite ranks any text above any number;
        // both take pg's rule: numeric text compares as a number, else NULL
        case 'mysql2':
        case 'mysql':
          return `(CASE WHEN TRIM(${expr}) REGEXP '^[-+]?[0-9]+([.][0-9]+)?$' THEN (TRIM(${expr}) + 0e0) END)`;
        case 'sqlite3': {
          const unsigned = `(CASE WHEN substr(TRIM(${expr}), 1, 1) IN ('+', '-') THEN substr(TRIM(${expr}), 2) ELSE TRIM(${expr}) END)`;
          return `(CASE WHEN ${unsigned} <> '' AND ${unsigned} NOT GLOB '*[^0-9.]*' AND ${unsigned} NOT GLOB '*.*.*' AND ${unsigned} NOT GLOB '.*' AND ${unsigned} NOT GLOB '*.' THEN CAST(TRIM(${expr}) AS REAL) END)`;
        }
        default:
          return expr;
      }
    };

    if (
      pt.left.dataType === FormulaDataTypes.STRING &&
      pt.right.dataType === FormulaDataTypes.NUMERIC
    ) {
      left = toSafeNumeric(left);
      coercedToNumber = true;
    } else if (
      pt.right.dataType === FormulaDataTypes.STRING &&
      pt.left.dataType === FormulaDataTypes.NUMERIC
    ) {
      right = toSafeNumeric(right);
      coercedToNumber = true;
    }

    // Same rule the filter layer applies to gt/lt/gte/lte: NaN satisfies no
    // ordering comparison. Without this a divide-by-zero row takes the true
    // branch of `> 100`, silently flipping the IF around it.
    if (isPgIeeeEnabled(knex)) {
      if (pt.left.dataType === FormulaDataTypes.NUMERIC) {
        left = stripNaNSql(left);
      }
      if (pt.right.dataType === FormulaDataTypes.NUMERIC) {
        right = stripNaNSql(right);
      }
    }
  }

  let sql = `${left} ${pt.operator} ${right}`;

  if (
    ComparisonOperators.includes(pt.operator as ComparisonOperator) &&
    ['pg', 'mssql', 'oracledb'].includes(knex.clientType())
  ) {
    // A Date field against a value these dialects can't compare it with (''
    // throws `zero-length delimited identifier` in pg) reads as a blank check.
    const blankCheck = (
      dateSql: string,
      other: BinaryExpressionNode['right'],
    ) => {
      // Another date (a Date field, TODAY(), DATEADD(...)) compares as is. A
      // multi-value lookup compiles to aggregated text, so it stays a blank check.
      if (other.type !== JSEPNode.LITERAL) {
        return other.dataType === FormulaDataTypes.DATE && !other.isDataArray
          ? undefined
          : `${dateSql} IS NOT NULL `;
      }
      const value = (other as LiteralNode).value;
      if (value === '') {
        return pt.operator === '='
          ? `${dateSql} IS NULL `
          : `${dateSql} IS NOT NULL `;
      }
      return validateDateWithUnknownFormat(value as string)
        ? undefined
        : `${dateSql} IS NOT NULL `;
    };
    if (columnIdToUidt[(pt.left as IdentifierNode).name] === UITypes.Date) {
      sql = blankCheck(left, pt.right) ?? sql;
    }
    if (columnIdToUidt[(pt.right as IdentifierNode).name] === UITypes.Date) {
      sql = blankCheck(right, pt.left) ?? sql;
    }
  }

  // a side already read as a number keeps its NULL: '' would rank above numbers
  if (
    (pt.left as FnParsedTreeNode).fnName === 'CONCAT' &&
    knex.clientType() === 'sqlite3' &&
    !coercedToNumber
  ) {
    // handle date format: only for the CONCAT(x) operand of the SQLite CONCAT
    // rewrite or a call that returns a date. Other calls such as YEAR({date})
    // keep their own value.
    const dateArg = (node: ParsedFormulaNode) =>
      (node as CallExpressionNode)?.callee?.name?.toUpperCase() === 'CONCAT' ||
      node?.dataType === FormulaDataTypes.DATE
        ? (node as CallExpressionNode).arguments?.[0]
        : undefined;
    left = await convertDateFormatForConcat(
      context,
      dateArg(pt.left),
      columnIdToUidt,
      left,
      knex.clientType(),
    );
    right = await convertDateFormatForConcat(
      context,
      dateArg(pt.right),
      columnIdToUidt,
      right,
      knex.clientType(),
    );

    // handle NULL values when calling CONCAT for sqlite3
    sql = `COALESCE(${left}, '') ${pt.operator} COALESCE(${right},'')`;
  }

  if (
    knex.clientType() === 'mysql2' &&
    ['+', '-', '*', '/', '%'].includes(pt.operator)
  ) {
    // arithmetic keeps NULL, as on the other databases: `x / 0` and `NULL * 5`
    // are NULL, not 0
    sql = `${sql} `;
  } else if (knex.clientType() === 'mysql2') {
    sql = `IFNULL(${left} ${pt.operator} ${right}, ${
      pt.operator === '='
        ? pt.left.type === 'Literal'
          ? (pt.left as LiteralNode).value === ''
          : (pt.right as LiteralNode).value === ''
        : pt.operator === '!='
        ? pt.left.type !== 'Literal'
          ? (pt.left as any).value === ''
          : (pt.right as any).value === ''
        : 0
    })`;
  } else if (
    knex.clientType() === 'sqlite3' ||
    knex.clientType() === 'pg' ||
    knex.clientType() === 'mssql' ||
    knex.clientType() === 'oracledb'
  ) {
    // SQL Server has no `TEXT` cast (use NVARCHAR(MAX)) and no boolean literals
    // (use 1/0 instead of true/false). NULLIF divide-by-zero works as-is.
    // Oracle stores '' as NULL, so `= ''` / `!= ''` reduce to `IS [NOT] NULL` —
    // a `CAST(x …) != ''` arm would never be true there, and `CAST(x AS TEXT)`
    // is invalid anyway (ORA-00902).
    const isMssql = knex.clientType() === 'mssql';
    const isOracle = knex.clientType() === 'oracledb';
    const textType = isMssql ? 'NVARCHAR(MAX)' : 'TEXT';
    if (pt.operator === '=') {
      if (pt.left.type === 'Literal' && pt.left.value === '') {
        sql = isOracle
          ? `${right} IS NULL`
          : `${right} IS NULL OR CAST(${right} AS ${textType}) = ''`;
      } else if (pt.right.type === 'Literal' && pt.right.value === '') {
        sql = isOracle
          ? `${left} IS NULL`
          : `${left} IS NULL OR CAST(${left} AS ${textType}) = ''`;
      }
    } else if (pt.operator === '!=') {
      if (pt.left.type === 'Literal' && pt.left.value === '') {
        sql = isOracle
          ? `${right} IS NOT NULL`
          : `${right} IS NOT NULL AND CAST(${right} AS ${textType}) != ''`;
      } else if (pt.right.type === 'Literal' && pt.right.value === '') {
        sql = isOracle
          ? `${left} IS NOT NULL`
          : `${left} IS NOT NULL AND CAST(${left} AS ${textType}) != ''`;
      }
    }

    // T-SQL has no boolean type, so bare predicates are invalid in scalar
    // contexts. CASE-materialize all comparisons to 1/0 on mssql; pg/sqlite
    // only need `=`/`!=` wrapped to coerce them into a boolean-shaped value.
    // Oracle predicates are equally invalid in scalar contexts — same CASE
    // 1/0 shape as mssql.
    const isMssqlScalarComparison =
      (isMssql || isOracle) &&
      ['=', '!=', '<', '>', '<=', '>='].includes(pt.operator) &&
      prevBinaryOp !== 'AND' &&
      prevBinaryOp !== 'OR';

    if (
      isMssqlScalarComparison ||
      ((pt.operator === '=' || pt.operator === '!=') &&
        prevBinaryOp !== 'AND' &&
        prevBinaryOp !== 'OR')
    ) {
      sql =
        isMssql || isOracle
          ? `(CASE WHEN ${sql} THEN 1 ELSE 0 END )`
          : `(CASE WHEN ${sql} THEN true ELSE false END )`;
    } else if (pt.operator === '/' && isPgIeeeEnabled(knex)) {
      // Operands are already DOUBLE PRECISION via the FLOAT() wrap above, so
      // the IEEE branches unify as float8 — `numeric` could not hold Infinity
      // before PG 14.
      // Always the IEEE form: a divide-by-zero is a value, not a mode. The
      // one consumer that cannot take it — aggregation — drops non-finite rows
      // at its own site (excludeNonFiniteSql), so nothing has to be threaded
      // through the recursion here.
      sql = ieeeDivisionSql(left, right);
    } else if (pt.operator === '%' && isPgIeeeEnabled(knex)) {
      // `%` is the operator spelling of MOD(), so it gets MOD's lowering. It
      // needs it: the COALESCE above turns a blank divisor into a literal 0,
      // which pg rejects with `division by zero` instead of returning NULL.
      sql = ieeeModuloSql(left, right);
    } else if (pt.operator === '%' && knex.clientType() === 'pg') {
      // pg raises on a zero divisor (a blank one is COALESCEd to 0), failing
      // every row; blank that row instead.
      sql = `${left} % NULLIF(${right}, 0)`;
    } else if (pt.operator === '%' && knex.clientType() === 'sqlite3') {
      // SQLite's `%` casts both sides to integers (5.5 % 2 is 1); mod() keeps
      // the decimals but returns a float, so whole numbers stay on `%`
      sql = `(CASE WHEN typeof(${left}) = 'integer' AND typeof(${right}) = 'integer' THEN ${left} % ${right} ELSE mod(${left}, ${right}) END)`;
    } else if (pt.operator === '/') {
      // handle divide by zero
      const right = await callExpressionBuilder({
        context,
        pt: {
          callee: { name: 'NULLIF', type: 'Identifier' },
          dataType: FormulaDataTypes.NUMERIC,
          type: JSEPNode.CALL_EXP,
          arguments: [
            pt.right,
            {
              type: JSEPNode.LITERAL,
              dataType: FormulaDataTypes.NUMERIC,
              value: 0,
              raw: '0',
            },
          ],
        } as CallExpressionNode,
        fn,
        prevBinaryOp,
        aliasToColumn,
        knex,
        model,
        columnIdToUidt,
      });
      sql = `${left} ${pt.operator} ${right.builder}`;
    } else {
      sql = `${sql} `;
    }
  }

  // MSSQL: arithmetic over BIGINT/DECIMAL/NUMERIC preserves the input type,
  // and tedious returns those as JS strings (precision preservation). NocoDB
  // Number maps to BIGINT, so `{Number} + 10` would surface as `'10'`. Cast
  // the result to FLOAT so the formula matches pg/mysql/sqlite, which return
  // these as JS numbers. Only applies to numeric +/-/* — comparisons already
  // materialize to CASE 1/0 above, and `/` double-casts its operands to FLOAT.
  if (
    knex.clientType() === 'mssql' &&
    ['+', '-', '*'].includes(pt.operator) &&
    pt.dataType === FormulaDataTypes.NUMERIC
  ) {
    sql = `CAST(${sql} AS FLOAT)`;
  }

  const query = knex.raw(sql.replace(/\?/g, '\\?'));
  if (prevBinaryOp && pt.operator !== prevBinaryOp) {
    query.wrap('(', ')');
  }
  return { builder: query };
};
