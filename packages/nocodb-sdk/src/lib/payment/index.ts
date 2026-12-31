import type { ProjectRoles } from '~/lib/enums';

export enum PlanLimitTypes {
  LIMIT_FREE_WORKSPACE = 'limit_free_workspace',
  // Per user, Cloud Free workspaces only: active memberships, and workspaces
  // created in the last 30 days (deleted ones included).
  LIMIT_FREE_WORKSPACE_MEMBERSHIP = 'limit_free_workspace_membership',
  LIMIT_FREE_WORKSPACE_CREATE_30D = 'limit_free_workspace_create_30d',
  LIMIT_EDITOR = 'limit_editor',
  LIMIT_COMMENTER = 'limit_commenter',
  LIMIT_APP_SEAT = 'limit_app_seat',
  LIMIT_FREE_APP_SEAT = 'limit_free_app_seat',

  LIMIT_API_PER_SECOND = 'limit_api_per_second',
  LIMIT_AI_TOKEN = 'limit_ai_token',
  LIMIT_API_CALL = 'limit_api_call',
  // Per-record audit/change history (the record "Audits" tab in the expanded form).
  LIMIT_RECORD_AUDIT_RETENTION = 'limit_record_audit_retention',
  // Workspace/base audit log feature (FEATURE_AUDIT_WORKSPACE). Distinct from
  // record audit — gated Scale+, so lower tiers carry 0 (inert).
  LIMIT_WORKSPACE_AUDIT_RETENTION = 'limit_workspace_audit_retention',
  // Automations and workflows share a single run budget + a single
  // execution-log retention limit (LIMIT_WORKFLOW_RUN / LIMIT_WORKFLOW_RETENTION
  // were merged in here). Retention governs the automation_executions log.
  LIMIT_AUTOMATION_RUN = 'limit_automation_run',
  LIMIT_AUTOMATION_RETENTION = 'limit_automation_retention',
  // Recipients emailed by workflows, scripts and agents per UTC day.
  LIMIT_AUTOMATION_EMAIL_PER_DAY = 'limit_automation_email_per_day',
  // To, CC and BCC of one such email.
  LIMIT_AUTOMATION_EMAIL_RECIPIENTS = 'limit_automation_email_recipients',
  LIMIT_WEBHOOK_PER_WORKSPACE = 'limit_webhook',
  LIMIT_EXTENSION_PER_WORKSPACE = 'limit_extension',
  LIMIT_SNAPSHOT_PER_WORKSPACE = 'limit_snapshot',
  LIMIT_STORAGE_PER_WORKSPACE = 'limit_storage',
  LIMIT_RECORD_PER_WORKSPACE = 'limit_record',
  LIMIT_BASE_PER_WORKSPACE = 'limit_base',
  LIMIT_EXTERNAL_SOURCE_PER_WORKSPACE = 'limit_external_source',
  LIMIT_TABLE_PER_BASE = 'limit_table_per_base',
  LIMIT_COLUMN_PER_TABLE = 'limit_column_per_table',
  LIMIT_WEBHOOK_PER_TABLE = 'limit_webhook_per_table',
  LIMIT_VIEW_PER_TABLE = 'limit_view_per_table',
  LIMIT_FILTER_PER_VIEW = 'limit_filter_per_view',
  LIMIT_SORT_PER_VIEW = 'limit_sort_per_view',
  LIMIT_ATTACHMENTS_IN_CELL = 'limit_attachments_in_cell',
  LIMIT_SCRIPT_PER_WORKSPACE = 'limit_script',
  LIMIT_AGENT_PER_WORKSPACE = 'limit_agent',
  LIMIT_DASHBOARD_PER_WORKSPACE = 'limit_dashboard',
  LIMIT_INTERFACE_PER_WORKSPACE = 'limit_interface',
  LIMIT_INTERFACE_PAGE_PER_INTERFACE = 'limit_interface_page',
  LIMIT_WORKFLOW_PER_BASE = 'limit_workflow_per_base',
  LIMIT_TEAM_MANAGEMENT = 'limit_team_management',
  LIMIT_RLS_POLICIES_PER_TABLE = 'limit_rls_policies_per_table',
  LIMIT_DOCUMENT_PAGE_PER_BASE = 'limit_document_page_per_base',
  LIMIT_DOCS_PAGE_SIZE_KB = 'limit_docs_page_size_kb',
  LIMIT_DOC_REVISION_HISTORY_DAYS = 'limit_doc_revision_history_days',
  LIMIT_WORKSPACE = 'limit_workspace',
  LIMIT_TRASH_RETENTION = 'limit_trash_retention',
  LIMIT_AI_INTEGRATIONS = 'limit_ai_integrations',
  LIMIT_CREDITS = 'limit_credits',
  LIMIT_CREDITS_PER_SEAT = 'limit_credits_per_seat',
  LIMIT_ENVIRONMENTS_PER_BASE = 'limit_environments_per_base',
  // Custom MCP servers (a URL a person adds) each member can use in the workspace.
  LIMIT_CUSTOM_CONNECTOR = 'limit_custom_connector',
}

export enum PlanFeatureTypes {
  FEATURE_AI = 'feature_ai',
  FEATURE_AI_INTEGRATIONS = 'feature_ai_integrations',
  FEATURE_AT_MENTION = 'feature_at_mention',
  FEATURE_AUDIT_WORKSPACE = 'feature_audit_workspace',
  FEATURE_COMMENT_RESOLVE = 'feature_comment_resolve',
  FEATURE_COMMENT_ATTACHMENTS = 'feature_comment_attachments',
  FEATURE_CUSTOM_URL = 'feature_custom_url',
  FEATURE_DISCUSSION_MODE = 'feature_discussion_mode',
  FEATURE_EXTENSIONS = 'feature_extensions',
  FEATURE_FILE_MODE = 'feature_file_mode',
  FEATURE_FORM_URL_REDIRECTION = 'feature_form_url_redirection',
  FEATURE_FORM_CUSTOM_LOGO = 'feature_form_custom_logo',
  FEATURE_FORM_CUSTOM_SUBMIT_LABEL = 'feature_form_custom_submit_label',
  FEATURE_FORM_SCHEDULING = 'feature_form_scheduling',
  FEATURE_FORM_FIELD_ON_CONDITION = 'feature_form_field_on_condition',
  FEATURE_FORM_FIELD_VALIDATION = 'feature_form_field_validation',
  FEATURE_GROUP_BY_AGGREGATIONS = 'feature_group_by_aggregations',
  FEATURE_HIDE_BRANDING = 'feature_hide_branding',
  FEATURE_LTAR_LIMIT_SELECTION_BY_FILTER = 'feature_ltar_limit_selection_by_filter',
  FEATURE_LOOKUP_LIMIT_RECORDS_BY_FILTER = 'feature_lookup_limit_records_by_filter',
  FEATURE_ROLLUP_LIMIT_RECORDS_BY_FILTER = 'feature_rollup_limit_records_by_filter',
  FEATURE_PERSONAL_VIEWS = 'feature_personal_views',
  FEATURE_SSO = 'feature_sso',
  FEATURE_USER_FIELD_NOTIFY = 'feature_user_field_notify',
  FEATURE_WEBHOOK_CUSTOM_PAYLOAD = 'feature_webhook_custom_payload',
  FEATURE_WORKSPACE_CUSTOM_LOGO = 'feature_workspace_custom_logo',
  FEATURE_CURRENT_USER_FILTER = 'feature_current_user_filter',
  FEATURE_ROW_COLOUR = 'feature_row_colour',
  FEATURE_CELL_COLOUR = 'feature_cell_colour',
  FEATURE_PERCENT_PROGRESS_COLOR = 'feature_percent_progress_color',
  FEATURE_TABLE_AND_FIELD_PERMISSIONS = 'feature_table_and_field_permissions',
  FEATURE_PRIVATE_BASES = 'feature_private_bases',
  FEATURE_API_MEMBER_MANAGEMENT = 'feature_api_member_management',
  FEATURE_TEAM_MANAGEMENT = 'feature_team_management',
  FEATURE_API_SCRIPT_MANAGEMENT = 'feature_api_script_management',
  FEATURE_API_DASHBOARD_V3 = 'feature_api_dashboard_v3',
  FEATURE_API_VIEW_V3 = 'feature_api_view_v3',
  FEATURE_API_WEBHOOK_V3 = 'feature_api_webhook_v3',
  FEATURE_MCP_SCRIPT = 'feature_mcp_script',
  FEATURE_MCP_WEBHOOK = 'feature_mcp_webhook',
  FEATURE_CALENDAR_RANGE = 'feature_calendar_range',
  FEATURE_AI_PROMPT_FIELD = 'feature_ai_prompt_field',
  FEATURE_AI_BUTTON_FIELD = 'feature_ai_button_field',
  FEATURE_BUTTON_VISIBILITY = 'feature_button_visibility',
  FEATURE_COLOUR_FIELD = 'feature_colour_field',
  FEATURE_DUPLICATE_TABLE_TO_OTHER_BASE = 'feature_duplicate_table_to_other_base',
  FEATURE_DUPLICATE_TABLE_TO_OTHER_WS = 'feature_duplicate_table_to_other_ws',
  FEATURE_COPY_VIEW_SETTING_FROM_OTHER = 'feature_copy_view_setting_other',
  FEATURE_CARD_FIELD_HEADER_VISIBILITY = 'feature_card_field_header_visibility',
  FEATURE_SCIM = 'feature_scim',
  FEATURE_SYNC = 'feature_sync',
  FEATURE_TABLE_SYNC = 'feature_table_sync',
  FEATURE_TABLE_SYNC_AUTO = 'feature_table_sync_auto',
  FEATURE_CUSTOM_SYNC = 'feature_custom_sync',
  FEATURE_SYNC_15_MIN = 'feature_sync_15_min',
  FEATURE_UNIQUE = 'feature_unique',
  FEATURE_LOOKUP_SORT_LIMIT = 'feature_lookup_sort_limit',
  FEATURE_TOGGLE_FILTER = 'feature_toggle_filter',
  FEATURE_TOGGLE_GROUPBY = 'feature_toggle_groupby',
  FEATURE_TOGGLE_SORT = 'feature_toggle_sort',
  FEATURE_PINNED_FILTER = 'feature_pinned_filter',
  FEATURE_UUID_FIELD = 'feature_uuid_field',
  FEATURE_AUTONUMBER_FIELD = 'feature_autonumber_field',
  FEATURE_RECORD_TEMPLATES = 'feature_record_templates',
  FEATURE_RLS = 'feature_rls',
  FEATURE_VIEW_SECTIONS = 'feature_view_sections',
  FEATURE_BASE_SECTIONS = 'feature_base_sections',
  FEATURE_MAP_VIEW = 'feature_map_view',
  FEATURE_LIST_VIEW = 'feature_list_view',
  FEATURE_TEAM_HIERARCHY = 'feature_team_hierarchy',
  FEATURE_MFA = 'feature_mfa',
  FEATURE_FORCE_2FA = 'feature_force_2fa',
  FEATURE_TIMELINE_VIEW = 'feature_timeline_view',
  FEATURE_GANTT_VIEW = 'feature_gantt_view',
  FEATURE_AI_CHAT = 'feature_ai_chat',
  /** Core Documents feature (create/view/edit). Do not conflate with FEATURE_DOCS_APIS (V3 API access only). */
  FEATURE_DOCS = 'feature_docs',
  FEATURE_DOCS_APIS = 'feature_docs_apis',
  FEATURE_DOCS_INLINE_COMMENTS = 'feature_docs_inline_comments',
  FEATURE_DOCS_EXPORT_PDF = 'feature_docs_export_pdf',
  FEATURE_DOCS_PUBLIC_SHARE = 'feature_docs_public_share',
  FEATURE_DOCUMENT_PERMISSIONS = 'feature_document_permissions',
  FEATURE_DOC_AI = 'feature_doc_ai',
  /** Live co-editing of long-form fields (script source, Long Text, SmartText). */
  FEATURE_REALTIME_CO_EDITING = 'feature_realtime_co_editing',
  FEATURE_DATE_DEPENDENCY = 'feature_date_dependency',
  FEATURE_API_COMMENT_V3 = 'feature_api_comment_v3',
  FEATURE_API_WORKFLOW_MANAGEMENT = 'feature_api_workflow_management',
  /** Workflow builder (Automations). Node-level tiers live in workflowNodeHelpers. */
  FEATURE_WORKFLOWS = 'feature_workflows',
  FEATURE_BASE_VARIABLES = 'feature_base_variables',
  /** Sandbox (branch & merge for a base). Cloud: Scale+. On-prem: Enterprise add-on only. */
  // Stored key — persisted in every plan row's meta. Renaming it is a data
  // migration for zero gain; only the display copy uses Environments wording.
  FEATURE_SANDBOX = 'feature_sandbox',
  /** On-prem: core EE capability flag — true for all paid plans, false for free */
  FEATURE_EE_CORE = 'feature_ee_core',
  FEATURE_TRASH_SETTINGS = 'feature_trash_settings',
  FEATURE_FORM_GRID_LAYOUT = 'feature_form_grid_layout',
  FEATURE_TABLE_VISIBILITY = 'feature_table_visibility',
  FEATURE_FIELD_VISIBILITY = 'feature_field_visibility',
  FEATURE_BOOKMARKS = 'feature_bookmarks',
  FEATURE_MSSQL = 'feature_mssql',
  FEATURE_ORACLE = 'feature_oracle',
  /** Enterprise Vaults: source integration credentials from a customer-owned
   * secrets manager (AWS Secrets Manager, HashiCorp Vault, …). Sold only as the
   * Enterprise add-on on both ladders (see AddonDefinitions.ADDON_ENTERPRISE_VAULTS). */
  FEATURE_ENTERPRISE_VAULTS = 'feature_enterprise_vaults',
  /** On-prem: run sandboxes on your own Docker host with nc-compute-lite. Sold only as the Compute Lite add-on (Scale+) — never granted by a plan tier (see AddonDefinitions.ADDON_COMPUTE_LITE). */
  FEATURE_COMPUTE_LITE = 'feature_compute_lite',
  /** Interfaces (Interface Designer): page-based shareable apps on base data */
  FEATURE_INTERFACES = 'feature_interfaces',
  FEATURE_INTERFACE_TABLE_MULTI_VIZ = 'feature_interface_table_multi_viz',
  FEATURE_INTERFACE_METRIC_COLOR_CONDITIONS = 'feature_interface_metric_color_conditions',
  FEATURE_INTERFACE_PIVOT_WIDGET = 'feature_interface_pivot_widget',
  FEATURE_INTERFACE_VIEW_WIDGET = 'feature_interface_view_widget',
  FEATURE_INTERFACE_IFRAME_WIDGET = 'feature_interface_iframe_widget',
  FEATURE_INTERFACE_USER_FILTERS = 'feature_interface_user_filters',
  FEATURE_INTERFACE_TOOLBAR_TOGGLES = 'feature_interface_toolbar_toggles',
  FEATURE_INTERFACE_DRAFTS = 'feature_interface_drafts',
  FEATURE_INTERFACE_PREVIEW_AS = 'feature_interface_preview_as',
  FEATURE_INTERFACE_ACCESS_CONTROL = 'feature_interface_access_control',
  FEATURE_INTERFACE_RECORD_REVIEW = 'feature_interface_record_review',
  FEATURE_INTERFACE_OVERVIEW = 'feature_interface_overview',
  FEATURE_INTERFACE_PAGE_ACCESS_CONTROL = 'feature_interface_page_access_control',
  FEATURE_INTERFACE_BUTTON_VISIBILITY = 'feature_interface_button_visibility',
  /** On-prem (white-label add-on, Scale+): instance-wide white-labeling (logo, product name, brand color, favicon) */
  FEATURE_WHITE_LABEL = 'feature_white_label',
  /** Scheduled (periodic) base snapshots. Sold only as the Enterprise add-on on both ladders — never granted by a plan tier (see AddonDefinitions.ADDON_SCHEDULED_SNAPSHOTS). */
  FEATURE_SCHEDULED_SNAPSHOTS = 'feature_scheduled_snapshots',
  FEATURE_APP = 'feature_app',
  /** Private GitHub repos for app source sync; Free pushes public only. */
  FEATURE_APP_PRIVATE_REPO = 'feature_app_private_repo',
  FEATURE_APP_EXTERNAL_DATA = 'feature_app_external_data',
  /** Clean app URL without the random suffix (`<slug>` vs `<slug>-<suffix>`). Enterprise-only. */
  FEATURE_APP_VANITY_URL = 'feature_app_vanity_url',
  /** Serving a published app on the publisher's own domain (`app.acme.com`). */
  FEATURE_APP_CUSTOM_DOMAIN = 'feature_app_custom_domain',
  /** The app's own external API + MCP server, and the tokens that reach them. */
  FEATURE_APP_API = 'feature_app_api',
  /** Use of the built-in Staging environment (Production is always free). */
  FEATURE_STAGING_ENVIRONMENT = 'feature_staging_environment',
  /** Creating custom environments (beyond Production/Staging). */
  FEATURE_CUSTOM_ENVIRONMENT = 'feature_custom_environment',
  /** Per-user credentials on OAuth auth integrations (each user connects their own account). */
  FEATURE_PER_USER_CREDENTIALS = 'feature_per_user_credentials',
  /**
   * Migrating a base OUT to another NocoDB instance (POST /api/v2/meta/migrate/:baseId).
   * On-prem: enabled on every tier including Free — self-hosted users own their data.
   * Cloud: disabled on every tier and never sold; granted per workspace/org through
   * `subscription.meta.plan_meta` for customers moving to paid on-prem.
   * Does not gate inbound import — that is FEATURE_EE_CORE.
   */
  FEATURE_MIGRATE_BASE_EXPORT = 'feature_migrate_base_export',

  /** Configured, autonomous agents in a base — the Agents vertical. */
  FEATURE_AGENTS = 'feature_agents',

  /** App Factory — coding agents dispatched against a workspace's source-control repos. */
  FEATURE_APP_FACTORY = 'feature_app_factory',

  /** Editing a workspace's skills policy: which repos, and whether personal catalogs load. */
  FEATURE_SKILLS_GOVERNANCE = 'feature_skills_governance',
  /** Org-scope skills, org policy over every workspace, inventory and load reporting. */
  FEATURE_SKILLS_ORG = 'feature_skills_org',
  /** Adding workspace and org connectors and setting a connector policy. */
  FEATURE_CONNECTORS_GOVERNANCE = 'feature_connectors_governance',

  /** Shared form views can require the submitter to sign in. */
  FEATURE_FORM_REQUIRE_SIGNIN = 'feature_form_require_signin',

  /** Search across every field of a table, and across a workspace's records in ⌘K. */
  FEATURE_GLOBAL_SEARCH = 'feature_global_search',

  /** Importing a Notion workspace into a new base. */
  FEATURE_NOTION_IMPORT = 'feature_notion_import',
}

export enum PlanAddonTypes {
  ADDON_SCIM = 'addon_scim',
  ADDON_WHITE_LABEL = 'addon_white_label',
  ADDON_MSSQL = 'addon_mssql',
  ADDON_SANDBOX = 'addon_sandbox',
  ADDON_ORACLE = 'addon_oracle',
  ADDON_SCHEDULED_SNAPSHOTS = 'addon_scheduled_snapshots',
  ADDON_ENTERPRISE_VAULTS = 'addon_enterprise_vaults',
  ADDON_COMPUTE_LITE = 'addon_compute_lite',
}

export enum PlanTitles {
  FREE = 'Free',
  PLUS = 'Plus',
  BUSINESS = 'Business',
  SCALE = 'Scale',
  ENTERPRISE = 'Enterprise',
}

export enum OnPremPlanTitles {
  FREE = 'Free',
  SELF_HOSTED_BUSINESS = 'Self-hosted Business',
  SELF_HOSTED_SCALE = 'Self-hosted Scale',
  SELF_HOSTED_ENTERPRISE = 'Self-hosted Enterprise',
}

export enum PlanPriceLookupKeys {
  PLUS_MONTHLY = 'plus_monthly',
  PLUS_YEARLY = 'plus_yearly',
  BUSINESS_MONTHLY = 'business_monthly',
  BUSINESS_YEARLY = 'business_yearly',
  SCALE_MONTHLY = 'scale_monthly',
  SCALE_YEARLY = 'scale_yearly',
}

export enum V2PlanPriceLookupKeys {
  PLUS_MONTHLY = 'v2_plus_monthly',
  PLUS_YEARLY = 'v2_plus_yearly',
  BUSINESS_MONTHLY = 'v2_business_monthly',
  BUSINESS_YEARLY = 'v2_business_yearly',
  SCALE_MONTHLY = 'v2_scale_monthly',
  SCALE_YEARLY = 'v2_scale_yearly',
}

export enum AppSeatPriceLookupKeys {
  PLUS_MONTHLY = 'plus_app_seat_monthly',
  PLUS_YEARLY = 'plus_app_seat_yearly',
  BUSINESS_MONTHLY = 'business_app_seat_monthly',
  BUSINESS_YEARLY = 'business_app_seat_yearly',
  SCALE_MONTHLY = 'scale_app_seat_monthly',
  SCALE_YEARLY = 'scale_app_seat_yearly',
  ENTERPRISE_YEARLY = 'private_enterprise_app_seat_yearly',
}

export const SEAT_MODEL_METADATA_KEY = 'nc_seat_model';
export const SEAT_TYPE_METADATA_KEY = 'nc_seat_type';

export const LoyaltyPriceLookupKeyMap = {
  [PlanPriceLookupKeys.PLUS_MONTHLY]: 'loyalty_plus_monthly',
  [PlanPriceLookupKeys.PLUS_YEARLY]: 'loyalty_plus_yearly',
  [PlanPriceLookupKeys.BUSINESS_MONTHLY]: 'loyalty_business_monthly',
  [PlanPriceLookupKeys.BUSINESS_YEARLY]: 'loyalty_business_yearly',
};

export const LoyaltyPriceReverseLookupKeyMap = {
  [LoyaltyPriceLookupKeyMap[PlanPriceLookupKeys.PLUS_MONTHLY]]:
    PlanPriceLookupKeys.PLUS_MONTHLY,
  [LoyaltyPriceLookupKeyMap[PlanPriceLookupKeys.PLUS_YEARLY]]:
    PlanPriceLookupKeys.PLUS_YEARLY,
  [LoyaltyPriceLookupKeyMap[PlanPriceLookupKeys.BUSINESS_MONTHLY]]:
    PlanPriceLookupKeys.BUSINESS_MONTHLY,
  [LoyaltyPriceLookupKeyMap[PlanPriceLookupKeys.BUSINESS_YEARLY]]:
    PlanPriceLookupKeys.BUSINESS_YEARLY,
  // The first Plus loyalty prices (3 seats); they pair with today's Plus prices.
  loyalty_plus_monthly_old: PlanPriceLookupKeys.PLUS_MONTHLY,
  loyalty_plus_yearly_old: PlanPriceLookupKeys.PLUS_YEARLY,
};

export const PlanMeta = {
  [PlanTitles.FREE]: {
    title: PlanTitles.FREE,
    color: 'var(--free-plan-color, #F9F9FA)',
    accent: 'var(--free-plan-accent, #E7E7E9)',
    primary: 'var(--free-plan-primary, #1F293A)',
    bgLight: 'var(--free-plan-bg-light, #F9F9FA)',
    bgDark: 'var(--free-plan-bg-dark, #F4F4F5)',
    border: 'var(--free-plan-border, #E7E7E9)',
    chartFillColor: 'var(--color-gray-500, #6A7184)',
    badgeBgColor: 'var(--free-plan-badge-bg-color, #F4F4F5)',
    badgeTextColor: 'var(--free-plan-badge-text-color, #1F293A)',
    // Static (theme-independent) badge colors — used by upgrade pills that
    // must read identically in light + dark. No CSS var, no dark-mode flip.
    staticBadgeBgColor: '#F4F4F5',
    staticBadgeTextColor: '#1F293A',
  },
  [PlanTitles.PLUS]: {
    title: PlanTitles.PLUS,
    color: 'var(--plus-plan-color, #EDF9FF)',
    accent: 'var(--plus-plan-accent, #AFE5FF)',
    primary: 'var(--plus-plan-primary, #207399)',
    bgLight: 'var(--plus-plan-bg-light, #EDF9FF)',
    bgDark: 'var(--plus-plan-bg-dark, #D7F2FF)',
    border: 'var(--plus-plan-border, #AFE5FF)',
    chartFillColor: 'var(--plus-plan-chart-fill-color, #207399)',
    badgeBgColor: 'var(--plus-plan-badge-bg-color, #D7F2FF)',
    badgeTextColor: 'var(--plus-plan-badge-text-color, #207399)',
    staticBadgeBgColor: '#D7F2FF',
    staticBadgeTextColor: '#207399',
  },
  [PlanTitles.BUSINESS]: {
    title: PlanTitles.BUSINESS,
    color: 'var(--business-plan-color, #FAF5FF)',
    accent: 'var(--business-plan-accent, #FEB0E8)',
    primary: 'var(--business-plan-primary, #972377)',
    bgLight: 'var(--business-plan-bg-light, #FFEEFB)',
    bgDark: 'var(--business-plan-bg-dark, #FED8F4)',
    border: 'var(--business-plan-border, #FEB0E8)',
    chartFillColor: 'var(--business-plan-chart-fill-color, #972377)',
    badgeBgColor: 'var(--business-plan-badge-bg-color, #FFF0FB)',
    badgeTextColor: 'var(--business-plan-badge-text-color, #C44DA0)',
    staticBadgeBgColor: '#FFF0FB',
    staticBadgeTextColor: '#C44DA0',
  },
  [PlanTitles.SCALE]: {
    title: PlanTitles.SCALE,
    color: 'var(--scale-plan-color, #EEEFFD)',
    accent: 'var(--scale-plan-accent, #D4D5F9)',
    primary: 'var(--scale-plan-primary, #5B5DEF)',
    bgLight: 'var(--scale-plan-bg-light, #EEEFFD)',
    bgDark: 'var(--scale-plan-bg-dark, #DCDEFA)',
    border: 'var(--scale-plan-border, #D4D5F9)',
    chartFillColor: 'var(--scale-plan-chart-fill-color, #5B5DEF)',
    badgeBgColor: 'var(--scale-plan-badge-bg-color, #EEEFFD)',
    badgeTextColor: 'var(--scale-plan-badge-text-color, #5B5DEF)',
    staticBadgeBgColor: '#EEEFFD',
    staticBadgeTextColor: '#5B5DEF',
  },
  [PlanTitles.ENTERPRISE]: {
    title: PlanTitles.ENTERPRISE,
    color: 'var(--enterprise-plan-color, #EAF7F7)',
    accent: 'var(--enterprise-plan-accent, #8FC8C8)',
    primary: 'var(--enterprise-plan-primary, #0D5A5A)',
    bgLight: 'var(--enterprise-plan-bg-light, #EAF7F7)',
    bgDark: 'var(--enterprise-plan-bg-dark, #CFEAEA)',
    border: 'var(--enterprise-plan-border, #8FC8C8)',
    chartFillColor: 'var(--enterprise-plan-chart-fill-color, #0D5A5A)',
    badgeBgColor: 'var(--enterprise-plan-badge-bg-color, #CFEAEA)',
    badgeTextColor: 'var(--enterprise-plan-badge-text-color, #0D5A5A)',
    staticBadgeBgColor: '#CFEAEA',
    staticBadgeTextColor: '#0D5A5A',
  },
} as const;

export const PlanOrder = {
  [PlanTitles.FREE]: 0,
  [PlanTitles.PLUS]: 1,
  [PlanTitles.BUSINESS]: 2,
  [PlanTitles.SCALE]: 3,
  [PlanTitles.ENTERPRISE]: 4,
};

export const PlanOrderToPlan = Object.entries(PlanOrder).reduce(
  (acc, [plan, order]) => {
    acc[order] = plan as PlanTitles;
    return acc;
  },
  {} as Record<string, PlanTitles>
);

export const HigherPlan = {
  [PlanTitles.FREE]: PlanTitles.PLUS,
  [PlanTitles.PLUS]: PlanTitles.BUSINESS,
  [PlanTitles.BUSINESS]: PlanTitles.SCALE,
  [PlanTitles.SCALE]: PlanTitles.ENTERPRISE,
} as Record<string, PlanTitles>;

export const GRACE_PERIOD_DURATION = 14;

export const LOYALTY_GRACE_PERIOD_END_DATE = '2025-09-03';

export const SEAT_PRICE_CAP = 9;

export const LOYALTY_SEAT_PRICE_CAP = 4;

// ---------------------------------------------------------------------------
// Seat model — uncapped by default, with a per-plan minimum.
// Direction: moving away from the per-seat cap entirely. The cap below is a
// LEGACY override confined to Plus & Business; new plans must NOT be added.
// ---------------------------------------------------------------------------

// Minimum billable seats per plan. Plans not listed default to 1 — Plus and
// Business intentionally use 1 (their effective floor is governed by
// LegacySeatPriceCap, not a minimum).
export const PlanMinSeats: Partial<Record<PlanTitles, number>> = {
  [PlanTitles.SCALE]: 3,
};

export const getMinSeats = (title?: PlanTitles | string): number =>
  PlanMinSeats[title as PlanTitles] ?? 1;

// LEGACY per-seat price cap — ONLY Plus & Business. Default = uncapped (null).
export const LegacySeatPriceCap: Partial<Record<PlanTitles, number>> = {
  [PlanTitles.PLUS]: SEAT_PRICE_CAP,
  [PlanTitles.BUSINESS]: SEAT_PRICE_CAP,
};

export const getSeatPriceCap = (title?: PlanTitles | string): number | null =>
  LegacySeatPriceCap[title as PlanTitles] ?? null;

export type SeatModel = 'legacy' | 'v2';
export type SeatType = 'full' | 'app' | 'free';

export const SEAT_PRICING_V2_CUTOFF = '2027-03-01T00:00:00.000Z';

export type SeatPricingNoticeKind =
  | 'announce'
  | 'renewal_reminder'
  | 'switch_reminder';

export interface SeatPricingNotice {
  switch_at: string;
  plan_title: string;
  period: 'month' | 'year';
  current_monthly_cents: number;
  new_monthly_cents: number;
  delta_monthly_cents: number;
  variant: 'increase' | 'info' | 'discount';
  // Set for a discounted move: what they pay per month after the discount.
  discounted_monthly_cents?: number;
  // How long the discount lasts from the switch.
  discount_months?: number;
  docs_url: string;
}
export const APP_SEAT_BUNDLE_SIZE = 3;

const SEAT_PLAN_SLUGS: Record<string, string> = {
  [PlanTitles.PLUS]: 'plus',
  [PlanTitles.BUSINESS]: 'business',
  [PlanTitles.SCALE]: 'scale',
};

export function seatPriceLookupKeys(
  title: PlanTitles | string,
  period: 'month' | 'year',
  model: SeatModel
): { base: string; appBundle: string | null } | null {
  const slug = SEAT_PLAN_SLUGS[title];
  if (!slug) return null;
  const suffix = period === 'year' ? 'yearly' : 'monthly';
  return model === 'v2'
    ? { base: `v2_${slug}_${suffix}`, appBundle: `${slug}_app_seat_${suffix}` }
    : { base: `${slug}_${suffix}`, appBundle: null };
}

type PlanLimitMeta = Partial<Record<PlanLimitTypes, number>>;

// Final chargeable seats: floor at the plan minimum, then cap only if the
// plan still carries a legacy cap (v2 has no cap). Uncapped plans charge every seat.
export const getChargeableSeats = (
  title: PlanTitles | string,
  rawSeats: number | undefined,
  model: SeatModel = 'legacy'
): number => {
  const seats = Math.max(rawSeats ?? 0, getMinSeats(title));
  const cap = model === 'v2' ? null : getSeatPriceCap(title);
  return cap == null ? seats : Math.min(seats, cap);
};

export const getBillableAppSeats = (
  planMeta: PlanLimitMeta | undefined,
  rawAppSeats: number
): number => {
  const free = planMeta?.[PlanLimitTypes.LIMIT_FREE_APP_SEAT] ?? 0;
  if (free === -1) return 0;
  return Math.max(rawAppSeats - free, 0);
};

export const getAppSeatBundles = (billableAppSeats: number): number =>
  Math.ceil(billableAppSeats / APP_SEAT_BUNDLE_SIZE);

// Stripe bills app seats per seat in whole packs: its item quantity is seats, ours is packs.
export const appSeatQuantity = (bundles: number): number =>
  bundles * APP_SEAT_BUNDLE_SIZE;

export const bundlesOfAppQuantity = (quantity: number): number =>
  Math.ceil(quantity / APP_SEAT_BUNDLE_SIZE);

export const isAppSeatCapExceeded = (
  planMeta: PlanLimitMeta | undefined,
  rawAppSeats: number
): boolean => {
  const cap = planMeta?.[PlanLimitTypes.LIMIT_APP_SEAT] ?? -1;
  return cap !== -1 && rawAppSeats > cap;
};

export interface SeatCountResponse {
  count: number;
  app_seat_count: number;
  billable_app_seat_count: number | null;
  app_seat_bundles: number | null;
  free_app_seats: number | null;
  app_seat_cap: number | null;
  seat_model: SeatModel;
  change_seat_model: SeatModel;
  // What Stripe bills this period; set only while paid seats are reserved until renewal (v2).
  paid_seat_count: number | null;
  paid_app_bundles: number | null;
  renews_at: string | null;
}

export const PlanLimitUpgradeMessages: Record<PlanLimitTypes, string> = {
  [PlanLimitTypes.LIMIT_FREE_WORKSPACE]: 'to add more workspaces.',
  [PlanLimitTypes.LIMIT_FREE_WORKSPACE_MEMBERSHIP]:
    'to join more Free workspaces.',
  [PlanLimitTypes.LIMIT_FREE_WORKSPACE_CREATE_30D]:
    'to create more Free workspaces this month.',
  [PlanLimitTypes.LIMIT_EDITOR]: 'to add more workspace seats.',
  [PlanLimitTypes.LIMIT_COMMENTER]: 'to add more read-only users.',
  [PlanLimitTypes.LIMIT_APP_SEAT]: 'to add more app seats.',
  [PlanLimitTypes.LIMIT_FREE_APP_SEAT]: 'to get more free app seats.',
  [PlanLimitTypes.LIMIT_API_PER_SECOND]:
    'due to reaching the API per second limit.',
  [PlanLimitTypes.LIMIT_AI_TOKEN]: 'due to reaching the AI token usage limit.',
  [PlanLimitTypes.LIMIT_API_CALL]: 'due to reaching the API call limit.',
  [PlanLimitTypes.LIMIT_RECORD_AUDIT_RETENTION]:
    'to increase record audit retention.',
  [PlanLimitTypes.LIMIT_WORKSPACE_AUDIT_RETENTION]:
    'to increase workspace audit log retention.',
  [PlanLimitTypes.LIMIT_AUTOMATION_RUN]: 'to run more automations.',
  [PlanLimitTypes.LIMIT_AUTOMATION_EMAIL_PER_DAY]:
    'to send more automation emails.',
  [PlanLimitTypes.LIMIT_AUTOMATION_EMAIL_RECIPIENTS]:
    'to add more recipients to an email.',
  [PlanLimitTypes.LIMIT_AUTOMATION_RETENTION]:
    'to increase automation retention.',
  [PlanLimitTypes.LIMIT_WEBHOOK_PER_WORKSPACE]: 'to add more webhooks.',
  [PlanLimitTypes.LIMIT_EXTENSION_PER_WORKSPACE]: 'to add more extensions.',
  [PlanLimitTypes.LIMIT_SNAPSHOT_PER_WORKSPACE]:
    'due to reaching the snapshot limit.',
  [PlanLimitTypes.LIMIT_STORAGE_PER_WORKSPACE]:
    'due to reaching the storage limit.',
  [PlanLimitTypes.LIMIT_RECORD_PER_WORKSPACE]:
    'as the record limit has been reached.',
  [PlanLimitTypes.LIMIT_BASE_PER_WORKSPACE]: 'to add more bases.',
  [PlanLimitTypes.LIMIT_EXTERNAL_SOURCE_PER_WORKSPACE]:
    'to connect more external sources.',
  [PlanLimitTypes.LIMIT_TABLE_PER_BASE]: 'to add more tables in a base.',
  [PlanLimitTypes.LIMIT_COLUMN_PER_TABLE]: 'to add more columns in a table.',
  [PlanLimitTypes.LIMIT_WEBHOOK_PER_TABLE]: 'to add more table-level webhooks.',
  [PlanLimitTypes.LIMIT_VIEW_PER_TABLE]: 'to add more views in a table.',
  [PlanLimitTypes.LIMIT_FILTER_PER_VIEW]: 'to add more filters in a view.',
  [PlanLimitTypes.LIMIT_SORT_PER_VIEW]: 'to add more sort rules in a view.',
  [PlanLimitTypes.LIMIT_ATTACHMENTS_IN_CELL]:
    'to add more attachments in a cell.',
  [PlanLimitTypes.LIMIT_SCRIPT_PER_WORKSPACE]:
    'to add more scripts in a workspace.',
  [PlanLimitTypes.LIMIT_AGENT_PER_WORKSPACE]:
    'to add more agents in a workspace.',
  [PlanLimitTypes.LIMIT_DASHBOARD_PER_WORKSPACE]:
    'to add more dashboards in a workspace.',
  [PlanLimitTypes.LIMIT_INTERFACE_PER_WORKSPACE]:
    'to add more interfaces in a workspace.',
  [PlanLimitTypes.LIMIT_INTERFACE_PAGE_PER_INTERFACE]:
    'to add more pages in an interface.',
  [PlanLimitTypes.LIMIT_WORKFLOW_PER_BASE]: 'to add more workflows in a base.',
  [PlanLimitTypes.LIMIT_TEAM_MANAGEMENT]: 'to add more teams in a workspace.',
  [PlanLimitTypes.LIMIT_RLS_POLICIES_PER_TABLE]:
    'to add more row-level security policies per table.',
  [PlanLimitTypes.LIMIT_WORKSPACE]: 'to create more workspaces.',
  [PlanLimitTypes.LIMIT_DOCUMENT_PAGE_PER_BASE]:
    'to add more document pages in a base.',
  [PlanLimitTypes.LIMIT_DOCS_PAGE_SIZE_KB]:
    'to increase the document page size limit.',
  [PlanLimitTypes.LIMIT_DOC_REVISION_HISTORY_DAYS]:
    'to keep document revision history for longer.',
  [PlanLimitTypes.LIMIT_TRASH_RETENTION]: 'for extended trash retention.',
  [PlanLimitTypes.LIMIT_AI_INTEGRATIONS]: 'to add more AI integrations.',
  [PlanLimitTypes.LIMIT_CUSTOM_CONNECTOR]: 'to use more custom connectors.',
  [PlanLimitTypes.LIMIT_CREDITS]: 'to get more credits.',
  [PlanLimitTypes.LIMIT_CREDITS_PER_SEAT]: 'to get more credits per seat.',
  [PlanLimitTypes.LIMIT_ENVIRONMENTS_PER_BASE]:
    'to add more environments in a base.',
};

export const PlanFeatureUpgradeMessages: Record<PlanFeatureTypes, string> = {
  [PlanFeatureTypes.FEATURE_AI]: 'to enable AI features.',
  [PlanFeatureTypes.FEATURE_AI_INTEGRATIONS]: 'to use AI integrations.',
  [PlanFeatureTypes.FEATURE_AT_MENTION]: 'to use @mention in comments.',
  [PlanFeatureTypes.FEATURE_AUDIT_WORKSPACE]: 'to access workspace audit logs.',
  [PlanFeatureTypes.FEATURE_COMMENT_RESOLVE]: 'to enable comment resolution.',
  [PlanFeatureTypes.FEATURE_COMMENT_ATTACHMENTS]:
    'to attach files to comments.',
  [PlanFeatureTypes.FEATURE_CUSTOM_URL]: 'to use a custom URL.',
  [PlanFeatureTypes.FEATURE_DISCUSSION_MODE]: 'to use discussion mode.',
  [PlanFeatureTypes.FEATURE_EXTENSIONS]: 'to enable extensions.',
  [PlanFeatureTypes.FEATURE_FILE_MODE]: 'to enable file mode.',
  [PlanFeatureTypes.FEATURE_FORM_URL_REDIRECTION]:
    'to access redirect after form submission feature',
  [PlanFeatureTypes.FEATURE_FORM_CUSTOM_LOGO]: 'to add a custom logo to forms.',
  [PlanFeatureTypes.FEATURE_FORM_CUSTOM_SUBMIT_LABEL]:
    'to customize the submit button label.',
  [PlanFeatureTypes.FEATURE_FORM_SCHEDULING]: 'to schedule form availability.',
  [PlanFeatureTypes.FEATURE_FORM_FIELD_ON_CONDITION]:
    'to access conditional form fields feature',
  [PlanFeatureTypes.FEATURE_FORM_FIELD_VALIDATION]:
    'to access form field validation feature',
  [PlanFeatureTypes.FEATURE_GROUP_BY_AGGREGATIONS]:
    'to use group-by aggregations.',
  [PlanFeatureTypes.FEATURE_HIDE_BRANDING]: 'to remove branding.',
  [PlanFeatureTypes.FEATURE_LTAR_LIMIT_SELECTION_BY_FILTER]:
    'to limit row selection by filters.',
  [PlanFeatureTypes.FEATURE_LOOKUP_LIMIT_RECORDS_BY_FILTER]:
    'to limit lookup records by filters.',
  [PlanFeatureTypes.FEATURE_ROLLUP_LIMIT_RECORDS_BY_FILTER]:
    'to limit rollup records by filters.',
  [PlanFeatureTypes.FEATURE_PERSONAL_VIEWS]: 'to use personal views.',
  [PlanFeatureTypes.FEATURE_SSO]: 'to enable SSO (Single Sign-On).',
  [PlanFeatureTypes.FEATURE_USER_FIELD_NOTIFY]:
    'to notify users when they are added to a User field.',
  [PlanFeatureTypes.FEATURE_WEBHOOK_CUSTOM_PAYLOAD]:
    'to send custom webhook payloads.',
  [PlanFeatureTypes.FEATURE_WORKSPACE_CUSTOM_LOGO]:
    'to upload a custom image as workspace avatar',
  [PlanFeatureTypes.FEATURE_CURRENT_USER_FILTER]:
    'to filter view by current user',
  [PlanFeatureTypes.FEATURE_ROW_COLOUR]: 'to use row colouring.',
  [PlanFeatureTypes.FEATURE_CELL_COLOUR]: 'to use cell colouring.',
  [PlanFeatureTypes.FEATURE_PERCENT_PROGRESS_COLOR]:
    'to customise progress bar colours.',
  [PlanFeatureTypes.FEATURE_TABLE_AND_FIELD_PERMISSIONS]:
    'to use table and field permissions.',
  [PlanFeatureTypes.FEATURE_PRIVATE_BASES]: 'to use private bases.',
  [PlanFeatureTypes.FEATURE_API_MEMBER_MANAGEMENT]:
    'to use member management api.',
  [PlanFeatureTypes.FEATURE_TEAM_MANAGEMENT]: 'to use team management.',
  [PlanFeatureTypes.FEATURE_API_VIEW_V3]: 'to use view api.',
  [PlanFeatureTypes.FEATURE_API_WEBHOOK_V3]: 'to use webhook api.',
  [PlanFeatureTypes.FEATURE_API_SCRIPT_MANAGEMENT]: 'to use script api.',
  [PlanFeatureTypes.FEATURE_API_DASHBOARD_V3]: 'to use dashboard api.',
  [PlanFeatureTypes.FEATURE_MCP_SCRIPT]: 'to use script tools over MCP.',
  [PlanFeatureTypes.FEATURE_MCP_WEBHOOK]: 'to use webhook tools over MCP.',
  [PlanFeatureTypes.FEATURE_CALENDAR_RANGE]:
    'to visualize records in a calendar range.',
  [PlanFeatureTypes.FEATURE_AI_PROMPT_FIELD]: 'to use AI text fields.',
  [PlanFeatureTypes.FEATURE_AI_BUTTON_FIELD]: 'to use AI button fields.',
  [PlanFeatureTypes.FEATURE_BUTTON_VISIBILITY]:
    'to use button visibility conditions.',
  [PlanFeatureTypes.FEATURE_COLOUR_FIELD]: 'to use colour fields.',
  [PlanFeatureTypes.FEATURE_DUPLICATE_TABLE_TO_OTHER_BASE]:
    'to target different base when duplicate table.',
  [PlanFeatureTypes.FEATURE_DUPLICATE_TABLE_TO_OTHER_WS]:
    'to target different workspace when duplicate table.',
  [PlanFeatureTypes.FEATURE_COPY_VIEW_SETTING_FROM_OTHER]:
    'to copy view configuration from another view.',
  [PlanFeatureTypes.FEATURE_CARD_FIELD_HEADER_VISIBILITY]:
    'to hide field headers in Gallery and Kanban views.',
  [PlanFeatureTypes.FEATURE_SCIM]: 'to enable SCIM provisioning.',
  [PlanFeatureTypes.FEATURE_SYNC]: 'to use App Sync.',
  [PlanFeatureTypes.FEATURE_TABLE_SYNC]: 'to use NocoDB Sync.',
  [PlanFeatureTypes.FEATURE_TABLE_SYNC_AUTO]: 'to use automatic NocoDB Sync.',
  [PlanFeatureTypes.FEATURE_CUSTOM_SYNC]: 'to use Custom Sync.',
  [PlanFeatureTypes.FEATURE_SYNC_15_MIN]: 'to sync every 15 minutes.',
  [PlanFeatureTypes.FEATURE_UNIQUE]: 'to use unique constraint.',
  [PlanFeatureTypes.FEATURE_LOOKUP_SORT_LIMIT]: 'to use lookup sort and limit.',
  [PlanFeatureTypes.FEATURE_TOGGLE_FILTER]:
    'to enable or disable individual filters.',
  [PlanFeatureTypes.FEATURE_TOGGLE_GROUPBY]:
    'to enable or disable individual group-bys.',
  [PlanFeatureTypes.FEATURE_TOGGLE_SORT]:
    'to enable or disable individual sorts.',
  [PlanFeatureTypes.FEATURE_PINNED_FILTER]: 'to pin filters to the toolbar.',
  [PlanFeatureTypes.FEATURE_UUID_FIELD]: 'to use UUID fields.',
  [PlanFeatureTypes.FEATURE_AUTONUMBER_FIELD]: 'to use AutoNumber fields.',
  [PlanFeatureTypes.FEATURE_RECORD_TEMPLATES]: 'to use record templates.',
  [PlanFeatureTypes.FEATURE_RLS]: 'to use row-level security.',
  [PlanFeatureTypes.FEATURE_VIEW_SECTIONS]: 'to organize views into folders.',
  [PlanFeatureTypes.FEATURE_BASE_SECTIONS]:
    'to organize tables, documents and dashboards into folders.',
  [PlanFeatureTypes.FEATURE_MAP_VIEW]: 'to use map view.',
  [PlanFeatureTypes.FEATURE_LIST_VIEW]: 'to use list view.',
  [PlanFeatureTypes.FEATURE_TEAM_HIERARCHY]: 'to use team hierarchy.',
  [PlanFeatureTypes.FEATURE_MFA]: 'to enable multi-factor authentication.',
  [PlanFeatureTypes.FEATURE_FORCE_2FA]:
    'to require two-factor authentication for all workspace members.',
  [PlanFeatureTypes.FEATURE_TIMELINE_VIEW]: 'to use timeline view.',
  [PlanFeatureTypes.FEATURE_GANTT_VIEW]: 'to use gantt view.',
  [PlanFeatureTypes.FEATURE_AI_CHAT]: 'to use AI chat.',
  [PlanFeatureTypes.FEATURE_DOCS]: 'to use Documents.',
  [PlanFeatureTypes.FEATURE_DOCS_APIS]: 'to access Documents API.',
  [PlanFeatureTypes.FEATURE_DOCS_INLINE_COMMENTS]:
    'to use inline comments in documents.',
  [PlanFeatureTypes.FEATURE_DOCS_EXPORT_PDF]: 'to export documents as PDF.',
  [PlanFeatureTypes.FEATURE_DOCS_PUBLIC_SHARE]: 'to share documents publicly.',
  [PlanFeatureTypes.FEATURE_DOCUMENT_PERMISSIONS]:
    'to use document permissions.',
  [PlanFeatureTypes.FEATURE_DOC_AI]: 'to use AI features in documents.',
  [PlanFeatureTypes.FEATURE_REALTIME_CO_EDITING]:
    'to edit long-form fields together in real time.',
  [PlanFeatureTypes.FEATURE_DATE_DEPENDENCY]: 'to use date dependencies.',
  [PlanFeatureTypes.FEATURE_API_COMMENT_V3]: 'to use comment api.',
  [PlanFeatureTypes.FEATURE_API_WORKFLOW_MANAGEMENT]: 'to use workflow api.',
  [PlanFeatureTypes.FEATURE_WORKFLOWS]: 'to build workflows.',
  [PlanFeatureTypes.FEATURE_BASE_VARIABLES]: 'to use base variables.',
  [PlanFeatureTypes.FEATURE_SANDBOX]: 'to use Environments.',
  [PlanFeatureTypes.FEATURE_EE_CORE]: 'to access enterprise features.',
  [PlanFeatureTypes.FEATURE_TRASH_SETTINGS]:
    'to configure per-table trash settings.',
  [PlanFeatureTypes.FEATURE_FORM_GRID_LAYOUT]:
    'to arrange form fields in multi-column rows.',
  [PlanFeatureTypes.FEATURE_TABLE_VISIBILITY]:
    'to control table-level visibility.',
  [PlanFeatureTypes.FEATURE_FIELD_VISIBILITY]:
    'to control field-level visibility.',
  [PlanFeatureTypes.FEATURE_BOOKMARKS]: 'to use bookmarks.',
  [PlanFeatureTypes.FEATURE_MSSQL]: 'to connect Microsoft SQL Server sources.',
  [PlanFeatureTypes.FEATURE_ORACLE]: 'to connect Oracle Database sources.',
  [PlanFeatureTypes.FEATURE_WHITE_LABEL]:
    'to white-label this instance with your own logo, product name, and brand color.',
  [PlanFeatureTypes.FEATURE_SCHEDULED_SNAPSHOTS]:
    'to schedule automatic snapshots.',
  [PlanFeatureTypes.FEATURE_APP]: 'to build Apps.',
  [PlanFeatureTypes.FEATURE_APP_PRIVATE_REPO]:
    'to sync apps to private GitHub repositories.',
  [PlanFeatureTypes.FEATURE_APP_EXTERNAL_DATA]:
    'to use external data sources in apps.',
  [PlanFeatureTypes.FEATURE_APP_VANITY_URL]:
    'to use a clean app URL without a random suffix.',
  [PlanFeatureTypes.FEATURE_APP_CUSTOM_DOMAIN]:
    'to serve apps on your own custom domain.',
  [PlanFeatureTypes.FEATURE_APP_API]:
    "to expose your app's API and MCP server.",
  [PlanFeatureTypes.FEATURE_STAGING_ENVIRONMENT]:
    'to use the Staging environment.',
  [PlanFeatureTypes.FEATURE_CUSTOM_ENVIRONMENT]:
    'to create custom environments.',
  [PlanFeatureTypes.FEATURE_PER_USER_CREDENTIALS]:
    'to let each user connect their own account.',
  [PlanFeatureTypes.FEATURE_FORM_REQUIRE_SIGNIN]:
    'to require sign-in on shared forms.',
  [PlanFeatureTypes.FEATURE_INTERFACES]: 'to build interfaces.',
  [PlanFeatureTypes.FEATURE_INTERFACE_TABLE_MULTI_VIZ]:
    'to add multiple visualizations to an interface page.',
  [PlanFeatureTypes.FEATURE_INTERFACE_METRIC_COLOR_CONDITIONS]:
    'to colour metric widgets by value conditions.',
  [PlanFeatureTypes.FEATURE_INTERFACE_PIVOT_WIDGET]: 'to use pivot widgets.',
  [PlanFeatureTypes.FEATURE_INTERFACE_VIEW_WIDGET]:
    'to embed views in dashboards.',
  [PlanFeatureTypes.FEATURE_INTERFACE_IFRAME_WIDGET]: 'to embed web pages.',
  [PlanFeatureTypes.FEATURE_INTERFACE_USER_FILTERS]:
    'to add filter tabs and dropdowns for interface users.',
  [PlanFeatureTypes.FEATURE_INTERFACE_TOOLBAR_TOGGLES]:
    'to let interface users sort, search and filter.',
  [PlanFeatureTypes.FEATURE_INTERFACE_DRAFTS]:
    'to stage interface changes as drafts before publishing.',
  [PlanFeatureTypes.FEATURE_INTERFACE_PREVIEW_AS]:
    'to preview interfaces as other roles and collaborators.',
  [PlanFeatureTypes.FEATURE_INTERFACE_ACCESS_CONTROL]:
    'to manage interface-level member access.',
  [PlanFeatureTypes.FEATURE_INTERFACE_RECORD_REVIEW]:
    'to build record review pages.',
  [PlanFeatureTypes.FEATURE_INTERFACE_OVERVIEW]: 'to build overview pages.',
  [PlanFeatureTypes.FEATURE_INTERFACE_PAGE_ACCESS_CONTROL]:
    'to control access per interface page.',
  [PlanFeatureTypes.FEATURE_INTERFACE_BUTTON_VISIBILITY]:
    'to show interface buttons conditionally.',
  [PlanFeatureTypes.FEATURE_MIGRATE_BASE_EXPORT]:
    'to migrate a base to another NocoDB instance.',
  [PlanFeatureTypes.FEATURE_AGENTS]: 'to use agents.',
  [PlanFeatureTypes.FEATURE_APP_FACTORY]: 'to use coding agents.',
  [PlanFeatureTypes.FEATURE_SKILLS_GOVERNANCE]:
    'to control which skills your workspace can install.',
  [PlanFeatureTypes.FEATURE_SKILLS_ORG]:
    'to manage skills across every workspace in your organization.',
  [PlanFeatureTypes.FEATURE_CONNECTORS_GOVERNANCE]:
    'to add connectors for everyone and choose which ones your workspace allows.',
  [PlanFeatureTypes.FEATURE_ENTERPRISE_VAULTS]:
    'to keep integration credentials in your own secrets manager.',
  [PlanFeatureTypes.FEATURE_COMPUTE_LITE]:
    'to run sandboxes on your own servers with nc-compute-lite.',
  [PlanFeatureTypes.FEATURE_GLOBAL_SEARCH]:
    'to search all fields in tables of any size, and records across a base.',
  [PlanFeatureTypes.FEATURE_NOTION_IMPORT]: 'to import from Notion.',
};

// Add-on-only features — no plan tier grants these, so "upgrade your plan"
// would send the user to a purchase that cannot unlock them. Standalone
// sentences, not fragments appended to an upgrade prefix.
export const PlanFeatureAddonMessages: Partial<
  Record<PlanFeatureTypes, string>
> = {
  [PlanFeatureTypes.FEATURE_MSSQL]:
    'Microsoft SQL Server sources require the MSSQL add-on.',
  [PlanFeatureTypes.FEATURE_ORACLE]:
    'Oracle Database sources require the Oracle add-on.',
  [PlanFeatureTypes.FEATURE_SCIM]:
    'SCIM provisioning requires the SCIM add-on.',
  [PlanFeatureTypes.FEATURE_ENTERPRISE_VAULTS]:
    'Enterprise Vaults require the Enterprise Vaults add-on.',
  [PlanFeatureTypes.FEATURE_COMPUTE_LITE]:
    'Running sandboxes on your own servers requires the Compute Lite add-on.',
};

export const getUpgradeMessage = (
  limitOrFeature?: PlanLimitTypes | PlanFeatureTypes | string
) => {
  if (!limitOrFeature) return '';

  if (PlanLimitUpgradeMessages[limitOrFeature]) {
    return PlanLimitUpgradeMessages[limitOrFeature];
  }

  if (PlanFeatureUpgradeMessages[limitOrFeature]) {
    return PlanFeatureUpgradeMessages[limitOrFeature];
  }

  return limitOrFeature;
};

export enum ReturnToBillingPage {
  ORG = 'org',
  ACCOUNT = 'account',
  WS = 'ws',
  SELF_HOSTED = 'self_hosted',
}

export const PlanFeatureTypesToPlanTitles = {} as Record<
  PlanFeatureTypes,
  PlanTitles
>;

export type PlanMetaType = Partial<
  Record<PlanFeatureTypes, boolean> & Record<PlanLimitTypes, number>
>;

/**
 * Sentinel `stripe_customer_id` for workspaces/orgs with no real Stripe
 * customer — free, internal and comped accounts. Nothing can be charged
 * against it, so any money-in path must check before calling Stripe.
 */
export const INTERNAL_STRIPE_CUSTOMER_ID = 'nocodb';

/** True when this is a chargeable Stripe customer, not the internal sentinel. */
export const isChargeableStripeCustomer = (
  stripeCustomerId?: string | null
): boolean =>
  !!stripeCustomerId && stripeCustomerId !== INTERNAL_STRIPE_CUSTOMER_ID;

/** One AI App a workspace member or team is in, with the app teams that put them there. */
export interface WorkspaceUserAppRef {
  app_id: string;
  base_id: string;
  /** The app's own title, or its base's when it has none. */
  title: string;
  teams: {
    id: string;
    title: string;
    via_team?: { id: string; title: string };
  }[];
}

/**
 * A member's roles below the workspace, summed up for the members list. Only the
 * roles that take a seat count when there are any, projects before interfaces.
 */
export interface WorkspaceUserAccessType {
  /** The lowest of the counted roles. */
  role: ProjectRoles;
  /** Some of the counted roles are higher than `role`. */
  mixed: boolean;
  scope: 'project' | 'interface';
  count: number;
}

// Last, so CJS builds define the enums above before licenseTelemetry (which imports them) runs.
export * from './licenseTelemetry';
