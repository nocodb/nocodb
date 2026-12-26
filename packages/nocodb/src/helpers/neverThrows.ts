import { Logger } from '@nestjs/common';

const logger = new Logger('AbuseSignals');

/** Logs the first error it is given; a broken reporter would fail on every request. */
export function logFirstFailure(): (e: unknown) => void {
  let logged = false;
  return (e) => {
    if (logged) return;
    logged = true;
    logger.error(
      `Abuse signal lost: ${(e as Error)?.message}`,
      (e as Error)?.stack,
    );
  };
}

/** For a reporter called from a write path: its own failure is only logged, once. */
export function neverThrows<A extends unknown[]>(
  report: (...args: A) => void,
): (...args: A) => void {
  const logFailure = logFirstFailure();
  return (...args) => {
    try {
      report(...args);
    } catch (e) {
      // detection must not affect the request
      logFailure(e);
    }
  };
}
