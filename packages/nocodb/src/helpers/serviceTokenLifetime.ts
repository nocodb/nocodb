import { isServiceUser } from 'nocodb-sdk';

// Service-user tokens are minted for 3 to 5 minutes. A forged one with a
// long `exp` would otherwise stay valid until the JWT secret is rotated.
export const SERVICE_TOKEN_MAX_LIFETIME_SECONDS = 5 * 60;
export const SERVICE_TOKEN_CLOCK_SKEW_SECONDS = 30;

export function isServiceTokenLifetimeValid(
  payload: {
    email?: string;
    id?: string;
    iat?: unknown;
    exp?: unknown;
  },
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!isServiceUser(payload)) return true;
  if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') {
    return false;
  }
  // `iat` is the signer's claim: check the clock too, or a token dated in the
  // future keeps a short `exp - iat` for years.
  if (payload.iat > nowSeconds + SERVICE_TOKEN_CLOCK_SKEW_SECONDS) return false;
  if (
    payload.exp - nowSeconds >
    SERVICE_TOKEN_MAX_LIFETIME_SECONDS + SERVICE_TOKEN_CLOCK_SKEW_SECONDS
  ) {
    return false;
  }
  return payload.exp - payload.iat <= SERVICE_TOKEN_MAX_LIFETIME_SECONDS;
}
