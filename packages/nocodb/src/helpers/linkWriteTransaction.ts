import { Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import type { NcContext } from 'nocodb-sdk';
import type { CustomTransaction } from '~/db/CustomKnex';
import type { Column, LinkToAnotherRecordColumn } from '~/models';
import { assertLinkSourceWritable } from '~/helpers/linkSourceHelpers';
import { NcError } from '~/helpers/catchError';
import { joinTraceTransaction } from '~/decorators/trace-command.decorator';
import { isDeadlockError } from '~/helpers/db-error/utils';
import { Model, Source } from '~/models';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';

const logger = new Logger('linkWriteTransaction');

// Bounds each statement's wait for a row lock
const LINK_LOCK_TIMEOUT_SECONDS = 10;
const LINK_DEADLOCK_RETRIES = 2;
const LOCK_TIMEOUT_CODES = ['55P03', 'ER_LOCK_WAIT_TIMEOUT'];

const isLockTimeout = (e: unknown) =>
  LOCK_TIMEOUT_CODES.includes((e as { code?: string })?.code);

const isMysql = (clientType: string) =>
  clientType === 'mysql' || clientType === 'mysql2';

/** A deadlock or lock timeout: retried or answered with a 409, never wrapped. */
export const isLinkLockError = (e: unknown) =>
  isDeadlockError(e) || isLockTimeout(e);

/**
 * Runs a link write in one transaction, or joins `trx`. SQLite and external
 * sources run without one. `fn` reruns on a fresh transaction after a deadlock.
 */
export async function runLinkWrite<T>(
  {
    context,
    source,
    trx,
    prepare,
  }: {
    context: NcContext;
    source: Source;
    trx?: Knex.Transaction;
    /** Meta reads to run before the transaction opens. */
    prepare?: () => Promise<unknown>;
  },
  fn: (trx?: Knex.Transaction) => Promise<T>,
): Promise<T> {
  if (trx) return fn(trx);
  if (!source.isMeta()) return fn();

  const dbDriver = await NcConnectionMgrv2.get(source);

  // On CE the data and meta pools are one: a cold meta read inside the
  // transaction would hold one connection while waiting for another
  await prepare?.();

  // Already a caller's transaction (a write group): join it, and record
  // undo once it commits
  if (dbDriver.isTransaction) {
    const outer = dbDriver as CustomTransaction;
    joinTraceTransaction(outer);
    return fn(outer);
  }
  if (dbDriver.clientType() === 'sqlite3') return fn();

  for (let attempt = 0; ; attempt++) {
    try {
      return await runInTransaction(dbDriver, fn);
    } catch (e) {
      if (!isLinkLockError(e)) throw e;
      if (isDeadlockError(e) && attempt < LINK_DEADLOCK_RETRIES) {
        await new Promise((resolve) =>
          setTimeout(resolve, (attempt + 1) * (20 + Math.random() * 80)),
        );
        continue;
      }
      NcError.get(context).outOfSync(
        'Another request is changing these records. Nothing was saved; retry the request.',
      );
    }
  }
}

async function runInTransaction<T>(
  dbDriver: Awaited<ReturnType<typeof NcConnectionMgrv2.get>>,
  fn: (trx?: Knex.Transaction) => Promise<T>,
): Promise<T> {
  const trx = (await dbDriver.transaction()) as CustomTransaction;
  const clientType = dbDriver.clientType();
  let mysqlTimeoutSet = false;
  // MySQL has no SET LOCAL: reset before the connection goes back to the pool
  const resetMysqlTimeout = async () => {
    if (!mysqlTimeoutSet) return;
    mysqlTimeoutSet = false;
    await trx
      .raw('SET SESSION innodb_lock_wait_timeout = DEFAULT')
      .catch((e) =>
        logger.warn(`Could not reset innodb_lock_wait_timeout: ${e?.message}`),
      );
  };
  try {
    if (clientType === 'pg') {
      await trx.raw(`SET LOCAL lock_timeout = '${LINK_LOCK_TIMEOUT_SECONDS}s'`);
    } else if (isMysql(clientType)) {
      mysqlTimeoutSet = true;
      await trx.raw(
        `SET SESSION innodb_lock_wait_timeout = ${LINK_LOCK_TIMEOUT_SECONDS}`,
      );
    }
    const result = await fn(trx);
    await resetMysqlTimeout();

    // Undo recording finishes before the response; hooks, audit and
    // broadcasts run after it, off the response path
    const afterCommit = trx.ops ?? [];
    trx.ops = [];
    await trx.commit();
    for (const op of afterCommit) if (op.awaited) await op();
    void (async () => {
      for (const op of afterCommit) if (!op.awaited) await op();
    })();

    return result;
  } catch (e) {
    await resetMysqlTimeout();
    try {
      await trx.rollback();
    } catch (rollbackError) {
      logger.warn(`Link write rollback failed: ${rollbackError?.message}`);
    }
    throw e;
  }
}

/** The source a table's link writes run on. */
export async function linkWriteSource(context: NcContext, modelId: string) {
  const model = await Model.get(context, modelId);
  if (!model) NcError.get(context).tableNotFound(modelId);
  return Source.get(context, model.source_id);
}

/** Loads the meta a link write on `column` reads, for `runLinkWrite`'s `prepare`. */
export async function warmLinkWriteMeta(
  context: NcContext,
  modelId: string,
  column: Column,
) {
  const model = await Model.get(context, modelId);
  const colOptions = await column.getColOptions<LinkToAnotherRecordColumn>();
  if (!colOptions) {
    logger.warn(
      `Link column ${column.id} on table ${modelId} has no options; skipping meta warm-up`,
    );
    return;
  }
  await assertLinkSourceWritable(context, column);
  const { refContext } = await colOptions.getParentChildContext();
  const refModel = await Model.get(refContext, colOptions.fk_related_model_id);
  for (const [ctx, m] of [
    [context, model],
    [refContext, refModel],
  ] as const) {
    if (!m) continue;
    await m.getColumns();
    const source = await Source.get(ctx, m.source_id);
    const baseModel = await Model.getBaseModelSQL(ctx, {
      model: m,
      source,
      dbDriver: await NcConnectionMgrv2.get(source),
    });
    await baseModel.hasActiveUpdateHooks();
  }
}
