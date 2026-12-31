import type { WorkflowNodeResult } from './types';

/**
 * How a probe reports what it found. A check fails only on what the provider
 * says is wrong with the config; provider trouble, and values that come from
 * earlier steps (unknown until a run), pass with a warning instead.
 */

/** Statuses that say the config is wrong: bad input, bad auth, not found. */
const CONFIG_STATUSES = new Set([400, 401, 403, 404, 410, 422]);

/** Probes stop waiting after this; the backend aborts `ctx.signal` then too. */
export const PROBE_TIMEOUT_MS = 15_000;

const statusOf = (error: unknown) => {
  const e = error as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown };
  } | null;
  return Number(e?.response?.status ?? e?.status ?? e?.statusCode);
};

/** No answer, a timeout, a 429 or a 5xx say nothing about the config. */
export function isProbeConfigError(error: unknown): boolean {
  return CONFIG_STATUSES.has(statusOf(error));
}

/** The raw config value is an expression, so its value is only known in a run. */
export function isExpression(raw: unknown): boolean {
  return typeof raw === 'string' && /\{\{[\s\S]*\}\}/.test(raw);
}

const warning = (
  message: string,
  outputs: Record<string, unknown>,
  startTime: number,
  data?: unknown,
): WorkflowNodeResult => ({
  outputs,
  status: 'success',
  logs: [{ level: 'warn', message, ts: Date.now(), data }],
  metrics: { executionTimeMs: Date.now() - startTime },
});

/** A probe's provider call threw: fail on a config error, else pass unchecked. */
export function probeErrorResult(
  provider: string,
  error: unknown,
  options: {
    startTime: number;
    /** The run's output shape, with placeholder values. */
    outputs?: Record<string, unknown>;
    /** Overrides the status verdict, for providers that answer 200 with an error. */
    configError?: boolean;
    /** The looked-up id comes from an earlier step: a 404 now proves nothing. */
    fromExpression?: boolean;
    message?: string;
    code?: string;
  },
): WorkflowNodeResult {
  const e = error as { message?: string; code?: unknown } | null;
  const message =
    options.message || e?.message || `Could not reach ${provider}`;
  const outputs = options.outputs ?? {};
  if (options.fromExpression && statusOf(error) === 404) {
    return warning(
      `${message}. It comes from an earlier step, so it is checked at run time`,
      outputs,
      options.startTime,
    );
  }
  if (options.configError ?? isProbeConfigError(error)) {
    return {
      outputs: {},
      status: 'error',
      error: {
        message,
        code:
          options.code ??
          String(
            Number.isNaN(statusOf(error))
              ? (e?.code ?? 'UNKNOWN_ERROR')
              : statusOf(error),
          ),
      },
      metrics: { executionTimeMs: Date.now() - options.startTime },
    };
  }
  return warning(
    `Couldn't reach ${provider}; not checked`,
    outputs,
    options.startTime,
    { reason: message },
  );
}

/** A required value is empty because an earlier step only gets it in a run. */
export function probeUnresolved(
  field: string,
  outputs: Record<string, unknown>,
  startTime: number,
): WorkflowNodeResult {
  return warning(
    `${field} comes from an earlier step and is resolved at run time`,
    outputs,
    startTime,
  );
}
