import {
  convertMS2Duration,
  getEffectiveLookupColumn,
  getLinkRecordDisplayValue,
  getRollupFormulaDisplayColumn,
  isLinksOrLTAR,
  isLinkToOneRecord,
  isRollupFormula,
  isSupportedDisplayValueColumn,
  LongTextAiMetaProp,
  NC_ERROR_SENTINEL,
  parseDecimalValue,
  parseHelper,
  parseIntValue,
  parseProp,
  roundUpToPrecision,
  UITypes,
  unwrapFormulaUrls,
} from 'nocodb-sdk';
import type LinkToAnotherRecordColumn from '~/models/LinkToAnotherRecordColumn';
import type LookupColumn from '~/models/LookupColumn';
import type RollupColumn from '~/models/RollupColumn';
import type { NcContext } from '~/interface/config';
import { flattenDisplayValue } from '~/helpers/flattenDisplayValue';
import { NcError } from '~/helpers/catchError';
import { Column, Model, View } from '~/models';
import Base from '~/models/Base';
import {
  LIST_ARG_ALIASES,
  resolveListArgAlias,
} from '~/helpers/listArgAliases';
import {
  LINK_PAYLOAD_LIMIT,
  NC_GRID_MAX_SELECTION_LIMIT,
  V1_V2_DATA_PAYLOAD_LIMIT,
} from '~/constants';

// `|v| >= 1e21` / `< 1e-6` stringify to exponent notation, which the import
// side strips into a different number (`1e+21` -> `121`). Expanded by string
// surgery, never through `Number()`: a pg `numeric` arrives as a string and can
// hold more precision than a double, so anything without an exponent is passed
// through untouched.
function toPlainDecimal(value: unknown) {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?[eE]([+-]?\d+)$/.exec(String(value));
  if (!match) return value;

  const [, sign, int, frac = '', exp] = match;
  const digits = `${int}${frac}`;
  const point = int.length + Number(exp);

  const expanded =
    point <= 0
      ? `0.${'0'.repeat(-point)}${digits}`
      : point >= digits.length
      ? `${digits}${'0'.repeat(point - digits.length)}`
      : `${digits.slice(0, point)}.${digits.slice(point)}`;

  return `${sign}${expanded.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')}`;
}

export interface PathParams {
  baseName: string;
  tableName: string;
  viewName?: string;
}

export interface OldPathParams {
  baseId: string;
  tableName: string;
  viewName?: string;
}

export async function getViewAndModelByAliasOrId(
  context: NcContext,
  param: {
    baseName: string;
    tableName: string;
    viewName?: string;
  },
) {
  const base = await Base.getWithInfoByTitleOrId(context, param.baseName);

  const model = await Model.getByAliasOrId(context, {
    base_id: base.id,
    aliasOrId: param.tableName,
  });

  if (!model) NcError.tableNotFound(param.tableName);

  const view =
    param.viewName &&
    (await View.getByTitleOrId(context, {
      titleOrId: param.viewName,
      fk_model_id: model.id,
    }));
  if (param.viewName && !view) NcError.viewNotFound(param.viewName);

  return { model, view };
}

// a formula rollup's export column (null for plain rollups), per column object
const rollupDisplayColumns = new WeakMap<Column, Column | null>();
// Per formatted Lookup column: the display column of the Link its chain ends at
// (null: ends at a Link it can't format; undefined: ends elsewhere).
const lookupLinkDisplayColumns = new WeakMap<
  Column,
  Column | null | undefined
>();

// Serializers that already return a joined list: their output is not one item.
const LIST_SERIALIZED_UIDTS = new Set<string>([
  UITypes.Lookup,
  UITypes.Links,
  UITypes.LinkToAnotherRecord,
  UITypes.Attachment,
  UITypes.User,
  UITypes.CreatedBy,
  UITypes.LastModifiedBy,
]);

const CELL_ITEM_SEPARATOR = ', ';

// Join per-record values into one cell. In a multi-item cell, an item holding
// the separator or starting with `"` is quoted (`PA, "PE, Inc"`) so the cell
// splits back into the same items; a decimal comma (`1234,57 €`) never holds it.
function joinCellItems(items: unknown[], quote = true) {
  const quoteItems = quote && items.length > 1;
  return items
    .map((item) => {
      const text = `${item ?? ''}`;
      return quoteItems &&
        (text.includes(CELL_ITEM_SEPARATOR) || text.startsWith('"'))
        ? `"${text.replace(/"/g, '""')}"`
        : text;
    })
    .join(CELL_ITEM_SEPARATOR);
}

export async function serializeCellValue(
  context: NcContext,
  {
    value,
    column,
    siteUrl,
    locale,
    rawNumeric,
  }: {
    column?: Column;
    value: any;
    siteUrl: string;
    locale?: string;
    // Emit Decimal/Currency as stored instead of at the field's display
    // precision. Off by default: every existing export rounds.
    rawNumeric?: boolean;
  },
) {
  if (!column) {
    return value;
  }

  // 0 and false are values: they still go through the column's formatter
  if (value === null || value === undefined || value === '') return value;

  switch (column?.uidt) {
    case UITypes.Rollup: {
      // the grid shows an errored cell as ERR!
      if (value === NC_ERROR_SENTINEL) return 'ERR!';
      // an export serializes every row of the same column object: resolve once
      if (!rollupDisplayColumns.has(column)) {
        const rollupOptions: RollupColumn =
          column.colOptions ?? (await column.getColOptions<RollupColumn>());
        rollupDisplayColumns.set(
          column,
          isRollupFormula(rollupOptions)
            ? new Column(
                getRollupFormulaDisplayColumn(
                  column,
                  await rollupOptions.getRollupColumn(),
                ),
              )
            : null,
        );
      }
      const displayColumn = rollupDisplayColumns.get(column);
      // a formula rollup exports as its result type / picked format
      if (!displayColumn) return value;
      return serializeCellValue(context, {
        value,
        column: displayColumn,
        siteUrl,
        locale,
        rawNumeric,
      });
    }
    case UITypes.Attachment: {
      let data = value;
      try {
        if (typeof value === 'string') {
          data = JSON.parse(value);
        }

        if (!Array.isArray(data)) {
          data = [data];
        }
      } catch {
        data = undefined;
      }

      return (data || [])
        .filter((attachment) => attachment)
        .map(
          (attachment) =>
            `${attachment.title || 'Attachment'}(${
              attachment.signedPath
                ? encodeURI(`${siteUrl}/${attachment.signedPath}`)
                : attachment.signedUrl
            })`,
        )
        .join(', ');
    }
    case UITypes.User:
    case UITypes.CreatedBy:
    case UITypes.LastModifiedBy: {
      let data = value;
      try {
        if (typeof value === 'string') {
          data = JSON.parse(value);
        }
      } catch {}

      return (data ? (Array.isArray(data) ? data : [data]) : [])
        .map((user) => user.display_name || user.email || '')
        .join(', ');
    }
    case UITypes.Lookup:
      {
        const colOptions = await column.getColOptions<LookupColumn>();
        if (colOptions?.error) return value?.toString?.() ?? '';

        const relationCol = await colOptions.getRelationColumn();
        if (!relationCol) return value?.toString?.() ?? '';

        const relationColOptions =
          await relationCol.getColOptions<LinkToAnotherRecordColumn>();
        const { refContext } = relationColOptions.getRelContext();

        const lookupColumn = await colOptions.getLookupColumn();
        if (!lookupColumn) return value?.toString?.() ?? '';

        // Apply the lookup column's own formatting override (meta.display_type +
        // meta.display_column_meta) so export/webhook payloads honour the configured
        // number/date format — but only when the override is still valid for the
        // child's current result type; falls back to the child column otherwise (no
        // override set, or a stale override after the looked-up field changed type).
        // A chain ending at a Link formats the Link's display column instead.
        const { column: effectiveColumn, linkDisplayColumn } =
          await resolveLookupExportColumn(column, lookupColumn);

        const items = await Promise.all(
          [...(Array.isArray(value) ? value : [value])].map(async (v) =>
            serializeCellValue(refContext, {
              value: linkDisplayColumn
                ? getLinkRecordDisplayValue(v, linkDisplayColumn)
                : v,
              column: effectiveColumn,
              siteUrl,
              locale,
              rawNumeric,
            }),
          ),
        );
        // Empty linked values are dropped from the text; the API array keeps them.
        return joinCellItems(
          items.filter((v) => v !== null && v !== undefined && v !== ''),
          !LIST_SERIALIZED_UIDTS.has(effectiveColumn.uidt),
        );
      }
      break;
    case UITypes.Links:
      // hm/mm links read as a count; bt-like links read as the record
      if (typeof value !== 'object') return value;
      return linkDisplayValue(column, value);
    case UITypes.LinkToAnotherRecord:
      return linkDisplayValue(column, value);
    case UITypes.Currency: {
      if (isNaN(Number(value))) return null;

      if (rawNumeric) return toPlainDecimal(value);

      const currencyMeta = parseProp(column.meta);

      try {
        const roundedValue = roundUpToPrecision(
          Number(value),
          currencyMeta.precision ?? 2,
        );

        return new Intl.NumberFormat(currencyMeta.currency_locale || 'en-US', {
          style: 'currency',
          currency: currencyMeta.currency_code || 'USD',
          minimumFractionDigits: currencyMeta.precision ?? 2,
          maximumFractionDigits: currencyMeta.precision ?? 2,
          // Matches Number/Decimal, which already skip it here: a group separator
          // makes "1.234" ambiguous across locales, and fr-* use U+202F, which
          // Excel cannot render (nocodb/nocodb#14563).
          useGrouping: false,
        }).format(+roundedValue);
      } catch {
        return value;
      }
    }
    case UITypes.Decimal:
      {
        if (isNaN(Number(value))) return null;

        if (rawNumeric) return toPlainDecimal(value);

        return parseDecimalValue(value, column, {
          skipThousandSeparator: true,
          locale,
        });
      }
      break;
    case UITypes.Number:
      {
        if (isNaN(Number(value))) return null;

        return parseIntValue(value, column, {
          skipThousandSeparator: true,
          locale,
        });
      }
      break;
    case UITypes.Duration: {
      if (column.meta?.duration === undefined) {
        return value;
      }
      return convertMS2Duration(value, column.meta.duration);
    }
    case UITypes.Formula:
      if (typeof value === 'string') return unwrapFormulaUrls(value);
      // Array formulas and pg JSON_EXTRACT return objects; export them as JSON
      return value && typeof value === 'object' ? JSON.stringify(value) : value;
    case UITypes.Button: {
      const data = typeof value === 'string' ? parseHelper(value) : value;
      if (data && typeof data === 'object') {
        // Same as grid copy: URL for Open URL buttons, label otherwise
        return (
          (data.type === 'url'
            ? data.url
            : data.label ?? column.colOptions?.label) ?? ''
        );
      }
      return value;
    }
    case UITypes.LongText: {
      // If it is AI text field then just return value instead of whole json
      if (column.meta?.[LongTextAiMetaProp] && value) {
        const parsedValue = parseHelper(value);

        if (parsedValue && typeof parsedValue === 'object') {
          return parsedValue?.value?.toString() ?? '';
        }
      }
      return value;
    }
    default:
      if (value && typeof value === 'object') {
        return JSON.stringify(value);
      }
      return value;
  }
}

// The column a Link shows per linked record.
async function getLinkDisplayColumn(column: Column) {
  const colOptions = await column.getColOptions<LinkToAnotherRecordColumn>();
  const relatedModel = await colOptions.getRelatedTable();
  await relatedModel.getColumns();
  // Honor the per-LTAR custom display value override — the grid shows
  // that column, so exports must print the same value.
  const overrideCol = colOptions.fk_display_value_column_id
    ? relatedModel.columns?.find(
        (c) =>
          c.id === colOptions.fk_display_value_column_id &&
          isSupportedDisplayValueColumn(c),
      )
    : undefined;
  return overrideCol ?? relatedModel.displayValue;
}

/**
 * For a Lookup whose chain (through nested Lookups) ends at a Link: the Link's
 * display column, unset when it is itself a link. Undefined when the chain
 * ends elsewhere. Values of such a Lookup are that table's record objects.
 */
export async function getLookupLinkDisplayColumn(
  column: Column,
): Promise<{ displayColumn?: Column } | undefined> {
  let leaf: Column | undefined = column;
  const visited = new Set<string>();
  while (leaf?.uidt === UITypes.Lookup && !visited.has(leaf.id)) {
    visited.add(leaf.id);
    const colOptions: LookupColumn = await leaf.getColOptions<LookupColumn>();
    if (!colOptions || colOptions.error) return undefined;
    leaf = await colOptions.getLookupColumn();
  }
  if (!leaf || !isLinksOrLTAR(leaf)) return undefined;
  if (!leaf.colOptions) await leaf.getColOptions();
  if (!isLinkToOneRecord(leaf)) return undefined;

  const displayCol = await getLinkDisplayColumn(leaf);
  return {
    displayColumn:
      displayCol && !isLinksOrLTAR(displayCol) ? displayCol : undefined,
  };
}

/**
 * The column a formatted Lookup's values serialize with. A chain ending at a
 * Link formats the Link's display column; when that cannot be formatted, the
 * format is skipped.
 */
export async function resolveLookupExportColumn(
  column: Column,
  lookupColumn: Column,
): Promise<{ column: Column; linkDisplayColumn?: Column }> {
  const lookupMeta = parseProp(column.meta);
  if (!lookupMeta?.display_type) return { column: lookupColumn };

  if (!lookupLinkDisplayColumns.has(column)) {
    const target = await getLookupLinkDisplayColumn(column);
    lookupLinkDisplayColumns.set(
      column,
      target ? target.displayColumn ?? null : undefined,
    );
  }
  const linkDisplayColumn = lookupLinkDisplayColumns.get(column);
  // the chain ends at a Link whose display column can't be formatted
  if (linkDisplayColumn === null) return { column: lookupColumn };

  const effective = getEffectiveLookupColumn(
    lookupMeta,
    lookupColumn,
    linkDisplayColumn,
  ) as unknown as Column;
  return linkDisplayColumn && effective !== lookupColumn
    ? { column: effective, linkDisplayColumn }
    : { column: effective };
}

async function linkDisplayValue(column: Column, value: any) {
  const displayCol = await getLinkDisplayColumn(column);
  return joinCellItems(
    await Promise.all(
      [...(Array.isArray(value) ? value : [value])].map((v) =>
        // a link display value is a nested record: print its leaf text
        flattenDisplayValue(v, displayCol),
      ),
    ),
  );
}

/**
 * A link column whose `nc_col_relations_v2` row is orphaned (Column.delete2 drops
 * it before the COLUMNS row, non-transactionally) passes every uidt check, so the
 * nested-link read paths would deref null. Fail naming the column instead.
 *
 * Returns the resolved relation metadata so callers can reuse it instead of
 * re-fetching — in CE `getColOptions` is a real `NocoCache` round-trip, not a
 * per-request memo.
 *
 * No-op (returns `undefined`) for a missing or non-link column — `getColOptions`
 * returning null is legitimate there, and those callers own that validation.
 */
export async function assertLinkColOptions(
  context: NcContext,
  column: Column,
): Promise<LinkToAnotherRecordColumn | undefined> {
  if (!column || !isLinksOrLTAR(column)) return undefined;

  const colOptions = await column.getColOptions<LinkToAnotherRecordColumn>();

  if (!colOptions) {
    NcError.get(context).internalServerError(
      `Link field '${
        column.title || column.column_name
      }' is missing its relation metadata`,
    );
  }

  return colOptions;
}

export async function getColumnByIdOrName(
  context: NcContext,
  columnNameOrId: string,
  model: Model,
) {
  const column = (await model.getColumns()).find(
    (c) =>
      c.title === columnNameOrId ||
      c.id === columnNameOrId ||
      c.column_name === columnNameOrId,
  );

  if (!column) NcError.fieldNotFound(columnNameOrId);

  return column;
}

// Bulk "all" endpoints spread their query into model args, which also carry
// internal flags (skipValidationAndHooks, includeSoftDeleted, permanentDelete).
// Only the public string params may come from HTTP. `where` keeps its aliases,
// and a non-string scope fails closed rather than widening the write.
export function pickBulkAllQuery<K extends string>(
  query: Record<string, unknown>,
  keys: readonly K[],
): Partial<Record<K, string>> {
  const picked: Partial<Record<K, string>> = {};
  for (const key of keys) {
    const value: unknown =
      key === 'where'
        ? resolveListArgAlias(query, LIST_ARG_ALIASES.where)
        : query?.[key];
    if (value == null || value === '') continue;
    if (typeof value !== 'string') NcError.badRequest(`Invalid ${key}`);
    picked[key] = value;
  }
  return picked;
}

export const validateV1V2DataPayloadLimit = (
  context: NcContext,
  param: { body: any },
) => {
  if (!Array.isArray(param.body)) return;

  // The api-token cap is the programmatic budget. Sessions were left uncapped on
  // the assumption the grid's 1000-row selection limit bound them, but that is
  // client-side only — so enforce it here. Never below the token cap, or a
  // custom NC_API_BULK_OPERATION_MAX_RECORDS would tighten the UI by surprise.
  const limit = context.is_api_token
    ? V1_V2_DATA_PAYLOAD_LIMIT
    : Math.max(NC_GRID_MAX_SELECTION_LIMIT, V1_V2_DATA_PAYLOAD_LIMIT);

  if (param.body.length > limit) {
    NcError.get(context).maxPayloadLimitExceeded(limit);
  }
};

export const validateLinkPayloadLimit = (
  context: NcContext,
  ids: unknown,
  limit = LINK_PAYLOAD_LIMIT,
) => {
  if (Array.isArray(ids) && ids.length > limit) {
    NcError.get(context).maxPayloadLimitExceeded(limit);
  }
};
