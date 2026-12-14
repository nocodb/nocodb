import { ColumnType } from '~/lib/Api';
import { parseProp } from '~/lib/helperFunctions';
import UITypes from '~/lib/UITypes';

/** MultiSelect column meta key holding the per-cell selection cap. */
export const MULTI_SELECT_MAX_SELECTIONS_META_KEY = 'maxSelections';

/**
 * A usable cap is a whole number >= 1; anything else (empty, 0, 2.5, 'abc',
 * '1e1') means no limit. Strings must be plain digits.
 */
export function normalizeMaxSelections(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;

  const num =
    typeof value === 'string'
      ? /^\s*\d+\s*$/.test(value)
        ? Number(value)
        : NaN
      : value;

  return typeof num === 'number' && Number.isSafeInteger(num) && num >= 1
    ? num
    : null;
}

/** The column's selection cap, or null when it is not a MultiSelect or has no cap. */
export function getMaxSelections(
  column?: Pick<ColumnType, 'uidt' | 'meta'> | null
): number | null {
  if (column?.uidt !== UITypes.MultiSelect) return null;

  return normalizeMaxSelections(
    parseProp(column.meta)?.[MULTI_SELECT_MAX_SELECTIONS_META_KEY]
  );
}

/**
 * Options in a MultiSelect value, given as an array or a comma-separated
 * string. The value is stored comma-joined, so every item is split on commas
 * too. Blanks are ignored; repeats count, since the value is stored as sent.
 */
export function countMultiSelectValues(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;

  return (Array.isArray(value) ? value : [value])
    .flatMap((item) => `${item ?? ''}`.split(','))
    .filter((option) => option.trim() !== '').length;
}
