import dns from 'dns';
import * as net from 'net';
import ipaddr from 'ipaddr.js';
import parseKnexConnection from 'knex/lib/knex-builder/internal/parse-connection';
import type { LookupAddress } from 'dns';

/**
 * SSRF protection for outbound database connections.
 *
 * Validates the resolved IP of an external DB host AT CONNECT TIME, inside the
 * driver's socket setup, rather than only at save time. This closes the TOCTOU
 * window where a short-TTL DNS record could pass a pre-flight check and then
 * flip to a private/internal address before the driver actually connects.
 *
 * Wired in via knex's per-driver `connection.stream` factory (pg + mysql/mysql2),
 * tedious's `options.connector` (mssql), and `connection.ssrfLookup` for the
 * oracledb / snowflake / databricks dialects in nc-knex-dialects, which call it
 * before every connect — see {@link applyDbSsrfProtection}. The socket hooks
 * never rewrite `host`, so the driver's TLS servername / certificate
 * verification is unaffected.
 *
 * NOTE: keep this file free of app-internal imports — it is copied verbatim into
 * packages/nc-sql-executor (a separate deployable that cannot import from
 * nocodb). Any change here must be mirrored there.
 */

// ipaddr.js range() values treated as non-routable / internal.
const BLOCKED_RANGES = new Set<string>([
  'private',
  'loopback',
  'linkLocal', // incl. 169.254.0.0/16 cloud-metadata
  'uniqueLocal',
  'reserved',
  'unspecified',
  'broadcast',
  'carrierGradeNat',
  // IPv6 transition prefixes with no cleanly-decodable embedded IPv4 here —
  // never a legitimate external DB host, so block the prefix wholesale.
  'teredo', // RFC 4380, 2001::/32
  'rfc6145', // ::ffff:0:0:0/96 (stateless IP/ICMP translation)
]);

// RFC 8215 local-use NAT64. ipaddr.js reports it as plain `unicast`, and RFC 6052
// puts the embedded IPv4 at a different offset for every prefix length ≥ /48, so
// block the /48 outright rather than guessing which one is in use.
export const NAT64_LOCAL_USE = ipaddr.parseCIDR('64:ff9b:1::/48') as [
  ipaddr.IPv6,
  number,
];

// Deprecated site-local IPv6, which ipaddr.js also reports as `unicast`.
const SITE_LOCAL = ipaddr.parseCIDR('fec0::/10') as [ipaddr.IPv6, number];

// Parsed at load, so a bad entry stops the boot instead of being skipped.
const parseCidrs = (name: string) =>
  (process.env[name] ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      try {
        // ipaddr.js would read `10.1/16` as 10.0.0.1/16.
        if (net.isIP(entry.split('/')[0])) return ipaddr.parseCIDR(entry);
      } catch {
        // reported below
      }
      throw new Error(`${name}: invalid CIDR "${entry}"`);
    });

// Extra ranges to block, e.g. an internal network on public address space.
const EXTRA_BLOCKED_CIDRS = parseCidrs('NC_SSRF_BLOCKED_CIDRS');

// Cloud's prod VPC: public address space, so the range checks miss it.
const CLOUD_BLOCKED_CIDRS = ['172.33.0.0/16'].map((cidr) =>
  ipaddr.parseCIDR(cidr),
);

let blockedCidrs = EXTRA_BLOCKED_CIDRS;

/** Cloud blocks its VPC on top of `NC_SSRF_BLOCKED_CIDRS`. */
export function setSsrfCloudDefaults(isCloud: boolean): void {
  blockedCidrs = isCloud
    ? [...CLOUD_BLOCKED_CIDRS, ...EXTRA_BLOCKED_CIDRS]
    : EXTRA_BLOCKED_CIDRS;
}

// Private ranges a self-hosted install may reach.
const ALLOWED_CIDRS = parseCidrs('NC_SSRF_ALLOWED_CIDRS');

// Off until the app reports a self-hosted edition, so cloud ignores the list.
let allowlistEnabled = false;

export function setSsrfAllowlistEnabled(enabled: boolean): void {
  allowlistEnabled = enabled;
}

export function isSsrfAllowlistActive(): boolean {
  return allowlistEnabled && ALLOWED_CIDRS.length > 0;
}

// Metadata endpoints outside link-local ranges. Only the exact address:
// 100.64.0.0/10 also carries Tailscale and other private overlays.
export const METADATA_IPS: ReadonlySet<string> = new Set(
  [
    'fd00:ec2::254', // AWS, IPv6
    'fd00:ec2::23', // AWS EKS pod credentials, IPv6
    'fd20:ce::254', // Google Cloud, IPv6
    '100.100.100.200', // Alibaba Cloud
    '168.63.129.16', // Azure
  ].map((ip) => ipaddr.parse(ip).toNormalizedString()),
);

/**
 * Normalise IPv6 forms that embed an IPv4 so the IPv4 blocklist catches an
 * internal target wrapped in an IPv6 transition encoding (CWE-918).
 */
export function normaliseEmbeddedIpv4(parsed: ipaddr.IPv4 | ipaddr.IPv6) {
  if (parsed.kind() !== 'ipv6') return parsed;

  const v6 = parsed as ipaddr.IPv6;
  if (v6.isIPv4MappedAddress()) {
    return v6.toIPv4Address(); // ::ffff:a.b.c.d
  }
  const b = v6.toByteArray();
  if (v6.range() === '6to4') {
    // 2002:WWXX:YYZZ::/16 — embedded IPv4 in bytes 2..5 (RFC 3056).
    return new ipaddr.IPv4([b[2], b[3], b[4], b[5]]);
  }
  if (v6.range() === 'rfc6052') {
    // NAT64 well-known prefix 64:ff9b::/96 — embedded IPv4 in bytes 12..15.
    return new ipaddr.IPv4([b[12], b[13], b[14], b[15]]);
  }
  // RFC 4291 IPv4-compatible ::a.b.c.d. ipaddr.js only reports `ipv4Mapped` for
  // the spellings it rewrites to ::ffff:; `0::127.0.0.1` stays `unicast`.
  // `::` and `::1` are addresses of their own, not 0.0.0.0 and 0.0.0.1.
  const isPlainIpv6 = ['unspecified', 'loopback'].includes(v6.range());
  if (!isPlainIpv6 && b.slice(0, 12).every((byte) => byte === 0)) {
    return new ipaddr.IPv4([b[12], b[13], b[14], b[15]]);
  }
  return v6;
}

/** True if an address is in the blocked CIDRs, also when wrapped in IPv6. */
export function isExtraBlockedIp(addr: string): boolean {
  if (!ipaddr.isValid(addr)) return false;
  const parsed = ipaddr.parse(addr);
  return [parsed, normaliseEmbeddedIpv4(parsed)].some((ip) =>
    inCidrs(ip, blockedCidrs),
  );
}

// subnetMatch skips ranges of the other IP version; `match` throws on them.
function inCidrs(
  ip: ipaddr.IPv4 | ipaddr.IPv6,
  cidrs: ReturnType<typeof parseCidrs>,
): boolean {
  return ipaddr.subnetMatch(ip, { match: cidrs }, 'none') === 'match';
}

/** Never reachable, whatever is allowed. Also when wrapped in IPv6. */
export function isLinkLocalOrMetadataIp(addr: string): boolean {
  if (!ipaddr.isValid(addr)) return net.isIP(addr) !== 0;
  const raw = ipaddr.parse(addr);
  // These can wrap an IPv4 address that can't be read back reliably.
  if (raw.range() === 'teredo' || raw.range() === 'rfc6145') return true;
  if (
    raw.kind() === 'ipv6' &&
    [NAT64_LOCAL_USE, SITE_LOCAL].some((cidr) =>
      (raw as ipaddr.IPv6).match(cidr),
    )
  )
    return true;
  const parsed = normaliseEmbeddedIpv4(raw);
  return (
    parsed.range() === 'linkLocal' ||
    METADATA_IPS.has(parsed.toNormalizedString())
  );
}

// Told when a connection is refused for aiming at a metadata or link-local address.
let metadataAddressReporter: ((addr: string) => void) | undefined;

export function setMetadataAddressReporter(
  reporter: ((addr: string) => void) | undefined,
): void {
  metadataAddressReporter = reporter;
}

/** {@link isLinkLocalOrMetadataIp} for a refusal: a hit is also reported. */
export function refusesMetadataIp(addr: string): boolean {
  const hit = isLinkLocalOrMetadataIp(addr);
  if (hit) metadataAddressReporter?.(addr);
  return hit;
}

/** True if `NC_SSRF_ALLOWED_CIDRS` opens an address. A blocked range wins. */
export function isAllowlistedIp(addr: string): boolean {
  return (
    isSsrfAllowlistActive() &&
    ipaddr.isValid(addr) &&
    !isLinkLocalOrMetadataIp(addr) &&
    !isExtraBlockedIp(addr) &&
    inCidrs(normaliseEmbeddedIpv4(ipaddr.parse(addr)), ALLOWED_CIDRS)
  );
}

/** True if a string IP resolves into a blocked (internal / non-routable) range. */
export function isBlockedIp(addr: string): boolean {
  if (!ipaddr.isValid(addr)) {
    // Node accepts IPv6 spellings ipaddr.js rejects (dotted-quad tails behind a
    // multi-group prefix, on ipaddr.js < 2.2). Returning false would mean
    // allowing, and a routable host always parses — so fail closed.
    return net.isIP(addr) !== 0;
  }
  if (refusesMetadataIp(addr) || isExtraBlockedIp(addr)) return true;
  if (isAllowlistedIp(addr)) return false;

  const parsed = ipaddr.parse(addr);
  return (
    BLOCKED_RANGES.has(parsed.range()) ||
    BLOCKED_RANGES.has(normaliseEmbeddedIpv4(parsed).range())
  );
}

function blockedError(): NodeJS.ErrnoException {
  return Object.assign(
    new Error('Connection to internal hosts is not allowed'),
    {
      code: 'EACCES',
    },
  );
}

// Cloud only: resolved addresses of NocoDB's own databases, refreshed on a TTL.
// A user target that resolves to one of them is refused.
const OWN_ADDRESS_TTL_MS = 60_000;
let ownAddressResolver: (() => Promise<string[]>) | undefined;
let ownAddresses = new Set<string>();
let ownAddressesAt = 0;
let ownAddressRefresh: Promise<void> | undefined;

/** Set the resolver for NocoDB's own database addresses; undefined turns the check off. */
export function setOwnDbAddressResolver(
  resolver: (() => Promise<string[]>) | undefined,
): void {
  ownAddressResolver = resolver;
  ownAddresses = new Set();
  ownAddressesAt = 0;
  if (resolver) void currentOwnAddresses().catch(() => undefined);
}

function normaliseAddress(addr: string): string {
  if (!ipaddr.isValid(addr)) return addr.toLowerCase();
  return normaliseEmbeddedIpv4(ipaddr.parse(addr)).toNormalizedString();
}

function refreshOwnAddresses(): Promise<void> {
  const refresh = (async () => {
    try {
      ownAddresses = new Set(
        (await ownAddressResolver!()).map(normaliseAddress),
      );
      ownAddressesAt = Date.now();
    } catch (e) {
      // Keep the last known set; before any success, callers fail closed.
      console.warn(`[ssrf] own database addresses not refreshed: ${e}`);
    }
  })();
  ownAddressRefresh = refresh;
  void refresh.finally(() => {
    if (ownAddressRefresh === refresh) ownAddressRefresh = undefined;
  });
  return refresh;
}

async function currentOwnAddresses(): Promise<Set<string>> {
  if (Date.now() - ownAddressesAt > OWN_ADDRESS_TTL_MS) {
    const refresh = ownAddressRefresh ?? refreshOwnAddresses();
    // Only the first load is waited on; slow DNS must not stall every query.
    if (!ownAddressesAt) await refresh;
  }
  if (!ownAddressesAt) throw new Error('own database addresses unknown');
  return ownAddresses;
}

/** A host literal that is one of NocoDB's own database addresses (or not yet known). */
export function isOwnDbAddressLiteral(host: unknown): boolean {
  if (!ownAddressResolver || typeof host !== 'string' || net.isIP(host) === 0) {
    return false;
  }
  if (Date.now() - ownAddressesAt > OWN_ADDRESS_TTL_MS) {
    void currentOwnAddresses().catch(() => undefined);
  }
  return !ownAddressesAt || ownAddresses.has(normaliseAddress(host));
}

/**
 * Drop-in replacement for dns.lookup that rejects any resolution landing in a
 * blocked range, or on one of NocoDB's own database addresses (cloud). Handles
 * Happy-Eyeballs (`options.all === true` → array) and the single-address form.
 * Fails closed: if ANY returned address is blocked, the whole lookup errors.
 */
export const validatingLookup: net.LookupFunction = (
  hostname,
  options,
  callback,
) => {
  dns.lookup(hostname, options, (err, address, family) => {
    if (err) return callback(err, address, family);

    const records: LookupAddress[] = Array.isArray(address)
      ? address
      : [{ address, family: family ?? 0 }];

    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        console.warn(
          `[ssrf] blocked DB connection: ${hostname} resolved to internal ${rec.address}`,
        );
        return callback(blockedError(), '', 0);
      }
    }

    if (!ownAddressResolver) return callback(null, address, family);
    currentOwnAddresses().then(
      (own) => {
        if (records.some((r) => own.has(normaliseAddress(r.address)))) {
          console.warn(
            `[ssrf] blocked DB connection: ${hostname} resolved to a NocoDB database`,
          );
          return callback(blockedError(), '', 0);
        }
        callback(null, address, family);
      },
      () => callback(blockedError(), '', 0),
    );
  });
};

/** A net.Socket that fails on next tick — used to refuse blocked IP literals. */
function refusingSocket(): net.Socket {
  const socket = new net.Socket();
  process.nextTick(() => socket.destroy(blockedError()));
  return socket;
}

/**
 * pg factory: returns a FRESH socket; pg later calls `stream.connect(port, host)`
 * positionally (node_modules/pg/lib/connection.js). We override connect to route
 * through net.Socket's options form so the validating lookup can be injected.
 */
function pgStreamFactory(): () => net.Socket {
  return () => {
    const socket = new net.Socket();
    const originalConnect = socket.connect.bind(socket);

    socket.connect = ((...args: unknown[]): net.Socket => {
      const first = args[0];

      // pg dials a unix socket as `connect(path)`.
      if (typeof first === 'string' && first.startsWith('/')) {
        console.warn(`[ssrf] blocked DB connection: unix socket ${first}`);
        process.nextTick(() => socket.destroy(blockedError()));
        return socket;
      }
      const opts: net.TcpSocketConnectOpts =
        typeof first === 'object' && first !== null
          ? { ...(first as net.TcpSocketConnectOpts) }
          : { port: first as number, host: args[1] as string };

      // IP literals skip dns.lookup entirely → validate them directly.
      if (
        typeof opts.host === 'string' &&
        net.isIP(opts.host) &&
        (isBlockedIp(opts.host) || isOwnDbAddressLiteral(opts.host))
      ) {
        console.warn(
          `[ssrf] blocked DB connection: internal IP literal ${opts.host}`,
        );
        process.nextTick(() => socket.destroy(blockedError()));
        return socket;
      }

      opts.lookup = validatingLookup;
      return originalConnect(opts);
    }) as typeof socket.connect;

    return socket;
  };
}

interface Mysql2StreamOpts {
  config: {
    host?: string;
    port?: number;
    socketPath?: string;
    enableKeepAlive?: boolean;
    keepAliveInitialDelay?: number;
  };
}

/**
 * mysql / mysql2 factory: must return an ALREADY-CONNECTING socket — mysql2 never
 * calls `.connect()` on a supplied stream
 * (node_modules/mysql2/lib/base/connection.js).
 */
function mysql2StreamFactory(): (opts: Mysql2StreamOpts) => net.Socket {
  return (opts) => {
    const cfg = opts.config;

    if (cfg.socketPath) {
      console.warn(
        `[ssrf] blocked DB connection: unix socket ${cfg.socketPath}`,
      );
      return refusingSocket();
    }

    if (
      typeof cfg.host === 'string' &&
      net.isIP(cfg.host) &&
      (isBlockedIp(cfg.host) || isOwnDbAddressLiteral(cfg.host))
    ) {
      console.warn(
        `[ssrf] blocked DB connection: internal IP literal ${cfg.host}`,
      );
      return refusingSocket();
    }

    const socket = net.connect({
      port: cfg.port ?? 3306,
      host: cfg.host,
      lookup: validatingLookup,
    });
    socket.setNoDelay(true); // replicate mysql2's own socket tuning (skipped for custom streams)
    if (cfg.enableKeepAlive) {
      socket.on('connect', () =>
        socket.setKeepAlive(true, cfg.keepAliveInitialDelay),
      );
    }
    return socket;
  };
}

interface TediousConnectOpts {
  host: string;
  port: number;
  localAddress?: string;
}

/**
 * mssql (tedious) connector: replaces tedious's own socket setup, so the address
 * it dials — including an Azure SQL redirect target — is range-checked.
 */
function tediousConnector(): (
  opts: TediousConnectOpts,
  lookup: unknown,
  signal?: AbortSignal,
) => Promise<net.Socket> {
  return (opts, _lookup, signal) =>
    new Promise((resolve, reject) => {
      if (
        net.isIP(opts.host) &&
        (isBlockedIp(opts.host) || isOwnDbAddressLiteral(opts.host))
      ) {
        console.warn(
          `[ssrf] blocked DB connection: internal IP literal ${opts.host}`,
        );
        return reject(blockedError());
      }
      if (signal?.aborted) return reject(signal.reason);

      const socket = net.connect({
        host: opts.host,
        port: opts.port,
        localAddress: opts.localAddress,
        lookup: validatingLookup,
      });

      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
        socket.removeListener('error', onError);
        socket.removeListener('connect', onConnect);
      };
      const onAbort = () => {
        cleanup();
        socket.destroy();
        reject(signal?.reason);
      };
      const onError = (err: Error) => {
        cleanup();
        socket.destroy();
        reject(err);
      };
      const onConnect = () => {
        cleanup();
        resolve(socket);
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      socket.once('error', onError);
      socket.once('connect', onConnect);
    });
}

// Every knex client name that loads the pg driver.
const PG_CLIENTS = new Set([
  'pg',
  'postgres',
  'postgresql',
  'pg-native',
  'redshift',
  'cockroachdb',
]);

function isPgClient(client: unknown): boolean {
  return typeof client === 'string' && PG_CLIENTS.has(client);
}

/** Returns the stream factory for a knex client, or undefined if unsupported. */
function ssrfStreamFactoryFor(client: unknown): unknown {
  if (isPgClient(client)) return pgStreamFactory();
  switch (client) {
    case 'mysql':
    case 'mysql2':
      return mysql2StreamFactory();
    default:
      // sqlite (no network); mssql (see tediousConnector); oracledb /
      // snowflake / databricks (see LOOKUP_HOOK_CLIENTS).
      return undefined;
  }
}

// Drivers with no socket hook: their nc-knex-dialects client resolves every
// host through `connection.ssrfLookup` right before each connect.
const LOOKUP_HOOK_CLIENTS = new Set(['oracledb', 'snowflake', 'databricks']);

/** A knex client name, or the `dialect` of a client class. */
function clientName(client: unknown): unknown {
  if (typeof client !== 'function') return client;
  const proto = (client as { prototype?: Record<string, unknown> }).prototype;
  return proto?.dialect ?? proto?.driverName;
}

function isLookupHookClient(client: unknown): boolean {
  return LOOKUP_HOOK_CLIENTS.has(clientName(client) as string);
}

/** `'mssql'`, or a knex dialect class for it (e.g. `knex-mssql`'s MssqlClient). */
function isMssqlClient(client: unknown): boolean {
  if (client === 'mssql') return true;
  if (typeof client !== 'function') return false;
  const proto = (client as { prototype?: Record<string, unknown> }).prototype;
  return proto?.dialect === 'mssql' || proto?.driverName === 'mssql';
}

/**
 * Inject the validating stream factory (tedious connector, or `ssrfLookup`)
 * into a knex config's `connection`. A pg DSN is wrapped as `{ connectionString }`; others parse as knex would.
 * No-op when disabled, for unsupported clients, or when a stream factory is
 * already present.
 */
export function applyDbSsrfProtection<
  T extends { client?: unknown; connection?: unknown },
>(config: T, enabled: boolean): T {
  if (!enabled || !config || typeof config !== 'object') return config;

  if (typeof config.connection === 'string') {
    if (isPgClient(config.client)) {
      // pg-connection-string reads sslrootcert/sslcert/sslkey from disk; leave
      // that to the pg client constructor, inside the caller's error handling.
      config.connection = { connectionString: config.connection };
    } else if (
      isMssqlClient(config.client) ||
      isLookupHookClient(config.client) ||
      ssrfStreamFactoryFor(config.client)
    ) {
      config.connection = parseKnexConnection(config.connection).connection;
    }
  }

  const connection = config.connection;
  if (!connection || typeof connection !== 'object') return config;

  if (isMssqlClient(config.client)) {
    const conn = connection as { options?: { connector?: unknown } };
    if (typeof conn.options?.connector !== 'function') {
      conn.options = { ...conn.options, connector: tediousConnector() };
    }
    return config;
  }

  if (isLookupHookClient(config.client)) {
    const conn = connection as { ssrfLookup?: unknown };
    if (typeof conn.ssrfLookup !== 'function') {
      conn.ssrfLookup = validatingLookup;
    }
    return config;
  }

  const conn = connection as { stream?: unknown };
  if (conn.stream) return config; // respect an explicitly supplied factory

  const stream = ssrfStreamFactoryFor(config.client);
  if (stream) conn.stream = stream;

  return config;
}

/**
 * Own DB addresses sent with each sql-executor request, which refuses them at
 * connect time. undefined when the check is off (self-hosted). Throws while the
 * set is still unknown, so the request fails closed.
 */
export async function ownDbAddressesForExecutor(): Promise<
  string[] | undefined
> {
  if (!ownAddressResolver) return undefined;
  return [...(await currentOwnAddresses())];
}
