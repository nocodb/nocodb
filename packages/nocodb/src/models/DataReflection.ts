import { Logger } from '@nestjs/common';
import { extractProps } from '~/helpers/extractProps';
import Noco from '~/Noco';
import {
  CacheGetType,
  CacheScope,
  MetaTable,
  RootScopes,
} from '~/utils/globals';
import { NcError } from '~/helpers/catchError';
import { Base } from '~/models';
import NocoCache from '~/cache/NocoCache';
import {
  decryptReflectionPassword,
  encryptReflectionPassword,
  NC_DATA_REFLECTION_SETTINGS,
} from '~/helpers/dataReflectionHelpers';

const logger = new Logger('DataReflection');

export default class DataReflection {
  id?: string;
  fk_workspace_id?: string;
  username?: string;
  password?: string;
  is_encrypted?: boolean;
  database?: string;

  // common variables
  host?: string;
  port?: number;

  constructor(dataReflection: Partial<DataReflection>) {
    Object.assign(this, dataReflection);
  }

  public static async init() {}

  protected static async insert(
    dataReflection: Partial<DataReflection>,
    ncMeta = Noco.ncMeta,
  ) {
    const insertData = {
      ...extractProps(dataReflection, [
        'fk_workspace_id',
        'username',
        'database',
      ]),
      ...encryptReflectionPassword(dataReflection.password),
    };

    const insertedDataReflection = await ncMeta.metaInsert2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.DATA_REFLECTION,
      insertData,
    );

    return this.get({ id: insertedDataReflection.id });
  }

  public static async get(
    params: {
      id?: string;
      fk_workspace_id?: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const condition = extractProps(params, ['id', 'fk_workspace_id']);

    if (!condition.id && !condition.fk_workspace_id) {
      NcError.badRequest('id or fk_workspace_id is required');
    }

    let dataReflection = condition.id
      ? await NocoCache.get(
          'root',
          `${CacheScope.DATA_REFLECTION}:${condition.id}`,
          CacheGetType.TYPE_OBJECT,
        )
      : condition.fk_workspace_id
      ? await NocoCache.get(
          'root',
          `${CacheScope.DATA_REFLECTION}:${condition.fk_workspace_id}`,
          CacheGetType.TYPE_OBJECT,
        )
      : null;
    if (!dataReflection) {
      dataReflection = await ncMeta.metaGet2(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.DATA_REFLECTION,
        condition,
      );

      if (!dataReflection) {
        return null;
      }

      dataReflection.host = NC_DATA_REFLECTION_SETTINGS.host;
      dataReflection.port = NC_DATA_REFLECTION_SETTINGS.port;

      if (dataReflection) {
        await NocoCache.set(
          'root',
          `${CacheScope.DATA_REFLECTION}:${dataReflection.id}`,
          dataReflection,
        );

        await NocoCache.set(
          'root',
          `${CacheScope.DATA_REFLECTION}:${dataReflection.fk_workspace_id}`,
          dataReflection,
        );
      }
    }

    // Cache and meta hold the encrypted value; decrypt only for the caller.
    // A key problem leaves the password unset rather than failing every
    // caller that only checks the reflection exists (e.g. the workspace GET).
    const { is_encrypted: _isEncrypted, ...rest } = dataReflection;
    let password: string | undefined;
    try {
      password = decryptReflectionPassword(dataReflection);
    } catch (e) {
      logger.error(
        `Failed to decrypt data reflection password ${dataReflection.id}: ${e?.message}`,
      );
    }
    return new DataReflection({ ...rest, password });
  }

  protected static async updatePassword(
    dataReflection: Pick<DataReflection, 'id' | 'fk_workspace_id'>,
    password: string,
    ncMeta = Noco.ncMeta,
  ) {
    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.DATA_REFLECTION,
      encryptReflectionPassword(password),
      dataReflection.id,
    );

    await NocoCache.del('root', [
      `${CacheScope.DATA_REFLECTION}:${dataReflection.id}`,
      `${CacheScope.DATA_REFLECTION}:${dataReflection.fk_workspace_id}`,
    ]);
  }

  protected static async delete(
    params: {
      id?: string;
      fk_workspace_id?: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const condition = extractProps(params, ['id', 'fk_workspace_id']);

    if (!condition.id && !condition.fk_workspace_id) {
      NcError.badRequest('id or fk_workspace_id is required');
    }

    const dataReflection = await this.get(condition, ncMeta);

    if (!dataReflection) {
      return;
    }

    await NocoCache.del(
      'root',
      `${CacheScope.DATA_REFLECTION}:${dataReflection.id}`,
    );
    await NocoCache.del(
      'root',
      `${CacheScope.DATA_REFLECTION}:${dataReflection.fk_workspace_id}`,
    );

    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.DATA_REFLECTION,
      condition,
    );
  }

  public static async availableSchemas(
    fk_workspace_id: string,
    ncMeta = Noco.ncMeta,
  ) {
    const data = await Base.list(fk_workspace_id, ncMeta);

    return data.map((base) => base.id);
  }

  public static async create(
    fk_workspace_id: string,
    _ncMeta = Noco.ncMeta,
  ): Promise<DataReflection> {
    NcError.notImplemented('Data Reflection');
  }

  public static async destroy(
    fk_workspace_id: string,
    _ncMeta = Noco.ncMeta,
  ): Promise<void> {
    return;
  }

  public static async grantBase(
    fk_workspace_id: string,
    base_id: string,
    _ncMeta = Noco.ncMeta,
  ) {
    return;
  }

  public static async revokeBase(
    fk_workspace_id: string,
    base_id: string,
    _ncMeta = Noco.ncMeta,
  ) {
    return;
  }
}
