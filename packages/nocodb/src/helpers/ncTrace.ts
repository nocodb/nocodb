// Tracing API used at the shared choke points (request, guards, op dispatch,
// SQL, jobs). CE is a no-op: `enabled` is false and every call returns
// straight away. EE swaps in an OpenTelemetry implementation (NC_TRACE, or
// ENABLE_PROFILER listing `nc-trace`).

export type NcTraceAttrs = Record<
  string,
  string | number | boolean | undefined
>;

// The subset of an OpenTelemetry span the call sites use.
export interface NcSpan {
  setAttribute(key: string, value: string | number | boolean): unknown;
  setAttributes(attrs: NcTraceAttrs): unknown;
  updateName(name: string): unknown;
  end(): void;
}

export interface NcTraceQuery {
  uid: string;
  sql: string;
  client?: string;
  role: 'meta' | 'data';
}

// Op and tool names come from the request: keep only identifier-shaped ones.
const TRACE_NAME = /^[A-Za-z][\w.-]{0,63}$/;
export const traceName = (name: unknown): string | undefined =>
  typeof name === 'string' && TRACE_NAME.test(name) ? name : undefined;

export interface NcSpanOptions {
  // Start a new trace instead of a child of the current span.
  root?: boolean;
  // W3C traceparent of the span that caused this one (e.g. the request that
  // queued a job), recorded as a link.
  linkFrom?: string;
  // Incoming W3C traceparent (browser request) used as the remote parent, so
  // the trace continues the caller's; with `root`, still starts a new span.
  remoteParent?: string;
}

export class NcTraceCE {
  enabled = false;

  // Extra Sentry.init options, so a configured Sentry and the tracer share
  // one OpenTelemetry provider.
  sentryOptions(): Record<string, unknown> {
    return {};
  }

  // Called once from instrument.ts, after Sentry.init and before the app loads.
  init(_opts?: { sentry?: boolean }): void {}

  // Runs `fn` inside a child span of the current one, ended when `fn` settles.
  span<T>(
    _name: string,
    _attrs: NcTraceAttrs | null,
    fn: () => T,
    _opts?: NcSpanOptions,
  ): T {
    return fn();
  }

  // A span the caller ends itself; it is not made current.
  startSpan(
    _name: string,
    _attrs?: NcTraceAttrs,
    _opts?: NcSpanOptions,
  ): NcSpan | null {
    return null;
  }

  // W3C traceparent of the current span, to carry across a queue.
  traceparent(): string | undefined {
    return undefined;
  }

  // Records already-timed sequential stages that just ended (StageTimer,
  // Profiler) as a span with one child per stage.
  recordStages(
    _name: string,
    _totalMs: number,
    _stages: Array<[string, number]>,
    _attrs?: NcTraceAttrs,
  ): void {}

  // Runs `fn` with `span` as the current span.
  withSpan<T>(_span: NcSpan | null, fn: () => T): T {
    return fn();
  }

  recordError(_span: NcSpan | null, _err: unknown): void {}

  // Called from the knex query hooks.
  queryStart(_q: NcTraceQuery): void {}

  queryEnd(_uid: string, _rows?: number, _err?: unknown): void {}

  async flush(): Promise<void> {}
}

export const ncTrace: NcTraceCE = new NcTraceCE();
