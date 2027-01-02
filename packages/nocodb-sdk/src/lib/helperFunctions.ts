import UITypes, { isLinksOrLTAR, isNumericCol, isVirtualCol } from './UITypes';
import { RelationTypes, RolesObj, RolesType } from './globals';
import { ClientType, IntegrationCategoryType } from './enums';
import {
  ColumnType,
  FormulaType,
  IntegrationsType,
  LinkToAnotherRecordType,
} from './Api';
import { FormulaDataTypes } from './formula/enums';
import {
  getRollupResultUidt,
  isRollupColOptions,
  isRollupFormula,
} from './formula/rollupFormula';
import { ncIsNull, ncIsUndefined } from '~/lib/is';

// import {RelationTypes} from "./globals";

const filterOutSystemColumns = (columns) => {
  return (columns && columns.filter((c) => !isSystemColumn(c))) || [];
};
const getSystemColumnsIds = (columns) => {
  return ((columns && columns.filter(isSystemColumn)) || []).map((c) => c.id);
};

const getSystemColumns = (columns) => columns.filter(isSystemColumn) || [];

const isSystemColumn = (col): boolean =>
  !!(
    col &&
    (col.uidt === UITypes.ForeignKey ||
      (col.pk && (col.ai || col.cdf)) ||
      (col.pk && col.meta && col.meta.ag) ||
      col.system)
  );

const isSelfReferencingTableColumn = (col): boolean => {
  return (
    col &&
    isLinksOrLTAR(col) &&
    (col?.fk_model_id || col?.colOptions?.fk_model_id) &&
    col?.colOptions?.fk_related_model_id &&
    (col?.fk_model_id || col?.colOptions?.fk_model_id) ===
      col.colOptions.fk_related_model_id
  );
};

const extractRolesObj = (roles: RolesType): RolesObj => {
  if (!roles) return null;

  if (typeof roles === 'object' && !Array.isArray(roles)) return roles;

  if (typeof roles === 'string') {
    roles = roles.split(',');
  }

  if (roles.length === 0) return null;

  return roles.reduce((acc, role) => {
    acc[role] = true;
    return acc;
  }, {});
};

const stringifyRolesObj = (roles?: RolesObj | null): string => {
  if (!roles) return '';
  const rolesArr = Object.keys(roles).filter((r) => roles[r]);
  return rolesArr.join(',');
};
const getAvailableRollupForColumn = (column: ColumnType) => {
  // a formula rollup aggregates as its result type, like a formula
  const isFormulaRollup =
    column.uidt === UITypes.Rollup &&
    isRollupColOptions(column.colOptions) &&
    isRollupFormula(column.colOptions);
  if (isFormulaRollup || column.uidt === UITypes.Formula) {
    return getAvailableRollupForFormulaType(
      (column.colOptions as FormulaType as any)?.parsed_tree?.dataType ??
        FormulaDataTypes.UNKNOWN
    );
  } else {
    // a min/max date rollup aggregates as a date
    return getAvailableRollupForUiType(
      getRollupResultUidt(column) ?? column.uidt
    );
  }
};
const getAvailableRollupForUiType = (type: string) => {
  if (
    [
      UITypes.Year,
      UITypes.Time,
      UITypes.Date,
      UITypes.DateTime,
      UITypes.CreatedTime,
      UITypes.LastModifiedTime,
    ].includes(type as UITypes)
  ) {
    return ['count', 'countAll', 'min', 'max', 'countDistinct'];
  }
  if (isNumericCol(type as UITypes)) {
    // Number, Currency, Percent, Duration, Rating, Decimal
    return [
      'sum',
      'count',
      'countAll',
      'min',
      'max',
      'avg',
      'countDistinct',
      'sumDistinct',
      'avgDistinct',
    ];
  }

  if (
    [
      UITypes.SingleLineText,
      UITypes.LongText,
      UITypes.User,
      UITypes.Email,
      UITypes.PhoneNumber,
      UITypes.URL,
      UITypes.JSON,
    ].includes(type as UITypes)
  ) {
    return ['count', 'countAll', 'countDistinct'];
  }
  if ([UITypes.Checkbox].includes(type as UITypes)) {
    return ['count', 'countAll', 'sum'];
  }
  if ([UITypes.Attachment].includes(type as UITypes)) {
    return [];
  }
  if ([UITypes.SingleSelect, UITypes.MultiSelect].includes(type as UITypes)) {
    return ['count', 'countAll', 'countDistinct'];
  }
  return [
    'sum',
    'count',
    'countAll',
    'min',
    'max',
    'avg',
    'countDistinct',
    'sumDistinct',
    'avgDistinct',
  ];
};

const getAvailableRollupForFormulaType = (type: FormulaDataTypes) => {
  switch (type) {
    case FormulaDataTypes.DATE:
    case FormulaDataTypes.INTERVAL: {
      return ['count', 'countAll', 'min', 'max', 'countDistinct'];
    }
    case FormulaDataTypes.NUMERIC: {
      return [
        'sum',
        'count',
        'countAll',
        'min',
        'max',
        'avg',
        'countDistinct',
        'sumDistinct',
        'avgDistinct',
      ];
    }
    case FormulaDataTypes.BOOLEAN: {
      return ['count', 'countAll', 'sum'];
    }
    case FormulaDataTypes.STRING: {
      return ['count', 'countAll', 'countDistinct'];
    }
    case FormulaDataTypes.UNKNOWN:
    default: {
      return ['count', 'countAll'];
    }
  }
};

/**
 * Whether a column in the linked table can be the target of a Rollup.
 * The listed virtual types are the ones `genRollupSelectv2` lowers to a
 * correlated subquery; every other virtual type has no column to aggregate,
 * so rolling it up emits broken SQL.
 */
const isRollupAggregatableColumn = (
  col: UITypes | { uidt: UITypes | string }
) => {
  const uidt = (typeof col === 'object' ? col?.uidt : col) as UITypes;
  return (
    !isVirtualCol(uidt) ||
    [
      UITypes.Formula,
      UITypes.Rollup,
      UITypes.CreatedTime,
      UITypes.CreatedBy,
      UITypes.LastModifiedTime,
      UITypes.LastModifiedBy,
    ].includes(uidt)
  );
};

/**
 * Whether a field of the linked table can be what a rollup formula's `values`
 * reads. Beyond the aggregatable fields: Links (each record's link count) and
 * Lookup / LinkToAnotherRecord, whose values are flattened across the next link.
 */
const isRollupFormulaTargetColumn = (
  col: UITypes | { uidt: UITypes | string }
) => {
  const uidt = typeof col === 'object' ? col?.uidt : col;
  return (
    isRollupAggregatableColumn(col) ||
    uidt === UITypes.Links ||
    uidt === UITypes.Lookup ||
    uidt === UITypes.LinkToAnotherRecord
  );
};

/** Rollup functions that always return integer values — no decimal precision needed */
const integerRollupFunctions: string[] = ['count', 'countAll', 'countDistinct'];

/** Rollup functions that preserve the source column type (integer in → integer out) */
const integerPreservingRollupFunctions: string[] = [
  'sum',
  'min',
  'max',
  'sumDistinct',
];

/** Check if a column UIType stores integer values */
const isIntegerUiType = (column: ColumnType) =>
  [
    UITypes.Number,
    UITypes.ID,
    UITypes.AutoNumber,
    UITypes.Rating,
    UITypes.Links,
  ].includes(column.uidt as UITypes);

/**
 * Returns parsed rollup column meta with `precision` stripped when the
 * source column type + rollup function combination doesn't support it.
 * Prevents stale precision from old column configs affecting rendering.
 */
const getRollupColumnMeta = (
  rollupMeta: any,
  childUidt: UITypes,
  rollupFunction: string
) => {
  const meta = parseProp(rollupMeta);

  if (meta.precision != null) {
    const isInteger =
      integerRollupFunctions.includes(rollupFunction) ||
      (isIntegerUiType({ uidt: childUidt } as ColumnType) &&
        integerPreservingRollupFunctions.includes(rollupFunction));

    if (isInteger) {
      const { precision: _, ...rest } = meta;
      return rest;
    }
  }

  return meta;
};

const getRenderAsTextFunForUiType = (type: UITypes) => {
  if (
    [
      UITypes.Year,
      UITypes.Time,
      UITypes.Date,
      UITypes.DateTime,
      UITypes.CreatedTime,
      UITypes.LastModifiedTime,
      UITypes.Currency,
      UITypes.Percent,
      UITypes.Duration,
    ].includes(type)
  ) {
    return ['count', 'countAll', 'countDistinct'];
  }

  return [
    'sum',
    'count',
    'countAll',
    'avg',
    'min',
    'max',
    'countDistinct',
    'sumDistinct',
    'avgDistinct',
  ];
};

const getFileName = ({ name, count, ext }) =>
  `${name}${count ? `(${count})` : ''}${ext ? `${ext}` : ''}`;

// add count before extension if duplicate name found
function populateUniqueFileName(fileName: string, attachments: string[]) {
  return fileName.replace(
    /^(.+?)(?:\((\d+)\))?(\.(?:tar|min)\.(?:\w{2,4})|\.\w+)$/,
    (fileName, name, count, ext) => {
      let genFileName = fileName;
      let c = count || 1;

      // iterate until a unique name
      while (attachments.some((fn) => fn === genFileName)) {
        genFileName = getFileName({
          name,
          ext,
          count: c++,
        });
      }
      return genFileName;
    }
  );
}

function roundUpToPrecision(number: number, precision: number = 0) {
  precision =
    precision == null
      ? 0
      : precision >= 0
      ? Math.min(precision, 292)
      : Math.max(precision, -292);
  if (precision) {
    // Shift with exponential notation to avoid floating-point issues.
    // See [MDN](https://mdn.io/round#Examples) for more details.
    let pair = `${number}e`.split('e');
    const value = Math.round(Number(`${pair[0]}e${+pair[1] + precision}`));
    pair = `${value}e`.split('e');
    return (+`${pair[0]}e${+pair[1] - precision}`).toFixed(precision);
  }
  return Math.round(number).toFixed(precision);
}

export {
  filterOutSystemColumns,
  getSystemColumnsIds,
  getSystemColumns,
  isSystemColumn,
  isSelfReferencingTableColumn,
  extractRolesObj,
  stringifyRolesObj,
  getAvailableRollupForColumn,
  getAvailableRollupForUiType,
  getAvailableRollupForFormulaType,
  getRenderAsTextFunForUiType,
  isRollupAggregatableColumn,
  isRollupFormulaTargetColumn,
  integerRollupFunctions,
  integerPreservingRollupFunctions,
  isIntegerUiType,
  getRollupColumnMeta,
  populateUniqueFileName,
  roundUpToPrecision,
};

const testDataBaseNames = {
  [ClientType.MYSQL]: null,
  mysql: null,
  [ClientType.PG]: 'postgres',
  [ClientType.SQLITE]: 'a.sqlite',
};

export const getTestDatabaseName = (db: {
  client: ClientType;
  connection?: { database?: string };
}) => {
  if (
    [ClientType.PG, ClientType.SNOWFLAKE, ClientType.ORACLE].includes(db.client)
  )
    return db.connection?.database;
  return testDataBaseNames[db.client as keyof typeof testDataBaseNames];
};

export const integrationCategoryNeedDefault = (category: IntegrationsType) => {
  return [IntegrationsType.Ai].includes(category);
};

/**
 * Per-environment config overrides are only meaningful for integrations whose
 * config is a set of credentials that legitimately differs between production and
 * staging/custom environments — i.e. Auth and AI integrations. Database sources,
 * Sync connectors and workflow nodes do NOT support environments.
 *
 * Accepts either enum since the two share identical string values ('auth', 'ai');
 * the runtime comparison is on those values.
 */
export const integrationSupportsEnvironments = (
  category?: IntegrationsType | IntegrationCategoryType
): boolean => {
  return category === IntegrationsType.Auth || category === IntegrationsType.Ai;
};

/**
 * Whether an integration can be switched to per-user credentials
 * (`credential_mode: 'per_user'`). Two-level opt-in: only AUTH integrations
 * qualify (the credential must BE a user identity at the provider), and the
 * integration package must declare `allowsPerUserCredentials` on its manifest
 * (effectively OAuth2 authorization-code providers only — API-key auth has no
 * user identity). The instance-level oauth check (`config.type === 'oauth'`)
 * is enforced server-side at mode-set time, not here.
 */
export const integrationSupportsPerUserCredentials = (
  category?: IntegrationsType | IntegrationCategoryType,
  manifest?: { allowsPerUserCredentials?: boolean }
): boolean => {
  return (
    category === IntegrationsType.Auth && !!manifest?.allowsPerUserCredentials
  );
};

export function parseProp(v: any, fallbackVal = {}): any {
  if (ncIsUndefined(v) || ncIsNull(v)) return {};
  try {
    return typeof v === 'string' ? JSON.parse(v) ?? fallbackVal : v;
  } catch {
    return fallbackVal;
  }
}

export function stringifyProp(v: any, fallbackVal = '{}'): string {
  if (ncIsUndefined(v) || ncIsNull(v)) return '{}';
  try {
    return typeof v === 'string' ? v : JSON.stringify(v) ?? fallbackVal;
  } catch {
    return fallbackVal;
  }
}

export function parseHelper(v: any): any {
  try {
    return typeof v === 'string' ? JSON.parse(v) : v;
  } catch {
    return v;
  }
}

export function stringifyHelper(v: any): string {
  try {
    return typeof v === 'string' ? v : JSON.stringify(v);
  } catch {
    return v;
  }
}

/**
 * An integer string past 2^53, normalized, else null. Such values are kept as
 * text so a BIGINT keeps every digit.
 */
export function unsafeIntegerString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^[+-]?\d+$/.test(trimmed) || Number.isSafeInteger(Number(trimmed))) {
    return null;
  }
  return BigInt(trimmed).toString();
}

export function toSafeInteger(value: number) {
  return Math.max(
    Number.MIN_SAFE_INTEGER,
    Math.min(value, Number.MAX_SAFE_INTEGER)
  );
}

export function isCrossBaseLink(col: ColumnType) {
  return (
    col &&
    isLinksOrLTAR(col) &&
    (col.colOptions as LinkToAnotherRecordType)?.fk_related_base_id &&
    (col.colOptions as LinkToAnotherRecordType)?.fk_related_base_id !==
      (col.colOptions as LinkToAnotherRecordType)?.base_id
  );
}

export function lookupCanHaveRecursiveEvaluation(param: {
  isEeUI: boolean;
  relationCol: ColumnType;
  relationType: RelationTypes;
  dbClientType: ClientType;
}) {
  const { isEeUI, dbClientType, relationType, relationCol } = param;
  return (
    isEeUI &&
    dbClientType === ClientType.PG &&
    isSelfReferencingTableColumn(relationCol) &&
    [RelationTypes.HAS_MANY, RelationTypes.BELONGS_TO].includes(relationType)
  );
}

export function formatBytes(bytes, decimals = 2, base = 1000) {
  if (bytes === 0) return '0 Bytes';

  const k = base;
  const dm = Math.max(0, decimals);
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  let i = Math.floor(Math.log(bytes) / Math.log(k));

  // 999999 bytes would otherwise round to "1000 KB"
  if (i < sizes.length - 1 && Number((bytes / k ** i).toFixed(dm)) >= k) i++;

  return `${(bytes / k ** i).toFixed(dm)} ${sizes[i]}`;
}
