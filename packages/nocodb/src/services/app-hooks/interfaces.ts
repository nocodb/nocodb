import type { SyncSource } from '~/models';
import type {
  AbuseReportType,
  BaseType,
  ColumnType,
  CommentType,
  FilterType,
  HookType,
  IntegrationType,
  InviteLinkType,
  PluginTestReqType,
  PluginType,
  ProjectRoles,
  ProjectUserReqType,
  SignupSource,
  SortType,
  SourceType,
  TableType,
  UserType,
  ViewType,
  WidgetType,
} from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import type { CustomUrl } from '~/models';
import type { UserSignupInfo } from '~/models/User';

export type Optional<T, K extends keyof T> = Pick<Partial<T>, K> & Omit<T, K>;

export interface NcBaseEvent {
  context: NcContext;
  req: NcRequest;
  clientId?: string;
}

export interface ProjectInviteEvent extends NcBaseEvent {
  base: BaseType;
  user: UserType;
  invitedBy: UserType;
  role: ProjectRoles | string;
  /** Set when the membership came from redeeming an invite link. */
  via?: 'invite_link';
}

/**
 * Invite links. `link` never carries the token: an event fans out to audit and
 * telemetry sinks, none of which may hold a redeemable secret.
 */
export interface InviteLinkEvent extends NcBaseEvent {
  link: InviteLinkType;
  base?: BaseType;
  workspace?: { id: string; title: string };
  interface?: { id: string; title: string };
  /** `team_title` is the team an app link adds people to. */
  app?: { id: string; title: string; team_title?: string };
}

export interface InviteLinkUpdateEvent extends InviteLinkEvent {
  oldLink: InviteLinkType;
}

export interface InviteLinkAcceptEvent extends InviteLinkEvent {
  user: UserType;
  already_member: boolean;
}

export interface RowCommentEvent extends NcBaseEvent {
  base: BaseType;
  user: UserType;
  model: TableType;
  rowId: string;
  comment: CommentType;
  ip?: string;
  /**
   * Source surface when the comment rode an interface-scoped op — mention
   * notifications stamp it so clicks route back to the interface. Absent =
   * posted in the data app.
   */
  source?: { interfaceId: string; pageId: string };
}

export interface RowMentionEvent extends NcBaseEvent {
  model: TableType;
  rowId: string;
  user: UserType;
  column: ColumnType;
  mentions: string[];
}

export interface RowUserAssignEvent extends NcBaseEvent {
  model: TableType;
  user?: UserType;
  // one entry per newly added user; a bulk write is grouped per user
  assignments: {
    userId: string;
    rowIds: string[];
    columnIds: string[];
  }[];
}

export interface ProjectUserUpdateEvent extends NcBaseEvent {
  base: BaseType;
  user: UserType;
  baseUser: Partial<ProjectUserReqType>;
  oldBaseUser: Partial<ProjectUserReqType>;
  /** Set when the role change came from redeeming an invite link. */
  via?: 'invite_link';
}
export interface UserProfileUpdateEvent
  extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
  oldUser: Partial<UserType>;
}

export interface ProjectUserDeleteEvent extends NcBaseEvent {
  base: BaseType;
  user: UserType;
}

export interface ProjectUserResendInviteEvent extends NcBaseEvent {
  base: BaseType;
  user: UserType;
  baseUser: ProjectUserReqType;
}

export interface ProjectCreateEvent extends NcBaseEvent {
  base: BaseType;
  user: UserType;
  xcdb: boolean;
}

export interface ProjectUpdateEvent extends NcBaseEvent {
  base: BaseType;
  updateObj: Record<string, any>;
  oldBaseObj: BaseType;
  user: UserType;
}

export interface TableUpdateEvent extends NcBaseEvent {
  table: Partial<TableType>;
  prevTable: TableType;
}

export interface ProjectDeleteEvent extends NcBaseEvent {
  base: BaseType;
  user: UserType;
}

export interface WelcomeEvent extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
}

export interface UserSignupEvent extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
  /** Cloud only */
  signup?: UserSignupInfo;
  signup_source?: SignupSource;
}

export interface UserInviteEvent extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
  role: string;
  workspaceInvite?: boolean;
  workspaceId?: string;
}

export interface UserSigninEvent extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
}

export interface UserSigninFailedEvent
  extends Optional<NcBaseEvent, 'context' | 'req'> {
  email?: string;
  provider?: string;
  reason?: string;
}

export interface UserSignoutEvent extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
}

export interface ApiCreatedEvent extends NcBaseEvent {
  info: any;
}

export interface UserPasswordChangeEvent
  extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
}

export interface UserSessionsRevokeEvent
  extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
  disconnectApps: boolean;
}

export interface UserPasswordForgotEvent
  extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
}

export interface UserPasswordResetEvent
  extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
}

export interface UserEmailVerificationEvent
  extends Optional<NcBaseEvent, 'context'> {
  user: UserType;
}

export interface TableEvent extends NcBaseEvent {
  table: TableType;
  user: UserType;
  source?: SourceType;
}

export interface ViewEvent extends NcBaseEvent {
  view: ViewType;
  user?: UserType;
}

export interface ViewCreateEvent extends NcBaseEvent {
  view: ViewType;
  owner: UserType;
  user?: UserType;
}
export interface ViewDeleteEvent extends NcBaseEvent {
  view: ViewType;
  owner: UserType;
  user?: UserType;
}

export interface SharedViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  sharedView: any;
  oldSharedView: any;
  user?: UserType;
}

export interface ViewUpdateEvent extends ViewEvent {
  oldView: ViewType;
  owner: UserType;
}

export interface FormViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  formView: any;
  oldFormView: any;
}

export interface GridViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  gridView: any;
  oldGridView: any;
  owner: UserType;
}

export interface KanbanViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  kanbanView: any;
  oldKanbanView: any;
  owner: UserType;
}

export interface GalleryViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  galleryView: any;
  oldGalleryView: any;
  owner: UserType;
}

export interface CalendarViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  calendarView: any;
  oldCalendarView: any;
  owner: UserType;
}

export interface MapViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  mapView: any;
  oldMapView: any;
  owner: UserType;
}

export interface TimelineViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  timelineView: any;
  oldTimelineView: any;
  owner: UserType;
}

export interface GanttViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  ganttView: any;
  oldGanttView: any;
  owner: UserType;
}

export interface FormViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  formView: any;
  oldFormView: any;
  owner: UserType;
}

export interface ListViewUpdateEvent extends NcBaseEvent {
  view: ViewType;
  listView: any;
  oldListView: any;
  owner: UserType;
}

type FilterEventAdditionalProp =
  | {
      hook: HookType;
    }
  | {
      view: ViewType;
    }
  | {
      linkColumn: ColumnType;
    }
  | {
      widget: WidgetType;
    };

export type FilterEvent = NcBaseEvent & {
  filter: FilterType;
  ip?: string;
  column?: ColumnType;
} & FilterEventAdditionalProp;

export type FilterUpdateEvent = FilterEvent & {
  oldFilter: FilterType;
};

export interface ColumnEvent extends NcBaseEvent {
  table: TableType;
  columnId: string;
  column: ColumnType;
  columns: ColumnType[];
}

export interface ColumnUpdateEvent extends ColumnEvent {
  oldColumn: ColumnType;
}

export interface SortEvent extends NcBaseEvent {
  sort: SortType;
  ip?: string;
  view: ViewType;
  column: ColumnType;
}

export interface SortUpdateEvent extends SortEvent {
  oldSort: SortType;
}

export interface OrgUserInviteEvent extends Omit<NcBaseEvent, 'context'> {
  user: UserType;
  count?: number;
  context?: NcContext;
}

export interface OrgUserUpdateEvent extends Omit<NcBaseEvent, 'context'> {
  userId: string;
  orgId: string;
  oldRole?: string;
  newRole: string;
  context?: NcContext;
}

export interface OrgUserBlockEvent extends Omit<NcBaseEvent, 'context'> {
  userId: string;
  email: string;
  reason?: string;
  context?: NcContext;
}

export interface AbuseReportAdminEvent extends Omit<NcBaseEvent, 'context'> {
  report: AbuseReportType;
  context?: NcContext;
}

export interface OrgUserDeleteEvent extends Omit<NcBaseEvent, 'context'> {
  userId: string;
  context?: NcContext;
}

export interface OrgUserAddEvent extends Omit<NcBaseEvent, 'context'> {
  userId: string;
  orgId: string;
  role: string;
  context?: NcContext;
}

export interface OrgUserRemoveEvent extends Omit<NcBaseEvent, 'context'> {
  userId: string;
  orgId: string;
  context?: NcContext;
}

export interface OrgWorkspaceEvent extends Omit<NcBaseEvent, 'context'> {
  workspaceId: string;
  orgId: string;
  context?: NcContext;
}

export interface ViewColumnEvent extends NcBaseEvent {
  viewColumn: any;
  view: ViewType;
  column: ColumnType;
}

export interface ViewColumnUpdateEvent extends ViewColumnEvent {
  oldViewColumn: any;
  internal?: boolean;
}

export interface RelationEvent extends NcBaseEvent {
  column: ColumnType;
}

export interface WebhookEvent extends NcBaseEvent {
  hook: HookType;
  tableId: string;
}

export interface WebhookUpdateEvent extends WebhookEvent {
  oldHook: HookType;
}

export interface WebhookTriggerEvent extends NcBaseEvent {
  hook: HookType;
  data: any;
}

export interface ApiTokenCreateEvent extends Optional<NcBaseEvent, 'context'> {
  userId: string;
  tokenId: string;
  tokenTitle: string;
  scopeCount?: number;
  permissionCategories?: string[];
  hasExpiry?: boolean;
  ipAllowlistCount?: number;
}

export interface ApiTokenUpdateEvent extends Optional<NcBaseEvent, 'context'> {
  userId: string;
  tokenId: string;
  tokenTitle: string;
  scopeCount?: number;
  permissionCategories?: string[];
  hasExpiry?: boolean;
  ipAllowlistCount?: number;
}

export interface ApiTokenDeleteEvent extends Optional<NcBaseEvent, 'context'> {
  userId: string;
  tokenId: string;
  tokenTitle: string;
}

export interface PluginTestEvent extends Optional<NcBaseEvent, 'context'> {
  testBody: PluginTestReqType;
}

export interface PluginEvent extends Optional<NcBaseEvent, 'context'> {
  plugin: PluginType;
}

export interface SharedBaseEvent extends NcBaseEvent {
  link?: string;
  base?: BaseType;
  sharedBaseRole: string;
  uuid: string;
  customUrl?: CustomUrl;
}

export interface SharedBaseDeleteEvent
  extends Omit<SharedBaseEvent, 'sharedBaseRole'> {}

export interface SourceEvent extends NcBaseEvent {
  source: SourceType;
  integration: IntegrationType;
}

export interface AttachmentEvent extends Optional<NcBaseEvent, 'context'> {
  type: 'url' | 'file';
}

export interface FormColumnEvent extends NcBaseEvent {
  formColumn: any;
}

export interface GridColumnEvent extends NcBaseEvent {}

export interface MetaDiffEvent extends NcBaseEvent {
  base: BaseType;
  source?: SourceType;
}

export interface UIAclEvent extends NcBaseEvent {
  base: any;
  role: string;
  view: any;
  disabled: boolean;
}

export interface SyncSourceEvent extends NcBaseEvent {
  syncSource: Partial<SyncSource>;
}

export interface IntegrationEvent extends Optional<NcBaseEvent, 'context'> {
  integration: IntegrationType;
  user: UserType;
  ip?: string;
}

export interface SourceUpdateEvent extends SourceEvent {
  oldSource: Partial<SourceType>;
}

export interface BaseDuplicateEvent extends NcBaseEvent {
  sourceBase: BaseType;
  destBase?: BaseType;
  user: UserType;
  id?: string;
  error?: string;
  options?: unknown;
}

export interface TableDuplicateEvent extends NcBaseEvent {
  sourceTable: TableType;
  destTable?: TableType;
  user: UserType;
  id?: string;
  error?: string;
  title?: string;
  options?: unknown;
}

export interface ColumnDuplicateEvent extends NcBaseEvent {
  table: TableType;
  sourceColumn: ColumnType;
  destColumn?: ColumnType;
  user: UserType;
  id?: string;
  error?: string;
  options?: unknown;
}

export interface ViewDuplicateEvent extends NcBaseEvent {
  sourceView: ViewType;
  destView?: ViewType;
  id?: string;
  error?: string;
}

export interface ModelRoleVisibilityEvent extends NcBaseEvent {
  view: ViewType;
  role: string;
  disabled: boolean;
}

export interface DataImportEvent extends NcBaseEvent {
  view: ViewType;
  table: TableType;
  type: 'excel' | 'csv';
  id: string;
}

export interface IntegrationEvent extends Optional<NcBaseEvent, 'context'> {
  integration: IntegrationType;
  user: UserType;
  ip?: string;
}

export interface IntegrationUpdateEvent extends IntegrationEvent {
  oldIntegration: IntegrationType;
}

export interface DataExportEvent extends NcBaseEvent {
  view: ViewType;
  table: TableType;
  type: 'excel' | 'csv' | 'json' | 'ics';
}

export interface RecordsSoftDeleteEvent extends NcBaseEvent {
  tableId: string;
  rowIds: string[];
  deletedAt: string;
}

export interface RecordsRestoreEvent extends NcBaseEvent {
  tableId: string;
  rowIds: string[];
}

export interface RecordsPermanentDeleteEvent extends NcBaseEvent {
  tableId: string;
  rowIds: string[];
}

export type AppEventPayload =
  | ProjectInviteEvent
  | ProjectCreateEvent
  | ProjectUpdateEvent
  | ProjectDeleteEvent
  | WelcomeEvent
  | UserSignupEvent
  | UserSigninEvent
  | TableEvent
  | ViewEvent
  | FilterEvent
  | SortEvent
  | RowCommentEvent
  | RowMentionEvent
  | RowUserAssignEvent
  | WebhookTriggerEvent
  | ColumnEvent
  | ResourceRestoreEvent
  | ResourcePermanentDeleteEvent;

export interface ResourceRestoreEvent extends NcBaseEvent {
  resourceType: string;
  resourceId: string;
  name: string;
  user: Partial<UserType>;
}

export interface ResourcePermanentDeleteEvent extends NcBaseEvent {
  resourceType: string;
  resourceId: string;
  name: string;
  user: Partial<UserType>;
}
