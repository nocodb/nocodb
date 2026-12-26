import { AsyncResource } from 'async_hooks';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { routePlaneForPath } from '~/helpers/routePlane';

export type SecurityEvent =
  | 'admin_api'
  | 'metadata_address'
  | 'bulk_delete'
  | 'abuse_label'
  | 'abuse_ip_labels_dropped'
  | 'abuse_review_overdue';

const logger = new Logger('SecurityEvent');

/**
 * One structured log line per security-relevant event. Cloud alerts on the
 * `securityEvent` field (nocohub-alerts), so renaming it or a detail breaks them.
 */
export function logSecurityEvent(
  securityEvent: SecurityEvent,
  details: Record<string, string | number | boolean | undefined>,
): void {
  logger.warn({ securityEvent, ...details });
}

/**
 * Logs every call to an admin path. Runs before body parsing and routing, so a
 * malformed body or an unknown route is logged too.
 */
export function logAdminCalls(
  req: Request & { clientIp?: string; ncAppOrigin?: unknown },
  res: Response,
  next: NextFunction,
): void {
  const plane = routePlaneForPath(req.path);
  if (plane) {
    const details = {
      plane,
      method: req.method,
      // Add-on routes carry a customer's license key in the path.
      path: req.path.replace(
        /(\/license\/)(?!(?:airgap-jwt|link-subscription)\/?$)[^/]+/i,
        '$1[redacted]',
      ),
      ip: req.clientIp ?? req.ip,
    };
    // Bound here, outside the request logger's context: that adds the raw URL.
    // `close` also covers a caller that hangs up early.
    res.once(
      'close',
      AsyncResource.bind(() => {
        // Set once a published app has answered on its own domain. Not judged by
        // the Host header, which a caller could fake to stay out of the log.
        if (req.ncAppOrigin) return;
        // Until a reply is sent the status is only the default 200.
        logSecurityEvent('admin_api', {
          ...details,
          ...(res.writableFinished
            ? { status: res.statusCode }
            : { aborted: true }),
        });
      }),
    );
  }
  next();
}
