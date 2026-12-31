import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

const scope = new AsyncLocalStorage<string | undefined>();

/** Makes the client IP reachable from code that isn't handed the request. */
export function clientIpScope(
  req: Request & { clientIp?: string },
  _res: Response,
  next: NextFunction,
): void {
  // Trust-proxy-aware, as in PublicApiLimiterGuard.
  scope.run(req.ip ?? req.clientIp, next);
}

export function getRequestClientIp(): string | undefined {
  return scope.getStore();
}
