import { NATIVE_SELECT_DATA_TYPES, UITypes } from 'nocodb-sdk';
import type Column from '~/models/Column';
import type { IBaseModelSqlV2 } from '~/db/IBaseModelSqlV2';
import type { SelectOption } from '~/models';

// MySQL enum/set compare members case-insensitively under the usual _ci collations.
const CASELESS_SELECT_TYPES = ['enum', 'set'];
// nc_col_select_options.title is varchar(255).
const MAX_OPTION_TITLE_LENGTH = 255;

interface SelectTarget {
  destCn: string;
  col: Column;
  multi: boolean;
  /** Add values that aren't options yet, instead of dropping them. */
  addMissing: boolean;
  known: Set<string>;
  /** Options padded with spaces, by trimmed title: import cells arrive trimmed. */
  padded: Map<string, string>;
  /** Options by lower-cased title, for native types that ignore case. */
  caseless?: Map<string, string>;
}

/** Values a row uses that aren't options yet, per field. */
export type NewSelectOptions = Array<[SelectTarget, string]>;

/**
 * Keeps imported select cells within their field's options. The import inserts
 * with `raw: true`, which skips bulkInsert's option validation, so it is done
 * here: unknown values are added as options, or dropped from the cell.
 */
export class ImportSelectGuard {
  private constructor(
    private readonly targets: SelectTarget[],
    private readonly getBaseModel: () => Promise<IBaseModelSqlV2>,
  ) {}

  static async create(
    entries: Array<{ destCn: string; col: Column }>,
    shouldAddMissing: (col: Column) => boolean,
    getBaseModel: () => Promise<IBaseModelSqlV2>,
  ): Promise<ImportSelectGuard> {
    const targets: SelectTarget[] = [];
    for (const { destCn, col } of entries) {
      if (
        col.uidt !== UITypes.SingleSelect &&
        col.uidt !== UITypes.MultiSelect
      ) {
        continue;
      }
      const colOptions = (await col.getColOptions()) as {
        options?: SelectOption[];
      };
      const titles = (colOptions?.options ?? []).map((o) => o.title);
      targets.push({
        destCn,
        col,
        multi: col.uidt === UITypes.MultiSelect,
        // A native enum/set type would reject an option added only in meta.
        addMissing:
          !NATIVE_SELECT_DATA_TYPES.includes(col.dt) && shouldAddMissing(col),
        known: new Set(titles),
        padded: new Map(
          titles.filter((o) => o !== o.trim()).map((o) => [o.trim(), o]),
        ),
        caseless: CASELESS_SELECT_TYPES.includes(col.dt)
          ? new Map(titles.map((o) => [o.trim().toLowerCase(), o]))
          : undefined,
      });
    }
    return new ImportSelectGuard(targets, getBaseModel);
  }

  /** The option a cell value names, if any. */
  private match(t: SelectTarget, val: string): string | undefined {
    if (t.known.has(val) || t.known.has(`'${val}'`)) return val;
    const trimmed = val.trim();
    if (t.known.has(trimmed) || t.known.has(`'${trimmed}'`)) return trimmed;
    return t.padded.get(trimmed) ?? t.caseless?.get(trimmed.toLowerCase());
  }

  /**
   * Checks a mapped row in place: each value becomes the option it names.
   * Unknown values stay when the field takes new options (returned in
   * `newOptions`, to add once the row is in), else are removed and counted.
   */
  apply(row: Record<string, any>): {
    removed: number;
    newOptions: NewSelectOptions | null;
  } {
    let removed = 0;
    let newOptions: NewSelectOptions | null = null;
    for (const t of this.targets) {
      const value = row[t.destCn];
      if (value === null || value === undefined || value === '') continue;

      // Multi-select cells are comma-separated, as in findMissingOptions.
      const values = t.multi ? `${value}`.split(',') : [`${value}`];

      const kept: string[] = [];
      for (const v of values) {
        const option = this.match(t, v);
        if (option !== undefined) {
          kept.push(option);
          continue;
        }
        const title = v.trim();
        if (!title) continue;
        if (t.addMissing && title.length <= MAX_OPTION_TITLE_LENGTH) {
          (newOptions ??= []).push([t, title]);
          kept.push(title);
        } else {
          removed++;
        }
      }

      const cell = kept.length ? kept.join(',') : null;
      if (cell !== value) row[t.destCn] = cell;
    }
    return { removed, newOptions };
  }

  /**
   * Adds the options that inserted rows use. Called after the insert, so a
   * refused insert (permission, record limit) leaves the fields unchanged.
   */
  async addOptions(rows: NewSelectOptions[]) {
    for (const [t, titles] of this.unknownByTarget(rows)) {
      // Same path as typecast inserts: refreshes the request cache, tells open grids.
      await (await this.getBaseModel()).addSelectOptions(t.col, [...titles]);
      for (const title of titles) t.known.add(title);
    }
  }

  private unknownByTarget(rows: NewSelectOptions[]) {
    const byTarget = new Map<SelectTarget, Set<string>>();
    for (const newOptions of rows) {
      for (const [t, title] of newOptions) {
        if (t.known.has(title)) continue;
        if (!byTarget.has(t)) byTarget.set(t, new Set());
        byTarget.get(t).add(title);
      }
    }
    return byTarget;
  }

  /** Titles of the fields that still have values without an option. */
  fieldsWithNewValues(rows: NewSelectOptions[]): string[] {
    return [...this.unknownByTarget(rows).keys()].map((t) => t.col.title);
  }
}
