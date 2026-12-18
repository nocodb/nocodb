import fs from 'fs';
import Noco from '~/Noco';

// NC_DB, NC_DATA_DB*, NC_AUDIT_DB, DATABASE_URL, DATA_DATABASE_URL, the
// Redis URLs and the audit ClickHouse URL.
const ENV_DB_KEY =
  /^(NC_[A-Z0-9_]*DB[A-Z0-9_]*|[A-Z0-9_]*DATABASE_URL|NC_[A-Z0-9_]*(REDIS|CLICKHOUSE)[A-Z0-9_]*_URL|NC_THROTTLER_REDIS)$/;

let envConfigs: unknown[] | undefined;

/** Connection configs of NocoDB's own databases set through env, as knex-style configs. */
export function envDbConfigs(): unknown[] {
  if (envConfigs) return envConfigs;

  const configs: unknown[] = [];
  for (const [key, value] of Object.entries(process.env)) {
    if (!value || !ENV_DB_KEY.test(key)) continue;
    let raw = value.trim();
    if (key.endsWith('_JSON_FILE')) {
      try {
        raw = fs.readFileSync(raw, 'utf8').trim();
      } catch {
        continue;
      }
    }
    if (raw.startsWith('{')) {
      try {
        configs.push(JSON.parse(raw));
      } catch {
        // Malformed config fails when its connection opens.
      }
    } else if (/^(jdbc:)?[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
      configs.push({ connection: raw });
    }
  }

  envConfigs = configs;
  return configs;
}

/** Connection configs of the databases NocoDB itself runs on; user connections must not reach them. */
export async function getOwnDbConfigs(
  _opts: { skipUnreadable?: boolean } = {},
): Promise<unknown[]> {
  return [Noco.getConfig()?.meta?.db, ...envDbConfigs()];
}
