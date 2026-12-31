import isPlainObject from 'lodash/isPlainObject';
import type { XKnex } from '~/db/CustomKnex';

export function sanitize(v) {
  if (typeof v !== 'string') return v;
  return v?.replace(/([^\\]|^)(\?+)/g, (_, m1, m2) => {
    return `${m1}${m2.split('?').join('\\?')}`;
  });
}

/**
 * A PG table path (`schema.table`) as the text a regclass argument takes, e.g.
 * for pg_get_serial_sequence. Pass it as a `?` value: `'??'` puts the name
 * inside a string literal, where a `'` in it ends the literal.
 */
export function pgRegclassText(tnPath: string): string {
  return tnPath
    .split('.')
    .map((part) => `"${part.replace(/"/g, '""')}"`)
    .join('.');
}

// Escape `?` in rendered SQL so knex.raw keeps it as text; parity matches pg's positionBindings.
export function escapeBindingPlaceholders(sql: string): string {
  return sql.replace(/(\\*)\?/g, (match, backslashes: string) =>
    backslashes.length % 2 ? match : `${backslashes}\\?`,
  );
}

// Wraps a builder as raw SQL; `knex.raw(builder)` renders via toQuery() and drops the `?` escapes.
export function rawFromBuilder(
  knex: Pick<XKnex, 'raw'>,
  builder: { toQuery(): string } | string,
) {
  return knex.raw(
    escapeBindingPlaceholders(
      typeof builder === 'string' ? builder : builder.toQuery(),
    ),
  );
}

/**
 * A string literal as SQL text without a `?`: escape passes that re-read the
 * text can't tell an escaped `\?` from a literal backslash before one, so `?`
 * is spelled as a character instead (MySQL: a hex text literal).
 */
export function questionFreeLiteral(
  knex: Pick<XKnex, 'raw' | 'clientType'>,
  value: string,
): string {
  const client = knex.clientType();
  const quote = (s: string) =>
    client === 'mssql'
      ? `N'${s.replace(/'/g, "''")}'`
      : knex.raw('?', [s]).toQuery();
  if (!value.includes('?')) return quote(value);
  if (client === 'mysql' || client === 'mysql2') {
    return `_utf8mb4 X'${Buffer.from(value, 'utf8').toString('hex')}'`;
  }
  const questionMark =
    client === 'mssql'
      ? 'NCHAR(63)'
      : client === 'sqlite3'
      ? 'CHAR(63)'
      : 'CHR(63)';
  const parts = value
    .split('?')
    .flatMap((piece, i) => [
      ...(i ? [questionMark] : []),
      ...(piece ? [quote(piece)] : []),
    ]);
  if (parts.length === 1) return parts[0];
  if (client === 'databricks') return `concat(${parts.join(', ')})`;
  return `(${parts.join(client === 'mssql' ? ' + ' : ' || ')})`;
}

/**
 * The comparison value as inline SQL text, or null when binding it is safe.
 *
 * `execAndParse` renders a query with `toQuery()` and then re-reads the text
 * (`sanitizeQuery`, pg's `positionBindings`), where `\?` is an escaped `?`.
 * A value carrying that pair loses its backslash and compares as the escaped
 * form — `why\?` reads the `why?` rows. Spelling the value without a `?`
 * keeps that round-trip off it (#10249).
 */
export function escapeSafeLiteral(
  knex: Pick<XKnex, 'raw' | 'clientType'>,
  value: unknown,
): string | null {
  if (
    typeof value !== 'string' ||
    !value.includes('?') ||
    !value.includes('\\')
  )
    return null;
  return questionFreeLiteral(knex, value);
}

// One untyped literal, so it coerces to json/jsonb/enum columns; `'a' || CHR(63)` is text and pg rejects it there.
function pgEscapeSafeLiteral(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    !value.includes('?') ||
    !value.includes('\\')
  )
    return null;
  const escaped = value
    .replace(/'/g, "''")
    .replace(/\\/g, '\\\\')
    .replace(/\?/g, '\\003F');
  return `U&'${escaped}'`;
}

/**
 * A row for an insert rendered with `toQuery()` and re-run as text: values
 * `escapeSafeLiteral` would inline go in as raw SQL, else pg stores `why\?`
 * as `why$1`. Returns the row itself when nothing needs it.
 */
export function escapeSafeRow<T extends Record<string, unknown>>(
  knex: Pick<XKnex, 'raw' | 'clientType'>,
  row: T,
): T {
  let out: T | null = null;
  for (const [key, value] of Object.entries(row)) {
    const literal =
      knex.clientType() === 'pg'
        ? pgEscapeSafeLiteral(value)
        : escapeSafeLiteral(knex, value);
    if (!literal) continue;
    out ??= { ...row };
    (out as Record<string, unknown>)[key] = knex.raw(literal);
  }
  return out ?? row;
}

/**
 * A row for an update. Rendered with `toQuery()`, knex leaves a plain object
 * unquoted and breaks the SQL; bound on SQLite, it is stored as "[object Object]".
 * Returns the row itself when nothing needs it.
 */
export function jsonSafeRow<T extends Record<string, unknown>>(row: T): T {
  let out: T | null = null;
  for (const [key, value] of Object.entries(row)) {
    if (!isPlainObject(value)) continue;
    out ??= { ...row };
    (out as Record<string, unknown>)[key] = JSON.stringify(value);
  }
  return out ?? row;
}

export function unsanitize(v) {
  if (typeof v !== 'string') return v;
  return v?.replace(/\\[?]/g, '?');
}

/**
 * Escape a string as a PostgreSQL string literal: wraps in single quotes
 * and doubles any embedded single quotes. Use when an inline literal must
 * be embedded directly in DDL (CREATE TYPE … AS ENUM, ALTER TYPE ADD/RENAME
 * VALUE, ALTER COLUMN SET DEFAULT, USING expressions in ALTER TABLE) — PG's
 * DDL parser rejects parameter placeholders for value literals, so knex's
 * `?` binding (which becomes `$N`) cannot be used in those positions.
 *
 * Identifiers should still go through knex's `??` placeholder.
 */
export function pgQuoteLiteral(value: string): string {
  if (value == null) {
    throw new Error('pgQuoteLiteral: value must not be null or undefined');
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

// String literals in these dialects treat `\` as an escape character.
const BACKSLASH_ESCAPE_CLIENTS = new Set(['mysql', 'mysql2', 'snowflake']);

const MYSQL_LITERAL_ESCAPES: Record<string, string> = {
  '0': '\0',
  b: '\b',
  n: '\n',
  r: '\r',
  t: '\t',
  Z: '\x1a',
};

/**
 * Convert an enum/set value list as MySQL reports it (`COLUMN_TYPE`, with
 * backslash escapes) to the `dtxp` form NocoDB stores, where only `'` is
 * escaped (as `''`).
 */
export function mysqlEnumListToDtxp(list: string): string {
  return list.replace(
    /\\([\s\S])/g,
    (_, c: string) => MYSQL_LITERAL_ESCAPES[c] ?? c,
  );
}

/**
 * Validate a column precision/length value (`dtxp`) before it is interpolated
 * into DDL. Unlike the data type (`dt`, guarded by `KnexClient.sanitiseDataType`),
 * `dtxp` is not run through an allowlist anywhere in the column pipeline, so a
 * crafted value such as `1) CHECK(1=0` would otherwise inject a persistent
 * constraint — or, on SQLite, an arbitrary `;`-delimited statement — into the
 * live table schema.
 *
 * Accepts only the shapes NocoDB ever legitimately produces for `dtxp`:
 *   - numeric precision, optionally `precision,scale` — e.g. `255`, `10,2`
 *   - the `MAX` length sentinel for SQL Server large-value types — e.g.
 *     `nvarchar(MAX)`, stored verbatim as `dtxp: 'MAX'` for text columns (see
 *     `MssqlUi`). A bare keyword with no injection surface.
 *   - enum/set value lists of single-quoted SQL string literals (with `''`
 *     escaping) — e.g. `'a','b'`, built by `columns.service` for Single/MultiSelect
 *
 * Returns the validated value (trimmed; enum lists kept verbatim, with `\`
 * doubled for `clientType`s whose literals treat it as an escape) so it can be
 * interpolated as-is. Throws on anything else — mirroring `sanitiseDataType`.
 */
export function sanitiseDataTypePrecision(
  dtxp: string | number | null | undefined,
  clientType?: string,
): string {
  if (dtxp === null || dtxp === undefined) return '';

  const value = String(dtxp).trim();
  if (value === '') return '';

  // numeric precision, optionally precision,scale: `255` | `10,2`
  if (/^\d+(?:\s*,\s*\d+)?$/.test(value)) return value;

  // SQL Server large-value sentinel: `nvarchar(MAX)`, `varbinary(MAX)`, …
  // Normalise to upper-case `MAX` regardless of stored casing.
  if (/^max$/i.test(value)) return 'MAX';

  // enum/set value list: `'a','b',…` — each a quoted literal with `''` escaping.
  // SQLite has no enum/set type — a column never legitimately has this dtxp
  // shape there, and SqliteClient's callers interpolate the result outside any
  // enclosing quotes, so a value that merely looks like a quoted literal is
  // live SQL, not data.
  if (
    clientType !== 'sqlite3' &&
    /^'(?:[^']|'')*'(?:\s*,\s*'(?:[^']|'')*')*$/.test(value)
  ) {
    // Outside the literals there are only commas and spaces, so this only
    // touches literal content.
    return BACKSLASH_ESCAPE_CLIENTS.has(clientType)
      ? value.replace(/\\/g, '\\\\')
      : value;
  }

  throw new Error(`Invalid data type precision: ${dtxp}`);
}

export function sanitizeAndEscapeDots(alias: string, knex: XKnex) {
  const sanitizedAlias = sanitize(alias);
  // if alias does not contain any dot then return as it is
  if (!knex || !sanitizedAlias.includes('.')) return sanitizedAlias;
  // if alias contains dot then return knex.raw with escaped dot
  switch (knex?.clientType?.()) {
    case 'mysql':
    case 'mysql2':
      return knex.raw(
        knex.raw('??', sanitizedAlias).toQuery().replace(/`\.`/g, '.'),
      );
    case 'pg':
      return knex.raw(
        knex.raw('??', sanitizedAlias).toQuery().replace(/"\."/g, '.'),
      );
    default:
      return sanitizedAlias;
  }
}
