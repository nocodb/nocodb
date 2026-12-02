import { AsyncLocalStorage } from 'node:async_hooks';
import { getColumnDisplayTimezone } from 'nocodb-sdk';
import type { NcContext } from 'nocodb-sdk';
import type { Column } from '~/models';
import Noco from '~/Noco';

interface FormulaTimezoneStore {
  // the request's read zone; unset falls back to the server zone
  timezone?: string;
  // a field's own display zone wins over the request's
  columnTimezones: Map<string, string>;
}

const scope = new AsyncLocalStorage<FormulaTimezoneStore>();

// The dialect mappings read the zone deep inside shared helpers, so it is
// scoped to the build instead of threaded through every signature.
export const runWithFormulaTimezone = <T>(
  context: Pick<NcContext, 'readTimezone'>,
  columns: Column[] | undefined,
  fn: () => Promise<T>,
): Promise<T> => {
  const columnTimezones = new Map<string, string>();
  // the grid shows a field's own zone only when licensed
  if (Noco.isEE()) {
    for (const column of columns ?? []) {
      const timezone = getColumnDisplayTimezone(column);
      if (timezone) columnTimezones.set(column.id, timezone);
    }
  }
  return scope.run({ timezone: context.readTimezone, columnTimezones }, fn);
};

export const getScopedRequestTimezone = (): string | undefined =>
  scope.getStore()?.timezone;

export const getScopedColumnTimezone = (
  columnId: string | undefined,
): string | undefined =>
  columnId ? scope.getStore()?.columnTimezones.get(columnId) : undefined;
