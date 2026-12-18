import type { Knex } from 'knex';
import { secretEquals, sha256Hex } from '~/helpers/sha256';

// Marks a stored digest, so a value read from the meta DB never passes as the secret itself.
const HASH_PREFIX = 'sha256:';

export const isHashedToken = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(HASH_PREFIX);

// What to store for a bearer secret. Empty values and stored digests pass through.
export const hashStoredToken = <T>(value: T): T | string =>
  typeof value === 'string' && value.length && !isHashedToken(value)
    ? HASH_PREFIX + sha256Hex(value)
    : value;

// Stored values a presented secret may match: its digest, plus the clear value
// for rows nc_job_025 has not hashed yet. A presented digest only matches by hash.
export const storedTokenCandidates = (presented: unknown): string[] => {
  if (typeof presented !== 'string' || !presented) return [];
  const hashed = HASH_PREFIX + sha256Hex(presented);
  return isHashedToken(presented) ? [hashed] : [hashed, presented];
};

export const storedTokenMatches = (presented: unknown, stored: unknown) =>
  typeof stored === 'string' &&
  !!stored.length &&
  storedTokenCandidates(presented).some((c) => secretEquals(c, stored));

export const USER_TOKEN_COLUMNS = [
  'invite_token',
  'reset_password_token',
  'email_verification_token',
] as const;

export type UserTokenColumn = (typeof USER_TOKEN_COLUMNS)[number];

// Hashes the single-use user tokens in a users-table write, in place.
export const hashUserTokenColumns = <T extends Record<string, any>>(
  data: T,
): T => {
  for (const column of USER_TOKEN_COLUMNS) {
    if (column in data) {
      (data as Record<string, any>)[column] = hashStoredToken(data[column]);
    }
  }
  return data;
};

// List responses carry a pending flag instead of the stored digest.
export const withInvitePending = <T extends object>(
  row: T & { invite_token?: unknown },
) => {
  if (!('invite_token' in row)) return row;
  const { invite_token, ...rest } = row;
  return { ...rest, invite_pending: !!invite_token };
};

// Rewrites a clear value a lookup just matched, so the row stops holding
// plaintext before nc_job_025 reaches it. Returns rows changed.
export const rehashMatchedToken = async (
  knex: Knex,
  table: string,
  where: Record<string, unknown>,
  column: string,
  stored: unknown,
): Promise<number> => {
  if (typeof stored !== 'string' || !stored || isHashedToken(stored)) return 0;
  return Number(
    await knex(table)
      .where({ ...where, [column]: stored })
      .update({ [column]: hashStoredToken(stored) }),
  );
};
