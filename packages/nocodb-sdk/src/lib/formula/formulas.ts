import { validateDateWithUnknownFormat } from '../dateTimeHelper';
import { FormulaDataTypes, FormulaErrorType, JSEPNode } from './enums';
import { FormulaError } from './error';
import {
  CallExpressionNode,
  FormulaMeta,
  FormulaMetaArgValuesValidation,
  FormulaMetaCustomValidation,
  ParsedFormulaNode,
} from './types';
import UITypes, { isLinksOrLTAR, isVirtualCol } from '~/lib/UITypes';
import { isSystemColumn } from '~/lib/helperFunctions';
import { MssqlUi } from '~/lib/sqlUi/MssqlUi';
import { SqliteUi } from '~/lib/sqlUi/SqliteUi';
export const API_DOC_PREFIX = 'https://nocodb.com/docs/product-docs/fields';

// CREATED_TIME(): the system CreatedTime field only. It records no field
// dependency, so a user column could be deleted from under it.
export const findCreatedTimeColumn = <
  T extends { uidt?: string; system?: unknown }
>(
  columns: T[]
): T | undefined =>
  columns?.find(
    (column) => column.uidt === UITypes.CreatedTime && column.system
  );

// DATETIME_FORMAT / DATETIME_PARSE presets (en, as Day.js' LocalizedFormat)
// and tokens; the backend format handlers read these too
export const DATETIME_FORMAT_PRESETS: Record<string, string> = {
  LTS: 'h:mm:ss A',
  LT: 'h:mm A',
  LLLL: 'dddd, MMMM D, YYYY h:mm A',
  LLL: 'MMMM D, YYYY h:mm A',
  LL: 'MMMM D, YYYY',
  L: 'MM/DD/YYYY',
  llll: 'ddd, MMM D, YYYY h:mm A',
  lll: 'MMM D, YYYY h:mm A',
  ll: 'MMM D, YYYY',
  l: 'M/D/YYYY',
};
export const DATETIME_FORMAT_TOKENS = [
  'YYYY',
  'YY',
  'MMMM',
  'MMM',
  'MM',
  'M',
  'Do',
  'DD',
  'D',
  'dddd',
  'ddd',
  'dd',
  'd',
  'HH',
  'H',
  'hh',
  'h',
  'mm',
  'm',
  'ss',
  's',
  'SSS',
  'A',
  'a',
];
// SQLite reads the parts by position
const DATETIME_PARSE_SQLITE_TOKENS = [
  'YYYY',
  'YY',
  'MM',
  'DD',
  'HH',
  'hh',
  'mm',
  'ss',
  'SSS',
  'A',
  'a',
];
// Day.js tokens no dialect reads; unchecked they would be matched as literal text
const DATETIME_PARSE_UNSUPPORTED_TOKENS = [
  'ZZ',
  'Z',
  'X',
  'x',
  'Q',
  'SS',
  'S',
  'kk',
  'k',
  'ww',
  'w',
  'WW',
  'W',
  'gggg',
  'GGGG',
];
const DATETIME_PARSE_MATCH_ORDER = [
  ...Object.keys(DATETIME_FORMAT_PRESETS),
  ...DATETIME_FORMAT_TOKENS,
  ...DATETIME_PARSE_UNSUPPORTED_TOKENS,
].sort((a, b) => b.length - a.length);

// the tokens of a Day.js format, presets expanded and `[...]` text skipped
const datetimeParseFormatTokens = (format: string): string[] => {
  const tokens: string[] = [];
  let i = 0;
  while (i < format.length) {
    const end = format[i] === '[' ? format.indexOf(']', i + 1) : -1;
    if (end !== -1) {
      i = end + 1;
      continue;
    }
    const token = DATETIME_PARSE_MATCH_ORDER.find((t) =>
      format.startsWith(t, i)
    );
    if (!token) {
      i++;
      continue;
    }
    tokens.push(
      ...(DATETIME_FORMAT_PRESETS[token]
        ? datetimeParseFormatTokens(DATETIME_FORMAT_PRESETS[token])
        : [token])
    );
    i += token.length;
  }
  return tokens;
};

// TEXTBEFORE / TEXTAFTER / SUBSTITUTE instance: a non-zero integer
export const isFormulaInstanceNumber = (value: number) =>
  Number.isInteger(value) && value !== 0;

// a number, or a negated one, written in the formula
export const formulaNumericLiteral = (
  node?: ParsedFormulaNode
): number | undefined => {
  if (node?.type === JSEPNode.LITERAL && typeof node.value === 'number') {
    return node.value;
  }
  if (
    node?.type === JSEPNode.UNARY_EXP &&
    node.operator === '-' &&
    node.argument?.type === JSEPNode.LITERAL &&
    typeof node.argument.value === 'number'
  ) {
    return -node.argument.value;
  }
  return undefined;
};

// TEXTBEFORE / TEXTAFTER / SUBSTITUTE instance: the checks the backend makes
// when building the SQL (MSSQL finds only the first and last occurrence)
// A typed negative length is a mistake; one read from a field is empty
const substringLengthValidation: FormulaMetaArgValuesValidation = (
  parsedTree
) => {
  const length = parsedTree.arguments?.[2];
  const value = length ? formulaNumericLiteral(length) : undefined;
  if (value !== undefined && value < 0) {
    throw new FormulaError(
      FormulaErrorType.INVALID_ARG_VALUE,
      {},
      'Negative substring length not allowed'
    );
  }
};

const instanceArgValidation =
  (index: number): FormulaMetaArgValuesValidation =>
  (parsedTree, sqlUI) => {
    const node = parsedTree.arguments?.[index];
    if (!node) return;
    const calleeName = parsedTree.callee?.name?.toUpperCase();
    const value = formulaNumericLiteral(node);
    if (value !== undefined && !isFormulaInstanceNumber(value)) {
      throw new FormulaError(
        FormulaErrorType.INVALID_ARG_VALUE,
        { calleeName, position: index + 1 },
        `The instance argument of ${calleeName} must be a non-zero integer`
      );
    }
    if (sqlUI instanceof MssqlUi && value !== 1 && value !== -1) {
      throw new FormulaError(
        FormulaErrorType.INVALID_ARG_VALUE,
        { calleeName, position: index + 1 },
        `The instance argument of ${calleeName} must be the number 1 or -1, typed in the formula, on this database`
      );
    }
  };

const customValidationArray: FormulaMetaCustomValidation = (
  _argTypes: FormulaDataTypes[],
  parsedTree: CallExpressionNode
) => {
  if (
    // check if first parameter exists
    !parsedTree.arguments?.[0] ||
    (!parsedTree.arguments?.[0]?.isDataArray &&
      // data type array is backward compatibility
      parsedTree.arguments?.[0]?.dataType !== FormulaDataTypes.ARRAY)
  ) {
    throw new FormulaError(
      FormulaErrorType.TYPE_MISMATCH,
      { key: 'msg.formula.firstParamArray' },
      'First parameter need to be array. Either it is a link with Has Many / Many to Many relation, or either a Formula or Lookup that reference the link'
    );
  }
};

const isListArg = (arg?: ParsedFormulaNode) =>
  !!arg && (!!arg.isDataArray || arg.dataType === FormulaDataTypes.ARRAY);

// MultiSelect and User values are comma-separated lists
const MULTI_VALUE_UIDTS: string[] = [UITypes.MultiSelect, UITypes.User];

const customValidationArrayOrMultiValue: FormulaMetaCustomValidation = (
  _argTypes: FormulaDataTypes[],
  parsedTree: CallExpressionNode
) => {
  const arg = parsedTree.arguments?.[0];
  if (
    isListArg(arg) ||
    MULTI_VALUE_UIDTS.includes(arg?.referencedColumn?.uidt ?? '')
  ) {
    return;
  }
  const calleeName = parsedTree.callee?.name?.toUpperCase();
  throw new FormulaError(
    FormulaErrorType.TYPE_MISMATCH,
    { key: 'msg.formula.firstParamMultiValueOrArray', calleeName },
    `The first parameter of ${calleeName} must be a MultiSelect or User field, or a list: a Has Many / Many to Many link, or a Lookup or Formula that references one`
  );
};

// lists are counted only where the other array functions run
const listArgDialectValidation: FormulaMetaArgValuesValidation = (
  parsedTree,
  sqlUI
) => {
  if (
    isListArg(parsedTree.arguments?.[0]) &&
    sqlUI?.getUnsupportedFnList().includes('ARRAYUNIQUE')
  ) {
    const calleeName = parsedTree.callee?.name?.toUpperCase();
    throw new FormulaError(
      FormulaErrorType.INVALID_ARG,
      { key: 'msg.formula.listArgUnavailable', calleeName },
      `${calleeName} of a list is unavailable for your database; it can count a MultiSelect or User field`
    );
  }
};

// WORKDAY / WORKDAY_DIFF: positions (0-based) of the date and numeric args;
// the optional last arg is the comma-separated holidays text
const workdayArgsValidation =
  (dateArgs: number[], numericArg?: number): FormulaMetaCustomValidation =>
  (argTypes: FormulaDataTypes[], parsedTree: CallExpressionNode) => {
    const calleeName = parsedTree.callee?.name?.toUpperCase();
    const mismatch = (position: number, type: string) => {
      throw new FormulaError(
        FormulaErrorType.TYPE_MISMATCH,
        { key: 'msg.formula.typeIsExpected', type, calleeName, position },
        `${calleeName} requires a ${type} at position ${position}`
      );
    };
    const isLooseType = (type: FormulaDataTypes) =>
      type === FormulaDataTypes.NULL || type === FormulaDataTypes.UNKNOWN;

    const holidaysArg = numericArg === undefined ? 2 : numericArg + 1;
    parsedTree.arguments.forEach((arg: any, i: number) => {
      const type = argTypes[i];
      if (dateArgs.includes(i)) {
        if (arg.type === JSEPNode.LITERAL) {
          if (!validateDateWithUnknownFormat(arg.value))
            mismatch(i + 1, 'date');
        } else if (
          type !== FormulaDataTypes.DATE &&
          type !== FormulaDataTypes.STRING &&
          !isLooseType(type)
        ) {
          mismatch(i + 1, 'date');
        }
      } else if (i === numericArg) {
        if (arg.type === JSEPNode.LITERAL) {
          if (typeof arg.value !== 'number') mismatch(i + 1, 'numeric');
        } else if (
          type !== FormulaDataTypes.NUMERIC &&
          type !== FormulaDataTypes.STRING &&
          !isLooseType(type)
        ) {
          mismatch(i + 1, 'numeric');
        }
      } else if (i === holidaysArg) {
        if (arg.type === JSEPNode.LITERAL) {
          if (typeof arg.value !== 'string') mismatch(i + 1, 'text');
        } else if (type === FormulaDataTypes.DATE) {
          // only a bare YYYY-MM-DD is parsed, so accept just a Date field or a
          // Date lookup: a formula (e.g. DATEADD), directly or behind a lookup,
          // inherits the Date reference but renders a timestamp on PG
          const ref = arg.referencedColumn;
          // (a date-only formula is referenced as itself, flagged dateOnly)
          const isDateFieldOrLookup =
            arg.type === JSEPNode.IDENTIFIER &&
            ref?.uidt === UITypes.Date &&
            ((ref.id === arg.name && !ref.dateOnly) ||
              (ref.intermediaryUidt === UITypes.Lookup &&
                ref.intermediaryId === arg.name &&
                ref.directLookup));
          if (!isDateFieldOrLookup) mismatch(i + 1, 'text or Date field');
        } else if (type !== FormulaDataTypes.STRING && !isLooseType(type)) {
          mismatch(i + 1, 'text');
        }
      }
    });
  };

export type DateCompareUnit =
  | 'year'
  | 'month'
  | 'week'
  | 'day'
  | 'hour'
  | 'minute'
  | 'second';

// IS_SAME / IS_AFTER / IS_BEFORE unit argument → canonical unit
export const DATE_COMPARE_UNITS: Record<string, DateCompareUnit> = {
  year: 'year',
  years: 'year',
  y: 'year',
  month: 'month',
  months: 'month',
  M: 'month',
  week: 'week',
  weeks: 'week',
  w: 'week',
  day: 'day',
  days: 'day',
  d: 'day',
  hour: 'hour',
  hours: 'hour',
  h: 'hour',
  minute: 'minute',
  minutes: 'minute',
  m: 'minute',
  second: 'second',
  seconds: 'second',
  s: 'second',
};

const DATETIME_DIFF_UNITS = [
  'milliseconds',
  'ms',
  'seconds',
  's',
  'minutes',
  'm',
  'hours',
  'h',
  'days',
  'd',
  'weeks',
  'w',
  'months',
  'M',
  'quarters',
  'Q',
  'years',
  'y',
];

// Date literals at `dateArgs` must parse; the unit at `unitArg` must be one of
// `units` and a literal, since the unit picks the SQL shape at build time.
const dateUnitArgsValidation =
  (
    dateArgs: number[],
    unitArg: number,
    units: string[]
  ): FormulaMetaCustomValidation =>
  (argTypes: FormulaDataTypes[], parsedTree: CallExpressionNode) => {
    const calleeName = parsedTree.callee?.name?.toUpperCase();
    for (const i of dateArgs) {
      const arg = parsedTree.arguments[i];
      const type = argTypes[i];
      if (
        arg &&
        (arg.type === JSEPNode.LITERAL
          ? typeof arg.value !== 'string' ||
            !validateDateWithUnknownFormat(arg.value)
          : ![
              FormulaDataTypes.DATE,
              FormulaDataTypes.STRING,
              FormulaDataTypes.NULL,
              FormulaDataTypes.UNKNOWN,
            ].includes(type))
      ) {
        throw new FormulaError(
          FormulaErrorType.TYPE_MISMATCH,
          {
            key: 'msg.formula.typeIsExpected',
            type: 'date',
            calleeName,
            position: i + 1,
          },
          `${calleeName} requires a date at position ${i + 1}`
        );
      }
    }
    const unit = parsedTree.arguments[unitArg];
    if (
      unit &&
      (unit.type !== JSEPNode.LITERAL ||
        typeof unit.value !== 'string' ||
        !units.includes(unit.value))
    ) {
      throw new FormulaError(
        FormulaErrorType.INVALID_ARG,
        {},
        `The unit of ${calleeName} must be one of ${units
          .map((u) => `"${u}"`)
          .join(', ')}`
      );
    }
  };

// Every argument must be a list (link, lookup or array formula)
const customValidationArrayArgs: FormulaMetaCustomValidation = (
  argTypes: FormulaDataTypes[],
  parsedTree: CallExpressionNode,
  columns
) => {
  customValidationArray(argTypes, parsedTree, columns);
  parsedTree.arguments.forEach((arg, i) => {
    if (i && !arg.isDataArray && arg.dataType !== FormulaDataTypes.ARRAY) {
      const calleeName = parsedTree.callee?.name?.toUpperCase();
      throw new FormulaError(
        FormulaErrorType.TYPE_MISMATCH,
        {
          key: 'msg.formula.typeIsExpected',
          type: 'list',
          calleeName,
          position: i + 1,
        },
        `${calleeName} requires a list at position ${i + 1}`
      );
    }
  });
};

export const formulas: Record<string, FormulaMeta> = {
  AVG: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#avg`,
    validation: {
      args: {
        min: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Average of input parameters',
    syntax: 'AVG(value1, [value2, ...])',
    examples: [
      'AVG(10, 5) => 7.5',
      'AVG({column1}, {column2})',
      'AVG({column1}, {column2}, {column3})',
    ],
    returnType: FormulaDataTypes.NUMERIC,
  },
  ADD: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#add`,
    validation: {
      args: {
        min: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Sum of input parameters',
    syntax: 'ADD(value1, [value2, ...])',
    examples: [
      'ADD(5, 5) => 10',
      'ADD({column1}, {column2})',
      'ADD({column1}, {column2}, {column3})',
    ],
    returnType: FormulaDataTypes.NUMERIC,
  },
  SUM: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#sum`,
    validation: {
      args: {
        min: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Sum of input parameters, or of all values in a list',
    syntax: 'SUM(value1, [value2, ...])',
    examples: [
      'SUM(5, 5) => 10',
      'SUM({column1}, {column2})',
      '{Tasks}.{Hours}.SUM()',
    ],
    returnType: FormulaDataTypes.NUMERIC,
  },
  DATEADD: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#dateadd`,
    validation: {
      args: {
        rqd: 3,
        type: FormulaDataTypes.DATE,
      },
      custom: (_argTypes: FormulaDataTypes[], parsedTree: any) => {
        if (parsedTree.arguments[0].type === JSEPNode.LITERAL) {
          if (!validateDateWithUnknownFormat(parsedTree.arguments[0].value)) {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.firstParamDateAddHaveDate' },
              'First parameter of DATEADD should be a date'
            );
          }
        }

        if (parsedTree.arguments[1].type === JSEPNode.LITERAL) {
          if (typeof parsedTree.arguments[1].value !== 'number') {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.secondParamDateAddHaveNumber' },
              'Second parameter of DATEADD should be a number'
            );
          }
        }
        if (parsedTree.arguments[2].type === JSEPNode.LITERAL) {
          if (
            ![
              'day',
              'week',
              'month',
              'year',
              'hour',
              'minute',
              'second',
            ].includes(parsedTree.arguments[2].value)
          ) {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.thirdParamDateAddHaveDate' },
              "Third parameter of DATEADD should be one of 'day', 'week', 'month', 'year', 'hour', 'minute', 'second'"
            );
          }
        }
      },
    },
    description: 'Adds "count" units to Datetime.',
    syntax:
      'DATEADD(date | datetime, count, ["day" | "week" | "month" | "year" | "hour" | "minute" | "second"])',
    examples: [
      'DATEADD({column1}, 2, "day")',
      'DATEADD({column1}, -2, "day")',
      'DATEADD({column1}, 2, "week")',
      'DATEADD({column1}, -2, "week")',
      'DATEADD({column1}, 2, "month")',
      'DATEADD({column1}, -2, "month")',
      'DATEADD({column1}, 2, "year")',
      'DATEADD({column1}, -2, "year")',
    ],
    returnType: FormulaDataTypes.DATE,
  },
  DATESTR: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#datestr`,
    validation: {
      args: {
        rqd: 1,
      },
    },
    syntax: 'DATESTR(date | datetime)',
    description: 'Formats input field into a string in "YYYY-MM-DD" format',
    examples: ['DATESTR({column1})'],
    returnType: FormulaDataTypes.STRING,
  },
  DATETIME_FORMAT: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#datetime_format`,
    validation: {
      args: {
        min: 1,
        max: 2,
      },
      custom: (_argTypes: FormulaDataTypes[], parsedTree: any) => {
        if (
          parsedTree.arguments[1] &&
          parsedTree.arguments[1].type === JSEPNode.LITERAL &&
          typeof parsedTree.arguments[1].value !== 'string'
        ) {
          throw new FormulaError(
            FormulaErrorType.TYPE_MISMATCH,
            { key: 'msg.formula.secondParamDateFormatHaveString' },
            'Second parameter of DATETIME_FORMAT should be a string'
          );
        }
      },
    },
    description:
      'Formats a date / datetime field into a string using the given Day.js format. Supports localized presets such as "LL", "LLL" and "LLLL".',
    syntax: 'DATETIME_FORMAT(date | datetime, ["format"])',
    examples: [
      'DATETIME_FORMAT({column1})',
      'DATETIME_FORMAT({column1}, "YYYY-MM-DD")',
      'DATETIME_FORMAT({column1}, "DD MMM YYYY")',
      'DATETIME_FORMAT({column1}, "LLL")',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  DAY: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#day`,
    validation: {
      args: {
        rqd: 1,
      },
    },
    syntax: 'DAY(date | datetime)',
    description: 'Extract day from a date field (1-31)',
    examples: ['DAY({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  MONTH: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#month`,
    validation: {
      args: {
        rqd: 1,
      },
    },
    syntax: 'MONTH(date | datetime)',
    description: 'Extract month from a date field (1-12)',
    examples: ['MONTH({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  YEAR: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#year`,
    validation: {
      args: {
        rqd: 1,
      },
    },
    syntax: 'YEAR(date | datetime)',
    description: 'Extract year from a date field',
    examples: ['YEAR({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  HOUR: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#hour`,
    validation: {
      args: {
        rqd: 1,
      },
    },
    syntax: 'HOUR(time | datetime)',
    description: 'Extract hour from a time field (0-23)',
    examples: ['HOUR({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  DATETIME_DIFF: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#datetime_diff`,

    validation: {
      args: {
        min: 2,
        max: 3,
        type: FormulaDataTypes.DATE,
      },
      custom: (_argTypes: FormulaDataTypes[], parsedTree: any) => {
        if (parsedTree.arguments[0].type === JSEPNode.LITERAL) {
          if (!validateDateWithUnknownFormat(parsedTree.arguments[0].value)) {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.firstParamDateDiffHaveDate' },
              'First parameter of DATETIME_DIFF should be a date'
            );
          }
        }

        if (parsedTree.arguments[1].type === JSEPNode.LITERAL) {
          if (!validateDateWithUnknownFormat(parsedTree.arguments[1].value)) {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.secondParamDateDiffHaveDate' },
              'Second parameter of DATETIME_DIFF should be a date'
            );
          }
        }
        if (
          parsedTree.arguments[2] &&
          parsedTree.arguments[2].type === JSEPNode.LITERAL
        ) {
          if (
            ![
              'milliseconds',
              'ms',
              'seconds',
              's',
              'minutes',
              'm',
              'hours',
              'h',
              'days',
              'd',
              'weeks',
              'w',
              'months',
              'M',
              'quarters',
              'Q',
              'years',
              'y',
            ].includes(parsedTree.arguments[2].value)
          ) {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.thirdParamDateDiffHaveDate' },
              "Third parameter of DATETIME_DIFF should be one of 'milliseconds', 'ms', 'seconds', 's', 'minutes', 'm', 'hours', 'h', 'days', 'd', 'weeks', 'w', 'months', 'M', 'quarters', 'Q', 'years', 'y'"
            );
          }
        }
      },
    },
    description:
      'Calculate the difference of two given date / datetime fields in specified units.',
    syntax:
      'DATETIME_DIFF(date | datetime, date | datetime, ["milliseconds" | "ms" | "seconds" | "s" | "minutes" | "m" | "hours" | "h" | "days" | "d" | "weeks" | "w" | "months" | "M" | "quarters" | "Q" | "years" | "y"])',
    examples: [
      'DATEDIFF({column1}, {column2})',
      'DATEDIFF({column1}, {column2}, "seconds")',
      'DATEDIFF({column1}, {column2}, "s")',
      'DATEDIFF({column1}, {column2}, "years")',
      'DATEDIFF({column1}, {column2}, "y")',
      'DATEDIFF({column1}, {column2}, "minutes")',
      'DATEDIFF({column1}, {column2}, "m")',
      'DATEDIFF({column1}, {column2}, "days")',
      'DATEDIFF({column1}, {column2}, "d")',
    ],
    returnType: FormulaDataTypes.NUMERIC,
  },
  WORKDAY: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#workday`,
    validation: {
      args: {
        min: 2,
        max: 3,
      },
      custom: workdayArgsValidation([0], 1),
    },
    description:
      'Returns the date that is the given number of working days (Monday to Friday) after the start date, skipping the optional comma-separated list of ISO holiday dates. A negative count goes backwards; 0 returns the start date.',
    syntax: 'WORKDAY(startDate, numDays, ["holidays"])',
    examples: [
      'WORKDAY("2026-12-18", 10) => 2027-01-01',
      'WORKDAY("2026-12-18", 10, "2026-12-25, 2027-01-01") => 2027-01-05',
      'WORKDAY({Received}, {Processing Days}, {Holidays})',
    ],
    returnType: FormulaDataTypes.DATE,
  },
  WORKDAY_DIFF: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#workday_diff`,
    validation: {
      args: {
        min: 2,
        max: 3,
      },
      custom: workdayArgsValidation([0, 1]),
    },
    description:
      'Counts the working days (Monday to Friday) between two dates, including both ends, minus the optional comma-separated list of ISO holiday dates. Negative when the end date is before the start date.',
    syntax: 'WORKDAY_DIFF(startDate, endDate, ["holidays"])',
    examples: [
      'WORKDAY_DIFF("2026-12-18", "2027-01-05") => 13',
      'WORKDAY_DIFF("2026-12-18", "2027-01-05", "2026-12-25, 2027-01-01") => 11',
      'WORKDAY_DIFF({Received}, {Completed On}, {Holidays})',
    ],
    returnType: FormulaDataTypes.NUMERIC,
  },
  AND: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/conditional-expressions#and`,

    validation: {
      args: {
        min: 1,
      },
    },
    description: 'Result is TRUE if all conditions are met',
    syntax: 'AND(expr1, [expr2, ...])',
    examples: ['AND(5 > 2, 5 < 10) => 1', 'AND({column1} > 2, {column2} < 10)'],
    returnType: FormulaDataTypes.COND_EXP,
  },
  OR: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/conditional-expressions#or`,

    validation: {
      args: {
        min: 1,
      },
    },
    description: 'Result is TRUE if at least one condition is met',
    syntax: 'OR(expr1, [expr2, ...])',
    examples: ['OR(5 > 2, 5 < 10) => 1', 'OR({column1} > 2, {column2} < 10)'],
    returnType: FormulaDataTypes.COND_EXP,
  },
  CONCAT: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#concat`,

    validation: {
      args: {
        min: 1,
      },
    },
    description: 'Concatenate input parameters into a single string',
    syntax: 'CONCAT(str1, [str2, ...])',
    examples: [
      'CONCAT("AA", "BB", "CC") => "AABBCC"',
      'CONCAT({column1}, {column2}, {column3})',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  TRIM: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#trim`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.STRING,
      },
    },
    description: 'Remove trailing and leading whitespaces from input parameter',
    syntax: 'TRIM(str)',
    examples: [
      'TRIM("         HELLO WORLD  ") => "HELLO WORLD"',
      'TRIM({column1})',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  UPPER: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#upper`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.STRING,
      },
    },
    description: 'Converts the input parameter to an upper-case string.',
    syntax: 'UPPER(str)',
    examples: ['UPPER("nocodb") => "NOCODB"', 'UPPER({column1})'],
    returnType: FormulaDataTypes.STRING,
  },
  LOWER: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#lower`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.STRING,
      },
    },
    description: 'Converts the input parameter to an lower-case string.',
    syntax: 'LOWER(str)',
    examples: ['LOWER("NOCODB") => "nocodb"', 'LOWER({column1})'],
    returnType: FormulaDataTypes.STRING,
  },
  LEN: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#len`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.STRING,
      },
    },
    description: 'Calculate the character length of the input parameter.',
    syntax: 'LEN(value)',
    examples: ['LEN("NocoDB") => 6', 'LEN({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  MIN: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#min`,

    validation: {
      args: {
        min: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Find the minimum value among the input parameters.',
    syntax: 'MIN(value1, [value2, ...])',
    examples: ['MIN(1000, 2000) => 1000', 'MIN({column1}, {column2})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  MAX: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#max`,

    validation: {
      args: {
        min: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Find the maximum value among the input parameters.',
    syntax: 'MAX(value1, [value2, ...])',
    examples: ['MAX(1000, 2000) => 2000', 'MAX({column1}, {column2})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  CEILING: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#ceiling`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description:
      'Rounds the input parameter to the next largest integer value.',
    syntax: 'CEILING(value)',
    examples: ['CEILING(1.01) => 2', 'CEILING({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  FLOOR: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#floor`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Round down the input parameter to the nearest integer.',
    syntax: 'FLOOR(value)',
    examples: ['FLOOR(3.1415) => 3', 'FLOOR({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  ROUND: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#round`,

    validation: {
      args: {
        min: 1,
        max: 2,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description:
      'Rounds the number to the specified number of decimal places, or to the nearest integer if precision is not specified',
    syntax: 'ROUND(value, precision), ROUND(value)',
    examples: [
      'ROUND(3.1415) => 3',
      'ROUND(3.1415, 2) => 3.14',
      'ROUND({column1}, 3)',
    ],
    returnType: FormulaDataTypes.NUMERIC,
  },
  MOD: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#mod`,

    validation: {
      args: {
        rqd: 2,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description:
      'Calculate the remainder resulting from integer division of input parameters.',
    syntax: 'MOD(value1, value2)',
    examples: ['MOD(1024, 1000) => 24', 'MOD({column}, 2)'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  REPEAT: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#repeat`,

    validation: {
      args: {
        rqd: 2,
      },
      custom(argTypes: FormulaDataTypes[], parsedTree) {
        if (argTypes[1] !== FormulaDataTypes.NUMERIC) {
          throw new FormulaError(
            FormulaErrorType.INVALID_ARG,
            {
              key: 'msg.formula.typeIsExpected',
              type: 'Numeric',
              calleeName: parsedTree.callee?.name?.toUpperCase(),
              position: 2,
            },
            'The REPEAT function requires a numeric as the parameter at position 2'
          );
        }
      },
    },
    description:
      'Concatenate the specified number of copies of the input parameter string.',
    syntax: 'REPEAT(str, count)',
    examples: ['REPEAT("A", 5) => "AAAAA"', 'REPEAT({column}, 5)'],
    returnType: FormulaDataTypes.STRING,
  },
  LOG: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#log`,

    validation: {
      args: {
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description:
      'Compute the logarithm of the input parameter to the specified base (default = e).',
    syntax: 'LOG([base], value)',
    examples: ['LOG(2, 1024) => 10', 'LOG(2, {column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  EXP: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#exp`,

    validation: {
      args: {
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description:
      'Compute the exponential value of the input parameter (e raised to the power specified)',
    syntax: 'EXP(power)',
    examples: ['EXP(1) => 2.718281828459045', 'EXP({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  POWER: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#power`,

    validation: {
      args: {
        rqd: 2,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Compute base raised to the exponent power.',
    syntax: 'POWER(base, exponent)',
    examples: ['POWER(2, 10) => 1024', 'POWER({column1}, 10)'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  SQRT: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#sqrt`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Calculate the square root of the input parameter.',
    syntax: 'SQRT(value)',
    examples: ['SQRT(100) => 10', 'SQRT({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  ABS: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#abs`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Obtain the absolute value of the input parameter.',
    syntax: 'ABS(value)',
    examples: ['ABS({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  NOW: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#now`,

    validation: {
      args: {
        rqd: 0,
        type: FormulaDataTypes.DATE,
      },
    },
    description: 'Retrieve the current time and day.',
    syntax: 'NOW()',
    examples: ['NOW() => 2022-05-19 17:20:43'],
    returnType: FormulaDataTypes.DATE,
  },
  REPLACE: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#replace`,

    validation: {
      args: {
        rqd: 3,
        type: FormulaDataTypes.STRING,
      },
    },
    description:
      'Replace all occurrences of "searchStr" with "replaceStr" in the given string.',
    syntax: 'REPLACE(str, searchStr, replaceStr)',
    examples: [
      'REPLACE("AABBCC", "AA", "BB") => "BBBBCC"',
      'REPLACE({column1}, {column2}, {column3})',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  SEARCH: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#search`,

    validation: {
      args: {
        rqd: 2,
        type: FormulaDataTypes.STRING,
      },
    },
    description:
      'Retrieve the index of the specified "searchStr" if found; otherwise, returns 0.',
    syntax: 'SEARCH(str, searchStr)',
    examples: [
      'SEARCH("HELLO WORLD", "WORLD") => 7',
      'SEARCH({column1}, "abc")',
    ],
    returnType: FormulaDataTypes.NUMERIC,
  },
  INT: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#int`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description: 'Obtain the integer value of the input parameter',
    syntax: 'INT(value)',
    examples: ['INT(3.1415) => 3', 'INT({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  RIGHT: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#right`,

    validation: {
      args: {
        rqd: 2,
        type: [FormulaDataTypes.STRING, FormulaDataTypes.NUMERIC],
      },
    },
    description: 'Retrieve the last n characters from the input string.',
    syntax: 'RIGHT(str, n)',
    examples: ['RIGHT("HELLO WORLD", 5) => WORLD', 'RIGHT({column1}, 3)'],
    returnType: FormulaDataTypes.STRING,
  },
  LEFT: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#left`,

    validation: {
      args: {
        rqd: 2,
        type: [FormulaDataTypes.STRING, FormulaDataTypes.NUMERIC],
      },
    },
    description: 'Retrieve the first n characters from the input string.',
    syntax: 'LEFT(str, n)',
    examples: ['LEFT({column1}, 2)', 'LEFT("ABCD", 2) => "AB"'],
    returnType: FormulaDataTypes.STRING,
  },
  SUBSTR: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#substr`,

    validation: {
      args: {
        min: 2,
        max: 3,
        type: [
          FormulaDataTypes.STRING,
          FormulaDataTypes.NUMERIC,
          FormulaDataTypes.NUMERIC,
        ],
      },
      argValues: substringLengthValidation,
    },
    description:
      'Extracts a substring of length "n" from the input string, starting from the specified position.',
    syntax: '	SUBTR(str, position, [n])',
    examples: [
      'SUBSTR("HELLO WORLD", 7) => WORLD',
      'SUBSTR("HELLO WORLD", 7, 3) => WOR',
      'SUBSTR({column1}, 7, 5)',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  MID: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#mid`,

    validation: {
      args: {
        rqd: 3,
        type: [
          FormulaDataTypes.STRING,
          FormulaDataTypes.NUMERIC,
          FormulaDataTypes.NUMERIC,
        ],
      },
      argValues: substringLengthValidation,
    },
    description: 'Extracts a substring; an alias for SUBSTR.',
    syntax: 'MID(str, position, [count])',
    examples: ['MID("NocoDB", 3, 2) => "co"', 'MID({column1}, 3, 2)'],
    returnType: FormulaDataTypes.STRING,
  },
  ISBLANK: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#isblank`,

    validation: {
      args: {
        rqd: 1,
      },
    },
    description: 'Check if the input parameter is blank.',
    syntax: 'ISBLANK(value)',
    examples: ['ISBLANK({column1}) => false', 'ISBLANK("") => true'],
    returnType: FormulaDataTypes.BOOLEAN,
  },
  ISNOTBLANK: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#isnotblank`,

    validation: {
      args: {
        rqd: 1,
      },
    },
    description: 'Check if the input parameter is not blank.',
    syntax: 'ISNOTBLANK(value)',
    examples: ['ISNOTBLANK({column1}) => true', 'ISNOTBLANK("") => false'],
    returnType: FormulaDataTypes.BOOLEAN,
  },
  IF: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/conditional-expressions#if`,

    validation: {
      args: {
        min: 2,
        max: 3,
      },
    },
    description:
      'Evaluate successCase if the expression is TRUE, else the failureCase.',
    syntax: 'IF(expr, successCase, failureCase)',
    examples: [
      'IF(5 > 1, "YES", "NO") => "YES"',
      'IF({column} > 1, "YES", "NO")',
    ],
    returnType: (argTypes: FormulaDataTypes[]) => {
      // extract all return types except NULL, since null can be returned by any type
      const returnValueTypes = new Set(
        argTypes.slice(1).filter((type) => type !== FormulaDataTypes.NULL)
      );
      // if there are more than one return types or if there is a string return type
      // return type as string else return the type
      if (
        returnValueTypes.size > 1 ||
        returnValueTypes.has(FormulaDataTypes.STRING)
      ) {
        return FormulaDataTypes.STRING;
      } else if (returnValueTypes.has(FormulaDataTypes.NUMERIC)) {
        return FormulaDataTypes.NUMERIC;
      } else if (returnValueTypes.has(FormulaDataTypes.BOOLEAN)) {
        return FormulaDataTypes.BOOLEAN;
      } else if (returnValueTypes.has(FormulaDataTypes.DATE)) {
        return FormulaDataTypes.DATE;
      }

      // if none of the above conditions are met, return the first return argument type
      return argTypes[1] ?? FormulaDataTypes.STRING;
    },
  },
  SWITCH: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/conditional-expressions#switch`,

    validation: {
      args: {
        min: 3,
      },
      custom: (_argTypes: any[], _parseTree) => {
        // Todo: Add validation for switch
      },
    },
    description:
      'Evaluate case value based on expression output; if no match is found, evaluate default case.',
    syntax: 'SWITCH(expr, [pattern, value, ..., default])',
    examples: [
      'SWITCH(1, 1, "One", 2, "Two", "N/A") => "One""',
      'SWITCH(2, 1, "One", 2, "Two", "N/A") => "Two"',
      'SWITCH(3, 1, "One", 2, "Two", "N/A") => "N/A"',
      'SWITCH({column1}, 1, "One", 2, "Two", "N/A")',
    ],
    returnType: (argTypes: FormulaDataTypes[]) => {
      // extract all return types except NULL, since null can be returned by any type
      const returnValueTypes = new Set(
        argTypes.slice(2).filter((_, i) => i % 2 === 0)
      );

      // if there are more than one return types or if there is a string return type
      // return type as string else return the type
      if (
        returnValueTypes.size > 1 ||
        returnValueTypes.has(FormulaDataTypes.STRING)
      ) {
        return FormulaDataTypes.STRING;
      } else if (returnValueTypes.has(FormulaDataTypes.NUMERIC)) {
        return FormulaDataTypes.NUMERIC;
      } else if (returnValueTypes.has(FormulaDataTypes.BOOLEAN)) {
        return FormulaDataTypes.BOOLEAN;
      } else if (returnValueTypes.has(FormulaDataTypes.DATE)) {
        return FormulaDataTypes.DATE;
      }

      // if none of the above conditions are met, return the first return argument type
      return argTypes[1] ?? FormulaDataTypes.STRING;
    },
  },
  URL: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#url`,

    validation: {
      args: {
        min: 1,
        max: 2,
        type: [FormulaDataTypes.STRING, FormulaDataTypes.STRING],
      },
    },
    description:
      'Verify and convert to a hyperlink if the input is a valid URL.',
    syntax: 'URL(string, [label])',
    examples: [
      'URL("https://github.com/nocodb/nocodb")',
      'URL({column1})',
      'URL("https://github.com/nocodb/nocodb", "NocoDB")',
      'URL({column1}, {column1})',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  URLENCODE: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#urlencode`,

    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.STRING,
      },
    },
    description:
      'Percent-encode the input parameter for use in URLs. Only these characters are encoded: space % : / ? # [ ] @ $ & + , ; = (other characters, including non-ASCII, are left as is)',
    syntax: 'URLENCODE(str)',
    examples: [
      'URLENCODE("Hello, world") => "Hello%2C%20world"',
      'URLENCODE({column1})',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  WEEKDAY: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#weekday`,

    validation: {
      args: {
        min: 1,
        max: 2,
        type: FormulaDataTypes.NUMERIC,
      },
      custom(_argTypes: FormulaDataTypes[], parsedTree: any) {
        if (parsedTree.arguments[0].type === JSEPNode.LITERAL) {
          if (!validateDateWithUnknownFormat(parsedTree.arguments[0].value)) {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.firstParamWeekDayHaveDate' },
              'First parameter of WEEKDAY should be a date'
            );
          }
        }

        // if second argument is present and literal then validate it
        if (
          parsedTree.arguments[1] &&
          parsedTree.arguments[1].type === JSEPNode.LITERAL
        ) {
          const value = parsedTree.arguments[1].value;
          if (
            typeof value !== 'string' ||
            ![
              'sunday',
              'monday',
              'tuesday',
              'wednesday',
              'thursday',
              'friday',
              'saturday',
            ].includes(value.toLowerCase())
          ) {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.secondParamWeekDayHaveDate' },
              'Second parameter of WEEKDAY should be day of week string'
            );
          }
        }
      },
    },
    description:
      'Retrieve the day of the week as an integer (0-6), starting from Monday by default.',
    syntax: 'WEEKDAY(date, [startDayOfWeek])',
    examples: ['WEEKDAY("2021-06-09")', 'WEEKDAY(NOW(), "sunday")'],
    returnType: FormulaDataTypes.NUMERIC,
  },

  WEEKNUM: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/date-functions#weeknum`,

    validation: {
      args: {
        min: 1,
        max: 2,
        type: FormulaDataTypes.NUMERIC,
      },
      custom(_argTypes: FormulaDataTypes[], parsedTree: any) {
        if (parsedTree.arguments[0].type === JSEPNode.LITERAL) {
          if (!validateDateWithUnknownFormat(parsedTree.arguments[0].value)) {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.firstParamWeekNumHaveDate' },
              'First parameter of WEEKNUM should be a date'
            );
          }
        }

        // if second argument is present and literal then validate it
        if (
          parsedTree.arguments[1] &&
          parsedTree.arguments[1].type === JSEPNode.LITERAL
        ) {
          const value = parsedTree.arguments[1].value;
          if (
            typeof value !== 'string' ||
            ![
              'sunday',
              'monday',
              'tuesday',
              'wednesday',
              'thursday',
              'friday',
              'saturday',
            ].includes(value.toLowerCase())
          ) {
            throw new FormulaError(
              FormulaErrorType.TYPE_MISMATCH,
              { key: 'msg.formula.secondParamWeekNumHaveDate' },
              'Second parameter of WEEKNUM should be day of week string'
            );
          }
        }
      },
    },
    description:
      'Retrieve the week number of the year as an integer (1-54). Week 1 is the week containing January 1st, and weeks start on Sunday by default.',
    syntax: 'WEEKNUM(date, [startDayOfWeek])',
    examples: ['WEEKNUM("2021-06-09")', 'WEEKNUM(NOW(), "monday")'],
    returnType: FormulaDataTypes.NUMERIC,
  },

  TRUE: {
    validation: {
      args: {
        max: 0,
      },
    },
    description: 'Returns 1',
    syntax: 'TRUE()',
    examples: ['TRUE()'],
    returnType: FormulaDataTypes.NUMERIC,
    // TODO: Add docs url
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/logical-functions#true`,
  },

  FALSE: {
    validation: {
      args: {
        max: 0,
      },
    },
    description: 'Returns 0',
    syntax: 'FALSE()',
    examples: ['FALSE()'],
    returnType: FormulaDataTypes.NUMERIC,
    // TODO: Add docs url
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/logical-functions#false`,
  },

  ARRAYUNIQUE: {
    validation: {
      args: {
        rqd: 1,
      },
      custom: customValidationArray,
    },
    description: 'Return unique items from the given array',
    syntax: 'ARRAYUNIQUE(value)',
    examples: ['ARRAYUNIQUE({column})'],
    returnType: FormulaDataTypes.ARRAY,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/array-functions#arrayunique`,
  },

  ARRAYSORT: {
    validation: {
      args: {
        min: 1,
        max: 2,
      },
      custom: customValidationArray,
    },
    description: 'Sort an array result',
    syntax: 'ARRAYSORT(value, [direction])',
    examples: ['ARRAYSORT({column}, "desc")'],
    returnType: FormulaDataTypes.ARRAY,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/array-functions#arraysort`,
  },

  ARRAYCOMPACT: {
    validation: {
      args: {
        rqd: 1,
      },
      custom: customValidationArray,
    },
    description: 'Removes empty strings and null values from the array',
    syntax: 'ARRAYCOMPACT(value)',
    examples: ['ARRAYCOMPACT({column})'],
    returnType: FormulaDataTypes.ARRAY,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/array-functions#arraycompact`,
  },

  ARRAYSLICE: {
    validation: {
      args: {
        min: 2,
        max: 3,
      },
      custom: customValidationArray,
    },
    description: 'Removes empty strings and null values from the array',
    syntax: 'ARRAYSLICE(value, start, [end])',
    examples: ['ARRAYSLICE({column})'],
    returnType: FormulaDataTypes.ARRAY,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/array-functions#arrayslice`,
  },

  ARRAYCOUNT: {
    validation: {
      args: {
        rqd: 1,
      },
      custom: customValidationArrayOrMultiValue,
      argValues: listArgDialectValidation,
    },
    description:
      'Returns the number of items in a MultiSelect or User field, or in an array',
    syntax: 'ARRAYCOUNT(value)',
    examples: ['ARRAYCOUNT({Tags})', 'ARRAYCOUNT({Assignees})'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/array-functions#arraycount`,
  },

  REGEX_MATCH: {
    validation: {
      args: {
        rqd: 2,
        type: FormulaDataTypes.STRING,
      },
    },
    description:
      'Verifies whether the input text matches a regular expression, returning 1 for a match and 0 otherwise.',
    syntax: 'REGEX_MATCH(string, regex)',
    examples: ['REGEX_MATCH({title}, "abc.*")'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#regex_match`,
  },

  REGEX_EXTRACT: {
    validation: {
      args: {
        rqd: 2,
        type: FormulaDataTypes.STRING,
      },
    },
    description:
      'Retrieve the first match of a regular expression in a string.',
    syntax: 'REGEX_EXTRACT(string, regex)',
    examples: ['REGEX_EXTRACT({title}, "abc.*")'],
    returnType: FormulaDataTypes.STRING,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#regex_extract`,
  },
  REGEX_REPLACE: {
    validation: {
      args: {
        rqd: 3,
        type: FormulaDataTypes.STRING,
      },
    },
    description:
      'Replace all occurrences of a regular expression in a string with a specified replacement string.',
    syntax: 'REGEX_MATCH(string, regex, replacement)',
    examples: ['REGEX_EXTRACT({title}, "abc.*", "abcd")'],
    returnType: FormulaDataTypes.STRING,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#regex_replace`,
  },
  MD5: {
    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.STRING,
      },
    },
    description:
      'Computes the MD5 hash (as a 32-character hexadecimal string) of the input value. Useful for checksums and verifying data integrity.',
    syntax: 'MD5(value)',
    examples: [
      'MD5({title})',
      'MD5("nocodb") => "d867ba3554696af54e71a5b42ccd4947"',
    ],
    returnType: FormulaDataTypes.STRING,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#md5`,
  },
  SHA256: {
    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.STRING,
      },
    },
    description:
      'Computes the SHA-256 hash (as a 64-character hexadecimal string) of the input value. Useful for checksums and verifying data integrity.',
    syntax: 'SHA256(value)',
    examples: ['SHA256({title})', 'SHA256("nocodb")'],
    returnType: FormulaDataTypes.STRING,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#sha256`,
  },
  SHA512: {
    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.STRING,
      },
    },
    description:
      'Computes the SHA-512 hash (as a 128-character hexadecimal string) of the input value. Useful for checksums and verifying data integrity.',
    syntax: 'SHA512(value)',
    examples: ['SHA512({title})', 'SHA512("nocodb")'],
    returnType: FormulaDataTypes.STRING,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/string-functions#sha512`,
  },
  BLANK: {
    validation: {
      args: {
        rqd: 0,
      },
    },
    description: 'Yields a null value.',
    syntax: 'BLANK()',
    examples: ['BLANK()'],
    returnType: FormulaDataTypes.NULL,
    // TODO: Add docs url
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/logical-functions#blank`,
  },
  XOR: {
    validation: {
      args: {
        min: 1,
      },
      // todo: validation for boolean
    },
    description:
      'Verifies whether an odd number of arguments are true, returning true if so, and false otherwise.',
    syntax: 'XOR(expression, [exp2, ...])',
    examples: ['XOR(TRUE(), FALSE(), TRUE())'],
    returnType: FormulaDataTypes.BOOLEAN,
    // TODO: Add docs url
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/logical-functions#xor`,
  },
  EVEN: {
    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description:
      'Rounds up the specified value to the nearest even integer that is greater than or equal to the specified value',
    syntax: 'EVEN(value)',
    examples: ['EVEN({column})'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#even`,
  },
  ODD: {
    validation: {
      args: {
        rqd: 1,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description:
      'Rounds up the specified value to the nearest odd integer that is greater than or equal to the specified value',
    syntax: 'ODD(value)',
    examples: ['ODD({column})'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#odd`,
  },
  RECORD_ID: {
    validation: {
      args: {
        rqd: 0,
      },
    },
    description: 'Retrieve the record ID of the current record.',
    syntax: 'RECORD_ID()',
    examples: ['RECORD_ID()'],

    // todo: resolve return type based on the args
    returnType: () => {
      return FormulaDataTypes.STRING;
    },
  },
  COUNTA: {
    validation: {
      args: {
        min: 1,
      },
    },
    description: 'Counts non-empty arguments',
    syntax: 'COUNTA(value1, [value2, ...])',
    examples: ['COUNTA({field1}, {field2})'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#counta`,
  },
  COUNT: {
    validation: {
      args: {
        min: 1,
      },
    },
    description: 'Counts numerical arguments',
    syntax: 'COUNT(value1, [value2, ...])',
    examples: ['COUNT({field1}, {field2})'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#count`,
  },
  COUNTALL: {
    validation: {
      args: {
        min: 1,
      },
    },
    description: 'Counts the number of arguments',
    syntax: 'COUNTALL(value1, [value2, ...])',
    examples: ['COUNTALL({field1}, {field2})'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#countall`,
  },
  ROUNDDOWN: {
    validation: {
      args: {
        min: 1,
        max: 2,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description:
      'Rounds down the value after the decimal point to the specified number of decimal places given by "precision" (default is 0).',
    syntax: 'ROUNDDOWN(value, [precision])',
    examples: ['ROUNDDOWN({field1})', 'ROUNDDOWN({field1}, 2)'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#rounddown`,
  },
  ROUNDUP: {
    validation: {
      args: {
        min: 1,
        max: 2,
        type: FormulaDataTypes.NUMERIC,
      },
    },
    description:
      'Rounds up the value after the decimal point to the specified number of decimal places given by "precision" (default is 0).',
    syntax: 'ROUNDUP(value, [precision])',
    examples: ['ROUNDUP({field1})', 'ROUNDUP({field1}, 2)'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#roundup`,
  },
  VALUE: {
    validation: {
      args: {
        rqd: 1,
      },
    },
    description:
      'Extracts the numeric value from a string, handling % or - appropriately, and returns the resulting numeric value.',
    syntax: 'VALUE(value)',
    examples: ['VALUE({field})', 'VALUE("abc10000%")', 'VALUE("$10000")'],
    returnType: FormulaDataTypes.NUMERIC,
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/numeric-functions#value`,
  },
  JSON_EXTRACT: {
    docsUrl: `${API_DOC_PREFIX}/field-types/formula/json-functions#json_extract`,
    validation: {
      args: {
        min: 2,
        max: 2,
        type: [FormulaDataTypes.STRING, FormulaDataTypes.STRING],
      },
    },
    description: 'Extracts a value from a JSON string using a jq-like syntax',
    syntax: 'JSON_EXTRACT(json_string, path)',
    examples: [
      'JSON_EXTRACT(\'{"a": {"b": "c"}}\', \'.a.b\') => "c"',
      "JSON_EXTRACT({json_column}, '.key')",
    ],
    returnType: FormulaDataTypes.STRING,
  },
  CREATED_TIME: {
    validation: {
      args: {
        rqd: 0,
      },
      custom(
        _argTypes: FormulaDataTypes[],
        _parsedTree: CallExpressionNode,
        columns
      ) {
        // the backend resolves the same column; tables without one can't use it
        if (columns && !findCreatedTimeColumn(columns)) {
          throw new FormulaError(
            FormulaErrorType.INVALID_ARG,
            {},
            'CREATED_TIME is not supported for this table'
          );
        }
      },
    },
    description: 'Returns the created time of the current record',
    syntax: 'CREATED_TIME()',
    examples: ['CREATED_TIME()'],
    returnType: FormulaDataTypes.DATE,
  },
  LAST_MODIFIED_TIME: {
    validation: {
      args: {
        min: 0,
      },
      custom(_argTypes: FormulaDataTypes[], parsedTree: any, columns) {
        if (parsedTree.arguments.length) {
          // check if meta column exists or not, if not throw error when user provides args}
          if (
            !columns.find(
              (column) => (column.uidt as unknown as UITypes) === UITypes.Meta
            )
          ) {
            throw new FormulaError(
              FormulaErrorType.INVALID_ARG,
              {},
              'LAST_MODIFIED_TIME with field arguments is not supported'
            );
          }
        }
        for (const arg of parsedTree.arguments) {
          if (arg.type !== JSEPNode.IDENTIFIER) {
            throw new FormulaError(
              FormulaErrorType.INVALID_ARG,
              {},
              'Only column references are allowed as arguments for LAST_MODIFIED_TIME'
            );
          }
          // now check if the column allows LAST_MODIFIED_TIME
          // links are editable and tracked in the row-meta column, so they
          // are valid arguments even though they are virtual
          const virtualOrSystemColRef = columns.find(
            (c) =>
              (c.title === arg.name || c.id === arg.name) &&
              (isSystemColumn(c) || (isVirtualCol(c) && !isLinksOrLTAR(c)))
          );
          if (virtualOrSystemColRef) {
            throw new FormulaError(
              FormulaErrorType.INVALID_ARG,
              {},
              `LAST_MODIFIED_TIME() is not supported for ${
                virtualOrSystemColRef.system
                  ? 'System'
                  : virtualOrSystemColRef.uidt
              } field.`
            );
          }
        }
      },
    },
    description:
      'Returns the last modified time of the current record or selection if it exists',
    syntax: 'LAST_MODIFIED_TIME([field1, ...])',
    examples: [
      'LAST_MODIFIED_TIME()',
      'LAST_MODIFIED_TIME({Status}, {Priority})',
    ],
    returnType: FormulaDataTypes.DATE,
  },
  NOT: {
    validation: {
      args: {
        rqd: 1,
      },
    },
    description:
      'Reverses the logical value of its argument. Blank, 0, empty text and false count as false.',
    syntax: 'NOT(expression)',
    examples: ['NOT(TRUE()) => false', 'NOT({Done})'],
    returnType: FormulaDataTypes.BOOLEAN,
  },
  TODAY: {
    validation: {
      args: {
        rqd: 0,
      },
    },
    description:
      "Returns today's date, without a time, as the database server's current date, which can differ from your own date near midnight. Recalculated every time the record is read.",
    syntax: 'TODAY()',
    examples: ['TODAY() => 2026-11-06'],
    returnType: FormulaDataTypes.DATE,
  },
  MINUTE: {
    validation: {
      args: {
        rqd: 1,
      },
    },
    syntax: 'MINUTE(time | datetime)',
    description: 'Extract minute from a time field (0-59)',
    examples: ['MINUTE({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  SECOND: {
    validation: {
      args: {
        rqd: 1,
      },
    },
    syntax: 'SECOND(time | datetime)',
    description: 'Extract second from a time field (0-59)',
    examples: ['SECOND({column1})'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  IS_SAME: {
    validation: {
      args: {
        min: 2,
        max: 3,
        type: FormulaDataTypes.DATE,
      },
      custom: dateUnitArgsValidation(
        [0, 1],
        2,
        Object.keys(DATE_COMPARE_UNITS)
      ),
    },
    description:
      'Checks whether two dates are the same. With a unit, only compares down to that unit (e.g. the same "month").',
    syntax: 'IS_SAME(date1, date2, ["unit"])',
    examples: [
      'IS_SAME("2026-01-15", "2026-01-31", "month") => true',
      'IS_SAME({Start}, {End}, "day")',
    ],
    returnType: FormulaDataTypes.BOOLEAN,
  },
  IS_AFTER: {
    validation: {
      args: {
        min: 2,
        max: 3,
        type: FormulaDataTypes.DATE,
      },
      custom: dateUnitArgsValidation(
        [0, 1],
        2,
        Object.keys(DATE_COMPARE_UNITS)
      ),
    },
    description:
      'Checks whether date1 is after date2. With a unit, only compares down to that unit.',
    syntax: 'IS_AFTER(date1, date2, ["unit"])',
    examples: [
      'IS_AFTER("2026-02-01", "2026-01-31") => true',
      'IS_AFTER({Due}, TODAY(), "day")',
    ],
    returnType: FormulaDataTypes.BOOLEAN,
  },
  IS_BEFORE: {
    validation: {
      args: {
        min: 2,
        max: 3,
        type: FormulaDataTypes.DATE,
      },
      custom: dateUnitArgsValidation(
        [0, 1],
        2,
        Object.keys(DATE_COMPARE_UNITS)
      ),
    },
    description:
      'Checks whether date1 is before date2. With a unit, only compares down to that unit.',
    syntax: 'IS_BEFORE(date1, date2, ["unit"])',
    examples: [
      'IS_BEFORE("2026-01-01", "2026-01-31") => true',
      'IS_BEFORE({Due}, TODAY(), "day")',
    ],
    returnType: FormulaDataTypes.BOOLEAN,
  },
  FROMNOW: {
    validation: {
      args: {
        min: 1,
        max: 2,
        type: FormulaDataTypes.DATE,
      },
      custom: dateUnitArgsValidation([0], 1, DATETIME_DIFF_UNITS),
    },
    description:
      'Returns the absolute difference between now and the given date, in the given unit (default "days").',
    syntax: 'FROMNOW(date, ["unit"])',
    examples: ['FROMNOW({Created}, "hours")'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  TONOW: {
    validation: {
      args: {
        min: 1,
        max: 2,
        type: FormulaDataTypes.DATE,
      },
      custom: dateUnitArgsValidation([0], 1, DATETIME_DIFF_UNITS),
    },
    description: 'Same as FROMNOW.',
    syntax: 'TONOW(date, ["unit"])',
    examples: ['TONOW({Created}, "days")'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  DATETIME_PARSE: {
    validation: {
      args: {
        min: 1,
        max: 2,
      },
      custom: (
        _argTypes: FormulaDataTypes[],
        parsedTree: CallExpressionNode
      ) => {
        const format = parsedTree.arguments[1];
        if (
          format &&
          (format.type !== JSEPNode.LITERAL || typeof format.value !== 'string')
        ) {
          throw new FormulaError(
            FormulaErrorType.TYPE_MISMATCH,
            {},
            'Second parameter of DATETIME_PARSE must be a constant text format'
          );
        }
      },
      argValues: (parsedTree, sqlUI) => {
        const format = parsedTree.arguments?.[1];
        if (format?.type !== JSEPNode.LITERAL) return;
        const sqlite = sqlUI instanceof SqliteUi;
        for (const token of datetimeParseFormatTokens(String(format.value))) {
          if (
            DATETIME_PARSE_UNSUPPORTED_TOKENS.includes(token) ||
            (sqlite && !DATETIME_PARSE_SQLITE_TOKENS.includes(token))
          ) {
            throw new FormulaError(
              FormulaErrorType.INVALID_ARG_VALUE,
              { calleeName: 'DATETIME_PARSE', position: 2 },
              sqlite
                ? `DATETIME_PARSE on this database reads fixed-width tokens only (${DATETIME_PARSE_SQLITE_TOKENS.join(
                    ', '
                  )}), not "${token}"`
                : `DATETIME_PARSE does not support the format token "${token}"; put literal text in [ ]`
            );
          }
        }
      },
    },
    description:
      'Converts text into a date using the given Day.js format. Without a format, ISO dates such as "2026-11-06 14:30" are read. Returns blank when the text does not match.',
    syntax: 'DATETIME_PARSE(text, ["format"])',
    examples: [
      'DATETIME_PARSE("06/11/2026", "DD/MM/YYYY")',
      'DATETIME_PARSE("2026-11-06 14:30")',
    ],
    returnType: FormulaDataTypes.DATE,
  },
  FIND: {
    validation: {
      args: {
        min: 2,
        max: 3,
        type: [
          FormulaDataTypes.STRING,
          FormulaDataTypes.STRING,
          FormulaDataTypes.NUMERIC,
        ],
      },
    },
    description:
      'Returns the position of searchStr in str, starting the search at the optional start position; 0 if not found. Same as SEARCH, with the spreadsheet argument order.',
    syntax: 'FIND(searchStr, str, [start])',
    examples: ['FIND("WORLD", "HELLO WORLD") => 7', 'FIND("-", {SKU}, 5)'],
    returnType: FormulaDataTypes.NUMERIC,
  },
  SUBSTITUTE: {
    validation: {
      args: {
        min: 3,
        max: 4,
        type: [
          FormulaDataTypes.STRING,
          FormulaDataTypes.STRING,
          FormulaDataTypes.STRING,
          FormulaDataTypes.NUMERIC,
        ],
      },
      argValues: instanceArgValidation(3),
    },
    description:
      'Replaces occurrences of oldStr with newStr. With an instance number, only that occurrence is replaced.',
    syntax: 'SUBSTITUTE(str, oldStr, newStr, [instance])',
    examples: [
      'SUBSTITUTE("a-b-c", "-", "+") => "a+b+c"',
      'SUBSTITUTE("a-b-c", "-", "+", 2) => "a-b+c"',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  TEXTBEFORE: {
    validation: {
      args: {
        min: 2,
        max: 3,
        type: [
          FormulaDataTypes.STRING,
          FormulaDataTypes.STRING,
          FormulaDataTypes.NUMERIC,
        ],
      },
      argValues: instanceArgValidation(2),
    },
    description:
      'Returns the text before the delimiter. The optional instance picks which occurrence; a negative instance counts from the end. Blank if not found.',
    syntax: 'TEXTBEFORE(str, delimiter, [instance])',
    examples: [
      'TEXTBEFORE("john@example.com", "@") => "john"',
      'TEXTBEFORE("a/b/c", "/", -1) => "a/b"',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  TEXTAFTER: {
    validation: {
      args: {
        min: 2,
        max: 3,
        type: [
          FormulaDataTypes.STRING,
          FormulaDataTypes.STRING,
          FormulaDataTypes.NUMERIC,
        ],
      },
      argValues: instanceArgValidation(2),
    },
    description:
      'Returns the text after the delimiter. The optional instance picks which occurrence; a negative instance counts from the end. Blank if not found.',
    syntax: 'TEXTAFTER(str, delimiter, [instance])',
    examples: [
      'TEXTAFTER("john@example.com", "@") => "example.com"',
      'TEXTAFTER("a/b/c", "/", -1) => "c"',
    ],
    returnType: FormulaDataTypes.STRING,
  },
  TEXTSPLIT: {
    validation: {
      // ignoreEmpty is read for truthiness: TRUE() is typed as a number
      args: {
        min: 2,
        max: 3,
      },
    },
    description:
      'Splits text into an array at each delimiter. Pass TRUE() as the third argument to drop empty parts.',
    syntax: 'TEXTSPLIT(str, delimiter, [ignoreEmpty])',
    examples: ['TEXTSPLIT("a,b,,c", ",", TRUE()) => ["a", "b", "c"]'],
    returnType: FormulaDataTypes.ARRAY,
  },
  ARRAYJOIN: {
    validation: {
      args: {
        min: 1,
        max: 2,
      },
      custom: customValidationArray,
    },
    description:
      'Joins the items of an array into text, separated by the separator (default ", ").',
    syntax: 'ARRAYJOIN(value, [separator])',
    examples: ['ARRAYJOIN({Tags})', 'ARRAYJOIN({Tags}, " | ")'],
    returnType: FormulaDataTypes.STRING,
  },
  ARRAYFLATTEN: {
    validation: {
      args: {
        min: 1,
      },
      custom: customValidationArrayArgs,
    },
    description: 'Combines several arrays into one, keeping their order.',
    syntax: 'ARRAYFLATTEN(value1, [value2, ...])',
    examples: ['ARRAYFLATTEN({Tags}, {Categories})'],
    returnType: FormulaDataTypes.ARRAY,
  },
};
