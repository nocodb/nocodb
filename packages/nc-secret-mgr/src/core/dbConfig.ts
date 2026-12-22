// Meta DB URL handling, ported from nocodb's src/utils/nc-config so the tool
// does not bundle the backend. Keep the two in step when either changes.
import fs from 'fs';
import path from 'path';
import { URL } from 'url';
import { promisify } from 'util';
import parseDbUrl from 'parse-database-url';
import { NcError } from './NcError';

const driverClientMapping = {
  mysql: 'mysql2',
  mariadb: 'mysql2',
  postgres: 'pg',
  postgresql: 'pg',
  sqlite: 'sqlite3',
  oracle: 'oracledb',
};

const defaultClientPortMapping = {
  mysql: 3306,
  mysql2: 3306,
  postgres: 5432,
  pg: 5432,
  mssql: 1433,
  oracledb: 1521,
};

const defaultConnectionConfig: any = { dateStrings: true };

const defaultConnectionOptions = {
  pool: { min: 0, max: Number(process.env.NC_DB_POOL_MAX) || 10 },
};

const knownQueryParams = [
  { parameter: 'database', aliases: ['d', 'db'] },
  { parameter: 'password', aliases: ['p'] },
  { parameter: 'user', aliases: ['u'] },
  { parameter: 'title', aliases: ['t'] },
  { parameter: 'keyFilePath', aliases: [] },
  { parameter: 'certFilePath', aliases: [] },
  { parameter: 'caFilePath', aliases: [] },
  { parameter: 'ssl', aliases: [] },
  { parameter: 'options', aliases: ['opt', 'opts'] },
];

export const DRIVER_SQLITE = 'sqlite3';

export function getToolDir() {
  return (
    process.env.NC_APP_DATA_DIR || process.env.NC_TOOL_DIR || process.cwd()
  );
}

export async function prepareEnv({
  databaseUrlFile = process.env.NC_DATABASE_URL_FILE ||
    process.env.DATABASE_URL_FILE,
  databaseUrl = process.env.NC_DATABASE_URL || process.env.DATABASE_URL,
} = {}) {
  if (databaseUrlFile) {
    const database_url = await promisify(fs.readFile)(databaseUrlFile, 'utf-8');
    process.env.NC_DB = jdbcToXcUrl(database_url);
  } else if (databaseUrl) {
    process.env.NC_DB = jdbcToXcUrl(databaseUrl);
  }
}

function parseKnownParams(url: string) {
  const config = parseDbUrl(url.replace(/^jdbc:/i, ''));
  const parsedConfig: Record<string, any> = {};
  for (const [key, value] of Object.entries(config)) {
    const fnd = knownQueryParams.find(
      (param) => param.parameter === key || param.aliases.includes(key),
    );
    parsedConfig[fnd ? fnd.parameter : key] = value;
  }
  if (!parsedConfig.port) {
    parsedConfig.port =
      defaultClientPortMapping[
        driverClientMapping[parsedConfig.driver] || parsedConfig.driver
      ];
  }
  return parsedConfig;
}

export function jdbcToXcUrl(url: string): string {
  const { driver, host, port, database, user, password, ...extra } =
    parseKnownParams(url);

  const extraParams = Object.entries(extra).map(
    ([key, value]) => `${key}=${encodeURIComponent(value + '')}`,
  );

  return `${driverClientMapping[driver] || driver}://${host}${
    port ? `:${port}` : ''
  }?${user ? `u=${encodeURIComponent(user)}&` : ''}${
    password ? `p=${encodeURIComponent(password)}&` : ''
  }${database ? `d=${encodeURIComponent(database)}&` : ''}${extraParams.join(
    '&',
  )}`;
}

export async function metaUrlToDbConfig(urlString: string): Promise<any> {
  const url = new URL(urlString);

  let dbConfig: any;

  if (url.protocol.startsWith('sqlite3')) {
    const db = url.searchParams.get('d') || url.searchParams.get('database');
    dbConfig = {
      client: DRIVER_SQLITE,
      connection: { filename: db },
      ...(db === ':memory:'
        ? {
            pool: {
              min: 1,
              max: 1,
              idleTimeoutMillis: 360000 * 1000,
            },
          }
        : {}),
    };
  } else {
    const parsedQuery = {};
    for (const [key, value] of url.searchParams.entries()) {
      const fnd = knownQueryParams.find(
        (param) => param.parameter === key || param.aliases.includes(key),
      );
      parsedQuery[fnd ? fnd.parameter : key] = value;
    }

    dbConfig = {
      client: url.protocol.replace(':', ''),
      connection: {
        ...defaultConnectionConfig,
        ...parsedQuery,
        host: url.hostname,
        port: +url.port,
      },
      acquireConnectionTimeout: 600000,
      ...defaultConnectionOptions,
      ...(url.searchParams.has('search_path')
        ? { searchPath: (url.searchParams.get('search_path') ?? '').split(',') }
        : {}),
    };

    if (process.env.NODE_TLS_REJECT_UNAUTHORIZED) {
      dbConfig.connection.ssl = true;
    }
  }

  url.searchParams.forEach((_value, key) => {
    let value: any = _value;
    if (value === 'true') {
      value = true;
    } else if (value === 'false') {
      value = false;
    } else if (/^\d+$/.test(value)) {
      value = +value;
    }
    if (
      !['password', 'p', 'database', 'd', 'user', 'u', 'search_path'].includes(
        key,
      )
    ) {
      key.split('.').reduce((obj, k, i, arr) => {
        return (obj[k] = i === arr.length - 1 ? value : obj[k] || {});
      }, dbConfig);
    }
  });

  const ssl = dbConfig?.connection?.ssl;
  if (ssl && typeof ssl === 'object') {
    const readSslFile = async (filePath: string): Promise<string> => {
      try {
        return (
          await promisify(fs.readFile)(path.resolve(String(filePath)))
        ).toString();
      } catch {
        throw new NcError('Invalid SSL configuration.');
      }
    };

    for (const name of ['ca', 'key', 'cert']) {
      const filePath = ssl[`${name}FilePath`];
      if (filePath && !ssl[name]) {
        ssl[name] = await readSslFile(filePath);
        delete ssl[`${name}FilePath`];
      }
    }
  }

  return dbConfig;
}
