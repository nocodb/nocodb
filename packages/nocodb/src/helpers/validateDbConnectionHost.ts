import dns from 'dns/promises';
import { isIP } from 'net';
import { URL } from 'url';
import parseKnexConnection from 'knex/lib/knex-builder/internal/parse-connection';
import { isLakebaseHost, OperationSource } from 'nocodb-sdk';
import { NcError } from '~/helpers/catchError';
import {
  internalDbHostBlockedMessage,
  isSsrfProtectionEnabled,
} from '~/utils/ssrf';
import { isBlockedIp } from '~/helpers/dbSsrfLookup';
import {
  reportRefusedAddress,
  withoutSsrfSignals,
} from '~/helpers/ssrfSignals';
import { isCloud } from '~/utils';
import { getOwnDbConfigs } from '~/helpers/ownDbHosts';

/** SSL config keys that point at a server-side file rather than inline contents. */
const SSL_FILE_PATH_KEYS = [
  'caFilePath',
  'keyFilePath',
  'certFilePath',
] as const;

/**
 * True if the SSL config asks the server to read a certificate from a local
 * file path (vs. inline `ca`/`key`/`cert` contents).
 */
export function hasSslFilePath(ssl: unknown): boolean {
  if (!ssl || typeof ssl !== 'object') return false;
  const s = ssl as Record<string, unknown>;
  return SSL_FILE_PATH_KEYS.some((k) => !!s[k]);
}

/**
 * Reject user-supplied SSL file-path references where reading arbitrary
 * server files is an untrusted-input risk.
 *
 * Reading `ssl.{ca,key,cert}FilePath` turns the connection-test endpoint into
 * a file-existence oracle (a missing path fails differently/faster than an
 * existing one). On multi-tenant Cloud the caller is NOT the host operator, so
 * this is always blocked. Self-hosted allows it by default — the operator can
 * already read host files (accepted risk, commit a565978837) — and can opt in
 * to blocking it by setting `NC_DISABLE_DB_SSL_FILE_PATHS=true`.
 *
 * Runs before any filesystem access, so a blocked request never touches disk
 * (no timing/error signal to leak).
 */
export function validateDbConnectionSslPaths(ssl: unknown): void {
  // Cloud always enforces; env bypass is ignored (a tenant must not be able
  // to probe shared-host files).
  if (!isCloud && process.env.NC_DISABLE_DB_SSL_FILE_PATHS !== 'true') return;

  if (hasSslFilePath(ssl)) {
    NcError.badRequest(
      'SSL certificate file paths are not allowed; provide the certificate contents instead',
    );
  }
}

/** pg-connection-string reads these DSN params from disk when it builds the client. */
const DSN_SSL_FILE_PARAMS = ['sslrootcert', 'sslcert', 'sslkey'] as const;

/** Every connection-string shape knex and the drivers accept. */
function collectDsnStrings(config: unknown): string[] {
  const dsns: string[] = [];

  const visit = (node: unknown, depth: number) => {
    if (!node || depth > 3) return;
    if (typeof node === 'string') {
      dsns.push(node);
      return;
    }
    if (typeof node !== 'object') return;

    const n = node as Record<string, unknown>;
    if (typeof n.connectionString === 'string') dsns.push(n.connectionString);
    if (typeof n.uri === 'string') dsns.push(n.uri);
    if (n.connection) visit(n.connection, depth + 1);
  };

  visit((config as any)?.connection, 0);

  return dsns;
}

function parseDsn(dsn: string): URL | undefined {
  const trimmed = dsn.trim().replace(/^jdbc:/i, '');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return undefined;

  try {
    return new URL(trimmed);
  } catch {
    return undefined;
  }
}

// node-oracledb reads a wallet directory or a config-provider file before it
// dials; knex builds the connect string from `connectString` or host/database.
const ORACLE_FILE_PARAM = /wallet_location|my_wallet_directory/i;
const ORACLE_CONFIG_PROVIDER = /^\s*config-[a-z0-9]+:/i;
const ORACLE_FILE_FIELDS = ['configDir', 'walletLocation'] as const;

/**
 * The string knex's oracledb dialect dials when no `connectString` is set,
 * built from the top-level connection exactly as knex does, a missing host
 * included.
 */
function oracleKnexConnectString(
  n: Record<string, any>,
  depth: number,
): string | undefined {
  if (n.connectString) return;
  if (depth > 0 && (n.host === undefined || n.host === null)) return;
  return n.port
    ? `${n.host}:${n.port}/${n.database}`
    : `${n.host}/${n.database}`;
}

function hasOracleFilePath(config: unknown): boolean {
  if ((config as any)?.client !== 'oracledb') return false;

  const names = (value: unknown) =>
    typeof value === 'string' &&
    (ORACLE_FILE_PARAM.test(value) || ORACLE_CONFIG_PROVIDER.test(value));

  const visit = (node: unknown, depth: number): boolean => {
    if (!node || depth > 3) return false;
    if (typeof node === 'string') return names(node);
    if (typeof node !== 'object') return false;

    const n = node as Record<string, unknown>;
    return (
      ORACLE_FILE_FIELDS.some((k) => !!n[k]) ||
      ['connectString', 'connectionString', 'host', 'database'].some((k) =>
        names(n[k]),
      ) ||
      names(oracleKnexConnectString(n, depth)) ||
      visit(n.connection, depth + 1)
    );
  };

  return visit((config as any)?.connection, 0);
}

// snowflake-sdk reads a key-pair file, an easy-logging config and a token cache.
const SNOWFLAKE_FILE_FIELDS = [
  'privateKeyPath',
  'clientConfigFile',
  'credentialCacheDir',
] as const;

function hasSnowflakeFilePath(config: unknown): boolean {
  if ((config as any)?.client !== 'snowflake') return false;
  const connection = (config as any)?.connection;
  return [connection, connection?.connection].some(
    (n) =>
      !!n && typeof n === 'object' && SNOWFLAKE_FILE_FIELDS.some((k) => !!n[k]),
  );
}

/** True if a connection names a certificate, key or wallet file for the driver to read. */
export function hasDsnSslFilePath(config: unknown): boolean {
  return (
    hasOracleFilePath(config) ||
    hasSnowflakeFilePath(config) ||
    collectDsnStrings(config).some((dsn) => {
      const url = parseDsn(dsn);
      return (
        !!url && DSN_SSL_FILE_PARAMS.some((p) => !!url.searchParams.get(p))
      );
    })
  );
}

/** {@link validateDbConnectionSslPaths} for the certificate params of a DSN. */
export function validateDbConnectionDsnSslPaths(config: unknown): void {
  if (!isCloud && process.env.NC_DISABLE_DB_SSL_FILE_PATHS !== 'true') return;

  if (hasDsnSslFilePath(config)) {
    NcError.badRequest(
      'SSL certificate file paths are not allowed; provide the certificate contents instead',
    );
  }
}

interface DbConnectionTargets {
  hosts: string[];
  sockets: string[];
  invalid: boolean;
}

// Clients whose string connection knex parses into settings, query params included.
const PARSED_DSN_CLIENTS = new Set(['oracledb', 'snowflake', 'databricks']);

// Snowflake's own account/region check (snowflake-sdk `isCorrectSubdomain`).
const SNOWFLAKE_SUBDOMAIN = /^\w+([.-]\w+)*$/;

/**
 * Every network target the selected client may dial, from whatever shape the
 * config uses. Unknown clients get the generic fields, so a superset is checked.
 */
function collectDbConnectionTargets(config: unknown): DbConnectionTargets {
  const targets: DbConnectionTargets = {
    hosts: [],
    sockets: [],
    invalid: false,
  };
  const client = (config as any)?.client;

  const addHost = (value: unknown) => {
    if (typeof value !== 'string') return;
    const v = value.trim();
    if (!v) return;
    if (v.startsWith('/')) targets.sockets.push(v);
    else if (!targets.hosts.includes(v)) targets.hosts.push(v);
  };

  const addSocket = (value: unknown) => {
    if (typeof value === 'string' && value.trim())
      targets.sockets.push(value.trim());
  };

  const addUrlHost = (value: unknown) => {
    if (typeof value !== 'string' || !value.trim()) return;
    const url = parseDsn(value);
    if (url) addHost(url.hostname.replace(/^\[|\]$/g, ''));
    else targets.invalid = true;
  };

  // pg-connection-string copies every query param onto the config (the last
  // of a repeated one wins) and fills `host` from the URL only when no `host`
  // param is set; pg ignores `hostaddr`. Other drivers may read either, so
  // every candidate is checked. mysql/mssql take `socketPath`/`server` the
  // same way. No host means the driver default.
  const addDsn = (dsn: string) => {
    const trimmed = dsn.trim();
    if (trimmed.startsWith('/')) return addSocket(trimmed);

    // pg-connection-string still parses what URL rejects (an empty host, no
    // scheme) and dials its `host` param, so fail closed.
    const url = parseDsn(trimmed);
    if (!url) {
      targets.invalid = true;
      return;
    }
    if (url.protocol === 'socket:') return addSocket(url.pathname || trimmed);

    const params = url.searchParams;
    let hostname = url.hostname.replace(/^\[|\]$/g, '');
    try {
      hostname = decodeURIComponent(hostname);
    } catch {
      targets.invalid = true;
    }
    for (const key of ['host', 'hostaddr', 'server']) {
      for (const value of params.getAll(key)) addHost(value);
    }
    addHost(hostname || 'localhost');
    for (const value of params.getAll('socketPath')) addSocket(value);
  };

  // EZConnect (`[tcp[s]://]host[:port][/service][?https_proxy=…]`, comma lists)
  // or a connect descriptor with one `(HOST=…)` per address.
  const addOracleConnectString = (value: unknown) => {
    if (typeof value !== 'string' || !value.trim()) return;
    const s = value.trim();

    if (s.includes('(')) {
      for (const m of s.matchAll(
        /\(\s*(?:HOST|HTTPS_PROXY)\s*=\s*([^)\s]+)\s*\)/gi,
      )) {
        addHost(m[1]);
      }
      return;
    }

    const rest = s.replace(/^[a-z]+:\/\//i, '').replace(/^\/\//, '');
    const [hostList, query] = rest.split('?', 2);
    for (const entry of hostList.split('/')[0].split(',')) {
      const e = entry.trim();
      // An unbracketed IPv6 literal carries no port.
      if (isIP(e)) {
        addHost(e);
        continue;
      }
      const m = e.match(/^\[([^\]]+)\]|^([^:]+)/);
      addHost(m?.[1] ?? m?.[2]);
    }
    if (query) addHost(new URLSearchParams(query).get('https_proxy'));
  };

  const visit = (node: unknown, depth: number) => {
    if (!node || depth > 3) return;
    if (typeof node === 'string') {
      addDsn(node);
      if (PARSED_DSN_CLIENTS.has(client)) {
        visit(parseKnexConnection(node).connection, depth + 1);
      }
      return;
    }
    if (typeof node !== 'object') return;

    const n = node as Record<string, any>;

    if (client === 'oracledb') {
      addOracleConnectString(n.connectString);
      addOracleConnectString(n.host);
      addOracleConnectString(oracleKnexConnectString(n, depth));
    } else {
      addHost(n.host);
    }
    addHost(n.server);
    addHost(n.options?.server);
    addSocket(n.socketPath);
    if (typeof n.connectionString === 'string') addDsn(n.connectionString);
    if (typeof n.uri === 'string') addDsn(n.uri);

    if (client === 'snowflake') {
      // Without host/accessUrl the SDK dials `<account>.snowflakecomputing.*`.
      for (const key of ['account', 'region']) {
        if (
          n[key] != null &&
          (typeof n[key] !== 'string' || !SNOWFLAKE_SUBDOMAIN.test(n[key]))
        ) {
          targets.invalid = true;
        }
      }
      addUrlHost(n.accessUrl);
      addHost(n.proxyHost);
      addUrlHost(n.oauthTokenRequestUrl);
      addUrlHost(n.oauthAuthorizationUrl);
      // An Okta URL as authenticator: the SDK posts the credentials there.
      if (
        typeof n.authenticator === 'string' &&
        /^\s*https:\/\//i.test(n.authenticator)
      ) {
        addUrlHost(n.authenticator);
      }
    }
    if (client === 'databricks') addHost(n.proxy?.host);

    if (n.connection) visit(n.connection, depth + 1);
  };

  visit((config as any)?.connection, 0);

  return targets;
}

/**
 * Pull the target hosts out of a connection config, whichever shape it arrives
 * in: `{ connection: { host } }`, a string DSN, a `connectionString`/`uri`, a
 * nested `{ connection: { connection: … } }`, and the client-specific fields
 * (mssql `server`, oracle `connectString`, snowflake/databricks hosts).
 */
export function extractDbConnectionHosts(config: unknown): string[] {
  return collectDbConnectionTargets(config).hosts;
}

// Connection fields that choose where a client connects.
const DB_TARGET_PATHS = [
  'host',
  'hostaddr',
  'port',
  'server',
  'options.server',
  'options.instanceName',
  'socketPath',
  'connectString',
  'connectionString',
  'uri',
  'account',
  'region',
  'accessUrl',
  'oauthTokenRequestUrl',
  'oauthAuthorizationUrl',
  'authenticator',
  'proxyHost',
  'proxyPort',
  'proxy.host',
  'proxy.port',
  // Local files the driver reads before it dials.
  'walletLocation',
  'configDir',
  ...SNOWFLAKE_FILE_FIELDS,
  'ssl.caFilePath',
  'ssl.keyFilePath',
  'ssl.certFilePath',
];

/** The target fields a config sets, flattened to comparable strings. */
export function dbTargetFields(config: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  // knex appends oracle's database to the connect string, parameters included.
  const paths =
    (config as any)?.client === 'oracledb'
      ? [...DB_TARGET_PATHS, 'database']
      : DB_TARGET_PATHS;

  const visit = (node: unknown, prefix: string, depth: number) => {
    if (node === undefined || node === null || node === '' || depth > 3) return;
    if (typeof node !== 'object') {
      fields[`${prefix}(dsn)`] = String(node);
      return;
    }

    for (const path of paths) {
      const value = path.split('.').reduce<any>((obj, key) => obj?.[key], node);
      if (value === undefined || value === null || value === '') continue;
      fields[prefix + path] =
        typeof value === 'object' ? JSON.stringify(value) : String(value);
    }
    visit((node as any).connection, `${prefix}connection.`, depth + 1);
  };

  visit((config as any)?.connection, '', 0);

  return fields;
}

/** True when `incoming` would connect somewhere other than `stored`. */
export function hasDbTargetChanged(
  stored: unknown,
  incoming: unknown,
): boolean {
  const client = (incoming as any)?.client ?? (stored as any)?.client;
  if (client !== (stored as any)?.client) return true;

  const before = dbTargetFields(stored);
  const after = dbTargetFields(incoming);
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].some(
    (key) => before[key] !== after[key],
  );
}

/**
 * {@link validateDbConnectionTargets} for an update: an unchanged target is not
 * re-checked, so a rename or flag toggle still saves when the stored host no
 * longer passes (e.g. legacy source configs that are never dialed).
 */
export async function validateChangedDbConnectionTargets(
  incoming: unknown,
  stored: unknown,
  { savedByCaller = false } = {},
): Promise<void> {
  if (stored && !hasDbTargetChanged(stored, incoming)) {
    // Neon's endpoint option and password prefix aren't target fields.
    await validateNotOwnDb(incoming);
    return;
  }
  await validateDbConnectionTargets(
    incoming,
    savedByCaller ? undefined : stored,
  );
}

function normalizeDbHost(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
}

/** `ep-foo-123` for `ep-foo-123[-pooler].<region>.aws.neon.tech`. */
function neonEndpointId(host: string): string | undefined {
  const h = normalizeDbHost(host);
  if (!/\.neon\.(tech|build)$/.test(h)) return;
  return h.split('.')[0].replace(/-pooler$/, '');
}

// Neon routes by `endpoint=<id>` (or its `project=` alias) in `options` or a
// password prefix, whatever the host, so a user host can't pick the endpoint.
const NEON_ENDPOINT_OPTION = /(endpoint|project)\s*(=|%3d)/i;
const NEON_ENDPOINT_PASSWORD = /^\s*(endpoint|project)\s*=/i;

/**
 * TLS server names a config sets, checked as hosts. pg keeps a user
 * `ssl.servername` when the host is an IP, and Neon routes by SNI, so the name
 * picks the endpoint.
 */
function collectTlsServernames(config: unknown): {
  names: string[];
  invalid: boolean;
} {
  const result = { names: [] as string[], invalid: false };

  const visit = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object' || depth > 3) return;
    const n = node as Record<string, any>;
    const servername = n.ssl?.servername;
    if (servername !== undefined && servername !== null && servername !== '') {
      if (typeof servername === 'string') result.names.push(servername);
      else result.invalid = true;
    }
    visit(n.connection, depth + 1);
  };

  visit((config as any)?.connection, 0);
  return result;
}

/** True when a config sets `hostaddr`, as a field or a DSN param. */
function hasHostaddr(config: unknown): boolean {
  const visit = (node: unknown, depth: number): boolean => {
    if (!node || depth > 3) return false;
    if (typeof node === 'string') {
      return !!parseDsn(node)?.searchParams.has('hostaddr');
    }
    if (typeof node !== 'object') return false;
    const n = node as Record<string, any>;
    return (
      (n.hostaddr !== undefined && n.hostaddr !== null && n.hostaddr !== '') ||
      (typeof n.connectionString === 'string' &&
        visit(n.connectionString, depth)) ||
      (typeof n.uri === 'string' && visit(n.uri, depth)) ||
      visit(n.connection, depth + 1)
    );
  };
  return visit((config as any)?.connection, 0);
}

function hasNeonEndpointOption(config: unknown): boolean {
  const flagged = (options: unknown, password: unknown) =>
    (typeof options === 'string' && NEON_ENDPOINT_OPTION.test(options)) ||
    (typeof password === 'string' && NEON_ENDPOINT_PASSWORD.test(password));

  const visitDsn = (dsn: string): boolean => {
    const url = parseDsn(dsn);
    if (url) {
      let password = url.password;
      try {
        password = decodeURIComponent(password);
      } catch {
        // Keep the raw value.
      }
      if (flagged(url.searchParams.get('options'), password)) return true;
    }
    try {
      const parsed = parseKnexConnection(dsn).connection as any;
      return !!parsed && flagged(parsed.options, parsed.password);
    } catch {
      return NEON_ENDPOINT_OPTION.test(dsn);
    }
  };

  const visit = (node: unknown, depth: number): boolean => {
    if (!node || depth > 3) return false;
    if (typeof node === 'string') return visitDsn(node);
    if (typeof node !== 'object') return false;
    const n = node as Record<string, any>;
    return (
      flagged(n.options, n.password) ||
      (typeof n.connectionString === 'string' &&
        visitDsn(n.connectionString)) ||
      (typeof n.uri === 'string' && visitDsn(n.uri)) ||
      visit(n.connection, depth + 1)
    );
  };

  return visit((config as any)?.connection, 0);
}

/**
 * Cloud only: reject connections to NocoDB's own databases (meta, data,
 * satellites, tenant db servers) by host or Neon endpoint id, and any Neon
 * `endpoint=` override. Not bypassed by the SSRF env switches.
 */
export async function validateNotOwnDb(config: unknown): Promise<void> {
  if (!isCloud) return;

  if (hasNeonEndpointOption(config) || hasHostaddr(config)) {
    NcError.badRequest(internalDbHostBlockedMessage());
  }

  const servernames = collectTlsServernames(config);
  if (servernames.invalid) {
    NcError.badRequest(internalDbHostBlockedMessage());
  }

  if (
    await isOwnDbHost([
      ...extractDbConnectionHosts(config),
      ...servernames.names,
    ])
  ) {
    NcError.badRequest(internalDbHostBlockedMessage());
  }
}

/** `ep-x-pooler.…`, `ep-x-ro.…` and `ep-x-ro-pooler.…` reach the same Lakebase endpoint as `ep-x.…`. */
const lakebaseEndpointKey = (host: string) =>
  isLakebaseHost(host)
    ? host.replace(/^(ep-[a-z0-9-]+?)(?:-ro)?(?:-pooler)?\./, '$1.')
    : undefined;

/** True when any host is one of NocoDB's own databases, by name, Neon endpoint id or Lakebase endpoint. */
export async function isOwnDbHost(hosts: unknown[]): Promise<boolean> {
  const userHosts = hosts
    .flatMap((h) => (typeof h === 'string' ? h.split(',') : []))
    .map(normalizeDbHost)
    .filter(Boolean);
  if (!userHosts.length) return false;

  const ownHosts = new Set<string>();
  const ownEndpoints = new Set<string>();
  const ownLakebaseEndpoints = new Set<string>();
  for (const own of await getOwnDbConfigs()) {
    if (!own) continue;
    for (const entry of extractDbConnectionHosts(own).flatMap((h) =>
      h.split(','),
    )) {
      const host = normalizeDbHost(entry);
      if (!host || host === 'localhost') continue;
      ownHosts.add(host);
      const endpoint = neonEndpointId(host);
      if (endpoint) ownEndpoints.add(endpoint);
      const lakebase = lakebaseEndpointKey(host);
      if (lakebase) ownLakebaseEndpoints.add(lakebase);
    }
  }

  return userHosts.some((host) => {
    const endpoint = neonEndpointId(host);
    const lakebase = lakebaseEndpointKey(host);
    return (
      ownHosts.has(host) ||
      (!!endpoint && ownEndpoints.has(endpoint)) ||
      (!!lakebase && ownLakebaseEndpoints.has(lakebase))
    );
  });
}

// Last addresses seen per own host, kept when a later lookup fails.
const ownHostAddresses = new Map<string, string[]>();
const ownHostWarnedAt = new Map<string, number>();
const OWN_HOST_WARN_INTERVAL_MS = 10 * 60_000;
// Bounds the first load, which connections wait on.
const OWN_HOST_LOOKUP_TIMEOUT_MS = 5_000;

function lookupOwnHost(host: string) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('lookup timed out')),
      OWN_HOST_LOOKUP_TIMEOUT_MS,
    );
  });
  return Promise.race([dns.lookup(host, { all: true }), timeout]).finally(() =>
    clearTimeout(timer),
  );
}

const SHARED_IP_HOST = /\.clickhouse\.cloud$/i;

/**
 * Addresses NocoDB's own database hosts resolve to, for the connect-time check.
 * Neon, ClickHouse Cloud and Lakebase addresses are shared with other customers, so they
 * are left out; the host name, endpoint and TLS server name checks cover those.
 * Throws when no host resolves and none has a known address, so the caller
 * keeps its last set.
 */
export async function resolveOwnDbAddresses(): Promise<string[]> {
  const hosts = new Set<string>();
  for (const own of await getOwnDbConfigs({ skipUnreadable: true })) {
    if (!own) continue;
    for (const entry of extractDbConnectionHosts(own).flatMap((h) =>
      h.split(','),
    )) {
      const host = normalizeDbHost(entry);
      if (
        !host ||
        host === 'localhost' ||
        neonEndpointId(host) ||
        SHARED_IP_HOST.test(host) ||
        isLakebaseHost(host)
      ) {
        continue;
      }
      hosts.add(host);
    }
  }
  for (const host of ownHostAddresses.keys()) {
    if (!hosts.has(host)) ownHostAddresses.delete(host);
  }
  if (!hosts.size) return [];

  await Promise.all(
    [...hosts].map(async (host) => {
      try {
        const records = await lookupOwnHost(host);
        ownHostAddresses.set(
          host,
          records.map((r) => r.address),
        );
      } catch (e) {
        warnOwnHostLookup(host, e);
      }
    }),
  );

  // A host that never resolved is skipped, not failed closed: a stale
  // nc_db_servers hostname must not take down every customer connection.
  const known = [...hosts].filter((host) => ownHostAddresses.has(host));
  if (!known.length) throw new Error('no NocoDB database host resolves');
  return known.flatMap((host) => ownHostAddresses.get(host)!);
}

function warnOwnHostLookup(host: string, e: unknown): void {
  const now = Date.now();
  if (now - (ownHostWarnedAt.get(host) ?? 0) < OWN_HOST_WARN_INTERVAL_MS) {
    return;
  }
  ownHostWarnedAt.set(host, now);
  console.warn(`[ssrf] own database host ${host} not resolved: ${e}`);
}

// The clients SqlClientFactory (CE + EE) connects with; knex accepts more
// names (e.g. pgnative, which loads libpq and bypasses the connect-time hook).
const SUPPORTED_DB_CLIENTS = new Set([
  'mysql',
  'mysql2',
  'pg',
  'sqlite3',
  'mssql',
  'oracledb',
  'snowflake',
  'databricks',
]);

/** Reject a `client` the product does not support; an absent one is left alone. */
export function validateDbClient(config: unknown): void {
  const client = (config as any)?.client;
  if (client === undefined || client === null) return;
  if (typeof client !== 'string' || !SUPPORTED_DB_CLIENTS.has(client)) {
    NcError.badRequest('Unsupported database client');
  }
}

// knex splices oracle's port into the connect string unparsed.
function validateOraclePort(config: unknown): void {
  if ((config as any)?.client !== 'oracledb') return;
  const connection = (config as any)?.connection;
  for (const n of [connection, connection?.connection]) {
    const port = n && typeof n === 'object' ? n.port : undefined;
    if (port === undefined || port === null || port === '') continue;
    if (!/^\d{1,5}$/.test(String(port).trim())) {
      NcError.badRequest('Invalid database connection configuration');
    }
  }
}

/**
 * Pre-flight for every external-DB write and connection test: reject
 * unsupported clients, internal hosts in every field the driver dials, unix
 * sockets, and (by policy) DSN certificate files. sqlite is left to the
 * filename guard. Hosts already in `stored`, which somebody else saved, are
 * checked but not held against the current user. Their own are: its DNS can have
 * been pointed elsewhere since.
 */
export async function validateDbConnectionTargets(
  config: unknown,
  stored?: unknown,
): Promise<void> {
  validateDbClient(config);
  validateDbConnectionDsnSslPaths(config);
  validateOraclePort(config);
  const connection = (config as any)?.connection;
  validateDbConnectionSslPaths(connection?.ssl);
  validateDbConnectionSslPaths(connection?.connection?.ssl);
  await validateNotOwnDb(config);

  if (!isSsrfProtectionEnabled({ source: OperationSource.EXTERNAL_DBS }))
    return;

  const client = (config as any)?.client;
  if (typeof client === 'string' && client.includes('sqlite')) return;

  const targets = collectDbConnectionTargets(config);

  if (targets.invalid) {
    NcError.badRequest('Invalid database connection configuration');
  }
  if (targets.sockets.length) {
    NcError.badRequest(internalDbHostBlockedMessage());
  }
  const storedHosts = new Set(stored ? extractDbConnectionHosts(stored) : []);
  for (const host of targets.hosts) {
    if (storedHosts.has(host)) {
      await withoutSsrfSignals(() => validateDbConnectionHost(host));
    } else {
      await validateDbConnectionHost(host);
    }
  }
}

/**
 * Reject database hosts that resolve to non-routable ranges (private,
 * loopback, link-local incl. cloud-metadata 169.254.0.0/16, unique-local,
 * reserved). Handles IPv4-mapped IPv6 (`::ffff:a.b.c.d`) and unbracketed
 * IPv6 literals like `::1`.
 *
 * Set `NC_ALLOW_LOCAL_EXTERNAL_DBS=true` (or `NC_DISABLE_SSRF_PROTECTION=true`)
 * to trust the operator and bypass the check — used by deployments that
 * intentionally connect to localhost or private-network databases.
 */
export async function validateDbConnectionHost(host: unknown): Promise<void> {
  if (!isSsrfProtectionEnabled({ source: OperationSource.EXTERNAL_DBS }))
    return;
  if (typeof host !== 'string' || host.length === 0) return;

  // pg/mysql accept a comma-separated failover list and connect to each host in
  // turn, so validate every entry. A combined `"127.0.0.1,10.0.0.1"` is not an
  // IP and doesn't resolve, so it would otherwise fail open at the `dns.lookup`
  // catch below — letting one private target hide inside the list.
  const hostList = host
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);
  if (hostList.length === 0) return;
  if (hostList.length > 1) {
    for (const h of hostList) await validateDbConnectionHost(h);
    return;
  }

  const trimmed = hostList[0];
  if (
    trimmed.startsWith('/') ||
    trimmed === '0.0.0.0' ||
    trimmed === '::' ||
    /^localhost$/i.test(trimmed)
  ) {
    // A socket path names no address.
    if (!trimmed.startsWith('/')) reportRefusedAddress(trimmed.toLowerCase());
    NcError.badRequest(internalDbHostBlockedMessage());
  }

  // Save-time fail-fast for better UX. The authoritative, TOCTOU-free check runs
  // at connect-time via the validating lookup wired into the knex stream factory
  // (see dbSsrfLookup.ts + CustomKnex.ts) — that resolution is the one the driver
  // actually connects to, so a short-TTL DNS flip can't slip past it. The range
  // check itself is shared via isBlockedIp so both paths stay in sync.
  let resolvedIps: string[] = [];
  if (isIP(trimmed)) {
    resolvedIps = [trimmed];
  } else {
    try {
      const records = await dns.lookup(trimmed, { all: true });
      resolvedIps = records.map((r) => r.address);
    } catch {
      // Fail closed: a name that resolves only later would skip this check.
      NcError.badRequest('Unable to resolve the database host');
    }
  }

  for (const addr of resolvedIps) {
    if (isBlockedIp(addr)) {
      reportRefusedAddress(addr, trimmed);
      NcError.badRequest(internalDbHostBlockedMessage());
    }
  }
}
