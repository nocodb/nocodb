import { AsyncLocalStorage } from 'node:async_hooks';
import { isAgentUser, isServiceUser, ServiceUserType } from 'nocodb-sdk';
import type { NextFunction, Request, Response } from 'express';
import { logFirstFailure } from '~/helpers/neverThrows';

export type AbuseSignalKind =
  | 'ssrf.metadata'
  | 'ssrf.internal'
  | 'ssrf.private'
  | 'xss.payload'
  | 'xss.markup'
  | 'authz.cross_tenant'
  | 'auth.token_enum'
  | 'signup.rejected'
  | 'invite.sent'
  | 'voice.session';

export interface AbuseSignal {
  kind: AbuseSignalKind;
  /** What was probed (an id, an address, an email). Hashed, never stored as is. */
  target?: string;
  /** Kept for review. Ids, field names and hosts only: no cell contents, secrets or emails. */
  evidence?: Record<string, string | number | boolean | undefined>;
}

export interface AbuseUser {
  id?: string;
  email?: string;
  /** Set by a verified sign-in session only. */
  sid?: string;
  isPublicBase?: boolean;
  is_api_token?: boolean;
  is_oauth_token?: boolean;
  button_origin?: unknown;
}

export type AbuseRequest = Omit<Request, 'user'> & {
  clientIp?: string;
  user?: AbuseUser;
  /** The person behind a "preview as", while `user` is who they preview. */
  ncPreviewActor?: AbuseUser;
  ncMcpProvenance?: unknown;
  ncAppOrigin?: unknown;
  /** An AI model decides what the request does from here on. */
  ncAiActing?: boolean;
  ncWorkspaceId?: string;
  ncBaseId?: string;
};

export type AbuseSignalSink = (signal: AbuseSignal, req: AbuseRequest) => void;

let sink: AbuseSignalSink | undefined;
const logSinkFailure = logFirstFailure();
/** How long a request stays reachable after its caller hung up. */
const ABORTED_GRACE_MS = 60_000;

// A holder, emptied when the response closes: pooled sockets and timers keep
// their async context, and would otherwise keep the request and its body too.
const scope = new AsyncLocalStorage<{ req?: AbuseRequest }>();

/** Cloud registers the detector here; every other edition leaves signals off. */
export function setAbuseSignalSink(next: AbuseSignalSink | undefined): void {
  sink = next;
}

/** A script, workflow or agent running by itself: no person sent it. */
export function isAutomatedUser(user: any): boolean {
  return (
    isAgentUser(user) ||
    (isServiceUser(user) &&
      !isServiceUser(user, ServiceUserType.ANONYMOUS_USER))
  );
}

/** Whether anybody listens. For code that runs after the response and passes its own request. */
export function abuseSignalsEnabled(): boolean {
  return !!sink;
}

/** Lets a detection point skip its inspection work: nobody listens, or no request is open. */
export function abuseSignalsActive(): boolean {
  return !!sink && !!scope.getStore()?.req;
}

/** Call before acting on what an AI model wrote: a prompt can be somebody else's. */
export function markAiActing(): void {
  const req = scope.getStore()?.req;
  if (req) req.ncAiActing = true;
}

/** Makes the request reachable from code that isn't handed one, e.g. a socket's address check. */
export function abuseSignalScope(
  req: Request | AbuseRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!sink) return next();
  const holder: { req?: AbuseRequest } = { req: req as AbuseRequest };
  const release = () => {
    holder.req = undefined;
  };
  res.once('close', () => {
    // The handler runs on after a hang-up, so hanging up must not end scoring.
    if (res.writableFinished) release();
    else setTimeout(release, ABORTED_GRACE_MS).unref();
  });
  scope.run(holder, next);
}

/**
 * Reports something the app already rejected or spotted. Never throws and never
 * changes the response. Outside a request (jobs, sync) it does nothing: whoever
 * triggered a job isn't necessarily who configured it.
 */
export function emitAbuseSignal(
  signal: AbuseSignal,
  req: AbuseRequest | undefined = scope.getStore()?.req,
): void {
  if (!sink || !req) return;
  try {
    sink(signal, req);
  } catch (e) {
    // detection must not affect the request
    logSinkFailure(e);
  }
}
