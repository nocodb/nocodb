import { Injectable } from '@nestjs/common';
import { getTrueCircularReplacer } from 'nocodb-sdk';
import type { OnModuleInit } from '@nestjs/common';
import { QueueService } from '~/modules/jobs/fallback/fallback-queue.service';
import {
  DATA_EXPORT_CLEAN_UP_CRON,
  JobStatus,
  JobTypes,
  JobVersions,
  SKIP_STORING_JOB_META,
} from '~/interface/Jobs';
import { Job } from '~/models';
import { MetaTable, RootScopes } from '~/utils/globals';
import Noco from '~/Noco';
import { ncTrace } from '~/helpers/ncTrace';

@Injectable()
export class JobsService implements OnModuleInit {
  constructor(private readonly fallbackQueueService: QueueService) {}

  async onModuleInit() {
    await this.fallbackQueueService.add(
      { jobName: JobTypes.DataExportCleanUp },
      {
        jobId: JobTypes.DataExportCleanUp,
        repeat: { cron: DATA_EXPORT_CLEAN_UP_CRON },
      },
    );

    await this.add(JobTypes.InitMigrationJobs, {});
  }

  get jobsQueue() {
    return this.fallbackQueueService;
  }

  async add(
    name: string,
    data: any,
    options?: {
      jobId?: string;
      delay?: number; // delay in ms
    },
  ) {
    // Before the nc_jobs row: a host with no jobs leaves the table alone.
    if (!Noco.host.jobs) return null;

    const context = {
      workspace_id: RootScopes.ROOT,
      base_id: RootScopes.ROOT,
      ...(data?.context || {}),
    };

    data = JSON.parse(JSON.stringify(data, getTrueCircularReplacer()));

    // Links the job span back to the request that queued it.
    const traceparent = ncTrace.traceparent();
    if (traceparent && data && typeof data === 'object') {
      data.ncTraceParent = traceparent;
    }

    let jobData;

    if (options?.jobId) {
      if (SKIP_STORING_JOB_META.includes(name as JobTypes)) {
        jobData = {
          id: options.jobId,
        };
      } else {
        const existingJob = await Job.get(context, options.jobId);
        if (existingJob) {
          jobData = existingJob;

          if (existingJob.status !== JobStatus.WAITING) {
            await Job.update(context, existingJob.id, {
              status: JobStatus.WAITING,
            });
          }
        } else {
          jobData = await Job.insert(context, {
            id: `${options.jobId}`,
            job: name,
            status: JobStatus.WAITING,
            fk_user_id: data?.user?.id,
          });
        }
      }
    }

    if (!jobData) {
      if (SKIP_STORING_JOB_META.includes(name as JobTypes)) {
        jobData = {
          id: await Noco.ncMeta.genNanoid(MetaTable.JOBS),
        };
      } else {
        jobData = await Job.insert(context, {
          job: name,
          status: JobStatus.WAITING,
          fk_user_id: data?.user?.id,
        });
      }
    }

    if (!data) {
      data = {};
    }

    data.jobName = name;

    if (JobVersions?.[name]) {
      data._jobVersion = JobVersions[name];
    }

    const job = this.fallbackQueueService.add(name, data, {
      jobId: jobData.id,
      ...options,
    });

    return job;
  }

  async jobStatus(jobId: string) {
    return await (
      await this.fallbackQueueService.getJob(jobId)
    )?.status;
  }

  async jobList() {
    return await this.fallbackQueueService.getJobs([
      JobStatus.ACTIVE,
      JobStatus.WAITING,
      JobStatus.DELAYED,
      JobStatus.PAUSED,
    ]);
  }

  async setJobResult(jobId: string, result: any) {
    const job = await Job.get(
      {
        workspace_id: RootScopes.ROOT,
        base_id: RootScopes.ROOT,
      },
      jobId,
    );

    if (!job) {
      return;
    }

    try {
      if (typeof result === 'object') {
        result = JSON.stringify(result);
      }

      await Job.update(
        {
          workspace_id: RootScopes.ROOT,
          base_id: RootScopes.ROOT,
        },
        jobId,
        {
          result,
        },
      );
    } catch (e) {
      // ignore
    }
  }

  async resumeQueue() {
    await this.fallbackQueueService.queue.start();
  }

  async pauseQueue() {
    await this.fallbackQueueService.queue.pause();
  }
}
