import { createHash } from 'crypto';
import { Logger } from '@nestjs/common';
import {
  isServiceUser,
  NcApiVersion,
  NcErrorType,
  ServiceUserType,
} from 'nocodb-sdk';
import type { NcContext } from '~/interface/config';
import { mapExceptionToResponse } from '~/filters/global-exception/exception-mapper';
import { NcBaseErrorv2, NcError } from '~/helpers/catchError';
import IdempotencyKey, { IdempotencyKeyStatus } from '~/models/IdempotencyKey';
import {
  trackWriteOutcome,
  writeCanRetry,
  type WriteOutcome,
} from '~/helpers/writeOutcome';

const logger = new Logger('Idempotency');

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
/** How long an unfinished request holds its key before its outcome counts as unknown. */
export const IDEMPOTENCY_LEASE_MS = 10 * 60 * 1000;
const MAX_KEY_LENGTH = 255;

const stableStringify = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
};

/** The key from an `Idempotency-Key` header or `idempotency_key` query parameter. */
export function idempotencyKeyOf(req: {
  headers?: Record<string, unknown>;
  query?: Record<string, unknown>;
}): string | undefined {
  const raw = req?.headers?.['idempotency-key'] ?? req?.query?.idempotency_key;
  return typeof raw === 'string' ? raw : undefined;
}

/**
 * Runs a write once per key: a repeat with the same key and request returns
 * the saved result. Scoped to the base and the user, kept for 24 hours.
 *
 * A failure frees the key when nothing was written: a 4xx, or a 5xx whose
 * transactions all rolled back. Any other failure is saved and replayed.
 */
export async function runIdempotent<T>(
  context: NcContext,
  param: { key?: string; operation: string; request: unknown },
  write: () => Promise<T>,
): Promise<T> {
  const key = param.key?.trim();
  if (!key) return write();
  if (key.length > MAX_KEY_LENGTH) {
    NcError.get(context).badRequest(
      `Idempotency-Key must be at most ${MAX_KEY_LENGTH} characters`,
    );
  }
  // Without a user, or as the anonymous user every public caller shares,
  // different people in a base would share one key space.
  if (
    !context.base_id ||
    !context.user?.id ||
    isServiceUser(context.user, ServiceUserType.ANONYMOUS_USER)
  ) {
    return write();
  }

  const requestHash = createHash('sha256')
    .update(
      stableStringify({ operation: param.operation, request: param.request }),
    )
    .digest('hex');

  const claim = await IdempotencyKey.claim(
    {
      fk_workspace_id: context.workspace_id,
      base_id: context.base_id,
      fk_user_id: context.user.id,
      key,
    },
    requestHash,
    IDEMPOTENCY_TTL_MS,
  );

  if ('existing' in claim) {
    const { existing } = claim;
    if (existing.request_hash !== requestHash) {
      NcError.get(context).idempotencyKeyMismatch();
    }
    if (existing.status !== IdempotencyKeyStatus.COMPLETED) {
      const claimedAt =
        new Date(existing.expires_at).getTime() - IDEMPOTENCY_TTL_MS;
      if (Date.now() - claimedAt > IDEMPOTENCY_LEASE_MS) {
        NcError.get(context).idempotencyKeyOutcomeUnknown();
      }
      NcError.get(context).idempotencyKeyInUse();
    }
    const saved = existing.response ? JSON.parse(existing.response) : null;
    if ((existing.response_status ?? 200) >= 400) {
      throw new NcBaseErrorv2(
        saved?.message ?? saved?.msg ?? 'The original request failed',
        existing.response_status,
        saved?.error ?? NcErrorType.ERR_INTERNAL_SERVER,
        { details: saved?.details },
      );
    }
    return saved as T;
  }

  if (Math.random() < 0.01) {
    IdempotencyKey.purgeExpired().catch((e) =>
      logger.warn(`Failed to purge expired idempotency keys: ${e?.message}`),
    );
  }

  const outcome: WriteOutcome = {
    committed: false,
    discarded: false,
    unknown: false,
  };
  let result: T;
  try {
    result = await trackWriteOutcome(outcome, write);
  } catch (e) {
    const { status, body } = mapExceptionToResponse(e, NcApiVersion.V3);
    await (writeCanRetry(outcome, status)
      ? IdempotencyKey.release(claim.id)
      : IdempotencyKey.complete(claim.id, status, body)
    ).catch((saveError) =>
      logger.error(
        `Failed to record idempotency key outcome: ${saveError?.message}`,
        saveError?.stack,
      ),
    );
    throw e;
  }

  try {
    await IdempotencyKey.complete(claim.id, 200, result);
  } catch (e) {
    logger.error(
      `Failed to save the result for idempotency key ${claim.id}: ${e?.message}`,
      e?.stack,
    );
    // The write is done: a short body still tells a retry not to write again.
    await IdempotencyKey.complete(claim.id, 409, {
      error: NcErrorType.ERR_IDEMPOTENCY_KEY_OUTCOME_UNKNOWN,
      message:
        'The request with this Idempotency-Key succeeded, but its result was not saved. Read the records to see it.',
    }).catch(() => undefined);
  }
  return result;
}
