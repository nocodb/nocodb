import { lookup as dnsLookup } from 'dns';
import dns from 'dns/promises';
import http from 'http';
import https from 'https';
import { connect as netConnect, isIP, Socket } from 'net';
import ipaddr from 'ipaddr.js';
import type { LookupAddress } from 'dns';
import type { LookupFunction, TcpSocketConnectOpts } from 'net';

/**
 * SSRF guard for external database connections opened by integrations
 * (MSSQL, PostgreSQL, MySQL, …).
 *
 * Mirrors the backend's `validateDbConnectionHost` helper, but lives in
 * `@noco-integrations/core` because integration packages cannot import from
 * the nocodb backend. Rejects hosts that resolve to non-routable ranges
 * (private, loopback, link-local incl. cloud-metadata 169.254.0.0/16,
 * unique-local, reserved). Handles IPv6 transition encodings that wrap an
 * IPv4 (`::ffff:a.b.c.d`, 6to4, NAT64) and unbracketed literals like `::1`.
 *
 * Self-hosted deployments can bypass via `NC_ALLOW_LOCAL_EXTERNAL_DBS=true`
 * (or `NC_DISABLE_SSRF_PROTECTION=true`) to connect to localhost / private
 * databases. The backend calls `setExternalDbSsrfEnforcement(isCloud)` at
 * bootstrap so cloud always enforces regardless of those env vars.
 */

// Forced by the backend on cloud so env-var bypasses are ignored there.
let forceEnforce = false;

// Off until the backend reports a self-hosted edition.
let allowlistEnabled = false;

/**
 * Force SSRF enforcement on regardless of env-var bypasses. The backend calls
 * this once with `isCloud` so cloud deployments cannot opt out.
 */
export function setExternalDbSsrfEnforcement(force: boolean): void {
  forceEnforce = force;
  allowlistEnabled = !force;
  blockedCidrs = force
    ? [...CLOUD_BLOCKED_CIDRS, ...EXTRA_BLOCKED_CIDRS]
    : EXTRA_BLOCKED_CIDRS;
}

// Set by the backend on cloud: true when a host is one of NocoDB's own databases.
let ownDbHostCheck: ((hosts: string[]) => Promise<boolean>) | undefined;

/** Register the backend's check for NocoDB's own database hosts. */
export function setExternalDbOwnHostCheck(
  check: ((hosts: string[]) => Promise<boolean>) | undefined,
): void {
  ownDbHostCheck = check;
}

// Resolved addresses of NocoDB's own databases, refreshed on a TTL. Set by the
// backend on cloud; a database target that resolves to one of them is refused.
const OWN_ADDRESS_TTL_MS = 60_000;
let ownAddressResolver: (() => Promise<string[]>) | undefined;
let ownAddresses = new Set<string>();
let ownAddressesAt = 0;
let ownAddressRefresh: Promise<void> | undefined;

/** Register the backend's resolver for NocoDB's own database addresses. */
export function setExternalDbOwnAddressResolver(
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
function isOwnDbAddressLiteral(host: unknown): boolean {
  if (!ownAddressResolver || typeof host !== 'string' || isIP(host) === 0) {
    return false;
  }
  if (Date.now() - ownAddressesAt > OWN_ADDRESS_TTL_MS) {
    void currentOwnAddresses().catch(() => undefined);
  }
  return !ownAddressesAt || ownAddresses.has(normaliseAddress(host));
}

/** Appended to a refusal on self-hosted, which can open a private range. */
export function ssrfAllowlistHint(): string {
  return allowlistEnabled
    ? '. To allow a private range, add it to NC_SSRF_ALLOWED_CIDRS on the NocoDB server (localhost needs both 127.0.0.0/8 and ::1/128).'
    : '';
}

function isDbSsrfProtectionEnabled(): boolean {
  // Cloud forces enforcement — env bypasses are ignored.
  if (forceEnforce) return true;

  // Global override — disables all SSRF protection for self-hosted.
  if (process.env.NC_DISABLE_SSRF_PROTECTION === 'true') return false;

  // External-DB-specific override for self-hosted deployments that
  // intentionally connect to localhost or private-network databases.
  if (process.env.NC_ALLOW_LOCAL_EXTERNAL_DBS === 'true') return false;

  return true;
}

/** Same rule for HTTP and SMTP clients, without the database-only opt-out. */
export function isHttpSsrfProtectionEnabled(): boolean {
  return forceEnforce || process.env.NC_DISABLE_SSRF_PROTECTION !== 'true';
}

// ipaddr.js range values:
// ipv4: "unicast" | "private" | "loopback" | "linkLocal" | "multicast"
//       | "reserved" | "broadcast" | "unspecified" | "carrierGradeNat"
// ipv6: "unicast" | "loopback" | "linkLocal" | "uniqueLocal" |
//       "ipv4Mapped" | "rfc6145" | "rfc6052" | "6to4" | "teredo" |
//       "reserved" | "unspecified" | "benchmarking" | "amt"
const BLOCKED_RANGES = new Set([
  'private',
  'loopback',
  'linkLocal',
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
const NAT64_LOCAL_USE = ipaddr.parseCIDR('64:ff9b:1::/48') as [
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
        if (isIP(entry.split('/')[0])) return ipaddr.parseCIDR(entry);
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

// Cloud adds its VPC; set by `setExternalDbSsrfEnforcement`.
let blockedCidrs = EXTRA_BLOCKED_CIDRS;

// Private ranges a self-hosted install may reach.
const ALLOWED_CIDRS = parseCidrs('NC_SSRF_ALLOWED_CIDRS');

export function isSsrfAllowlistActive(): boolean {
  return allowlistEnabled && ALLOWED_CIDRS.length > 0;
}

// Metadata endpoints outside link-local ranges. Only the exact address:
// 100.64.0.0/10 also carries Tailscale and other private overlays.
const METADATA_IPS = new Set(
  [
    'fd00:ec2::254', // AWS, IPv6
    'fd00:ec2::23', // AWS EKS pod credentials, IPv6
    'fd20:ce::254', // Google Cloud, IPv6
    '100.100.100.200', // Alibaba Cloud
    '168.63.129.16', // Azure
  ].map((ip) => ipaddr.parse(ip).toNormalizedString()),
);

/**
 * Collapse IPv6 forms embedding an IPv4 so the blocklist catches an internal
 * target wrapped in a transition encoding. Mirror of `isBlockedIp` in nocodb's
 * `helpers/dbSsrfLookup.ts` — keep the two in sync.
 */
function normaliseEmbeddedIpv4(parsed: ipaddr.IPv4 | ipaddr.IPv6) {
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
  if (!ipaddr.isValid(addr)) return isIP(addr) !== 0;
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

/** True if `NC_SSRF_ALLOWED_CIDRS` opens an address. A blocked range wins. */
function isAllowlistedIp(addr: string): boolean {
  return (
    isSsrfAllowlistActive() &&
    ipaddr.isValid(addr) &&
    !isLinkLocalOrMetadataIp(addr) &&
    !isExtraBlockedIp(addr) &&
    inCidrs(normaliseEmbeddedIpv4(ipaddr.parse(addr)), ALLOWED_CIDRS)
  );
}

// Told when a connection is refused for aiming at a metadata or link-local address.
let metadataAddressReporter: ((addr: string) => void) | undefined;

export function setExternalDbMetadataReporter(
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

export class SsrfBlockedHostError extends Error {
  constructor(
    message = `Connection to internal hosts is not allowed${ssrfAllowlistHint()}`,
  ) {
    super(message);
    this.name = 'SsrfBlockedHostError';
  }
}

/**
 * Throws `SsrfBlockedHostError` if `host` is missing, a unix socket, does not
 * resolve, or resolves to a non-routable range. No-op when SSRF protection is
 * disabled (see `isDbSsrfProtectionEnabled`).
 */
export async function assertExternalDbHostAllowed(
  host: unknown,
  tlsServername?: unknown,
): Promise<void> {
  // The TLS server name picks a Neon endpoint too, so it is checked as a host.
  const names = [host, tlsServername].filter(
    (h): h is string => typeof h === 'string' && h.length > 0,
  );
  if (ownDbHostCheck && names.length && (await ownDbHostCheck(names))) {
    throw new SsrfBlockedHostError();
  }

  if (!isDbSsrfProtectionEnabled()) return;

  // Without a host the drivers dial their local default.
  const hosts =
    typeof host === 'string'
      ? host
          .split(',')
          .map((h) => h.trim())
          .filter(Boolean)
      : [];
  if (!hosts.length) {
    throw new SsrfBlockedHostError('Database host is required');
  }

  for (const h of hosts) await assertSingleHostAllowed(h);
}

// Neon routes by `endpoint=` / `project=` in the options or a password prefix.
const NEON_ENDPOINT_OPTION = /(endpoint|project)\s*(=|%3d)/i;
const NEON_ENDPOINT_PASSWORD = /^\s*(endpoint|project)\s*=/i;

/**
 * {@link assertExternalDbHostAllowed} for a resolved SQL connection: also
 * refuses a Neon endpoint override in its options or password (cloud only).
 */
export async function assertExternalDbConnectionAllowed(
  connection: unknown,
): Promise<void> {
  const { host, password, options, ssl } = (connection ?? {}) as Record<
    string,
    any
  >;
  if (
    forceEnforce &&
    ((typeof options === 'string' && NEON_ENDPOINT_OPTION.test(options)) ||
      (typeof password === 'string' && NEON_ENDPOINT_PASSWORD.test(password)))
  ) {
    throw new SsrfBlockedHostError();
  }
  await assertExternalDbHostAllowed(host, ssl?.servername);
}

async function assertSingleHostAllowed(host: string): Promise<void> {
  if (
    host.startsWith('/') ||
    host === '0.0.0.0' ||
    host === '::' ||
    /^localhost$/i.test(host)
  ) {
    throw new SsrfBlockedHostError();
  }

  // Fail-fast only: the address actually dialed is re-checked where the
  // integration installs `withExternalDbSsrfProtection` / `externalDbHttpAgent`.
  let resolvedIps: string[] = [];
  if (isIP(host)) {
    resolvedIps = [host];
  } else {
    try {
      const records = await dns.lookup(host, { all: true });
      resolvedIps = records.map((r) => r.address);
    } catch (err) {
      // Keep the DNS code so callers still classify it as a network failure.
      throw Object.assign(
        new SsrfBlockedHostError('Unable to resolve the database host'),
        { code: (err as NodeJS.ErrnoException)?.code },
      );
    }
  }

  for (const addr of resolvedIps) {
    if (isBlockedAddress(addr)) throw new SsrfBlockedHostError();
  }

  if (ownAddressResolver) {
    // Unknown set fails closed, like the connect-time lookup.
    const own = await currentOwnAddresses().catch(() => undefined);
    if (!own || resolvedIps.some((a) => own.has(normaliseAddress(a)))) {
      throw new SsrfBlockedHostError();
    }
  }
}

function isBlockedAddress(addr: string): boolean {
  if (!ipaddr.isValid(addr)) {
    // Node accepts IPv6 spellings ipaddr.js rejects (dotted-quad tails behind a
    // multi-group prefix, on ipaddr.js < 2.2). A routable host always parses —
    // so fail closed.
    return isIP(addr) !== 0;
  }
  if (refusesMetadataIp(addr) || isExtraBlockedIp(addr)) return true;
  if (isAllowlistedIp(addr)) return false;

  const parsed = ipaddr.parse(addr);
  return (
    BLOCKED_RANGES.has(parsed.range()) ||
    BLOCKED_RANGES.has(normaliseEmbeddedIpv4(parsed).range())
  );
}

/**
 * `isBlockedAddress` plus every other non-routable range (multicast, …), which
 * is what request-filtering-agent refuses. False for a hostname.
 */
export function isNonPublicIp(addr: string): boolean {
  return (
    isBlockedAddress(addr) ||
    (ipaddr.isValid(addr) &&
      !isAllowlistedIp(addr) &&
      ipaddr.parse(addr).range() !== 'unicast')
  );
}

export function blockedSocketError(): NodeJS.ErrnoException {
  return Object.assign(new SsrfBlockedHostError(), { code: 'EACCES' });
}

/** dns.lookup that fails when any resolved address is in a blocked range. */
export const externalDbValidatingLookup: LookupFunction = (
  hostname,
  options,
  callback,
) => {
  dnsLookup(hostname, options, (err, address, family) => {
    if (err) return callback(err, address, family);

    const records: LookupAddress[] = Array.isArray(address)
      ? address
      : [{ address, family: family ?? 0 }];
    if (records.some((r) => isBlockedAddress(r.address))) {
      return callback(blockedSocketError(), '', 0);
    }
    callback(null, address, family);
  });
};

/** {@link externalDbValidatingLookup} that also refuses NocoDB's own database addresses. */
export const ownDbValidatingLookup: LookupFunction = (
  hostname,
  options,
  callback,
) => {
  externalDbValidatingLookup(hostname, options, (err, address, family) => {
    if (err || !ownAddressResolver) return callback(err, address, family);

    const records: LookupAddress[] = Array.isArray(address)
      ? address
      : [{ address, family: family ?? 0 }];
    currentOwnAddresses().then(
      (own) => {
        if (records.some((r) => own.has(normaliseAddress(r.address)))) {
          return callback(blockedSocketError(), '', 0);
        }
        callback(null, address, family);
      },
      () => callback(blockedSocketError(), '', 0),
    );
  });
};

/**
 * The validating lookup for clients that accept one (e.g. a socket connector),
 * or undefined when SSRF protection is disabled. Node tries every address it
 * returns, and re-resolves on each reconnect.
 */
export function externalDbLookup(): LookupFunction | undefined {
  return isDbSsrfProtectionEnabled() ? ownDbValidatingLookup : undefined;
}

export function refusingSocket(error: Error = blockedSocketError()): Socket {
  const socket = new Socket();
  process.nextTick(() => socket.destroy(error));
  return socket;
}

export function isBlockedLiteral(host: unknown): boolean {
  return typeof host === 'string' && isIP(host) !== 0 && isBlockedAddress(host);
}

// pg calls `stream.connect(port, host)`, or `stream.connect(path)` for a socket.
function pgStream(): Socket {
  const socket = new Socket();
  const originalConnect = socket.connect.bind(socket);

  socket.connect = ((...args: unknown[]): Socket => {
    const [first, second] = args;
    if (typeof first === 'string' && first.startsWith('/')) {
      process.nextTick(() => socket.destroy(blockedSocketError()));
      return socket;
    }
    const opts: TcpSocketConnectOpts =
      typeof first === 'object' && first !== null
        ? { ...(first as TcpSocketConnectOpts) }
        : { port: Number(first), host: second as string };
    if (isBlockedLiteral(opts.host) || isOwnDbAddressLiteral(opts.host)) {
      process.nextTick(() => socket.destroy(blockedSocketError()));
      return socket;
    }
    return originalConnect({ ...opts, lookup: ownDbValidatingLookup });
  }) as typeof socket.connect;

  return socket;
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

// mysql2 never calls `.connect()` on a supplied stream; it must be connecting.
function mysql2Stream({ config: cfg }: Mysql2StreamOpts): Socket {
  if (
    cfg.socketPath ||
    isBlockedLiteral(cfg.host) ||
    isOwnDbAddressLiteral(cfg.host)
  ) {
    return refusingSocket();
  }

  const socket = netConnect({
    port: cfg.port ?? 3306,
    host: cfg.host,
    lookup: ownDbValidatingLookup,
  });
  socket.setNoDelay(true);
  if (cfg.enableKeepAlive) {
    socket.on('connect', () =>
      socket.setKeepAlive(true, cfg.keepAliveInitialDelay),
    );
  }
  return socket;
}

// tedious `options.connector`: also covers an Azure SQL redirect target.
const tediousConnector = (
  opts: GuardedSocketOpts,
  _lookup: unknown,
  signal?: AbortSignal,
): Promise<Socket> => connectGuardedSocket(opts, signal);

interface GuardedSocketOpts {
  host: string;
  port: number;
  localAddress?: string;
}

export function connectGuardedSocket(
  opts: GuardedSocketOpts,
  signal?: AbortSignal,
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    if (isBlockedLiteral(opts.host) || isOwnDbAddressLiteral(opts.host)) {
      return reject(blockedSocketError());
    }
    if (signal?.aborted) return reject(signal.reason);

    const socket = netConnect({
      host: opts.host,
      port: opts.port,
      localAddress: opts.localAddress,
      lookup: ownDbValidatingLookup,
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

/** A knex client name, or the `dialect` of a client class. */
function clientName(client: unknown): unknown {
  if (typeof client !== 'function') return client;
  const proto = (client as { prototype?: Record<string, unknown> }).prototype;
  return proto?.dialect ?? proto?.driverName;
}

/**
 * Re-check the address the driver actually dials (pg, mysql2, mssql), so a
 * DNS answer that changes after `assertExternalDbHostAllowed` cannot reach an
 * internal host. No-op when SSRF protection is disabled.
 */
export function withExternalDbSsrfProtection<
  T extends { client?: unknown; connection?: unknown },
>(config: T): T {
  if (!isDbSsrfProtectionEnabled()) return config;

  const connection = config.connection as Record<string, any> | undefined;
  if (!connection || typeof connection !== 'object') return config;

  switch (clientName(config.client)) {
    case 'pg':
    case 'postgres':
    case 'postgresql':
    case 'pg-native':
    case 'redshift':
    case 'cockroachdb':
      connection.stream = pgStream;
      break;
    case 'mysql':
    case 'mysql2':
      connection.stream = mysql2Stream;
      break;
    case 'mssql':
      connection.options = {
        ...connection.options,
        connector: tediousConnector,
      };
      break;
  }
  return config;
}

/**
 * HTTP(S) agent whose sockets resolve through the validating lookup, for
 * clients that dial over HTTP. Undefined when SSRF protection is disabled.
 */
export function externalDbHttpAgent(
  url: URL,
  tlsOptions: Pick<https.AgentOptions, 'ca'> = {},
): http.Agent | undefined {
  if (!isDbSsrfProtectionEnabled()) return undefined;

  const options = { keepAlive: true, lookup: ownDbValidatingLookup };
  return url.protocol === 'https:'
    ? new https.Agent({ ...options, ...tlsOptions })
    : new http.Agent(options);
}
