import { ClientType } from '~/lib/enums';
import { isSecretRef } from '~/lib/vault';
import type { VaultSecretRef } from '~/lib/vault';

/** Auth sub_type of a Databricks Lakebase connection. */
export const LAKEBASE_SUB_TYPE = 'lakebase';

export const LAKEBASE_DEFAULT_PORT = 5432;

export const LAKEBASE_DEFAULT_DATABASE = 'databricks_postgres';

export type LakebaseAuthMethod = 'oauth_m2m' | 'password';

/** Shared by the backend minting helper and the integration package. */
export const LAKEBASE_OIDC_TOKEN_PATH = '/oidc/v1/token';
export const LAKEBASE_POSTGRES_CREDENTIALS_PATH =
  '/api/2.0/postgres/credentials';
/** OAuth M2M scope for minting a Lakebase credential; a scoped secret must include it. */
export const LAKEBASE_OAUTH_SCOPE = 'postgres';
/** A credential is refreshed this long before Databricks expires it. */
export const LAKEBASE_TOKEN_REFRESH_MARGIN_MS = 10 * 60_000;
/** For a missing or unparseable `expire_time`; must exceed the refresh margin. */
export const LAKEBASE_FALLBACK_TOKEN_LIFETIME_MS = 15 * 60_000;
/** Databricks documents a one-hour lifetime; a skewed `expire_time` is capped. */
export const LAKEBASE_MAX_TOKEN_LIFETIME_MS = 60 * 60_000;
export const LAKEBASE_TOKEN_REQUEST_TIMEOUT_MS = 15_000;

/** A minted credential longer than this, or with a control character, is refused. */
export const LAKEBASE_MAX_TOKEN_LENGTH = 8192;

/** Every method but `password` mints a Databricks credential for the host. */
export const lakebaseAuthMethodMints = (authMethod?: unknown): boolean =>
  authMethod !== 'password';

export const LAKEBASE_OAUTH_HOST_MESSAGE =
  'OAuth sign-in connects only to a Databricks Lakebase endpoint host, e.g. ep-quiet-sun-a1b2c3d4.database.us-west-2.cloud.databricks.com. Use password sign-in for any other Postgres host';

/** The config fields that belong to each auth method. */
export const LAKEBASE_AUTH_METHOD_FIELDS: Readonly<
  Record<LakebaseAuthMethod, readonly string[]>
> = {
  oauth_m2m: ['workspaceUrl', 'endpoint', 'clientId', 'clientSecret'],
  password: ['username', 'password'],
};

/** `config` without the fields of the auth method it does not use. */
export function lakebaseConfigForAuthMethod<T extends Record<string, any>>(
  config: T
): T {
  if (!config || typeof config !== 'object') return config;
  const unused =
    config.authMethod === 'password'
      ? LAKEBASE_AUTH_METHOD_FIELDS.oauth_m2m
      : LAKEBASE_AUTH_METHOD_FIELDS.password;
  const out: Record<string, any> = { ...config };
  for (const key of unused) delete out[key];
  return out as T;
}

/** The flat config a Lakebase auth integration stores. */
export interface LakebaseAuthConfig {
  /** Direct host; a pasted `-pooler` host is rewritten to direct. */
  host: string;
  port?: number | string;
  database?: string;
  schema?: string;
  /** Absent means `oauth_m2m`. */
  authMethod?: LakebaseAuthMethod;
  // password mode
  username?: string;
  password?: string | VaultSecretRef;
  // oauth_m2m mode
  workspaceUrl?: string;
  /** `projects/<p>/branches/<b>/endpoints/<e>` */
  endpoint?: string;
  /** Service principal application id, also the Postgres role name. */
  clientId?: string;
  clientSecret?: string | VaultSecretRef;
  sslCa?: string | VaultSecretRef;
}

/**
 * Top-level knex-config marker for an OAuth connection: what the backend needs
 * to mint the Postgres password. Top-level so it never reaches the driver.
 */
export interface LakebaseKnexMarker {
  authMethod: 'oauth_m2m';
  workspaceUrl?: string;
  endpoint?: string;
  clientId?: string;
  clientSecret?: string | VaultSecretRef;
}

// GovCloud (cloud.databricks.us) and DoD (cloud.databricks.mil) are not supported yet.
const DATABRICKS_DOMAINS =
  '(?:cloud\\.databricks\\.com|azuredatabricks\\.net|gcp\\.databricks\\.com)';

const LAKEBASE_HOST_PATTERNS: readonly RegExp[] = [
  // ep-<name>[-ro|-pooler].database.<region>.<domain>
  new RegExp(
    `^ep-[a-z0-9-]+\\.database\\.(?:[a-z0-9-]+\\.)?${DATABRICKS_DOMAINS}$`
  ),
  // Provisioned (legacy) instances.
  new RegExp(
    `^instance-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.database\\.(?:[a-z0-9-]+\\.)?${DATABRICKS_DOMAINS}$`
  ),
];

const WORKSPACE_HOST_PATTERN = new RegExp(
  `^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+${DATABRICKS_DOMAINS}$`
);

const POOLER_LABEL = /^(ep-[a-z0-9-]+?)-pooler\./;

const EXAMPLE_HOST =
  'ep-quiet-sun-a1b2c3d4.database.us-west-2.cloud.databricks.com';

const hostOf = (host: unknown) =>
  typeof host === 'string' ? host.trim().toLowerCase().replace(/\.$/, '') : '';

/** `hostOf`, or '' for non-ASCII input: Unicode can lowercase into ASCII (`\u212a` → `k`). */
const asciiHostOf = (host: unknown) =>
  // eslint-disable-next-line no-control-regex
  typeof host === 'string' && /^[\x00-\x7f]*$/.test(host) ? hostOf(host) : '';

/** Whether `host` is a Lakebase Postgres endpoint (direct, `-ro` or `-pooler`). */
export function isLakebaseHost(host?: string | null): boolean {
  const h = asciiHostOf(host);
  return !!h && LAKEBASE_HOST_PATTERNS.some((re) => re.test(h));
}

/** Whether `host` is a Databricks workspace host the token calls may reach. */
export function isDatabricksWorkspaceHost(host?: string | null): boolean {
  const h = asciiHostOf(host);
  return !!h && WORKSPACE_HOST_PATTERN.test(h);
}

/** `ep-x-pooler.…` → `ep-x.…`: PgBouncer breaks session state NocoDB relies on. */
const toDirectHost = (host: string) => host.replace(POOLER_LABEL, '$1.');

/**
 * Validate and normalize a pasted Lakebase host: a bare hostname, lowercased,
 * with a `-pooler` endpoint rewritten to the direct one. Throws on a scheme,
 * path, credentials or port.
 */
export function normalizeLakebaseHost(host?: string | null): string {
  const trimmed = typeof host === 'string' ? host.trim() : '';

  if (!trimmed) {
    throw new Error(
      `Host is required - it is the database endpoint's Postgres hostname, e.g. ${EXAMPLE_HOST}`
    );
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    throw new Error(
      `Host must be a plain hostname, not a URL or connection string, e.g. ${EXAMPLE_HOST}`
    );
  }

  const rest = trimmed.replace(/\/+$/, '');

  if (rest.includes('/')) {
    throw new Error(
      `Host must not include a path - enter only the endpoint hostname, e.g. ${EXAMPLE_HOST}`
    );
  }
  if (rest.includes('@')) {
    throw new Error('Host must not include credentials');
  }
  if (rest.includes(':')) {
    throw new Error(
      'Host must not include a port - set the port in the Port field'
    );
  }

  if (!/^[a-zA-Z0-9.-]+$/.test(rest)) {
    throw new Error(
      `Host must be a plain hostname, without spaces or query options, e.g. ${EXAMPLE_HOST}`
    );
  }

  const lower = rest.toLowerCase();
  return isLakebaseHost(lower) ? toDirectHost(lower) : lower;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const pem = (v: unknown) => (isSecretRef(v) ? v : str(v) || undefined);

const portOf = (port: unknown): number => {
  const n = Number(port);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : LAKEBASE_DEFAULT_PORT;
};

/**
 * The knex config a Lakebase auth config connects with, for both the app
 * connection and a base data source. TLS is always verified. In `oauth_m2m`
 * mode there is no password: the top-level `lakebase` marker carries what the
 * backend mints it from. Does not throw; validation is the form's job.
 */
export function knexConfigFromLakebaseConfig(
  config: LakebaseAuthConfig | null | undefined
): Record<string, any> {
  const cfg = (config ?? {}) as LakebaseAuthConfig;
  const isPassword = cfg.authMethod === 'password';

  const ssl: Record<string, unknown> = { rejectUnauthorized: true };
  const ca = pem(cfg.sslCa);
  if (ca) ssl.ca = ca;

  const connection: Record<string, unknown> = {
    host: toDirectHost(hostOf(cfg.host)),
    port: portOf(cfg.port),
    database: str(cfg.database) || LAKEBASE_DEFAULT_DATABASE,
    user: isPassword ? str(cfg.username) : str(cfg.clientId),
    ssl,
  };
  // Secrets are kept verbatim (no trim): whitespace can be part of them.
  if (isPassword) connection.password = cfg.password;

  const knexConfig: Record<string, any> = { client: ClientType.PG, connection };

  const schema = str(cfg.schema);
  if (schema) knexConfig.searchPath = [schema];

  if (!isPassword) {
    const marker: LakebaseKnexMarker = {
      authMethod: 'oauth_m2m',
      workspaceUrl: str(cfg.workspaceUrl),
      endpoint: str(cfg.endpoint),
      clientId: str(cfg.clientId),
      clientSecret: cfg.clientSecret,
    };
    knexConfig.lakebase = marker;
  }

  return knexConfig;
}

/** Whether a minted credential is safe to hand pg as a password. */
export function isUsableLakebaseToken(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    token.length > 0 &&
    token.length <= LAKEBASE_MAX_TOKEN_LENGTH &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(token)
  );
}

function base64Of(value: string): string {
  let binary = '';
  for (const byte of new TextEncoder().encode(value)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** `id:secret` with each part form-encoded (RFC 6749 §2.3.1), before base64. */
const basicCredentials = (clientId: string, clientSecret: string) =>
  `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`;

/** The OAuth client authentication header for the token endpoint. */
export function lakebaseBasicAuthorization(
  clientId: string,
  clientSecret: string
): string {
  return `Basic ${base64Of(basicCredentials(clientId, clientSecret))}`;
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]+/g;

/** Control characters to spaces, whitespace runs to one space. */
const normalizeWhitespace = (s: string) =>
  s.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ');

const lowerPercent = (s: string) =>
  s.replace(/%[0-9A-F]{2}/g, (m) => m.toLowerCase());

/** `application/x-www-form-urlencoded`, as URLSearchParams writes it. */
const formEncode = (s: string) =>
  new URLSearchParams([['', s]]).toString().slice(1);

/**
 * The forms a secret can take in an echoed error: raw, URL- and form-encoded
 * (either hex case), JSON-escaped, base64; each whitespace-normalised too.
 */
function secretForms(secret: string): string[] {
  const forms = new Set<string>();
  for (const s of new Set([secret, normalizeWhitespace(secret)])) {
    const encoded = [encodeURIComponent(s), formEncode(s)];
    forms.add(s);
    forms.add(JSON.stringify(s).slice(1, -1));
    for (const enc of encoded) {
      forms.add(enc);
      forms.add(lowerPercent(enc));
    }
    for (const form of [s, ...encoded]) {
      const b64 = base64Of(form);
      forms.add(b64);
      forms.add(b64.replace(/=+$/, ''));
      forms.add(b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
    }
  }
  return [...forms].map(normalizeWhitespace);
}

const SECRET_PARAM =
  /("?(?:client_secret|code_verifier|refresh_token|access_token|id_token|assertion)"?\s*[:=]\s*"?)[^"&\s,;}]+/gi;

/** Generic credential names: masked only as `key=value` or a JSON `"key": value`. */
const CREDENTIAL_NAMES = 'token|code|password';
const CREDENTIAL_JSON_STRING = new RegExp(
  `("(?:${CREDENTIAL_NAMES})"\\s*:\\s*")(?:\\\\.|[^"\\\\])*`,
  'gi'
);
const CREDENTIAL_PARAM = new RegExp(
  `(\\b(?:${CREDENTIAL_NAMES})"?\\s*=\\s*"?|"(?:${CREDENTIAL_NAMES})"\\s*:\\s*)[^"&\\s,;}]+`,
  'gi'
);

/**
 * Remote (Databricks or driver) text made safe to show: the given secrets in
 * any of their forms, the Basic value of `clientId:clientSecret`, bearer and
 * basic credentials and token parameters are masked; bounded to `max` chars.
 */
export function scrubLakebaseText(
  text: unknown,
  opts: {
    secrets?: readonly (string | null | undefined)[];
    clientId?: string;
    clientSecret?: string;
    max?: number;
  } = {}
): string {
  // Normalised first, so a secret echoed with other whitespace still matches.
  let out = normalizeWhitespace(typeof text === 'string' ? text : '');
  const secrets = [...(opts.secrets ?? [])];
  if (opts.clientSecret) {
    secrets.push(opts.clientSecret);
    if (opts.clientId) {
      secrets.push(
        `${opts.clientId}:${opts.clientSecret}`,
        basicCredentials(opts.clientId, opts.clientSecret),
        `${formEncode(opts.clientId)}:${formEncode(opts.clientSecret)}`
      );
    }
  }
  const forms = [
    ...new Set(
      secrets
        .filter((s): s is string => typeof s === 'string' && s.length >= 4)
        .flatMap(secretForms)
        .filter((form) => form.trim().length >= 4)
    ),
  ].sort((a, b) => b.length - a.length);
  for (const form of forms) out = out.split(form).join('***');

  out = out
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***')
    .replace(SECRET_PARAM, '$1***')
    .replace(CREDENTIAL_JSON_STRING, '$1***')
    .replace(CREDENTIAL_PARAM, '$1***')
    .trim();
  const max = opts.max ?? 300;
  return out.length > max ? `${out.slice(0, max)}…` : out;
}
