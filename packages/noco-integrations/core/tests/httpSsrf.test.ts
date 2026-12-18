import axios from 'axios';
import dns from 'dns';
import http from 'http';
import { syncBuiltinESMExports } from 'module';
import { Socket } from 'net';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createAxiosInstance } from '../src/utils/axios';
import {
  setExternalDbMetadataReporter,
  setExternalDbSsrfEnforcement,
} from '../src/utils/externalDbSsrf';
import {
  applySsrfCidrs,
  assertPlainHostname,
  guardedFetch,
} from '../src/utils/httpSsrf';
import type { AddressInfo, LookupFunction } from 'net';

const PUBLIC_IP = '93.184.216.34';
const HOSTS: Record<string, string> = {
  'public.test': PUBLIC_IP,
  'internal.test': '10.0.0.5',
  'metadata.test': '169.254.169.254',
};

let server: http.Server;
let port: number;
let hits: string[];

/** Runs the real guard, then sends the public address to the local server. */
function dialPublicLocally() {
  const connect = Socket.prototype.connect;
  vi.spyOn(Socket.prototype, 'connect').mockImplementation(function (
    this: Socket,
    ...args: unknown[]
  ) {
    const options = (Array.isArray(args[0]) ? args[0][0] : args[0]) as {
      lookup?: LookupFunction;
    };
    const lookup = options.lookup;
    if (lookup) {
      options.lookup = (host, opts, cb) =>
        lookup(host, opts, (err, address, family) => {
          const reroute = (ip: string) => (ip === PUBLIC_IP ? '127.0.0.1' : ip);
          cb(
            err,
            Array.isArray(address)
              ? address.map((a) => ({ ...a, address: reroute(a.address) }))
              : reroute(address),
            family,
          );
        });
    }
    return Reflect.apply(connect, this, args);
  });
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push(req.url ?? '');
    const target = new URL(req.url ?? '/', 'http://x').searchParams.get('to');
    if (target) res.writeHead(302, { location: target }).end();
    else res.end('ok');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  hits = [];
  vi.spyOn(dns, 'lookup').mockImplementation(((
    host: string,
    options: { all?: boolean },
    cb: (err: Error | null, address: unknown, family?: number) => void,
  ) => {
    const address = HOSTS[host] ?? '127.0.0.1';
    process.nextTick(() =>
      options.all ? cb(null, [{ address, family: 4 }]) : cb(null, address, 4),
    );
  }) as typeof dns.lookup);
  syncBuiltinESMExports();
  dialPublicLocally();
});

afterEach(() => {
  setExternalDbSsrfEnforcement(false);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  syncBuiltinESMExports();
});

const clients: Record<string, (url: string) => Promise<string>> = {
  axios: async (url) =>
    (await createAxiosInstance({ timeout: 2000 }).get(url)).data,
  fetch: async (url) => {
    const res = await guardedFetch(url, { signal: AbortSignal.timeout(2000) });
    return res.text();
  },
};

/** The guard's own refusal; a timeout or ECONNREFUSED does not count. */
async function expectBlocked(request: Promise<unknown>) {
  const error = await request.then(
    () => undefined,
    (e: Error & { cause?: Error }) => e,
  );
  expect(`${error?.message} ${error?.cause?.message}`).toContain(
    'Connection to internal hosts is not allowed',
  );
}

describe.each(Object.entries(clients))('%s SSRF guard', (_name, get) => {
  it.each([
    'http://169.254.169.254/latest/meta-data/',
    'https://169.254.169.254/',
    'http://169.254.170.2/v2/credentials',
    'http://172.17.0.1/',
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://0.0.0.0/',
    'http://localhost/',
    'http://[::1]/',
    'https://[::1]/',
    'http://[fd00:ec2::254]/',
    'http://[::ffff:169.254.169.254]/',
    'http://[::ffff:7f00:1]/',
    'http://[64:ff9b::a9fe:a9fe]/',
    'http://internal.test/',
    'https://metadata.test/',
  ])('blocks %s', async (url) => {
    await expectBlocked(get(url));
  });

  it('reaches a public host, also through a redirect', async () => {
    const url = `http://public.test:${port}`;
    expect(await get(`${url}/a`)).toBe('ok');
    expect(await get(`${url}/?to=${url}/b`)).toBe('ok');
    expect(hits).toContain('/b');
  });

  it.each(['http://127.0.0.1:PORT/in', 'http://internal.test/in'])(
    'blocks a public URL that redirects to %s',
    async (target) => {
      const to = target.replace('PORT', String(port));
      await expectBlocked(get(`http://public.test:${port}/?to=${to}`));
      expect(hits).toHaveLength(1);
    },
  );

  it('lets self-hosted opt out, but not cloud', async () => {
    vi.stubEnv('NC_DISABLE_SSRF_PROTECTION', 'true');
    expect(await get(`http://127.0.0.1:${port}/`)).toBe('ok');

    setExternalDbSsrfEnforcement(true);
    await expectBlocked(get(`http://127.0.0.1:${port}/`));
  });

  it('ignores the database-only opt-out', async () => {
    vi.stubEnv('NC_ALLOW_LOCAL_EXTERNAL_DBS', 'true');
    await expectBlocked(get(`http://127.0.0.1:${port}/`));
  });
});

describe('createAxiosInstance', () => {
  it("blocks a base URL whose '#' swallows the appended path", async () => {
    const client = createAxiosInstance({
      baseURL: 'http://169.254.169.254/latest/meta-data/#/api/v1',
    });
    await expectBlocked(client.get('/contacts'));
  });

  it('keeps the guard with a rate limit configured', async () => {
    const client = createAxiosInstance(
      {},
      { global: { maxRequests: 10, perMilliseconds: 1000 } },
    );
    await expectBlocked(client.get(`http://127.0.0.1:${port}/`));
  });

  it('does not let a proxy env, agent, proxy or socket path bypass it', async () => {
    const local = `http://127.0.0.1:${port}/`;
    // A reachable proxy would fetch the internal target for us.
    vi.stubEnv('http_proxy', `http://public.test:${port}`);
    const agent = new http.Agent();
    const client = createAxiosInstance({ httpAgent: agent });

    await expectBlocked(client.get('http://internal.test/'));
    await expectBlocked(client.get(local, { httpAgent: agent }));
    await expectBlocked(
      client.get('http://internal.test/', {
        proxy: { host: 'public.test', port },
      }),
    );
    await expectBlocked(
      client.get('http://public.test/', { socketPath: '/var/run/docker.sock' }),
    );
    expect(hits).toEqual([]);
  });
});

describe('assertPlainHostname', () => {
  it.each(['acme', 'acme-1', 'acme.freshdesk.com'])('accepts %s', (value) => {
    expect(assertPlainHostname(value, 'domain')).toBe(value);
  });

  it.each([
    '',
    'evil.com/',
    'evil.com#',
    'evil.com?',
    'a@b',
    'a:80',
    '[::1]',
    'a b',
    'a\n',
    '.a',
    '-a',
  ])('rejects %j', (value) => {
    expect(() => assertPlainHostname(value, 'domain')).toThrow(
      'Invalid domain',
    );
  });
});

/** The lists are read once, at load: load fresh copies under `env`. */
async function load(env: { blocked?: string; allowed?: string }) {
  vi.stubEnv('NC_SSRF_BLOCKED_CIDRS', env.blocked ?? '');
  vi.stubEnv('NC_SSRF_ALLOWED_CIDRS', env.allowed ?? '');
  vi.resetModules();
  const { createAxiosInstance } = await import('../src/utils/axios');
  const ssrf = await import('../src/utils/externalDbSsrf');
  const { applySsrfCidrs, guardedFetch } = await import(
    '../src/utils/httpSsrf'
  );
  // Wrapped twice, as when two packages share request-filtering-agent.
  const agent = applySsrfCidrs(applySsrfCidrs(new http.Agent()));
  const requests = {
    axios: (url: string) => createAxiosInstance({ timeout: 300 }).get(url),
    fetch: (url: string) =>
      guardedFetch(url, { signal: AbortSignal.timeout(300) }),
    agent: (url: string) =>
      axios.get(url, { httpAgent: agent, timeout: 300, proxy: false }),
  };
  return { ...ssrf, requests };
}

const REFUSED = /not allowed/;

async function expectRefused(request: Promise<unknown>) {
  const error = await request.then(
    () => undefined,
    (e: Error & { cause?: Error }) => e,
  );
  expect(`${error?.message} ${error?.cause?.message}`).toMatch(REFUSED);
}

describe('NC_SSRF_BLOCKED_CIDRS', () => {
  const RANGE = '203.0.114.0/24';

  it.each([
    ['203.0.114.0', true],
    ['203.0.114.255', true],
    ['::ffff:203.0.114.5', true],
    ['64:ff9b::cb00:7205', true],
    ['203.0.112.255', false],
    ['203.0.115.0', false],
    ['2606:4700::1111', false],
  ])('%s blocked: %s', async (ip, blocked) => {
    const { isBlockedLiteral } = await load({
      blocked: `${RANGE}, 2001:db8:1::/48`,
    });
    expect(isBlockedLiteral(ip)).toBe(blocked);
  });

  it('blocks nothing extra when unset', async () => {
    const { isBlockedLiteral } = await load({});
    expect(isBlockedLiteral('203.0.114.5')).toBe(false);
  });

  it.each(['203.0.114.5', 'blocked.test'])(
    'stops every client from dialing %s',
    async (host) => {
      HOSTS['blocked.test'] = '203.0.114.5';
      const { requests, assertExternalDbHostAllowed, connectGuardedSocket } =
        await load({ blocked: RANGE });
      for (const request of Object.values(requests)) {
        await expectRefused(request(`http://${host}/`));
      }
      await expectRefused(connectGuardedSocket({ host, port: 25 }));
      await expectRefused(assertExternalDbHostAllowed('203.0.114.5'));
    },
  );

  it('holds on cloud with the opt-out set', async () => {
    vi.stubEnv('NC_DISABLE_SSRF_PROTECTION', 'true');
    const { requests, setExternalDbSsrfEnforcement: enforce } = await load({
      blocked: RANGE,
    });
    enforce(true);
    await expectBlocked(requests.axios('http://203.0.114.5/'));
  });

  it.each([
    '203.0.114.0',
    '203.0.114.0/33',
    '203.0.114/24',
    'host/24',
    `${RANGE} 10.0.0.0/8`,
  ])('refuses to load with %j', async (cidrs) => {
    await expect(load({ blocked: cidrs })).rejects.toThrow(
      'NC_SSRF_BLOCKED_CIDRS',
    );
    await expect(load({ allowed: cidrs })).rejects.toThrow(
      'NC_SSRF_ALLOWED_CIDRS',
    );
  });
});

describe('NC_SSRF_ALLOWED_CIDRS', () => {
  it('opens the range on self-hosted, by address and by name', async () => {
    HOSTS['loopback.test'] = '127.0.0.1';
    const { requests, setExternalDbSsrfEnforcement: enforce } = await load({
      allowed: '127.0.0.0/8',
    });
    enforce(false);
    for (const request of Object.values(requests)) {
      await request(`http://127.0.0.1:${port}/ip`);
      await request(`http://loopback.test:${port}/name`);
      await expectRefused(request('http://internal.test/'));
      await expectRefused(request('http://[::1]/'));
    }
    expect(hits).toHaveLength(6);
  });

  it('opens localhost when both of its addresses are allowed', async () => {
    const {
      isBlockedLiteral,
      externalDbValidatingLookup: lookup,
      setExternalDbSsrfEnforcement: enforce,
    } = await load({ allowed: '127.0.0.0/8, ::1/128' });
    vi.spyOn(dns, 'lookup').mockImplementation(((
      _host: string,
      _options: unknown,
      cb: (err: null, records: object[]) => void,
    ) =>
      cb(null, [
        { address: '::1', family: 6 },
        { address: '127.0.0.1', family: 4 },
      ])) as unknown as typeof dns.lookup);
    const resolve = () =>
      new Promise((done) =>
        lookup('localhost', { all: true }, (err) => done(err)),
      );
    enforce(false);
    expect(isBlockedLiteral('::1')).toBe(false);
    expect(isBlockedLiteral('::')).toBe(true);
    expect(await resolve()).toBeNull();
    enforce(true);
    expect(isBlockedLiteral('::1')).toBe(true);
    expect(await resolve()).toBeInstanceOf(Error);
  });

  it.each([
    ['cloud', true],
    ['an edition that was never reported', undefined],
  ])('is ignored on %s', async (_name, isCloud) => {
    const { requests, setExternalDbSsrfEnforcement: enforce } = await load({
      allowed: '127.0.0.0/8',
    });
    if (isCloud !== undefined) enforce(isCloud);
    await expectRefused(requests.axios(`http://127.0.0.1:${port}/`));
    await expectRefused(requests.fetch(`http://127.0.0.1:${port}/`));
    expect(hits).toEqual([]);
  });

  it.each([
    ['10.0.0.5', false],
    ['::ffff:10.0.0.5', false],
    ['fd12::1', false],
    // NC_SSRF_BLOCKED_CIDRS wins
    ['10.1.0.5', true],
    ['::ffff:10.1.0.5', true],
    // link-local and metadata, also wrapped in IPv6
    ['169.254.169.254', true],
    ['::ffff:169.254.169.254', true],
    ['64:ff9b::a9fe:a9fe', true],
    ['2002:a9fe:a9fe::1', true],
    ['::ffff:0:a9fe:a9fe', true],
    ['0::169.254.169.254', true],
    ['2001::a9fe:a9fe', true],
    ['64:ff9b:1::a9fe:a9fe', true],
    ['fe80::1', true],
    ['fec0::1', true],
    ['fd00:ec2::254', true],
    ['100.100.100.200', true],
  ])('with everything allowed, %s blocked: %s', async (ip, blocked) => {
    const {
      isBlockedLiteral,
      isNonPublicIp,
      setExternalDbSsrfEnforcement: enforce,
    } = await load({ allowed: '0.0.0.0/0, ::/0', blocked: '10.1.0.0/16' });
    enforce(false);
    expect(isBlockedLiteral(ip)).toBe(blocked);
    expect(isNonPublicIp(ip)).toBe(blocked);
  });

  it('is named in the refusal on self-hosted only', async () => {
    const { requests, setExternalDbSsrfEnforcement: enforce } = await load({});
    enforce(false);
    const message = () =>
      requests.axios('http://10.0.0.5/').catch((e: Error) => e.message);
    expect(await message()).toContain('NC_SSRF_ALLOWED_CIDRS');
    enforce(true);
    expect(await message()).not.toContain('NC_SSRF');
  });
});

describe('metadata address report', () => {
  afterEach(() => setExternalDbMetadataReporter(undefined));

  it('reports a refused metadata address, and only that', async () => {
    setExternalDbSsrfEnforcement(true);
    const reported: string[] = [];
    setExternalDbMetadataReporter((addr) => reported.push(addr));

    await expect(guardedFetch('http://10.0.0.5')).rejects.toThrow();
    expect(reported).toEqual([]);

    await expect(guardedFetch('http://169.254.169.254')).rejects.toThrow();
    await expect(
      createAxiosInstance({}).get('http://169.254.169.254'),
    ).rejects.toThrow();
    expect(reported).toEqual(['169.254.169.254', '169.254.169.254']);

    const agent = applySsrfCidrs(new http.Agent());
    await new Promise((done) =>
      http.get('http://169.254.169.254', { agent }).on('error', done),
    );
    expect(reported).toHaveLength(3);
  });
});
