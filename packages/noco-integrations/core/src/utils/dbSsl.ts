import { SSLUsage } from 'nocodb-sdk';
import {
  buildSqlAuthSsl,
  knexConfigFromSqlAuthConfig,
  sslModeFromConfig,
} from 'nocodb-sdk';
import type {
  KnexSqlSslValue,
  SqlAuthConnectionConfig,
  SqlSslConfig,
} from 'nocodb-sdk';

// The SSL mode vocabulary and its knex mapping live in the SDK so that the DB
// auth integrations and the built-in "Database" data-source form resolve a
// mode the same way. They used to carry separate implementations that
// disagreed about `Preferred`: this one did not verify the server, the form
// did.
export { SSLUsage, buildSqlAuthSsl, sslModeFromConfig };
export type { KnexSqlSslValue, SqlAuthConnectionConfig };

// One connection definition for an SQL auth integration: the app connection
// and a base data source on the same row both build it here.
export { knexConfigFromSqlAuthConfig };

/** @deprecated use `SqlSslConfig` from `nocodb-sdk`. */
export type SqlAuthSslConfig = SqlSslConfig;

// Databricks Lakebase: the same knex config for the app connection and a base
// data source; `dataSourceKnexConfigOf` routes a combined row by sub_type.
export {
  dataSourceKnexConfigOf,
  isDatabricksWorkspaceHost,
  isLakebaseHost,
  isUsableLakebaseToken,
  knexConfigFromLakebaseConfig,
  lakebaseAuthMethodMints,
  lakebaseBasicAuthorization,
  LAKEBASE_DEFAULT_DATABASE,
  LAKEBASE_DEFAULT_PORT,
  LAKEBASE_FALLBACK_TOKEN_LIFETIME_MS,
  LAKEBASE_MAX_TOKEN_LENGTH,
  LAKEBASE_MAX_TOKEN_LIFETIME_MS,
  LAKEBASE_OAUTH_HOST_MESSAGE,
  LAKEBASE_OAUTH_SCOPE,
  LAKEBASE_OIDC_TOKEN_PATH,
  LAKEBASE_POSTGRES_CREDENTIALS_PATH,
  LAKEBASE_SUB_TYPE,
  LAKEBASE_TOKEN_REFRESH_MARGIN_MS,
  LAKEBASE_TOKEN_REQUEST_TIMEOUT_MS,
  normalizeLakebaseHost,
  scrubLakebaseText,
} from 'nocodb-sdk';
export type {
  LakebaseAuthConfig,
  LakebaseAuthMethod,
  LakebaseKnexMarker,
} from 'nocodb-sdk';
