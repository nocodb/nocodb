import dns from 'dns';
import http from 'http';
import https from 'https';
import { isIP } from 'net';
import { Agent as UndiciAgent, buildConnector } from 'undici';
import {
  blockedSocketError,
  connectGuardedSocket,
  externalDbValidatingLookup,
  isBlockedLiteral,
  isExtraBlockedIp,
  isHttpSsrfProtectionEnabled,
  isNonPublicIp,
  isSsrfAllowlistActive,
  refusesMetadataIp,
  refusingSocket,
} from './externalDbSsrf';
import type { InternalAxiosRequestConfig } from 'axios';
import type { ClientRequestArgs } from 'http';
import type { LookupFunction } from 'net';
import type { Duplex } from 'stream';
import type { Dispatcher } from 'undici';

type CreateConnection = http.Agent['createConnection'];

// Same pooling as Node's global agents.
const agentOptions = { keepAlive: true, timeout: 5000 };

// Every socket, redirect hops included, opens through `createConnection`. Node
// skips `lookup` for a literal IP, so that one is checked here.
function guardedCreateConnection(
  connect: CreateConnection,
  options: ClientRequestArgs,
  callback?: Parameters<CreateConnection>[1],
): Duplex | null | undefined {
  if (options.socketPath || isBlockedLiteral(options.host)) {
    return refusingSocket();
  }
  return connect({ ...options, lookup: externalDbValidatingLookup }, callback);
}

class GuardedHttpAgent extends http.Agent {
  createConnection(...[options, callback]: Parameters<CreateConnection>) {
    return guardedCreateConnection(
      super.createConnection.bind(this),
      options,
      callback,
    );
  }
}

class GuardedHttpsAgent extends https.Agent {
  createConnection(...[options, callback]: Parameters<CreateConnection>) {
    return guardedCreateConnection(
      super.createConnection.bind(this),
      options,
      callback,
    );
  }
}

const httpAgent = new GuardedHttpAgent(agentOptions);
const httpsAgent = new GuardedHttpsAgent(agentOptions);

/**
 * Pins the guarded agents on one axios request. A proxy or HTTP/2 would dial
 * outside them, so both are turned off.
 */
export function guardAxiosRequest(
  config: InternalAxiosRequestConfig,
): InternalAxiosRequestConfig {
  if (!isHttpSsrfProtectionEnabled()) return config;
  return Object.assign(config, {
    httpAgent,
    httpsAgent,
    proxy: false,
    httpVersion: undefined,
  });
}

/** Axios `proxy` for a client with its own guarded agents; see above. */
export function guardedProxySetting(): { proxy?: false } {
  return isHttpSsrfProtectionEnabled() ? { proxy: false } : {};
}

// Worded like request-filtering-agent: callers match on its message.
const addressBlockedError = (addr: string) =>
  new Error(
    `DNS lookup ${addr} is not allowed. Because, It is private IP address.`,
  );

const isAlwaysBlocked = (addr: string) =>
  isExtraBlockedIp(addr) || (isIP(addr) !== 0 && refusesMetadataIp(addr));

/**
 * Applies `NC_SSRF_BLOCKED_CIDRS` and `NC_SSRF_ALLOWED_CIDRS` to a
 * request-filtering-agent agent. Its own lists warn on every address of the
 * other IP version.
 */
export function applySsrfCidrs<T extends http.Agent>(agent: T): T {
  const filtered: CreateConnection = agent.createConnection.bind(agent);
  const { prototype } = agent instanceof https.Agent ? https.Agent : http.Agent;
  const unfiltered: CreateConnection = prototype.createConnection.bind(agent);

  agent.createConnection = (options, callback) => {
    // The agent can't except a range, so with an allowlist the full check is ours.
    const [connect, isBlocked] = isSsrfAllowlistActive()
      ? [unfiltered, isNonPublicIp]
      : [filtered, isAlwaysBlocked];

    if (options.host && isBlocked(options.host)) {
      return refusingSocket(addressBlockedError(options.host));
    }
    // Keep a lookup set by an outer wrapper of the same agent.
    const resolve: LookupFunction = options.lookup ?? dns.lookup;
    const lookup: LookupFunction = (hostname, lookupOptions, done) => {
      resolve(hostname, lookupOptions, (err, address, family) => {
        if (err) return done(err, address, family);
        const records = Array.isArray(address) ? address : [{ address }];
        const blocked = records.find((r) => isBlocked(r.address));
        if (blocked) return done(addressBlockedError(blocked.address), '', 0);
        done(null, address, family);
      });
    };
    return connect({ ...options, lookup }, callback);
  };
  return agent;
}

const connector = buildConnector({ lookup: externalDbValidatingLookup });

const dispatcher = new UndiciAgent({
  connect: (options, callback) => {
    if (isBlockedLiteral(options.hostname)) {
      return callback(blockedSocketError(), null);
    }
    connector(options, callback);
  },
});

/** Undici dispatcher for `fetch` clients. Undefined when protection is off. */
export function guardedDispatcher(): Dispatcher | undefined {
  return isHttpSsrfProtectionEnabled() ? dispatcher : undefined;
}

/** `fetch` whose every connection, redirect hops included, is checked. */
export const guardedFetch: typeof globalThis.fetch = (input, init) => {
  const guarded = guardedDispatcher();
  if (!guarded) return fetch(input, init);
  const options: RequestInit & { dispatcher: Dispatcher } = {
    ...init,
    dispatcher: guarded,
  };
  return fetch(input, options);
};

/** Connects a checked raw socket. Undefined when protection is off. */
export function guardedSocketConnector():
  | typeof connectGuardedSocket
  | undefined {
  return isHttpSsrfProtectionEnabled() ? connectGuardedSocket : undefined;
}

const HOSTNAME =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;

/** Rejects URL syntax (`/`, `#`, `@`, `:`) in a value placed into a URL host. */
export function assertPlainHostname(value: string, field: string): string {
  if (!HOSTNAME.test(value)) throw new Error(`Invalid ${field}`);
  return value;
}
