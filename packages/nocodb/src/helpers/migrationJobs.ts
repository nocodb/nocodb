import Noco from '~/Noco';
import { MetaTable, RootScopes } from '~/utils/globals';

export const MIGRATION_JOBS_STORE_KEY = 'NC_MIGRATION_JOBS';

const initState = {
  version: '0',
  stall_check: Date.now(),
  locked: false,
};

export const getMigrationJobsState = async (): Promise<{
  version: string;
  stall_check: number;
  locked: boolean;
  instance?: string;
}> => {
  const ncMeta = Noco.ncMeta;

  const qb = await ncMeta.metaGet(
    RootScopes.ROOT,
    RootScopes.ROOT,
    MetaTable.STORE,
    {
      key: MIGRATION_JOBS_STORE_KEY,
    },
  );

  if (!qb) {
    await ncMeta.metaInsert2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.STORE,
      {
        key: MIGRATION_JOBS_STORE_KEY,
        value: JSON.stringify(initState),
      },
      true,
    );

    return initState;
  }

  try {
    const migrationJobsState = JSON.parse(qb?.value || '{}');

    if ('version' in migrationJobsState) {
      return migrationJobsState;
    }

    return initState;
  } catch (e) {
    console.error('Error parsing migration jobs state', e);
    return initState;
  }
};

export const updateMigrationJobsState = async (
  state: Partial<{
    version: string;
    stall_check: number;
    locked: boolean;
    instance: string;
  }>,
  oldState?: {
    version: string;
    stall_check: number;
    locked: boolean;
    instance?: string;
  },
) => {
  const ncMeta = Noco.ncMeta;

  const migrationJobsState = oldState || (await getMigrationJobsState());

  if (!migrationJobsState) {
    const updatedState = {
      ...initState,
      ...state,
    };

    await ncMeta.metaInsert2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.STORE,
      {
        key: MIGRATION_JOBS_STORE_KEY,
        value: JSON.stringify(updatedState),
      },
      true,
    );
  } else {
    const updatedState = {
      ...migrationJobsState,
      ...state,
    };

    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.STORE,
      {
        value: JSON.stringify(updatedState),
      },
      {
        key: MIGRATION_JOBS_STORE_KEY,
      },
    );
  }
};

const MIGRATION_JOBS_HELD_UNTIL_KEY = 'NC_MIGRATION_JOBS_HELD_UNTIL';

// Set by a rollout that starts new workers while old app copies still serve:
// a data migration could break those. It expires, so a failed rollout can't block them for good.
export const areMigrationJobsHeld = async (): Promise<boolean> => {
  const row = await Noco.ncMeta.metaGet(
    RootScopes.ROOT,
    RootScopes.ROOT,
    MetaTable.STORE,
    { key: MIGRATION_JOBS_HELD_UNTIL_KEY },
  );
  return Number(row?.value) > Date.now();
};

export const holdMigrationJobs = async (minutes: number): Promise<number> => {
  const ncMeta = Noco.ncMeta;
  const heldUntil = minutes > 0 ? Date.now() + minutes * 60 * 1000 : 0;
  const condition = { key: MIGRATION_JOBS_HELD_UNTIL_KEY };
  const data = { value: String(heldUntil) };

  const row = await ncMeta.metaGet(
    RootScopes.ROOT,
    RootScopes.ROOT,
    MetaTable.STORE,
    condition,
  );
  if (row) {
    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.STORE,
      data,
      condition,
    );
  } else {
    await ncMeta.metaInsert2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.STORE,
      { ...condition, ...data },
      true,
    );
  }
  return heldUntil;
};

export const setMigrationJobsStallInterval = () => {
  // update stall check every 5 mins
  const interval = setInterval(async () => {
    try {
      const migrationJobsState = await getMigrationJobsState();

      migrationJobsState.stall_check = Date.now();

      await updateMigrationJobsState(migrationJobsState);
    } catch (e) {
      console.error('Error updating stall check for migration job', e);
    }
  }, 5 * 60 * 1000).unref();

  return interval;
};
