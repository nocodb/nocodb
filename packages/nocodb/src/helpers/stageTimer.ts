import { Logger } from '@nestjs/common';
import { isProfilerEnabled } from '~/helpers/profiler';
import { ncTrace } from '~/helpers/ncTrace';

const perfLogger = new Logger('Perf');

/**
 * Per-stage wall-clock timer for hot read/write paths.
 *
 * Enable with `NC_PERF_LOG=true`, or `ENABLE_PROFILER` matching `stage-timer`
 * (`*` included). When disabled, {@link StageTimer.start}
 * returns `null` so every `timer?.mark()` / `timer?.end()` collapses to a cheap
 * null check — effectively zero overhead in production.
 *
 * Each `end()` emits one structured line via the NestJS logger:
 *
 *   [Perf] execAndParse total=8801.2ms dbQuery=8203.4 attachment=2.1 date=30.5 \
 *     user=12.0 json=450.8 substitute=98.1 | rows=100 client=mssql
 *
 * `toJSON()` exposes the same breakdown for surfacing in a response `stats`
 * block so the split is visible client-side without trawling server logs.
 */
export const perfLogEnabled = () =>
  process.env.NC_PERF_LOG === 'true' || isProfilerEnabled('stage-timer');

export const PERF_LOG_ENABLED = perfLogEnabled();

export class StageTimer {
  private readonly t0 = process.hrtime.bigint();

  private last = this.t0;

  private readonly stages: Array<[string, number]> = [];

  private readonly meta: Record<string, string | number | boolean> = {};

  private constructor(private readonly label: string) {}

  /** Returns a timer only when perf logging or tracing is on, else `null`. */
  static start(label: string): StageTimer | null {
    return PERF_LOG_ENABLED || ncTrace.enabled ? new StageTimer(label) : null;
  }

  /** Record the elapsed ms since the previous mark (or start) under `stage`. */
  mark(stage: string): void {
    const now = process.hrtime.bigint();
    this.stages.push([stage, Number(now - this.last) / 1e6]);
    this.last = now;
  }

  /** Attach contextual metadata (rows, client, cacheHit, …). */
  set(key: string, value: string | number | boolean): void {
    this.meta[key] = value;
  }

  /** Total ms since start, without finalising. */
  totalMs(): number {
    return Number(process.hrtime.bigint() - this.t0) / 1e6;
  }

  /**
   * Structured breakdown for a response `stats` block. Only with NC_PERF_LOG:
   * a timer that exists for tracing alone must not change the response.
   */
  toJSON(): Record<string, any> | undefined {
    if (!PERF_LOG_ENABLED) return undefined;
    return {
      label: this.label,
      totalMs: +this.totalMs().toFixed(2),
      stages: Object.fromEntries(
        this.stages.map(([s, ms]) => [s, +ms.toFixed(2)]),
      ),
      ...this.meta,
    };
  }

  /** Emit the breakdown line, and the stages as spans when tracing. */
  end(logger: Logger = perfLogger): void {
    if (ncTrace.enabled) {
      ncTrace.recordStages(this.label, this.totalMs(), this.stages, {
        'db.rows':
          typeof this.meta.rows === 'number' ? this.meta.rows : undefined,
        'nc.cache_hit':
          typeof this.meta.cacheHit === 'boolean'
            ? this.meta.cacheHit
            : undefined,
      });
    }
    if (!PERF_LOG_ENABLED) return;
    const total = this.totalMs().toFixed(1);
    const stages = this.stages
      .map(([s, ms]) => `${s}=${ms.toFixed(1)}`)
      .join(' ');
    const meta = Object.entries(this.meta)
      .map(([k, v]) => `${k}=${v}`)
      .join(' ');
    // info level: NC_PERF_LOG is an explicit opt-in, so the breakdown should
    // surface regardless of the global (pino) debug level being off.
    logger.log(
      `${this.label} total=${total}ms ${stages}${meta ? ` | ${meta}` : ''}`,
    );
  }
}
