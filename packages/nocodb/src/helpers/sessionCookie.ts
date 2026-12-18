import type { Request } from 'express';

// An opaque-origin frame (the script sandbox) sends `Origin: null`, and
// WebKit still attaches SameSite Lax/Strict cookies to its requests.
export const getSessionCookie = (req: Request): string | null => {
  if (req?.headers?.origin === 'null') return null;
  return req?.cookies?.nc_token || null;
};
