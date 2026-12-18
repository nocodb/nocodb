import { Injectable, Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import NocoCache from '~/cache/NocoCache';
import Noco from '~/Noco';
import { sha256Hex } from '~/helpers/sha256';
import {
  hashStoredToken,
  USER_TOKEN_COLUMNS,
  type UserTokenColumn,
} from '~/helpers/storedTokenHash';
import { normalizeEmail } from '~/utils/emailUtils';
import { CacheDelDirection, CacheScope, MetaTable } from '~/utils/globals';

const BATCH_SIZE = 500;

const STORED_HASH_PATTERN = 'sha256:%';

type UserRow = { id: string; email?: string };
type WorkspaceUserKey = { fk_workspace_id: string; fk_user_id: string };
type BaseRow = { id: string; fk_workspace_id: string | null };

/**
 * Hashes every bearer secret still stored in clear, in place, so issued tokens
 * keep working: session refresh, OAuth access/refresh, legacy API, invite,
 * password-reset and email-verify tokens. Each UPDATE is keyed on the clear
 * value read, so a concurrent write is left alone. Safe to re-run.
 *
 * Each table is walked once in key order, a page at a time, so a page never
 * re-reads rows an earlier page already hashed. Cache entries for a page are
 * dropped together.
 */
@Injectable()
export class BearerTokenPlaintextCleanupMigration {
  private readonly logger = new Logger(
    BearerTokenPlaintextCleanupMigration.name,
  );

  async job() {
    const knex = Noco.ncMeta.knexConnection;
    const counts = {
      refreshTokens: await this.clearRefreshTokens(knex),
      oauthTokens: await this.clearOAuthTokens(knex),
      apiTokens: await this.hashApiTokens(knex),
      userTokens: await this.hashUserTokens(knex),
      workspaceInvites: await this.hashWorkspaceInvites(knex),
    };

    this.logger.log(
      `Hashed clear bearer tokens: ${Object.entries(counts)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ')}`,
    );

    return true;
  }

  // Reads the next page after `after` (exclusive) and applies `handle` to it.
  private async sweep<R>(
    readPage: (after: R | undefined) => Promise<R[]>,
    handle: (rows: R[]) => Promise<number>,
  ) {
    let total = 0;
    let after: R | undefined;
    for (;;) {
      const rows = await readPage(after);
      if (!rows.length) return total;
      total += await handle(rows);
      after = rows[rows.length - 1];
    }
  }

  // Page updates share one transaction: a page is either hashed or retried whole.
  private inPage<T>(knex: Knex, work: (trx: Knex.Transaction) => Promise<T>) {
    return knex.transaction(work);
  }

  // The token index is non-unique, so the page key is the token itself.
  private clearRefreshTokens(knex: Knex) {
    return this.sweep<{ token: string }>(
      (after) => {
        const q = knex(MetaTable.USER_REFRESH_TOKENS)
          .select('token')
          .whereNotNull('token')
          .orderBy('token')
          .limit(BATCH_SIZE);
        if (after) q.where('token', '>', after.token);
        return q;
      },
      (rows) =>
        this.inPage(knex, async (trx) => {
          let changed = 0;
          for (const { token } of rows) {
            changed += Number(
              await trx(MetaTable.USER_REFRESH_TOKENS)
                .where({ token })
                .update({ token_hash: sha256Hex(token), token: null }),
            );
          }
          return changed;
        }),
    );
  }

  private clearOAuthTokens(knex: Knex) {
    return this.sweep<{
      id: string;
      access_token: string | null;
      refresh_token: string | null;
    }>(
      (after) => {
        const q = knex(MetaTable.OAUTH_TOKENS)
          .select('id', 'access_token', 'refresh_token')
          .where((w) =>
            w.whereNotNull('access_token').orWhereNotNull('refresh_token'),
          )
          .orderBy('id')
          .limit(BATCH_SIZE);
        if (after) q.where('id', '>', after.id);
        return q;
      },
      async (rows) => {
        const cacheKeys: string[] = [];
        const changed = await this.inPage(knex, async (trx) => {
          let count = 0;
          for (const row of rows) {
            const update: Record<string, string | null> = {};
            for (const column of ['access_token', 'refresh_token'] as const) {
              if (row[column] == null) continue;
              update[`${column}_hash`] = sha256Hex(row[column]!);
              update[column] = null;
            }
            if (!Object.keys(update).length) continue;

            const updated = Number(
              await trx(MetaTable.OAUTH_TOKENS)
                .where({ id: row.id })
                .where((q) =>
                  row.access_token == null
                    ? q.whereNull('access_token')
                    : q.where('access_token', row.access_token),
                )
                .where((q) =>
                  row.refresh_token == null
                    ? q.whereNull('refresh_token')
                    : q.where('refresh_token', row.refresh_token),
                )
                .update(update),
            );
            if (updated && row.access_token) {
              // The old key also names the secret.
              cacheKeys.push(
                `${CacheScope.OAUTH_TOKEN}:${row.access_token}`,
                `${CacheScope.OAUTH_TOKEN_HASH}:${sha256Hex(row.access_token)}`,
              );
            }
            count += updated;
          }
          return count;
        });
        if (cacheKeys.length) await NocoCache.del('root', cacheKeys);
        return changed;
      },
    );
  }

  // Legacy tokens only: fine-grained ones have `token_hash` and no `token`.
  private hashApiTokens(knex: Knex) {
    return this.sweep<{ id: string; token: string }>(
      (after) => {
        const q = knex(MetaTable.API_TOKENS)
          .select('id', 'token')
          .whereNotNull('token')
          .whereNot('token', '')
          .whereNot('token', 'like', STORED_HASH_PATTERN)
          .orderBy('id')
          .limit(BATCH_SIZE);
        if (after) q.where('id', '>', after.id);
        return q;
      },
      async (rows) => {
        const cacheKeys: string[] = [];
        const changed = await this.inPage(knex, async (trx) => {
          let count = 0;
          for (const { id, token } of rows) {
            const updated = Number(
              await trx(MetaTable.API_TOKENS)
                .where({ id, token })
                .update({ token: hashStoredToken(token) }),
            );
            if (updated) cacheKeys.push(`${CacheScope.API_TOKEN}:${token}`);
            count += updated;
          }
          return count;
        });
        if (cacheKeys.length) await NocoCache.del('root', cacheKeys);
        return changed;
      },
    );
  }

  private async hashUserTokens(knex: Knex) {
    let total = 0;
    for (const column of USER_TOKEN_COLUMNS) {
      total += await this.sweep<
        UserRow & Record<UserTokenColumn, string | null>
      >(
        (after) => {
          const q = knex(MetaTable.USERS)
            .select('id', 'email', column)
            .whereNotNull(column)
            .whereNot(column, '')
            .whereNot(column, 'like', STORED_HASH_PATTERN)
            .orderBy('id')
            .limit(BATCH_SIZE);
          if (after) q.where('id', '>', after.id);
          return q;
        },
        async (rows) => {
          const changedUsers: UserRow[] = [];
          await this.inPage(knex, async (trx) => {
            for (const row of rows) {
              const updated = Number(
                await trx(MetaTable.USERS)
                  .where({ id: row.id, [column]: row[column] })
                  .update({ [column]: hashStoredToken(row[column]) }),
              );
              if (updated) changedUsers.push({ id: row.id, email: row.email });
            }
          });
          await this.dropUserCache(knex, changedUsers);
          return changedUsers.length;
        },
      );
    }
    return total;
  }

  /**
   * Cache entries that embed a changed user token, for a page at once: the user
   * rows, and the workspace-user and base-user entries of those users. Base
   * lists are dropped once per base, not once per user.
   */
  private async dropUserCache(knex: Knex, users: UserRow[]) {
    if (!users.length) return;
    const ids = users.map((u) => u.id);

    const userKeys = users.flatMap((u) =>
      u.email
        ? [
            `${CacheScope.USER}:${u.id}`,
            `${CacheScope.USER}:${u.email}`,
            `${CacheScope.USER}:canonical:${normalizeEmail(u.email)}`,
          ]
        : [`${CacheScope.USER}:${u.id}`],
    );
    await NocoCache.del('root', userKeys);

    const workspaceUsers: WorkspaceUserKey[] = await this.whereInChunks(
      ids,
      (chunk) =>
        knex(MetaTable.WORKSPACE_USER)
          .select('fk_workspace_id', 'fk_user_id')
          .whereIn('fk_user_id', chunk),
    );
    const baseMembers: { base_id: string; fk_user_id: string }[] =
      await this.whereInChunks(ids, (chunk) =>
        knex(MetaTable.PROJECT_USERS)
          .select('base_id', 'fk_user_id')
          .whereIn('fk_user_id', chunk),
      );

    const workspaceIds = [
      ...new Set(workspaceUsers.map((w) => w.fk_workspace_id)),
    ];
    const bases = await this.whereInChunks<BaseRow>(workspaceIds, (chunk) =>
      knex(MetaTable.PROJECT)
        .select('id', 'fk_workspace_id')
        .whereIn('fk_workspace_id', chunk),
    );
    const memberBaseIds = [...new Set(baseMembers.map((m) => m.base_id))];
    const knownBaseIds = new Set(bases.map((b) => b.id));
    const extraBases = await this.whereInChunks<BaseRow>(
      memberBaseIds.filter((id) => !knownBaseIds.has(id)),
      (chunk) =>
        knex(MetaTable.PROJECT)
          .select('id', 'fk_workspace_id')
          .whereIn('id', chunk),
    );
    bases.push(...extraBases);

    // Users affected per base: members of its workspace, and direct base members.
    const usersByWorkspace = new Map<string, string[]>();
    for (const w of workspaceUsers) {
      const list = usersByWorkspace.get(w.fk_workspace_id) ?? [];
      list.push(w.fk_user_id);
      usersByWorkspace.set(w.fk_workspace_id, list);
    }
    const usersByBase = new Map<string, Set<string>>();
    const addUser = (baseId: string, userId: string) => {
      const set = usersByBase.get(baseId) ?? new Set<string>();
      set.add(userId);
      usersByBase.set(baseId, set);
    };
    for (const base of bases) {
      for (const userId of usersByWorkspace.get(base.fk_workspace_id ?? '') ??
        [])
        addUser(base.id, userId);
    }
    for (const m of baseMembers) addUser(m.base_id, m.fk_user_id);

    const baseById = new Map(bases.map((b) => [b.id, b]));
    for (const [baseId, userIds] of usersByBase) {
      const base = baseById.get(baseId);
      if (!base) continue;
      const context = { workspace_id: base.fk_workspace_id, base_id: baseId };
      await NocoCache.deepDel(
        context,
        `${CacheScope.BASE_USER}:${baseId}:list`,
        CacheDelDirection.PARENT_TO_CHILD,
      );
      await NocoCache.del(
        context,
        [...userIds].map(
          (userId) => `${CacheScope.BASE_USER}:${baseId}:${userId}`,
        ),
      );
    }
  }

  private async hashWorkspaceInvites(knex: Knex) {
    return this.sweep<WorkspaceUserKey & { invite_token: string }>(
      (after) => {
        const q = knex(MetaTable.WORKSPACE_USER)
          .select('fk_workspace_id', 'fk_user_id', 'invite_token')
          .whereNotNull('invite_token')
          .whereNot('invite_token', '')
          .whereNot('invite_token', 'like', STORED_HASH_PATTERN)
          .orderBy([{ column: 'fk_workspace_id' }, { column: 'fk_user_id' }])
          .limit(BATCH_SIZE);
        if (after) {
          q.where((w) =>
            w
              .where('fk_workspace_id', '>', after.fk_workspace_id)
              .orWhere((w2) =>
                w2
                  .where('fk_workspace_id', after.fk_workspace_id)
                  .where('fk_user_id', '>', after.fk_user_id),
              ),
          );
        }
        return q;
      },
      async (rows) => {
        const keysByWorkspace = new Map<string, string[]>();
        const changed = await this.inPage(knex, async (trx) => {
          let count = 0;
          for (const row of rows) {
            const updated = Number(
              await trx(MetaTable.WORKSPACE_USER)
                .where({
                  fk_workspace_id: row.fk_workspace_id,
                  fk_user_id: row.fk_user_id,
                  invite_token: row.invite_token,
                })
                .update({ invite_token: hashStoredToken(row.invite_token) }),
            );
            if (updated) {
              const keys = keysByWorkspace.get(row.fk_workspace_id) ?? [];
              keys.push(
                `${CacheScope.WORKSPACE_USER}:${row.fk_workspace_id}:${row.fk_user_id}`,
              );
              keysByWorkspace.set(row.fk_workspace_id, keys);
            }
            count += updated;
          }
          return count;
        });
        for (const [workspaceId, keys] of keysByWorkspace) {
          await NocoCache.del(
            { workspace_id: workspaceId, base_id: null },
            keys,
          );
        }
        return changed;
      },
    );
  }

  // Runs `read` over `values` in chunks that keep each IN list short.
  private async whereInChunks<T>(
    values: string[],
    read: (chunk: string[]) => Knex.QueryBuilder,
  ): Promise<T[]> {
    const out: T[] = [];
    for (let i = 0; i < values.length; i += BATCH_SIZE) {
      out.push(...((await read(values.slice(i, i + BATCH_SIZE))) as T[]));
    }
    return out;
  }
}
