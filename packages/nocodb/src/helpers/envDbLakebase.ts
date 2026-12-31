/**
 * Databricks Lakebase OAuth for the databases configured by environment
 * (NC_DB, NC_DATA_DB, ...). Enterprise only: here a `lakebase` block fails
 * the boot instead of connecting without a password.
 */

const LAKEBASE_MARKER_KEY = 'lakebase';

/** Lifts `lakebase.*` keys a JDBC-style URL leaves flat on the connection. */
export function liftLakebaseUrlParams<T extends Record<string, any>>(
  connection: T,
): { connection: T; lakebase?: Record<string, unknown> } {
  let lakebase: Record<string, unknown> | undefined;
  const rest: Record<string, any> = {};
  for (const [key, value] of Object.entries(connection ?? {})) {
    const m = /^lakebase\.([A-Za-z]+)$/.exec(key);
    if (m) {
      lakebase = lakebase ?? {};
      lakebase[m[1]] = value;
    } else {
      rest[key] = value;
    }
  }
  return { connection: rest as T, lakebase };
}

/** Validates an env database config; `label` names the variable in errors. */
export function normalizeEnvDbConfig<T>(config: T, label: string): T {
  if (config && typeof config === 'object' && LAKEBASE_MARKER_KEY in config) {
    throw new Error(
      `${label}: Databricks Lakebase OAuth needs NocoDB Enterprise. Connect with a Postgres role and password instead`,
    );
  }
  return config;
}

/** The config with its credentials resolved, for a connection made outside the knex factory. */
export function withEnvDbCredentials<T>(config: T): T {
  return config;
}
