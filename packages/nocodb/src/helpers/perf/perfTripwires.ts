import { AsyncLocalStorage } from 'node:async_hooks';
import { createReadStream } from 'node:fs';
import { readdir, stat, unlink } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { getHeapStatistics } from 'node:v8';
import { Logger } from '@nestjs/common';
import type { Knex } from 'knex';
import type { CapturedProfile, ProfileKind } from '~/helpers/perf/perfWatchdog';
import type { NcSpan } from '~/helpers/ncTrace';
import { PerfWatchdog } from '~/helpers/perf/perfWatchdog';
import { summarizeProfile } from '~/helpers/perf/profileSummary';
import { sqlHead } from '~/helpers/perf/sqlFingerprint';
import { isProfilerEnabled } from '~/helpers/profiler';
import { ncTrace, traceName } from '~/helpers/ncTrace';

// Log-only performance tripwires: slow requests, N+1 query counts, slow
// queries, large values, event-loop stalls and high heap, each naming the
// request or job and its workspace/base. A stalled main thread or a high heap
// also captures a CPU/heap profile; starting a CPU profile walks the heap on the
// main thread (~0.65ms per MB), lengthening the stall it captures.

// On when ENABLE_PROFILER matches `perf-tripwires` (staging). With it unset,
// local watch runs (NODE_ENV=development) default to on; the Docker image sets
// production, so it stays off there.
export function perfTripwiresEnabled() {
  if (process.env.NODE_ENV === 'test') return false;
  if (process.env.ENABLE_PROFILER) return isProfilerEnabled('perf-tripwires');
  return (
    process.env.NODE_ENV === 'development' &&
    process.env.PLAYWRIGHT_TEST !== 'true'
  );
}

const num = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

const config = () => ({
  slowRequestMs: num('NC_PERF_SLOW_REQUEST_MS', 3000),
  slowQueryMs: num('NC_PERF_SLOW_QUERY_MS', 1000),
  queriesPerRequest: num('NC_PERF_QUERIES_PER_REQUEST', 200),
  largeValueBytes: num('NC_PERF_LARGE_VALUE_BYTES', 5 * 1024 * 1024),
  loopLagMs: num('NC_PERF_LOOP_LAG_MS', 500),
  heapRatio: num('NC_PERF_HEAP_RATIO', 0.8),
  stallMs: num('NC_PERF_STALL_MS', 500),
  profileDir: process.env.NC_PERF_PROFILE_DIR || join(tmpdir(), 'nc-profiles'),
  profileKeep: num('NC_PERF_PROFILE_KEEP', 20),
  profileCooldownMs: num('NC_PERF_PROFILE_COOLDOWN_MS', 10 * 60 * 1000),
  upload: process.env.NC_PERF_PROFILE_UPLOAD === 'true',
});

type Config = ReturnType<typeof config>;

export interface PerfScope {
  id: string;
  kind: 'request' | 'job';
  // Also the mute key: keep per-run ids out of it.
  label: string;
  // Shown in place of the scope id, e.g. a job id.
  ref?: string;
  start: number;
  end?: number;
  queries: number;
  queryMs: number;
  sqlCounts: Map<string, number>;
  workspaceId?: string;
  baseId?: string;
  // Request scopes resolve workspace/base late: ids are extracted after this starts.
  // Dropped when the scope ends: a socket or timer opened inside the scope
  // keeps the scope alive, and must not keep the request body with it.
  req?: any;
}

const nestLogger = new Logger('Perf');
// Logs outside any request context: the request logger would otherwise attach
// the full URL, query string and filter values included, to each line.
const detached = AsyncLocalStorage.snapshot();
const logger = {
  warn: (message: string) => detached(() => nestLogger.warn(message)),
  log: (message: string) => detached(() => nestLogger.log(message)),
};
const scope = new AsyncLocalStorage<PerfScope>();
const active = new Map<string, PerfScope>();
// Finished scopes kept briefly, so a stall is attributed after it ends.
const recent: PerfScope[] = [];
const lastLogged = new Map<string, { at: number; muted: number }>();

let cfg: Config;
let watchdog: PerfWatchdog;

export const isPerfEnabled = () => !!cfg;

// The request middlewares carry both the tripwire scope and the root trace span.
export const perfMiddlewareEnabled = () => !!cfg || ncTrace.enabled;

// One line per kind and key a minute; the next line counts the ones muted.
function warn(kind: string, key: string, message: string) {
  const k = `${kind}:${key}`;
  const now = Date.now();
  const last = lastLogged.get(k);
  if (last && now - last.at < 60_000) {
    last.muted++;
    return;
  }
  if (lastLogged.size > 5000) {
    for (const [key, v] of lastLogged) {
      if (now - v.at >= 60_000) lastLogged.delete(key);
    }
    if (lastLogged.size > 5000) lastLogged.clear();
  }
  lastLogged.set(k, { at: now, muted: 0 });
  const muted = last?.muted ? ` (+${last.muted} muted since last)` : '';
  logger.warn(`${kind} ${message}${muted}`);
}

function resolveIds(s: PerfScope) {
  s.workspaceId =
    s.req?.context?.workspace_id ?? s.req?.ncWorkspaceId ?? s.workspaceId;
  s.baseId = s.req?.context?.base_id ?? s.req?.ncBaseId ?? s.baseId;
}

function tag(s: PerfScope) {
  if (s.req) resolveIds(s);
  return `${s.label} ws=${s.workspaceId ?? '-'} base=${s.baseId ?? '-'} ${
    s.kind
  }=${s.ref ?? s.id.slice(0, 8)}`;
}

function tags(scopes: PerfScope[], max = 10) {
  if (!scopes.length) return '-';
  const more = scopes.length > max ? ` (+${scopes.length - max} more)` : '';
  return scopes.slice(0, max).map(tag).join(', ') + more;
}

const mb = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)}MB`
    : `${Math.round(bytes / 1024)}KB`;

export { sqlHead };

function topSql(s: PerfScope) {
  const [sql, n] = [...s.sqlCounts].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  return `${n}x "${sqlHead(sql, 100)}"`;
}

// Ids in a path (numeric, uuid, nanoid-like) become `:id`: they make each URL a
// separate mute key, and shared-view uuids work as access tokens.
const ID_SEGMENT = /^(\d+|[0-9a-f-]{32,36}|(?=[^/]*\d)[\w-]{8,})$/i;
export const normalizePath = (path: string) =>
  path
    .split('/')
    .map((seg) => (ID_SEGMENT.test(seg) ? ':id' : seg))
    .join('/');

// Express's matched pattern once routed; the normalized URL before that.
function routeLabel(req: any, fallback: string) {
  const route = req?.route?.path;
  return typeof route === 'string'
    ? `${req.method} ${req.baseUrl ?? ''}${route}`
    : fallback;
}

export function getPerfScope() {
  return scope.getStore();
}

export function runInPerfScope<T>(
  init: Pick<PerfScope, 'kind' | 'label'> & Partial<PerfScope>,
  fn: () => T,
): T {
  if (!cfg) return fn();
  const s = beginScope(init);
  let result: T;
  try {
    result = scope.run(s, fn);
  } catch (e) {
    endScope(s);
    throw e;
  }
  if (result instanceof Promise) {
    return result.finally(() => endScope(s)) as T;
  }
  endScope(s);
  return result;
}

function beginScope(
  init: Pick<PerfScope, 'kind' | 'label'> & Partial<PerfScope>,
): PerfScope {
  const s: PerfScope = {
    id: randomUUID(),
    start: performance.now(),
    queries: 0,
    queryMs: 0,
    sqlCounts: new Map(),
    ...init,
  };
  active.set(s.id, s);
  return s;
}

function endScope(
  s: PerfScope,
  extra?: { resBytes?: number; streamed?: boolean },
) {
  if (s.end !== undefined) return;
  s.end = performance.now();
  active.delete(s.id);
  recent.push(s);
  if (s.kind === 'request') {
    s.label = routeLabel(s.req, s.label);
    reportRequest(s, extra);
  }
  resolveIds(s);
  s.req = undefined;
  s.sqlCounts.clear();
}

function reportRequest(
  s: PerfScope,
  extra?: { resBytes?: number; streamed?: boolean },
) {
  const ms = s.end - s.start;
  if (ms > cfg.slowRequestMs && !extra?.streamed) {
    warn(
      'slow-request',
      s.label,
      `${tag(s)} ${Math.round(ms)}ms queries=${s.queries} (${Math.round(
        s.queryMs,
      )}ms in db)${extra?.resBytes ? ` res=${mb(extra.resBytes)}` : ''}`,
    );
  }
  if (s.queries > cfg.queriesPerRequest) {
    warn(
      'query-count',
      s.label,
      `${tag(s)} ${s.queries} queries, top: ${topSql(s)}`,
    );
  }
  if (extra?.resBytes > cfg.largeValueBytes) {
    warn('large-payload', s.label, `${tag(s)} response ${mb(extra.resBytes)}`);
  }
}

const TRACKED_PATH = /^\/(api|mcp)\b/;
// A manual capture is slow by design.
const UNTRACKED_PATH = /^\/api\/internal\/perf\//;

// Express middleware, first in the chain: times the whole request.
export function perfRequestMiddleware(req: any, res: any, next: () => void) {
  const url = req.originalUrl ?? req.url;
  if (
    (!cfg && !ncTrace.enabled) ||
    !TRACKED_PATH.test(url) ||
    UNTRACKED_PATH.test(url)
  )
    return next();

  const path = normalizePath(url.split('?')[0].slice(0, 160));
  const label = `${req.method} ${path}`;
  const s = cfg ? beginScope({ kind: 'request', label, req }) : undefined;
  req.ncPerfScope = s;
  const span = ncTrace.startSpan(
    label,
    { 'http.method': req.method },
    { root: true, remoteParent: req.headers.traceparent },
  );
  req.ncTraceSpan = span;

  const reqBytes = Number(req.headers['content-length']);
  if (s && reqBytes > cfg.largeValueBytes) {
    warn('large-payload', s.label, `${tag(s)} request body ${mb(reqBytes)}`);
  }

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    const type = String(res.getHeader('content-type') ?? '');
    if (s) {
      endScope(s, {
        resBytes: Number(res.getHeader('content-length')) || undefined,
        streamed: type.includes('text/event-stream'),
      });
    }
    if (span) endRequestSpan(span, req, res, label);
  };
  res.once('finish', finish);
  res.once('close', finish);

  enterRequest(req, next);
}

// Root span named by the route template, never the raw URL.
function endRequestSpan(span: NcSpan, req: any, res: any, fallback: string) {
  const op = req.query?.operation;
  // An unmatched path can carry base or table names; only templates are exported.
  span.updateName(
    typeof req.route?.path === 'string'
      ? routeLabel(req, fallback)
      : `${req.method} (unmatched)`,
  );
  span.setAttributes({
    'http.route':
      typeof req.route?.path === 'string' ? req.route.path : undefined,
    'http.status_code': res.statusCode,
    'nc.op': traceName(op),
    'nc.workspace_id': req.context?.workspace_id ?? req.ncWorkspaceId,
    'nc.base_id': req.context?.base_id ?? req.ncBaseId,
  });
  span.end();
  req.ncTraceSpan = undefined;
}

function enterRequest(req: any, next: () => void) {
  const s: PerfScope | undefined = req.ncPerfScope;
  const run = s ? () => scope.run(s, next) : next;
  ncTrace.withSpan(req.ncTraceSpan ?? null, run);
}

// Body parsers resume the request from stream callbacks, outside the scope
// entered above; this re-enters it once the body is read.
export function reenterPerfScope(req: any, next: () => void) {
  if (!req.ncPerfScope && !req.ncTraceSpan) return next();
  enterRequest(req, next);
}

const inflight = new Map<
  string,
  { t0: number; scope?: PerfScope; sql: string }
>();

function checkSize(
  sql: string,
  bindings: unknown[] | undefined,
  s: PerfScope | undefined,
) {
  const report = (what: string) =>
    warn(
      'large-value',
      s?.label ?? sqlHead(sql, 60),
      `${s ? tag(s) : '-'} ${what} in "${sqlHead(sql, 100)}"`,
    );
  // Values inlined by `toQuery()` arrive with no bindings: size the statement.
  if (sql.length > cfg.largeValueBytes) {
    return report(`${mb(sql.length)} statement`);
  }
  if (!bindings?.length) return;
  for (const b of bindings) {
    const size =
      typeof b === 'string' ? b.length : Buffer.isBuffer(b) ? b.length : 0;
    if (size > cfg.largeValueBytes) return report(`${mb(size)} value`);
  }
}

function queryDone(q: { __knexQueryUid?: string }) {
  if (!cfg) return;
  const entry = q?.__knexQueryUid && inflight.get(q.__knexQueryUid);
  if (!entry) return;
  inflight.delete(q.__knexQueryUid);
  const ms = performance.now() - entry.t0;
  if (entry.scope) entry.scope.queryMs += ms;
  if (ms > cfg.slowQueryMs) {
    const s = entry.scope;
    warn(
      'slow-query',
      sqlHead(entry.sql, 80),
      `${Math.round(ms)}ms ${s ? tag(s) : '-'} "${sqlHead(entry.sql)}"`,
    );
  }
}

const metaKnexes = new WeakSet<Knex>();

// The meta knex; in CE it also serves the default data source.
export function markMetaKnex(knex: Knex) {
  metaKnexes.add(knex);
}

const rowCount = (r: any) =>
  Array.isArray(r) ? r.length : r?.rowCount ?? r?.rows?.length;

// Called for every knex instance (meta and data); transactions forward their events.
// Attached unconditionally: the meta knex exists before the tripwires start.
export function instrumentKnex(knex: Knex) {
  if (!perfTripwiresEnabled() && !ncTrace.enabled) return;
  knex.on(
    'query',
    (q: { __knexQueryUid?: string; sql: string; bindings?: unknown[] }) => {
      if (ncTrace.enabled && q.__knexQueryUid) {
        ncTrace.queryStart({
          uid: q.__knexQueryUid,
          sql: q.sql,
          client: (knex.client as { dialect?: string })?.dialect,
          role: metaKnexes.has(knex) ? 'meta' : 'data',
        });
      }
      if (!cfg) return;
      // An ended scope still surfaces from sockets and timers it opened.
      const store = scope.getStore();
      const s = store?.end === undefined ? store : undefined;
      checkSize(q.sql, q.bindings, s);
      if (s) {
        s.queries++;
        const key = sqlHead(q.sql, 200);
        if (s.sqlCounts.size < 200 || s.sqlCounts.has(key)) {
          s.sqlCounts.set(key, (s.sqlCounts.get(key) ?? 0) + 1);
        }
      }
      if (!q.__knexQueryUid) return;
      if (inflight.size > 10_000) inflight.clear();
      inflight.set(q.__knexQueryUid, {
        t0: performance.now(),
        scope: s,
        sql: q.sql,
      });
    },
  );
  knex.on('query-response', (r: unknown, q: { __knexQueryUid?: string }) => {
    if (ncTrace.enabled && q?.__knexQueryUid) {
      ncTrace.queryEnd(q.__knexQueryUid, rowCount(r));
    }
    queryDone(q);
  });
  knex.on('query-error', (e: unknown, q: { __knexQueryUid?: string }) => {
    if (ncTrace.enabled && q?.__knexQueryUid) {
      ncTrace.queryEnd(q.__knexQueryUid, undefined, e);
    }
    queryDone(q);
  });
}

// Scopes that were running for at least `ms`, ending within the last `ms`.
function scopesDuring(ms: number) {
  const now = performance.now();
  return [...active.values(), ...recent].filter(
    (s) =>
      (s.end ?? now) - s.start >= ms * 0.8 && (s.end ?? now) >= now - ms - 1500,
  );
}

async function onCapture(p: CapturedProfile) {
  const summary = await summarizeProfile(p.file);
  const what =
    p.reason === 'stall'
      ? `main thread blocked ${p.stalledMs}ms`
      : p.reason === 'heap'
      ? `heap high`
      : 'on demand';
  logger.warn(
    `${p.kind}-profile ${what}, profile=${p.file} during: ${tags(
      scopesDuring(p.reason === 'stall' ? p.stalledMs : 0),
    )}\n${summary}`,
  );
  await pruneProfiles();
  if (cfg.upload) uploadProfile(p.file);
}

async function uploadProfile(file: string) {
  try {
    // Lazy: the plugin manager pulls in the meta layer.
    const { default: NcPluginMgrv2 } = await import('~/helpers/NcPluginMgrv2');
    const storage = await NcPluginMgrv2.storageAdapter();
    const key = `nc/perf/${hostname()}/${basename(file)}`;
    await storage.fileCreateByStream(key, createReadStream(file));
    logger.log(`profile uploaded: ${key}`);
  } catch (e) {
    logger.warn(`profile upload failed for ${basename(file)}: ${e.message}`);
  }
}

const PROFILE_FILE =
  /^(cpu|heap)-\d+-\d+-(stall|heap|manual)\.(cpuprofile|heapprofile)$/;

export async function listPerfProfiles() {
  if (!cfg) return [];
  const names = (
    await readdir(cfg.profileDir).catch(() => [] as string[])
  ).filter((n) => PROFILE_FILE.test(n));
  const files = await Promise.all(
    names.map(async (name) => {
      const st = await stat(join(cfg.profileDir, name)).catch(() => null);
      return st && { name, bytes: st.size, created_at: st.mtime.toISOString() };
    }),
  );
  return files
    .filter(Boolean)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function perfProfilePath(name: string) {
  return cfg && PROFILE_FILE.test(name) ? join(cfg.profileDir, name) : null;
}

async function pruneProfiles() {
  const files = await listPerfProfiles();
  await Promise.all(
    files
      .slice(cfg.profileKeep)
      .map((f) => unlink(join(cfg.profileDir, f.name)).catch(() => {})),
  );
}

export async function capturePerfProfile(kind: ProfileKind, seconds: number) {
  if (!watchdog)
    throw new Error('Performance tripwires are off on this process');
  const p = await watchdog.capture(kind, seconds);
  const summary = await summarizeProfile(p.file);
  await pruneProfiles();
  if (cfg.upload) uploadProfile(p.file);
  return {
    host: hostname(),
    pid: process.pid,
    name: basename(p.file),
    ms: p.ms,
    summary,
  };
}

export function startPerfTripwires() {
  if (cfg || !perfTripwiresEnabled()) return;
  cfg = config();

  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  setInterval(() => {
    const maxMs = lag.max / 1e6;
    if (maxMs > cfg.loopLagMs) {
      const during = scopesDuring(maxMs);
      warn(
        'event-loop-lag',
        during[0]?.label ?? '-',
        `max=${Math.round(maxMs)}ms p99=${Math.round(
          lag.percentile(99) / 1e6,
        )}ms during: ${tags(during)}`,
      );
    }
    lag.reset();

    const { used_heap_size, heap_size_limit } = getHeapStatistics();
    if (used_heap_size / heap_size_limit > cfg.heapRatio) {
      warn(
        'heap-high',
        'heap',
        `${mb(used_heap_size)}/${mb(heap_size_limit)} active: ${tags([
          ...active.values(),
        ])}`,
      );
      watchdog?.heapHigh();
    }

    const cutoff = performance.now() - 30_000;
    while (recent.length && recent[0].end < cutoff) recent.shift();
  }, 1000).unref();

  try {
    watchdog = new PerfWatchdog({
      dir: cfg.profileDir,
      stallMs: cfg.stallMs,
      maxMs: 10_000,
      cooldownMs: cfg.profileCooldownMs,
      onCapture: (p) => void onCapture(p),
      onFailure: (message) => logger.warn(`profiler watchdog: ${message}`),
    });
    watchdog.start();
  } catch (e) {
    watchdog = undefined;
    logger.warn(`profiler watchdog unavailable: ${e.message}`);
  }
}
