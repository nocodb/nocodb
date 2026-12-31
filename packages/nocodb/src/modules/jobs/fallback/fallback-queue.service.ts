import { forwardRef, Inject, Injectable } from '@nestjs/common';
import PQueue from 'p-queue';
import Emittery from 'emittery';
import { CronExpressionParser } from 'cron-parser';
import type { JobRequeueListener } from '~/interface/Jobs';
import { JobsEventService } from '~/modules/jobs/jobs-event.service';
import {
  JobStatus,
  LONG_WAITING_JOBS,
  parseWorkerConcurrency,
} from '~/interface/Jobs';
import { JobsMap } from '~/modules/jobs/jobs-map.service';
import { ncTrace } from '~/helpers/ncTrace';
import Noco from '~/Noco';

const TELL_WAITING_EVERY_MS = 60_000;

export interface Job {
  id: string;
  name: string;
  status: string;
  data: any;
  repeat?: { cron: string };
  delay?: number;
  timestamp?: number;
  // Handle of the pending setTimeout for a delayed job. Tracked on the job so
  // reset() can cancel still-pending delayed jobs (otherwise the timer fires
  // after test cleanup, running against a torn-down DB and leaking a queue slot).
  timeoutRef?: ReturnType<typeof setTimeout>;
  remove?: () => Promise<void>;
  getState?: () => Promise<string>;
  moveToCompleted?: (returnValue?: string, ignoreLock?: boolean) => void;
  moveToFailed?: (error?: Error, ignoreLock?: boolean) => void;
}

@Injectable()
export class QueueService {
  static queue = new PQueue({ concurrency: 2 });
  /** Apart from the rest, so that they do not hold up webhooks and the like. */
  static longWaitingQueue = new PQueue({ concurrency: 2 });
  private static waitingTimer?: ReturnType<typeof setInterval>;
  static queueIdCounter = 1;
  static processed = 0;
  static queueMemory: Job[] = [];
  static _emitter: Emittery = new Emittery();

  constructor(
    protected readonly jobsEventService: JobsEventService,
    @Inject(forwardRef(() => JobsMap)) protected readonly jobsMap: JobsMap,
  ) {
    // Concurrency defaults to 2 (production fallback). Overridable via
    // NC_FALLBACK_QUEUE_CONCURRENCY — set higher under test so a single
    // process-global queue shared by every suite doesn't starve the jobs
    // that flip state (e.g. table-sync status → active). Read here (runtime,
    // post-dotenv) rather than at the static field initializer (module load,
    // pre-dotenv) so the test env actually applies.
    const concurrencyOverride = Number(
      process.env.NC_FALLBACK_QUEUE_CONCURRENCY,
    );
    if (Number.isFinite(concurrencyOverride) && concurrencyOverride > 0) {
      QueueService.queue.concurrency = concurrencyOverride;
    }
    QueueService.longWaitingQueue.concurrency = parseWorkerConcurrency(
      process.env.NC_NOTION_IMPORT_CONCURRENCY,
      2,
    );

    this.emitter.on(JobStatus.ACTIVE, (data: { job: Job }) => {
      const job = this.queueMemory.find((j) => j.id === data.job.id);
      if (!job) return;
      job.status = JobStatus.ACTIVE;
      this.jobsEventService.onActive.apply(this.jobsEventService, [job as any]);
    });
    this.emitter.on(
      JobStatus.COMPLETED,
      (data: { job: Job; result: any; skipEvent?: boolean }) => {
        const job = this.queueMemory.find((j) => j.id === data.job.id);
        if (!job) return;
        job.status = JobStatus.COMPLETED;

        if (!data.skipEvent) {
          this.jobsEventService.onCompleted.apply(this.jobsEventService, [
            job,
            data.result,
          ]);
        }

        // clear job from memory
        this.removeJob(job);
      },
    );
    this.emitter.on(
      JobStatus.FAILED,
      (data: { job: Job; error: Error; skipEvent?: boolean }) => {
        const job = this.queueMemory.find((j) => j.id === data.job.id);
        if (!job) return;
        job.status = JobStatus.FAILED;

        if (!data.skipEvent) {
          this.jobsEventService.onFailed.apply(this.jobsEventService, [
            job,
            data.error,
          ]);
        }

        // clear job from memory
        this.removeJob(job);
      },
    );
  }

  async jobWrapper(job: Job) {
    this.emitter.emit(JobStatus.ACTIVE, { job });

    try {
      if (!this.jobsMap.jobs[job.name]) {
        // job not found - skip
        return;
      }

      const { this: processor, fn = 'job' } = this.jobsMap.jobs[job.name];
      const result = await ncTrace.span(
        `job ${job.name}`,
        { 'job.name': job.name },
        () => processor[fn](job),
        { root: true, linkFrom: job.data?.ncTraceParent },
      );
      this.emitter.emit(JobStatus.COMPLETED, { job, result });
    } catch (error) {
      this.emitter.emit(JobStatus.FAILED, { job, error });
    }
  }

  get emitter(): Emittery {
    return QueueService._emitter;
  }

  get queue() {
    return QueueService.queue;
  }

  private queueOf(job: Job) {
    if (!LONG_WAITING_JOBS.includes(job.name)) return QueueService.queue;
    this.keepWaitingAlive();
    return QueueService.longWaitingQueue;
  }

  /** Tells the processors of waiting jobs that those are not lost. */
  private keepWaitingAlive() {
    if (QueueService.waitingTimer) return;
    QueueService.waitingTimer = setInterval(async () => {
      if (!QueueService.longWaitingQueue.size) {
        clearInterval(QueueService.waitingTimer);
        QueueService.waitingTimer = undefined;
        return;
      }
      for (const { name, status, data } of [...this.queueMemory]) {
        if (status !== JobStatus.WAITING) continue;
        if (!LONG_WAITING_JOBS.includes(name)) continue;
        const processor: JobRequeueListener = this.jobsMap.jobs[name]?.this;
        // The next round tries again.
        await processor?.onJobRequeued?.(data).catch(() => {});
      }
    }, TELL_WAITING_EVERY_MS).unref();
  }

  pause() {
    QueueService.queue.pause();
    QueueService.longWaitingQueue.pause();
  }

  resume() {
    QueueService.queue.start();
    QueueService.longWaitingQueue.start();
  }

  get queueMemory() {
    return QueueService.queueMemory;
  }

  get queueIndex() {
    return QueueService.queueIdCounter;
  }

  set queueIndex(index: number) {
    QueueService.queueIdCounter = index;
  }

  add(
    name: string | Record<string, any>,
    data: any,
    opts?: { jobId?: string; delay?: number; repeat?: { cron: string } },
  ) {
    // Every job reaches this queue, the recurring ones registered at start included.
    if (!Noco.host.jobs) return null;

    // Bull's Queue#add supports the two-arg form add(data, opts), and the
    // repeat-job registrations (workflow + agent pollers) use it. On this
    // fallback the payload then lands in `name` and the options in `data`,
    // silently dropping `repeat` — normalize instead of dropping.
    if (typeof name === 'object' && name !== null) {
      opts = data;
      data = name;
      name = (data as any)?.jobName;
    }

    const id = opts?.jobId || `${this.queueIndex++}`;
    const existingJob = this.queueMemory.find((q) => q.id === id);

    let job;

    const helperFns = (timeoutRef = null) => {
      return {
        getState: () => Promise.resolve(job.status),
        moveToCompleted: (returnValue?: string, _ignoreLock?: boolean) => {
          if (timeoutRef) {
            clearTimeout(timeoutRef);
          }
          this.emitter.emit(JobStatus.COMPLETED, {
            job,
            result: returnValue,
            skipEvent: true,
          });
        },
        moveToFailed: (error?: Error, _ignoreLock?: boolean) => {
          if (timeoutRef) {
            clearTimeout(timeoutRef);
          }
          this.emitter.emit(JobStatus.FAILED, { job, error, skipEvent: true });
        },
        remove: async () => {
          if (timeoutRef) {
            clearTimeout(timeoutRef);
          }
          this.removeJob(job);
        },
      };
    };

    if (existingJob) {
      // if job is already in memory and has a repeat, return the job
      if (existingJob.repeat) {
        return existingJob;
      }

      if (existingJob.status !== JobStatus.WAITING) {
        existingJob.status = JobStatus.WAITING;
      }
      job = existingJob;
    } else {
      job = {
        id: `${id}`,
        name,
        status: JobStatus.WAITING,
        data,
        timestamp: Date.now(),
        repeat: opts?.repeat,
        delay: opts?.delay,
        ...helperFns(),
      };
    }

    if (opts?.repeat) {
      // Initialize recurring job execution based on cron pattern
      const scheduleNextExecution = () => {
        try {
          const cron = CronExpressionParser.parse(opts.repeat.cron);
          const nextExecutionTime = cron.next().toDate();
          const delayMs = Math.max(0, nextExecutionTime.getTime() - Date.now());

          const recurringJobId = `${id}-${Date.now()}`;
          const childJob = { ...job, id: recurringJobId };

          setTimeout(() => {
            this.queueMemory.push(childJob);
            // Execute the current job
            this.queue
              .add(() => this.jobWrapper(childJob))
              .then(() => {
                // Schedule the next execution only after current job completes
                this.queue.add(() => scheduleNextExecution());
              })
              .catch((error) => {
                console.error(
                  `Failed to schedule recurring job ${name}:`,
                  error,
                );
                // Try to reschedule despite the error
                this.queue.add(() => scheduleNextExecution());
              });
          }, delayMs);
        } catch (error) {
          console.error(`Invalid cron expression for job ${name}:`, error);
        }
      };

      this.queueMemory.push(job);

      // Start the recurring job process
      scheduleNextExecution();
    } else if (opts?.delay) {
      if (!existingJob) {
        this.queueMemory.push(job);
      }
      const jobTimeout = setTimeout(() => {
        job.timeoutRef = undefined;
        this.queueOf(job).add(() => this.jobWrapper(job));
      }, opts.delay).unref();

      job.timeoutRef = jobTimeout;
      Object.assign(job, helperFns(jobTimeout));
    } else {
      if (!existingJob) {
        this.queueMemory.push(job);
      }
      this.queueOf(job).add(() => this.jobWrapper(job));
    }

    return job;
  }

  // Signature-compat stub for Bull Queue#removeRepeatable. The in-memory queue
  // doesn't persist across restarts, and add() with the same jobId+repeat is
  // idempotent, so there's nothing to clean up — but callers shouldn't have to
  // branch on queue type.
  async removeRepeatable(_opts: { jobId: string; cron?: string }) {}

  getJobs(types: string[] | string) {
    types = Array.isArray(types) ? types : [types];
    return this.queueMemory.filter((q) => types.includes(q.status));
  }

  getJob(id: string) {
    return this.queueMemory.find((q) => q.id === id);
  }

  // remove job from memory
  private removeJob(job: Job) {
    const fIndex = this.queueMemory.findIndex((q) => q.id === job.id);
    if (fIndex !== -1) {
      this.queueMemory.splice(fIndex, 1);
    }
  }

  // Reset queue state — used by test cleanup to prevent memory leaks.
  // Does NOT clear emitter listeners — they are registered once in the
  // constructor and must survive across test runs.
  static reset() {
    QueueService.queue.clear();
    QueueService.longWaitingQueue.clear();
    // Cancel pending delayed-job timers before dropping the memory refs —
    // otherwise their setTimeout fires after cleanup, executing a stale job
    // (e.g. a debounced table-sync resync) against a torn-down base.
    for (const job of QueueService.queueMemory) {
      if (job.timeoutRef) {
        clearTimeout(job.timeoutRef);
        job.timeoutRef = undefined;
      }
    }
    QueueService.queueMemory.length = 0;
    QueueService.queueIdCounter = 1;
    QueueService.processed = 0;
  }
}
