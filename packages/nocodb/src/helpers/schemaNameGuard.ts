import { hasSafeSchemaNames, INVALID_SCHEMA_NAME_MESSAGE } from 'nocodb-sdk';
import { NcError } from '~/helpers/catchError';

/** Rejects a connection config whose schema / searchPath knex cannot quote safely. */
export function assertSafeSchemaNames(config: unknown) {
  let cfg = config;
  if (typeof cfg === 'string') {
    try {
      cfg = JSON.parse(cfg);
    } catch {
      // Not JSON, so it can't carry a schema or searchPath
      return;
    }
  }
  if (!hasSafeSchemaNames(cfg)) NcError.badRequest(INVALID_SCHEMA_NAME_MESSAGE);
}
