import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from 'crypto';
import dayjs from 'dayjs';
import type { Knex } from 'knex';
import type { SessionClient, SessionEndReason, SessionExtra } from 'nocodb-sdk';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import { extractProps } from '~/helpers/extractProps';
import { CacheGetType, MetaTable, RootScopes } from '~/utils/globals';
import { parseMetaProp, stringifyMetaProp } from '~/utils/modelUtils';
import { NC_REFRESH_TOKEN_EXP_IN_DAYS } from '~/constants';
import { secretEquals, sha256Hex } from '~/helpers/sha256';

// The row a presented token names. New rows carry only the hash; a clear
// `token` (an older row, or one a pod on an older image rotated) wins over it.
const presentedTokenCondition = (token: string) => (qb: Knex.QueryBuilder) =>
  qb
    .where('token', token)
    .orWhere((q) => q.whereNull('token').where('token_hash', sha256Hex(token)));

// A pending mobile hand-off code: never a session, never a refresh token.
const HANDOFF_CLIENT = 'handoff';

// An ended session kept until it would have expired, for its refresh to say so.
const SUPERSEDED_CLIENT = 'superseded';

// The install a mobile session started on, as a hash in its meta: not part of the JWT's `extra`.
const DEVICE_KEY = 'device_key';

// What a tombstone's `meta` holds: why the session ended, and the install it
// was on, for the session re-issued after it.
const endedMeta = (endReason: SessionEndReason, deviceKey?: string) =>
  JSON.stringify({
    endReason,
    ...(deviceKey ? { [DEVICE_KEY]: deviceKey } : {}),
  });

// A device back after this long gets the plain invalid-token error.
const SUPERSEDED_TTL_DAYS = 7;
const SUPERSEDED_MAX_PER_USER = 20;

// Rows from before the `client` column are web sessions.
const clientCondition = (client: SessionClient | typeof HANDOFF_CLIENT) =>
  client === 'web'
    ? { _or: [{ client: { eq: null } }, { client: { eq: 'web' } }] }
    : { client: { eq: client } };

const isSessionRow = {
  _or: [clientCondition('web'), clientCondition('mobile')],
};

// Unguessable from the code alone, so a leaked code can't pose as a refresh token.
const handoffToken = (code: string) =>
  `handoff:${createHmac('sha256', Noco.getConfig().auth.jwt.secret)
    .update(code)
    .digest('hex')}`;

// Bounds how long an instance with its own in-memory cache may miss a sign-out.
const ACTIVE_SESSIONS_TTL_SECONDS = 30;
const activeSessionsKey = (userId: string) => `user_sessions:${userId}`;

const ROTATION_GRACE_SECONDS = 60;

interface RotationGrace {
  /** The successor token, sealed with {@link sealSuccessor}. */
  sealed: string;
  fk_user_id: string;
  until: number;
}

const rotationGraceKey = (token: string) =>
  `refresh_token_grace:${createHash('sha256').update(token).digest('hex')}`;

// Keyed by the rotated-out token, which the cache never holds: a cache dump
// yields no usable refresh token.
const successorKey = (oldToken: string) =>
  createHmac('sha256', Noco.getConfig().auth.jwt.secret)
    .update(`refresh_token_grace:${oldToken}`)
    .digest();

const sealSuccessor = (oldToken: string, next: string) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', successorKey(oldToken), iv);
  const body = Buffer.concat([cipher.update(next, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), body]
    .map((b) => b.toString('base64url'))
    .join('.');
};

const openSuccessor = (oldToken: string, sealed: unknown): string | null => {
  if (typeof sealed !== 'string') return null;
  const [iv, tag, body] = sealed
    .split('.')
    .map((part) => Buffer.from(part, 'base64url'));
  if (!iv || !tag || !body) return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      successorKey(oldToken),
      iv,
    );
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString(
      'utf8',
    );
  } catch {
    return null;
  }
};

/** A mobile app install's id, as the app sends it at sign-in. */
export const isInstallId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9-]{16,64}$/.test(value);

const deviceKeyOf = (row: { meta?: unknown }): string | undefined =>
  parseMetaProp(row)?.[DEVICE_KEY];

export default class UserRefreshToken {
  fk_user_id: string;
  token: string;
  expires_at: any;
  meta?: any;
  /** Every sign-in's id; its JWTs carry it as `sid`, valid while this row exists. */
  session_id?: string;
  /** What the session list shows for this device. */
  device?: string;
  client?:
    | SessionClient
    | typeof HANDOFF_CLIENT
    | typeof SUPERSEDED_CLIENT
    | null;
  created_at?: any;
  updated_at?: any;

  public static async insert(
    userRefreshToken: Partial<UserRefreshToken>,
    ncMeta = Noco.ncMeta,
  ) {
    // clear old invalid tokens before inserting new one
    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {
        fk_user_id: userRefreshToken.fk_user_id,
      },
      {
        expires_at: {
          lt: dayjs().toDate(),
        },
      },
    );

    const insertObj = extractProps(userRefreshToken, [
      'fk_user_id',
      'token',
      'expires_at',
      'meta',
      'session_id',
      'client',
      'device',
    ]);

    // set expiry based on the env or default value
    if (!('expires_at' in insertObj)) {
      insertObj.expires_at = dayjs()
        .add(NC_REFRESH_TOKEN_EXP_IN_DAYS, 'day')
        .toDate();
    }

    if ('meta' in insertObj) {
      insertObj.meta = stringifyMetaProp(insertObj);
    }

    await ncMeta.metaInsert2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      // Stored as a hash only; the caller keeps the clear token.
      { ...insertObj, token: null, token_hash: sha256Hex(insertObj.token) },
      true,
    );
    return insertObj;
  }

  // todo: caching
  /**
   * Rotate a refresh token as an atomic compare-and-swap. Returns the number of
   * rows affected: 1 if this caller won the rotation, 0 if the old token was
   * already rotated/revoked (concurrent reuse / replay). Callers MUST reject on
   * a 0 result rather than minting a second valid token.
   */
  static async updateOldToken(
    oldToken: string,
    newToken: string,
    ncMeta = Noco.ncMeta,
  ): Promise<number> {
    if (typeof oldToken !== 'string' || !oldToken) return 0;

    // `metaUpdate` returns the rows-affected count, so the compare-and-swap is
    // at the SQL level. Prefer it over raw knex for the scope checks and
    // `updated_at` stamping.
    const affected = await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {
        token: null,
        token_hash: sha256Hex(newToken),
        expires_at: dayjs().add(NC_REFRESH_TOKEN_EXP_IN_DAYS, 'day').toDate(),
      },
      {},
      (qb: Knex.QueryBuilder) =>
        qb
          .where(presentedTokenCondition(oldToken))
          // A refresh that read its row just before a sign-in ended it.
          .andWhere((q) =>
            q.whereNull('client').orWhereNot('client', SUPERSEDED_CLIENT),
          ),
    );

    return Number(affected) || 0;
  }

  static async deleteToken(token: string, ncMeta = Noco.ncMeta) {
    if (typeof token !== 'string' || !token) return 0;

    // Read first: the user's cached session list goes with the row.
    const row = await this.getByToken(token, ncMeta);
    const result = await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {},
      presentedTokenCondition(token),
    );
    if (row?.fk_user_id) await this.forgetActiveSessions(row.fk_user_id);
    return result;
  }

  static async deleteAllUserToken(userId: string, ncMeta = Noco.ncMeta) {
    const result = await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {
        fk_user_id: userId,
      },
    );
    // Their phones' push tokens go with the sessions.
    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.PUSH_DEVICES,
      { fk_user_id: userId },
    );
    await this.forgetActiveSessions(userId);
    return result;
  }

  /** Ends one session by its id; its JWTs stop working at once. */
  static async deleteSession(
    userId: string,
    sid: string,
    ncMeta = Noco.ncMeta,
  ) {
    if (!userId || !sid) return;
    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { fk_user_id: userId, session_id: sid },
    );
    await this.forgetActiveSessions(userId);
  }

  /**
   * The kind of a live session, or null once it has ended: a JWT with a `sid`
   * is valid only while its session's row exists, so sign-out is immediate and
   * survives restarts. The live sessions are cached briefly; every delete
   * evicts them.
   */
  static async activeSessionClient(
    sid: string,
    userId: string,
    ncMeta = Noco.ncMeta,
  ): Promise<SessionClient | null> {
    if (!sid || !userId) return null;
    const key = activeSessionsKey(userId);
    const cached: string | null = await NocoCache.get(
      'root',
      key,
      CacheGetType.TYPE_STRING,
    );
    const hit: SessionClient | undefined = cached
      ? JSON.parse(cached)[sid]
      : undefined;
    if (hit) return hit;

    const sessions = await this.activeSessions(userId, ncMeta);
    if (!Object.keys(sessions).length) return null;
    await NocoCache.setExpiring(
      'root',
      key,
      JSON.stringify(sessions),
      ACTIVE_SESSIONS_TTL_SECONDS,
    );
    // A delete between the read and the write would leave its session cached:
    // read again, and drop the entry if anything ended meanwhile.
    const now = await this.activeSessions(userId, ncMeta);
    if (Object.keys(sessions).some((s) => !now[s])) {
      await this.forgetActiveSessions(userId);
    }
    return now[sid] ?? null;
  }

  static async isSessionActive(
    sid: string,
    userId: string,
    ncMeta = Noco.ncMeta,
  ): Promise<boolean> {
    return !!(await this.activeSessionClient(sid, userId, ncMeta));
  }

  /** The user's live sessions: id → client kind. */
  private static async activeSessions(
    userId: string,
    ncMeta = Noco.ncMeta,
  ): Promise<Record<string, SessionClient>> {
    const rows = await ncMeta.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {
        condition: { fk_user_id: userId },
        xcCondition: {
          _and: [isSessionRow, { expires_at: { gt: dayjs().toDate() } }],
        },
      },
    );
    const sessions: Record<string, SessionClient> = {};
    for (const row of rows) {
      if (row.session_id) sessions[row.session_id] = this.clientOf(row);
    }
    return sessions;
  }

  private static async forgetActiveSessions(userId: string) {
    await NocoCache.del('root', activeSessionsKey(userId));
  }

  /**
   * A pending hand-off code, valid until `expiresAt`. Its row is tagged so
   * no refresh, sign-out or single-session path treats it as a session.
   */
  static async insertHandoff(
    userId: string,
    code: string,
    expiresAt: Date,
    ncMeta = Noco.ncMeta,
  ) {
    await this.insert(
      {
        fk_user_id: userId,
        token: handoffToken(code),
        expires_at: expiresAt,
        client: HANDOFF_CLIENT,
      },
      ncMeta,
    );
  }

  /**
   * Claims a hand-off code once: an atomic compare-and-swap on its row, so of
   * concurrent exchanges exactly one wins. False when used, expired or unknown.
   */
  static async claimHandoff(code: string, ncMeta = Noco.ncMeta) {
    const token = handoffToken(code);
    const affected = await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { expires_at: dayjs(0).toDate() },
      {},
      (qb: Knex.QueryBuilder) =>
        qb
          .where(presentedTokenCondition(token))
          .andWhere('expires_at', '>', dayjs().toDate()),
    );
    if (Number(affected) !== 1) return false;
    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {},
      presentedTokenCondition(token),
    );
    return true;
  }

  /**
   * Keeps a rotated-out mobile token usable briefly, so a refresh response lost
   * in transit doesn't sign the device out. A replay gets the same successor.
   */
  static async rememberRotation(
    oldToken: string,
    newToken: string,
    row: Pick<UserRefreshToken, 'fk_user_id' | 'client'>,
  ) {
    if (this.clientOf(row) !== 'mobile') return;
    const seconds = ROTATION_GRACE_SECONDS;
    const until = Date.now() + seconds * 1000;

    const grace: RotationGrace = {
      sealed: sealSuccessor(oldToken, newToken),
      fk_user_id: row.fk_user_id,
      until,
    };
    await NocoCache.setExpiring(
      'root',
      rotationGraceKey(oldToken),
      JSON.stringify(grace),
      seconds,
    );
  }

  /**
   * The live mobile session a rotated-out token still stands for. Dead as soon
   * as that session's row is rotated again or deleted, so any revocation also
   * ends it.
   */
  static async getByRotatedToken(
    token: string,
    ncMeta = Noco.ncMeta,
  ): Promise<{
    row: UserRefreshToken;
    /** The session's current token. */
    token: string;
    until: number;
  } | null> {
    const raw = await NocoCache.get(
      'root',
      rotationGraceKey(token),
      CacheGetType.TYPE_STRING,
    );
    if (!raw) return null;

    const grace: RotationGrace = JSON.parse(raw);
    if (grace.until < Date.now()) return null;

    const next = openSuccessor(token, grace.sealed);
    if (!next) return null;

    const row = await this.getByToken(next, ncMeta);
    if (
      !row ||
      row.fk_user_id !== grace.fk_user_id ||
      this.clientOf(row) !== 'mobile'
    ) {
      return null;
    }
    return { row, token: next, until: grace.until };
  }

  /**
   * Starts a session: a refresh token row with its own id. Returns the id,
   * for the JWT minted next (`sid`).
   */
  static async startSession(
    param: {
      fk_user_id: string;
      token: string;
      client: SessionClient;
      meta?: SessionExtra;
      device?: string;
      installId?: string;
      /** The install key of the session this one replaces, from {@link deviceKeyOfSession}. */
      deviceKey?: string;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<string> {
    const { installId, deviceKey, ...row } = param;
    const key = installId ? sha256Hex(installId) : deviceKey;
    const session_id = randomBytes(16).toString('hex');
    await this.insert(
      {
        ...row,
        session_id,
        ...(key ? { meta: { ...row.meta, [DEVICE_KEY]: key } } : {}),
      },
      ncMeta,
    );
    return session_id;
  }

  /** The install a session of the user started on, live or ended. */
  static async deviceKeyOfSession(
    userId: string,
    sid: string,
    ncMeta = Noco.ncMeta,
  ): Promise<string | undefined> {
    if (!userId || !sid) return undefined;
    const row = await ncMeta.metaGet2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { fk_user_id: userId, session_id: sid },
    );
    return row ? deviceKeyOf(row) : undefined;
  }

  /**
   * Ends the user's live sessions of `client` that `installId` started, and
   * nothing else: no other device's session, nor one without a session id.
   */
  static async endInstallSessions(
    userId: string,
    client: SessionClient,
    installId: string,
    ncMeta = Noco.ncMeta,
  ): Promise<string[]> {
    const key = sha256Hex(installId);
    const rows = await ncMeta.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {
        condition: { fk_user_id: userId },
        xcCondition: {
          _and: [
            clientCondition(client),
            { expires_at: { gt: dayjs().toDate() } },
          ],
        },
      },
    );
    const ended = rows
      .filter((row) => row.session_id && deviceKeyOf(row) === key)
      .map((row) => row.session_id as string);
    if (!ended.length) return ended;

    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {
        client: SUPERSEDED_CLIENT,
        meta: endedMeta('signed_in_elsewhere', key),
      },
      { fk_user_id: userId },
      { _and: [clientCondition(client), { session_id: { in: ended } }] },
    );
    await this.pruneSuperseded(userId, ncMeta);
    await this.forgetActiveSessions(userId);
    return ended;
  }

  /** The user's live sessions, newest first. */
  static async listSessions(userId: string, ncMeta = Noco.ncMeta) {
    const rows = await ncMeta.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {
        condition: { fk_user_id: userId },
        xcCondition: {
          _and: [isSessionRow, { expires_at: { gt: dayjs().toDate() } }],
        },
        orderBy: { created_at: 'desc' },
      },
    );
    return rows
      .filter((row) => row.session_id)
      .map((row) => ({
        id: row.session_id as string,
        client: this.clientOf(row),
        device: (row.device as string) ?? null,
        created_at: row.created_at,
        last_active_at: row.updated_at ?? row.created_at,
      }));
  }

  /**
   * Ends one live session of the user, leaving a tombstone. False when the id
   * isn't one of theirs or has already ended.
   */
  static async endSession(
    userId: string,
    sid: string,
    reason: SessionEndReason,
    ncMeta = Noco.ncMeta,
  ): Promise<boolean> {
    if (!userId || !sid) return false;
    const affected = await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { client: SUPERSEDED_CLIENT, meta: endedMeta(reason) },
      { fk_user_id: userId, session_id: sid },
      {
        _and: [isSessionRow, { expires_at: { gt: dayjs().toDate() } }],
      },
    );
    if (!Number(affected)) return false;
    await this.pruneSuperseded(userId, ncMeta);
    await this.forgetActiveSessions(userId);
    return true;
  }

  /** A row from before session ids gets one, so its next JWT carries `sid`. */
  static async ensureSessionId(
    row: Pick<UserRefreshToken, 'token' | 'session_id'>,
    ncMeta = Noco.ncMeta,
  ): Promise<string> {
    if (row.session_id) return row.session_id;
    const session_id = randomBytes(16).toString('hex');
    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { session_id },
      {},
      presentedTokenCondition(row.token),
    );
    return session_id;
  }

  static clientOf(token: Pick<UserRefreshToken, 'client'>): SessionClient {
    return token.client === 'mobile' ? 'mobile' : 'web';
  }

  /**
   * Ends the user's live sessions of one client kind, leaving the other's and
   * the `keep` most recently active of its own. Returns the ended session ids.
   * `legacy`: one ended had no session id, so its JWT outlives its row.
   * `installId`: the sessions that install started all end, so a stolen one
   * that keeps refreshing can't outrank its own device's next sign-in.
   */
  static async deleteAllUserTokenOfClient(
    userId: string,
    client: SessionClient,
    { keep = 0, installId }: { keep?: number; installId?: string } = {},
    ncMeta = Noco.ncMeta,
  ): Promise<{ ended: string[]; legacy: boolean }> {
    const rows = await ncMeta.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {
        condition: { fk_user_id: userId },
        xcCondition: clientCondition(client),
        // MySQL ties on whole seconds; the stable sort below keeps this order.
        orderBy: { created_at: 'desc' },
      },
    );
    const time = (value: unknown) => dayjs(value as string).valueOf();
    const live = rows.filter((row) => dayjs(row.expires_at).isAfter(dayjs()));
    const ownKey = installId ? sha256Hex(installId) : undefined;
    const kept = live
      .filter(
        (row) => row.session_id && (!ownKey || deviceKeyOf(row) !== ownKey),
      )
      .sort(
        (a, b) =>
          time(b.updated_at ?? b.created_at) -
            time(a.updated_at ?? a.created_at) ||
          time(b.created_at) - time(a.created_at),
      )
      .slice(0, keep)
      .map((row) => row.session_id as string);
    const endedRows = live.filter((row) => !kept.includes(row.session_id));
    const ended = endedRows
      .map((row) => row.session_id)
      .filter((sid): sid is string => !!sid);
    const legacy = endedRows.some((row) => !row.session_id);
    if (!endedRows.length) return { ended, legacy };

    // The row stops being a session, so its JWT and rotation grace die with
    // it; the tombstone lets its refresh say why.
    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { client: SUPERSEDED_CLIENT, meta: endedMeta('signed_in_elsewhere') },
      { fk_user_id: userId },
      // Only the rows read: a session started since then is not ended.
      {
        _and: [
          clientCondition(client),
          {
            _or: [{ session_id: { eq: null } }, { session_id: { in: ended } }],
          },
        ],
      },
    );
    await this.pruneSuperseded(userId, ncMeta);
    await this.forgetActiveSessions(userId);
    return { ended, legacy };
  }

  /**
   * Ends every session of the user, web and mobile, leaving tombstones so each
   * device is told it was ended rather than that its token was never valid.
   */
  static async supersedeAllUserTokens(
    userId: string,
    reason: SessionEndReason,
    ncMeta = Noco.ncMeta,
  ) {
    const installs = (
      await ncMeta.metaList2(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.USER_REFRESH_TOKENS,
        {
          condition: { fk_user_id: userId, client: 'mobile' },
          fields: ['session_id', 'meta'],
        },
      )
    ).filter((row) => row.session_id && deviceKeyOf(row));
    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { client: SUPERSEDED_CLIENT, meta: endedMeta(reason) },
      { fk_user_id: userId },
      isSessionRow,
    );
    // The caller's re-issued session carries its install on from here.
    for (const row of installs) {
      await ncMeta.metaUpdate(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.USER_REFRESH_TOKENS,
        { meta: endedMeta(reason, deviceKeyOf(row)) },
        {
          fk_user_id: userId,
          session_id: row.session_id,
          client: SUPERSEDED_CLIENT,
        },
      );
    }
    // Pending hand-offs are not sessions; nothing to tell.
    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { fk_user_id: userId },
      { client: { eq: HANDOFF_CLIENT } },
    );
    await this.pruneSuperseded(userId, ncMeta);
    await this.forgetActiveSessions(userId);
  }

  /** Keeps a user's tombstones short-lived and few; they only tell a device why it was signed out. */
  private static async pruneSuperseded(userId: string, ncMeta = Noco.ncMeta) {
    const cutoff = dayjs().add(SUPERSEDED_TTL_DAYS, 'day').toDate();
    await ncMeta.metaDelete(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { fk_user_id: userId, client: SUPERSEDED_CLIENT },
      { expires_at: { lt: dayjs().toDate() } },
    );
    await ncMeta.metaUpdate(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { expires_at: cutoff },
      { fk_user_id: userId, client: SUPERSEDED_CLIENT },
      { expires_at: { gt: cutoff } },
    );

    const excess = await ncMeta.metaList2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      {
        condition: { fk_user_id: userId, client: SUPERSEDED_CLIENT },
        fields: ['token', 'token_hash'],
        // When it ended, not when the session began.
        orderBy: { updated_at: 'desc' },
        offset: SUPERSEDED_MAX_PER_USER,
        // `offset` needs a `limit` on some dialects.
        limit: 1000,
      },
    );
    for (const row of excess) {
      await ncMeta.metaDelete(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.USER_REFRESH_TOKENS,
        {},
        (qb: Knex.QueryBuilder) =>
          row.token
            ? qb.where('token', row.token)
            : qb.where('token_hash', row.token_hash),
      );
    }
  }

  /** Why the session `token` belonged to was ended; null when it wasn't ended by the server. */
  static async endReasonOf(
    token: string,
    ncMeta = Noco.ncMeta,
  ): Promise<SessionEndReason | null> {
    const row = await this.findRow(token, ncMeta);
    if (row?.client !== SUPERSEDED_CLIENT) return null;
    // Past its week, a device gets the plain invalid-token error.
    if (row.expires_at && dayjs(row.expires_at).isBefore(dayjs())) return null;
    return row.meta?.endReason ?? 'signed_in_elsewhere';
  }

  static async getByToken(
    token: string,
    ncMeta = Noco.ncMeta,
  ): Promise<UserRefreshToken> {
    const row = await this.findRow(token, ncMeta);

    // Neither a pending hand-off nor an ended session is a live token.
    if (row?.client === HANDOFF_CLIENT || row?.client === SUPERSEDED_CLIENT) {
      return null;
    }
    return row;
  }

  private static async findRow(
    token: string,
    ncMeta = Noco.ncMeta,
  ): Promise<UserRefreshToken> {
    if (typeof token !== 'string' || !token) return null;

    let userToken = await ncMeta.metaGet2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { token_hash: sha256Hex(token) },
    );

    // A stale hash: a pod on the previous image rotated `token` past it.
    if (userToken?.token != null && !secretEquals(userToken.token, token)) {
      userToken = null;
    }

    // Rows issued before the hash column, until the backfill job reaches them.
    userToken ??= await ncMeta.metaGet2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USER_REFRESH_TOKENS,
      { token },
    );

    if (!userToken) return null;

    // Written in clear (an older row): keep only its hash from now on.
    if (userToken.token != null) {
      await ncMeta.metaUpdate(
        RootScopes.ROOT,
        RootScopes.ROOT,
        MetaTable.USER_REFRESH_TOKENS,
        { token: null, token_hash: sha256Hex(token) },
        {},
        (qb: Knex.QueryBuilder) => qb.where('token', token),
      );
    }

    // Callers read the presented token back from the row.
    userToken.token = token;
    delete userToken.token_hash;

    const meta = parseMetaProp(userToken);
    if (meta && typeof meta === 'object' && DEVICE_KEY in meta) {
      const { [DEVICE_KEY]: _deviceKey, ...extra } = meta;
      userToken.meta = extra;
    } else {
      userToken.meta = meta;
    }

    return userToken;
  }
}
