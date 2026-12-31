import { Logger } from '@nestjs/common';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import {
  CacheDelDirection,
  CacheScope,
  MetaTable,
  RootScopes,
} from '~/utils/globals';
import { CredentialCipher } from '~/utils/credentialCipher';
import { encryptReflectionPassword } from '~/helpers/dataReflectionHelpers';

const logger = new Logger('initDataSourceEncryption');

export default async function initDataSourceEncryption(_ncMeta = Noco.ncMeta) {
  // return if env is not set
  if (!process.env.NC_CONNECTION_ENCRYPT_KEY) {
    return;
  }

  const secret = process.env.NC_CONNECTION_ENCRYPT_KEY;

  const ncMeta = await _ncMeta.startTransaction();

  const successStatus: boolean[] = [];

  try {
    // if configured, check for any non-encrypted data source by checking is_encrypted flag
    const sources = await ncMeta
      .knex(MetaTable.SOURCES)
      .where((qb) => {
        qb.where('is_encrypted', false).orWhereNull('is_encrypted');
      })
      .whereNotNull('config');

    for (const source of sources) {
      // skip if no config
      if (!source.config) {
        continue;
      }

      // check if valid json, if not warn and skip
      try {
        JSON.parse(source.config);
      } catch (e) {
        console.error('Invalid JSON in integration config', source.alias);
        successStatus.push(false);
        continue;
      }

      // encrypt the data source
      await ncMeta.metaUpdate(
        source.fk_workspace_id,
        source.base_id,
        MetaTable.SOURCES,
        {
          config: CredentialCipher.configured(secret).encryptConfig(
            source.config,
          ),
          is_encrypted: true,
        },
        source.id,
      );
      successStatus.push(true);

      logger.log(`Encrypted source ${source.alias}`);
    }

    const integrations = await ncMeta
      .knex(MetaTable.INTEGRATIONS)
      .where((qb) => {
        qb.where('is_encrypted', false).orWhereNull('is_encrypted');
      })
      .whereNotNull('config');

    for (const integration of integrations) {
      // skip if no config
      if (!integration.config) {
        continue;
      }

      // check if valid json, if not warn and skip
      try {
        JSON.parse(integration.config);
      } catch (e) {
        logger.warn('Invalid JSON in integration config', integration.title);
        successStatus.push(false);
        continue;
      }

      // encrypt the data source
      await ncMeta.metaUpdate(
        RootScopes.WORKSPACE,
        RootScopes.WORKSPACE,
        MetaTable.INTEGRATIONS,
        {
          config: CredentialCipher.configured(secret).encryptConfig(
            integration.config,
          ),
          is_encrypted: true,
        },
        integration.id,
      );
      successStatus.push(true);
      logger.log(`Encrypted integration config ${integration.title}`);
    }

    // if all failed, throw error
    if (successStatus.length && successStatus.every((status) => !status)) {
      // if all fails then rollback and exit
      throw new Error(
        'Failed to encrypt all data sources, please remove invalid data sources and try again.',
      );
    }

    await ncMeta.commit();
  } catch (e) {
    await ncMeta.rollback();
    console.error('Failed to encrypt data sources');
    throw e;
  }

  await encryptSyncSourceDetails(_ncMeta, secret);
  await encryptVaultConfigs(_ncMeta, secret);
  await encryptDataReflectionPasswords(_ncMeta, secret);
}

// Data Reflection passwords written before encryption was added. Per row.
async function encryptDataReflectionPasswords(
  ncMeta: typeof Noco.ncMeta,
  secret: string,
) {
  const reflections = await ncMeta
    .knex(MetaTable.DATA_REFLECTION)
    .where((qb) => {
      qb.where('is_encrypted', false).orWhereNull('is_encrypted');
    })
    .whereNotNull('password');

  for (const reflection of reflections) {
    try {
      await ncMeta.metaUpdate(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.DATA_REFLECTION,
        encryptReflectionPassword(reflection.password, secret),
        reflection.id,
      );
      // Cached copies still hold the plaintext.
      await NocoCache.del('root', [
        `${CacheScope.DATA_REFLECTION}:${reflection.id}`,
        `${CacheScope.DATA_REFLECTION}:${reflection.fk_workspace_id}`,
      ]);
      logger.log(`Encrypted data reflection password ${reflection.id}`);
    } catch (e) {
      logger.error(
        `Failed to encrypt data reflection password ${reflection.id}`,
        e?.stack,
      );
    }
  }
}

// Vault provider credentials written before the key was set. Per row, like sync sources.
async function encryptVaultConfigs(ncMeta: typeof Noco.ncMeta, secret: string) {
  const vaults = await ncMeta
    .knex(MetaTable.VAULTS)
    .where((qb) => {
      qb.where('is_encrypted', false).orWhereNull('is_encrypted');
    })
    .whereNotNull('config');

  for (const vault of vaults) {
    try {
      JSON.parse(vault.config);
    } catch {
      logger.warn(`Invalid JSON in vault config ${vault.id}`);
      continue;
    }

    try {
      await ncMeta.metaUpdate(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.VAULTS,
        {
          config: CredentialCipher.configured(secret).encryptConfig(
            vault.config,
          ),
          is_encrypted: true,
        },
        vault.id,
      );
      // Cached lists still hold the plaintext row.
      await NocoCache.deepDel(
        'root',
        `${CacheScope.VAULT}:${vault.fk_org_id ?? vault.fk_workspace_id}:list`,
        CacheDelDirection.PARENT_TO_CHILD,
      );
      logger.log(`Encrypted vault config ${vault.id}`);
    } catch (e) {
      logger.error(`Failed to encrypt vault config ${vault.id}`, e?.stack);
    }
  }
}

// Per row and outside the transaction, so one failing sync row cannot block boot.
async function encryptSyncSourceDetails(
  ncMeta: typeof Noco.ncMeta,
  secret: string,
) {
  // No is_encrypted flag here: plain JSON is what still needs encrypting.
  const syncSources = await ncMeta
    .knex(MetaTable.SYNC_SOURCE)
    .where('details', 'like', '{%');

  for (const syncSource of syncSources) {
    try {
      JSON.parse(syncSource.details);
    } catch {
      continue;
    }

    try {
      await ncMeta.metaUpdate(
        syncSource.fk_workspace_id,
        syncSource.base_id,
        MetaTable.SYNC_SOURCE,
        {
          details: CredentialCipher.configured(secret).encryptConfig(
            syncSource.details,
          ),
        },
        syncSource.id,
      );
      logger.log(`Encrypted sync source details ${syncSource.title}`);
    } catch (e) {
      logger.error(
        `Failed to encrypt sync source details ${syncSource.id}`,
        e?.stack,
      );
    }
  }
}
