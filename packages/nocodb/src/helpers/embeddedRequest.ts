import type { IncomingHttpHeaders } from 'node:http';
import { getApiTokenFromHeader } from '~/helpers/apiHelpers';

/**
 * A URL the browser loaded for a page: an image, a frame, a link. Someone else
 * can have written it, so it says nothing about the person. fetch and XHR send
 * `empty`; such a load can't carry an auth header.
 */
export function isEmbeddedRequest(req: {
  headers?: IncomingHttpHeaders;
}): boolean {
  const dest = req.headers?.['sec-fetch-dest'];
  if (!dest || dest === 'empty') return false;
  return !req.headers['xc-auth'] && !getApiTokenFromHeader(req);
}
