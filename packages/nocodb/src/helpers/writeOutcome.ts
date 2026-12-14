import { AsyncLocalStorage } from 'node:async_hooks';

export interface WriteOutcome {
  committed: boolean;
  discarded: boolean;
  /** A commit whose result we can't know, e.g. it threw. */
  unknown: boolean;
  parent?: WriteOutcome;
}

const scope = new AsyncLocalStorage<WriteOutcome>();

/** Runs `fn`, recording in `outcome` whether the transactions it opens commit. */
export const trackWriteOutcome = <T>(
  outcome: WriteOutcome,
  fn: () => Promise<T>,
): Promise<T> => {
  outcome.parent = scope.getStore();
  return scope.run(outcome, fn);
};

/** Called by CustomKnex as a transaction ends; a no-op outside `trackWriteOutcome`. */
export const noteTransactionEnd = (
  event: 'committed' | 'discarded' | 'unknown',
) => {
  for (let o = scope.getStore(); o; o = o.parent) o[event] = true;
};

/** Runs `fn` outside any tracked write, e.g. a read in its own transaction. */
export const untrackedWriteOutcome = <T>(fn: () => T): T => scope.exit(fn);

/** Safe to run again: nothing committed, and a 5xx came from a rolled-back transaction. */
export const writeCanRetry = (outcome: WriteOutcome, status: number) =>
  !outcome.committed && !outcome.unknown && (status < 500 || outcome.discarded);
