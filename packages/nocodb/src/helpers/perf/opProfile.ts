import { Session } from 'node:inspector';
import { mkdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { writeHeapSnapshot } from 'node:v8';
import { Logger } from '@nestjs/common';
import { summarizeProfile } from '~/helpers/perf/profileSummary';
import { isCloud } from '~/utils/constants';

// Deep profiles on demand, both off unless asked for:
// - NC_PROFILE_OP=<op>:<n>[,...]  CPU profile of the next n calls of an internal op
// - NC_PROFILE_HEAP_SIGNAL=true   heap snapshot on SIGUSR2 (kill -USR2 <pid>)
// Written to NC_PROFILE_DIR, default ./profiles. Ignored on cloud.

const logger = new Logger('DeepProfile');

const OP_NAME = /^[A-Za-z0-9_]+$/;

export function parseProfileOps(spec?: string) {
  const ops = new Map<string, number>();
  for (const part of (spec ?? '').split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [op, count = '1'] = trimmed.split(':');
    const n = Number(count);
    if (!OP_NAME.test(op) || !Number.isInteger(n) || n < 1) {
      logger.warn(`NC_PROFILE_OP entry "${trimmed}" ignored, want <op>:<n>`);
      continue;
    }
    ops.set(op, (ops.get(op) ?? 0) + n);
  }
  return ops;
}

const dir = () => process.env.NC_PROFILE_DIR || join(process.cwd(), 'profiles');

// Captures left per op; `armed` keeps the hot path to one boolean check.
const pending = new Map<string, number>();
let armed = false;
let busy = false;
let seq = 0;

export interface OpProfileRun {
  op: string;
  n: number;
  start(): () => void;
}

// Claims the next capture of `op`, or undefined. The caller must start it,
// and the returned stop must run once the op finishes.
export function claimOpProfile(op: string): OpProfileRun | undefined {
  if (!armed || busy) return undefined;
  const left = pending.get(op);
  if (!left) return undefined;
  pending.set(op, left - 1);
  busy = true;
  const n = ++seq;
  return { op, n, start: () => startCpuProfile(op, n) };
}

export const opProfileArmed = () => armed;

// Inspector session opened and closed in-process around one op call.
// The stop callback disconnects synchronously: no await between stop and
// disconnect, so a close never races process exit.
function startCpuProfile(op: string, n: number): () => void {
  const session = new Session();
  session.connect();
  const t0 = performance.now();
  let stopped = false;

  const fail = (what: string, e: Error | null) => {
    session.disconnect();
    busy = false;
    logger.warn(`op-profile ${op} #${n} ${what}: ${e?.message ?? 'failed'}`);
  };

  session.post('Profiler.enable', (enableErr) => {
    if (enableErr) return fail('enable', enableErr);
    session.post('Profiler.start', (startErr) => {
      if (startErr) fail('start', startErr);
    });
  });

  return () => {
    if (stopped) return;
    stopped = true;
    session.post('Profiler.stop', (err, res) => {
      session.disconnect();
      busy = false;
      if (err)
        return logger.warn(`op-profile ${op} #${n} stop: ${err.message}`);
      const ms = Math.round(performance.now() - t0);
      void writeCpuProfile(op, n, ms, res.profile);
    });
  };
}

async function writeCpuProfile(
  op: string,
  n: number,
  ms: number,
  profile: unknown,
) {
  try {
    await mkdir(dir(), { recursive: true });
    const file = join(dir(), `${op}-${Date.now()}-${n}.cpuprofile`);
    await writeFile(file, JSON.stringify(profile));
    const summary = await summarizeProfile(file, 3);
    const top = summary
      .split('\n')
      .filter((l) => /^\s+\d+\.\d+%/.test(l))
      .map((l) => l.trim())
      .join('; ');
    logger.log(`op-profile ${op} #${n} ${ms}ms ${file} top self: ${top}`);
  } catch (e) {
    logger.warn(`op-profile ${op} #${n} write failed: ${e.message}`);
  }
}

export function startDeepProfiles() {
  const ops = parseProfileOps(process.env.NC_PROFILE_OP);
  const heapSignal = process.env.NC_PROFILE_HEAP_SIGNAL === 'true';

  if (isCloud) {
    if (process.env.NC_PROFILE_OP || process.env.NC_PROFILE_HEAP_SIGNAL) {
      logger.warn(
        'NC_PROFILE_OP and NC_PROFILE_HEAP_SIGNAL are ignored on cloud',
      );
    }
    return;
  }

  if (ops.size) {
    for (const [op, n] of ops) pending.set(op, n);
    armed = true;
    logger.log(
      `op profiles armed: ${[...ops]
        .map(([op, n]) => `${op}x${n}`)
        .join(', ')}`,
    );
  }

  if (heapSignal) {
    process.on('SIGUSR2', () => {
      const t0 = performance.now();
      try {
        const file = join(dir(), `heap-${Date.now()}.heapsnapshot`);
        // Synchronous: blocks the event loop for the duration logged here.
        mkdirSync(dir(), { recursive: true });
        writeHeapSnapshot(file);
        const ms = Math.round(performance.now() - t0);
        logger.log(
          `heap snapshot ${file} written in ${ms}ms (event loop blocked)`,
        );
      } catch (e) {
        logger.warn(`heap snapshot failed: ${e.message}`);
      }
    });
    logger.log('heap snapshot on SIGUSR2 enabled');
  }
}
