import { NotificationType, UserType } from '~/lib/Api';
import { ChatEventAction, FACTORY_ROOM } from '~/lib/chat';
import type {
  ChatArtifactType,
  ChatAttachmentType,
  ChatContentBlock,
  ChatMessageType,
  ChatSessionType,
  ChatToolProgress,
  FactorySessionSummary,
} from '~/lib/chat';
import type { AppBuildLockPayload } from '~/lib/app/build';
import type { DistributiveOmit } from '~/lib/types/type-utils';
import type { AppStatus, AppType } from '~/lib/app';
import type { AppTeamType } from '~/lib/app/team';
import type { AppConnectionSlotView } from '~/lib/app/connection';
import type { AgentType } from '~/lib/agent';

export enum EventType {
  HANDSHAKE = 'handshake',
  CONNECTION_WELCOME = 'connection-welcome',
  CONNECTION_ERROR = 'connection-error',
  NOTIFICATION = 'notification',
  NOTIFICATION_EVENT = 'event-notification',
  USER_EVENT = 'event-user',
  DATA_EVENT = 'event-data',
  META_EVENT = 'event-meta',
  COMMENT_EVENT = 'event-comment',
  DASHBOARD_EVENT = 'event-dashboard',
  BASE_VARIABLE_EVENT = 'event-base-variable',
  WIDGET_EVENT = 'event-widget',
  SCRIPT_EVENT = 'event-script',
  TEAM_EVENT = 'event-team',
  WORKFLOW_EVENT = 'event-workflow',
  WORKFLOW_EXECUTION_EVENT = 'event-workflow-execution',
  INTERFACE_EVENT = 'event-interface',
  PRESENCE_EVENT = 'event-presence',
  FOCUS_EVENT = 'event-focus',
  CHAT_EVENT = 'event-chat',
  APP_EVENT = 'event-app',
  APP_BUILD_EVENT = 'event-app-build',
  DOCUMENT_EVENT = 'event-document',
  DOCUMENT_COMMENT_EVENT = 'event-document-comment',
  DOCUMENT_SYNC_EVENT = 'event-document-sync',
  SMART_TEXT_EVENT = 'event-smart-text',
  COLLAB_SYNC_EVENT = 'event-collab-sync',
  CREDIT_EVENT = 'event-credit',
  AGENT_EVENT = 'event-agent',
  ROADMAP_EVENT = 'event-roadmap',
}

/** Client→server socket events for collaborative doc editing (binary Yjs frames). */
export const DocCollabClientEvents = {
  SYNC: 'document:sync',
  UPDATE: 'document:update',
  AWARENESS: 'document:awareness',
} as const;

/**
 * App Factory terminal: a PTY in a session's sandbox, relayed over the socket.
 * Every frame names its `terminalId`, a client-chosen id for one terminal tab.
 */
export const FactoryPtyClientEvents = {
  /** Start a shell, or reattach to `ptyId` when given. */
  OPEN: 'factory-pty:open',
  INPUT: 'factory-pty:input',
  RESIZE: 'factory-pty:resize',
  /** Stop streaming to this socket; the shell keeps running. */
  DETACH: 'factory-pty:detach',
  /** End the shell. */
  CLOSE: 'factory-pty:close',
} as const;

export const FactoryPtyServerEvents = {
  /** Attached: carries the `ptyId` to reattach with, and the screen as `{ cols, rows, data }` to paint first. */
  READY: 'factory-pty:ready',
  DATA: 'factory-pty:data',
  /** `reason: 'exit'` when the shell ended, `'lost'` when the sandbox went away, `'error'` when it never attached. */
  EXIT: 'factory-pty:exit',
} as const;

export interface FactoryPtyOpenPayload {
  workspaceId: string;
  baseId: string;
  sessionId: string;
  terminalId: string;
  /** The shell to reattach to, from an earlier `READY`. */
  ptyId?: string;
  /** Set by a user action: a reattach without it never wakes a paused machine. */
  wake?: boolean;
  cols: number;
  rows: number;
}

export interface FactoryPtyExitPayload {
  terminalId: string;
  /** `asleep`: a reattach found the machine paused and did not wake it. */
  reason: 'exit' | 'lost' | 'error' | 'asleep';
  exitCode?: number;
  message?: string;
}

/**
 * App Factory ports: what a session's sandbox listens on, pushed as it changes
 * while the session is watched.
 */
export const FactoryPortsClientEvents = {
  /** `{ workspaceId, baseId, sessionId }` */
  WATCH: 'factory-ports:watch',
  /** `{ sessionId }` */
  UNWATCH: 'factory-ports:unwatch',
} as const;

export const FactoryPortsServerEvents = {
  /** `{ sessionId, ports }`: the full list, each time it changes. */
  CHANGED: 'factory-ports:changed',
  /** `{ sessionId }`: the scan stopped (the sandbox paused); watch again to restart. */
  ENDED: 'factory-ports:ended',
} as const;

/**
 * App Factory file changes in a session's checkout, pushed while watched, so
 * the file tree and the review pane refresh without polling.
 */
export const FactoryFilesClientEvents = {
  /** `{ workspaceId, baseId, sessionId }` */
  WATCH: 'factory-files:watch',
  /** `{ sessionId }` */
  UNWATCH: 'factory-files:unwatch',
} as const;

export const FactoryFilesServerEvents = {
  /** {@link FactoryFilesChangedPayload} */
  CHANGED: 'factory-files:changed',
  /** `{ sessionId }`: the watch stopped (the sandbox paused); watch again to restart. */
  ENDED: 'factory-files:ended',
} as const;

export interface FactoryFilesChangedPayload {
  sessionId: string;
  /** Workspace-relative paths, coalesced over a short window. */
  changes: { path: string; type: 'change' | 'rename' }[];
  /** The repository's own state moved: a commit, a checkout, a stage. */
  git?: boolean;
  /** Too many changes to list; refetch everything. */
  overflow?: boolean;
}

/**
 * Presence: the session is on screen in a visible browser tab. Sent on change
 * and once a minute while it holds; it is what keeps the sandbox awake between
 * turns, in place of each pane's own keep-alive.
 */
export const FactorySessionClientEvents = {
  /** `{ workspaceId, baseId, sessionId }` */
  PRESENCE: 'factory-session:presence',
} as const;

/** Room key for an App Factory session's stream, or `FACTORY_SESSIONS_ROOM` for the project's list. */
export function getFactoryRoom(
  workspaceId: string,
  baseId: string,
  scope: string
): string {
  return `${EventType.CHAT_EVENT}:${workspaceId}:${baseId}:${FACTORY_ROOM}:${scope}`;
}

/** Room key for a doc's collaborative sync channel. */
export function getDocSyncRoom(
  workspaceId: string,
  baseId: string,
  docId: string
): string {
  return `${EventType.DOCUMENT_SYNC_EVENT}:${workspaceId}:${baseId}:${docId}`;
}

/**
 * Client→server socket events for ephemeral collaborative editing sessions
 * (binary Yjs frames, same wire shape as {@link DocCollabClientEvents}).
 * Unlike docs these sessions are never persisted server-side — clients save
 * through the resource's normal save path; the CRDT only keeps concurrently
 * open editors converged.
 */
export const CollabClientEvents = {
  SYNC: 'collab:sync',
  UPDATE: 'collab:update',
  AWARENESS: 'collab:awareness',
  LEAVE: 'collab:leave',
} as const;

/**
 * Collab resource for a rich-text cell. `columnId` is the LAST segment so a
 * row PK containing `:` can be recovered by parsing from both ends.
 */
export function getCellCollabResource(
  tableId: string,
  rowId: string,
  columnId: string
): string {
  return `cell:${tableId}:${rowId}:${columnId}`;
}

/** Collab resource for a script's source editor. */
export function getScriptCollabResource(scriptId: string): string {
  return `script:${scriptId}`;
}

/**
 * Room key for an ephemeral collab session's sync channel.
 *
 * NOTE: `resource` itself contains `:` separators, so a subscriber parsing this
 * key must rejoin everything from the 4th segment onward — taking a single
 * segment truncates `cell:tbl:row:col` to `cell`.
 */
export function getCollabSyncRoom(
  workspaceId: string,
  baseId: string,
  resource: string
): string {
  return `${EventType.COLLAB_SYNC_EVENT}:${workspaceId}:${baseId}:${resource}`;
}

/**
 * Room key for a table's focus-presence channel.
 *
 * Keyed by table, not view, so every surface over one table — grid, expanded
 * record, cards, field-config editor — lands in the same room and their
 * occupants see each other.
 */
export function getFocusRoom(
  workspaceId: string,
  baseId: string,
  tableId: string
): string {
  return `${EventType.FOCUS_EVENT}:${workspaceId}:${baseId}:table:${tableId}`;
}

/** Client→server socket event for emitting a connection's current focus. */
export const FOCUS_UPDATE_EVENT = 'focus:update';

/**
 * Client→server: release a focus room once its last local consumer lets go.
 *
 * Rooms are per-table, so without this browsing N tables leaves N live cursor
 * streams attached to the connection.
 */
export const FOCUS_UNSUBSCRIBE_EVENT = 'focus:unsubscribe';

export interface BaseSocketPayload {
  timestamp: number;
  socketId?: string;
  event?: EventType;
}

export interface ConnectionWelcomePayload extends BaseSocketPayload {
  message: string;
  serverInfo: {
    version: string;
    environment: string;
  };
  user?: UserType;
}

export interface ConnectionErrorPayload extends BaseSocketPayload {
  error: {
    code: string;
    message: string;
    details?: any;
  };
}

export interface DataPayload extends BaseSocketPayload {
  id: string;
  action: 'add' | 'update' | 'delete' | 'reorder' | 'bulk';
  /**
   * add/update: the row (add includes the manual-order field when the table has one).
   * reorder: the row with its new order value.
   * delete: the row as it was before deletion, or null (older servers, or a client
   * whose row-level policy hides the row).
   */
  payload: Record<string, any>;
  /** add/reorder: id of the row it was placed before. */
  before?: string;
  /**
   * reorder only: the row's order value before the move. Its presence says the
   * payload holds the new one; older servers sent the old value there.
   */
  prevOrder?: number | string | null;
  matchedViewIds?: string[];
  /** update/delete: views the row matched before the write (absent = unknown). */
  prevMatchedViewIds?: string[];
  /** update only: titles of the fields whose value changed (absent = unknown). */
  changedFields?: string[];
  /** bulk only. Empty: rows changed that the event doesn't list; refresh the table's views. */
  rows?: DataPayload[];
}

export interface CommentPayload extends BaseSocketPayload {
  id: string; // rowId
  /** `reaction`: payload is `{ id: commentId, reactions }`. */
  action: 'add' | 'update' | 'delete' | 'reaction';
  payload: Record<string, any>;
}

export interface DocumentCommentPayload extends BaseSocketPayload {
  id: string; // docId
  action: 'add' | 'update' | 'delete' | 'resolve';
  payload: Record<string, any>;
  /** Absolute, post-mutation comment count for the doc. Self-correcting on the
   *  client (delta is the fallback when absent). Set on add/delete. */
  count?: number;
}

export interface SmartTextPayload extends BaseSocketPayload {
  tableId: string;
  columnId: string;
  rowId: string;
  action: 'update';
  pm: Record<string, any> | null;
  md: string | null;
  mdHash: string | null;
}

export interface MetaPayload<T = any> extends BaseSocketPayload {
  action:
    | 'source_create'
    | 'source_update'
    | 'source_delete'
    | 'source_meta_sync'
    | 'table_create'
    | 'table_update'
    | 'table_permission_update'
    | 'table_delete'
    | 'column_add'
    | 'column_update'
    | 'column_delete'
    // a linked table in another base changed; ids only
    | 'related_meta_update'
    | 'view_create'
    | 'view_update'
    | 'view_delete'
    | 'view_restore'
    | 'permission_update'
    | 'filter_create'
    | 'filter_update'
    | 'filter_delete'
    | 'hook_create'
    | 'hook_update'
    | 'hook_delete'
    | 'sort_create'
    | 'sort_update'
    | 'sort_delete'
    | 'view_column_update'
    | 'view_column_refresh' // hide/show all
    | 'row_color_update'
    | 'extension_update'
    | 'extension_create'
    | 'extension_delete'
    | 'extension_restore'
    | 'rls_policy_update'
    | 'document_permission_update'
    | 'date_dependency_update'
    | 'date_dependency_delete'
    | 'view_section_create'
    | 'view_section_update'
    | 'view_section_delete'
    | 'base_section_create'
    | 'base_section_update'
    | 'base_section_delete'
    | 'automation_section_create'
    | 'automation_section_update'
    | 'automation_section_delete'
    | 'agent_section_create'
    | 'agent_section_update'
    | 'agent_section_delete'
    | 'record_template_create'
    | 'record_template_update'
    | 'record_template_delete'
    | 'table_sync_create'
    | 'table_sync_update'
    | 'table_sync_delete'
    | 'app_sync_create'
    | 'app_sync_update'
    | 'app_sync_delete';
  payload: T;
  baseId?: string;
  /** row_color_update: the view whose colouring changed (its payload is null once cleared). */
  viewId?: string;
}

export interface UserEventPayload<T = any> extends BaseSocketPayload {
  action:
    | 'base_update'
    | 'base_user_add'
    | 'base_user_remove'
    | 'base_user_update'
    | 'workspace_update'
    | 'workspace_user_add'
    | 'workspace_user_remove'
    | 'workspace_user_update'
    | 'base_meta_reload';
  payload: T;
  baseId?: string;
  workspaceId?: string;
}

export interface NotificationPayload extends BaseSocketPayload {
  action: 'create';
  payload: Partial<NotificationType>;
}

export enum PresencePageType {
  TABLE = 'table',
  AUTOMATION = 'automation',
  AGENT = 'agent',
  DASHBOARD = 'dashboard',
  SCRIPT = 'script',
  DOCUMENT = 'document',
  /** Settings, base home — a page with no addressable resource. Renders as "Active". */
  OTHER = 'other',
}

/**
 * A user as carried on realtime presence / focus payloads. Only `id` is
 * guaranteed — name, email and avatar (`meta`) may be absent depending on the
 * source (e.g. a focus broadcast derives identity from the JWT). Receivers
 * resolve the canonical avatar/colour from the base-presence list keyed by `id`.
 */
export interface RealtimeUser {
  id: string;
  email?: string;
  display_name?: string;
  meta?: Record<string, any> | null;
  /** A signed-out visitor on a shared view; `id` is a per-connection id, not a user id. */
  anonymous?: boolean;
}

/** Handshake args for a signed-out visitor on a shared view — presence-only connection. */
export interface PublicViewHandshakeArgs {
  sharedViewUuid: string;
  password?: string;
}

/**
 * Where a collaborator is, at whatever detail the recipient is entitled to.
 *
 * - **located** — `id` (and optionally `viewId`) present: the recipient can reach it
 * - **typed** — `type` only: the recipient cannot access this resource
 * - **active** — the whole `resource` is absent: there is no addressable resource
 *
 * Server→client frames broadcast to the base room never carry `id`; the located tier is
 * emitted into access-scoped rooms instead. See the tiering in `NocoPresence`.
 */
export interface PresenceResource {
  id?: string;
  type: PresencePageType;
  viewId?: string;
}

export interface PresenceAnnouncePayload extends BaseSocketPayload {
  action: 'announce';
  user: RealtimeUser;
  resource?: PresenceResource;
}

/**
 * Client→server: liveness plus the sender's current location.
 *
 * Also broadcast server→client (identity only, no `resource`) when a heartbeat did NOT
 * change location — receivers expire a collaborator they have not heard from within
 * their own timeout, so a stationary user needs *something* on the wire to stay alive.
 */
export interface PresenceHeartbeatPayload extends BaseSocketPayload {
  action: 'heartbeat';
  user: {
    id: string;
  };
  resource?: PresenceResource;
}

/**
 * Server-side batched form of the heartbeat relay: the ids of users whose
 * heartbeats arrived in the room since its last flush. Liveness only —
 * receivers refresh `lastSeen` for ids they already track; an unknown id is
 * introduced by its own announce, never by this.
 */
export interface PresenceHeartbeatBatchPayload extends BaseSocketPayload {
  action: 'heartbeat-batch';
  userIds: string[];
}

export interface PresenceLocationChangePayload extends BaseSocketPayload {
  action: 'location-change';
  user: {
    id: string;
  };
  resource?: PresenceResource;
}

export interface PresenceLeavePayload extends BaseSocketPayload {
  action: 'leave';
  user: {
    id: string;
  };
}

export interface PresenceBatchPayload extends BaseSocketPayload {
  action: 'batch';
  users: Array<{
    user: RealtimeUser;
    resource?: PresenceResource;
    lastSeen: number;
  }>;
}

export type PresencePayload =
  | PresenceAnnouncePayload
  | PresenceHeartbeatPayload
  | PresenceHeartbeatBatchPayload
  | PresenceLocationChangePayload
  | PresenceLeavePayload
  | PresenceBatchPayload;

/**
 * A connection's current focus within a table. Typed by `type` so additional
 * focus kinds can be added without a protocol change. `null` means the
 * connection has no focus (cleared selection / left the table).
 *
 * - `cell` — a grid cell. `editing` = actively typing; `uploading` = attachment
 *   upload in flight.
 * - `record` — the connection has the record open (expanded form / card).
 *   `editing` = unsaved changes; `typing: 'comment'` = composing a comment.
 * - `field` — the connection has the field's config editor (column edit
 *   dropdown) open.
 */
export type FocusValue =
  | {
      type: 'cell';
      rowPk: string;
      fieldId: string;
      /**
       * View the cursor sits in — grids hide cell cursors from other views.
       * Absent on view-agnostic frames (attachment upload).
       */
      viewId?: string;
      editing?: boolean;
      uploading?: boolean;
      /**
       * Record open in the expanded-form SIDE PANEL, which — unlike the modal —
       * leaves the grid interactive. So a connection holds a cursor and an open
       * record at the same time, and they may be different rows.
       *
       * Rides on the cell frame rather than being a second focus: one frame per
       * connection is what the presence tiering's `.except()` routing depends on.
       * The modal path still emits a plain `record` focus.
       */
      openRecordPk?: string;
    }
  | {
      type: 'record';
      rowPk: string;
      /**
       * Field within the record the connection is focused on — set while typing
       * in an expanded-form field (long text) or the smart-text editor. Lets the
       * per-field presence dot light for a collaborator in another expanded form,
       * not just for a grid cell cursor.
       */
      fieldId?: string;
      editing?: boolean;
      typing?: 'comment';
    }
  | {
      type: 'field';
      fieldId: string;
    }
  | null;

/** Server→client: a single connection's focus changed. */
export interface FocusUpdatePayload extends BaseSocketPayload {
  action: 'focus';
  /** Per-connection id (socket id) — distinct from user id. */
  presenceId: string;
  user: RealtimeUser;
  focus: FocusValue;
}

/** Server→client: a connection left the view / disconnected; drop its focus. */
export interface FocusLeavePayload extends BaseSocketPayload {
  action: 'focus-leave';
  presenceId: string;
  user: RealtimeUser;
}

/** Server→client: bootstrap snapshot of all current focuses, sent on subscribe. */
export interface FocusBatchPayload extends BaseSocketPayload {
  action: 'focus-batch';
  focuses: Array<{
    presenceId: string;
    user: RealtimeUser;
    focus: FocusValue;
  }>;
}

export type FocusPayload =
  | FocusUpdatePayload
  | FocusLeavePayload
  | FocusBatchPayload;

/**
 * Which chat a streamed turn belongs to. Agent turns ride this same wire, so
 * every agent frame carries the tag and chat frames stay unmarked — each store
 * keeps only what is its own.
 */
export type StreamScope = 'chat' | 'agent' | 'factory';

export interface ChatEventPayload extends BaseSocketPayload {
  action: ChatEventAction;
  sessionId: string;
  /** Set on agent turns only; absent means the assistant chat. */
  scope?: StreamScope;
  /**
   * Monotonic per-turn sequence, for replay dedup — drop anything <= the
   * highest seq already applied for the same turnId. Absent on HEARTBEAT and
   * session lifecycle events.
   */
  seq?: number;
  /** Turn the event belongs to; seq numbering restarts per turn. */
  turnId?: string;
  // action: 'token' | 'reasoning'
  content?: string;
  // action: 'tool-start' | 'tool-call'
  toolCallId?: string;
  name?: string;
  args?: any;
  // action: 'tool-progress' — live step update from a long-running tool
  progress?: ChatToolProgress;
  // action: 'tool-result'
  output?: any;
  isError?: boolean;
  // action: 'message-done'
  workspaceId?: string;
  messageId?: string;
  /** Final ordered content blocks — single source of truth for the persisted message. */
  parts?: ChatContentBlock[];
  /** Files the assistant generated this turn (sandbox output → storage). */
  createdFiles?: ChatAttachmentType[];
  /** Web artifacts published this turn (nc_chat_artifacts, not created_files). */
  artifacts?: ChatArtifactType[];
  /** Braintrust span ID — used for thumbs up/down feedback submission. */
  btSpanId?: string | null;
  /** Follow-up suggestions generated after the assistant response */
  followUps?: string[];
  // action: 'error'
  error?: string;
  /** Machine-readable `NcErrorType` when the failure has one (e.g.
   * `ERR_CREDITS_EXHAUSTED`) — the UI branches on it for recovery CTAs. */
  code?: string;
  /** Structured payload of the coded error (remaining balance, period end). */
  details?: Record<string, unknown>;
  // action: 'session-create' | 'session-update' | 'session-delete'
  session?: ChatSessionType | Partial<FactorySessionSummary>;
  /** The chat's base, on every frame of a base-scoped chat: the user room carries all bases. */
  base_id?: string;
  /** App Factory session events: a renamed session's title. */
  title?: string;
  // action: 'user-message'
  message?: ChatMessageType;
  // action: 'agent-switch' — multi-agent system
  /** Current active agent name */
  agent?: string;
  /** Human-readable status label (e.g. "Building table structure...") */
  agentLabel?: string;
  /** Tool visibility level for filtering in the UI */
  visibility?: 'hidden' | 'action' | 'data' | 'ui';
  // App Builder turns (agent === CHAT_AGENT_APP_BUILDER) — all actions carry `appId`
  /** The app a build turn targets. */
  appId?: string;
  // action: 'status'
  /** App-build lifecycle state (building / ready / failed). */
  status?: AppStatus;
  // action: 'preview-ready'
  /** Token-authed relative URL of the freshly built app preview. */
  previewUrl?: string;
}

/** A payload as a broadcaster builds it, before the wire fields are stamped on. */
export type ChatEventInput = DistributiveOmit<
  ChatEventPayload,
  'event' | 'timestamp' | 'socketId'
>;

/** App lifecycle (create / rename / settings-update / delete) — keeps the base's
 *  Apps list live across tabs and users, and surfaces apps the App Builder
 *  creates server-side (no originating client to update its store locally). */
export interface AppLifecyclePayload extends BaseSocketPayload {
  id: string;
  action: 'create' | 'update' | 'delete' | 'restore';
  payload: AppType;
}

/**
 * One team changed — carries the row, so a client patches rather than refetches.
 *
 * `payload` is the shape `appTeamList` returns, `members_count` included, because
 * that is what a client caches. A membership change is a `team_update`: the
 * roster is loaded per card, but the count lives on the team.
 */
export interface AppTeamPayload extends BaseSocketPayload {
  /** The app, so a listener can route without resolving the team. */
  id: string;
  action: 'team_create' | 'team_update' | 'team_delete';
  teamId: string;
  /** Absent on delete. */
  payload?: AppTeamType;
  /** Set when the members of this team changed, not just its definition — an
   *  open roster has to refetch, since member rows are resolved per card. */
  membersChanged?: boolean;
}

/**
 * One declared action changed — carries the row, so a client patches rather
 * than refetches. `payload` is the shape `appActionList` returns: the head row,
 * not the enriched agent-facing view.
 */
export interface AppActionPayload extends BaseSocketPayload {
  /** The app, so a listener can route without resolving the action. */
  id: string;
  action: 'action_create' | 'action_update' | 'action_delete';
  actionId: string;
  /** Absent on delete. */
  payload?: {
    id: string;
    action_id: string;
    title?: string;
    description?: string;
    fk_current_version_id?: string;
  };
}

/**
 * The app's declared connection slots changed.
 *
 * Only the SLOTS travel. `connected` and `catalog` are per-viewer — `Integration.list`
 * hides another user's private integrations — and declare/bind/undeclare never
 * touch them, so a client merges these into the view it already holds.
 */
export interface AppConnectionPayload extends BaseSocketPayload {
  /** The app whose slots changed. */
  id: string;
  action: 'connections_update';
  slots: Omit<AppConnectionSlotView, 'boundTitle'>[];
}

export type AppPayload =
  | AppLifecyclePayload
  | AppTeamPayload
  | AppActionPayload
  | AppConnectionPayload;

/**
 * Server-derived state of a chat session's in-flight turn, served by
 * `GET .../chat/sessions/:sessionId/stream-state` — lets a client that
 * reloaded or reconnected mid-stream replay the partial turn and tell a slow
 * turn from a dead one.
 */
export enum ChatStreamStatus {
  IDLE = 'idle',
  /** Job is queued but has not started emitting yet. */
  QUEUED = 'queued',
  STREAMING = 'streaming',
  FAILED = 'failed',
}

export interface ChatStreamStateType {
  status: ChatStreamStatus;
  /** Turn the journal belongs to, if any. */
  turnId?: string | null;
  /** Highest seq in the journal — client resumes live dedup from here. */
  lastSeq?: number;
  /** Journaled events after `sinceSeq`, in emit order, for replay. */
  events?: ChatEventPayload[];
  error?: string;
  /**
   * Set when this FAILED response persisted the crashed turn's partial work
   * as a durable assistant message — render it instead of promoting the
   * transient streaming state.
   */
  draftMessage?: ChatMessageType;
}

/**
 * Configuration-lifecycle events only. Turn streaming rides the assistant
 * chat's `CHAT_EVENT` wire (`ChatEventAction` + seq-stamped journal), so both
 * chats share one streaming protocol.
 */
export enum AgentEventAction {
  USER_MESSAGE = 'user-message',
  // ── session lifecycle ──
  SESSION_CREATE = 'session-create',
  SESSION_UPDATE = 'session-update',
  SESSION_DELETE = 'session-delete',
  // ── agent lifecycle (base-scoped: every collaborator on the base) ──
  AGENT_CREATE = 'agent-create',
  AGENT_UPDATE = 'agent-update',
  AGENT_DELETE = 'agent-delete',
  AGENT_DUPLICATE = 'agent-duplicate',
  AGENT_PUBLISH = 'agent-publish',
}

interface AgentEventBase extends BaseSocketPayload {
  agentId: string;
  /**
   * Present on every base-scoped agent event. Handlers must scope by this, not
   * by the active base — the user may have navigated away.
   */
  baseId?: string;
}

export interface AgentLifecycleEventPayload extends AgentEventBase {
  action:
    | AgentEventAction.AGENT_CREATE
    | AgentEventAction.AGENT_UPDATE
    | AgentEventAction.AGENT_DELETE
    | AgentEventAction.AGENT_DUPLICATE
    | AgentEventAction.AGENT_PUBLISH;
  /** Absent on delete — `agentId` identifies the row. */
  agent?: AgentType;
  /** On the delete a switch to personal sends the base: its owner keeps the agent. */
  owned_by?: string | null;
}

export interface AgentSessionEventPayload extends AgentEventBase {
  action:
    | AgentEventAction.SESSION_CREATE
    | AgentEventAction.SESSION_UPDATE
    | AgentEventAction.SESSION_DELETE;
  sessionId: string;
  /** Absent on delete. */
  session?: ChatSessionType;
}

export interface AgentMessageEventPayload extends AgentEventBase {
  action: AgentEventAction.USER_MESSAGE;
  sessionId: string;
  message: ChatMessageType;
}

/** Narrows on `action`. Turn streaming is not here — it rides `CHAT_EVENT`. */
export type AgentEventPayload =
  | AgentLifecycleEventPayload
  | AgentSessionEventPayload
  | AgentMessageEventPayload;

export type SocketEventPayload =
  | ConnectionWelcomePayload
  | ConnectionErrorPayload
  | DataPayload
  | MetaPayload
  | CommentPayload
  | DocumentCommentPayload
  | NotificationPayload
  | PresencePayload
  | FocusPayload
  | ChatEventPayload
  | AppPayload
  | AppBuildLockPayload
  | AgentEventPayload
  | SmartTextPayload;

// Type mapping for event types to their corresponding payloads
export type SocketEventPayloadMap = {
  [EventType.NOTIFICATION_EVENT]: NotificationPayload;
  [EventType.CONNECTION_WELCOME]: ConnectionWelcomePayload;
  [EventType.CONNECTION_ERROR]: ConnectionErrorPayload;
  [EventType.DATA_EVENT]: DataPayload;
  [EventType.META_EVENT]: MetaPayload;
  [EventType.USER_EVENT]: UserEventPayload;
  [EventType.COMMENT_EVENT]: CommentPayload;
  [EventType.DOCUMENT_COMMENT_EVENT]: DocumentCommentPayload;
  [EventType.PRESENCE_EVENT]: PresencePayload;
  [EventType.FOCUS_EVENT]: FocusPayload;
  [EventType.CHAT_EVENT]: ChatEventPayload;
  [EventType.APP_EVENT]: AppPayload;
  [EventType.APP_BUILD_EVENT]: AppBuildLockPayload;
  [EventType.AGENT_EVENT]: AgentEventPayload;
  [EventType.SMART_TEXT_EVENT]: SmartTextPayload;
  [key: string]: BaseSocketPayload;
};

// Helper type to get payload type for a specific event
export type PayloadForEvent<T extends EventType> = SocketEventPayloadMap[T];
