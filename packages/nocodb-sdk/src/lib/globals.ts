import { ColumnType, FilterType } from './Api';
import {
  InterfaceRoles,
  OrgUserRoles,
  ProjectRoles,
  WorkspaceUserRoles,
} from './enums';
import { OnPremPlanTitles, PlanTitles } from './payment';

export const enumColors = {
  light: [
    '#cfdffe',
    '#d0f1fd',
    '#c2f5e8',
    '#ffdaf6',
    '#ffdce5',
    '#fee2d5',
    '#ffeab6',
    '#d1f7c4',
    '#ede2fe',
    '#eeeeee',
  ],
  dark: [
    '#2d7ff999',
    '#18bfff99',
    '#20d9d299',
    '#ff08c299',
    '#f82b6099',
    '#ff6f2c99',
    '#fcb40099',
    '#20c93399',
    '#8b46ff99',
    '#666',
  ],
  get: (theme: 'light' | 'dark', index: number) => {
    index = Math.abs(index) % enumColors[theme].length;
    return enumColors[theme][index];
  },
};

/** Table meta key: new fields start hidden in every view except the one they were created from. */
export const TABLE_META_HIDE_NEW_FIELDS = 'hide_new_fields';

export enum ViewTypes {
  FORM = 1,
  GALLERY = 2,
  GRID = 3,
  KANBAN = 4,
  MAP = 5,
  CALENDAR = 6,
  LIST = 7,
  TIMELINE = 8,
  GANTT = 9,
}

export const viewTypeAlias: Record<ViewTypes, string> = {
  [ViewTypes.FORM]: 'form',
  [ViewTypes.GALLERY]: 'gallery',
  [ViewTypes.GRID]: 'grid',
  [ViewTypes.KANBAN]: 'kanban',
  [ViewTypes.MAP]: 'map',
  [ViewTypes.CALENDAR]: 'calendar',
  [ViewTypes.LIST]: 'list',
  [ViewTypes.TIMELINE]: 'timeline',
  [ViewTypes.GANTT]: 'gantt',
};

export const viewTypeToStringMap: Record<ViewTypes, string> = {
  ...viewTypeAlias,
};

// Generate reverse mapping from the original viewTypeAlias
export const stringToViewTypeMap: Record<string, ViewTypes> = Object.entries(
  viewTypeAlias
).reduce((acc, [key, value]) => {
  acc[value] = Number(key);
  return acc;
}, {});

export const VIEW_GRID_DEFAULT_WIDTH = 200;

/** Maximum number of group-by levels on a view. */
export const GROUP_BY_MAX_LEVELS = 5;

export enum ProjectTypes {
  DATABASE = 'database',
  DOCUMENTATION = 'documentation',
  COWRITER = 'cowriter',
  DASHBOARD = 'dashboard',
}

export enum RelationTypes {
  HAS_MANY = 'hm',
  BELONGS_TO = 'bt',
  MANY_TO_MANY = 'mm',
  ONE_TO_ONE = 'oo',
  ONE_TO_MANY = 'om',
  MANY_TO_ONE = 'mo',
}

export enum LinksVersion {
  V1 = 1,
  V2 = 2,
}

export const ExpandedFormMode = {
  FIELD: 'field',
  ATTACHMENT: 'attachment',
  DISCUSSION: 'discussion',
} as const;

export type ExpandedFormModeType =
  (typeof ExpandedFormMode)[keyof typeof ExpandedFormMode];

export enum ExportTypes {
  EXCEL = 'excel',
  CSV = 'csv',
  JSON = 'json',
  ICS = 'ics',
}

export enum PluginCategory {
  STORAGE = 'Storage',
  EMAIL = 'Email',
}

export enum ModelTypes {
  TABLE = 'table',
  VIEW = 'view',
  DASHBOARD = 'dashboard',
  DOCUMENT = 'document',
}

export enum AutomationTypes {
  SCRIPT = 'script',
  WORKFLOW = 'workflow',
}

export enum ProjectStatus {
  JOB = 'job',
}

export enum TiptapNodesTypes {
  doc = 'doc',
  sec = 'sec',
  paragraph = 'paragraph',
  text = 'text',
  heading = 'heading',
  bullet = 'bullet',
  ordered = 'ordered',
  task = 'task',
  quote = 'quote',
  divider = 'divider',
  codeBlock = 'codeBlock',
  image = 'image',
  callout = 'callout',
  tipCallout = 'tipCallout',
  table = 'table',
  tableRow = 'tableRow',
  tableCell = 'tableCell',
  embed = 'embed',
  collapsable = 'collapsable',
  collapsableContent = 'collapsable_content',
  collapsableHeader = 'collapsable_header',
  column = 'column',
  columnContent = 'columnContent',
  linkToPage = 'linkToPage',
  attachment = 'attachment',
}

export enum TiptapMarksTypes {
  strike = 'strike',
  bold = 'bold',
  italic = 'italic',
  link = 'link',
  code = 'code',
  underline = 'underline',
}

export enum NcDataErrorCodes {
  NC_ERR_MM_MODEL_NOT_FOUND = 'NC_ERR_MM_MODEL_NOT_FOUND',
}

/**
 * Coarse buckets for SSO sign-in failures, surfaced to the browser as
 * `/sso?error=<code>`. Deliberately coarse — the precise reason stays in the
 * server log, since the redirect endpoint is unauthenticated.
 */
export enum SsoFailureCode {
  SSO_STATE_INVALID = 'SSO_STATE_INVALID',
  SSO_TOKEN_INVALID = 'SSO_TOKEN_INVALID',
  SSO_PROVIDER_ERROR = 'SSO_PROVIDER_ERROR',
  SSO_ACCOUNT_NOT_ALLOWED = 'SSO_ACCOUNT_NOT_ALLOWED',
  SSO_ACCOUNT_NOT_INVITED = 'SSO_ACCOUNT_NOT_INVITED',
  SSO_FAILED = 'SSO_FAILED',
}

export const NC_ERROR_SENTINEL = '_____NC_ERROR_____';

export enum NcErrorType {
  ERR_AUTHENTICATION_REQUIRED = 'ERR_AUTHENTICATION_REQUIRED',
  ERR_FORBIDDEN = 'ERR_FORBIDDEN',
  ERR_API_TOKEN_NOT_ALLOWED = 'ERR_API_TOKEN_NOT_ALLOWED',
  ERR_WORKSPACE_NOT_FOUND = 'ERR_WORKSPACE_NOT_FOUND',
  ERR_WORKSPACE_SUSPENDED = 'ERR_WORKSPACE_SUSPENDED',
  ERR_BASE_SUSPENDED = 'ERR_BASE_SUSPENDED',
  ERR_ORG_NOT_FOUND = 'ERR_ORG_NOT_FOUND',
  ERR_BASE_NOT_FOUND = 'ERR_BASE_NOT_FOUND',
  ERR_SOURCE_NOT_FOUND = 'ERR_SOURCE_NOT_FOUND',
  ERR_TABLE_NOT_FOUND = 'ERR_TABLE_NOT_FOUND',
  ERR_VIEW_NOT_FOUND = 'ERR_VIEW_NOT_FOUND',
  ERR_FIELD_NOT_FOUND = 'ERR_FIELD_NOT_FOUND',
  ERR_FILTER_NOT_FOUND = 'ERR_FILTER_NOT_FOUND',
  ERR_RECORD_NOT_FOUND = 'ERR_RECORD_NOT_FOUND',
  ERR_TABLE_TRASH_NOT_SUPPORTED = 'ERR_TABLE_TRASH_NOT_SUPPORTED',
  ERR_RECORD_RESTORE_CONFLICT = 'ERR_RECORD_RESTORE_CONFLICT',
  ERR_RECORD_CONFLICT = 'ERR_RECORD_CONFLICT',
  ERR_IDEMPOTENCY_KEY_IN_USE = 'ERR_IDEMPOTENCY_KEY_IN_USE',
  ERR_IDEMPOTENCY_KEY_OUTCOME_UNKNOWN = 'ERR_IDEMPOTENCY_KEY_OUTCOME_UNKNOWN',
  ERR_IDEMPOTENCY_KEY_MISMATCH = 'ERR_IDEMPOTENCY_KEY_MISMATCH',
  ERR_RECORD_NOT_TRASHED = 'ERR_RECORD_NOT_TRASHED',
  ERR_TRASH_BATCH_LIMIT_EXCEEDED = 'ERR_TRASH_BATCH_LIMIT_EXCEEDED',
  ERR_GENERIC_NOT_FOUND = 'ERR_GENERIC_NOT_FOUND',
  ERR_HOOK_NOT_FOUND = 'ERR_HOOK_NOT_FOUND',
  ERR_REQUIRED_FIELD_MISSING = 'ERR_REQUIRED_FIELD_MISSING',
  ERR_DUPLICATE_RECORD = 'ERR_DUPLICATE_RECORD',
  ERR_USER_NOT_FOUND = 'ERR_USER_NOT_FOUND',
  ERR_TEAM_NOT_FOUND = 'ERR_TEAM_NOT_FOUND',
  ERR_INVALID_OFFSET_VALUE = 'ERR_INVALID_OFFSET_VALUE',
  ERR_INVALID_PAGE_VALUE = 'ERR_INVALID_PAGE_VALUE',
  ERR_INVALID_LIMIT_VALUE = 'ERR_INVALID_LIMIT_VALUE',
  ERR_INVALID_FILTER = 'ERR_INVALID_FILTER',
  ERR_INVALID_SHARED_VIEW_PASSWORD = 'ERR_INVALID_SHARED_VIEW_PASSWORD',
  ERR_INVALID_ATTACHMENT_JSON = 'ERR_INVALID_ATTACHMENT_JSON',
  ERR_NOT_IMPLEMENTED = 'ERR_NOT_IMPLEMENTED',
  ERR_INTERNAL_SERVER = 'ERR_INTERNAL_SERVER',
  ERR_DATABASE_OP_FAILED = 'ERR_DATABASE_OP_FAILED',
  ERR_UNKNOWN = 'ERR_UNKNOWN',
  ERR_INVALID_JSON = 'ERR_INVALID_JSON',
  ERR_INVALID_PK_VALUE = 'ERR_INVALID_PK_VALUE',
  ERR_COLUMN_ASSOCIATED_WITH_LINK = 'ERR_COLUMN_ASSOCIATED_WITH_LINK',
  ERR_TABLE_ASSOCIATED_WITH_LINK = 'ERR_TABLE_ASSOCIATED_WITH_LINK',
  ERR_INTEGRATION_NOT_FOUND = 'ERR_INTEGRATION_NOT_FOUND',
  ERR_INTEGRATION_LINKED_WITH_BASES = 'ERR_INTEGRATION_LINKED_WITH_BASES',
  ERR_ENVIRONMENT_NOT_FOUND = 'ERR_ENVIRONMENT_NOT_FOUND',
  ERR_INTEGRATION_USER_CREDENTIAL_REQUIRED = 'ERR_INTEGRATION_USER_CREDENTIAL_REQUIRED',
  ERR_INTEGRATION_PER_USER_NOT_ALLOWED = 'ERR_INTEGRATION_PER_USER_NOT_ALLOWED',
  // Connection credentials are no longer usable — only the user can fix it (reconnect).
  ERR_INTEGRATION_AUTH_FAILED = 'ERR_INTEGRATION_AUTH_FAILED',
  // Upstream call failed for a reason retrying may fix (rate limit, network, unknown).
  ERR_INTEGRATION_REQUEST_FAILED = 'ERR_INTEGRATION_REQUEST_FAILED',
  ERR_FORMULA = 'ERR_FORMULA',
  ERR_CIRCULAR_REF_IN_FORMULA = 'ERR_CIRCULAR_REF_IN_FORMULA',
  ERR_PERMISSION_DENIED = 'ERR_PERMISSION_DENIED',
  ERR_INVALID_ATTACHMENT_UPLOAD_SCOPE = 'ERR_INVALID_ATTACHMENT_UPLOAD_SCOPE',
  ERR_CANNOT_CALCULATE_INTERMEDIATE_ORDER = 'ERR_CANNOT_CALCULATE_INTERMEDIATE_ORDER',
  ERR_REORDER_FAILED = 'ERR_REORDER_FAILED',
  ERR_PLAN_LIMIT_EXCEEDED = 'ERR_PLAN_LIMIT_EXCEEDED',
  ERR_FEATURE_NOT_SUPPORTED = 'ERR_FEATURE_NOT_SUPPORTED',
  ERR_SSO_LOGIN_REQUIRED = 'ERR_SSO_LOGIN_REQUIRED',
  ERR_SSO_GENERATED_TOKEN_REQUIRED = 'ERR_SSO_GENERATED_TOKEN_REQUIRED',
  ERR_MFA_SETUP_REQUIRED = 'ERR_MFA_SETUP_REQUIRED',
  ERR_CLIENT_UPGRADE_REQUIRED = 'ERR_CLIENT_UPGRADE_REQUIRED',
  ERR_SESSION_SUPERSEDED = 'ERR_SESSION_SUPERSEDED',
  ERR_MAX_PAYLOAD_LIMIT_EXCEEDED = 'ERR_MAX_PAYLOAD_LIMIT_EXCEEDED',
  ERR_INVALID_VALUE_FOR_FIELD = 'ERR_INVALID_VALUE_FOR_FIELD',
  ERR_MAX_WORKSPACE_LIMIT_REACHED = 'ERR_MAX_WORKSPACE_LIMIT_REACHED',
  ERR_BASE_COLLABORATION = 'ERR_BASE_COLLABORATION',
  ERR_ORG_USER = 'ERR_ORG_USER',
  ERR_SYNC_TABLE_OPERATION_PROHIBITED = 'ERR_SYNC_TABLE_OPERATION_PROHIBITED',
  ERR_SYNC_CONFIG_NOT_FOUND = 'ERR_SYNC_CONFIG_NOT_FOUND',
  ERR_INVALID_REQUEST_BODY = 'ERR_INVALID_REQUEST_BODY',
  ERR_TRASH_NOT_FOUND = 'ERR_TRASH_NOT_FOUND',
  ERR_COMMENT_NOT_FOUND = 'ERR_COMMENT_NOT_FOUND',
  ERR_PARENT_IN_TRASH = 'ERR_PARENT_IN_TRASH',
  ERR_DASHBOARD_NOT_FOUND = 'ERR_DASHBOARD_NOT_FOUND',
  ERR_INTERFACE_NOT_FOUND = 'ERR_INTERFACE_NOT_FOUND',
  ERR_INTERFACE_PAGE_NOT_FOUND = 'ERR_INTERFACE_PAGE_NOT_FOUND',
  ERR_INTERFACE_PREVIEW_WRITE_BLOCKED = 'ERR_INTERFACE_PREVIEW_WRITE_BLOCKED',
  ERR_APP_NOT_FOUND = 'ERR_APP_NOT_FOUND',
  ERR_APP_VERSION_NOT_FOUND = 'ERR_APP_VERSION_NOT_FOUND',
  ERR_APP_TOKEN_NOT_FOUND = 'ERR_APP_TOKEN_NOT_FOUND',
  ERR_APP_TEAM_NOT_FOUND = 'ERR_APP_TEAM_NOT_FOUND',
  ERR_APP_INTEGRATION_GRANT_NOT_FOUND = 'ERR_APP_INTEGRATION_GRANT_NOT_FOUND',
  ERR_ROUTINE_NOT_FOUND = 'ERR_ROUTINE_NOT_FOUND',
  ERR_MANAGED_APP_NOT_FOUND = 'ERR_MANAGED_APP_NOT_FOUND',
  ERR_MANAGED_APP_VERSION_NOT_FOUND = 'ERR_MANAGED_APP_VERSION_NOT_FOUND',
  ERR_PUBLISHED_MANAGED_APP_VERSION_NOT_FOUND = 'ERR_PUBLISHED_MANAGED_APP_VERSION_NOT_FOUND',
  ERR_MARKETPLACE_PUBLISHER_NOT_FOUND = 'ERR_MARKETPLACE_PUBLISHER_NOT_FOUND',
  ERR_WORKFLOW_NOT_FOUND = 'ERR_WORKFLOW_NOT_FOUND',
  ERR_WORKFLOW_EXECUTION_NOT_FOUND = 'ERR_WORKFLOW_EXECUTION_NOT_FOUND',
  ERR_AGENT_NOT_FOUND = 'ERR_AGENT_NOT_FOUND',
  ERR_AGENT_SESSION_NOT_FOUND = 'ERR_AGENT_SESSION_NOT_FOUND',
  ERR_SKILL_NOT_FOUND = 'ERR_SKILL_NOT_FOUND',
  ERR_MCP_CONNECTOR_NOT_FOUND = 'ERR_MCP_CONNECTOR_NOT_FOUND',
  ERR_MCP_CONNECTION_NOT_FOUND = 'ERR_MCP_CONNECTION_NOT_FOUND',
  ERR_MCP_TOOL_NOT_FOUND = 'ERR_MCP_TOOL_NOT_FOUND',
  ERR_INTEGRATION_ACTION_NOT_FOUND = 'ERR_INTEGRATION_ACTION_NOT_FOUND',
  ERR_SKILL_SOURCE_INVALID = 'ERR_SKILL_SOURCE_INVALID',
  ERR_SKILL_CATALOG_UNAVAILABLE = 'ERR_SKILL_CATALOG_UNAVAILABLE',
  ERR_WIDGET_NOT_FOUND = 'ERR_WIDGET_NOT_FOUND',
  ERR_WIDGET_VALIDATION = 'ERR_WIDGET_VALIDATION',
  ERR_CHAT_SESSION_NOT_FOUND = 'ERR_CHAT_SESSION_NOT_FOUND',
  ERR_CHAT_MESSAGE_NOT_FOUND = 'ERR_CHAT_MESSAGE_NOT_FOUND',
  ERR_CHAT_ARTIFACT_NOT_FOUND = 'ERR_CHAT_ARTIFACT_NOT_FOUND',
  ERR_FACTORY_MACHINE_NOT_FOUND = 'ERR_FACTORY_MACHINE_NOT_FOUND',
  ERR_FACTORY_MACHINE_VERSION_NOT_FOUND = 'ERR_FACTORY_MACHINE_VERSION_NOT_FOUND',
  ERR_VIEW_SECTION_NOT_FOUND = 'ERR_VIEW_SECTION_NOT_FOUND',
  ERR_BASE_SECTION_NOT_FOUND = 'ERR_BASE_SECTION_NOT_FOUND',
  ERR_AUTOMATION_SECTION_NOT_FOUND = 'ERR_AUTOMATION_SECTION_NOT_FOUND',
  ERR_AGENT_SECTION_NOT_FOUND = 'ERR_AGENT_SECTION_NOT_FOUND',
  ERR_SHARED_DASHBOARD_PASSWORD_INVALID = 'ERR_SHARED_DASHBOARD_PASSWORD_INVALID',
  ERR_SHARED_INTERFACE_PAGE_PASSWORD_INVALID = 'ERR_SHARED_INTERFACE_PAGE_PASSWORD_INVALID',
  ERR_DUPLICATE_IN_ALIAS = 'ERR_DUPLICATE_IN_ALIAS',
  ERR_OUT_OF_SYNC = 'ERR_OUT_OF_SYNC',
  ERR_FILTER_VERIFICATION_FAILED = 'ERR_FILTER_VERIFICATION_FAILED',
  ERR_VIEW_COLUMN_NOT_FOUND = 'ERR_VIEW_COLUMN_NOT_FOUND',
  ERR_WEBHOOK_ERROR = 'ERR_WEBHOOK_ERROR',
  ERR_WEBHOOK_URL_INVALID = 'ERR_WEBHOOK_URL_INVALID',
  ERR_BASE_OP_FAILED = 'ERR_BASE_OP_FAILED',
  ERR_TABLE_OP_FAILED = 'ERR_TABLE_OP_FAILED',
  ERR_COLUMN_OP_FAILED = 'ERR_COLUMN_OP_FAILED',
  ERR_DATA_SOURCES_NOT_FOUND = 'ERR_DATA_SOURCES_NOT_FOUND',
  ERR_TEST_PLUGIN_FAILED = 'ERR_TEST_PLUGIN_FAILED',
  ERR_UNSUPPORTED_RELATION = 'ERR_UNSUPPORTED_RELATION',
  ERR_IN_EXTERNAL_DATA_SOURCE = 'ERR_IN_EXTERNAL_DATA_SOURCE',
  ERR_EXTERNAL_DATA_SOURCE_TIMEOUT = 'ERR_EXTERNAL_DATA_SOURCE_TIMEOUT',
  ERR_RELATION_FIELD_NOT_FOUND = 'ERR_RELATION_FIELD_NOT_FOUND',
  ERR_UNSUPPORTED_FILTER_OPERATION = 'ERR_UNSUPPORTED_FILTER_OPERATION',
  ERR_STORAGE_FILE_CREATE = 'ERR_STORAGE_FILE_CREATE',
  ERR_STORAGE_FILE_READ = 'ERR_STORAGE_FILE_READ',
  ERR_STORAGE_FILE_DELETE = 'ERR_STORAGE_FILE_DELETE',
  ERR_STORAGE_FILE_STREAM = 'ERR_STORAGE_FILE_STREAM',
  ERR_PLAN_ALREADY_EXISTS = 'ERR_PLAN_ALREADY_EXISTS',
  ERR_SUBSCRIPTION_ALREADY_EXISTS = 'ERR_SUBSCRIPTION_ALREADY_EXISTS',
  ERR_SUBSCRIPTION_NOT_FOUND = 'ERR_SUBSCRIPTION_NOT_FOUND',
  ERR_PLAN_NOT_AVAILABLE = 'ERR_PLAN_NOT_AVAILABLE',
  ERR_SEAT_COUNT_MISMATCH = 'ERR_SEAT_COUNT_MISMATCH',
  ERR_INVALID_PAYMENT_PAYLOAD = 'ERR_INVALID_PAYMENT_PAYLOAD',
  ERR_STRIPE_CUSTOMER_NOT_FOUND = 'ERR_STRIPE_CUSTOMER_NOT_FOUND',
  ERR_STRIPE_SUBSCRIPTION_NOT_FOUND = 'ERR_STRIPE_SUBSCRIPTION_NOT_FOUND',
  ERR_SUBSCRIPTION_OWNERSHIP_MISMATCH = 'ERR_SUBSCRIPTION_OWNERSHIP_MISMATCH',
  ERR_INTERNAL_CUSTOMER_NOT_SUPPORTED = 'ERR_INTERNAL_CUSTOMER_NOT_SUPPORTED',
  ERR_SUBSCRIPTION_CREATE_FAILED = 'ERR_SUBSCRIPTION_CREATE_FAILED',
  ERR_STRIPE_WEBHOOK_VERIFICATION_FAILED = 'ERR_STRIPE_WEBHOOK_VERIFICATION_FAILED',
  ERR_API_CLIENT_NOT_FOUND = 'ERR_API_CLIENT_NOT_FOUND',
  ERR_EXTENSION_NOT_FOUND = 'ERR_EXTENSION_NOT_FOUND',
  ERR_SCRIPT_NOT_FOUND = 'ERR_SCRIPT_NOT_FOUND',
  ERR_RLS_POLICY_NOT_FOUND = 'ERR_RLS_POLICY_NOT_FOUND',
  ERR_TABLE_SYNC_NOT_FOUND = 'ERR_TABLE_SYNC_NOT_FOUND',
  FIELD_UNIQUE_CONSTRAINT_VIOLATION = 'FIELD_UNIQUE_CONSTRAINT_VIOLATION',
  ERR_METHOD_NOT_ALLOWED = 'ERR_METHOD_NOT_ALLOWED',
  ERR_PAYLOAD_TOO_LARGE = 'ERR_PAYLOAD_TOO_LARGE',

  ERR_INSUFFICIENT_PRIVILEGE = 'ERR_INSUFFICIENT_PRIVILEGE',

  // Workflow Errors
  ERR_WORKFLOW_EMPTY_NODE = 'ERR_WORKFLOW_EMPTY_NODE',
  ERR_WORKFLOW_TRIGGER_NODE_NOT_FOUND = 'ERR_WORKFLOW_TRIGGER_NODE_NOT_FOUND',
  ERR_WORKFLOW_NODE_EXECUTION_FAILED = 'ERR_WORKFLOW_NODE_EXECUTION_FAILED',
  ERR_WORKFLOW_MAX_ITERATIONS_EXCEEDED = 'ERR_WORKFLOW_MAX_ITERATIONS_EXCEEDED',
  ERR_WORKFLOW_NODE_NOT_FOUND = 'ERR_WORKFLOW_NODE_NOT_FOUND',
  ERR_WORKFLOW_WAITING_EXECUTIONS = 'ERR_WORKFLOW_WAITING_EXECUTIONS',
  ERR_WORKFLOW_CHANGE_INVALID = 'ERR_WORKFLOW_CHANGE_INVALID',
  ERR_WORKFLOW_REVISION_CONFLICT = 'ERR_WORKFLOW_REVISION_CONFLICT',
  ERR_WORKFLOW_NOT_READY = 'ERR_WORKFLOW_NOT_READY',
  ERR_WORKFLOW_NOT_PUBLISHED = 'ERR_WORKFLOW_NOT_PUBLISHED',
  ERR_WORKFLOW_DISABLED = 'ERR_WORKFLOW_DISABLED',
  ERR_WORKFLOW_STEP_NOT_READY = 'ERR_WORKFLOW_STEP_NOT_READY',
  ERR_WORKFLOW_ACTIVATION_FAILED = 'ERR_WORKFLOW_ACTIVATION_FAILED',
  ERR_WORKFLOW_MANUAL_RUN_NOT_ALLOWED = 'ERR_WORKFLOW_MANUAL_RUN_NOT_ALLOWED',
  ERR_WORKFLOW_EXECUTION_STATE = 'ERR_WORKFLOW_EXECUTION_STATE',
  ERR_WORKFLOW_NODE_TYPE_NOT_FOUND = 'ERR_WORKFLOW_NODE_TYPE_NOT_FOUND',

  // License Errors
  ERR_LICENSE_REQUIRED = 'ERR_LICENSE_REQUIRED',
  ERR_LICENSE_SUSPENDED = 'ERR_LICENSE_SUSPENDED',

  ERR_SYSTEM_FIELD_NON_MODIFIABLE = 'ERR_SYSTEM_FIELD_NON_MODIFIABLE',

  // System configuration errors
  ERR_SYSTEM_MISCONFIGURED = 'ERR_SYSTEM_MISCONFIGURED',
  ERR_TOO_MANY_REQUESTS = 'ERR_TOO_MANY_REQUESTS',

  // Environment errors
  ERR_ENVIRONMENT_LANE_BLOCKED = 'ERR_ENVIRONMENT_LANE_BLOCKED',
  ERR_ENVIRONMENT_PRODUCTION_LOCKED = 'ERR_ENVIRONMENT_PRODUCTION_LOCKED',

  // Snapshot errors
  ERR_SNAPSHOT_BLOCKED = 'ERR_SNAPSHOT_BLOCKED',

  // Credit system errors
  ERR_CREDITS_EXHAUSTED = 'ERR_CREDITS_EXHAUSTED',
  ERR_CREDIT_PACK_NOT_FOUND = 'ERR_CREDIT_PACK_NOT_FOUND',

  ERR_ABUSE_REPORTING_DISABLED = 'ERR_ABUSE_REPORTING_DISABLED',
}

/**
 * Why EE is inactive when an operation is refused with ERR_LICENSE_REQUIRED.
 * Never a plan tier — it says the license is not active, not that the feature
 * belongs to a higher plan.
 */
export enum LicenseInactiveReason {
  /** No license key configured */
  NONE = 'none',
  EXPIRED = 'expired',
  SUSPENDED = 'suspended',
  /** Heartbeat grace period lapsed — license server unreachable */
  UNREACHABLE = 'unreachable',
}

/**
 * Liveness of the license-server heartbeat. `degraded` is the window worth
 * warning in: beats are failing but EE is still active, so connectivity can
 * still be restored before features switch off at `gracePeriodExpiresAt`.
 * Once that passes, EE is off and `LicenseInactiveReason.UNREACHABLE` applies.
 */
export interface LicenseHeartbeatHealth {
  degraded: boolean;
  consecutiveFailures: number;
  lastSuccessAt?: string;
  gracePeriodExpiresAt?: string;
  nextAttemptAt?: string;
}

export enum ROW_COLORING_MODE {
  FILTER = 'filter',
  SELECT = 'select',
}

export enum COLORING_TYPE {
  ROW = 'row',
  CELL = 'cell',
}

export const LongTextAiMetaProp = 'ai';
export const LongTextRichModeMetaProp = 'richMode';
export const LongTextSmartModeMetaProp = 'smartMode';

export const NO_SCOPE = 'nc';

export const NON_SEAT_ROLES = [
  WorkspaceUserRoles.NO_ACCESS,
  WorkspaceUserRoles.VIEWER,
  WorkspaceUserRoles.INHERIT,
  WorkspaceUserRoles.COMMENTER,
  ProjectRoles.NO_ACCESS,
  ProjectRoles.VIEWER,
  ProjectRoles.INHERIT,
  ProjectRoles.COMMENTER,
  // app_user base role is free for now (per-app editor-tier seat counting is a follow-up).
  ProjectRoles.APP_USER,
  InterfaceRoles.NO_ACCESS,
  InterfaceRoles.VIEWER,
  InterfaceRoles.COMMENTER,
];

export const DURATION_TYPE_MAP = {
  0: 'h:mm',
  1: 'h:mm:ss',
  2: 'h:mm:ss.s',
  3: 'h:mm:ss.ss',
  4: 'h:mm:ss.sss',
  'h:mm': 0,
  'h:mm:ss': 1,
  'h:mm:ss.s': 2,
  'h:mm:ss.ss': 3,
  'h:mm:ss.sss': 4,
};

export const CURRENT_USER_TOKEN = '@me';

// this type makes every parameter inside an object be optional
// useful for where / insert / update query
export type DeepPartial<T> = T extends object
  ? { [P in keyof T]?: DeepPartial<T[P]> }
  : T;

export type RowColoringInfoFilterRow = {
  id: string;
  is_set_as_background: boolean;
  nc_order: number;
  color: string;
  type?: string;
  fk_target_column_id?: string;
  conditions: FilterType[];
  nestedConditions: FilterType[];
};

export type RowColoringInfoSelect = {
  mode: ROW_COLORING_MODE.SELECT;
  fk_column_id: string;
  options: { title: string; color: string }[];
  selectColumn: ColumnType;
  is_set_as_background: boolean;
};
export type RowColoringInfoFilter = {
  mode: ROW_COLORING_MODE.FILTER;
  conditions: RowColoringInfoFilterRow[];
};

export type RowColoringInfo = {
  fk_model_id: string;
  fk_view_id: string;
  /**
   * Background tint strength when colouring is set as background.
   * Absent = 'light' (the historical tint).
   */
  background_intensity?: 'light' | 'medium' | 'bold';
} & (RowColoringInfoSelect | RowColoringInfoFilter);

type Roles = OrgUserRoles | ProjectRoles | WorkspaceUserRoles;

type RolesObj = Partial<Record<Roles, boolean>>;

type RolesType = RolesObj | string[] | string;

interface PlanLimitExceededDetailsType {
  plan?: PlanTitles | OnPremPlanTitles;
  limit?: number;
  current?: number;
  higherPlan?: PlanTitles | OnPremPlanTitles;
  limitType?: string;
}

interface CreditsExhaustedDetailsType {
  available_credits?: number;
  period_end?: string;
}

export {
  Roles,
  RolesObj,
  RolesType,
  PlanLimitExceededDetailsType,
  CreditsExhaustedDetailsType,
};

export type RowColoringMode = null | 'SELECT' | 'FILTER';

export enum RowHeight {
  SHORT = 0,
  MEDIUM = 1,
  TALL = 2,
  EXTRA = 3,
}

export const RowHeightMap = {
  short: RowHeight.SHORT,
  medium: RowHeight.MEDIUM,
  tall: RowHeight.TALL,
  extra: RowHeight.EXTRA,
  [RowHeight.SHORT]: 'short',
  [RowHeight.MEDIUM]: 'medium',
  [RowHeight.TALL]: 'tall',
  [RowHeight.EXTRA]: 'extra',
};

export enum DependencyTableType {
  Column = 'column',
  Model = 'table',
  View = 'view',
  Widget = 'widget',
  Workflow = 'workflow',
  DateDependency = 'date_dependency',
  Bookmark = 'bookmark',
  InterfacePage = 'interface_page',
  Agent = 'agent',
}

export enum BaseVersion {
  V2 = 2,
  V3 = 3,
}

export enum ManagedAppVisibility {
  /** Listed in the store for everyone, reachable and installable by everyone. */
  PUBLIC = 'public',
  /** Listed for the publisher's org when the workspace belongs to one,
   *  otherwise for the publisher's workspace. Same scope for reach and
   *  install. */
  INTERNAL = 'internal',
  /** Listed for nobody. Reachable and installable by any authenticated user
   *  holding the id — the id is the bearer secret. Link sharing. */
  UNLISTED = 'unlisted',
  /** Owners only: `created_by`, or an effective base OWNER. */
  PRIVATE = 'private',
}

/**
 * What an install hands the person who installed it. The publisher decides, because
 * only they know which one their app is.
 *
 * One question, two answers: does the base underneath come with the app, or not.
 * There was a third — visible but schema-locked — and it made the publisher answer
 * two questions instead of one for a middle nobody could describe in a sentence.
 *
 * Neither is a boundary. The only person `APP` withholds the dashboard from is the
 * owner of the workspace the data already lives in, and ejecting is a platform
 * guarantee offered at both. A publisher picking `APP` is saying "the tables are my
 * plumbing, don't lead with them".
 */
export enum ManagedAppInstallSurface {
  /** The app, and nothing else. Tables, fields and views are the publisher's
   *  implementation detail; the owner administers the install — setup,
   *  connections, their own team, upgrades — and is never shown the dashboard.
   *  What a finished product looks like. */
  APP = 'app',
  /** The app plus the base, unlocked. The owner may add their own tables,
   *  fields, views and agents; everything they add is named into their own half
   *  of the namespace (`__c`) and survives every upgrade. A starting point
   *  rather than a product. */
  FULL = 'full',
}

export enum DeploymentStatus {
  PENDING = 'pending',
  IN_PROGRESS = 'in_progress',
  SUCCESS = 'success',
  FAILED = 'failed',
}

export enum DeploymentType {
  INSTALL = 'install',
  UPDATE = 'update',
  UNINSTALL = 'uninstall',
}

export enum BaseVariableInheritance {
  FIXED = 'fixed',
  EDITABLE = 'editable',
  REQUIRED = 'required',
}

export enum BaseVariableValueType {
  TEXT = 'text',
  SECRET = 'secret',
}

/**
 * Maximum nesting depth for List view self-link trees. Shared so the backend's
 * recursive CTE bound and the frontend's drop-target guard can never drift.
 */
export const LIST_VIEW_NESTED_MAX_DEPTH = 7;

/**
 * List leaf summaries: `total` over every leaf record, `groups` per parent
 * record id (leaf records linked to it). Values are keyed by field title.
 */
export type ListSummaryResponse = {
  total: Record<string, unknown>;
  groups: Record<string, Record<string, unknown>>;
};
