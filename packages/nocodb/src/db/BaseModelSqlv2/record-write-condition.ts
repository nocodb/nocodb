import {
  isLinksOrLTAR,
  isMMOrMMLike,
  isVirtualCol,
  NcErrorType,
  RelationTypes,
  UITypes,
} from 'nocodb-sdk';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { Knex } from 'knex';
import type { NcContext } from '~/interface/config';
import type { Column, LinkToAnotherRecordColumn } from '~/models';
import type { BaseModelSqlv2 } from 'src/db/BaseModelSqlv2';
import { _wherePk } from '~/helpers/dbHelpers';
import { Model } from '~/models';
import { NcBaseErrorv2, NcError } from '~/helpers/catchError';

dayjs.extend(utc);

/** A record's `expected` values, keyed by field title or id. */
export interface RecordWriteConditionInput {
  /** The record's primary key lookup, as passed in the write's payload. */
  pk: Record<string, any>;
  expected: Record<string, unknown>;
}

export interface RecordWriteConflictEntry {
  id: string;
  /** Titles of the `expected` fields whose current value differs. */
  mismatched: string[];
}

export const conflictSummary = (records: { id: unknown }[]) =>
  records.length === 1
    ? `record ${records[0].id} no longer matches 'expected'`
    : `${records.length} records no longer match 'expected'`;

/** A 409 thrown inside the write; callers that can read the records add their current values. */
export class RecordWriteConflict extends NcBaseErrorv2 {
  constructor(public readonly conflicts: RecordWriteConflictEntry[]) {
    super(
      `Record condition not met: ${conflictSummary(conflicts)}`,
      409,
      NcErrorType.ERR_RECORD_CONFLICT,
      { details: { records: conflicts } },
    );
  }
}

const TEXT_TYPES = new Set<string>([
  UITypes.SingleLineText,
  UITypes.LongText,
  UITypes.Email,
  UITypes.URL,
  UITypes.PhoneNumber,
  UITypes.SingleSelect,
  UITypes.GeoData,
]);
const NUMBER_TYPES = new Set<string>([
  UITypes.Number,
  UITypes.Decimal,
  UITypes.Currency,
  UITypes.Percent,
  UITypes.Rating,
  UITypes.Duration,
  UITypes.Year,
]);
const DATETIME_TYPES = new Set<string>([
  UITypes.DateTime,
  UITypes.CreatedTime,
  UITypes.LastModifiedTime,
]);
const USER_TYPES = new Set<string>([
  UITypes.User,
  UITypes.CreatedBy,
  UITypes.LastModifiedBy,
]);
const SYSTEM_TRACKING_TYPES = new Set<string>([
  UITypes.CreatedTime,
  UITypes.LastModifiedTime,
  UITypes.CreatedBy,
  UITypes.LastModifiedBy,
]);

/** Marks a value that can't equal anything, e.g. `"abc"` for a number. */
const UNCOMPARABLE = Symbol('uncomparable');
type Normalized = string | null | typeof UNCOMPARABLE;

const isBlank = (v: unknown) =>
  v === null ||
  v === undefined ||
  v === '' ||
  (Array.isArray(v) && v.length === 0);

const parseJson = (v: unknown) => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};

const stableStringify = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
};

const userIds = (v: unknown): string[] => {
  const items = Array.isArray(v)
    ? v
    : typeof v === 'string'
    ? v.split(',')
    : [v];
  return items
    .map((u) => (u && typeof u === 'object' ? (u as { id?: unknown }).id : u))
    .filter((u) => u !== null && u !== undefined && u !== '')
    .map((u) => String(u).trim());
};

/** `1.5e-7` as `0.00000015`, so it compares with a stored decimal. */
const expandExponent = (s: string): string | undefined => {
  const m = /^([+-]?)(\d*)(?:\.(\d*))?e([+-]?\d+)$/i.exec(s);
  if (!m || !(m[2] || m[3])) return;
  const digits = `${m[2]}${m[3] ?? ''}`;
  const point = m[2].length + Number(m[4]);
  if (point <= 0) return `${m[1]}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) {
    return `${m[1]}${digits}${'0'.repeat(point - digits.length)}`;
  }
  return `${m[1]}${digits.slice(0, point)}.${digits.slice(point)}`;
};

/** A number as a plain decimal string, exact beyond 2^53 when given as a string. */
const canonicalNumber = (value: unknown): Normalized => {
  let s: string;
  if (typeof value === 'bigint') s = value.toString();
  else if (typeof value === 'number') {
    if (!Number.isFinite(value)) return UNCOMPARABLE;
    s =
      Number.isSafeInteger(value) || !Number.isInteger(value)
        ? String(value)
        : BigInt(value).toString();
  } else if (typeof value === 'string') s = value.trim();
  else return UNCOMPARABLE;

  s = expandExponent(s) ?? s;
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || !(m[2] || m[3])) return UNCOMPARABLE;
  const int = m[2].replace(/^0+/, '') || '0';
  const frac = (m[3] ?? '').replace(/0+$/, '');
  const sign = m[1] === '-' && (int !== '0' || frac) ? '-' : '';
  return `${sign}${int}${frac ? `.${frac}` : ''}`;
};

const CHECKBOX_STRINGS = new Map([
  ['true', 'true'],
  ['1', 'true'],
  ['false', 'false'],
  ['0', 'false'],
]);

/** One form for a stored value and a caller's, so what a v3 read returned compares equal; blanks normalize to null. */
export const normalizeConditionValue = (
  column: Pick<Column, 'uidt'>,
  value: unknown,
  secondPrecision: boolean,
): Normalized => {
  const uidt = column.uidt as string;

  if (uidt === UITypes.Checkbox) {
    if (isBlank(value)) return 'false';
    if (typeof value === 'string') {
      return CHECKBOX_STRINGS.get(value.trim().toLowerCase()) ?? UNCOMPARABLE;
    }
    if (typeof value === 'boolean' || typeof value === 'number') {
      return value ? 'true' : 'false';
    }
    return UNCOMPARABLE;
  }

  if (isBlank(value)) return null;

  if (TEXT_TYPES.has(uidt)) {
    return typeof value === 'object' ? UNCOMPARABLE : String(value);
  }
  if (NUMBER_TYPES.has(uidt)) return canonicalNumber(value);
  if (uidt === UITypes.MultiSelect) {
    const items = Array.isArray(value) ? value : String(value).split(',');
    return JSON.stringify(
      items
        .map((s) => String(s).trim())
        .filter(Boolean)
        .sort(),
    );
  }
  if (uidt === UITypes.Date) {
    const d = dayjs.utc(value as string);
    return d.isValid() ? d.format('YYYY-MM-DD') : UNCOMPARABLE;
  }
  if (DATETIME_TYPES.has(uidt)) {
    // A string without an offset is stored UTC wall-clock.
    const d =
      value instanceof Date
        ? dayjs(value)
        : typeof value === 'string' && !/(Z|[+-]\d{2}:?\d{2})$/.test(value)
        ? dayjs.utc(value)
        : dayjs(value as string);
    if (!d.isValid()) return UNCOMPARABLE;
    const ms = d.valueOf();
    return String(secondPrecision ? Math.floor(ms / 1000) : ms);
  }
  if (uidt === UITypes.JSON) {
    return stableStringify(parseJson(value));
  }
  if (USER_TYPES.has(uidt)) {
    const ids = userIds(value).sort();
    return ids.length ? ids.join(',') : null;
  }
  return UNCOMPARABLE;
};

const isComparable = (column: Column) => {
  const uidt = column.uidt as string;
  return (
    uidt === UITypes.Checkbox ||
    uidt === UITypes.MultiSelect ||
    uidt === UITypes.Date ||
    uidt === UITypes.JSON ||
    TEXT_TYPES.has(uidt) ||
    NUMBER_TYPES.has(uidt) ||
    DATETIME_TYPES.has(uidt) ||
    USER_TYPES.has(uidt)
  );
};

/** Whether `{ blank: true }` / `{ notblank: true }` requires the field empty; undefined for a plain value. */
const blankCondition = (value: unknown): boolean | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  if (Object.keys(value).length !== 1) return;
  if ((value as { blank?: unknown }).blank === true) return true;
  if ((value as { notblank?: unknown }).notblank === true) return false;
};

/** A link field's condition: `null`, `''`, `[]` or `{ blank: true }` mean no links. */
const linkBlankCondition = (value: unknown): boolean | undefined =>
  isBlank(value) ? true : blankCondition(value);

/** Where a link field keeps its links: `bt` on this row, `hm` on the target rows, `mm` in a junction. */
interface LinkShape {
  kind: 'bt' | 'hm' | 'mm';
  /** Column on this row that the links hang off. */
  thisKeyCol: Column;
  targetTn: string | Knex.Raw;
  targetKeyCol: Column;
  junction?: { tn: string | Knex.Raw; thisCol: Column; targetCol: Column };
  targetSoftDeleteFilter: Knex.QueryCallback | null;
}

const resolveLinkShape = async (
  baseModel: BaseModelSqlv2,
  column: Column,
): Promise<LinkShape> => {
  const colOptions = await column.getColOptions<LinkToAnotherRecordColumn>();
  const { childContext, parentContext, mmContext } =
    await colOptions.getParentChildContext();
  const childColumn = await colOptions.getChildColumn();
  const parentColumn = await colOptions.getParentColumn();
  const childModel = await childColumn.getModel();
  const parentModel = await parentColumn.getModel();
  await childModel.getColumns();
  await parentModel.getColumns();

  const targetOf = async (ctx: NcContext, model: Model) => {
    const targetBaseModel = await Model.getBaseModelSQL(ctx, {
      model,
      dbDriver: baseModel.dbDriver,
    });
    return {
      targetTn: targetBaseModel.getTnPath(model),
      targetSoftDeleteFilter: await targetBaseModel.getSoftDeleteFilter(),
    };
  };

  if (isMMOrMMLike(column)) {
    const mmModel = await colOptions.getMMModel();
    const mmBaseModel = await Model.getBaseModelSQL(mmContext, {
      model: mmModel,
      dbDriver: baseModel.dbDriver,
    });
    return {
      kind: 'mm',
      thisKeyCol: childColumn,
      targetKeyCol: parentColumn,
      junction: {
        tn: mmBaseModel.getTnPath(mmModel),
        thisCol: await colOptions.getMMChildColumn(),
        targetCol: await colOptions.getMMParentColumn(),
      },
      ...(await targetOf(parentContext, parentModel)),
    };
  }

  const type = colOptions.type as RelationTypes;
  if (
    type === RelationTypes.BELONGS_TO ||
    (type === RelationTypes.ONE_TO_ONE && !!column.meta?.bt)
  ) {
    return {
      kind: 'bt',
      thisKeyCol: childColumn,
      targetKeyCol: parentColumn,
      ...(await targetOf(parentContext, parentModel)),
    };
  }

  return {
    kind: 'hm',
    thisKeyCol: parentColumn,
    targetKeyCol: childColumn,
    ...(await targetOf(childContext, childModel)),
  };
};

const resolveColumn = (columns: Column[], key: string) =>
  columns.find((c) => c.title === key) ?? columns.find((c) => c.id === key);

/** Validates `expected` before the write; `check` re-reads the rows under `FOR UPDATE` inside the write's trx (sqlite's trx holds its only connection). */
export const RecordWriteConditionChecker = {
  /** @param options.linksAfterCommit the write's links land after its commit, outside the check */
  async prepare(
    baseModel: BaseModelSqlv2,
    context: NcContext,
    inputs: RecordWriteConditionInput[],
    options: { linksAfterCommit?: boolean } = {},
  ) {
    const columns = await baseModel.model.getColumns();
    const pkIds = new Set(baseModel.model.primaryKeys.map((pk) => pk.id));
    const systemTracking = new Map(
      columns
        .filter((c) => c.system && SYSTEM_TRACKING_TYPES.has(c.uidt))
        .map((c) => [c.uidt, c.column_name]),
    );
    const secondPrecision =
      baseModel.isMySQL || baseModel.isMssql || baseModel.isOracle;

    // Created/Last modified fields that track only some fields keep their value elsewhere.
    const readsStoredColumn = (c: Column) =>
      SYSTEM_TRACKING_TYPES.has(c.uidt)
        ? systemTracking.get(c.uidt) === c.column_name
        : !isVirtualCol(c) && !c.system;

    const assertConditionColumn = (key: string, value: unknown): Column => {
      const column = resolveColumn(columns, key);
      if (!column) {
        NcError.get(context).fieldNotFound(key);
      }
      if (isLinksOrLTAR(column)) {
        if (linkBlankCondition(value) === undefined) {
          NcError.get(context).unprocessableEntity(
            `Link field '${column.title}' takes { "blank": true } or { "notblank": true } in 'expected'`,
          );
        }
        if (options.linksAfterCommit) {
          NcError.get(context).unprocessableEntity(
            `Link field '${column.title}' can't be used in 'expected' on an update to a SQLite database: its links are written after the check`,
          );
        }
        return column;
      }
      if (pkIds.has(column.id) || !readsStoredColumn(column)) {
        NcError.get(context).unprocessableEntity(
          `Field '${column.title}' can't be used in 'expected': only fields stored on the record are supported`,
        );
      }
      if (!isComparable(column)) {
        NcError.get(context).unprocessableEntity(
          `Field '${column.title}' (${column.uidt}) is not supported in 'expected' yet`,
        );
      }
      if (secondPrecision && column.uidt === UITypes.LastModifiedTime) {
        NcError.get(context).unprocessableEntity(
          `Field '${column.title}' can't be used in 'expected' on this database: it is stored to the second, so two writes in one second leave it unchanged. Compare a field value instead`,
        );
      }
      return column;
    };

    const conditions = new Map<string, { column: Column; value: unknown }[]>();
    for (const input of inputs) {
      if (
        !input.expected ||
        typeof input.expected !== 'object' ||
        Array.isArray(input.expected)
      ) {
        NcError.get(context).invalidRequestBody(
          `Property 'expected' must be a JSON object`,
        );
      }
      const keys = Object.keys(input.expected);
      if (!keys.length) {
        NcError.get(context).invalidRequestBody(
          `Property 'expected' must name at least one field`,
        );
      }
      const id = String(baseModel.extractPksValues(input.pk, true));
      conditions.set(
        id,
        keys.map((key) => ({
          column: assertConditionColumn(key, input.expected[key]),
          value: input.expected[key],
        })),
      );
    }

    const conditionColumns = [
      ...new Map(
        [...conditions.values()]
          .flat()
          .map(({ column }) => [column.id, column]),
      ).values(),
    ];
    const softDeleteFilter = await baseModel.getSoftDeleteFilter();

    // Meta is read here, before the caller opens its transaction.
    const linkShapes = new Map<string, LinkShape>();
    for (const column of conditionColumns) {
      if (isLinksOrLTAR(column)) {
        linkShapes.set(column.id, await resolveLinkShape(baseModel, column));
      }
    }

    /** Whether the record has any links, read without RLS: a condition covers every link. */
    const hasLinks = async (
      driver: Knex | Knex.Transaction,
      shape: LinkShape,
      row: Record<string, any>,
    ) => {
      const key = row[shape.thisKeyCol.column_name];
      if (key === null || key === undefined) return false;
      const qb = driver(shape.targetTn)
        .select(shape.targetKeyCol.column_name)
        .limit(1);
      if (shape.junction) {
        qb.whereIn(
          shape.targetKeyCol.column_name,
          driver(shape.junction.tn)
            .select(shape.junction.targetCol.column_name)
            .where(shape.junction.thisCol.column_name, key),
        );
      } else {
        qb.where(shape.targetKeyCol.column_name, key);
      }
      if (shape.targetSoftDeleteFilter) qb.where(shape.targetSoftDeleteFilter);
      return (await qb).length > 0;
    };

    const matches = async (
      driver: Knex | Knex.Transaction,
      row: Record<string, any>,
      { column, value }: { column: Column; value: unknown },
    ) => {
      const shape = linkShapes.get(column.id);
      if (shape) {
        return (
          !(await hasLinks(driver, shape, row)) === linkBlankCondition(value)
        );
      }
      const current = normalizeConditionValue(
        column,
        row[column.column_name],
        secondPrecision,
      );
      const blank = blankCondition(value);
      if (blank !== undefined) {
        const isEmpty =
          current === null ||
          (column.uidt === UITypes.Checkbox && current === 'false');
        return isEmpty === blank;
      }
      const expected = normalizeConditionValue(column, value, secondPrecision);
      return expected !== UNCOMPARABLE && expected === current;
    };

    return {
      /** @throws RecordWriteConflict when any record's condition fails */
      async check(driver: Knex | Knex.Transaction): Promise<void> {
        const ids = [...conditions.keys()];
        const qb = driver(baseModel.tnPath).select(
          ...new Set([
            ...baseModel.model.primaryKeys.map((pk) => pk.column_name),
            ...conditionColumns
              .filter((c) => !linkShapes.has(c.id))
              .map((c) => c.column_name),
            ...[...linkShapes.values()].map((s) => s.thisKeyCol.column_name),
          ]),
        );
        qb.where((w) => {
          for (const id of ids) {
            w.orWhere(_wherePk(baseModel.model.primaryKeys, id));
          }
        });
        if (softDeleteFilter) qb.where(softDeleteFilter);
        if (!baseModel.isSqlite) qb.forUpdate();

        const rows: Record<string, any>[] = await qb;
        const rowById = new Map(
          rows.map((r) => [String(baseModel.extractPksValues(r, true)), r]),
        );

        const conflicts: RecordWriteConflictEntry[] = [];
        for (const id of ids) {
          const row = rowById.get(id);
          if (!row) NcError.get(context).recordNotFound(id);

          const mismatched: string[] = [];
          for (const field of conditions.get(id)) {
            if (!(await matches(driver, row, field))) {
              mismatched.push(field.column.title);
            }
          }
          if (mismatched.length) conflicts.push({ id, mismatched });
        }

        if (conflicts.length) throw new RecordWriteConflict(conflicts);
      },
    };
  },
};

export type PreparedRecordWriteCondition = Awaited<
  ReturnType<typeof RecordWriteConditionChecker.prepare>
>;
