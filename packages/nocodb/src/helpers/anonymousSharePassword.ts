import { getRequestClientIp } from '~/helpers/requestClientIp';
import { verifyWithAttemptLimit } from '~/helpers/sharePasswordLimit';
import { ipRateLimitKey } from '~/utils/trustProxy';

/**
 * Attempt limit for a password typed against a public share link, per link and
 * client IP (IPv6 by /64).
 */
export async function verifyAnonymousSharePassword({
  share,
  inputPassword,
  clientIp = getRequestClientIp(),
  verify,
}: {
  share: { uuid?: string | null; password?: string | null };
  inputPassword: string | undefined;
  /** Only for callers outside an HTTP request. */
  clientIp?: string;
  verify: () => Promise<boolean>;
}): Promise<boolean> {
  if (!share.password) return verify();

  return verifyWithAttemptLimit({
    scope: `public:${share.uuid}:${ipRateLimitKey(clientIp ?? 'unknown')}`,
    storedPassword: share.password,
    inputPassword,
    verify,
  });
}
