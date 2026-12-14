import debug from 'debug';
import type { NcErrorType } from 'nocodb-sdk';
import { JOBS_QUEUE } from '~/interface/Jobs';

const MAX_SAVED_ERROR = 1000;

/**
 * The failure's message and error code live in the row next to `error.data`,
 * so a poll that outlives the in-memory messages can still report them.
 */
export function failedJobResult(
  error: Error & { data?: any; error?: NcErrorType },
) {
  const data = error?.data;
  if (data !== undefined && (typeof data !== 'object' || Array.isArray(data))) {
    return data;
  }
  const message =
    typeof error?.message === 'string'
      ? error.message.slice(0, MAX_SAVED_ERROR)
      : undefined;
  if (!message) return data;
  return {
    ...(data ?? {}),
    error: { message, ...(error?.error ? { error: error.error } : {}) },
  };
}

const debugLog = debug('nc:jobs:timings');

export type NocoHrTime = {
  hrTime: [number, number];
  totalHrTime: bigint;
};

export const initTime = () => {
  return {
    hrTime: process.hrtime(),
    totalHrTime: process.hrtime.bigint(),
  } as NocoHrTime;
};

export const elapsedTime = (
  time: NocoHrTime,
  label?: string,
  context?: string,
) => {
  const elapsedS = process.hrtime(time.hrTime)[0].toFixed(3);
  const elapsedMs = process.hrtime(time.hrTime)[1] / 1000000;

  const totalS =
    (process.hrtime.bigint() - time.totalHrTime) /
    BigInt(1000) /
    BigInt(1000) /
    BigInt(1000);

  if (label)
    debugLog(
      `${label}: ${elapsedS}s ${elapsedMs}ms; t=${totalS}s`,
      `${JOBS_QUEUE}${context ? `:${context}` : ''}`,
    );
  time.hrTime = process.hrtime();
};
