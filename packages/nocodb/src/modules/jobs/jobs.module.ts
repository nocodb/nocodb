import { forwardRef, Module } from '@nestjs/common';
import { RecoverDisconnectedTableNames } from './migration-jobs/nc_job_008_recover_disconnected_table_name';
import { MigrateController } from '~/modules/jobs/jobs/export-import/migrate.controller';
import { MigrateService } from '~/modules/jobs/jobs/export-import/migrate.service';
import { NocoModule } from '~/modules/noco.module';

// Jobs
import { ExportService } from '~/modules/jobs/jobs/export-import/export.service';
import { ImportService } from '~/modules/jobs/jobs/export-import/import.service';
import { AtImportController } from '~/modules/jobs/jobs/at-import/at-import.controller';
import { AtImportProcessor } from '~/modules/jobs/jobs/at-import/at-import.processor';
import { DuplicateController } from '~/modules/jobs/jobs/export-import/duplicate.controller';
import { PublicSharedBaseExportController } from '~/modules/jobs/jobs/export-import/public-shared-base-export.controller';
import { DuplicateProcessor } from '~/modules/jobs/jobs/export-import/duplicate.processor';
import { DuplicateService } from '~/modules/jobs/jobs/export-import/duplicate.service';
import { MetaSyncController } from '~/modules/jobs/jobs/meta-sync/meta-sync.controller';
import { MetaSyncProcessor } from '~/modules/jobs/jobs/meta-sync/meta-sync.processor';
import { SourceCreateController } from '~/modules/jobs/jobs/source-create/source-create.controller';
import { SourceCreateProcessor } from '~/modules/jobs/jobs/source-create/source-create.processor';
import { SourceDeleteController } from '~/modules/jobs/jobs/source-delete/source-delete.controller';
import { SourceDeleteProcessor } from '~/modules/jobs/jobs/source-delete/source-delete.processor';
import { WebhookHandlerProcessor } from '~/modules/jobs/jobs/webhook-handler/webhook-handler.processor';
import { DataExportProcessor } from '~/modules/jobs/jobs/data-export/data-export.processor';
import { DataExportController } from '~/modules/jobs/jobs/data-export/data-export.controller';
import { DataExportCleanUpProcessor } from '~/modules/jobs/jobs/data-export-clean-up/data-export-clean-up.processor';
import { PublicDataExportController } from '~/modules/jobs/jobs/data-export/public-data-export.controller';
import { ThumbnailGeneratorProcessor } from '~/modules/jobs/jobs/thumbnail-generator/thumbnail-generator.processor';
import { AttachmentCleanUpProcessor } from '~/modules/jobs/jobs/attachment-clean-up/attachment-clean-up';
import { AttachmentUrlUploadProcessor } from '~/modules/jobs/jobs/attachment-url-upload/attachment-url-upload.processor';
import { DataImportProcessor } from '~/modules/jobs/jobs/data-import/data-import.processor';

// Job Map
import { JobsMap } from '~/modules/jobs/jobs-map.service';

// Migration Jobs
import { InitMigrationJobs } from '~/modules/jobs/migration-jobs/init-migration-jobs';
import { AttachmentMigration } from '~/modules/jobs/migration-jobs/nc_job_001_attachment';
import { ThumbnailMigration } from '~/modules/jobs/migration-jobs/nc_job_002_thumbnail';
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

// Jobs Module Related
import { JobsLogService } from '~/modules/jobs/jobs/jobs-log.service';
import { JobsController } from '~/modules/jobs/jobs.controller';
import { JobsEventService } from '~/modules/jobs/jobs-event.service';

// Fallback Queue (CE only supports fallback queue)
import { SearchIndexBuildProcessor } from '~/modules/jobs/jobs/search-index-build/search-index-build.processor';
import { JobsService as FallbackJobsService } from '~/modules/jobs/fallback/jobs.service';
import { QueueService as FallbackQueueService } from '~/modules/jobs/fallback/fallback-queue.service';
import { RecoverLinksMigration } from '~/modules/jobs/migration-jobs/nc_job_003_recover_links';
import { CleanupDuplicateColumnMigration } from '~/modules/jobs/migration-jobs/nc_job_004_cleanup_duplicate_column';

export const JobsModuleMetadata = {
  imports: [forwardRef(() => NocoModule)],
  controllers: [
    JobsController,
    DuplicateController,
    MigrateController,
    PublicSharedBaseExportController,
    AtImportController,
    MetaSyncController,
    SourceCreateController,
    SourceDeleteController,
    DataExportController,
    PublicDataExportController,
  ],
  providers: [
    JobsMap,
    JobsEventService,
    FallbackQueueService,
    {
      provide: 'JobsService',
      useClass: FallbackJobsService,
    },
    JobsLogService,
    ExportService,
    ImportService,
    DuplicateProcessor,
    DuplicateService,
    MigrateService,
    AtImportProcessor,
    MetaSyncProcessor,
    SourceCreateProcessor,
    SourceDeleteProcessor,
    WebhookHandlerProcessor,
    DataExportProcessor,
    DataExportCleanUpProcessor,
    ThumbnailGeneratorProcessor,
    AttachmentCleanUpProcessor,
    AttachmentUrlUploadProcessor,
    DataImportProcessor,
    SearchIndexBuildProcessor,

    // Migration Jobs
    InitMigrationJobs,
    AttachmentMigration,
    ThumbnailMigration,
    RecoverLinksMigration,
    CleanupDuplicateColumnMigration,
    OrderColumnMigration,
    NoOpMigration,
    RecoverOrderColumnMigration,
    RecoverDisconnectedTableNames,
    AuditMigration,
    SoftDeleteColumnMigration,
    NormalizeSoftDeleteSqliteMigration,
    RecordTrashBackfillMigration,
    CleanupOrphanCrossBaseLinksMigration,
    CleanupOrphanViewColumnsMigration,
    PgSourceSearchPathBackfillMigration,
    CreditPlanBackfillMigration,
    StoreLaneBackfillMigration,
    CreditAllowanceIncreaseMigration,
    McpTokenPlaintextCleanupMigration,
    AtImportFailedJobScrubMigration,
    EnvironmentChangelogSecretCleanupMigration,
    AuthTokenHashBackfillMigration,
    AppMembersPassMigration,
    SelfLinkReverseRegularFieldMigration,
    BearerTokenPlaintextCleanupMigration,
    DateFilterSubOpMigration,
  ],
  exports: [
    'JobsService',
    JobsLogService,
    DuplicateProcessor,
    // The MCP server lives in NocoModule, which imports JobsModule — it can
    // only resolve what JobsModule exports.
    DuplicateService,
  ],
};

@Module(JobsModuleMetadata)
export class JobsModule {}
