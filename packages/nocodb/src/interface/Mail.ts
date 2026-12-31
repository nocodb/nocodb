import type {
  BaseType,
  CommentType,
  FormType,
  NcRequest,
  OrgUserRoles,
  ProjectRoles,
  TableType,
  UITypes,
  UserType,
} from 'nocodb-sdk';
import type { XcEmailAttachment } from '~/types/nc-plugin';

// Not exported by the OSS SDK; only the fields the shared template reads.
interface WorkspaceType {
  id?: string;
  title?: string;
}

enum MailEvent {
  COMMENT_CREATE = 'COMMENT_CREATE',
  COMMENT_UPDATE = 'COMMENT_UPDATE',
  BASE_ROLE_UPDATE = 'BASE_ROLE_UPDATE',
  BASE_INVITE = 'BASE_INVITE',
  APP_INVITE = 'APP_INVITE',
  WELCOME = 'WELCOME',
  NEW_SIGN_IN = 'NEW_SIGN_IN',
  FORM_SUBMISSION = 'FORM_SUBMISSION',
  ABUSE_REPORT = 'ABUSE_REPORT',
  RESET_PASSWORD = 'RESET_PASSWORD', //OSS
  VERIFY_EMAIL = 'VERIFY_EMAIL', // OSS
  ORGANIZATION_INVITE = 'ORGANIZATION_INVITE', // OSS
  ORGANIZATION_ROLE_UPDATE = 'ORGANIZATION_ROLE_UPDATE', // OSS
  ROW_USER_MENTION = 'ROW_USER_MENTION',
  ROW_USER_ASSIGN = 'ROW_USER_ASSIGN',
  WORKSPACE_INVITE = 'WORKSPACE_INVITE',
  INTERFACE_INVITE = 'INTERFACE_INVITE',
  WORKSPACE_ROLE_UPDATE = 'WORKSPACE_ROLE_UPDATE',
  WORKSPACE_REQUEST_UPGRADE = 'WORKSPACE_REQUEST_UPGRADE',
  TEAM_MEMBER_INVITE = 'TEAM_MEMBER_INVITE',
  TEAM_MEMBER_ROLE_UPDATE = 'TEAM_MEMBER_ROLE_UPDATE',
  TEAM_MEMBER_REMOVED = 'TEAM_MEMBER_REMOVED',
  TEAM_ASSIGNED_TO_WORKSPACE = 'TEAM_ASSIGNED_TO_WORKSPACE',
  TEAM_ASSIGNED_TO_BASE = 'TEAM_ASSIGNED_TO_BASE',
  WORKSPACE_TEAM_REMOVED = 'WORKSPACE_TEAM_REMOVED',
  WORKSPACE_TEAM_ROLE_UPDATE = 'WORKSPACE_TEAM_ROLE_UPDATE',
  BASE_TEAM_REMOVED = 'BASE_TEAM_REMOVED',
  BASE_TEAM_ROLE_UPDATE = 'BASE_TEAM_ROLE_UPDATE',
  WORKFLOW_ERROR_DIGEST = 'WORKFLOW_ERROR_DIGEST',
  WORKFLOW_DRAFT_REMINDER = 'WORKFLOW_DRAFT_REMINDER',
  HOOK_ERROR_DIGEST = 'HOOK_ERROR_DIGEST',
  SEND_RECORD = 'SEND_RECORD',
  LIMIT_REACHED = 'LIMIT_REACHED',
  GRACE_PERIOD_ENDING = 'GRACE_PERIOD_ENDING',
  // Hard block: runs are rejected outright, no grace left.
  AUTOMATION_LIMIT_REACHED = 'AUTOMATION_LIMIT_REACHED',
  PAYMENT_FAILED = 'PAYMENT_FAILED',
  SUBSCRIPTION_CREATED = 'SUBSCRIPTION_CREATED',
  SUBSCRIPTION_CANCELED = 'SUBSCRIPTION_CANCELED',
  PLAN_CHANGED = 'PLAN_CHANGED',
  TRIAL_ENDED = 'TRIAL_ENDED',
  TRIAL_ENDING = 'TRIAL_ENDING',
  // Activation nudges (cloud, scanner-driven). Fired at most once per user
  // per event ever, with cross-event mute (max 1 nudge/user/7d) at the check
  // layer. Targeting requires `last_active_at` to be populated.
  NUDGE_NO_BASE = 'NUDGE_NO_BASE',
  NUDGE_WORKFLOW_INACTIVE = 'NUDGE_WORKFLOW_INACTIVE',
  NUDGE_INVITE_TEAM = 'NUDGE_INVITE_TEAM',
  NUDGE_SEAT_LIMIT = 'NUDGE_SEAT_LIMIT',
  // On-prem self-serve billing (cloud-issued license, subscription in
  // `nc_subscriptions` with no workspace/org). Fired from OnPremLicenseService
  // webhook handlers, routed through the same deferred outbox as cloud billing.
  ON_PREM_LICENSE_ISSUED = 'ON_PREM_LICENSE_ISSUED',
  ON_PREM_PAYMENT_FAILED = 'ON_PREM_PAYMENT_FAILED',
  ON_PREM_PLAN_CHANGED = 'ON_PREM_PLAN_CHANGED',
  ON_PREM_PLAN_CHANGE_SCHEDULED = 'ON_PREM_PLAN_CHANGE_SCHEDULED',
  ON_PREM_SUBSCRIPTION_CANCELED = 'ON_PREM_SUBSCRIPTION_CANCELED',
  // HQ roadmap (cloud): status changes, merges, replies and assignments on a followed request.
  ROADMAP_UPDATE = 'ROADMAP_UPDATE',
  // Seat pricing v2 move (cloud): announce, renewal and switch reminders.
  SEAT_PRICING_NOTICE = 'SEAT_PRICING_NOTICE',
  // Automatic abuse suspension (cloud).
  ACCOUNT_SUSPENDED = 'ACCOUNT_SUSPENDED',
}

interface CommentPayload {
  base: BaseType;
  model: TableType;
  user: UserType;
  comment: CommentType;
  rowId: string;
  req: NcRequest;
}

interface BaseRoleUpdatePayload {
  base: BaseType;
  user: UserType;
  req: NcRequest;
  oldRole: ProjectRoles;
  newRole: ProjectRoles;
}

interface BaseInvitePayload {
  base: BaseType;
  user: UserType;
  req: NcRequest;
  role: ProjectRoles;
  token?: string;
}

// Structural app shape — the App model is EE-only, so CE stays decoupled.
interface AppInvitePayload {
  app: {
    id?: string;
    title?: string;
    slug?: string | null;
    fk_workspace_id?: string;
  };
  user: UserType;
  req: NcRequest;
  earlierInvite?: boolean;
  token?: string;
}

interface ResetPasswordPayload {
  req: NcRequest;
  user: UserType;
  // The clear token for the link; the user row stores only its digest.
  token: string;
}

interface VerifyEmailPayload {
  req: NcRequest;
  user: UserType;
  // The clear token for the link; the user row stores only its digest.
  token: string;
}

interface WelcomePayload {
  req: NcRequest;
  user: UserType;
}

interface NewSignInPayload {
  req: NcRequest;
  user: UserType;
  /** e.g. "Chrome on macOS", "NocoDB app on iOS". */
  device: string;
  ip?: string;
}

interface OrganizationInvitePayload {
  user: UserType;
  req: NcRequest;
  token?: string;
}

interface WorkspaceInvitePayload {
  workspace: WorkspaceType;
  user: UserType;
  req: NcRequest;
  token?: string;
}

interface OrganizationRoleUpdatePayload {
  user: UserType;
  req: NcRequest;
  oldRole: OrgUserRoles;
  newRole: OrgUserRoles;
}

interface FormSubmissionPayload {
  formView: FormType;
  model: TableType;
  emails: string[];
  base: BaseType;
  data: {
    parsedValue?: any;
    columnTitle: string;
    uidt: UITypes | string;
  }[];
  /** A copy for the submitter of their own response, not the owner's alert */
  submitterCopy?: boolean;
}

interface SendRecordPayload {
  senderName: string;
  senderEmail: string;
  emails: string[];
  model: TableType;
  base: BaseType;
  message?: string;
  subject?: string;
  recordData: {
    parsedValue?: any;
    columnTitle: string;
    uidt: UITypes | string;
  }[];
  rowId: string;
  req: NcRequest;
}

/** Defanged, truncated display strings; see AbuseReportsService. */
export interface AbuseReportSummary {
  subjectTitle: string;
  resourceType: string;
  resourceTitle: string;
  workspace: string;
  publicUrl: string;
  reason: string;
  reporter: string;
  description: string;
  reportedAt: string;
  ids: string;
  /** Reports held back by the notification budget since the last one. */
  suppressed?: number;
}

/** Reports the budget held back that no later notification carried. */
export interface AbuseReportDigest {
  held: number;
}

export type AbuseReportMessage = AbuseReportSummary | AbuseReportDigest;

type AbuseReportPayload = AbuseReportMessage & { to: string };

type MailParams =
  | {
      mailEvent: MailEvent.COMMENT_CREATE | MailEvent.COMMENT_UPDATE;
      payload: CommentPayload;
    }
  | {
      mailEvent: MailEvent.BASE_ROLE_UPDATE;
      payload: BaseRoleUpdatePayload;
    }
  | {
      mailEvent: MailEvent.BASE_INVITE;
      payload: BaseInvitePayload;
    }
  | {
      mailEvent: MailEvent.APP_INVITE;
      payload: AppInvitePayload;
    }
  | {
      mailEvent: MailEvent.WELCOME;
      payload: WelcomePayload;
    }
  | {
      mailEvent: MailEvent.NEW_SIGN_IN;
      payload: NewSignInPayload;
    }
  | {
      mailEvent: MailEvent.RESET_PASSWORD;
      payload: ResetPasswordPayload;
    }
  | {
      mailEvent: MailEvent.VERIFY_EMAIL;
      payload: VerifyEmailPayload;
    }
  | {
      mailEvent: MailEvent.ORGANIZATION_INVITE;
      payload: OrganizationInvitePayload;
    }
  | {
      mailEvent: MailEvent.WORKSPACE_INVITE;
      payload: WorkspaceInvitePayload;
    }
  | {
      mailEvent: MailEvent.ORGANIZATION_ROLE_UPDATE;
      payload: OrganizationRoleUpdatePayload;
    }
  | {
      mailEvent: MailEvent.FORM_SUBMISSION;
      payload: FormSubmissionPayload;
    }
  | {
      mailEvent: MailEvent.SEND_RECORD;
      payload: SendRecordPayload;
    }
  | {
      mailEvent: MailEvent.ABUSE_REPORT;
      payload: AbuseReportPayload;
    };

interface RawMailParams {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: XcEmailAttachment[];
  cc?: string | string[];
  bcc?: string | string[];
}

/**
 * MailEvents excluded from the `nc_mail_sends` audit table.
 *
 * These are user-content sends where recipients + payload come from user data
 * (form responders, record-share targets). Logging them would create PII
 * exposure on data we don't otherwise hold.
 *
 * Denylist (not allowlist) so new platform-generated MailEvents default to
 * audited — safer audit posture.
 *
 * `sendMailRaw()` is also excluded from logging unconditionally — it's a
 * low-level passthrough used by workflow node email actions and the internal
 * raw-send controller.
 */
const SKIP_STORING_MAIL_EVENTS: ReadonlySet<MailEvent> = new Set([
  MailEvent.FORM_SUBMISSION,
  MailEvent.SEND_RECORD,
]);

export {
  MailEvent,
  MailParams,
  FormSubmissionPayload,
  SendRecordPayload,
  AbuseReportPayload,
  RawMailParams,
  SKIP_STORING_MAIL_EVENTS,
};
