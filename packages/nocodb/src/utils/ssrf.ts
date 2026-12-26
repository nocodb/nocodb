import dnsCb from 'dns';
import dns from 'dns/promises';
import net, { isIP, type LookupFunction } from 'net';
import ipaddr from 'ipaddr.js';
import { OperationSource } from 'nocodb-sdk';
import {
  globalHttpAgent,
  globalHttpsAgent,
  RequestFilteringHttpAgent,
  RequestFilteringHttpsAgent,
} from 'request-filtering-agent';
import type { Duplex } from 'stream';
import { isCloud } from '~/utils/constants';
import {
  isAllowlistedIp,
  isBlockedIp,
  isExtraBlockedIp,
  isLinkLocalOrMetadataIp,
  isSsrfAllowlistActive,
  refusesMetadataIp,
  setSsrfAllowlistEnabled,
  setSsrfCloudDefaults,
} from '~/helpers/dbSsrfLookup';
import { reportRefusedAddress } from '~/helpers/ssrfSignals';

export { isLinkLocalOrMetadataIp };

// Cloud ignores NC_SSRF_ALLOWED_CIDRS and always blocks its VPC.
setSsrfAllowlistEnabled(!isCloud);
setSsrfCloudDefaults(isCloud);

export type FilteredAgents = {
  httpAgent?: RequestFilteringHttpAgent | RequestFilteringHttpsAgent;
  httpsAgent?: RequestFilteringHttpAgent | RequestFilteringHttpsAgent;
  // A proxy from the environment would dial the target for us, unchecked.
  proxy?: false;
};

export const INTERNAL_DB_HOST_BLOCKED =
  'Connection to internal hosts is not allowed';

// Self-hosted can opt out, so name the env vars; cloud cannot.
export function internalDbHostBlockedMessage(): string {
  if (isCloud) return INTERNAL_DB_HOST_BLOCKED;
  return `${INTERNAL_DB_HOST_BLOCKED}. To connect to a database on a private network, add its range to NC_SSRF_ALLOWED_CIDRS (localhost needs both 127.0.0.0/8 and ::1/128) or set NC_ALLOW_LOCAL_EXTERNAL_DBS=true on the NocoDB server.`;
}

export const INTERNAL_ATTACHMENT_URL_BLOCKED =
  'URL not allowed: private/link-local address';

// Only signed-in users are told the server can be opened up.
export function internalAttachmentUrlBlockedMessage(
  source: OperationSource = OperationSource.ATTACHMENTS,
): string {
  if (isCloud || source !== OperationSource.ATTACHMENTS)
    return INTERNAL_ATTACHMENT_URL_BLOCKED;
  return `${INTERNAL_ATTACHMENT_URL_BLOCKED}. To allow attachment URLs on a private network, add its range to NC_SSRF_ALLOWED_CIDRS or set NC_ALLOW_LOCAL_ATTACHMENTS=true on the NocoDB server.`;
}

// The anonymous guest and shared-base principals carry no id.
export function attachmentUrlSource(req?: {
  user?: { id?: string };
}): OperationSource {
  return req?.user?.id
    ? OperationSource.ATTACHMENTS
    : OperationSource.PUBLIC_ATTACHMENTS;
}

/**
 * Single source of truth for whether SSRF protection is active for a given
 * outbound source. Cloud always enforces; self-hosted honors env-var bypasses.
 */
export function isSsrfProtectionEnabled({
  source,
}: {
  source?: OperationSource;
} = {}): boolean {
  // Cloud always enforces SSRF protection — env bypasses are ignored
  if (isCloud) return true;

  // Global override — disables all SSRF protection for self-hosted
  if (process.env.NC_DISABLE_SSRF_PROTECTION === 'true') return false;

  // Granular overrides per source
  if (
    source === OperationSource.HOOKS &&
    (process.env.NC_ALLOW_LOCAL_HOOKS === 'true' ||
      process.env.NC_WEBHOOK_ALLOW_PRIVATE_NETWORK === 'true')
  )
    return false;

  if (
    source === OperationSource.EXTERNAL_DBS &&
    process.env.NC_ALLOW_LOCAL_EXTERNAL_DBS === 'true'
  )
    return false;

  if (
    source === OperationSource.DATA_IMPORT &&
    process.env.NC_ALLOW_LOCAL_DATA_IMPORT === 'true'
  )
    return false;

  if (
    source === OperationSource.VAULTS &&
    process.env.NC_ALLOW_LOCAL_VAULTS === 'true'
  )
    return false;

  if (
    source === OperationSource.SSO &&
    process.env.NC_ALLOW_LOCAL_SSO_METADATA === 'true'
  )
    return false;

  return true;
}

/**
 * NC_ALLOW_LOCAL_ATTACHMENTS relaxes protection rather than turning it off:
 * private ranges and loopback open, link-local (cloud metadata) stays blocked.
 * `true` covers signed-in users; `all` also anonymous ones (public forms,
 * shared bases).
 */
function allowsLocalAttachments(source?: OperationSource): boolean {
  if (isCloud) return false;
  const mode = process.env.NC_ALLOW_LOCAL_ATTACHMENTS;
  if (source === OperationSource.ATTACHMENTS)
    return mode === 'true' || mode === 'all';
  return source === OperationSource.PUBLIC_ATTACHMENTS && mode === 'all';
}

function linkLocalBlockedError(): NodeJS.ErrnoException {
  return Object.assign(
    new Error('Connection to link-local or metadata addresses is not allowed'),
    { code: 'EACCES' },
  );
}

type AddressCheck = (addr: string) => Error | undefined;

// Worded like request-filtering-agent: callers match on its message.
const addressBlockedError = (addr: string) =>
  new Error(
    `DNS lookup ${addr} is not allowed. Because, It is private IP address.`,
  );

// What no setting can open; the agent itself blocks the private ranges.
const checkAlwaysBlocked: AddressCheck = (addr) =>
  refusesMetadataIp(addr) || isExtraBlockedIp(addr)
    ? addressBlockedError(addr)
    : undefined;

// The agent's whole check, with NC_SSRF_ALLOWED_CIDRS applied. Like the agent,
// it refuses every range that isn't public. A hostname passes: its DNS answer
// is checked next.
const checkWithAllowlist: AddressCheck = (addr) =>
  isBlockedIp(addr) ||
  (ipaddr.isValid(addr) &&
    !isAllowlistedIp(addr) &&
    ipaddr.parse(addr).range() !== 'unicast')
    ? addressBlockedError(addr)
    : undefined;

const checkLinkLocal: AddressCheck = (addr) =>
  refusesMetadataIp(addr) ? linkLocalBlockedError() : checkAlwaysBlocked(addr);

// The agent's own lookup check runs on what this returns.
const filteringLookup =
  (
    check: AddressCheck,
    lookup: LookupFunction = dnsCb.lookup,
  ): LookupFunction =>
  (hostname, options, cb) => {
    lookup(hostname, options, (err, address, family) => {
      if (err) return cb(err, address, family);
      const addresses = Array.isArray(address) ? address : [{ address }];
      for (const a of addresses) {
        const blocked = check(a.address);
        if (blocked) return cb(blocked, '', 0);
      }
      cb(null, address, family);
    });
  };

type ConnectionCallback = (err: Error | null, socket: Duplex) => void;

function filterConnection(
  options: net.TcpNetConnectOpts,
  check: AddressCheck,
  connect: (options: net.TcpNetConnectOpts) => Duplex,
): Duplex {
  const blocked = options.host && check(options.host);
  if (blocked) {
    const socket = new net.Socket();
    process.nextTick(() => socket.destroy(blocked));
    return socket;
  }
  // Keep a lookup set by an outer wrapper of the same agent.
  return connect({
    ...options,
    lookup: filteringLookup(check, options.lookup),
  });
}

// The agents' own allow and deny lists warn on every address of the other IP
// version, so the NC_SSRF_* ranges are checked here.
for (const agent of [globalHttpAgent, globalHttpsAgent]) {
  const filtered = agent.createConnection.bind(agent);
  // Node's own http(s).Agent, below the filtering class.
  const base: typeof agent = Object.getPrototypeOf(
    Object.getPrototypeOf(agent),
  );
  const unfiltered = base.createConnection.bind(agent);
  agent.createConnection = (
    options: net.TcpNetConnectOpts,
    cb?: ConnectionCallback,
  ) =>
    isSsrfAllowlistActive()
      ? filterConnection(options, checkWithAllowlist, (o) => unfiltered(o, cb))
      : filterConnection(options, checkAlwaysBlocked, (o) => filtered(o, cb));
}

const PRIVATE_NETWORK_OPTIONS = { allowPrivateIPAddress: true };

class LocalAttachmentHttpAgent extends RequestFilteringHttpAgent {
  createConnection(options: net.TcpNetConnectOpts, cb?: ConnectionCallback) {
    return filterConnection(options, checkLinkLocal, (o) =>
      super.createConnection(o, cb),
    );
  }
}

class LocalAttachmentHttpsAgent extends RequestFilteringHttpsAgent {
  createConnection(options: net.TcpNetConnectOpts, cb?: ConnectionCallback) {
    return filterConnection(options, checkLinkLocal, (o) =>
      super.createConnection(o, cb),
    );
  }
}

let localAttachmentAgents: FilteredAgents;

// One agent per protocol: redirects can switch scheme (http → https).
function buildAgents(source?: OperationSource): FilteredAgents {
  if (allowsLocalAttachments(source)) {
    localAttachmentAgents ??= {
      httpAgent: new LocalAttachmentHttpAgent(PRIVATE_NETWORK_OPTIONS),
      httpsAgent: new LocalAttachmentHttpsAgent(PRIVATE_NETWORK_OPTIONS),
      proxy: false,
    };
    return localAttachmentAgents;
  }
  return {
    httpAgent: globalHttpAgent,
    httpsAgent: globalHttpsAgent,
    proxy: false,
  };
}

/**
 * Create-time form of the outbound check: true when the url's host is, or
 * resolves to, a blocked internal address. The agent still enforces on send.
 * Unparseable urls are not judged here.
 */
export async function isInternalUrl(
  url: string,
  source?: OperationSource,
): Promise<boolean> {
  if (!isSsrfProtectionEnabled({ source })) return false;

  let host: string;
  try {
    // `hostname` keeps the brackets around an IPv6 literal
    host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return false;
  }

  if (!host) return false;
  const localAllowed = allowsLocalAttachments(source);
  const isBlocked = localAllowed
    ? (addr: string) => !!checkLinkLocal(addr)
    : isBlockedIp;
  if (isIP(host)) {
    const blocked = isBlocked(host);
    if (blocked) reportRefusedAddress(host);
    return blocked;
  }
  if (host === 'localhost' || host.endsWith('.localhost')) {
    if (!localAllowed) reportRefusedAddress(host);
    return !localAllowed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    const blocked = records.find((record) => isBlocked(record.address));
    if (blocked) reportRefusedAddress(blocked.address, host);
    return !!blocked;
  } catch {
    return false;
  }
}

export function getFilteredAgents({
  source,
}: {
  url: string;
  source?: OperationSource;
}): FilteredAgents {
  if (!isSsrfProtectionEnabled({ source })) return {};
  return buildAgents(source);
}
