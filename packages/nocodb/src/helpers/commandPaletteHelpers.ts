import { ProjectRoles } from 'nocodb-sdk';
import { CacheGetType, CacheScope, MetaTable } from '~/utils/globals';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import { trimCmdPaletteDescription } from '~/helpers/commandPaletteDescription';

export async function getCommandPaletteForUserWorkspace(
  userId: string,
  workspaceId: string = 'nc',
  ncMeta = Noco.ncMeta,
) {
  const key = `${CacheScope.CMD_PALETTE}:${userId}:${workspaceId}`;

  let cmdData = await NocoCache.get('root', key, CacheGetType.TYPE_OBJECT);

  if (!cmdData) {
    cmdData = {
      data: await ncMeta
        .knexConnection(`${MetaTable.PROJECT} as b`)
        .select(
          'b.id as base_id',
          'b.title as base_title',
          'b.meta as base_meta',
          'b.order as base_order',
          'bu.roles as base_role',
          't.id as table_id',
          't.title as table_title',
          't.type as table_type',
          't.meta as table_meta',
          't.order as table_order',
          't.description as table_description',
          'v.id as view_id',
          'v.title as view_title',
          'v.type as view_type',
          'v.meta as view_meta',
          'v.order as view_order',
          'v.description as view_description',
          'dm.disabled',
        )
        .innerJoin(`${MetaTable.PROJECT_USERS} as bu`, `b.id`, `bu.base_id`)
        .innerJoin(`${MetaTable.MODELS} as t`, `t.base_id`, `b.id`)
        // VIEWS and MODEL_ROLE_VISIBILITY are keyed on [base_id, id], so both
        // joins need base_id — on id alone, a duplicated base's views and
        // visibility rows attach to this base's tables.
        .innerJoin(`${MetaTable.VIEWS} as v`, function () {
          this.on(`v.fk_model_id`, `=`, `t.id`).andOn(
            `v.base_id`,
            `=`,
            `t.base_id`,
          );
        })
        .leftJoin(`${MetaTable.MODEL_ROLE_VISIBILITY} as dm`, function () {
          this.on(`dm.fk_view_id`, `=`, `v.id`)
            .andOn(`dm.base_id`, `=`, `v.base_id`)
            .andOn(`dm.role`, `=`, `bu.roles`);
        })
        .where('bu.fk_user_id', userId)
        .andWhereNot('bu.roles', ProjectRoles.NO_ACCESS)
        .andWhere('t.mm', false)
        .andWhere(function () {
          this.where('dm.disabled', false).orWhereNull('dm.disabled');
        })
        .andWhere(function () {
          this.where('b.deleted', false).orWhereNull('b.deleted');
        })
        .andWhere(function () {
          this.where('t.deleted', false).orWhereNull('t.deleted');
        }),
    };

    for (const row of cmdData.data) {
      row.table_description = trimCmdPaletteDescription(row.table_description);
      row.view_description = trimCmdPaletteDescription(row.view_description);
    }

    await NocoCache.set('root', key, cmdData);
    // append to lists for later cleanup
    await NocoCache.set('root', `${CacheScope.CMD_PALETTE}:ws`, [key]);
    await NocoCache.set('root', `${CacheScope.CMD_PALETTE}:user:${userId}`, [
      key,
    ]);
  }

  return cmdData?.data?.sort((a, b) => {
    if (a.base_order !== b.base_order) {
      return (a.base_order ?? Infinity) - (b.base_order ?? Infinity);
    }
    if (a.table_order !== b.table_order) {
      return (a.table_order ?? Infinity) - (b.table_order ?? Infinity);
    }
    if (a.view_order !== b.view_order) {
      return (a.view_order ?? Infinity) - (b.view_order ?? Infinity);
    }
    return 0;
  });
}

export async function cleanCommandPaletteCache(_ws?: string) {
  const keys = await NocoCache.get(
    'root',
    `${CacheScope.CMD_PALETTE}:ws`,
    CacheGetType.TYPE_ARRAY,
  );

  if (keys) {
    await NocoCache.del('root', [...keys, `${CacheScope.CMD_PALETTE}`]);
  }
}

export async function cleanCommandPaletteCacheForUser(userId: string) {
  const keys = await NocoCache.get(
    'root',
    `${CacheScope.CMD_PALETTE}:user:${userId}`,
    CacheGetType.TYPE_ARRAY,
  );

  if (keys) {
    await NocoCache.del('root', [
      ...keys,
      `${CacheScope.CMD_PALETTE}:${userId}`,
    ]);
  }
}
