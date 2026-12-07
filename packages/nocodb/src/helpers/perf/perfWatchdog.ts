import { Worker } from 'node:worker_threads';
import { mkdirSync } from 'node:fs';

export type ProfileKind = 'cpu' | 'heap';

export interface CapturedProfile {
  kind: ProfileKind;
  file: string;
  reason: 'stall' | 'heap' | 'manual';
  ms: number;
  // Longest main-thread stall seen while capturing.
  stalledMs: number;
}

interface WatchdogOptions {
  dir: string;
  stallMs: number;
  maxMs: number;
  cooldownMs: number;
  onCapture: (profile: CapturedProfile) => void;
  onFailure: (message: string) => void;
}

// Inline CommonJS so the bundler leaves it alone. The worker drives the main
// thread's inspector, which answers through V8 interrupts even while the main
// thread is busy, so a profile covers a block while it is happening. The file
// is written here, so it survives if the main thread dies right after.
const WORKER_SOURCE = `
const { Session } = require('node:inspector/promises');
const { workerData, parentPort } = require('node:worker_threads');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');

const { hb, dir, stallMs, maxMs, cooldownMs } = workerData;
const session = new Session();
session.connectToMainThread();
const ready = session.post('Profiler.enable').then(() => session.post('HeapProfiler.enable'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stalledFor = () => Date.now() - Number(Atomics.load(hb, 0));

let busy = false;
let lastAuto = { cpu: 0, heap: 0 };

async function capture(kind, reason, done) {
  busy = true;
  const t0 = Date.now();
  let worst = stalledFor();
  try {
    await ready;
    if (kind === 'cpu') await session.post('Profiler.start');
    else await session.post('HeapProfiler.startSampling');
    while (!done(Date.now() - t0) && Date.now() - t0 < maxMs) {
      await sleep(25);
      worst = Math.max(worst, stalledFor());
    }
    const { profile } =
      kind === 'cpu'
        ? await session.post('Profiler.stop')
        : await session.post('HeapProfiler.stopSampling');
    const file = join(dir, kind + '-' + process.pid + '-' + t0 + '-' + reason + (kind === 'cpu' ? '.cpuprofile' : '.heapprofile'));
    writeFileSync(file, JSON.stringify(profile));
    return { kind, file, reason, ms: Date.now() - t0, stalledMs: worst };
  } finally {
    busy = false;
  }
}

function auto(kind, reason, done) {
  if (busy || Date.now() - lastAuto[kind] < cooldownMs) return;
  lastAuto[kind] = Date.now();
  capture(kind, reason, done)
    .then((p) => parentPort.postMessage({ type: 'captured', profile: p }))
    .catch((e) => parentPort.postMessage({ type: 'error', message: String(e && e.message) }));
}

// Stop a stall profile once the main thread has answered again for a second.
setInterval(() => {
  if (stalledFor() > stallMs) auto('cpu', 'stall', (elapsed) => elapsed > 1000 && stalledFor() < 100);
}, 25);

parentPort.on('message', (msg) => {
  if (msg.type === 'heap-high') {
    auto('heap', 'heap', (elapsed) => elapsed >= msg.seconds * 1000);
    return;
  }
  if (msg.type !== 'capture') return;
  waitIdle()
    .then((idle) => {
      if (!idle) throw new Error('A profile is already being captured');
      return capture(msg.kind, 'manual', (elapsed) => elapsed >= msg.seconds * 1000);
    })
    .then((p) => parentPort.postMessage({ type: 'reply', id: msg.id, profile: p }))
    .catch((e) => parentPort.postMessage({ type: 'reply', id: msg.id, error: String(e && e.message) }));
});

// A manual capture waits out an automatic one rather than failing.
async function waitIdle() {
  const t0 = Date.now();
  while (busy && Date.now() - t0 < maxMs + 2000) await sleep(50);
  return !busy;
}
`;

export class PerfWatchdog {
  private worker: Worker;
  private heartbeat = new BigInt64Array(new SharedArrayBuffer(8));
  private pending = new Map<
    number,
    { resolve: (p: CapturedProfile) => void; reject: (e: Error) => void }
  >();
  private nextId = 1;
  // Set once the worker is gone: a message to an exited worker is dropped silently.
  private dead?: string;

  constructor(private readonly options: WatchdogOptions) {}

  start() {
    mkdirSync(this.options.dir, { recursive: true });
    this.beat();
    setInterval(() => this.beat(), 50).unref();

    this.worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: {
        hb: this.heartbeat,
        dir: this.options.dir,
        stallMs: this.options.stallMs,
        maxMs: this.options.maxMs,
        cooldownMs: this.options.cooldownMs,
      },
      resourceLimits: { maxOldGenerationSizeMb: 64 },
    });
    // Never disconnected on purpose: exit and SIGTERM are not delayed, only
    // "Waiting for the debugger to disconnect..." is printed.
    this.worker.unref();
    this.worker.on('message', (msg) => this.onMessage(msg));
    this.worker.on('error', (e) => this.die(e.message));
    this.worker.on('exit', (code) => this.die(`worker exited (${code})`));
  }

  capture(kind: ProfileKind, seconds: number): Promise<CapturedProfile> {
    if (this.dead) {
      return Promise.reject(new Error(`Profiler unavailable: ${this.dead}`));
    }
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      // A capture may first wait out an automatic one (up to maxMs + 2s).
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Profiler did not answer'));
      }, seconds * 1000 + this.options.maxMs + 10_000);
      this.pending.set(id, {
        resolve: (p) => (clearTimeout(timer), resolve(p)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      this.worker.postMessage({ type: 'capture', id, kind, seconds });
    });
  }

  heapHigh(seconds = 10) {
    if (!this.dead) this.worker?.postMessage({ type: 'heap-high', seconds });
  }

  private die(reason: string) {
    if (this.dead) return;
    this.dead = reason;
    this.options.onFailure(`stopped, no more profiles: ${reason}`);
    for (const p of this.pending.values()) p.reject(new Error(reason));
    this.pending.clear();
  }

  private beat() {
    Atomics.store(this.heartbeat, 0, BigInt(Date.now()));
  }

  private onMessage(msg: any) {
    if (msg.type === 'captured') return this.options.onCapture(msg.profile);
    if (msg.type === 'error') return this.options.onFailure(msg.message);
    if (msg.type !== 'reply') return;
    const waiter = this.pending.get(msg.id);
    if (!waiter) return;
    this.pending.delete(msg.id);
    if (msg.error) waiter.reject(new Error(msg.error));
    else waiter.resolve(msg.profile);
  }
}
