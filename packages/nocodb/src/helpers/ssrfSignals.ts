import { AsyncLocalStorage } from 'node:async_hooks';
import ipaddr from 'ipaddr.js';
import type { AbuseSignal } from '~/helpers/abuseSignals';
import { abuseSignalsActive, emitAbuseSignal } from '~/helpers/abuseSignals';
import {
  isBlockedIp,
  isExtraBlockedIp,
  isLinkLocalOrMetadataIp,
  METADATA_IPS,
  normaliseEmbeddedIpv4,
} from '~/helpers/dbSsrfLookup';
import { logFirstFailure, neverThrows } from '~/helpers/neverThrows';

// Only the request that supplies an address is scored: create, update, test.
// A refusal while using a stored one says nothing about the user it happened to.

const METADATA_ADDRESSES = new Set([
  ...METADATA_IPS,
  '169.254.169.254', // AWS, Google Cloud, Azure and most others
  '169.254.170.2', // AWS ECS task credentials
  '169.254.170.23', // AWS EKS pod credentials
]);

// They resolve only inside the provider's network, so no address check sees them.
const METADATA_HOSTNAMES = new Set([
  'metadata.goog',
  'metadata.google.internal',
  'instance-data.ec2.internal',
]);

// Also metadata names on some clouds, but just as often a Docker service.
const AMBIGUOUS_HOSTNAMES = new Set(['metadata', 'instance-data']);

interface InternalHost {
  kind: 'ssrf.metadata' | 'ssrf.internal' | 'ssrf.private';
  host: string;
}

const MAX_CONFIG_VALUES = 1000;
const logConfigFailure = logFirstFailure();

// Signals of the check running inside, for its caller to report or drop.
const held = new AsyncLocalStorage<AbuseSignal[]>();

/** Runs a check of a stored address: whoever triggers it didn't write it. */
export function withoutSsrfSignals<T>(fn: () => T): T {
  return held.run([], fn);
}

/** Runs a check, and only if it found something asks whose address it was. */
export async function withSsrfSignalsUnless<T>(
  isSomebodyElses: () => Promise<boolean>,
  fn: () => Promise<T>,
): Promise<T> {
  if (!abuseSignalsActive()) return fn();
  const signals: AbuseSignal[] = [];
  try {
    return await held.run(signals, fn);
  } finally {
    // Unknown counts as somebody else's.
    if (signals.length && !(await isSomebodyElses().catch(() => true))) {
      for (const signal of signals) emitAbuseSignal(signal);
    }
  }
}

/** Developers type localhost and private addresses by mistake; nobody types the rest. */
function kindOf(address: string): InternalHost['kind'] {
  if (
    ipaddr.isValid(address) &&
    METADATA_ADDRESSES.has(
      normaliseEmbeddedIpv4(ipaddr.parse(address)).toNormalizedString(),
    )
  )
    return 'ssrf.metadata';
  return isLinkLocalOrMetadataIp(address) || isExtraBlockedIp(address)
    ? 'ssrf.internal'
    : 'ssrf.private';
}

function emit(
  kind: InternalHost['kind'],
  address: string,
  host?: string,
): void {
  const signal = {
    kind,
    target: address,
    evidence: { address, ...(host && host !== address ? { host } : {}) },
  };
  const holder = held.getStore();
  if (holder) holder.push(signal);
  else emitAbuseSignal(signal);
}

/** Reports an address, or `localhost`, that a check just refused. */
export const reportRefusedAddress = neverThrows(
  (address: string, host?: string) => {
    if (abuseSignalsActive()) emit(kindOf(address), address, host);
  },
);

/** Judges a url by its literal host, without DNS. */
function internalHostOf(url: string): InternalHost | undefined {
  let host: string;
  try {
    // Also turns decimal, hex and octal IPv4 into dotted form.
    host = new URL(url.trim()).hostname
      .replace(/^\[|\]$/g, '')
      .replace(/\.$/, '')
      .toLowerCase();
  } catch {
    return undefined;
  }

  if (METADATA_HOSTNAMES.has(host)) return { kind: 'ssrf.metadata', host };
  if (AMBIGUOUS_HOSTNAMES.has(host)) return { kind: 'ssrf.private', host };
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    // First: `isBlockedIp` would also log these as a refused connection.
    isLinkLocalOrMetadataIp(host) ||
    isBlockedIp(host)
  )
    return { kind: kindOf(host), host };
  return undefined;
}

/** `typing`: the text is sent while it is typed, and `http://19` reads as 0.0.0.19. */
interface ReportOptions {
  typing?: boolean;
}

/** For a url about to be stored or fetched that no check in this request has refused. */
export const reportInternalUrlLiteral = neverThrows(
  (url: unknown, { typing }: ReportOptions = {}) => {
    if (!abuseSignalsActive() || typeof url !== 'string') return;
    const found = internalHostOf(url);
    if (!found || (typing && found.kind === 'ssrf.private')) return;
    emit(found.kind, found.host);
  },
);

function internalHostsIn(config: unknown): Map<string, InternalHost> {
  const found = new Map<string, InternalHost>();
  const queue: unknown[] = [config];
  for (let i = 0; i < queue.length && i < MAX_CONFIG_VALUES; i++) {
    const value = queue[i];
    if (typeof value === 'string') {
      const internal =
        /^\s*https?:\/\//i.test(value) && internalHostOf(value.slice(0, 2048));
      if (internal) found.set(internal.host, internal);
    } else if (value && typeof value === 'object') {
      queue.push(...Object.values(value).slice(0, MAX_CONFIG_VALUES));
    }
  }
  return found;
}

/**
 * Reports the internal hosts among a config's url values, except those that
 * `loadStored` (called only on a hit) returns: the request didn't add them.
 */
export async function reportInternalUrlsInConfig(
  config: unknown,
  loadStored?: () => unknown | Promise<unknown>,
  { typing }: ReportOptions = {},
): Promise<void> {
  if (!abuseSignalsActive()) return;
  try {
    const found = internalHostsIn(config);
    if (!found.size) return;
    const stored = internalHostsIn(await loadStored?.());
    for (const { kind, host } of found.values()) {
      if (typing && kind === 'ssrf.private') continue;
      if (!stored.has(host)) emit(kind, host);
    }
  } catch (e) {
    // detection must not affect the request
    logConfigFailure(e);
  }
}
