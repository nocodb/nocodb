import type { MetaService } from '~/meta/meta.service';
import Noco from '~/Noco';
import { MetaTable } from '~/utils/globals';
import { isUniqueViolation } from '~/helpers/uniqueConstraintErrorHandler';

export enum IdempotencyKeyStatus {
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
}

export interface IdempotencyScope {
  fk_workspace_id?: string;
  base_id: string;
  fk_user_id: string;
  key: string;
}

export interface IdempotencyKeyRow extends IdempotencyScope {
  id: string;
  request_hash: string;
  status: IdempotencyKeyStatus;
  response_status?: number | null;
  response?: string | null;
  expires_at: Date | string;
}

/**
 * Saved results of keyed writes. Read and written without the meta cache:
 * the claim relies on the table's unique key, which a cache can't honour.
 */
export default class IdempotencyKey {
  /**
   * Claims a key with an in-progress row.
   * @returns the existing row when another request already holds the key
   */
  static async claim(
    scope: IdempotencyScope,
    requestHash: string,
    ttlMs: number,
    ncMeta: MetaService = Noco.ncMeta,
  ): Promise<{ id: string } | { existing: IdempotencyKeyRow }> {
    const where = {
      base_id: scope.base_id,
      fk_user_id: scope.fk_user_id,
      key: scope.key,
    };
    // An expired key can be used again.
    await ncMeta
      .knexConnection(MetaTable.IDEMPOTENCY_KEYS)
      .where(where)
      .where('expires_at', '<', new Date())
      .delete();

    // Twice at most: the row can be released between our insert and read.
    for (let attempt = 0; ; attempt++) {
      const id = await ncMeta.genNanoid(MetaTable.IDEMPOTENCY_KEYS);
      try {
        await ncMeta.knexConnection(MetaTable.IDEMPOTENCY_KEYS).insert({
          id,
          ...where,
          fk_workspace_id: scope.fk_workspace_id ?? null,
          request_hash: requestHash,
          status: IdempotencyKeyStatus.IN_PROGRESS,
          expires_at: new Date(Date.now() + ttlMs),
        });
        return { id };
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        const existing = await ncMeta
          .knexConnection(MetaTable.IDEMPOTENCY_KEYS)
          .where(where)
          .first();
        if (existing) return { existing };
        if (attempt >= 1) throw e;
      }
    }
  }

  static async complete(
    id: string,
    responseStatus: number,
    response: unknown,
    ncMeta: MetaService = Noco.ncMeta,
  ) {
    await ncMeta
      .knexConnection(MetaTable.IDEMPOTENCY_KEYS)
      .where({ id })
      .update({
        status: IdempotencyKeyStatus.COMPLETED,
        response_status: responseStatus,
        response: JSON.stringify(response ?? null),
        updated_at: new Date(),
      });
  }

  static async release(id: string, ncMeta: MetaService = Noco.ncMeta) {
    await ncMeta
      .knexConnection(MetaTable.IDEMPOTENCY_KEYS)
      .where({ id })
      .delete();
  }

  static async deleteByBaseId(
    baseId: string,
    ncMeta: MetaService = Noco.ncMeta,
  ) {
    await ncMeta
      .knexConnection(MetaTable.IDEMPOTENCY_KEYS)
      .where({ base_id: baseId })
      .delete();
  }

  /** Deletes up to `limit` expired keys. */
  static async purgeExpired(limit = 500, ncMeta: MetaService = Noco.ncMeta) {
    const ids = await ncMeta
      .knexConnection(MetaTable.IDEMPOTENCY_KEYS)
      .where('expires_at', '<', new Date())
      .limit(limit)
      .pluck('id');
    if (!ids.length) return 0;
    return ncMeta
      .knexConnection(MetaTable.IDEMPOTENCY_KEYS)
      .whereIn('id', ids)
      .delete();
  }
}
