import type { AttachmentUrlUploadParam } from '~/types/data-columns/attachment';
import type {
  AppEvents,
  AttachmentReqType,
  AttachmentResType,
  ChatMentionRef,
  ChatUIContext,
  FileImportOptions,
  FileImportParserConfig,
  FileImportSheet,
  FileImportType,
  PublicAttachmentScope,
  RoadmapPublicStatus,
  RoadmapStatus,
  SnapshotType,
  SupportedExportCharset,
  SyncTrigger,
  UserType,
} from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import type { Filter } from '~/models';
export const JOBS_QUEUE = 'jobs';

export enum MigrationJobTypes {
  Attachment = 'attachment',
  Thumbnail = 'thumbnail',
  RecoverLinks = 'recover-links',
  CleanupDuplicateColumns = 'cleanup-duplicate-columns',
  NoOpMigration = 'no-op-migration',
  OrderColumnCreation = 'order-column-creation',
  RecoverOrderColumnMigration = 'recover-order-column-migration',
  RecoverDisconnectedTableNames = 'recover-disconnected-table-names',
  AuditMigration = 'audit-migration',
  SoftDeleteColumnMigration = 'soft-delete-column-migration',
  NormalizeSoftDeleteSqliteMigration = 'normalize-soft-delete-sqlite-migration',
  RecordTrashBackfill = 'record-trash-backfill',
  CleanupOrphanCrossBaseLinks = 'cleanup-orphan-cross-base-links',
  CleanupOrphanViewColumns = 'cleanup-orphan-view-columns',
  PgSourceSearchPathBackfill = 'pg-source-searchpath-backfill',
  CreditPlanBackfill = 'credit-plan-backfill',
  StoreLaneBackfill = 'store-lane-backfill',
  CreditAllowanceIncrease = 'credit-allowance-increase',
  McpTokenPlaintextCleanup = 'mcp-token-plaintext-cleanup',
  AtImportFailedJobScrub = 'at-import-failed-job-scrub',
  EnvironmentChangelogSecretCleanup = 'environment-changelog-secret-cleanup',
  AuthTokenHashBackfill = 'auth-token-hash-backfill',
  AppMembersPass = 'app-members-pass',
  SelfLinkReverseRegularField = 'self-link-reverse-regular-field',
  BearerTokenPlaintextCleanup = 'bearer-token-plaintext-cleanup',
  DateFilterSubOp = 'date-filter-sub-op',
}

export enum JobTypes {
  DuplicateBase = 'duplicate-base',
  DuplicateSharedBaseRemote = 'duplicate-shared-base-remote',
  DuplicateModel = 'duplicate-model',
  DuplicateColumn = 'duplicate-column',
  DuplicateDashboard = 'duplicate-dashboard',
  AtImport = 'at-import',
  MetaSync = 'meta-sync',
  MetaDiff = 'meta-diff',
  SourceCreate = 'source-create',
  SourceDelete = 'source-delete',
  UpdateWsStat = 'update-ws-stats',
  HealthCheck = 'health-check',
  HandleWebhook = 'handle-webhook',
  RetryWebhook = 'retry-webhook',
  CleanUp = 'clean-up',
  DataExport = 'data-export',
  InterfaceDataExport = 'interface-data-export',
  DataExportCleanUp = 'data-export-clean-up',
  ThumbnailGenerator = 'thumbnail-generator',
  AttachmentCleanUp = 'attachment-clean-up',
  InitMigrationJobs = 'init-migration-jobs',
  UseWorker = 'use-worker',
  CreateSnapshot = 'create-snapshot',
  RestoreSnapshot = 'restore-snapshot',
  SnapshotSchedule = 'snapshot-schedule',
  ListenImport = 'listen-import',
  RemoteBasePull = 'remote-base-pull',
  SyncModuleSyncData = 'sync-module-sync-data',
  SyncModuleMigrateSync = 'sync-module-migrate-sync',
  SyncModuleRefreshData = 'sync-module-refresh-data',
  SyncModuleSchedule = 'sync-module-schedule',
  TableSyncRun = 'table-sync-run',
  UpdateUsageStats = 'update-usage-stats',
  CloudDbMigrate = 'cloud-db-migrate',
  CloudDbMoveBack = 'cloud-db-moveback',
  CloudDbMoveBackWatchdog = 'cloud-db-moveback-watchdog',
  AttachmentUrlUpload = 'attachment-url-upload',
  ExecuteAction = 'execute-action',
  ReseatSubscription = 'reseat-subscription',
  SeatModelPlan = 'seat-model-plan',
  SeatModelApply = 'seat-model-apply',
  SeatModelNotify = 'seat-model-notify',
  SeatModelSwitchWatch = 'seat-model-switch-watch',
  SeatReserveReconcile = 'seat-reserve-reconcile',
  ExecuteWorkflow = 'execute-workflow',
  WorkflowCronSchedule = 'workflow-cron-schedule',
  WorkflowResumeSchedule = 'workflow-resume-schedule',
  WorkflowExecutionRecovery = 'workflow-execution-recovery',
  ResumeWorkflow = 'resume-workflow',
  TestWorkflowNode = 'test-workflow-node',
  HeartbeatWorkflow = 'heartbeat-workflow',
  PollWorkflow = 'poll-workflow',
  WorkflowErrorNotification = 'workflow-error-notification',
  HookErrorNotification = 'hook-error-notification',
  WorkflowDraftReminder = 'workflow-draft-reminder',
  ChatMessage = 'chat-message',
  AgentCronSchedule = 'agent-cron-schedule',
  ChatApproval = 'chat-approval',
  AppBuildTurn = 'app-build-turn',
  NotionScan = 'notion-scan',
  NotionImport = 'notion-import',
  BaseTrashCleanUp = 'base-trash-clean-up',
  DataImport = 'data-import',
  EnvironmentPromote = 'environment-promote',
  EnvironmentClose = 'environment-close',
  EnvironmentDataSync = 'environment-data-sync',
  ManagedAppUpdate = 'managed-app-update',
  MailDispatch = 'mail-dispatch',
  MailOutboxRecovery = 'mail-outbox-recovery',
  AutomationEmailCleanup = 'automation-email-cleanup',
  AbuseLabelSweep = 'abuse-label-sweep',
  MailScanner = 'mail-scanner',
  OperationCleanup = 'operation-cleanup',
  CreditReaper = 'credit-reaper',
  CreditMeteringAudit = 'credit-metering-audit',
  AppRuntimePoolRefill = 'app-runtime-pool-refill',
  HqRoadmapNotify = 'hq-roadmap-notify',
  HqRoadmapImpactRefresh = 'hq-roadmap-impact-refresh',
  FactoryMachineImageDelete = 'factory-machine-image-delete',
  SearchIndexBuild = 'search-index-build',
  SearchIndexFlush = 'search-index-flush',
  SearchIndexFieldSync = 'search-index-field-sync',
  SearchIndexReconcile = 'search-index-reconcile',
  SamlMetadataRefresh = 'saml-metadata-refresh',
  NotionImportCleanUp = 'notion-import-clean-up',
}

// hourly; the processor deletes exports once their signed links (3h) have expired
export const DATA_EXPORT_CLEAN_UP_CRON = '25 * * * *';

// daily, off the hour (EE)
export const SAML_METADATA_REFRESH_CRON = '23 3 * * *';

// hourly, without Redis only (EE)
export const NOTION_IMPORT_CLEAN_UP_CRON = '37 * * * *';

export const SKIP_STORING_JOB_META = [
  JobTypes.HealthCheck,
  JobTypes.DataExportCleanUp,
  JobTypes.ThumbnailGenerator,
  JobTypes.UseWorker,
  JobTypes.HandleWebhook,
  JobTypes.RetryWebhook,
  JobTypes.ExecuteWorkflow,
  JobTypes.InitMigrationJobs,
  JobTypes.UpdateWsStat,
  JobTypes.UpdateUsageStats,
  JobTypes.SyncModuleSchedule,
  JobTypes.SnapshotSchedule,
  JobTypes.ReseatSubscription,
  JobTypes.SeatModelPlan,
  JobTypes.SeatModelApply,
  JobTypes.SeatModelNotify,
  JobTypes.SeatModelSwitchWatch,
  JobTypes.SeatReserveReconcile,
  JobTypes.WorkflowCronSchedule,
  JobTypes.WorkflowResumeSchedule,
  JobTypes.WorkflowExecutionRecovery,
  JobTypes.BaseTrashCleanUp,
  JobTypes.OperationCleanup,
  JobTypes.CreditReaper,
  JobTypes.SamlMetadataRefresh,
  JobTypes.NotionImportCleanUp,
  JobTypes.AppRuntimePoolRefill,
  JobTypes.ResumeWorkflow,
  JobTypes.HeartbeatWorkflow,
  JobTypes.PollWorkflow,
  JobTypes.WorkflowErrorNotification,
  JobTypes.HookErrorNotification,
  JobTypes.WorkflowDraftReminder,
  JobTypes.ChatMessage,
  JobTypes.AgentCronSchedule,
  JobTypes.ChatApproval,
  JobTypes.AppBuildTurn,
  JobTypes.MailDispatch,
  JobTypes.MailOutboxRecovery,
  JobTypes.AutomationEmailCleanup,
  JobTypes.AbuseLabelSweep,
  JobTypes.MailScanner,
  JobTypes.TableSyncRun,
  JobTypes.HqRoadmapNotify,
  JobTypes.HqRoadmapImpactRefresh,
  JobTypes.FactoryMachineImageDelete,
  JobTypes.CloudDbMoveBackWatchdog,
  JobTypes.SearchIndexBuild,
  JobTypes.SearchIndexFlush,
  JobTypes.SearchIndexFieldSync,
  JobTypes.SearchIndexReconcile,
];

// No client is handed these job ids, so nothing polls them on /jobs/listen.
export const UNPOLLED_JOB_TYPES: ReadonlySet<string> = new Set([
  JobTypes.HealthCheck,
  JobTypes.ThumbnailGenerator,
  JobTypes.HandleWebhook,
  JobTypes.RetryWebhook,
  JobTypes.HookErrorNotification,
  JobTypes.UpdateWsStat,
  JobTypes.UpdateUsageStats,
  JobTypes.CloudDbMoveBackWatchdog,
  JobTypes.SearchIndexBuild,
  JobTypes.SearchIndexFlush,
  JobTypes.SearchIndexFieldSync,
  JobTypes.SearchIndexReconcile,
]);

export enum JobStatus {
  COMPLETED = 'completed',
  WAITING = 'waiting',
  ACTIVE = 'active',
  DELAYED = 'delayed',
  FAILED = 'failed',
  PAUSED = 'paused',
  REFRESH = 'refresh',
  REQUEUED = 'requeued',
}

export enum JobEvents {
  STATUS = 'job.status',
  LOG = 'job.log',
}

export const JobVersions: {
  [key in JobTypes]?: number;
} = {
  [JobTypes.InitMigrationJobs]: 2,
  [JobTypes.ChatMessage]: 2,
  [JobTypes.ChatApproval]: 2,
  [JobTypes.ExecuteWorkflow]: 2,
  [JobTypes.ResumeWorkflow]: 2,
};

export const JOB_REQUEUED = 'job.requeued';

// Requeues exist for transient mismatches between primary and worker during
// rolling deploys (new job type, renamed fn, version skew) and for local
// concurrency back-pressure. Both want to wait patiently for the system to
// settle. Exponential backoff (5s, 10s, 20s, 40s, capped at 60s) catches
// fast-resolving blips quickly and settles into a steady 60s tail.
// 60 attempts × max 60s ≈ 57 min total budget before the job is dropped.
export const JOB_REQUEUE_LIMIT = 60;
export const JOB_REQUEUE_BASE_DELAY_MS = 5_000;
export const JOB_REQUEUE_MAX_DELAY_MS = 60_000;

/** What a job's processor can implement to hear that its job is not running. */
export interface JobRequeueListener {
  /** It waits for a free place. False when nobody needs it any more. */
  onJobRequeued?(data: JobData): Promise<boolean | void>;
  /** It ran out of tries, and never starts. */
  onJobDropped?(data: JobData): Promise<void>;
}

/** Hold their place for minutes, mostly waiting for another service. */
export const LONG_WAITING_JOBS: string[] = [
  JobTypes.NotionScan,
  JobTypes.NotionImport,
];

export function jobRequeueDelay(attempt: number): number {
  const exp = JOB_REQUEUE_BASE_DELAY_MS * 2 ** Math.max(0, attempt - 1);
  return Math.min(exp, JOB_REQUEUE_MAX_DELAY_MS);
}

export function parseWorkerConcurrency(
  value: string | undefined,
  fallback = 10,
): number {
  const parsed = parseInt(value ?? '', 10);
  return Math.max(1, Number.isFinite(parsed) ? parsed : fallback);
}

export const InstanceTypes = {
  PRIMARY: `${process.env.NC_ENV ?? 'default'}-primary`,
  WORKER: `${process.env.NC_ENV ?? 'default'}-worker`,
};

export enum InstanceCommands {
  RESUME_LOCAL = 'resumeLocal',
  PAUSE_LOCAL = 'pauseLocal',
  ASSIGN_WORKER_GROUP = 'assignWorkerGroup',
  STOP_OTHER_WORKER_GROUPS = 'stopOtherWorkerGroups',
  ABORT_CHAT_STREAM = 'abortChatStream',
  ABORT_CHAT_STREAM_ACK = 'abortChatStreamAck',
  CONTROL_WORKFLOW_EXECUTION = 'controlWorkflowExecution',
}

export interface JobData {
  // meta info
  jobName: string;
  _jobAttempt?: number;
  /** Times it found no free place. Those are not held against it. */
  _jobWaits?: number;
  _jobVersion?: number;
  // context
  context: NcContext;
  user: Partial<UserType>;
  // W3C traceparent of the request that queued the job (NC_TRACE)
  ncTraceParent?: string;
}

export interface SearchIndexBuildJobData extends JobData {
  modelId: string;
  /** Asked for by a user: with every slot taken, it waits for one. */
  explicit?: boolean;
  /** A wait for a slot: skipped once the index has been built elsewhere. */
  retry?: boolean;
  /**
   * The backfill's in-flight slot this build holds, released where it ends.
   * Unset on a build no backfill queued.
   */
  inFlight?: { index: number; holder: string };
}

/** Rows a flush re-indexes in place of the table's marks. */
export type SearchIndexFlushRows =
  | { ids: Array<string | number> }
  | { since: string }
  | { all: true };

export interface SearchIndexFlushJobData extends JobData {
  modelId: string;
  /** The job's id, as added. */
  key: string;
  /** Unset: the table's marks. */
  rows?: SearchIndexFlushRows;
  /** Walk the rows to the indexes that read them. */
  propagate?: boolean;
  /** The table was marked stale for these rows: cleared once indexed. */
  stale?: boolean;
  /** Failed runs so far. */
  attempt?: number;
}

export interface SearchIndexFieldSyncJobData extends JobData {
  modelId: string;
  key: string;
}

export interface AtImportJobData extends JobData {
  syncId: string;
  baseId: string;
  sourceId: string;
  baseName: string;
  authToken: string;
  baseURL: string;
  clientIp: string;
  options?: {
    syncViews?: boolean;
    syncAttachment?: boolean;
    syncLookup?: boolean;
    syncRollup?: boolean;
    syncUsers?: boolean;
    syncData?: boolean;
    syncFormula?: boolean;
  };
  user: any;
}

export interface DuplicateBaseJobData extends JobData {
  sourceId: string;
  dupWorkspaceId: string;
  dupProjectId: string;
  req: NcRequest;
  options: {
    excludeData?: boolean;
    excludeViews?: boolean;
    excludeHooks?: boolean;
    excludeComments?: boolean;
    excludeUsers?: boolean;
    excludeScripts?: boolean;
    excludeDashboards?: boolean;
    excludeInterfaces?: boolean;
    excludeWorkflows?: boolean;
    excludeDocuments?: boolean;
    excludePersonalViews?: boolean;
    excludePermissions?: boolean;
    excludeRls?: boolean;
  };
}

export interface DuplicateSharedBaseRemoteJobData extends JobData {
  // the freshly-created (empty) destination base to import the template into
  baseId: string;
  // origin of the host instance that owns the shared base (e.g. https://app.nocodb.com)
  sourceUrl: string;
  // the public shared-base uuid on the host
  sharedBaseUuid: string;
  // the caller named the base, so the template's own title must not replace it
  keepTitle?: boolean;
  // request the richer template payload (documents/dashboards/workflows/interfaces)
  full?: boolean;
  req: NcRequest;
  options?: {
    excludeData?: boolean;
    excludeViews?: boolean;
  };
}

export interface RemoteBasePullJobData extends JobData {
  // the base to import into; with `newBase`, one is created instead
  baseId: string;
  newBase?: boolean;
  // the source instance, and the secret of its one-time migration link
  sourceUrl: string;
  secret: string;
  req: NcRequest;
}

export interface DuplicateModelJobData extends JobData {
  sourceId: string;
  targetSourceId: string;
  modelId: string;
  title: string;
  req: NcRequest;
  options: {
    excludeData?: boolean;
    excludeViews?: boolean;
    excludeHooks?: boolean;
    excludeComments?: boolean;
    targetBaseId?: string;
    targetWorkspaceId?: string;
  };
}

export interface DuplicateColumnJobData extends JobData {
  sourceId: string;
  columnId: string;
  extra: Record<string, any>; // extra data
  req: NcRequest;
  options: {
    excludeData?: boolean;
  };
}

export interface DuplicateDashboardJobData extends JobData {
  dashboardId: string;
  req: NcRequest;
  options: never;
}

export interface EnvironmentPromoteJobData extends JobData {
  laneBaseId: string;
  baseId: string;
  baseEnvironmentId: string;
  req: NcRequest;
  selectedChangelogIds?: string[];
}

export interface EnvironmentDataSyncJobData extends JobData {
  context: NcContext;
  baseEnvironmentId: string;
  laneBaseId: string;
  baseId: string;
  req: NcRequest;
}

export interface EnvironmentCloseJobData extends JobData {
  context: NcContext;
  baseEnvironmentId: string;
  laneBaseId: string;
  baseId: string;
  req: NcRequest;
  // Set by environmentRefresh: reopen the same (base, environment) once the
  // close has torn the instance down.
  reopen?: {
    environmentId: string;
    dataMode: 'full' | 'empty';
    windowDays?: number;
    // Carried so a refresh of the store lane comes back AS the store lane;
    // without it the reopened lane loses the mark and the listed app is left
    // publishing from a copy nothing recognises.
    storeLane?: boolean;
  };
}

export interface ManagedAppUpdateJobData extends JobData {
  managedAppId: string;
  managedAppTitle: string;
  masterBaseId: string;
  masterWorkspaceId: string;
  newVersionId: string;
  newVersion: string;
  req: NcRequest;
}

export interface HandleWebhookJobData extends JobData {
  hookId: string;
  modelId: string;
  viewId: string;
  hookName: string;
  ncSiteUrl: string;
  prevData;
  newData;
}

// A separate job type so a worker that predates retries requeues it instead
// of running it as a first delivery.
export interface RetryWebhookJobData extends JobData {
  hookId: string;
  ncSiteUrl?: string;
  retry: WebhookRetryState;
}

// A redelivery resends the exact request of the first attempt.
export interface WebhookRetryState {
  attempt: number;
  request: {
    url: string;
    method: string;
    params?: Record<string, any>;
    headers?: Record<string, any>;
    data?: any;
  };
  // getWebhookDeliveryConfigHash() of the hook at the first attempt
  configHash: string;
  log: {
    event?: string;
    operation?: string;
    triggered_by?: string;
    conditions?: string;
  };
}

export type WebhookAddJob = (
  name: string,
  data: any,
  options?: { delay?: number },
) => Promise<unknown>;

export interface DataExportJobData extends JobData {
  options?: {
    delimiter?: string;
    extension_id?: string;
    encoding?: SupportedExportCharset;
    // if true and encoding is utf-8, it'll add \ufeff (utf8 byte order mark) at start of the file
    // false by default, only use when triggered from controller
    includeByteOrderMark?: boolean;
    filenameTimeZone?: string;
    filterArrJson?: string;
    sortArrJson?: string;
    // The view URL's `?where=`, so the export matches the rows on screen.
    where?: string;
    // Set on the anonymous public export route to restrict the ICS description
    // to view-visible columns.
    isPublicExport?: boolean;
    // Excel only: stop after this many data rows.
    maxRows?: number;
  };
  modelId: string;
  viewId: string;
  exportAs: 'csv' | 'json' | 'excel' | 'ics';
  ncSiteUrl: string;
  locale?: string;
  req?: Pick<NcRequest, 'user' | 'clientIp'>;
  // GlobalGuard sets isPublicBase on a shared-base visitor, who has no id.
  user: Partial<NcRequest['user']> & { isPublicBase?: boolean };
}

export interface InterfaceDataExportJobData extends JobData {
  options?: {
    filenameTimeZone?: string;
  };
  scope: {
    modelId: string;
    exportColumnIds: string[];
    customConditions: Filter[];
    sortArrJson?: string;
  };
  pageTitle: string;
  ncSiteUrl: string;
  locale?: string;
}

export interface ThumbnailGeneratorJobData extends JobData {
  attachments: AttachmentResType[];
  scope?: PublicAttachmentScope;
}

export interface CreateSnapshotJobData extends JobData {
  sourceId: string;
  snapshotBaseId: string;
  req: NcRequest;
  snapshot: SnapshotType;
}

export interface ConsolidateBasesOptions {
  /**
   * Physical table names can collide across sources; meta ids cannot. `fail`
   * refuses and lists them, `prefix` renames the losing side. Never silent.
   */
  onTableNameCollision?: 'fail' | 'prefix';
  excludeData?: boolean;
}

export interface RestoreSnapshotJobData extends JobData {
  sourceId: string;
  targetBaseId: string;
  targetContext: {
    workspace_id: string;
    base_id: string;
  };
  snapshot: SnapshotType;
  req: NcRequest;
}

export interface SyncDataSyncModuleJobData extends JobData {
  syncConfigId: string;
  targetTables?: string[];
  trigger: SyncTrigger;
  bulk?: boolean;
  /** Force a full fetch this run regardless of the config's sync_type —
   *  set after a config update so added tables/columns backfill. */
  fullResync?: boolean;
  req: NcRequest;
}

export type TableSyncJobMode = 'full-create' | 'full-resync' | 'incremental';

export interface TableSyncJobData extends JobData {
  syncId: string;
  mode?: TableSyncJobMode;
  affectedIdsBySource?: Record<string, string[]>;
  req: NcRequest;
}

export type AttachmentUrlUploadJobData = AttachmentUrlUploadParam & JobData;

export interface ExecuteActionJobData extends JobData {
  req: NcRequest;
  records?: any[];
  hookPayload?: any;
  modelId?: string;
  viewId?: string;
  scriptId: string;
  /** The Script button field this run was started from, if any. */
  buttonId?: string;
}

export interface ReseatSubscriptionJobData extends JobData {
  workspaceOrOrgId: string;
  initiator?: string;
  timestamp: number;
}

export interface ExecuteWorkflowJobData extends JobData {
  workflowId: string;
  triggerNodeId?: string; // Optional: specific trigger node to start from
  triggerInputs: any; // Data passed to the trigger node
  executionId?: string;
  /** A webhook caller is waiting on this key for the run's reply. */
  responseKey?: string;
}

export interface ResumeWorkflowJobData extends JobData {
  executionId: string; // Workflow execution to resume
}

export interface TestWorkflowNodeJobData extends JobData {
  workflowId: string;
  nodeId: string;
  testTriggerData?: any;
  testMode?: string; // Force specific test mode: SAMPLE_DATA, LISTEN_WEBHOOK, TRIGGER_EVENT
  /** 'validate' checks the node without running it; 'run' really runs it. */
  mode?: 'validate' | 'run';
  timeoutMs?: number;
  req?: NcRequest;
}

export interface HeartbeatWorkflowJobData extends JobData {
  workflowId: string;
}

export interface PollWorkflowJobData extends JobData {
  workflowId: string;
  triggerNodeId: string;
  activationState: Record<string, any>;
}

export interface ChatMessageJobData extends JobData {
  sessionId: string;
  /** Set when the session belongs to an agent — the turn runs as that agent. */
  agentId?: string;
  /**
   * Set when the session is an App Factory session — the turn runs against a
   * repository checkout rather than a base. Mutually exclusive with `agentId`.
   */
  factory?: boolean;
  /** A trigger started this turn: nobody to stream to, so frames go to the base room. */
  triggered?: boolean;
  firstUserMessage?: string;
  approvals?: Record<string, 'approved' | 'denied'>;
  /** User's current UI navigation context (active table/view/dashboard/document). */
  uiContext?: ChatUIContext;
  /** Identifies this turn on streamed events and in the stream journal (the triggering user message id). */
  turnId?: string;
  /** Entities the user @-mentioned in this message. Resolved server-side by id. */
  mentions?: ChatMentionRef[];
}

export interface ChatApprovalJobData extends JobData {
  sessionId: string;
  agentId?: string;
  triggered?: boolean;
  messageId: string;
  /**
   * How the user resolved each paused tool call. A bare 'approved'/'denied' for
   * simple approval gates; the object form carries structured `input` merged into
   * the tool's args on resume (input tools like import_file). Generic so every
   * approval/input feature reuses one resume path.
   */
  decisions: Record<
    string,
    | 'approved'
    | 'denied'
    | { decision: 'approved' | 'denied'; input?: Record<string, any> }
  >;
  /** User's current UI navigation context (active table/view/dashboard/document). */
  uiContext?: ChatUIContext;
}

/** An App Builder turn started over MCP. */
export interface AppBuildTurnJobData extends JobData {
  sessionId: string;
  appId: string;
  message: string;
  /** The user message this turn answers; also its journal's source turn id. */
  messageId: string;
}

export interface MailDispatchJobData extends JobData {
  mailSendId: string;
}

export interface HqRoadmapNotifyJobData extends JobData {
  event: AppEvents;
  itemId: string;
  actorId: string | null;
  commentId?: string;
  from?: RoadmapStatus;
  to?: RoadmapStatus;
  publicFrom?: RoadmapPublicStatus;
  publicTo?: RoadmapPublicStatus;
  assigneeId?: string;
  targetId?: string;
  notifyVoters?: boolean;
}

/** Without an itemId, the nightly run recomputes every item with votes. */
export interface HqRoadmapImpactRefreshJobData extends JobData {
  itemId?: string;
}

/** A deleted machine's provider image, removed once nothing can still use it. */
export interface FactoryMachineImageDeleteJobData extends JobData {
  machineId: string;
  imageId: string;
  /** What the provider must hold the image under for it to be deleted. */
  name: string;
  deferrals?: number;
}

export interface DataImportJobData extends JobData {
  // base_roles gates creating tables/fields in run()
  user: Partial<UserType> & {
    base_roles?: string | Record<string, boolean> | null;
  };
  baseId: string;
  sourceId: string;
  importType: FileImportType;
  attachment: AttachmentReqType;
  sheets: FileImportSheet[];
  parserConfig: FileImportParserConfig;
  options: FileImportOptions;
  req: NcRequest;
  /** Set by an interface page import: only these columns are written (no links, no new fields). */
  scope?: { allowedColumnIds: string[] };
}

export interface NotionScanJobData extends JobData {
  importId: string;
  attempt: string;
}

export type NotionImportJobData = NotionScanJobData;
