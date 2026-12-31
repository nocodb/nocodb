import debug from 'debug';
import { v4 as uuidv4 } from 'uuid';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { RecoverDisconnectedTableNames } from './nc_job_008_recover_disconnected_table_name';
import type { Job } from 'bull';
import { JobTypes, MigrationJobTypes } from '~/interface/Jobs';
import { IJobsService } from '~/modules/jobs/jobs-service.interface';
import { AttachmentMigration } from '~/modules/jobs/migration-jobs/nc_job_001_attachment';
import { ThumbnailMigration } from '~/modules/jobs/migration-jobs/nc_job_002_thumbnail';
import {
  areMigrationJobsHeld,
  getMigrationJobsState,
  setMigrationJobsStallInterval,
  updateMigrationJobsState,
} from '~/helpers/migrationJobs';
import { RecoverLinksMigration } from '~/modules/jobs/migration-jobs/nc_job_003_recover_links';
import { CleanupDuplicateColumnMigration } from '~/modules/jobs/migration-jobs/nc_job_004_cleanup_duplicate_column';
import { OrderColumnMigration } from '~/modules/jobs/migration-jobs/nc_job_005_order_column';
import { RecoverOrderColumnMigration } from '~/modules/jobs/migration-jobs/nc_job_007_recover_order_column';
import { NoOpMigration } from '~/modules/jobs/migration-jobs/nc_job_no_op';
import { AuditMigration } from '~/modules/jobs/migration-jobs/nc_job_009_audit_migration';
import { SoftDeleteColumnMigration } from '~/modules/jobs/migration-jobs/nc_job_010_soft_delete_column';
import { NormalizeSoftDeleteSqliteMigration } from '~/modules/jobs/migration-jobs/nc_job_011_normalize_soft_delete_sqlite';
import { RecordTrashBackfillMigration } from '~/modules/jobs/migration-jobs/nc_job_012_record_trash_backfill';
import { CleanupOrphanCrossBaseLinksMigration } from '~/modules/jobs/migration-jobs/nc_job_013_cleanup_orphan_cross_base_links';
import { CleanupOrphanViewColumnsMigration } from '~/modules/jobs/migration-jobs/nc_job_014_cleanup_orphan_view_columns';
import { PgSourceSearchPathBackfillMigration } from '~/modules/jobs/migration-jobs/nc_job_015_pg_source_searchpath_backfill';
import { CreditPlanBackfillMigration } from '~/modules/jobs/migration-jobs/nc_job_016_credit_plan_backfill';
import { StoreLaneBackfillMigration } from '~/modules/jobs/migration-jobs/nc_job_017_store_lane_backfill';
import { CreditAllowanceIncreaseMigration } from '~/modules/jobs/migration-jobs/nc_job_018_credit_allowance_increase';
import { McpTokenPlaintextCleanupMigration } from '~/modules/jobs/migration-jobs/nc_job_019_mcp_token_plaintext_cleanup';
import { AtImportFailedJobScrubMigration } from '~/modules/jobs/migration-jobs/nc_job_020_at_import_failed_job_scrub';
import { EnvironmentChangelogSecretCleanupMigration } from '~/modules/jobs/migration-jobs/nc_job_021_environment_changelog_secret_cleanup';
import { AuthTokenHashBackfillMigration } from '~/modules/jobs/migration-jobs/nc_job_022_auth_token_hash_backfill';
import { AppMembersPassMigration } from '~/modules/jobs/migration-jobs/nc_job_023_app_members_pass';
import { SelfLinkReverseRegularFieldMigration } from '~/modules/jobs/migration-jobs/nc_job_024_self_link_reverse_regular_field';
import { BearerTokenPlaintextCleanupMigration } from '~/modules/jobs/migration-jobs/nc_job_025_bearer_token_plaintext_cleanup';
import { DateFilterSubOpMigration } from '~/modules/jobs/migration-jobs/nc_job_026_date_filter_sub_op';
import { isEE } from '~/utils';

@Injectable()
export class InitMigrationJobs {
  migrationJobsList = [
    {
      version: '1',
      job: MigrationJobTypes.Attachment,
      service: this.attachmentMigration,
    },
    {
      version: '2',
      job: MigrationJobTypes.Thumbnail,
      service: this.thumbnailMigration,
    },
    {
      version: '3',
      job: MigrationJobTypes.RecoverLinks,
      service: this.recoverLinksMigration,
    },
    {
      version: '4',
      job: MigrationJobTypes.CleanupDuplicateColumns,
      service: this.cleanupDuplicateColumnMigration,
    },
    {
      version: '5',
      job: MigrationJobTypes.NoOpMigration,
      service: isEE ? this.orderColumnMigration : this.noOpMigration,
    },
    {
      version: '6',
      job: MigrationJobTypes.OrderColumnCreation,
      service: isEE ? this.noOpMigration : this.orderColumnMigration,
    },
    {
      version: '7',
      job: MigrationJobTypes.RecoverOrderColumnMigration,
      service: isEE ? this.noOpMigration : this.recoverOrderColumnMigration,
    },
    {
      version: '8',
      job: MigrationJobTypes.RecoverDisconnectedTableNames,
      service: this.recoverDisconnectedTableNames,
    },
    {
      version: '9',
      job: MigrationJobTypes.AuditMigration,
      service: this.auditMigration,
    },
    {
      version: '10',
      job: MigrationJobTypes.SoftDeleteColumnMigration,
      service: this.softDeleteColumnMigration,
    },
    {
      version: '11',
      job: MigrationJobTypes.NormalizeSoftDeleteSqliteMigration,
      service: this.normalizeSoftDeleteSqliteMigration,
    },
    {
      version: '12',
      job: MigrationJobTypes.RecordTrashBackfill,
      service: this.recordTrashBackfillMigration,
    },
    {
      version: '13',
      job: MigrationJobTypes.CleanupOrphanCrossBaseLinks,
      service: this.cleanupOrphanCrossBaseLinksMigration,
    },
    {
      version: '14',
      job: MigrationJobTypes.CleanupOrphanViewColumns,
      service: this.cleanupOrphanViewColumnsMigration,
    },
    {
      version: '15',
      job: MigrationJobTypes.PgSourceSearchPathBackfill,
      service: this.pgSourceSearchPathBackfillMigration,
    },
    {
      version: '16',
      job: MigrationJobTypes.CreditPlanBackfill,
      service: this.creditPlanBackfillMigration,
    },
    {
      version: '17',
      job: MigrationJobTypes.StoreLaneBackfill,
      service: this.storeLaneBackfillMigration,
    },
    {
      version: '18',
      job: MigrationJobTypes.CreditAllowanceIncrease,
      service: this.creditAllowanceIncreaseMigration,
    },
    {
      version: '19',
      job: MigrationJobTypes.McpTokenPlaintextCleanup,
      service: this.mcpTokenPlaintextCleanupMigration,
    },
    {
      version: '20',
      job: MigrationJobTypes.AtImportFailedJobScrub,
      service: this.atImportFailedJobScrubMigration,
    },
    {
      version: '21',
      job: MigrationJobTypes.EnvironmentChangelogSecretCleanup,
      service: this.environmentChangelogSecretCleanupMigration,
    },
    {
      version: '22',
      job: MigrationJobTypes.AuthTokenHashBackfill,
      service: this.authTokenHashBackfillMigration,
    },
    {
      version: '23',
      job: MigrationJobTypes.AppMembersPass,
      service: this.appMembersPassMigration,
    },
    {
      version: '24',
      job: MigrationJobTypes.SelfLinkReverseRegularField,
      service: this.selfLinkReverseRegularFieldMigration,
    },
    {
      version: '25',
      job: MigrationJobTypes.BearerTokenPlaintextCleanup,
      service: this.bearerTokenPlaintextCleanupMigration,
    },
    {
      version: '26',
      job: MigrationJobTypes.DateFilterSubOp,
      service: this.dateFilterSubOpMigration,
    },
  ];

  private readonly debugLog = debug('nc:migration-jobs:init');

  constructor(
    @Inject(forwardRef(() => 'JobsService'))
    private readonly jobsService: IJobsService,
    private readonly attachmentMigration: AttachmentMigration,
    private readonly thumbnailMigration: ThumbnailMigration,
    private readonly recoverLinksMigration: RecoverLinksMigration,
    private readonly cleanupDuplicateColumnMigration: CleanupDuplicateColumnMigration,
    private readonly orderColumnMigration: OrderColumnMigration,
    private readonly recoverOrderColumnMigration: RecoverOrderColumnMigration,
    private readonly recoverDisconnectedTableNames: RecoverDisconnectedTableNames,
    private readonly noOpMigration: NoOpMigration,
    private readonly auditMigration: AuditMigration,
    private readonly softDeleteColumnMigration: SoftDeleteColumnMigration,
    private readonly normalizeSoftDeleteSqliteMigration: NormalizeSoftDeleteSqliteMigration,
    private readonly recordTrashBackfillMigration: RecordTrashBackfillMigration,
    private readonly cleanupOrphanCrossBaseLinksMigration: CleanupOrphanCrossBaseLinksMigration,
    private readonly cleanupOrphanViewColumnsMigration: CleanupOrphanViewColumnsMigration,
    private readonly pgSourceSearchPathBackfillMigration: PgSourceSearchPathBackfillMigration,
    private readonly creditPlanBackfillMigration: CreditPlanBackfillMigration,
    private readonly storeLaneBackfillMigration: StoreLaneBackfillMigration,
    private readonly creditAllowanceIncreaseMigration: CreditAllowanceIncreaseMigration,
    private readonly mcpTokenPlaintextCleanupMigration: McpTokenPlaintextCleanupMigration,
    private readonly atImportFailedJobScrubMigration: AtImportFailedJobScrubMigration,
    private readonly environmentChangelogSecretCleanupMigration: EnvironmentChangelogSecretCleanupMigration,
    private readonly authTokenHashBackfillMigration: AuthTokenHashBackfillMigration,
    private readonly appMembersPassMigration: AppMembersPassMigration,
    private readonly selfLinkReverseRegularFieldMigration: SelfLinkReverseRegularFieldMigration,
    private readonly bearerTokenPlaintextCleanupMigration: BearerTokenPlaintextCleanupMigration,
    private readonly dateFilterSubOpMigration: DateFilterSubOpMigration,
  ) {}

  log = (...msgs: string[]) => {
    console.log('[init-migration-jobs]: ', ...msgs);
  };

  async job(job: Job) {
    this.debugLog(`job started for ${job.id}`);

    // create a unique id for this run
    const runUuid = uuidv4();

    const migrationJobsState = await getMigrationJobsState();

    // get migrations need to be applied
    const migrations = this.migrationJobsList.filter(
      (m) => +m.version > +migrationJobsState.version,
    );

    if (!migrations.length) {
      return;
    }

    // the workers' repeat tick runs them once the rollout lifts the hold
    if (await areMigrationJobsHeld()) {
      this.log('Held until the rollout completes');
      return;
    }

    // check for stall (no update for 10 mins)
    if (migrationJobsState.locked) {
      if (Date.now() - migrationJobsState.stall_check > 10 * 60 * 1000) {
        migrationJobsState.locked = false;
        migrationJobsState.stall_check = Date.now();

        await updateMigrationJobsState(migrationJobsState);

        return this.job(job);
      }
    }

    // check for lock
    if (migrationJobsState.locked) {
      if (migrationJobsState.instance === runUuid) {
        // lock taken by this instance
        return;
      }

      // the next repeat tick re-checks the stall itself
      if (job?.opts?.repeat) {
        return;
      }

      // migration job is running, make sure it's not stalled by checking after 10 mins
      // stall check is updated every 5 mins
      setTimeout(() => {
        this.jobsService.add(JobTypes.InitMigrationJobs, {});
      }, 10 * 60 * 1000).unref();
      return;
    }

    // lock the migration job
    migrationJobsState.locked = true;
    migrationJobsState.stall_check = Date.now();
    migrationJobsState.instance = runUuid;

    // try to take lock
    await updateMigrationJobsState(migrationJobsState, migrationJobsState);

    // wait for 5 seconds to confirm lock
    await new Promise((resolve) => setTimeout(resolve, 5000));

    const confirmState = await getMigrationJobsState();

    // check if lock is taken by this instance
    if (confirmState.locked && confirmState.instance === runUuid) {
      // run first migration in the list
      const migration = migrations[0];
      try {
        // set stall interval
        const stallInterval = setMigrationJobsStallInterval();

        let migrated = false;

        try {
          // run migration (pass service as this context)
          migrated = await migration.service.job();
          // prepare state
          if (migrated) {
            migrationJobsState.version = migration.version;
            migrationJobsState.locked = false;
            migrationJobsState.stall_check = Date.now();
          } else {
            migrationJobsState.locked = false;
            migrationJobsState.stall_check = Date.now();
          }
        } catch (e) {
          this.log('Error running migration: ', e);
          migrationJobsState.locked = false;
          migrationJobsState.stall_check = Date.now();
        } finally {
          clearInterval(stallInterval);

          // update state
          await updateMigrationJobsState(migrationJobsState);

          if (migrated) {
            // run next job
            this.jobsService.add(JobTypes.InitMigrationJobs, {});
          }
        }
      } catch (e) {
        this.log('Error running migration: ', e);
      }
    }

    this.debugLog(`job completed for ${job.id}`);
  }
}
