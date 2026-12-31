import { finished } from 'node:stream';
import type { Readable } from 'node:stream';
import type { Response } from 'express';
import type { NcContext } from '~/interface/config';
import { NcError } from '~/helpers/ncError';

// A client that stops reading, or reads a trickle, must not keep its slot.
const EXPORT_IDLE_TIMEOUT_MS = 5 * 60_000;
// How long a producer may take to notice its client left. One that hangs on a
// call that never returns must not keep its slot forever.
const PRODUCER_EXIT_TIMEOUT_MS = 10 * 60_000;

/** Caps how many base exports run at once, and one per client. */
export class ExportSlots {
  private readonly clients = new Set<string>();

  constructor(private readonly max: number) {}

  /** Returns the release; throws when no slot is free. */
  acquire(context: NcContext, client = 'unknown'): () => void {
    if (this.clients.size >= this.max || this.clients.has(client)) {
      NcError.get(context).tooManyRequests(
        'Too many exports in progress, try again later',
      );
    }
    this.clients.add(client);
    return () => this.clients.delete(client);
  }
}

/**
 * Sends a base export as the response, and stops producing it once the client
 * has gone or stalled. `release` runs when both the response and the producer
 * are done: a client that hangs up must not leave unaccounted work running.
 */
export function sendExportStream(
  res: Response,
  param: {
    start: (onSettled: () => void) => Readable;
    release: () => void;
    maxDurationMs?: number;
    idleTimeoutMs?: number;
  },
) {
  const idleTimeoutMs = param.idleTimeoutMs ?? EXPORT_IDLE_TIMEOUT_MS;
  let pending = 2;
  let exitTimer: NodeJS.Timeout;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    clearTimeout(exitTimer);
    param.release();
  };
  const settle = () => {
    if (!--pending) release();
  };

  const stream = param.start(settle);

  res.setHeader('Content-Type', 'application/octet-stream');
  // Headers go out now so the puller's connect timeout doesn't cover serialization.
  res.flushHeaders();

  const abort = () => {
    stream.destroy();
    res.destroy();
  };
  let idleTimer = setTimeout(abort, idleTimeoutMs);
  const maxTimer = param.maxDurationMs
    ? setTimeout(abort, param.maxDurationMs)
    : undefined;
  // `data` only fires as the client drains what was already sent.
  stream.on('data', () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(abort, idleTimeoutMs);
  });

  // A client that goes away must not leave the server serializing the base.
  // `finished` also fires for a client that left before this was attached.
  finished(res, () => {
    clearTimeout(idleTimer);
    clearTimeout(maxTimer);
    if (pending > 1) exitTimer = setTimeout(release, PRODUCER_EXIT_TIMEOUT_MS);
    settle();
    if (!res.writableFinished) stream.destroy();
  });

  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(500);
    }
    res.end();
  });

  stream.pipe(res);
}
