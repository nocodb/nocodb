import { Process, Processor } from '@nestjs/bull';
import { Inject, Logger } from '@nestjs/common';
import { Job } from 'bull';
import { Timer } from 'nocodb-sdk';
import type { JobData, JobRequeueListener } from '~/interface/Jobs';
import {
  JOB_REQUEUE_LIMIT,
  jobRequeueDelay,
  JOBS_QUEUE,
  JobTypes,
  JobVersions,
  LONG_WAITING_JOBS,
  parseWorkerConcurrency,
} from '~/interface/Jobs';
import { IJobsService } from '~/modules/jobs/jobs-service.interface';
import { JobsMap } from '~/modules/jobs/jobs-map.service';
import { JobsEventService } from '~/modules/jobs/jobs-event.service';
import { JobStatus } from '~/interface/Jobs';
import { TelemetryService } from '~/services/telemetry.service';
import { runInPerfScope } from '~/helpers/perf/perfTripwires';
import { ncTrace } from '~/helpers/ncTrace';

const NC_WORKER_CONCURRENCY = parseWorkerConcurrency(
  process.env.NC_WORKER_CONCURRENCY,
);

const LOCAL_CONCURRENCY_LIMIT = {
  [JobTypes.AtImport]: 2,
  // Mostly waits for Notion, for minutes at a time.
  [JobTypes.NotionScan]: 4,
  // Each also takes one of the NC_WORKER_CONCURRENCY places.
  [JobTypes.NotionImport]: parseWorkerConcurrency(
    process.env.NC_NOTION_IMPORT_CONCURRENCY,
    4,
  ),
  [JobTypes.ThumbnailGenerator]: 1,
  [JobTypes.AttachmentUrlUpload]: 1,
  // Each move-back is a full pg_dump into the shared data DB.
  [JobTypes.CloudDbMoveBack]: 1,
  // Heavy jobs share one heap with concurrency 20; uncapped, a few at once OOM the worker.
  [JobTypes.DataExport]: 2,
  [JobTypes.InterfaceDataExport]: 2,
  [JobTypes.DataImport]: 2,
  [JobTypes.DuplicateBase]: 2,
  // Search index work: a build holds its slot for the whole backfill.
  [JobTypes.SearchIndexBuild]: 2,
  [JobTypes.SearchIndexFlush]: 3,
  [JobTypes.SearchIndexFieldSync]: 1,
  [JobTypes.SearchIndexReconcile]: 1,
};

export const LOCAL_JOB_COUNT_MAP = new Map<string, number>();

@Processor(JOBS_QUEUE)
export class JobsProcessor {
  private logger = new Logger(JobsProcessor.name);

  constructor(
    @Inject('JobsService') protected readonly jobsService: IJobsService,
    protected readonly jobsEventService: JobsEventService,
    protected readonly jobsMap: JobsMap,
    protected readonly telemetryService: TelemetryService,
  ) {}

  @Process({
    concurrency: NC_WORKER_CONCURRENCY,
  })
  async process(job: Job<JobData>) {
    const { jobName } = job.data;

    if (!this.jobsMap.jobs[jobName]) {
      this.logger.error(`Job not found for ${jobName}`);
      await this.requeue(job);
      return;
    }

    const { this: processor, fn = 'job' } = this.jobsMap.jobs[jobName];

    if (!processor[fn]) {
      this.logger.error(`Job function not found for ${jobName}`);
      await this.requeue(job);
      return;
    }

    if (JobVersions[jobName] || job.data?._jobVersion) {
      if (JobVersions[jobName] !== job.data._jobVersion) {
        this.logger.error(`Job version mismatch for ${jobName}`);
        await this.requeue(job);
        return;
      }
    }

    const localLimit = LOCAL_CONCURRENCY_LIMIT[jobName];
    const localRunning = LOCAL_JOB_COUNT_MAP.get(jobName) ?? 0;

    if (localLimit !== undefined && localRunning >= localLimit) {
      await this.requeue(job, LONG_WAITING_JOBS.includes(jobName));
      return;
    }

    let warningTime = 1;
    let incremented = false;
    let longProcessWarning: Timer | undefined;

    try {
      longProcessWarning = Timer.start(async (timer) => {
        this.logger.log(
          `Job '${job.id}' is taking ${
            warningTime++ * 10
          } minutes and stil processing`,
        );
        if (warningTime <= 2) {
          timer.start();
        }
      }, 10 * 60 * 1000);

      if (localLimit !== undefined) {
        LOCAL_JOB_COUNT_MAP.set(jobName, localRunning + 1);
        incremented = true;
      }

      const result = await runInPerfScope(
        {
          kind: 'job',
          label: jobName,
          ref: job.id?.toString(),
          workspaceId: job.data?.context?.workspace_id,
          baseId: job.data?.context?.base_id,
        },
        () =>
          ncTrace.span(
            `job ${jobName}`,
            { 'job.name': jobName },
            () => processor[fn](job),
            { root: true, linkFrom: job.data?.ncTraceParent },
          ),
      );
      return result;
    } catch (e) {
      this.logger.error(`Error processing job ${jobName}`, e);
      throw e;
    } finally {
      if (incremented) {
        const current = LOCAL_JOB_COUNT_MAP.get(jobName) ?? 1;
        LOCAL_JOB_COUNT_MAP.set(jobName, Math.max(0, current - 1));
      }
      longProcessWarning?.stop();
    }
  }

  private async tellProcessor(
    job: Job<JobData>,
    event: keyof JobRequeueListener,
  ) {
    const processor: JobRequeueListener | undefined =
      this.jobsMap.jobs[job.data.jobName]?.this;
    try {
      return await processor?.[event]?.(job.data);
    } catch (e) {
      this.logger.error(`${event} of ${job.data.jobName} failed: ${e?.name}`);
    }
  }

  /** `isWaiting`: only for a free place, however long that takes. */
  async requeue(job: Job<JobData>, isWaiting = false) {
    // Remove the job from the queue otherwise ids will clash
    await job.releaseLock();
    await job.remove();

    const attempt = job.data?._jobAttempt ?? 1;

    if (!isWaiting && attempt > JOB_REQUEUE_LIMIT) {
      const message = `Job ${job.data.jobName} dropped after ${JOB_REQUEUE_LIMIT} requeues`;
      const error = Object.assign(new Error(message), {
        data: { dropped: true, attempts: attempt - 1 },
      });
      this.logger.error(message);

      // Surface as FAILED so listeners + nc_jobs row reach a terminal state
      // (otherwise the row sits in WAITING and clients hang on REQUEUED).
      this.jobsEventService.onFailed(job, error as Error & { data: any });
      await this.tellProcessor(job, 'onJobDropped');

      this.telemetryService
        .sendSystemEvent({
          event_type: 'worker_alert',
          alert_type: 'error',
          message: 'Job dropped after requeue budget exhausted',
          job_name: job.data.jobName,
          job_id: job.id?.toString?.(),
          attempts: attempt - 1,
        })
        .catch((err) => {
          this.logger.error(err.message, err.stack);
        });

      return;
    }

    await this.jobsEventService.onCompleted(job, JobStatus.REQUEUED);
    if ((await this.tellProcessor(job, 'onJobRequeued')) === false) {
      return this.jobsEventService.onCompleted(job, null);
    }

    const waits = job.data._jobWaits ?? 0;
    if (isWaiting) job.data._jobWaits = waits + 1;
    else job.data._jobAttempt = attempt + 1;

    return this.jobsService.add(job.data.jobName, job.data, {
      jobId: job.id.toString(),
      delay: jobRequeueDelay(isWaiting ? waits + 1 : attempt),
    });
  }
}
