import {
  isDatabricksWorkspaceHost,
  isLakebaseHost,
  isUsableLakebaseToken,
  knexConfigFromLakebaseConfig,
  lakebaseAuthMethodMints,
  lakebaseBasicAuthorization,
  lakebaseConfigForAuthMethod,
  normalizeLakebaseHost,
  scrubLakebaseText,
} from './lakebaseUtils';
import {
  combinedSubTypeForClient,
  dataSourceClientOf,
  dataSourceKnexConfigOf,
  knexConfigFromSqlAuthConfig,
  supportsDataSourceUse,
} from './dataSourceIntegrationUtils';

const HOST = 'ep-quiet-sun-a1b2c3d4.database.us-west-2.cloud.databricks.com';

const oauth = {
  host: HOST,
  workspaceUrl: 'https://dbc-1234.cloud.databricks.com',
  endpoint: 'projects/p/branches/b/endpoints/e',
  clientId: '00000000-0000-0000-0000-000000000001',
  clientSecret: 'shh',
};

describe('knexConfigFromLakebaseConfig', () => {
  it('oauth_m2m (default): role is the client id, no password, top-level marker', () => {
    const k = knexConfigFromLakebaseConfig(oauth);
    expect(k).toEqual({
      client: 'pg',
      connection: {
        host: HOST,
        port: 5432,
        database: 'databricks_postgres',
        user: oauth.clientId,
        ssl: { rejectUnauthorized: true },
      },
      lakebase: {
        authMethod: 'oauth_m2m',
        workspaceUrl: oauth.workspaceUrl,
        endpoint: oauth.endpoint,
        clientId: oauth.clientId,
        clientSecret: 'shh',
      },
    });
    expect('password' in k.connection).toBe(false);
    expect(k.connection.lakebase).toBeUndefined();
  });

  it('password mode: plain pg with user/password and no marker', () => {
    const k = knexConfigFromLakebaseConfig({
      host: HOST,
      authMethod: 'password',
      username: 'me@corp.com',
      password: ' p w ',
      port: '6543',
      database: 'app',
    });
    expect(k).toEqual({
      client: 'pg',
      connection: {
        host: HOST,
        port: 6543,
        database: 'app',
        user: 'me@corp.com',
        password: ' p w ',
        ssl: { rejectUnauthorized: true },
      },
    });
    expect(k.lakebase).toBeUndefined();
  });

  it('always verifies TLS, with a pasted CA when given', () => {
    const k = knexConfigFromLakebaseConfig({
      ...oauth,
      sslCa: ' PEM ',
      sslMode: 'no',
    } as any);
    expect(k.connection.ssl).toEqual({ rejectUnauthorized: true, ca: 'PEM' });
  });

  it('schema becomes searchPath; a pooler host dials direct', () => {
    const k = knexConfigFromLakebaseConfig({
      ...oauth,
      host: ' EP-Quiet-Sun-a1b2c3d4-POOLER.database.us-west-2.cloud.databricks.com ',
      schema: ' sales ',
    });
    expect(k.searchPath).toEqual(['sales']);
    expect(k.connection.host).toBe(HOST);
  });

  it('falls back to the default port on junk', () => {
    expect(
      knexConfigFromLakebaseConfig({ ...oauth, port: 'x' }).connection.port
    ).toBe(5432);
  });
});

describe('normalizeLakebaseHost', () => {
  it('rewrites -pooler to the direct endpoint and lowercases', () => {
    expect(
      normalizeLakebaseHost(
        '  EP-quiet-sun-a1b2c3d4-pooler.database.us-west-2.cloud.databricks.com/ '
      )
    ).toBe(HOST);
    expect(
      normalizeLakebaseHost(
        'ep-quiet-sun-a1b2c3d4-ro.database.us-west-2.cloud.databricks.com'
      )
    ).toBe('ep-quiet-sun-a1b2c3d4-ro.database.us-west-2.cloud.databricks.com');
  });

  it.each([
    ['', /required/],
    ['postgresql://u:p@h/db', /plain hostname/],
    ['https://' + HOST, /plain hostname/],
    [HOST + '/db', /path/],
    ['u@' + HOST, /credentials/],
    [HOST + ':5432', /port/],
    [HOST + '?sslmode=require', /query options/],
    [HOST + '#x', /query options/],
    ['ep a.database.us-west-2.cloud.databricks.com', /query options/],
  ])('rejects %p', (input, message) => {
    expect(() => normalizeLakebaseHost(input)).toThrow(message);
  });
});

describe('normalizeLakebaseHost outside Databricks', () => {
  it('leaves a -pooler label alone on other domains', () => {
    expect(normalizeLakebaseHost('ep-a-pooler.example.com')).toBe(
      'ep-a-pooler.example.com'
    );
  });
});

describe('isLakebaseHost', () => {
  it.each([
    HOST,
    'ep-quiet-sun-a1b2c3d4-ro.database.us-west-2.cloud.databricks.com',
    'ep-quiet-sun-a1b2c3d4-pooler.database.us-west-2.cloud.databricks.com',
    'ep-x.database.eastus2.azuredatabricks.net',
    'ep-x.database.us-central1.gcp.databricks.com',
    'instance-0a1b2c3d-1111-2222-3333-444455556666.database.cloud.databricks.com',
    'EP-X.DATABASE.US-WEST-2.CLOUD.DATABRICKS.COM.',
  ])('accepts %s', (host) => {
    expect(isLakebaseHost(host)).toBe(true);
  });

  it.each([
    '',
    undefined,
    'db.example.com',
    'dbc-1234.cloud.databricks.com',
    'ep-x.database.us-west-2.cloud.databricks.com.evil.com',
    'ep-x.database.us-west-2.notdatabricks.com',
    'instance-nope.database.cloud.databricks.com',
    // Kelvin sign: lowercases to an ASCII `k`.
    'ep-\u212a.database.us-west-2.cloud.databricks.com',
    'ep-x.database.us-west-2.cloud.databric\u212as.com',
  ])('rejects %p', (host) => {
    expect(isLakebaseHost(host)).toBe(false);
  });
});

describe('isDatabricksWorkspaceHost', () => {
  it('allows only Databricks workspace domains', () => {
    expect(isDatabricksWorkspaceHost('dbc-1234.cloud.databricks.com')).toBe(
      true
    );
    expect(isDatabricksWorkspaceHost('adb-1.2.azuredatabricks.net')).toBe(true);
    expect(isDatabricksWorkspaceHost('1.2.gcp.databricks.com')).toBe(true);
    expect(isDatabricksWorkspaceHost('cloud.databricks.com')).toBe(false);
    expect(isDatabricksWorkspaceHost('evil.com')).toBe(false);
    expect(isDatabricksWorkspaceHost('x.cloud.databricks.com.evil.com')).toBe(
      false
    );
    expect(isDatabricksWorkspaceHost('dbc-1.cloud.databric\u212as.com')).toBe(
      false
    );
  });
});

describe('lakebase as a combined data source', () => {
  it('is a pg data-source sub_type, but pg still creates postgres', () => {
    expect(supportsDataSourceUse('auth', 'lakebase')).toBe(true);
    expect(
      dataSourceClientOf({
        type: 'auth',
        sub_type: 'lakebase',
        meta: { dataSource: true },
      })
    ).toBe('pg');
    expect(combinedSubTypeForClient('pg')).toBe('postgres');
  });

  it('dataSourceKnexConfigOf dispatches by sub_type', () => {
    expect(dataSourceKnexConfigOf('lakebase', oauth)).toEqual(
      knexConfigFromLakebaseConfig(oauth)
    );
    expect(
      dataSourceKnexConfigOf('lakebase', oauth, 'pg').lakebase
    ).toBeDefined();

    const sql = { host: 'h', username: 'u', password: 'p', schema: 's' };
    expect(dataSourceKnexConfigOf('postgres', sql)).toEqual(
      knexConfigFromSqlAuthConfig('pg', sql)
    );
    expect(dataSourceKnexConfigOf('mysql', sql).client).toBe('mysql2');
    expect(dataSourceKnexConfigOf(undefined, sql, 'pg')).toEqual(
      knexConfigFromSqlAuthConfig('pg', sql)
    );
  });
});

describe('lakebaseConfigForAuthMethod', () => {
  const both = { ...oauth, username: 'nocodb_pw', password: 'pw-secret' };

  it('password mode drops the service principal fields', () => {
    expect(
      lakebaseConfigForAuthMethod({ ...both, authMethod: 'password' })
    ).toEqual({
      host: HOST,
      authMethod: 'password',
      username: 'nocodb_pw',
      password: 'pw-secret',
    });
  });

  it('oauth (explicit or default) drops the username and password', () => {
    for (const authMethod of ['oauth_m2m', undefined] as const) {
      const out = lakebaseConfigForAuthMethod({ ...both, authMethod });
      expect(out).not.toHaveProperty('username');
      expect(out).not.toHaveProperty('password');
      expect(out.clientSecret).toBe('shh');
    }
  });
});

describe('Lakebase secrets in remote text', () => {
  const id = 'sp-id';
  const secret = 'p@ss/w+rd=Ünïcode';
  const b64 = (v: string) => Buffer.from(v, 'utf8').toString('base64');
  const encoded = `${encodeURIComponent(id)}:${encodeURIComponent(secret)}`;

  it('builds the Basic header from form-encoded parts', () => {
    expect(lakebaseBasicAuthorization(id, secret)).toBe(
      `Basic ${b64(encoded)}`
    );
  });

  it('masks a secret raw, URL-encoded and base64, and the Basic value', () => {
    const text = [
      secret,
      encodeURIComponent(secret),
      b64(secret),
      b64(secret).replace(/=+$/, ''),
      b64(encoded),
      b64(`${id}:${secret}`),
      'Bearer eyJhbGciOi.abc.def',
      'refresh_token=rt-1234',
      '"code_verifier":"cv-5678"',
      'extra-code-9999',
    ].join(' | ');
    const out = scrubLakebaseText(text, {
      clientId: id,
      clientSecret: secret,
      secrets: ['extra-code-9999'],
    });
    for (const leaked of [
      secret,
      encodeURIComponent(secret),
      b64(secret),
      b64(encoded),
      b64(`${id}:${secret}`),
      'eyJhbGciOi',
      'rt-1234',
      'cv-5678',
      'extra-code-9999',
    ]) {
      expect(out).not.toContain(leaked);
    }
  });

  describe('echoed in other encodings', () => {
    const sec = `dose$a+b/c=d.e*(x)?[y]^z|w\\q "~!'`;
    const form = new URLSearchParams([['', sec]]).toString().slice(1);
    const lowerHex = (v: string) =>
      v.replace(/%[0-9A-F]{2}/g, (m) => m.toLowerCase());
    it.each([
      ['lower-case %xx', lowerHex(encodeURIComponent(sec))],
      ['form-encoded', form],
      ['form-encoded, lower-case %xx', lowerHex(form)],
      ['JSON-escaped', JSON.stringify(sec).slice(1, -1)],
      ['with a newline for a space', sec.replace(' ', '\n')],
      ['with a tab and spaces for a space', sec.replace(' ', '\t  ')],
      ['form-encoded Basic pair', b64(`${id}:${form}`)],
    ])('masks it %s', (_name, echoed) => {
      const out = scrubLakebaseText(`x ${echoed} y`, {
        clientId: id,
        clientSecret: sec,
      });
      expect(out).toBe('x *** y');
    });

    it('masks a secret holding a newline when echoed with a space', () => {
      const out = scrubLakebaseText('x line-one line-two y', {
        secrets: ['line-one\nline-two'],
      });
      expect(out).toBe('x *** y');
    });
  });

  it.each([
    ['token=eyJhbGciOiJ.x.y', 'token=***'],
    ['code=abc123&state=1', 'code=***&state=1'],
    ['password=hunter2xx', 'password=***'],
    ['{"password": "hunter 2"}', '{"password": "***"}'],
    ['{"token":"a\\"b"}', '{"token":"***"}'],
    ['{"code": 123456}', '{"code": ***}'],
  ])('masks the parameter in %s', (text, expected) => {
    expect(scrubLakebaseText(text)).toBe(expected);
  });

  it.each([
    'Invalid token for this workspace',
    'error code 403: password login is disabled',
    'token: expired',
    '{"error_code":"PERMISSION_DENIED"}',
  ])('leaves ordinary words alone in %p', (text) => {
    expect(scrubLakebaseText(text)).toBe(text);
  });

  it('drops control characters and bounds the length', () => {
    const out = scrubLakebaseText(`a\u0000b\r\n${'x'.repeat(400)}`);
    expect(out).not.toMatch(/[\u0000-\u001f]/);
    expect(out.length).toBe(301);
  });

  it('accepts only a bounded credential without control characters', () => {
    expect(isUsableLakebaseToken('eyJ.abc.def')).toBe(true);
    for (const bad of [
      '',
      'a\u0000b',
      'a\nb',
      'x'.repeat(8193),
      42,
      undefined,
    ]) {
      expect(isUsableLakebaseToken(bad)).toBe(false);
    }
  });

  it('treats every method but password as minting', () => {
    expect(lakebaseAuthMethodMints('password')).toBe(false);
    for (const m of ['oauth_m2m', 'oauth_u2m', undefined]) {
      expect(lakebaseAuthMethodMints(m)).toBe(true);
    }
  });
});
