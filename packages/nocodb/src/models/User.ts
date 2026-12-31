import {
  extractRolesObj,
  IconType,
  ncIsObject,
  OrgUserRoles,
  ProjectRoles,
  type UserType,
  WorkspaceRolesToProjectRoles,
  WorkspaceUserRoles,
} from 'nocodb-sdk';
import { v4 as uuidv4 } from 'uuid';
import type { MetaType, SignupSource, UserOnboardingReqType } from 'nocodb-sdk';
import type { NcContext } from '~/interface/config';
import type { UserTokenColumn } from '~/helpers/storedTokenHash';
import { isTokenExpired } from '~/helpers/isTokenExpired';
import { NcError } from '~/helpers/catchError';
import Noco from '~/Noco';
import { extractProps } from '~/helpers/extractProps';
import NocoCache from '~/cache/NocoCache';
import {
  CacheDelDirection,
  CacheGetType,
  CacheScope,
  MetaTable,
  RootScopes,
} from '~/utils/globals';
import WorkspaceUser from '~/models/WorkspaceUser';
import { Base, BaseUser, PresignedUrl, UserRefreshToken } from '~/models';
import { sanitiseUserObj } from '~/utils';
import { randomTokenString } from '~/helpers/stringHelpers';
import {
  hashStoredToken,
  hashUserTokenColumns,
  rehashMatchedToken,
  storedTokenCandidates,
} from '~/helpers/storedTokenHash';
import NocoSocket from '~/socket/NocoSocket';
import {
  isEmailAlias,
  normalizeEmail,
  sanitizeEmail,
} from '~/utils/emailUtils';
import {
  parseMetaProp,
  prepareForDb,
  stringifyMetaProp,
} from '~/utils/modelUtils';

const INVITE_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/** How an account came about. Not analytics: kept even without a cookie. */
export interface UserSignupInfo {
  method?:
    | 'password'
    | 'google'
    | 'apple'
    | 'cognito'
    | 'saml'
    | 'oidc'
    | 'ai_account'
    | 'scim';
  client?: 'web' | 'mobile';
  channel?:
    | 'paid'
    | 'email'
    | 'social'
    | 'ai'
    | 'search'
    | 'referral'
    | 'product'
    | 'marketplace'
    | 'invite'
    | 'direct'
    | 'unknown';
  /** User id. Saved with `invite_type` at the invite, the rest at acceptance. */
  invited_by?: string;
  invite_type?: 'workspace' | 'base' | 'interface' | 'app';
}

/** What we keep about a user for ourselves, in `nc_users.internal_meta`. */
export interface UserInternalMeta {
  onboarding?: UserOnboardingReqType;
  signup_source?: SignupSource;
  signup?: UserSignupInfo;
}

export default class User implements UserType {
  id: string;

  /** @format email */
  email: string;

  password?: string;
  salt?: string;
  invite_token?: string;
  invite_token_expires?: number | Date;
  reset_password_expires?: number | Date;
  reset_password_token?: string;
  email_verification_token?: string;
  email_verified: boolean;
  roles?: string;
  token_version?: string;
  // Epoch ms; a bigint, so pg returns it as a string.
  sessions_revoked_at?: number | string;

  display_name?: string;
  avatar?: string;
  // Sign-in method, set on the request user; not a column.
  provider?: string;

  blocked?: boolean;
  blocked_reason?: string;

  created_at?: string;

  is_new_user?: boolean;
  canonical_email?: string;

  totp_secret?: string;
  totp_enabled?: boolean;
  totp_backup_codes?: string;

  deleted_at?: Date;
  is_deleted?: boolean;
  meta?: MetaType;

  constructor(data: User & { internal_meta?: unknown }) {
    Object.assign(this, data);
    // Users are returned from APIs; only getInternalMeta reads this column.
    delete (this as { internal_meta?: unknown }).internal_meta;
  }

  protected static castType(user: User): User {
    return user && new User(user);
  }

  public static async insert(user: Partial<User>, ncMeta = Noco.ncMeta) {
    const insertObj = extractProps(user, [
      'id',
      'email',
      'canonical_email',
      'password',
      'salt',
      'invite_token',
      'invite_token_expires',
      'reset_password_expires',
      'reset_password_token',
      'email_verification_token',
      'email_verified',
      'roles',
      'token_version',
      'is_new_user',
      'meta',
      'totp_secret',
      'totp_enabled',
      'totp_backup_codes',
    ]);

    // Set is_new_user to true for new users if not explicitly set
    if (insertObj.is_new_user === undefined) {
      insertObj.is_new_user = true;
    }

    if (insertObj.email) {
      insertObj.email = sanitizeEmail(insertObj.email).toLowerCase();
      insertObj.canonical_email = normalizeEmail(insertObj.email);
    }

    const { id } = await ncMeta.metaInsert2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USERS,
      prepareForDb(hashUserTokenColumns(insertObj)),
    );

    await NocoCache.del('root', CacheScope.INSTANCE_META);
    if (insertObj.canonical_email) {
      await NocoCache.del(
        'root',
        `${CacheScope.USER}:canonical:${insertObj.canonical_email}`,
      );
    }

    // clear all base user related cache for instance
    const bases = await Base.list(null, ncMeta);
    for (const base of bases) {
      await NocoCache.deepDel(
        { workspace_id: base.fk_workspace_id, base_id: base.id },
        `${CacheScope.BASE_USER}:${base.id}:list`,
        CacheDelDirection.PARENT_TO_CHILD,
      );
    }

    return this.get(id, ncMeta);
  }

  public static async update(id, user: Partial<User>, ncMeta = Noco.ncMeta) {
    const updateObj = extractProps(user, [
      'email',
      'canonical_email',
      'password',
      'salt',
      'invite_token',
      'invite_token_expires',
      'reset_password_expires',
      'reset_password_token',
      'email_verification_token',
      'email_verified',
      'roles',
      'token_version',
      'sessions_revoked_at',
      'display_name',
      'avatar',
      'is_new_user',
      'meta',
      'totp_secret',
      'totp_enabled',
      'totp_backup_codes',
      'blocked',
      'blocked_reason',
    ]);

    if (updateObj.email) {
      updateObj.email = sanitizeEmail(updateObj.email).toLowerCase();
      updateObj.canonical_email = normalizeEmail(updateObj.email);

      // check if the target email addr is in use or not
      const targetUser = await this.getByEmail(updateObj.email, ncMeta);
      if (targetUser && targetUser.id !== id) {
        NcError.badRequest('email is in use');
      }

      // check if a user with the same canonical email already exists
      const canonicalUser = await this.getByCanonicalEmail(
        updateObj.email,
        ncMeta,
      );
      if (canonicalUser && canonicalUser.id !== id) {
        NcError.badRequest('email is in use');
      }
    } else {
      // set email prop to avoid generation of invalid cache key
      updateObj.email = (await this.get(id, ncMeta))?.email?.toLowerCase();
    }

    // get old user
    const existingUser = await this.get(id, ncMeta);

    // delete the email-based cache to avoid unexpected behaviour since we can update email as well
    await NocoCache.del('root', `${CacheScope.USER}:${existingUser.email}`);

    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USERS,
      prepareForDb(hashUserTokenColumns(updateObj)),
      id,
    );

    // clear all user related cache
    await this.clearCache(id, ncMeta);

    return this.get(id, ncMeta);
  }

  /**
   * Consume a password-reset token as an atomic compare-and-swap: the UPDATE is
   * keyed on the token, so of two concurrent resets sharing one link exactly one
   * observes a non-zero result. Returns rows affected — callers MUST treat 0 as
   * "already used" and reject, rather than proceeding on the stale read.
   *
   * Mirrors {@link UserRefreshToken.updateOldToken}.
   */
  public static async consumeResetPasswordToken(
    token: string,
    user: Pick<User, 'id' | 'email'>,
    update: Pick<User, 'salt' | 'password' | 'token_version'>,
    ncMeta = Noco.ncMeta,
  ): Promise<number> {
    // A blank token would match every already-reset user, and metaUpdate writes
    // EVERY matching row — unlike the metaGet this replaces.
    if (typeof token !== 'string' || !token.length) {
      return 0;
    }

    let rowsAffected = 0;
    // The stored digest, or the clear value on a row nc_job_025 hasn't reached.
    for (const stored of storedTokenCandidates(token)) {
      const affected = await ncMeta.metaUpdate(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.USERS,
        prepareForDb({
          salt: update.salt,
          password: update.password,
          token_version: update.token_version,
          reset_password_expires: null,
          reset_password_token: '',
          // Setting a password finishes signup.
          invite_token: null,
          invite_token_expires: null,
        }),
        {
          // The token stays in the predicate so the database still picks the CAS
          // winner; the id bounds the write to one row.
          id: user.id,
          reset_password_token: stored,
        },
      );
      rowsAffected = Number(affected) || 0;
      if (rowsAffected) break;
    }

    if (rowsAffected) {
      await NocoCache.del('root', `${CacheScope.USER}:${user.email}`);
      await this.clearCache(user.id, ncMeta);
    }

    return rowsAffected;
  }

  public static async getByEmail(_email: string, ncMeta = Noco.ncMeta) {
    const email = sanitizeEmail(_email)?.toLowerCase();
    let user =
      email &&
      (await NocoCache.get(
        'root',
        `${CacheScope.USER}:${email}`,
        CacheGetType.TYPE_OBJECT,
      ));

    // A cached soft-deleted row must not short-circuit the live lookup. The old
    // code cached deleted rows under this key (the set ran before the is_deleted
    // check), and cloud Redis isn't flushed on deploy — so treat a cached
    // soft-deleted hit as a miss and re-query (the query below excludes
    // soft-deleted rows and re-caches a live one, healing the poisoned entry).
    if (user && user.is_deleted) user = null;

    if (!user && email) {
      // Resolve to a LIVE row, never a soft-deleted one. A bare metaGet2 returns
      // a single arbitrary matching row without filtering is_deleted; if a
      // soft-deleted duplicate sorts first, this method would return null even
      // when live rows exist — making callers treat the user as new and mint
      // endless duplicate accounts. Filter is_deleted in the query itself.
      user = await ncMeta
        .knex(MetaTable.USERS)
        .where({ email })
        .where(function () {
          this.where('is_deleted', false).orWhereNull('is_deleted');
        })
        .first();

      if (user) {
        user.meta = parseMetaProp(user);
        await NocoCache.set('root', `${CacheScope.USER}:${email}`, user);
      }
    }

    if (user?.is_deleted) {
      return null;
    }

    return this.castType(user);
  }

  /**
   * Look up a user by email: the exact address first, then any non-alias
   * account sharing its canonical (normalized) form.
   */
  public static async getByCanonicalEmail(
    _email: string,
    ncMeta = Noco.ncMeta,
  ) {
    if (!_email || _email === '') return null;

    // The account registered under this exact address wins over an alias sharing its canonical form.
    const exactUser = await this.getByEmail(_email, ncMeta);
    if (exactUser) return exactUser;

    const canonical = normalizeEmail(_email);
    let user =
      canonical &&
      (await NocoCache.get(
        'root',
        `${CacheScope.USER}:canonical:${canonical}`,
        CacheGetType.TYPE_OBJECT,
      ));

    // A cached soft-deleted row must not short-circuit the live lookup — see
    // getByEmail. Treat a cached soft-deleted hit as a miss and re-query.
    // Entries cached before alias rows were excluded may still hold one.
    // Drop the stale key so it heals even when no live sibling replaces it.
    if (user && (user.is_deleted || isEmailAlias(user.email))) {
      user = null;
      await NocoCache.del('root', `${CacheScope.USER}:canonical:${canonical}`);
    }

    if (!user && canonical) {
      // Resolve to a LIVE row, never a soft-deleted one — see getByEmail. A
      // soft-deleted duplicate that sorts ahead of live rows would otherwise make
      // this return null and cause callers to create endless duplicate accounts.
      const siblings = await ncMeta
        .knex(MetaTable.USERS)
        .where({ canonical_email: canonical })
        .where(function () {
          this.where('is_deleted', false).orWhereNull('is_deleted');
        })
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc');

      // Alias accounts match only by exact address; otherwise prefer one with a password, then the oldest.
      const candidates = siblings.filter((row) => !isEmailAlias(row.email));
      user = candidates.find((row) => row.password) ?? candidates[0];

      if (user) {
        user.meta = parseMetaProp(user);
        await NocoCache.set(
          'root',
          `${CacheScope.USER}:canonical:${canonical}`,
          user,
        );
      }
    }

    if (user?.is_deleted) {
      return null;
    }

    return this.castType(user);
  }

  /**
   * The sign-up token for a pending invitee's mail link. Only the digest is
   * stored, so a link already mailed can't be re-sent: while it is still valid
   * no token is minted and `earlierLinkValid` tells the mail to point at it.
   */
  public static async issueInviteToken(
    user: Pick<
      User,
      'id' | 'invite_token' | 'invite_token_expires' | 'password'
    >,
    ncMeta = Noco.ncMeta,
  ): Promise<{ token?: string; earlierLinkValid: boolean }> {
    if (!user?.invite_token || user.password)
      return { earlierLinkValid: false };

    if (!isTokenExpired(user.invite_token_expires)) {
      return { earlierLinkValid: true };
    }

    const token = uuidv4();
    await this.update(
      user.id,
      {
        invite_token: token,
        invite_token_expires: new Date(Date.now() + INVITE_TOKEN_TTL_MS),
      },
      ncMeta,
    );
    return { token, earlierLinkValid: false };
  }

  /** The user holding a single-use token (reset, verify, invite), by its stored digest. */
  public static async getRowByUserToken(
    column: UserTokenColumn,
    presented: string,
    ncMeta = Noco.ncMeta,
  ): Promise<User | null> {
    const candidates = storedTokenCandidates(presented);
    if (!candidates.length) return null;

    const row = await ncMeta
      .knex(MetaTable.USERS)
      .whereIn(column, candidates)
      .first();
    if (!row) return null;

    await this.rehashMatchedUserToken(row, column, ncMeta);
    return this.castType(row);
  }

  /** Digests a clear single-use token a lookup matched, and drops the cached user. */
  public static async rehashMatchedUserToken(
    user: { id: string; email?: string } & Partial<
      Record<UserTokenColumn, any>
    >,
    column: UserTokenColumn,
    ncMeta = Noco.ncMeta,
  ): Promise<void> {
    const stored = user[column];
    if (
      !(await rehashMatchedToken(
        ncMeta.knex,
        MetaTable.USERS,
        { id: user.id },
        column,
        stored,
      ))
    ) {
      return;
    }
    user[column] = hashStoredToken(stored);

    const keys = [`${CacheScope.USER}:${user.id}`];
    if (user.email) {
      keys.push(
        `${CacheScope.USER}:${user.email}`,
        `${CacheScope.USER}:canonical:${normalizeEmail(user.email)}`,
      );
    }
    await NocoCache.del('root', keys);
  }

  public static async hasPendingInvite(
    inviteToken: string,
    ncMeta = Noco.ncMeta,
  ): Promise<boolean> {
    if (!inviteToken) return false;

    return !!(await ncMeta
      .knex(MetaTable.USERS)
      .whereIn('invite_token', storedTokenCandidates(inviteToken))
      .where(function () {
        this.where('is_deleted', false).orWhereNull('is_deleted');
      })
      .first('id'));
  }

  static async isFirst(ncMeta = Noco.ncMeta) {
    return !(await ncMeta.metaGet2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USERS,
      {},
    ));
  }

  public static async count(
    {
      query = '',
    }: {
      query?: string;
    } = {},
    ncMeta = Noco.ncMeta,
  ): Promise<number> {
    const qb = ncMeta.knex(MetaTable.USERS);

    if (query) {
      qb.where('email', 'like', `%${query.toLowerCase?.()}%`);
    }

    qb.where(function () {
      this.where('is_deleted', false).orWhereNull('is_deleted');
    });

    return (await qb.count('id', { as: 'count' }).first()).count;
  }

  static async get(userId, ncMeta = Noco.ncMeta): Promise<User> {
    let user =
      userId &&
      (await NocoCache.get(
        'root',
        `${CacheScope.USER}:${userId}`,
        CacheGetType.TYPE_OBJECT,
      ));
    if (!user) {
      user = await ncMeta.metaGet2(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.USERS,
        userId,
      );

      if (user) {
        user.meta = parseMetaProp(user);
        await NocoCache.set('root', `${CacheScope.USER}:${userId}`, user);
      }
    }

    if (user?.is_deleted) {
      return null;
    }

    return this.castType(user);
  }

  /**
   * Get multiple users by IDs in a single query.
   * Falls back to cache for each ID first, then fetches remaining from DB.
   */
  static async getByIds(
    userIds: string[],
    ncMeta = Noco.ncMeta,
  ): Promise<Map<string, User>> {
    const result = new Map<string, User>();
    if (!userIds.length) return result;

    const uniqueIds = [...new Set(userIds)];
    const uncachedIds: string[] = [];

    for (const id of uniqueIds) {
      const cached = await NocoCache.get(
        'root',
        `${CacheScope.USER}:${id}`,
        CacheGetType.TYPE_OBJECT,
      );
      if (cached && !cached.is_deleted) {
        result.set(id, this.castType(cached));
      } else if (!cached) {
        uncachedIds.push(id);
      }
    }

    if (uncachedIds.length) {
      const rows = await ncMeta.metaList2(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.USERS,
        {
          xcCondition: {
            _and: [
              { id: { in: uncachedIds } },
              {
                _or: [
                  { is_deleted: { eq: false } },
                  { is_deleted: { eq: null } },
                ],
              },
            ],
          },
        },
      );

      for (const row of rows) {
        row.meta = parseMetaProp(row);
        await NocoCache.set('root', `${CacheScope.USER}:${row.id}`, row);
        result.set(row.id, this.castType(row));
      }
    }

    return result;
  }

  static async getByRefreshToken(refresh_token, ncMeta = Noco.ncMeta) {
    const userRefreshToken = await UserRefreshToken.getByToken(
      refresh_token,
      ncMeta,
    );

    if (!userRefreshToken) {
      return null;
    }

    const user = await ncMeta.metaGet2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USERS,
      userRefreshToken.fk_user_id,
    );

    if (user?.is_deleted) {
      return null;
    }

    if (user) {
      user.meta = parseMetaProp(user);
    }

    return this.castType(user);
  }

  public static async list(
    {
      limit,
      offset,
      query = '',
    }: {
      limit?: number | undefined;
      offset?: number | undefined;
      query?: string;
    } = {},
    ncMeta = Noco.ncMeta,
  ) {
    let queryBuilder = ncMeta.knex(MetaTable.USERS);

    if (offset) queryBuilder = queryBuilder.offset(offset);

    if (limit) queryBuilder = queryBuilder.limit(limit);

    queryBuilder = queryBuilder
      .select(
        `${MetaTable.USERS}.id`,
        `${MetaTable.USERS}.email`,
        `${MetaTable.USERS}.email_verified`,
        `${MetaTable.USERS}.invite_token`,
        `${MetaTable.USERS}.created_at`,
        `${MetaTable.USERS}.updated_at`,
        `${MetaTable.USERS}.roles`,
        `${MetaTable.USERS}.display_name`,
        `${MetaTable.USERS}.is_new_user`,
        `${MetaTable.USERS}.meta`,
        `${MetaTable.USERS}.blocked`,
      )
      .select(
        ncMeta
          .knex(MetaTable.PROJECT_USERS)
          .count()
          .whereRaw(
            `${MetaTable.USERS}.id = ${MetaTable.PROJECT_USERS}.fk_user_id`,
          )
          .as('projectsCount'),
      )
      .where(function () {
        this.where(`${MetaTable.USERS}.is_deleted`, false).orWhereNull(
          `${MetaTable.USERS}.is_deleted`,
        );
      });
    if (query) {
      queryBuilder.where(function () {
        this.where(function () {
          this.whereNotNull('display_name')
            .andWhereNot('display_name', '')
            .andWhere('display_name', 'like', `%${query.toLowerCase()}%`);
        }).orWhere(function () {
          this.where('email', 'like', `%${query.toLowerCase()}%`);
        });
      });
    }

    return queryBuilder;
  }

  /** Never return it from an API. */
  static async getInternalMeta(
    userId: string,
    ncMeta = Noco.ncMeta,
  ): Promise<UserInternalMeta> {
    const row = await ncMeta
      .knexConnection(MetaTable.USERS)
      .where({ id: userId })
      .first('internal_meta');

    return parseMetaProp(row, 'internal_meta') ?? {};
  }

  /**
   * Adds the given keys. One that is already saved keeps its value, also inside
   * `signup`: an invite writes part of it, its acceptance the rest. Returns what was saved before.
   */
  static async addInternalMeta(
    userId: string,
    added: UserInternalMeta,
    ncMeta = Noco.ncMeta,
  ): Promise<UserInternalMeta> {
    return ncMeta.knexConnection.transaction(async (trx) => {
      // Locked, so concurrent writers can't replace or drop each other's keys.
      const row = await trx(MetaTable.USERS)
        .where({ id: userId })
        .forUpdate()
        .first('internal_meta');

      const saved: UserInternalMeta = parseMetaProp(row, 'internal_meta') ?? {};
      const internal_meta: UserInternalMeta = { ...added, ...saved };
      if (added.signup) {
        internal_meta.signup = { ...added.signup, ...saved.signup };
      }

      await trx(MetaTable.USERS)
        .where({ id: userId })
        .update({
          internal_meta: stringifyMetaProp({ internal_meta }, 'internal_meta'),
        });

      return saved;
    });
  }

  static async delete(userId: string, ncMeta = Noco.ncMeta) {
    if (!userId) NcError.badRequest('userId is required');

    const user = await this.get(userId, ncMeta);

    if (!user) NcError.userNotFound(userId);

    // clear all user related cache
    await this.clearCache(userId, ncMeta);

    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.PUSH_DEVICES,
      { fk_user_id: userId },
    );

    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_RECENT_VIEWS,
      { fk_user_id: userId },
    );

    // Expired rather than deleted: the clean-up also deletes the saved token.
    // Without its attempt, a running job stops.
    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.NOTION_IMPORTS,
      { expires_at: ncMeta.now(), attempt: null },
      { fk_user_id: userId },
    );

    return await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USERS,
      userId,
    );
  }

  public static async softDelete(userId: string, ncMeta = Noco.ncMeta) {
    const user = await this.get(userId, ncMeta);

    if (!user) NcError.userNotFound(userId);

    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USERS,
      {
        email: `deleted_${user.id}@user.invalid`,
        canonical_email: null,
        display_name: 'Anonymous',
        password: null,
        salt: null,
        avatar: null,
        invite_token: null,
        reset_password_token: null,
        email_verification_token: null,
        token_version: null,
        totp_secret: null,
        totp_enabled: false,
        totp_backup_codes: null,
        internal_meta: null,
        deleted_at: ncMeta.knex.fn.now(),
        is_deleted: true,
      },
      userId,
    );

    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.PUSH_DEVICES,
      { fk_user_id: userId },
    );

    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_RECENT_VIEWS,
      { fk_user_id: userId },
    );

    // Expired rather than deleted: the clean-up also deletes the saved token.
    // Without its attempt, a running job stops.
    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.NOTION_IMPORTS,
      { expires_at: ncMeta.now(), attempt: null },
      { fk_user_id: userId },
    );

    await this.clearCache(userId, ncMeta);
  }

  /** Emails of active super admins. */
  static async superAdminEmails(ncMeta = Noco.ncMeta): Promise<string[]> {
    const users = await ncMeta
      .knexConnection(MetaTable.USERS)
      .select('email', 'roles', 'blocked', 'is_deleted')
      .where('roles', 'like', `%${OrgUserRoles.SUPER_ADMIN}%`);

    return users
      .filter(
        (u) =>
          u.email &&
          !u.blocked &&
          !u.is_deleted &&
          extractRolesObj(u.roles)?.[OrgUserRoles.SUPER_ADMIN],
      )
      .map((u) => u.email);
  }

  /** Blocks sign-in and every token type, and ends live sessions now. */
  static async block(userId: string, reason?: string, ncMeta = Noco.ncMeta) {
    await this.update(
      userId,
      {
        blocked: true,
        blocked_reason: reason ?? null,
        token_version: randomTokenString(),
      },
      ncMeta,
    );
    await UserRefreshToken.deleteAllUserToken(userId, ncMeta);
    await NocoSocket.disconnectUsers([userId]);
  }

  /**
   * `block`, unless already blocked: then false, and the existing reason stays.
   * For automatic blocks, which must not overwrite a person's.
   */
  static async blockIfActive(
    userId: string,
    reason: string,
    ncMeta = Noco.ncMeta,
  ): Promise<boolean> {
    let claimed: number;
    try {
      claimed = await ncMeta
        .knexConnection(MetaTable.USERS)
        .where({ id: userId })
        .where((qb) => qb.where('blocked', false).orWhereNull('blocked'))
        .update({
          blocked: true,
          blocked_reason: reason,
          token_version: randomTokenString(),
        });
    } catch (e) {
      // It can be stored all the same, and the cached row says not blocked.
      await this.dropCached(userId, ncMeta).catch(() => undefined);
      throw e;
    }
    if (!claimed) return false;

    await this.endAccess(userId, ncMeta);
    return true;
  }

  /** For an account that is blocked already. Tries each part before it throws. */
  static async endAccess(userId: string, ncMeta = Noco.ncMeta): Promise<void> {
    const failures: unknown[] = [];
    for (const end of [
      () => this.dropCached(userId, ncMeta),
      () => UserRefreshToken.deleteAllUserToken(userId, ncMeta),
      () => NocoSocket.disconnectUsers([userId]),
    ]) {
      try {
        await end();
      } catch (e) {
        failures.push(e);
      }
    }
    if (failures.length) throw failures[0];
  }

  /** `clearCache` without the member lists, which don't say who is blocked. */
  private static async dropCached(userId: string, ncMeta = Noco.ncMeta) {
    // First, as it needs no DB.
    await NocoCache.del('root', `${CacheScope.USER}:${userId}`);
    const row = await ncMeta
      .knexConnection(MetaTable.USERS)
      .where({ id: userId })
      .first('email');
    if (!row?.email) return;
    await NocoCache.del('root', [
      `${CacheScope.USER}:${row.email}`,
      `${CacheScope.USER}:canonical:${normalizeEmail(row.email)}`,
    ]);
  }

  static async unblock(userId: string, ncMeta = Noco.ncMeta) {
    await this.update(userId, { blocked: false, blocked_reason: null }, ncMeta);
  }

  // Called from auth-resolution paths only (not getWithRoles, whose callers
  // resolve target users). Never echoes blocked_reason to the subject.
  static assertNotBlocked(user: { blocked?: boolean }): void {
    if (!user?.blocked) return;
    NcError.unauthorized('User is blocked. Please contact administrator.');
  }

  static async getWithRoles(
    context: NcContext,
    userId: string,
    args: {
      user?: User;
      baseId?: string;
      orgId?: string;
      workspaceId?: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const user = args.user ?? (await this.get(userId, ncMeta));

    if (!user) NcError.userNotFound(userId);

    // Super admin is treated as owner of all workspaces and bases
    if (extractRolesObj(user.roles)?.[OrgUserRoles.SUPER_ADMIN]) {
      return {
        ...sanitiseUserObj(user),
        roles: extractRolesObj(user.roles),
        workspace_roles: args.workspaceId
          ? { [WorkspaceUserRoles.OWNER]: true }
          : null,
        base_roles: args.baseId ? { [ProjectRoles.OWNER]: true } : null,
      } as any;
    }

    const baseRoles = await new Promise((resolve) => {
      if (args.baseId) {
        BaseUser.get(context, args.baseId, user.id, ncMeta).then(
          async (baseUser) => {
            const roles = baseUser?.roles;
            // + (user.roles ? `,${user.roles}` : '');
            if (roles) {
              // If role is INHERIT (can be 'inherit' string), treat it as null to fall back to workspace roles
              // Since INHERIT at base level means inherit from workspace level
              if (roles === ProjectRoles.INHERIT) {
                resolve(null);
              } else {
                resolve(extractRolesObj(roles));
              }
            } else {
              resolve(null);
            }
            // todo: cache
          },
        );
      } else {
        resolve(null);
      }
    });

    let workspaceRoles: Record<string, boolean> | null = null;

    if (args.workspaceId) {
      const wsUser = await WorkspaceUser.get(
        args.workspaceId,
        user.id,
        {},
        ncMeta,
      );
      if (wsUser?.roles) {
        workspaceRoles = extractRolesObj(wsUser.roles);
      }
    }

    // If no explicit base role, inherit from workspace role
    let effectiveBaseRoles = baseRoles;
    if (!effectiveBaseRoles && workspaceRoles) {
      const wsRoleStr = Object.keys(workspaceRoles).find(
        (k) => workspaceRoles[k],
      ) as WorkspaceUserRoles | undefined;
      if (wsRoleStr) {
        const projectRole = WorkspaceRolesToProjectRoles[wsRoleStr];
        if (
          projectRole &&
          projectRole !== ProjectRoles.NO_ACCESS &&
          projectRole !== ProjectRoles.INHERIT
        ) {
          effectiveBaseRoles = extractRolesObj(projectRole);
        }
      }
    }

    return {
      ...sanitiseUserObj(user),
      roles: user.roles ? extractRolesObj(user.roles) : null,
      base_roles: effectiveBaseRoles ? effectiveBaseRoles : null,
      workspace_roles: workspaceRoles,
    } as UserType & {
      roles: Record<string, boolean>;
      base_roles: Record<string, boolean>;
      workspace_roles: Record<string, boolean>;
    };
  }

  protected static async clearCache(userId: string, ncMeta = Noco.ncMeta) {
    const user = await this.get(userId, ncMeta);
    if (!user) NcError.userNotFound(userId);

    // todo: skip base user cache delete based on flag
    const bases = await BaseUser.getProjectsList(userId, {}, ncMeta);

    for (const base of bases) {
      await NocoCache.deepDel(
        { workspace_id: base.fk_workspace_id, base_id: base.id },
        `${CacheScope.BASE_USER}:${base.id}:list`,
        CacheDelDirection.PARENT_TO_CHILD,
      );
    }

    // clear all user related cache
    await NocoCache.del('root', `${CacheScope.USER}:${userId}`);
    await NocoCache.del('root', `${CacheScope.USER}:${user.email}`);
    if (user.email) {
      await NocoCache.del(
        'root',
        `${CacheScope.USER}:canonical:${normalizeEmail(user.email)}`,
      );
    }
  }

  public static async signUserImage(
    users: Partial<UserType> | Partial<UserType>[],
  ) {
    if (!users) return;

    const promises = [];

    try {
      for (const user of Array.isArray(users) ? users : [users]) {
        if (!ncIsObject(user)) {
          continue;
        }

        user.meta = parseMetaProp(user);

        if (
          user.meta &&
          (user.meta as Record<string, any>).icon &&
          (user.meta as Record<string, any>).iconType === IconType.IMAGE
        ) {
          promises.push(
            PresignedUrl.signAttachment({
              attachment: (user.meta as Record<string, any>).icon,
            }),
          );
        }
      }

      await Promise.all(promises);
    } catch {}
  }
}
