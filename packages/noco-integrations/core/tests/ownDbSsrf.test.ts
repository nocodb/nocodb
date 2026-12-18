import dns from 'dns';
import { syncBuiltinESMExports } from 'module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ownDbValidatingLookup,
  setExternalDbOwnAddressResolver,
  setExternalDbSsrfEnforcement,
  withExternalDbSsrfProtection,
} from '../src/utils/externalDbSsrf';
import type { LookupAddress } from 'dns';

// TEST-NET-3 (public space, not in a blocked range): stands in for one of ours.
const OWN_IP = '203.0.113.7';
const PUBLIC_IP = '93.184.216.34';

const HOSTS: Record<string, string> = {
  'public.test': PUBLIC_IP,
  // A name whose answer is one of ours; a CNAME to one resolves the same way.
  'alias.test': OWN_IP,
};

function stubDns() {
  vi.spyOn(dns, 'lookup').mockImplementation(((
    host: string,
    options: unknown,
    callback: (...args: unknown[]) => void,
  ) => {
    const cb = typeof options === 'function' ? options : callback;
    const ip = HOSTS[host];
    if (!ip)
      return cb(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }));
    if ((options as { all?: boolean })?.all) {
      cb(null, [{ address: ip, family: 4 }] as LookupAddress[]);
    } else {
      cb(null, ip, 4);
    }
  }) as typeof dns.lookup);
  // The module reads `lookup` through its named ESM import.
  syncBuiltinESMExports();
}

/** Resolves with the address the lookup hands back, rejects with its error. */
function lookup(host: string): Promise<string> {
  return new Promise((resolve, reject) => {
    ownDbValidatingLookup(host, { all: false } as any, (err, address) =>
      err ? reject(err) : resolve(address as string),
    );
  });
}

/** Rejects with the socket error of a pg connect to `host`. */
function pgConnectError(host: string): Promise<Error> {
  const config = withExternalDbSsrfProtection({
    client: 'pg',
    connection: { host, port: 5432 },
  });
  const socket = (config.connection as { stream: () => any }).stream();
  return new Promise((resolve) => {
    socket.once('error', resolve);
    socket.connect(5432, host);
  });
}

describe('integrations: NocoDB own database addresses', () => {
  beforeEach(() => {
    setExternalDbSsrfEnforcement(true);
    stubDns();
  });

  afterEach(() => {
    setExternalDbOwnAddressResolver(undefined);
    setExternalDbSsrfEnforcement(false);
    vi.restoreAllMocks();
    syncBuiltinESMExports();
  });

  it('refuses an IP literal of one of our hosts', async () => {
    setExternalDbOwnAddressResolver(async () => [OWN_IP]);
    const err = await pgConnectError(OWN_IP);
    expect((err as NodeJS.ErrnoException).code).toBe('EACCES');
  });

  it('refuses a hostname that resolves to one of our addresses', async () => {
    setExternalDbOwnAddressResolver(async () => [OWN_IP]);
    await expect(lookup('alias.test')).rejects.toMatchObject({
      code: 'EACCES',
    });
  });

  it('allows an ordinary external host', async () => {
    setExternalDbOwnAddressResolver(async () => [OWN_IP]);
    await expect(lookup('public.test')).resolves.toBe(PUBLIC_IP);
  });

  it('fails closed when our addresses have never been resolved', async () => {
    setExternalDbOwnAddressResolver(async () => {
      throw new Error('own database addresses unavailable');
    });
    await expect(lookup('public.test')).rejects.toMatchObject({
      code: 'EACCES',
    });
  });

  it('keeps the last known addresses when a later refresh fails', async () => {
    let fail = false;
    setExternalDbOwnAddressResolver(async () => {
      if (fail) throw new Error('DNS failure');
      return [OWN_IP];
    });
    await expect(lookup('public.test')).resolves.toBe(PUBLIC_IP);

    // Force the TTL to lapse so the next lookup refreshes, and make that refresh fail.
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    fail = true;
    await expect(lookup('alias.test')).rejects.toMatchObject({
      code: 'EACCES',
    });
  });
});
