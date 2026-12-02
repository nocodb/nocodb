import fs from 'fs';
import path from 'path';
import { NcError } from '~/helpers/catchError';
import Noco from '~/Noco';
import { getToolDir, jdbcToXcConfig } from '~/utils/nc-config';

/**
 * Resolve a path to its real filesystem target.
 *
 * `path.resolve` only normalises the string, so aliases that the kernel
 * resolves elsewhere — `/proc/self/cwd/noco.db`, `/proc/self/root/<abs>`, any
 * symlink — compare unequal to the protected path while opening the very same
 * file. Canonicalise the deepest existing ancestor (the target itself need not
 * exist: creating a new SQLite file is legitimate) and re-append the rest.
 */
function canonicalize(rawPath: string): string {
  let current = path.resolve(rawPath);
  const tail: string[] = [];
  let hops = 0;

  for (;;) {
    try {
      return path.join(fs.realpathSync(current), ...tail);
    } catch {
      // realpathSync also fails on a *dangling* symlink, which still opens the
      // target once SQLite creates it — follow the link itself before giving up
      // on this component. Bounded so a self-referential link can't spin.
      const link = readLinkTarget(current);
      if (link && hops++ < MAX_LINK_HOPS) {
        current = link;
        continue;
      }
      const parent = path.dirname(current);
      // reached the root without finding anything that exists
      if (parent === current) return path.resolve(rawPath);
      tail.unshift(path.basename(current));
      current = parent;
    }
  }
}

const MAX_LINK_HOPS = 40;

function readLinkTarget(target: string): string | undefined {
  try {
    if (!fs.lstatSync(target).isSymbolicLink()) return undefined;
    return path.resolve(path.dirname(target), fs.readlinkSync(target));
  } catch {
    return undefined;
  }
}

type FileId = { dev: bigint; ino: bigint };

function fileId(target: string): FileId | undefined {
  try {
    const { dev, ino } = fs.statSync(target, { bigint: true });
    // Filesystems without inode numbers report 0, which would match anything.
    return ino === 0n ? undefined : { dev, ino };
  } catch {
    return undefined;
  }
}

const sameFile = (a?: FileId, b?: FileId) =>
  !!a && !!b && a.dev === b.dev && a.ino === b.ino;

/**
 * True if `resolved`, or a directory it lives under, is the same file as
 * `protectedPath`. Strings miss aliases on case-insensitive filesystems
 * (macOS, Windows), where realpath keeps the case it was given.
 */
function isOrIsUnder(resolved: string, protectedPath: string): boolean {
  const target = fileId(protectedPath);
  if (!target) return false;
  for (let current = resolved; ; current = path.dirname(current)) {
    if (sameFile(fileId(current), target)) return true;
    if (path.dirname(current) === current) return false;
  }
}

/**
 * True when two SQLite filenames open the same file. Stored paths may predate
 * canonicalisation (relative, or through a symlink).
 */
export function isSameSqliteFile(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  if (a.includes('\0') || b.includes('\0')) return false;
  const ca = canonicalize(a);
  const cb = canonicalize(b);
  return ca === cb || sameFile(fileId(ca), fileId(cb));
}

/** Filename a knex config opens, or undefined when it is not SQLite. */
function sqliteFilenameOf(config: unknown): unknown {
  const c = config as { client?: unknown; connection?: unknown } | undefined;
  if (!String(c?.client ?? '').includes('sqlite')) return undefined;
  return typeof c.connection === 'string'
    ? c.connection
    : (c.connection as { filename?: unknown } | undefined)?.filename;
}

/**
 * SQLite files NocoDB opens itself, wherever the env points them: the meta DB
 * (`NC_DB` / `NC_DB_JSON`, already loaded into `Noco.config`) and the data DB
 * (`NC_DATA_DB*`, `DATA_DATABASE_URL`). The data DB is parsed here
 * synchronously because this guard runs synchronously.
 */
function configuredInternalDbFilenames(): unknown[] {
  const names: unknown[] = [sqliteFilenameOf(Noco.config?.meta?.db)];
  try {
    const dataUrl = process.env.NC_DATA_DB;
    if (dataUrl) {
      const url = new URL(dataUrl);
      if (url.protocol.startsWith('sqlite3')) {
        names.push(
          url.searchParams.get('d') || url.searchParams.get('database'),
        );
      }
    }
    const dataJson =
      process.env.NC_DATA_DB_JSON ||
      (process.env.NC_DATA_DB_JSON_FILE
        ? fs.readFileSync(process.env.NC_DATA_DB_JSON_FILE, 'utf8')
        : undefined);
    if (dataJson) {
      names.push(sqliteFilenameOf(JSON.parse(dataJson)));
    }
  } catch {
    // Malformed data DB config fails when the connection opens.
  }
  try {
    const jdbcUrl = process.env.DATA_DATABASE_URL;
    if (jdbcUrl) {
      names.push(sqliteFilenameOf(jdbcToXcConfig(jdbcUrl)));
    }
  } catch {
    // Malformed URL fails when the connection opens.
  }
  return names;
}

/**
 * Reject SQLite filenames that point at NocoDB's own state (the meta and data
 * DBs, `noco.db`, `nc_data.db`, `nc_minimal_dbs/`). SQLite is not a supported
 * production database on cloud; self-host operators are trusted for everything
 * else.
 *
 * Returns the canonical path so what gets persisted is the file that will
 * actually be opened — a later re-validation of the stored config then reaches
 * the same verdict as this one.
 */
export function validateSqliteFilename(rawFilename: unknown): string {
  if (typeof rawFilename !== 'string' || rawFilename.length === 0) {
    NcError.badRequest('SQLite filename is required');
  }
  if ((rawFilename as string).includes('\0')) {
    NcError.badRequest('Invalid SQLite filename');
  }
  const resolved = canonicalize(rawFilename as string);
  const toolDir = canonicalize(getToolDir());

  const internalDbs = [
    path.join(toolDir, 'noco.db'),
    path.join(toolDir, 'nc_data.db'),
    ...configuredInternalDbFilenames()
      .filter(
        (name): name is string =>
          typeof name === 'string' &&
          name.length > 0 &&
          name !== ':memory:' &&
          !name.includes('\0'),
      )
      .map(canonicalize),
  ];
  if (
    internalDbs.includes(resolved) ||
    internalDbs.some((db) => sameFile(fileId(resolved), fileId(db)))
  ) {
    NcError.badRequest('Access to NocoDB internal database is not allowed');
  }
  const minimalDbs = path.join(toolDir, 'nc_minimal_dbs');
  if (
    resolved === minimalDbs ||
    resolved.startsWith(minimalDbs + path.sep) ||
    isOrIsUnder(resolved, minimalDbs)
  ) {
    NcError.badRequest('Access to NocoDB tenant databases is not allowed');
  }
  return resolved;
}

export function extractSqliteFilename(config: unknown): string | undefined {
  if (!config || typeof config !== 'object') return undefined;
  const c: any = config;
  return (
    c?.connection?.filename ?? c?.connection?.connection?.filename ?? undefined
  );
}

export function validateAndNormalizeSqliteConfig(
  config: unknown,
  _subType?: string,
): void {
  if (!config || typeof config !== 'object') return;
  const c: any = config;
  const conn = c?.connection;
  if (!conn || typeof conn !== 'object') return;
  // Not gated on client: knex opens SQLite under several client names, and
  // only SQLite reads `filename`.

  // Check both keys: Source.getConnectionConfig opens the outer one first.
  if (conn.filename != null) {
    conn.filename = validateSqliteFilename(conn.filename);
  }
  const inner = conn.connection;
  // knex opens a string connection as the filename, unchecked.
  if (
    inner != null &&
    typeof inner !== 'object' &&
    [c.client, conn.client, _subType].some((client) =>
      String(client ?? '').includes('sqlite'),
    )
  ) {
    NcError.badRequest('Invalid SQLite connection');
  }
  if (inner && typeof inner === 'object' && inner.filename != null) {
    inner.filename = validateSqliteFilename(inner.filename);
  }
}
