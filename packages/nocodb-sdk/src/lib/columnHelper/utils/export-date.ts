import dayjs from 'dayjs';
import { ColumnType } from '~/lib/Api';
import {
  constructDateFormat,
  constructDateTimeFormat,
  getColumnDisplayTimezone,
  restoreEarlyYear,
} from '~/lib/dateTimeHelper';
import UITypes from '~/lib/UITypes';
import { ncIsString } from '~/lib/is';
import { getNodejsTimezone, isKnownTimezone } from '~/lib/timezoneUtils';

const DATE_TIME_TYPES = [
  UITypes.DateTime,
  UITypes.CreatedTime,
  UITypes.LastModifiedTime,
] as string[];

/**
 * `timezone`: the exporting client's IANA zone, for fields without their own.
 * `applyFieldTimezone`: false ignores the field's meta.timezone, matching an
 * edition whose grid ignores it (defaults to true).
 */
export interface FieldDateFormatOptions {
  timezone?: string;
  applyFieldTimezone?: boolean;
}

export const isFieldDateFormatColumn = (col: Pick<ColumnType, 'uidt'>) =>
  col?.uidt === UITypes.Date || DATE_TIME_TYPES.includes(col?.uidt as string);

/**
 * Render a stored Date/DateTime the way the field displays it
 * (meta.date_format / time format), for exports that opt in.
 *
 * A DateTime is shown in the field's meta.timezone (unless
 * `applyFieldTimezone` is false), else `clientTimezone` (the exporting
 * browser's), else UTC — the same zone the import reads a field-format value
 * in. A value that doesn't parse is returned as is.
 */
export const formatExportDateValue = (
  value: any,
  col: Pick<ColumnType, 'uidt' | 'meta'>,
  clientTimezone?: string,
  applyFieldTimezone = true
) => {
  if (value === null || value === undefined || value === '') return value;
  if (!isFieldDateFormatColumn(col)) return value;

  const text = ncIsString(value) ? value.trim() : value;

  if (col.uidt === UITypes.Date) {
    const parsed =
      value instanceof Date
        ? dayjs(value)
        : ncIsString(text) && /^\d{4}-\d{2}-\d{2}/.test(text)
        ? restoreEarlyYear(dayjs(text.slice(0, 10), 'YYYY-MM-DD'), text)
        : null;
    return parsed?.isValid() ? parsed.format(constructDateFormat(col)) : value;
  }

  // Strings without an offset are stored UTC; digit-only ones are epoch ms (external DBs), as in the grid
  const parsed =
    value instanceof Date
      ? dayjs(value).utc()
      : ncIsString(text) && /^\d+$/.test(text)
      ? dayjs(+text).utc()
      : dayjs.utc(text);
  if (!parsed.isValid()) return value;

  const zone = [
    applyFieldTimezone ? getColumnDisplayTimezone(col) : undefined,
    clientTimezone,
  ].find(isKnownTimezone);
  return (zone ? parsed.tz(getNodejsTimezone(zone)) : parsed).format(
    constructDateTimeFormat(col)
  );
};
