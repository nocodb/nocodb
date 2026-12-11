import type { NcContext } from '~/interface/config';

/**
 * Plan gate for setting a custom URL (`/p/<path>`). CE stub: CE has no custom
 * URLs (the CustomUrl model is a no-op) and no plans. EE shadows this file.
 */
export async function assertCustomUrlAllowed(
  _context: NcContext,
  _path: string | null | undefined,
  _currentPath?: string | null,
): Promise<void> {}
