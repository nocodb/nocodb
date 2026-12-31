export enum OrgUserRoles {
  SUPER_ADMIN = 'super',
  /** @deprecated Noop for permissions — use workspace roles instead. Kept only for DB storage backward compat. */
  CREATOR = 'org-level-creator',
  /** @deprecated Noop for permissions — use workspace roles instead. Kept only for DB storage backward compat. */
  VIEWER = 'org-level-viewer',
}

/**
 * Enterprise org-level roles.
 *
 * ADMIN was originally named OWNER in cloud (stored as 'cloud-org-level-owner'
 * in the DB). Renamed to ADMIN because "Admin" better describes the role —
 * it's not a billing/subscription owner, it's an org administrator.
 *
 * OWNER is kept as a deprecated alias because cloud code references
 * CloudOrgUserRoles.OWNER in ~20 places. Both map to the same DB value.
 * New code should use ADMIN.
 */
export enum EnterpriseOrgUserRoles {
  ADMIN = 'cloud-org-level-owner',
  /** @deprecated Use ADMIN — kept for cloud backward compat only */
  OWNER = 'cloud-org-level-owner',
  CREATOR = 'cloud-org-level-creator',
  VIEWER = 'cloud-org-level-viewer',
}

/** @deprecated Use EnterpriseOrgUserRoles instead */
export const CloudOrgUserRoles = EnterpriseOrgUserRoles;
/** @deprecated Use EnterpriseOrgUserRoles instead */
export type CloudOrgUserRoles = EnterpriseOrgUserRoles;

export enum ProjectRoles {
  OWNER = 'owner',
  CREATOR = 'creator',
  INHERIT = 'inherit',
  EDITOR = 'editor',
  COMMENTER = 'commenter',
  VIEWER = 'viewer',
  NO_ACCESS = 'no-access',
  // External app-only collaborator: no ambient base access; capability is
  // per-app via nc_principal_assignments(resource_type='app').
  APP_USER = 'app-user',
}

export enum WorkspaceUserRoles {
  OWNER = 'workspace-level-owner',
  CREATOR = 'workspace-level-creator',
  INHERIT = 'workspace-level-inherit',
  EDITOR = 'workspace-level-editor',
  COMMENTER = 'workspace-level-commenter',
  VIEWER = 'workspace-level-viewer',
  NO_ACCESS = 'workspace-level-no-access',
}

export enum TeamUserRoles {
  MEMBER = 'member',
  OWNER = 'owner',
}

export enum InterfaceRoles {
  EDITOR = 'interface-editor',
  COMMENTER = 'interface-commenter',
  VIEWER = 'interface-viewer',
  NO_ACCESS = 'interface-no-access',
}

export enum AppEvents {
  PROJECT_CREATE = 'base.create',
  PROJECT_INVITE = 'base.invite',
  PROJECT_USER_UPDATE = 'base.user.update',
  PROJECT_USER_RESEND_INVITE = 'base.user.resend.invite',
  PROJECT_TEAM_INVITE = 'base.team.invite',
  PROJECT_TEAM_UPDATE = 'base.team.update',
  PROJECT_TEAM_DELETE = 'base.team.delete',
  PROJECT_DELETE = 'base.delete',
  PROJECT_UPDATE = 'base.update',
  PROJECT_CLONE = 'base.clone',

  WELCOME = 'app.welcome',

  WORKSPACE_USER_INVITE = 'workspace.invite',
  WORKSPACE_USER_UPDATE = 'workspace.user.update',
  WORKSPACE_USER_DELETE = 'workspace.user.delete',
  WORKSPACE_TEAM_INVITE = 'workspace.team.invite',
  WORKSPACE_TEAM_UPDATE = 'workspace.team.update',
  WORKSPACE_TEAM_DELETE = 'workspace.team.delete',
  WORKSPACE_CREATE = 'workspace.create',
  WORKSPACE_DELETE = 'workspace.delete',
  WORKSPACE_UPDATE = 'workspace.update',
  WORKSPACE_UPGRADE_REQUEST = 'workspace.upgrade.request',

  SCIM_USER_PROVISION = 'scim.user.provision',
  SCIM_USER_UPDATE = 'scim.user.update',
  SCIM_USER_DEACTIVATE = 'scim.user.deactivate',
  SCIM_USER_REACTIVATE = 'scim.user.reactivate',
  SCIM_USER_DELETE = 'scim.user.delete',
  SCIM_GROUP_PROVISION = 'scim.group.provision',
  SCIM_GROUP_UPDATE = 'scim.group.update',
  SCIM_GROUP_REPLACE = 'scim.group.replace',
  SCIM_GROUP_DELETE = 'scim.group.delete',
  SCIM_CONFIG_CREATE = 'scim.config.create',
  SCIM_CONFIG_UPDATE = 'scim.config.update',
  SCIM_CONFIG_DISABLE = 'scim.config.disable',
  SCIM_CONFIG_DELETE = 'scim.config.delete',
  SCIM_CONFIG_TOKEN_REGENERATE = 'scim.config.token.regenerate',

  SSO_CLIENT_CREATE = 'sso.client.create',
  SSO_CLIENT_UPDATE = 'sso.client.update',
  SSO_CLIENT_DELETE = 'sso.client.delete',

  ORG_DOMAIN_ADD = 'org.domain.add',
  ORG_DOMAIN_UPDATE = 'org.domain.update',
  ORG_DOMAIN_DELETE = 'org.domain.delete',
  ORG_DOMAIN_VERIFY = 'org.domain.verify',

  WHITE_LABEL_UPDATE = 'white.label.update',

  ADDON_GRANTED = 'addon.granted',
  ADDON_REVOKED = 'addon.revoked',

  USER_SIGNUP = 'user.signup',
  USER_SIGNIN = 'user.signin',
  USER_SIGNIN_FAILED = 'user.signin.failed',
  USER_INVITE = 'user.invite',
  USER_UPDATE = 'user.update',
  USER_PASSWORD_RESET = 'user.password.reset',
  USER_PASSWORD_CHANGE = 'user.password.change',
  USER_SESSIONS_REVOKE = 'user.sessions.revoke',
  USER_PASSWORD_FORGOT = 'user.password.forgot',
  USER_DELETE = 'user.delete',
  USER_EMAIL_VERIFICATION = 'user.email.verification',
  USER_MFA_SETUP = 'user.mfa.setup',
  USER_MFA_ENABLED = 'user.mfa.enabled',
  USER_MFA_DISABLED = 'user.mfa.disabled',
  USER_MFA_VERIFY = 'user.mfa.verify',
  USER_MFA_BACKUP_CODE_USED = 'user.mfa.backup.code.used',

  TEAM_CREATE = 'team.create',
  TEAM_UPDATE = 'team.update',
  TEAM_DELETE = 'team.delete',
  TEAM_MEMBER_ADD = 'team.member.add',
  TEAM_MEMBER_UPDATE = 'team.member.update',
  TEAM_MEMBER_DELETE = 'team.member.delete',
  TEAM_MOVE = 'team.move',

  TABLE_CREATE = 'table.create',
  TABLE_DELETE = 'table.delete',
  TABLE_UPDATE = 'table.update',

  VIEW_CREATE = 'view.create',
  VIEW_DELETE = 'view.delete',
  VIEW_UPDATE = 'view.update',

  SHARED_VIEW_CREATE = 'shared.view.create',
  SHARED_VIEW_DELETE = 'shared.view.delete',
  SHARED_VIEW_UPDATE = 'shared.view.update',

  FILTER_CREATE = 'filter.create',
  FILTER_DELETE = 'filter.delete',
  FILTER_UPDATE = 'filter.update',

  SORT_CREATE = 'sort.create',
  SORT_DELETE = 'sort.delete',
  SORT_UPDATE = 'sort.update',

  COLUMN_CREATE = 'column.create',
  COLUMN_DELETE = 'column.delete',
  COLUMN_UPDATE = 'column.update',

  DATA_CREATE = 'data.create',
  DATA_DELETE = 'data.delete',
  DATA_UPDATE = 'data.update',

  ORG_USER_INVITE = 'org.user.invite',
  ORG_USER_RESEND_INVITE = 'org.user.resend.invite',
  ORG_USER_UPDATE = 'org.user.update',
  ORG_USER_BLOCK = 'org.user.block',
  ORG_USER_UNBLOCK = 'org.user.unblock',
  ABUSE_REPORT_UPDATE = 'abuse_report.update',
  ABUSE_REPORT_RESOURCE_DISABLE = 'abuse_report.resource_disable',
  ORG_USER_DELETE = 'org.user.delete',
  ORG_USER_ADD = 'org.user.add',
  ORG_USER_REMOVE = 'org.user.remove',
  ORG_WORKSPACE_ADD = 'org.workspace.add',
  ORG_WORKSPACE_REMOVE = 'org.workspace.remove',

  VIEW_COLUMN_CREATE = 'view.column.create',
  VIEW_COLUMN_UPDATE = 'view.column.update',

  API_TOKEN_CREATE = 'api.token.create',
  API_TOKEN_DELETE = 'api.token.delete',
  API_TOKEN_UPDATE = 'api.token.update',
  IMAGE_UPLOAD = 'image.upload',

  FORM_COLUMN_UPDATE = 'form.column.update',

  FORM_CREATE = 'form.create',
  FORM_UPDATE = 'form.update',

  GALLERY_CREATE = 'gallery.create',
  GALLERY_UPDATE = 'gallery.update',

  MAP_CREATE = 'map.create',
  MAP_UPDATE = 'map.update',
  MAP_DELETE = 'map.delete',

  KANBAN_CREATE = 'kanban.create',
  KANBAN_UPDATE = 'kanban.update',

  META_DIFF_SYNC = 'meta.diff.sync',

  GRID_CREATE = 'grid.create',
  GRID_UPDATE = 'grid.update',

  GRID_COLUMN_UPDATE = 'grid.column.update',

  WEBHOOK_CREATE = 'webhook.create',
  WEBHOOK_UPDATE = 'webhook.update',
  WEBHOOK_DELETE = 'webhook.delete',
  WEBHOOK_TEST = 'webhook.test',
  WEBHOOK_TRIGGER = 'webhook.trigger',

  UI_ACL_UPDATE = 'ui.acl.update',

  ORG_API_TOKEN_CREATE = 'org.api.token.create',
  ORG_API_TOKEN_DELETE = 'org.api.token.delete',
  ORG_API_TOKEN_UPDATE = 'org.api.token.update',

  PLUGIN_TEST = 'plugin.test',
  PLUGIN_INSTALL = 'plugin.install',
  PLUGIN_UNINSTALL = 'plugin.uninstall',

  SYNC_SOURCE_CREATE = 'sync.source.create',
  SYNC_SOURCE_UPDATE = 'sync.source.update',
  SYNC_SOURCE_DELETE = 'sync.source.delete',

  RELATION_DELETE = 'relation.delete',
  RELATION_CREATE = 'relation.create',

  SHARED_BASE_GENERATE_LINK = 'shared.base.generate.link',
  SHARED_BASE_DELETE_LINK = 'shared.base.delete.link',

  INVITE_LINK_CREATE = 'invite.link.create',
  INVITE_LINK_UPDATE = 'invite.link.update',
  INVITE_LINK_REVOKE = 'invite.link.revoke',
  INVITE_LINK_ACCEPT = 'invite.link.accept',

  ATTACHMENT_UPLOAD = 'attachment.upload',

  APIS_CREATED = 'apis.created',

  EXTENSION_CREATE = 'extension.create',
  EXTENSION_UPDATE = 'extension.update',
  EXTENSION_DELETE = 'extension.delete',

  COMMENT_CREATE = 'comment.create',
  COMMENT_DELETE = 'comment.delete',
  COMMENT_UPDATE = 'comment.update',
  INTEGRATION_DELETE = 'integration.delete',
  INTEGRATION_CREATE = 'integration.create',
  INTEGRATION_UPDATE = 'integration.update',
  VAULT_CREATE = 'vault.create',
  VAULT_UPDATE = 'vault.update',
  VAULT_DELETE = 'vault.delete',
  VAULT_PERMISSION_UPDATE = 'vault.permission.update',
  VAULT_SCOPE_UPDATE = 'vault.scope.update',

  ROW_USER_MENTION = 'row.user.mention',
  ROW_USER_ASSIGN = 'row.user.assign',
  ROW_LMT_TOUCHED = 'row.lmt.touched',
  CALENDAR_CREATE = 'calendar.create',
  TIMELINE_CREATE = 'timeline.create',
  FORM_DUPLICATE = 'form.duplicate',
  CALENDAR_UPDATE = 'calendar.update',
  TIMELINE_UPDATE = 'timeline.update',
  CALENDAR_DELETE = 'calendar.delete',
  TIMELINE_DELETE = 'timeline.delete',
  GANTT_CREATE = 'gantt.create',
  GANTT_UPDATE = 'gantt.update',
  GANTT_DELETE = 'gantt.delete',
  FORM_DELETE = 'form.delete',

  SOURCE_CREATE = 'source.create',
  SOURCE_UPDATE = 'source.update',
  SOURCE_DELETE = 'source.delete',
  SHARED_BASE_REVOKE_LINK = 'shared.base.revoke.link',
  GRID_DELETE = 'grid.delete',
  GRID_DUPLICATE = 'grid.duplicate',
  KANBAN_DELETE = 'kanban.delete',
  KANBAN_DUPLICATE = 'kanban.duplicate',
  GALLERY_DELETE = 'gallery.delete',
  GALLERY_DUPLICATE = 'gallery.duplicate',

  LIST_CREATE = 'list.create',
  LIST_UPDATE = 'list.update',
  LIST_DELETE = 'list.delete',

  BASE_DUPLICATE_START = 'base.duplicate.start',
  BASE_DUPLICATE_COMPLETE = 'base.duplicate.complete',
  BASE_DUPLICATE_FAIL = 'base.duplicate.fail',

  TABLE_DUPLICATE_START = 'table.duplicate.start',
  TABLE_DUPLICATE_COMPLETE = 'table.duplicate.complete',
  TABLE_DUPLICATE_FAIL = 'table.duplicate.fail',

  COLUMN_DUPLICATE_START = 'column.duplicate.start',
  COLUMN_DUPLICATE_COMPLETE = 'column.duplicate.complete',
  COLUMN_DUPLICATE_FAIL = 'column.duplicate.fail',

  VIEW_DUPLICATE_START = 'view.duplicate.start',
  VIEW_DUPLICATE_COMPLETE = 'view.duplicate.complete',
  VIEW_DUPLICATE_FAIL = 'view.duplicate.fail',
  USER_SIGNOUT = 'user.signout',
  PROJECT_USER_DELETE = 'base.user.delete',
  UI_ACL = 'model.role.ui.acl',

  SNAPSHOT_CREATE = 'snapshot.create',
  SNAPSHOT_DELETE = 'snapshot.delete',
  SNAPSHOT_RESTORE = 'snapshot.restore',
  SNAPSHOT_SCHEDULE_UPDATE = 'snapshot.schedule.update',

  DATA_EXPORT = 'data.export',
  DATA_IMPORT = 'data.import',
  USER_PROFILE_UPDATE = 'user.profile.update',

  SCRIPT_CREATE = 'script.create',
  SCRIPT_DELETE = 'script.delete',
  SCRIPT_UPDATE = 'script.update',
  SCRIPT_DUPLICATE = 'script.duplicate',

  DASHBOARD_CREATE = 'dashboard.create',
  DASHBOARD_UPDATE = 'dashboard.update',
  DASHBOARD_DELETE = 'dashboard.delete',

  SHARED_DASHBOARD_GENERATE_LINK = 'shared.dashboard.generate.link',
  SHARED_DASHBOARD_UPDATE_LINK = 'shared.dashboard.update.link',
  SHARED_DASHBOARD_DELETE_LINK = 'shared.dashboard.delete.link',

  DASHBOARD_DUPLICATE_START = 'dashboard.duplicate.start',
  DASHBOARD_DUPLICATE_COMPLETE = 'dashboard.duplicate.complete',
  DASHBOARD_DUPLICATE_FAIL = 'dashboard.duplicate.fail',

  TABLE_SYNC_CREATE = 'tableSync.create',
  TABLE_SYNC_UPDATE = 'tableSync.update',
  TABLE_SYNC_DELETE = 'tableSync.delete',
  TABLE_SYNC_FREEZE = 'tableSync.freeze',
  TABLE_SYNC_RESUME = 'tableSync.resume',
  TABLE_SYNC_RESYNC = 'tableSync.resync',
  TABLE_SYNC_SOURCE_PASSWORD_CHANGED = 'tableSync.sourcePassword.changed',

  NOTION_IMPORT_END = 'notionImport.end',

  WIDGET_CREATE = 'widget.create',
  WIDGET_UPDATE = 'widget.update',
  WIDGET_DELETE = 'widget.delete',
  WIDGET_DUPLICATE = 'widget.duplicate',

  ACTION_CREATE = 'action.create',
  ACTION_UPDATE = 'action.update',
  ACTION_DELETE = 'action.delete',
  ACTION_INVOKE = 'action.invoke',
  // App -> workspace-integration access. Named for routines historically; it is
  // the integration grant channel and has nothing to do with the retired
  // routine registry. Left alone because AuditV1OperationTypes.ROUTINE_GRANT
  // has persisted rows.
  ROUTINE_GRANT = 'routine.grant',

  INTERFACE_CREATE = 'interface.create',
  INTERFACE_UPDATE = 'interface.update',
  INTERFACE_DELETE = 'interface.delete',
  INTERFACE_DUPLICATE = 'interface.duplicate',
  INTERFACE_PUBLISH = 'interface.publish',

  INTERFACE_PAGE_CREATE = 'interface.page.create',
  INTERFACE_PAGE_UPDATE = 'interface.page.update',
  INTERFACE_PAGE_DELETE = 'interface.page.delete',
  INTERFACE_PAGE_DUPLICATE = 'interface.page.duplicate',

  SHARED_INTERFACE_PAGE_CREATE = 'shared.interface.page.create',
  SHARED_INTERFACE_PAGE_UPDATE = 'shared.interface.page.update',
  SHARED_INTERFACE_PAGE_DELETE = 'shared.interface.page.delete',

  INTERFACE_DATA_EXPORT = 'interface.data.export',

  INTERFACE_USER_INVITE = 'interface.user.invite',
  INTERFACE_USER_UPDATE = 'interface.user.update',
  INTERFACE_USER_DELETE = 'interface.user.delete',

  PERMISSION_CREATE = 'permission.create',
  PERMISSION_UPDATE = 'permission.update',
  PERMISSION_DELETE = 'permission.delete',

  WORKFLOW_CREATE = 'workflow.create',
  WORKFLOW_UPDATE = 'workflow.update',
  WORKFLOW_DELETE = 'workflow.delete',
  WORKFLOW_DUPLICATE = 'workflow.duplicate',
  WORKFLOW_EXECUTE = 'workflow.execute',

  BOOKMARK_CREATE = 'bookmark.create',
  BOOKMARK_DELETE = 'bookmark.delete',
  BOOKMARK_MOVE = 'bookmark.move',
  BOOKMARK_GROUP_CREATE = 'bookmark.group.create',
  BOOKMARK_GROUP_DELETE = 'bookmark.group.delete',

  ENVIRONMENT_OPEN = 'environment.open',
  ENVIRONMENT_CLOSE = 'environment.close',
  ENVIRONMENT_DISCARD = 'environment.discard',
  ENVIRONMENT_PROMOTE = 'environment.promote',
  ENVIRONMENT_PROMOTE_FAILED = 'environment.promote_failed',
  ENVIRONMENT_REFRESH = 'environment.refresh',

  RECORD_TEMPLATE_CREATE = 'record.template.create',
  RECORD_TEMPLATE_UPDATE = 'record.template.update',
  RECORD_TEMPLATE_DELETE = 'record.template.delete',
  RECORD_TEMPLATE_USE = 'record.template.use',

  RLS_POLICY_CREATE = 'rls_policy.create',
  RLS_POLICY_UPDATE = 'rls_policy.update',
  RLS_POLICY_DELETE = 'rls_policy.delete',

  VIEW_SECTION_CREATE = 'viewSection.create',
  VIEW_SECTION_UPDATE = 'viewSection.update',
  VIEW_SECTION_DELETE = 'viewSection.delete',

  BASE_SECTION_CREATE = 'baseSection.create',
  BASE_SECTION_UPDATE = 'baseSection.update',
  BASE_SECTION_DELETE = 'baseSection.delete',

  AUTOMATION_SECTION_CREATE = 'automationSection.create',
  AUTOMATION_SECTION_UPDATE = 'automationSection.update',
  AUTOMATION_SECTION_DELETE = 'automationSection.delete',
  AGENT_SECTION_CREATE = 'agentSection.create',
  AGENT_SECTION_UPDATE = 'agentSection.update',
  AGENT_SECTION_DELETE = 'agentSection.delete',

  CHAT_SESSION_CREATE = 'chat.session.create',
  CHAT_SESSION_UPDATE = 'chat.session.update',
  CHAT_SESSION_DELETE = 'chat.session.delete',
  CHAT_MESSAGE_CREATE = 'chat.message.create',
  CHAT_TOOL_EXECUTE = 'chat.tool.execute',

  DOC_AI_COMPLETION = 'doc.ai.completion',

  DOCUMENT_CREATE = 'document.create',
  DOCUMENT_UPDATE = 'document.update',
  DOCUMENT_DELETE = 'document.delete',
  DOCUMENT_USER_MENTION = 'document.user.mention',
  DOCUMENT_REVISION_RESTORE = 'document.revision.restore',

  DOCUMENT_PUBLIC_SHARE_CREATE = 'document.public_share.create',
  DOCUMENT_PUBLIC_SHARE_UPDATE = 'document.public_share.update',
  DOCUMENT_PUBLIC_SHARE_DELETE = 'document.public_share.delete',

  DOCUMENT_COMMENT_CREATE = 'document.comment.create',
  DOCUMENT_COMMENT_UPDATE = 'document.comment.update',
  DOCUMENT_COMMENT_DELETE = 'document.comment.delete',

  DATE_DEPENDENCY_UPDATE = 'date_dependency.update',
  DATE_DEPENDENCY_DELETE = 'date_dependency.delete',

  RECORDS_SOFT_DELETE = 'records.soft.delete',
  RECORDS_RESTORE = 'records.restore',
  RECORDS_PERMANENT_DELETE = 'records.permanent.delete',

  RESOURCE_RESTORE = 'resource.restore',
  RESOURCE_PERMANENT_DELETE = 'resource.permanent_delete',

  BASE_VARIABLE_CREATE = 'baseVariable.create',
  BASE_VARIABLE_UPDATE = 'baseVariable.update',
  BASE_VARIABLE_DELETE = 'baseVariable.delete',

  ENVIRONMENT_CREATE = 'environment.create',
  ENVIRONMENT_UPDATE = 'environment.update',
  ENVIRONMENT_DELETE = 'environment.delete',

  MANAGED_APP_CREATE = 'managedApp.create',
  MANAGED_APP_UPDATE = 'managedApp.update',
  MANAGED_APP_DELETE = 'managedApp.delete',
  MANAGED_APP_PUBLISH = 'managedApp.publish',
  MANAGED_APP_INSTALL = 'managedApp.install',
  MANAGED_APP_UNINSTALL = 'managedApp.uninstall',
  MANAGED_APP_UPDATE_START = 'managedApp.update.start',
  MANAGED_APP_UPDATE_COMPLETE = 'managedApp.update.complete',
  MANAGED_APP_UPDATE_FAIL = 'managedApp.update.fail',
  MANAGED_APP_ROLLOUT_HALT = 'managedApp.rollout.halt',
  MANAGED_APP_ROLLOUT_RESUME = 'managedApp.rollout.resume',

  MARKETPLACE_LISTING_DELIST = 'marketplace.listing.delist',
  /** The kill switch, not the takedown: stops execution, not distribution. */
  MARKETPLACE_LISTING_SUSPEND = 'marketplace.listing.suspend',
  MARKETPLACE_PUBLISHER_VERIFY = 'marketplace.publisher.verify',
  MARKETPLACE_PUBLISHER_DELIST = 'marketplace.publisher.delist',
  MARKETPLACE_CURATION_UPDATE = 'marketplace.curation.update',
  MARKETPLACE_LISTING_REPORT = 'marketplace.listing.report',

  APP_CREATE = 'app.create',
  APP_UPDATE = 'app.update',
  APP_DELETE = 'app.delete',
  APP_PUBLISH = 'app.publish',
  APP_BUILD_FIRST_TURN = 'app.build.first_turn',
  APP_ROLLBACK = 'app.rollback',
  APP_TOKEN_CREATE = 'app.token.create',
  APP_TOKEN_UPDATE = 'app.token.update',
  APP_TOKEN_DELETE = 'app.token.delete',
  APP_MEMBER_INVITE = 'app.member.invite',
  APP_MEMBER_TEAMS_UPDATE = 'app.member.teams.update',
  APP_MEMBER_REMOVE = 'app.member.remove',

  CREDIT_GRANT = 'credit.grant',
  CREDIT_REVOKE = 'credit.revoke',
  CREDIT_TOPUP = 'credit.topup',
  CREDITS_EXHAUSTED = 'credit.exhausted',

  AGENT_CREATE = 'agent.create',
  AGENT_UPDATE = 'agent.update',
  AGENT_DELETE = 'agent.delete',
  AGENT_PUBLISH = 'agent.publish',
  AGENT_ROLE_UPDATE = 'agent.role.update',
  AGENT_SESSION_CREATE = 'agent.session.create',
  AGENT_SESSION_DELETE = 'agent.session.delete',
  AGENT_TURN_END = 'agent.turn.end',

  SKILL_CREATE = 'skill.create',
  SKILL_UPDATE = 'skill.update',
  SKILL_DELETE = 'skill.delete',
  SKILL_IMPORT = 'skill.import',

  FACTORY_SESSION_CREATE = 'factory.session.create',
  FACTORY_SESSION_STOP = 'factory.session.stop',
  FACTORY_SESSION_ARCHIVE = 'factory.session.archive',
  FACTORY_SESSION_RESUME = 'factory.session.resume',
  FACTORY_SESSION_RENAME = 'factory.session.rename',
  FACTORY_SESSION_DELETE = 'factory.session.delete',
  FACTORY_SESSION_FIRST_TURN = 'factory.session.first_turn',
  FACTORY_PULL_REQUEST_OPEN = 'factory.pull_request.open',
  FACTORY_REPO_ENABLE = 'factory.repo.enable',
  FACTORY_REPO_DISABLE = 'factory.repo.disable',
  FACTORY_MACHINE_CREATE = 'factory.machine.create',
  FACTORY_MACHINE_RENAME = 'factory.machine.rename',
  FACTORY_MACHINE_RESIZE = 'factory.machine.resize',
  FACTORY_MACHINE_UPDATE = 'factory.machine.update',
  FACTORY_MACHINE_SET_DEFAULT = 'factory.machine.set_default',
  FACTORY_MACHINE_DELETE = 'factory.machine.delete',
  FACTORY_MACHINE_BUILD = 'factory.machine.build',
  FACTORY_MACHINE_BUILD_CANCEL = 'factory.machine.build_cancel',
  FACTORY_MACHINE_ACTIVATE = 'factory.machine.activate',
  SKILL_POLICY_UPDATE = 'skill.policy.update',

  MCP_CONNECTION_CREATE = 'mcp.connection.create',
  MCP_CONNECTION_UPDATE = 'mcp.connection.update',
  MCP_CONNECTION_DELETE = 'mcp.connection.delete',
  MCP_TOOL_ALLOW = 'mcp.tool.allow',
  MCP_CONNECTOR_CREATE = 'mcp.connector.create',
  MCP_CONNECTOR_UPDATE = 'mcp.connector.update',
  MCP_CONNECTOR_DELETE = 'mcp.connector.delete',
  MCP_CONNECTOR_POLICY_UPDATE = 'mcp.connector.policy.update',
  MCP_CONNECTOR_POLICY_RESET = 'mcp.connector.policy.reset',

  ROADMAP_ITEM_SUBMITTED = 'roadmap.item.submitted',
  ROADMAP_ITEM_UPDATED = 'roadmap.item.updated',
  ROADMAP_ITEM_APPROVED = 'roadmap.item.approved',
  ROADMAP_ITEM_STATUS_CHANGED = 'roadmap.item.status_changed',
  ROADMAP_ITEM_MERGED = 'roadmap.item.merged',
  ROADMAP_ITEM_ASSIGNED = 'roadmap.item.assigned',
  ROADMAP_COMMENT_CREATED = 'roadmap.comment.created',
}

export enum ClickhouseTables {
  API_CALLS = 'usage_api_calls',
  API_COUNT = 'usage_api_count',
  NOTIFICATION = 'nc_notification',
  PAGE_SNAPSHOT = 'docs_page_snapshot',
  TELEMETRY = 'usage_telemetry',
  AUDIT = 'nc_audit',
}

export enum WorkspaceStatus {
  CREATING,
  CREATED,
  DELETING,
  DELETED,
  FAILED,
}

export enum WorkspacePlan {
  FREE = 'free',
  TEAM = 'team',
  BUSINESS = 'business',
}

export const RoleLabels = {
  [WorkspaceUserRoles.OWNER]: 'owner',
  [WorkspaceUserRoles.CREATOR]: 'creator',
  [WorkspaceUserRoles.EDITOR]: 'editor',
  [WorkspaceUserRoles.COMMENTER]: 'commenter',
  [WorkspaceUserRoles.VIEWER]: 'viewer',
  [WorkspaceUserRoles.INHERIT]: 'inherit',
  [WorkspaceUserRoles.NO_ACCESS]: 'noaccess',
  [ProjectRoles.OWNER]: 'owner',
  [ProjectRoles.CREATOR]: 'creator',
  [ProjectRoles.EDITOR]: 'editor',
  [ProjectRoles.COMMENTER]: 'commenter',
  [ProjectRoles.VIEWER]: 'viewer',
  [ProjectRoles.INHERIT]: 'inherit',
  [ProjectRoles.NO_ACCESS]: 'noaccess',
  [ProjectRoles.APP_USER]: 'appUser',
  [OrgUserRoles.SUPER_ADMIN]: 'superAdmin',
  [OrgUserRoles.CREATOR]: 'creator',
  [OrgUserRoles.VIEWER]: 'viewer',
  [CloudOrgUserRoles.OWNER]: 'orgAdmin',
  [CloudOrgUserRoles.CREATOR]: 'orgCreator',
  [CloudOrgUserRoles.VIEWER]: 'orgViewer',
};

export const RoleColors = {
  [WorkspaceUserRoles.OWNER]: 'purple',
  [WorkspaceUserRoles.CREATOR]: 'blue',
  [WorkspaceUserRoles.EDITOR]: 'green',
  [WorkspaceUserRoles.COMMENTER]: 'orange',
  [WorkspaceUserRoles.VIEWER]: 'yellow',
  [WorkspaceUserRoles.INHERIT]: 'gray',
  [WorkspaceUserRoles.NO_ACCESS]: 'red',
  [ProjectRoles.OWNER]: 'purple',
  [ProjectRoles.CREATOR]: 'blue',
  [ProjectRoles.EDITOR]: 'green',
  [ProjectRoles.COMMENTER]: 'orange',
  [ProjectRoles.VIEWER]: 'yellow',
  [ProjectRoles.INHERIT]: 'gray',
  [OrgUserRoles.SUPER_ADMIN]: 'maroon',
  [ProjectRoles.NO_ACCESS]: 'red',
  [ProjectRoles.APP_USER]: 'maroon',
  [OrgUserRoles.CREATOR]: 'blue',
  [OrgUserRoles.VIEWER]: 'yellow',
  [CloudOrgUserRoles.OWNER]: 'purple',
  [CloudOrgUserRoles.CREATOR]: 'blue',
  [CloudOrgUserRoles.VIEWER]: 'yellow',
};

export const RoleDescriptions = {
  [WorkspaceUserRoles.OWNER]:
    'Has full control over all workspace bases, settings, and billing',
  [WorkspaceUserRoles.CREATOR]:
    'Can create, configure, and edit all bases within the workspace',
  [WorkspaceUserRoles.EDITOR]:
    'Can add, edit, and delete records, but cannot modify base configurations',
  [WorkspaceUserRoles.COMMENTER]:
    'Can view and comment on records within workspace bases',
  [WorkspaceUserRoles.VIEWER]: 'Can only view records within workspace bases',
  [WorkspaceUserRoles.INHERIT]:
    'Inherits role from workspace-level team assignment',
  [WorkspaceUserRoles.NO_ACCESS]: 'No access to this workspace',

  [ProjectRoles.OWNER]:
    'Has full control over the base, including configuration and deletion rights',
  [ProjectRoles.CREATOR]: 'Can fully configure the base but cannot delete it',
  [ProjectRoles.EDITOR]:
    'Can add, edit, and delete records, but cannot modify base configurations',
  [ProjectRoles.COMMENTER]: 'Can view and comment on records within the base',
  [ProjectRoles.VIEWER]: 'Can only view records within the base',
  [ProjectRoles.INHERIT]:
    'Inherits role from base-level team, or workspace level if no base-level team',
  [ProjectRoles.NO_ACCESS]: 'No access to this base',
  [ProjectRoles.APP_USER]:
    'Can use published apps only; capability is assigned per app',

  [OrgUserRoles.SUPER_ADMIN]: 'Full access to all',
  [OrgUserRoles.CREATOR]: 'Can fully configure and edit bases',
  [OrgUserRoles.VIEWER]: 'Can only view records in bases',

  [CloudOrgUserRoles.OWNER]: 'Full access to organization and workspaces',
  [CloudOrgUserRoles.CREATOR]:
    'Can create and manage domains, users and workspaces',
  [CloudOrgUserRoles.VIEWER]: 'Can only view organization and workspaces',
};

export const RoleIcons = {
  [WorkspaceUserRoles.OWNER]: 'role_owner',
  [WorkspaceUserRoles.CREATOR]: 'role_creator',
  [WorkspaceUserRoles.EDITOR]: 'role_editor',
  [WorkspaceUserRoles.COMMENTER]: 'role_commenter',
  [WorkspaceUserRoles.VIEWER]: 'role_viewer',
  [WorkspaceUserRoles.INHERIT]: 'role_inherit',
  [WorkspaceUserRoles.NO_ACCESS]: 'role_no_access',
  [ProjectRoles.OWNER]: 'role_owner',
  [ProjectRoles.CREATOR]: 'role_creator',
  [ProjectRoles.EDITOR]: 'role_editor',
  [ProjectRoles.COMMENTER]: 'role_commenter',
  [ProjectRoles.VIEWER]: 'role_viewer',
  [ProjectRoles.INHERIT]: 'role_inherit',
  [ProjectRoles.NO_ACCESS]: 'role_no_access',
  [ProjectRoles.APP_USER]: 'role_no_access',
  [OrgUserRoles.SUPER_ADMIN]: 'role_super',
  [OrgUserRoles.CREATOR]: 'role_creator',
  [OrgUserRoles.VIEWER]: 'role_viewer',

  [CloudOrgUserRoles.OWNER]: 'role_owner',
  [CloudOrgUserRoles.CREATOR]: 'role_creator',
  [CloudOrgUserRoles.VIEWER]: 'role_viewer',
};

export const WorkspaceRolesToProjectRoles = {
  [WorkspaceUserRoles.OWNER]: ProjectRoles.OWNER,
  [WorkspaceUserRoles.CREATOR]: ProjectRoles.CREATOR,
  [WorkspaceUserRoles.EDITOR]: ProjectRoles.EDITOR,
  [WorkspaceUserRoles.COMMENTER]: ProjectRoles.COMMENTER,
  [WorkspaceUserRoles.VIEWER]: ProjectRoles.VIEWER,
  [WorkspaceUserRoles.NO_ACCESS]: ProjectRoles.NO_ACCESS,
  [WorkspaceUserRoles.INHERIT]: ProjectRoles.INHERIT,
};

export const OrderedWorkspaceRoles = [
  WorkspaceUserRoles.OWNER,
  WorkspaceUserRoles.CREATOR,
  WorkspaceUserRoles.INHERIT,
  WorkspaceUserRoles.EDITOR,
  WorkspaceUserRoles.COMMENTER,
  WorkspaceUserRoles.VIEWER,
  WorkspaceUserRoles.NO_ACCESS,
];

export const OrderedOrgRoles = [
  OrgUserRoles.SUPER_ADMIN,
  OrgUserRoles.CREATOR,
  OrgUserRoles.VIEWER,
];

export const OrderedProjectRoles = [
  ProjectRoles.OWNER,
  ProjectRoles.CREATOR,
  ProjectRoles.INHERIT,
  ProjectRoles.EDITOR,
  ProjectRoles.COMMENTER,
  ProjectRoles.VIEWER,
  ProjectRoles.APP_USER,
  ProjectRoles.NO_ACCESS,
];

export const InterfaceRolesToProjectRoles = {
  [InterfaceRoles.EDITOR]: ProjectRoles.EDITOR,
  [InterfaceRoles.COMMENTER]: ProjectRoles.COMMENTER,
  [InterfaceRoles.VIEWER]: ProjectRoles.VIEWER,
  [InterfaceRoles.NO_ACCESS]: ProjectRoles.NO_ACCESS,
};

// Base roles below creator map onto interface roles for base-role-derived
// interface access; owner/creator are builders and are handled separately.
export const ProjectRolesToInterfaceRoles = {
  [ProjectRoles.EDITOR]: InterfaceRoles.EDITOR,
  [ProjectRoles.COMMENTER]: InterfaceRoles.COMMENTER,
  [ProjectRoles.VIEWER]: InterfaceRoles.VIEWER,
  [ProjectRoles.NO_ACCESS]: InterfaceRoles.NO_ACCESS,
};

export const OrderedInterfaceRoles = [
  InterfaceRoles.EDITOR,
  InterfaceRoles.COMMENTER,
  InterfaceRoles.VIEWER,
  InterfaceRoles.NO_ACCESS,
];

export enum APIContext {
  VIEW_COLUMNS = 'fields',
  FILTERS = 'filters',
  SORTS = 'sorts',
}

export enum SourceRestriction {
  SCHEMA_READONLY = 'is_schema_readonly',
  DATA_READONLY = 'is_data_readonly',
}

export enum ClientType {
  MYSQL = 'mysql2',
  PG = 'pg',
  SQLITE = 'sqlite3',
  VITESS = 'vitess',
  MSSQL = 'mssql',
  ORACLE = 'oracledb',
  SNOWFLAKE = 'snowflake',
  DATABRICKS = 'databricks',
}

export enum SSLUsage {
  No = 'No',
  Allowed = 'Allowed',
  Preferred = 'Preferred',
  Required = 'Required',
  RequiredWithCa = 'Required-CA',
  RequiredWithIdentity = 'Required-Identity',
}

export enum SyncDataType {
  // Database
  NOCODB = 'nocodb',
  MICROSOFT_ACCESS = 'microsoft-access',
  TABLEAU = 'tableau',
  // AI
  OPENAI = 'openai',
  CLAUDE = 'claude',
  OLLAMA = 'ollama',
  GROQ = 'groq',
  // Communication
  SLACK = 'slack',
  DISCORD = 'discord',
  TWILLO = 'twillo',
  MICROSOFT_OUTLOOK = 'microsoft-outlook',
  MICROSOFT_TEAMS = 'microsoft-teams',
  TELEGRAM = 'telegram',
  GMAIL = 'gmail',
  WHATSAPP = 'whatsapp',
  // Project Management
  ASANA = 'asana',
  JIRA = 'jira',
  MIRO = 'miro',
  TRELLO = 'trello',
  // CRM
  SALESFORCE = 'salesforce',
  PIPEDRIVE = 'pipedrive',
  MICROSOFT_DYNAMICS_365 = 'microsoft-dynamics-365',
  ZOHO_CRM = 'zoho-crm',
  // Marketing
  HUBSPOT = 'hubspot',
  MAILCHIMP = 'mailchimp',
  SURVEYMONKEY = 'surveymonkey',
  TYPEFORM = 'typeform',
  // ATS
  WORKDAY = 'workday',
  GREENHOUSE = 'greenhouse',
  LEVER = 'lever',
  // Development
  GITHUB = 'github',
  GITLAB = 'gitlab',
  BITBUCKET = 'bitbucket',
  // Finance
  STRIPE = 'stripe',
  QUICKBOOKS = 'quickbooks',
  // Ticketing
  FRESHDESK = 'freshdesk',
  INTERCOM = 'intercom',
  ZENDESK = 'zendesk',
  HUBSPOT_SERVICE_HUB = 'hubspot-service-hub',
  SALESFORCE_SERVICE_CLOUD = 'salesforce-service-cloud',
  // Storage
  BOX = 'box',
  GOOGLE_DRIVE = 'google-drive',
  DROPBOX = 'dropbox',
  // Others
  APPLE_NUMBERS = 'apple-numbers',
  GOOGLE_CALENDAR = 'google-calendar',
  MICROSOFT_EXCEL = 'microsoft-excel',
  GOOGLE_SHEETS = 'google-sheets',
}

export enum IntegrationCategoryType {
  DATABASE = 'database',
  AI = 'ai',
  COMMUNICATION = 'communication',
  SPREAD_SHEET = 'spread-sheet',
  PROJECT_MANAGEMENT = 'project-management',
  CRM = 'crm',
  MARKETING = 'marketing',
  ATS = 'ats',
  DEVELOPMENT = 'development',
  FINANCE = 'finance',
  TICKETING = 'ticketing',
  STORAGE = 'storage',
  OTHERS = 'others',
  SYNC = 'sync',
  AUTH = 'auth',
}

export enum ViewLockType {
  Personal = 'personal',
  Locked = 'locked',
  Collaborative = 'collaborative',
}

/**
 * How the current request reached the server — the access source recorded on
 * `NcContext.access_source`.
 *
 * `NcContext.is_public` collapses every share surface into one boolean, which
 * cannot express "shared view but not shared base": a shared base is an
 * authenticated pseudo-user that must keep full access, while a shared view is
 * an anonymous surface that must be restricted. This enum keeps the branch the
 * middleware already took, so gates can name the exact surface they restrict.
 *
 * Gates must read POSITIVELY (`access_source === SHARED_VIEW` restricts), since
 * contexts built outside the request middleware (job processors, SCIM strategy,
 * internal model helpers) legitimately leave this unset.
 */
export enum NcAccessSource {
  /** Authenticated user session (incl. API token). The default. */
  USER = 'user',
  SHARED_BASE = 'shared-base',
  SHARED_VIEW = 'shared-view',
  SHARED_FORM = 'shared-form',
  SHARED_DOC = 'shared-doc',
  SHARED_INTERFACE = 'shared-interface',
  SHARED_DASHBOARD = 'shared-dashboard',
}

/** Every source that is a share surface — i.e. everything `is_public` covers. */
export const SHARED_ACCESS_SOURCES = Object.values(NcAccessSource).filter(
  (s) => s !== NcAccessSource.USER
);

/**
 * Share surfaces that publish a single VIEW anonymously. A form is a view, so
 * both get shared-view field semantics: the view's own hidden-field gate plus
 * the LTAR related-table restriction (pk + pv + link display value only).
 * Shared BASE is deliberately absent — it is an authenticated pseudo-user and
 * keeps normal access.
 */
export const SHARED_VIEW_ACCESS_SOURCES = [
  NcAccessSource.SHARED_VIEW,
  NcAccessSource.SHARED_FORM,
];

// Calendar event-display themes — how each event/record is drawn in the grid.
// Persisted per calendar view in `meta.event_display_theme`. `BORDERED` is the
// default (and the only look prior to this feature).
export enum CalendarEventTheme {
  // Bordered chip: border + faint background tint + left colour bar (default).
  BORDERED = 'bordered',
  // Borderless row: colour dot + time + title on a transparent background.
  DOT = 'dot',
  // Whole chip filled with the event accent colour, contrast (white) text.
  SOLID = 'solid',
  // No border/fill — just a thicker left colour bar + text.
  MINIMAL = 'minimal',
  // Plain text with the time rendered as a small colour pill/badge.
  PILL = 'pill',
}

export const CALENDAR_EVENT_THEMES = Object.values(CalendarEventTheme);

export const DEFAULT_CALENDAR_EVENT_THEME = CalendarEventTheme.BORDERED;

export enum PublicAttachmentScope {
  WORKSPACEPICS = 'workspacePics',
  PROFILEPICS = 'profilePics',
  ORGANIZATIONPICS = 'organizationPics',
  OAUTHCLIENTS = 'oauthClients',
  WHITELABEL = 'whiteLabel',
  MARKETPLACE = 'marketplacePics',
}

export enum IconType {
  IMAGE = 'IMAGE',
  EMOJI = 'EMOJI',
  ICON = 'ICON',
}

export enum NcApiVersion {
  V1,
  V2,
  V3,
}

export enum HookOperationCode {
  insert = 1 << 0, // 1
  update = 1 << 1, // 2
  delete = 1 << 2, // 4
  trigger = 1 << 3, // 8
  // Comment-source operations (event = 'comment') reuse the insert/update/delete
  // bits above for add/edit/delete (same semantics as records, fields and
  // views). resolve/reopen have no record equivalent, so they get their own bits.
  resolved = 1 << 4, // 16
  reopened = 1 << 5, // 32
}

export enum WebhookActions {
  INSERT = 'insert',
  UPDATE = 'update',
  DELETE = 'delete',
  // Comment-source actions without a record equivalent. Comment add/edit/delete
  // reuse INSERT/UPDATE/DELETE above.
  RESOLVED = 'resolved',
  REOPENED = 'reopened',
}

export enum WebhookEvents {
  AFTER = 'after',
  BEFORE = 'before',
  MANUAL = 'manual',
  VIEW = 'view',
  FIELD = 'field',
  COMMENT = 'comment',
}

export enum ViewSettingOverrideOptions {
  FIELD_VISIBILITY = 'fieldVisibility',
  FIELD_ORDER = 'fieldOrder',
  COLUMN_WIDTH = 'columnWidth',
  ROW_HEIGHT = 'rowHeight',
  FILTER_CONDITION = 'filterCondition',
  SORT = 'sort',
  GROUP = 'group',
  ROW_COLORING = 'rowColoring',
}

export enum MetaEventType {
  COLUMN_ADDED = 'COLUMN_ADDED',
  COLUMN_UPDATED = 'COLUMN_UPDATED',
  COLUMN_DELETED = 'COLUMN_DELETED',
  // a table's display value moved to another column
  COLUMN_PRIMARY_UPDATED = 'COLUMN_PRIMARY_UPDATED',
  HOOK_DELETED = 'HOOK_DELETED',
  FILTER_CREATED = 'FILTER_CREATED',
  FILTER_UPDATED = 'FILTER_UPDATED',
  FILTER_DELETED = 'FILTER_DELETED',
  VIEW_UPDATED = 'VIEW_UPDATED',
  VIEW_DELETED = 'VIEW_DELETED',
  TABLE_DELETED = 'TABLE_DELETED',
}

export enum MetaEntityType {
  BASE = 'BASE',
  TABLE = 'TABLE',
  COLUMN = 'COLUMN',
  VIEW = 'VIEW',
  FILTER = 'FILTER',
  SORT = 'SORT',
  VIEW_ROW_COLOR = 'VIEW_ROW_COLOR',
}

export enum MapProvider {
  OPENSTREETMAP = 'openstreetmap',
  STADIAMAP = 'stadiamap',
  STADIAMAP_APIKEY = 'stadiamap_apikey',
}

/** Default org ID for on-prem deployments */
export const NC_DEFAULT_ORG_ID = 'org_default';

export enum OperationSource {
  AT_IMPORT = 'at_import',
  HOOKS = 'hooks',
  EXTERNAL_DBS = 'external_dbs',
  ATTACHMENTS = 'attachments',
  SSO = 'sso',
  MIGRATION = 'migration',
  WORKFLOW = 'workflow',
  PLUGINS = 'plugins',
  SYNC = 'sync',
  // Editor-accessible "fetch via URL" data import (axiosRequestMake).
  // Kept separate from HOOKS so the webhook SSRF bypass (NC_ALLOW_LOCAL_HOOKS)
  // does not also loosen the lower-privilege data-import path.
  DATA_IMPORT = 'data_import',
  // A customer's HashiCorp Vault or Conjur, often on a private network.
  VAULTS = 'vaults',
  // Attachment URLs from anonymous requests (public forms, shared bases):
  // only NC_ALLOW_LOCAL_ATTACHMENTS=all opens private addresses to them.
  PUBLIC_ATTACHMENTS = 'public_attachments',
}

/**
 * How a sort orders a SingleSelect field. A sort without one is alphabetical.
 */
export enum SortOrderBy {
  ALPHABETICAL = 'alphabetical',
  OPTION_ORDER = 'option_order',
}
