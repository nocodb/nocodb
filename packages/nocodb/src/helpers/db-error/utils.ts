import { NcBaseErrorv2, NcErrorType } from 'nocodb-sdk';

/**
 * How noisy an extracted DB error should be. Mapping quality and
 * observability are independent: a unique-constraint violation is mapped and
 * uninteresting, while pool exhaustion is mapped and very interesting.
 */
export enum DBErrorKind {
  /** Caused by user input. Mapped message, no log, no Sentry. */
  EXPECTED = 'EXPECTED',
  /** Connection / timeout / capacity. Logged for operators, but not paged on. */
  INFRA = 'INFRA',
  /** No dialect matched — likely a bug rather than a DB error. Logged + Sentry. */
  UNKNOWN = 'UNKNOWN',
}

export type DBErrorExtractResult =
  | {
      message: string;
      error: string;
      details?: any;
      code?: string;
      httpStatus: number;
      /** Defaults to EXPECTED when a dialect extractor doesn't say otherwise. */
      kind?: DBErrorKind;
    }
  | undefined;
export interface IClientDbErrorExtractor {
  extract(error: any): DBErrorExtractResult;
}

export enum DBError {
  TABLE_EXIST = 'TABLE_EXIST',
  TABLE_NOT_EXIST = 'TABLE_NOT_EXIST',
  COLUMN_EXIST = 'COLUMN_EXIST',
  COLUMN_NOT_EXIST = 'COLUMN_NOT_EXIST',
  CONSTRAINT_EXIST = 'CONSTRAINT_EXIST',
  CONSTRAINT_NOT_EXIST = 'CONSTRAINT_NOT_EXIST',
  COLUMN_NOT_NULL = 'COLUMN_NOT_NULL',
  DATA_TYPE_MISMATCH = 'DATA_TYPE_MISMATCH',
  UNIQUE_CONSTRAINT_VIOLATION = 'UNIQUE_CONSTRAINT_VIOLATION',
}

/**
 * Determines if an error is transient (connection/infrastructure issue)
 * rather than a permanent validation/logic error.
 *
 * Transient errors include:
 * - Connection failures (ECONNREFUSED, ETIMEDOUT, etc.)
 * - Database timeouts (query timeout, connection pool exhaustion)
 * - Network issues (DNS failures, unreachable hosts)
 * - Temporary resource constraints (too many connections, locks)
 *
 * These errors should NOT mark formulas/queries as permanently invalid.
 */
export function isTransientError(error: any): boolean {
  // 1. Check for NcBaseErrorv2 with specific transient error types
  if (error instanceof NcBaseErrorv2) {
    const transientErrorTypes = [
      NcErrorType.ERR_EXTERNAL_DATA_SOURCE_TIMEOUT,
      NcErrorType.ERR_DATABASE_OP_FAILED,
    ];
    if (transientErrorTypes.includes(error.error)) {
      return true;
    }
  }

  // 2. Check for common network-level connection error codes
  const connectionErrorCodes = [
    'ECONNREFUSED', // Connection refused
    'ETIMEDOUT', // Connection timeout
    'ENOTFOUND', // DNS lookup failed
    'ECONNRESET', // Connection reset by peer
    'EHOSTUNREACH', // Host unreachable
    'EAI_AGAIN', // DNS temporary failure
    'EPIPE', // Broken pipe
    'ENETUNREACH', // Network unreachable
    'ECONNABORTED', // Connection aborted
    'EHOSTDOWN', // Host is down
  ];

  if (error?.code && connectionErrorCodes.includes(error.code)) {
    return true;
  }

  // 3. Check for database-specific timeout/connection errors
  if (error?.code) {
    const code = String(error.code);

    // PostgreSQL errors
    if (code.startsWith('08')) return true; // Class 08: Connection Exception
    // Class 28: login refused. Never the formula's fault; a rotating
    // credential (Lakebase) recovers on the next connection.
    if (code === '28P01' || code === '28000') return true;
    if (['57014', '57P01', '57P02', '57P03'].includes(code)) return true; // Query canceled, shutdown, idle timeout
    if (code === '53300') return true; // Too many connections

    // MySQL/MariaDB errors
    if (
      [
        'ER_LOCK_WAIT_TIMEOUT',
        'ER_CON_COUNT_ERROR',
        'ER_TOO_MANY_USER_CONNECTIONS',
        'ER_CONNECTION_COUNT_ERROR',
        'CR_CONNECTION_ERROR',
        'CR_CONN_HOST_ERROR',
      ].includes(code)
    ) {
      return true;
    }

    // SQLite errors
    if (['SQLITE_BUSY', 'SQLITE_LOCKED'].includes(code)) return true;

    // MSSQL / tedious driver-level transport errors. `EREQUEST` is
    // omitted intentionally — it wraps server errors that include
    // permanent ones (e.g. constraint violations) where retry is wrong.
    if (
      ['ETIMEOUT', 'ESOCKET', 'EABORT', 'ECANCEL', 'EINVALIDSTATE'].includes(
        code,
      )
    ) {
      return true;
    }

    // File system errors (relevant for SQLite and file-based operations)
    if (['EACCES', 'EROFS', 'ENOSPC'].includes(code)) return true;

    // Oracle — node-oracledb driver-level connection failures (NJS-xxx,
    // raised before any SQL runs). NJS-518 (service not registered) is
    // included: it fires while the DB/PDB is starting up or restarting.
    if (
      [
        'NJS-500', // connection pool closed
        'NJS-501', // connection to host terminated
        'NJS-503', // connection could not be established (ECONNREFUSED)
        'NJS-510', // connection establishment timed out
        'NJS-511', // connection to listener refused
        'NJS-518', // service is not registered with the listener
        'NJS-521', // connection closed by host
      ].includes(code)
    ) {
      return true;
    }

    // Oracle server-side transient errors — connection/instance
    // availability, session limits, and lock/deadlock contention.
    const oraNum = code.match(/^ORA-(\d+)$/)
      ? Number(code.slice(4))
      : undefined;
    if (oraNum !== undefined) {
      const oracleTransientNums = new Set([
        18, // maximum number of sessions exceeded
        28, // your session has been killed
        54, // resource busy and acquire with NOWAIT specified
        60, // deadlock detected while waiting for resource
        1033, // ORACLE initialization or shutdown in progress
        1034, // ORACLE not available
        2049, // distributed lock timeout
        3113, // end-of-file on communication channel
        3114, // not connected to ORACLE
        4021, // timeout occurred while waiting to lock object
        30006, // resource busy; acquire with WAIT timeout expired
        12170, // TNS: connect timeout occurred
        12514, // listener does not currently know of service
        12537, // TNS: connection closed
        12541, // TNS: no listener
      ]);
      if (oracleTransientNums.has(oraNum)) return true;
    }
  }

  // node-oracledb marks errors where a retry on a fresh connection may
  // succeed (instance failover, killed session) with `isRecoverable`.
  if (error?.isRecoverable === true) return true;

  // MSSQL server-side transient error numbers — deadlock / lock timeout,
  // snapshot-isolation conflicts, DB-in-transition, and the Azure SQL
  // "service busy / session killed" family.
  if (typeof error?.number === 'number') {
    const mssqlTransientNumbers = new Set([
      952, // Database is in transition
      1205, // Transaction was deadlocked
      1222, // Lock request time-out exceeded
      3960, // Snapshot isolation transaction aborted (serialization conflict)
      40197, // Service has encountered an error processing your request
      40501, // Service is currently busy
      40613, // Database is unavailable (Azure SQL)
      49918, // Cannot process request — too many operations in progress
      49919, // Cannot process create or update request
      49920, // Cannot process request — too many operations
    ]);
    if (mssqlTransientNumbers.has(error.number)) return true;
  }

  // 4. Check error message for specific connection-related patterns
  // Note: Using specific phrases to minimize false positives
  // Handle both error objects with .message property and plain strings
  // Drivers quote user data and identifiers back in the message (`invalid input
  // syntax for type numeric: "ECONNREFUSED"`, `ORA-00904: "ETIMEDOUT": invalid
  // identifier`). A token inside those quotes is a value the query touched, not
  // the driver's own code, so a real formula error would read as infra — and a
  // wrongly-transient error is never persisted, leaving the column showing ERR
  // with no diagnostic. Strip quoted spans before matching; no transient
  // pattern below quotes anything.
  //
  // All three quote styles: Postgres quotes *identifiers* with double quotes
  // but *values* with single quotes (`invalid input value for enum foo: 'x'`),
  // and MySQL quotes identifiers with backticks (``Unknown column
  // 'ECONNREFUSED' in `ETIMEDOUT` ``), so covering only one leaves a
  // code-shaped cell value or column name exposed.
  //
  // A prose apostrophe (`can't`, `the server's pool`) is indistinguishable from
  // an opening quote to a left-to-right scan, so two of them would delete the
  // text between — including the transient phrase we are looking for. Drop
  // those first. Heuristic, not an invariant: a letter-adjacent apostrophe is
  // rarely a quote delimiter, but it can be (MSSQL's `'Employee's Name'`),
  // and dropping one shifts how the remaining quotes pair. Real driver
  // messages all classify correctly; the exact fix is the schema-backed
  // classification planned as a follow-up.
  const stripQuoted = (text: string) =>
    text
      .replace(/(\p{L})'(\p{L})/gu, '$1$2')
      .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '""');

  const errorMessage = stripQuoted(
    typeof error === 'string' ? error : error?.message || '',
  ).toLowerCase();

  // Only check messages with reasonable length to avoid matching generic errors
  if (errorMessage.length > 20) {
    const specificPatterns = [
      'connection refused',
      'connection timeout',
      'connection timed out',
      'connection reset',
      'connection error',
      'connection failed',
      'network is unreachable',
      'no route to host',
      'too many connections',
      'database is locked',
      'cannot connect',
      'unable to connect',
      'lost connection',
      'connection was killed',
      'timeout acquiring a connection', // Knex connection pool timeout
      // Managed-Postgres control planes / poolers reject the connection before
      // any SQL runs and report it as a bare message with no driver code or
      // SQLSTATE, so the checks above can't catch them.
      'control plane request failed',
      'connection terminated',
      'server closed the connection',
      'terminating connection due to',
      'database system is starting up',
      'database system is shutting down',
      'too many clients already',
      // A stored column error keeps only the text of a refused login.
      'password authentication failed for user',
    ];

    if (specificPatterns.some((pattern) => errorMessage.includes(pattern))) {
      return true;
    }
  }

  // 5. Driver codes embedded in the message text. Drivers prefix the code
  // (`connect ECONNREFUSED 10.0.0.5:5432`, `ORA-12541: TNS:no listener`), and
  // some callers only keep the message — a persisted column error, a
  // serialized error forwarded by the sql-executor — so the `error.code`
  // checks above have nothing to match on. Anchored to avoid matching a code
  // name that merely appears inside a table or column name.
  if (
    /(^|[^A-Z0-9_])(ECONNREFUSED|ETIMEDOUT|ECONNRESET|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ECONNABORTED|EHOSTDOWN|EAI_AGAIN|SQLITE_BUSY|SQLITE_LOCKED|ER_LOCK_WAIT_TIMEOUT|ER_CON_COUNT_ERROR|ER_TOO_MANY_USER_CONNECTIONS|NJS-(?:500|501|503|510|511|518|521)|ORA-0*(?:1033|1034|3113|3114|12170|12514|12537|12541))([^A-Z0-9_]|$)/i.test(
      stripQuoted(typeof error === 'string' ? error : error?.message ?? ''),
    )
  ) {
    return true;
  }

  return false;
}

/**
 * The database aborted the statement to break a deadlock (Postgres 40P01,
 * MySQL ER_LOCK_DEADLOCK). Follows `cause`, where an NcError wrapping an
 * external-source error keeps the driver error.
 */
export function isDeadlockError(error: any): boolean {
  for (let e = error, depth = 0; e && depth < 5; e = e.cause, depth++) {
    if (e.code === '40P01' || e.code === 'ER_LOCK_DEADLOCK') return true;
  }
  return false;
}

// The messages `NcError._.externalError` / `externalTimeOut` raise for a failed
// external query, as they are persisted on a formula column. Matched on text
// because that is all a stored error keeps.
const EXTERNAL_SOURCE_MESSAGES = [
  /error running query on external source/i,
  /external source is not reachable/i,
  /external source taking long to respond/i,
  /response from the external source is too large/i,
];

/**
 * True when the read failed at the external source rather than in a formula.
 *
 * The read path retries a failed read with `validateFormula` on to find out
 * *which* formula is broken. When the source itself is the thing that failed,
 * that retry can learn nothing: it dry-runs every formula against the same
 * failing source, one query and one logged stack per formula per record. On a
 * base whose source is down that turns a single read into an unbounded fan-out
 * — the amplifier behind the 2026-09-08 pod OOMs.
 *
 * `isTransientError` covers the timeout half; this covers the other half, where
 * the source answers but the query cannot run (wrong schema, missing table,
 * result too large to buffer).
 *
 * Accepts a bare message too: a column's persisted `error` is a string, and it
 * is the only thing left to classify once the throw is long gone.
 */
export function isExternalSourceError(error: any): boolean {
  if (
    error instanceof NcBaseErrorv2 &&
    [
      NcErrorType.ERR_IN_EXTERNAL_DATA_SOURCE,
      NcErrorType.ERR_EXTERNAL_DATA_SOURCE_TIMEOUT,
    ].includes(error.error)
  ) {
    return true;
  }

  const message = typeof error === 'string' ? error : error?.message;

  return EXTERNAL_SOURCE_MESSAGES.some((pattern) => pattern.test(`${message}`));
}

/**
 * Drop the `<executed sql> - ` prefix knex puts on a driver error, keeping the
 * server's own message. Both the SQL and the server's message can contain
 * ` - `, so cut at the first one after `sqlEnd`, the known tail of the query.
 * Anything that doesn't match gets the fallback, never a guessed cut.
 */
export function stripQueryFromDbMessage(
  message: string | undefined,
  sqlEnd: string | undefined,
  fallback = 'The database could not evaluate this formula.',
): string {
  if (!message || !sqlEnd) return fallback;
  const end = message.indexOf(sqlEnd);
  if (end < 0) return fallback;
  const sep = message.indexOf(' - ', end + sqlEnd.length);
  if (sep < 0) return fallback;
  const reason = message.slice(sep + 3).trim();
  return reason ? reason.slice(0, 300) : fallback;
}

/** Adding a field to a table that is at the database's column limit. */
export function tooManyColumnsMessage(limit?: number): string {
  return `This table has reached the maximum number of fields the database allows${
    limit ? ` (${limit})` : ''
  }. Remove unused fields or split the data into another table.`;
}

/** A db error whose response is already worked out, e.g. to name the field. */
export class ExtractedDbError extends Error {
  constructor(readonly result: NonNullable<DBErrorExtractResult>) {
    super(result.message);
  }
}

const MYSQL_CONVERSION_ERRORS = new Set([
  'ER_TRUNCATED_WRONG_VALUE',
  'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD',
  'ER_WARN_DATA_OUT_OF_RANGE',
  'ER_DATA_TOO_LONG',
  'ER_INVALID_JSON_TEXT',
  'WARN_DATA_TRUNCATED',
]);

/** A value the column cannot take: pg data exception class 22, or the MySQL equivalents. */
export function isDataConversionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String((error as { code?: unknown }).code);
  return /^22[0-9A-Z]{3}$/.test(code) || MYSQL_CONVERSION_ERRORS.has(code);
}

/**
 * The driver's own reason when a stored value cannot take a column's new type
 * (pg data exception class 22, or the MySQL equivalents); undefined otherwise.
 */
export function dataConversionErrorReason(error: unknown): string | undefined {
  if (!isDataConversionError(error)) return;
  const { message, sqlMessage } = error as {
    message?: unknown;
    sqlMessage?: unknown;
  };
  if (typeof sqlMessage === 'string') return sqlMessage.slice(0, 300);
  if (typeof message !== 'string') return;
  // Knex prefixes the SQL: `<query> - <driver message>`. The first ` - `
  // outside the query's quoted literals and $$ bodies is that separator.
  let quote = '';
  for (let i = 0; i < message.length; i++) {
    const ch = message[i];
    if (quote) {
      if (message.startsWith(quote, i)) {
        i += quote.length - 1;
        quote = '';
      }
    } else if (message.startsWith('$$', i)) {
      quote = '$$';
      i++;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (message.startsWith(' - ', i)) {
      return message.slice(i + 3).trim().slice(0, 300) || undefined;
    }
  }
}
