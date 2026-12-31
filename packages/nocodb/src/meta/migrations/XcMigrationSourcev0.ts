import * as nc_001_init from './v0/nc_001_init';
import * as nc_002_teams from './v0/nc_002_teams';
import * as nc_003_alter_row_color_condition_nc_order_col from './v0/nc_003_alter_row_color_condition_nc_order_col';
import * as nc_004_workflows from './v0/nc_004_workflows';
import * as nc_005_add_user_specific_and_meta_column_in_sync_configs from './v0/nc_005_add_user_specific_and_meta_column_in_sync_configs';
import * as nc_006_dependency_slots from './v0/nc_006_dependency_slots';
import * as nc_007_workflow_draft from './v0/nc_007_workflow_draft';
import * as nc_008_license_server from './v0/nc_008_license_server';
import * as nc_009_dependency_tracker_timestamp from './v0/nc_009_dependency_tracker_timestamp';
import * as nc_010_add_constraints_col_in_column_table from './v0/nc_010_add_constraints_col_in_column_table';
import * as nc_011_merge_workflows_scripts from './v0/nc_011_merge_workflows_scripts';
import * as nc_012_workflow_delay from './v0/nc_012_workflow_delay';
import * as nc_013_composite_pk_missing_tables from './v0/nc_013_composite_pk_missing_tables';
import * as nc_014_sandboxes from './v0/nc_014_sandboxes';
import * as nc_015_managed_apps from './v0/nc_015_managed_apps';
import * as nc_016_automation_error_notifications from './v0/nc_016_automation_error_notifications';
import * as nc_017_add_canonical_email_to_users from './v0/nc_017_add_canonical_email_to_users';
import * as nc_018_add_enabled_to_filter_exp_v2 from './v0/nc_018_add_enabled_to_filter_exp_v2';
import * as nc_019_sandboxes from './v0/nc_019_sandboxes';
import * as nc_020_add_cell_coloring_fields_to_row_color_conditions from './v0/nc_020_add_cell_coloring_fields_to_row_color_conditions';
import * as nc_021_scim_support from './v0/nc_021_scim_support';
import * as nc_022_record_templates from './v0/nc_022_record_templates';
import * as nc_023_rls_policies from './v0/nc_023_rls_policies';
import * as nc_202601010000_placeholder from './v0/nc_202601010000_placeholder';
import * as nc_202602250000_outline_view from './v0/nc_202602250000_outline_view';
import * as nc_202602250001_button_filter from './v0/nc_202602250001_button_filter';
import * as nc_202602260000_rename_outline_to_list_view from './v0/nc_202602260000_rename_outline_to_list_view';
import * as nc_202602260636_view_sections from './v0/nc_202602260636_view_sections';
import * as nc_202602251401_links_v2 from './v0/nc_202602251401_links_v2';
import * as nc_202602270448_map_view_columns_add_source_id from './v0/nc_202602270448_map_view_columns_add_source_id';
import * as nc_202602270729_timeline_view from './v0/nc_202602270729_timeline_view';
import * as nc_202602260000_unify_ce_roles from './v0/nc_202602260000_unify_ce_roles';
import * as nc_202603020000_hook_error_notifications from './v0/nc_202603020000_hook_error_notifications';
import * as nc_202603020001_teams_hierarchy from './v0/nc_202603020001_teams_hierarchy';
import * as nc_202603020002_chat from './v0/nc_202603020002_chat';
import * as nc_202603060621_form_page_breaks from './v0/nc_202603060621_form_page_breaks';
import * as nc_202603050000_docs from './v0/nc_202603050000_docs';
import * as nc_202603050001_file_ref_doc_idx from './v0/nc_202603050001_file_ref_doc_idx';
import * as nc_202603090001_chat_session_meta from './v0/nc_202603090001_chat_session_meta';
import * as nc_202603110001_chat_session_base_id from './v0/nc_202603110001_chat_session_base_id';
import * as nc_202603170000_form_view_expires_at from './v0/nc_202603170000_form_view_expires_at';
import * as nc_202603170001_workflow_draft_reminder from './v0/nc_202603170001_workflow_draft_reminder';
import * as nc_202603180000_user_mfa from './v0/nc_202603180000_user_mfa';
import * as nc_202603090002_date_dependency from './v0/nc_202603090002_date_dependency';
import * as nc_202603230000_subscription_last_paid_seat_count from './v0/nc_202603230000_subscription_last_paid_seat_count';
import * as nc_202603301109_fine_grained_api_tokens from './v0/nc_202603301109_fine_grained_api_tokens';
import * as nc_202603310000_integration_links from './v0/nc_202603310000_integration_links';
import * as nc_202604030000_installations_add_fk_user_id from './v0/nc_202604030000_installations_add_fk_user_id';
import * as nc_202604040000_gcp_marketplace from './v0/nc_202604040000_gcp_marketplace';
import * as nc_202604071200_default_org from './v0/nc_202604071200_default_org';
import * as nc_202604071201_scim_config_default_role from './v0/nc_202604071201_scim_config_default_role';
import * as nc_202604100000_audit_org_id from './v0/nc_202604100000_audit_org_id';
import * as nc_202604160000_docs_in_data from './v0/nc_202604160000_docs_in_data';
import * as nc_202604200002_trash_cleanup_due_at from './v0/nc_202604200002_trash_cleanup_due_at';
import * as nc_202604220000_uuid_readonly from './v0/nc_202604220000_uuid_readonly';
import * as nc_202604270000_base_trash from './v0/nc_202604270000_base_trash';
import * as nc_202604290000_base_variables_and_sandbox_changelog from './v0/nc_202604290000_base_variables_and_sandbox_changelog';
import * as nc_202605040000_form_view_columns_row_id from './v0/nc_202605040000_form_view_columns_row_id';
import * as nc_202605050000_ltar_display_value_column from './v0/nc_202605050000_ltar_display_value_column';
import * as nc_202605060000_smart_text from './v0/nc_202605060000_smart_text';
import * as nc_202605090000_bookmarks from './v0/nc_202605090000_bookmarks';
import * as nc_202605120000_mail_sends from './v0/nc_202605120000_mail_sends';
import * as nc_202605140000_operation_logs from './v0/nc_202605140000_operation_logs';
import * as nc_202605160000_cleanup_orphan_base_users from './v0/nc_202605160000_cleanup_orphan_base_users';
import * as nc_202605181000_gantt_view from './v0/nc_202605181000_gantt_view';
import * as nc_202605271200_add_group_by_enabled from './v0/nc_202605271200_add_group_by_enabled';
import * as nc_202605281200_doc_revisions from './v0/nc_202605281200_doc_revisions';
import * as nc_202605180000_table_syncs from './v0/nc_202605180000_table_syncs';
import * as nc_202605200000_table_sync_column_mappings from './v0/nc_202605200000_table_sync_column_mappings';
import * as nc_202606021300_doc_yjs_state from './v0/nc_202606021300_doc_yjs_state';
import * as nc_202606040000_soft_delete_syncs from './v0/nc_202606040000_soft_delete_syncs';
import * as nc_202606091200_addons from './v0/nc_202606091200_addons';
import * as nc_202606121400_detach_suspended_sync_mappings from './v0/nc_202606121400_detach_suspended_sync_mappings';
import * as nc_202606161200_add_enabled_to_sort from './v0/nc_202606161200_add_enabled_to_sort';
import * as nc_202606180000_form_view_email_text from './v0/nc_202606180000_form_view_email_text';
import * as nc_202606181200_add_group_by_enabled_to_gantt from './v0/nc_202606181200_add_group_by_enabled_to_gantt';
import * as nc_202606191200_sandbox_production_readiness from './v0/nc_202606191200_sandbox_production_readiness';
import * as nc_202606230001_chat_created_files from './v0/nc_202606230001_chat_created_files';
import * as nc_202606240001_chat_ui_context_record from './v0/nc_202606240001_chat_ui_context_record';
import * as nc_202606251200_form_save_draft_to_browser from './v0/nc_202606251200_form_save_draft_to_browser';
import * as nc_202606260000_plans_license_type from './v0/nc_202606260000_plans_license_type';
import * as nc_202606260001_dedupe_user_emails from './v0/nc_202606260001_dedupe_user_emails';
import * as nc_202606271200_hook_comment_config from './v0/nc_202606271200_hook_comment_config';
import * as nc_202606290001_sort_lookup_col from './v0/nc_202606290001_sort_lookup_col';
import * as nc_202607030001_ltar_order_columns from './v0/nc_202607030001_ltar_order_columns';
import * as nc_202607071200_comment_attachments from './v0/nc_202607071200_comment_attachments';
import * as nc_202607090505_snapshot_schedule from './v0/nc_202607090505_snapshot_schedule';
import * as nc_202607091000_comments_meta from './v0/nc_202607091000_comments_meta';
import * as nc_202607251200_interfaces from './v0/nc_202607251200_interfaces';
import * as nc_202607271818_composite_pk_missing_tables_2 from './v0/nc_202607271818_composite_pk_missing_tables_2';
import * as nc_202607281200_snapshot_schedule_daily_floor from './v0/nc_202607281200_snapshot_schedule_daily_floor';
import * as nc_202607121506_credit_system from './v0/nc_202607121506_credit_system';
import * as nc_202608071500_ai_col_global_model_reset from './v0/nc_202608071500_ai_col_global_model_reset';
import * as nc_202608121200_base_sections from './v0/nc_202608121200_base_sections';
import * as nc_202608191200_credit_hold_ref_scoped from './v0/nc_202608191200_credit_hold_ref_scoped';
import * as nc_202608201200_automation_sections from './v0/nc_202608201200_automation_sections';
import * as nc_202608211200_widen_entity_id_columns from './v0/nc_202608211200_widen_entity_id_columns';
import * as nc_202608281200_comment_notification_pref_index from './v0/nc_202608281200_comment_notification_pref_index';
import * as nc_202609021200_admin_suspend from './v0/nc_202609021200_admin_suspend';
import * as nc_202609021200_apps from './v0/nc_202609021200_apps';
import * as nc_202609021201_environments from './v0/nc_202609021201_environments';
import * as nc_202609021202_marketplace from './v0/nc_202609021202_marketplace';
import * as nc_202609031200_agents from './v0/nc_202609031200_agents';
import * as nc_202609091200_mcp_token_permissions from './v0/nc_202609091200_mcp_token_permissions';
import * as nc_202609161200_chat_sessions_agents from './v0/nc_202609161200_chat_sessions_agents';
import * as nc_202609171500_invite_links from './v0/nc_202609171500_invite_links';
import * as nc_202609181111_oauth_grant_permissions from './v0/nc_202609181111_oauth_grant_permissions';
import * as nc_202609191200_app_factory from './v0/nc_202609191200_app_factory';
import * as nc_202609211109_code_projects from './v0/nc_202609211109_code_projects';
import * as nc_202609250735_oauth_scope_text from './v0/nc_202609250735_oauth_scope_text';
import * as nc_202609251200_vaults from './v0/nc_202609251200_vaults';
import * as nc_202609260900_interface_detail_default_config from './v0/nc_202609260900_interface_detail_default_config';
import * as nc_202609300900_vault_permissions from './v0/nc_202609300900_vault_permissions';
import * as nc_202610011000_automation_executions_run_control from './v0/nc_202610011000_automation_executions_run_control';
import * as nc_202610040132_normalize_datetime_field_meta_keys from './v0/nc_202610040132_normalize_datetime_field_meta_keys';
import * as nc_202610051531_hq_roadmap from './v0/nc_202610051531_hq_roadmap';
import * as nc_202610071500_invite_links_interface from './v0/nc_202610071500_invite_links_interface';
import * as nc_202610081200_users_recanonicalize_proton_emails from './v0/nc_202610081200_users_recanonicalize_proton_emails';
import * as nc_202610081300_invite_links_app from './v0/nc_202610081300_invite_links_app';
import * as nc_202610081400_col_button_workflow_meta from './v0/nc_202610081400_col_button_workflow_meta';
import * as nc_202610121136_file_references_url_index from './v0/nc_202610121136_file_references_url_index';
import * as nc_202610131500_factory_machines from './v0/nc_202610131500_factory_machines';
import * as nc_202610141200_abuse_reports from './v0/nc_202610141200_abuse_reports';
import * as nc_202610141300_abuse_reports_moderation from './v0/nc_202610141300_abuse_reports_moderation';
import * as nc_202610201426_chat_sessions_factory_slug from './v0/nc_202610201426_chat_sessions_factory_slug';
import * as nc_202610221200_mcp_token_hash from './v0/nc_202610221200_mcp_token_hash';
import * as nc_202610260820_users_sessions_revoked_at from './v0/nc_202610260820_users_sessions_revoked_at';
import * as nc_202610271333_sort_option_order from './v0/nc_202610271333_sort_option_order';
import * as nc_202610271400_factory_repos_coding_agents from './v0/nc_202610271400_factory_repos_coding_agents';
import * as nc_202610301155_compute_instances_widen_compute_id from './v0/nc_202610301155_compute_instances_widen_compute_id';
import * as nc_202610301200_api_token_ip_allowlist from './v0/nc_202610301200_api_token_ip_allowlist';
import * as nc_202610301400_automation_executions_latest_idx from './v0/nc_202610301400_automation_executions_latest_idx';
import * as nc_202611021126_automation_executions_chain from './v0/nc_202611021126_automation_executions_chain';
import * as nc_202611041200_col_rollup_rollup_formula from './v0/nc_202611041200_col_rollup_rollup_formula';
import * as nc_202611051315_list_view_columns_aggregation from './v0/nc_202611051315_list_view_columns_aggregation';
import * as nc_202611060705_teams_scim_team_path from './v0/nc_202611060705_teams_scim_team_path';
import * as nc_202611061200_agents_scope from './v0/nc_202611061200_agents_scope';
import * as nc_202611062030_kanban_view_stack_summary from './v0/nc_202611062030_kanban_view_stack_summary';
import * as nc_202611100742_subscriptions_price_switch from './v0/nc_202611100742_subscriptions_price_switch';
import * as nc_202611111200_auth_token_hash from './v0/nc_202611111200_auth_token_hash';
import * as nc_202611141200_automation_executions_triggered_by from './v0/nc_202611141200_automation_executions_triggered_by';
import * as nc_202611131200_gallery_view_columns_group_by from './v0/nc_202611131200_gallery_view_columns_group_by';
import * as nc_202611151411_user_comments_notifications_preference_last_read_at from './v0/nc_202611151411_user_comments_notifications_preference_last_read_at';
import * as nc_202611231714_comments_fk_column_id from './v0/nc_202611231714_comments_fk_column_id';
import * as nc_202611271200_subscriptions_seat_model_v2 from './v0/nc_202611271200_subscriptions_seat_model_v2';
import * as nc_202611281400_plans_seat_product from './v0/nc_202611281400_plans_seat_product';
import * as nc_202612071200_automation_email from './v0/nc_202612071200_automation_email';
import * as nc_202612081000_mobile_sessions from './v0/nc_202612081000_mobile_sessions';
import * as nc_202612091200_session_device from './v0/nc_202612091200_session_device';
import * as nc_202612091430_idempotency_keys from './v0/nc_202612091430_idempotency_keys';
import * as nc_202612101000_app_repos from './v0/nc_202612101000_app_repos';
import * as nc_202612141200_push_devices from './v0/nc_202612141200_push_devices';
import * as nc_202612161800_data_reflection_encrypted from './v0/nc_202612161800_data_reflection_encrypted';
import * as nc_202612241018_meta_times_and_automation_text from './v0/nc_202612241018_meta_times_and_automation_text';
import * as nc_202612251200_abuse_labels from './v0/nc_202612251200_abuse_labels';
import * as nc_202612251330_automation_execution_steps from './v0/nc_202612251330_automation_execution_steps';
import * as nc_202612251400_automations_draft_revision from './v0/nc_202612251400_automations_draft_revision';
import * as nc_202612261300_user_recent_views from './v0/nc_202612261300_user_recent_views';
import * as nc_202612261400_mcp_connectors from './v0/nc_202612261400_mcp_connectors';
import * as nc_202612281018_users_internal_meta from './v0/nc_202612281018_users_internal_meta';
import * as nc_202612291124_notion_imports from './v0/nc_202612291124_notion_imports';

// Create a custom migration source class
export default class XcMigrationSourcev0 {
  // Must return a Promise containing a list of migrations.
  // Migrations can be whatever you want, they will be passed as
  // arguments to getMigrationName and getMigration
  public getMigrations(): Promise<any> {
    // In this run we are just returning migration names
    return Promise.resolve([
      'nc_001_init',
      'nc_002_teams',
      'nc_003_alter_row_color_condition_nc_order_col',
      'nc_004_workflows',
      'nc_005_add_user_specific_and_meta_column_in_sync_configs',
      'nc_006_dependency_slots',
      'nc_007_workflow_draft',
      'nc_008_license_server',
      'nc_009_dependency_tracker_timestamp',
      'nc_010_add_constraints_col_in_column_table',
      'nc_011_merge_workflows_scripts',
      'nc_012_workflow_delay',
      'nc_013_composite_pk_missing_tables',
      'nc_014_sandboxes',
      'nc_015_managed_apps',
      'nc_016_automation_error_notifications',
      'nc_017_add_canonical_email_to_users',
      'nc_018_add_enabled_to_filter_exp_v2',
      'nc_019_sandboxes',
      'nc_020_add_cell_coloring_fields_to_row_color_conditions',
      'nc_021_scim_support',
      'nc_022_record_templates',
      'nc_023_rls_policies',
      'nc_202601010000_placeholder',
      'nc_202602250000_outline_view',
      'nc_202602250001_button_filter',
      'nc_202602260000_rename_outline_to_list_view',
      'nc_202602260636_view_sections',
      'nc_202602251401_links_v2',
      'nc_202602270448_map_view_columns_add_source_id',
      'nc_202602270729_timeline_view',
      'nc_202602260000_unify_ce_roles',
      'nc_202603020000_hook_error_notifications',
      'nc_202603020001_teams_hierarchy',
      'nc_202603020002_chat',
      'nc_202603060621_form_page_breaks',
      'nc_202603050000_docs',
      'nc_202603050001_file_ref_doc_idx',
      'nc_202603090001_chat_session_meta',
      'nc_202603110001_chat_session_base_id',
      'nc_202603170000_form_view_expires_at',
      'nc_202603170001_workflow_draft_reminder',
      'nc_202603090002_date_dependency',
      'nc_202603230000_subscription_last_paid_seat_count',
      'nc_202603301109_fine_grained_api_tokens',
      'nc_202603310000_integration_links',
      'nc_202604030000_installations_add_fk_user_id',
      'nc_202604040000_gcp_marketplace',
      'nc_202604071200_default_org',
      'nc_202604071201_scim_config_default_role',
      'nc_202604100000_audit_org_id',
      'nc_202604160000_docs_in_data',
      'nc_202604200002_trash_cleanup_due_at',
      'nc_202603180000_user_mfa',
      'nc_202604220000_uuid_readonly',
      'nc_202604270000_base_trash',
      'nc_202604290000_base_variables_and_sandbox_changelog',
      'nc_202605040000_form_view_columns_row_id',
      'nc_202605050000_ltar_display_value_column',
      'nc_202605060000_smart_text',
      'nc_202605090000_bookmarks',
      'nc_202605120000_mail_sends',
      'nc_202605140000_operation_logs',
      'nc_202605160000_cleanup_orphan_base_users',
      'nc_202605181000_gantt_view',
      'nc_202605271200_add_group_by_enabled',
      'nc_202605281200_doc_revisions',
      'nc_202605180000_table_syncs',
      'nc_202605200000_table_sync_column_mappings',
      'nc_202606021300_doc_yjs_state',
      'nc_202606040000_soft_delete_syncs',
      'nc_202606091200_addons',
      'nc_202606121400_detach_suspended_sync_mappings',
      'nc_202606161200_add_enabled_to_sort',
      'nc_202606180000_form_view_email_text',
      'nc_202606181200_add_group_by_enabled_to_gantt',
      'nc_202606191200_sandbox_production_readiness',
      'nc_202606230001_chat_created_files',
      'nc_202606240001_chat_ui_context_record',
      'nc_202606251200_form_save_draft_to_browser',
      'nc_202606260000_plans_license_type',
      'nc_202606260001_dedupe_user_emails',
      'nc_202606271200_hook_comment_config',
      'nc_202606290001_sort_lookup_col',
      'nc_202607030001_ltar_order_columns',
      'nc_202607071200_comment_attachments',
      'nc_202607090505_snapshot_schedule',
      'nc_202607091000_comments_meta',
      'nc_202607251200_interfaces',
      'nc_202607271818_composite_pk_missing_tables_2',
      'nc_202607281200_snapshot_schedule_daily_floor',
      'nc_202607121506_credit_system',
      'nc_202608071500_ai_col_global_model_reset',
      'nc_202608121200_base_sections',
      'nc_202608191200_credit_hold_ref_scoped',
      'nc_202608201200_automation_sections',
      'nc_202608211200_widen_entity_id_columns',
      'nc_202608281200_comment_notification_pref_index',
      'nc_202609021200_admin_suspend',
      'nc_202609021200_apps',
      'nc_202609021201_environments',
      'nc_202609021202_marketplace',
      'nc_202609031200_agents',
      'nc_202609091200_mcp_token_permissions',
      'nc_202609161200_chat_sessions_agents',
      'nc_202609171500_invite_links',
      'nc_202609181111_oauth_grant_permissions',
      'nc_202609191200_app_factory',
      'nc_202609211109_code_projects',
      'nc_202609250735_oauth_scope_text',
      'nc_202609251200_vaults',
      'nc_202609260900_interface_detail_default_config',
      'nc_202609300900_vault_permissions',
      'nc_202610011000_automation_executions_run_control',
      'nc_202610040132_normalize_datetime_field_meta_keys',
      'nc_202610051531_hq_roadmap',
      'nc_202610071500_invite_links_interface',
      'nc_202610081200_users_recanonicalize_proton_emails',
      'nc_202610081300_invite_links_app',
      'nc_202610081400_col_button_workflow_meta',
      'nc_202610121136_file_references_url_index',
      'nc_202610131500_factory_machines',
      'nc_202610141200_abuse_reports',
      'nc_202610141300_abuse_reports_moderation',
      'nc_202610201426_chat_sessions_factory_slug',
      'nc_202610221200_mcp_token_hash',
      'nc_202610260820_users_sessions_revoked_at',
      'nc_202610271333_sort_option_order',
      'nc_202610271400_factory_repos_coding_agents',
      'nc_202610301155_compute_instances_widen_compute_id',
      'nc_202610301200_api_token_ip_allowlist',
      'nc_202610301400_automation_executions_latest_idx',
      'nc_202611021126_automation_executions_chain',
      'nc_202611041200_col_rollup_rollup_formula',
      'nc_202611051315_list_view_columns_aggregation',
      'nc_202611060705_teams_scim_team_path',
      'nc_202611061200_agents_scope',
      'nc_202611062030_kanban_view_stack_summary',
      'nc_202611100742_subscriptions_price_switch',
      'nc_202611111200_auth_token_hash',
      'nc_202611141200_automation_executions_triggered_by',
      'nc_202611131200_gallery_view_columns_group_by',
      'nc_202611151411_user_comments_notifications_preference_last_read_at',
      'nc_202611231714_comments_fk_column_id',
      'nc_202611271200_subscriptions_seat_model_v2',
      'nc_202611281400_plans_seat_product',
      'nc_202612071200_automation_email',
      'nc_202612081000_mobile_sessions',
      'nc_202612091200_session_device',
      'nc_202612091430_idempotency_keys',
      'nc_202612101000_app_repos',
      'nc_202612141200_push_devices',
      'nc_202612161800_data_reflection_encrypted',
      'nc_202612241018_meta_times_and_automation_text',
      'nc_202612251200_abuse_labels',
      'nc_202612251330_automation_execution_steps',
      'nc_202612251400_automations_draft_revision',
      'nc_202612261300_user_recent_views',
      'nc_202612261400_mcp_connectors',
      'nc_202612281018_users_internal_meta',
      'nc_202612291124_notion_imports',
    ]);
  }

  public getMigrationName(migration): string {
    return migration;
  }

  public getMigration(migration): any {
    switch (migration) {
      case 'nc_001_init':
        return nc_001_init;
      case 'nc_002_teams':
        return nc_002_teams;
      case 'nc_003_alter_row_color_condition_nc_order_col':
        return nc_003_alter_row_color_condition_nc_order_col;
      case 'nc_004_workflows':
        return nc_004_workflows;
      case 'nc_005_add_user_specific_and_meta_column_in_sync_configs':
        return nc_005_add_user_specific_and_meta_column_in_sync_configs;
      case 'nc_006_dependency_slots':
        return nc_006_dependency_slots;
      case 'nc_007_workflow_draft':
        return nc_007_workflow_draft;
      case 'nc_008_license_server':
        return nc_008_license_server;
      case 'nc_009_dependency_tracker_timestamp':
        return nc_009_dependency_tracker_timestamp;
      case 'nc_010_add_constraints_col_in_column_table':
        return nc_010_add_constraints_col_in_column_table;
      case 'nc_011_merge_workflows_scripts':
        return nc_011_merge_workflows_scripts;
      case 'nc_012_workflow_delay':
        return nc_012_workflow_delay;
      case 'nc_013_composite_pk_missing_tables':
        return nc_013_composite_pk_missing_tables;
      case 'nc_014_sandboxes':
        return nc_014_sandboxes;
      case 'nc_015_managed_apps':
        return nc_015_managed_apps;
      case 'nc_016_automation_error_notifications':
        return nc_016_automation_error_notifications;
      case 'nc_017_add_canonical_email_to_users':
        return nc_017_add_canonical_email_to_users;
      case 'nc_018_add_enabled_to_filter_exp_v2':
        return nc_018_add_enabled_to_filter_exp_v2;
      case 'nc_019_sandboxes':
        return nc_019_sandboxes;
      case 'nc_020_add_cell_coloring_fields_to_row_color_conditions':
        return nc_020_add_cell_coloring_fields_to_row_color_conditions;
      case 'nc_021_scim_support':
        return nc_021_scim_support;
      case 'nc_022_record_templates':
        return nc_022_record_templates;
      case 'nc_023_rls_policies':
        return nc_023_rls_policies;
      case 'nc_202601010000_placeholder':
        return nc_202601010000_placeholder;
      case 'nc_202602250000_outline_view':
        return nc_202602250000_outline_view;
      case 'nc_202602250001_button_filter':
        return nc_202602250001_button_filter;
      case 'nc_202602260000_rename_outline_to_list_view':
        return nc_202602260000_rename_outline_to_list_view;
      case 'nc_202602260636_view_sections':
        return nc_202602260636_view_sections;
      case 'nc_202602251401_links_v2':
        return nc_202602251401_links_v2;
      case 'nc_202602270448_map_view_columns_add_source_id':
        return nc_202602270448_map_view_columns_add_source_id;
      case 'nc_202602270729_timeline_view':
        return nc_202602270729_timeline_view;
      case 'nc_202602260000_unify_ce_roles':
        return nc_202602260000_unify_ce_roles;
      case 'nc_202603020000_hook_error_notifications':
        return nc_202603020000_hook_error_notifications;
      case 'nc_202603020001_teams_hierarchy':
        return nc_202603020001_teams_hierarchy;
      case 'nc_202603020002_chat':
        return nc_202603020002_chat;
      case 'nc_202603060621_form_page_breaks':
        return nc_202603060621_form_page_breaks;
      case 'nc_202603050000_docs':
        return nc_202603050000_docs;
      case 'nc_202603050001_file_ref_doc_idx':
        return nc_202603050001_file_ref_doc_idx;
      case 'nc_202603090001_chat_session_meta':
        return nc_202603090001_chat_session_meta;
      case 'nc_202603110001_chat_session_base_id':
        return nc_202603110001_chat_session_base_id;
      case 'nc_202603170000_form_view_expires_at':
        return nc_202603170000_form_view_expires_at;
      case 'nc_202603170001_workflow_draft_reminder':
        return nc_202603170001_workflow_draft_reminder;
      case 'nc_202603090002_date_dependency':
        return nc_202603090002_date_dependency;
      case 'nc_202603230000_subscription_last_paid_seat_count':
        return nc_202603230000_subscription_last_paid_seat_count;
      case 'nc_202603301109_fine_grained_api_tokens':
        return nc_202603301109_fine_grained_api_tokens;
      case 'nc_202603310000_integration_links':
        return nc_202603310000_integration_links;
      case 'nc_202604030000_installations_add_fk_user_id':
        return nc_202604030000_installations_add_fk_user_id;
      case 'nc_202604040000_gcp_marketplace':
        return nc_202604040000_gcp_marketplace;
      case 'nc_202604071200_default_org':
        return nc_202604071200_default_org;
      case 'nc_202604071201_scim_config_default_role':
        return nc_202604071201_scim_config_default_role;
      case 'nc_202604100000_audit_org_id':
        return nc_202604100000_audit_org_id;
      case 'nc_202604160000_docs_in_data':
        return nc_202604160000_docs_in_data;
      case 'nc_202604200002_trash_cleanup_due_at':
        return nc_202604200002_trash_cleanup_due_at;
      case 'nc_202603180000_user_mfa':
        return nc_202603180000_user_mfa;
      case 'nc_202604220000_uuid_readonly':
        return nc_202604220000_uuid_readonly;
      case 'nc_202604270000_base_trash':
        return nc_202604270000_base_trash;
      case 'nc_202604290000_base_variables_and_sandbox_changelog':
        return nc_202604290000_base_variables_and_sandbox_changelog;
      case 'nc_202605040000_form_view_columns_row_id':
        return nc_202605040000_form_view_columns_row_id;
      case 'nc_202605050000_ltar_display_value_column':
        return nc_202605050000_ltar_display_value_column;
      case 'nc_202605060000_smart_text':
        return nc_202605060000_smart_text;
      case 'nc_202605090000_bookmarks':
        return nc_202605090000_bookmarks;
      case 'nc_202605120000_mail_sends':
        return nc_202605120000_mail_sends;
      case 'nc_202605140000_operation_logs':
        return nc_202605140000_operation_logs;
      case 'nc_202605160000_cleanup_orphan_base_users':
        return nc_202605160000_cleanup_orphan_base_users;
      case 'nc_202605181000_gantt_view':
        return nc_202605181000_gantt_view;
      case 'nc_202605271200_add_group_by_enabled':
        return nc_202605271200_add_group_by_enabled;
      case 'nc_202605281200_doc_revisions':
        return nc_202605281200_doc_revisions;
      case 'nc_202605180000_table_syncs':
        return nc_202605180000_table_syncs;
      case 'nc_202605200000_table_sync_column_mappings':
        return nc_202605200000_table_sync_column_mappings;
      case 'nc_202606021300_doc_yjs_state':
        return nc_202606021300_doc_yjs_state;
      case 'nc_202606040000_soft_delete_syncs':
        return nc_202606040000_soft_delete_syncs;
      case 'nc_202606091200_addons':
        return nc_202606091200_addons;
      case 'nc_202606121400_detach_suspended_sync_mappings':
        return nc_202606121400_detach_suspended_sync_mappings;
      case 'nc_202606161200_add_enabled_to_sort':
        return nc_202606161200_add_enabled_to_sort;
      case 'nc_202606180000_form_view_email_text':
        return nc_202606180000_form_view_email_text;
      case 'nc_202606181200_add_group_by_enabled_to_gantt':
        return nc_202606181200_add_group_by_enabled_to_gantt;
      case 'nc_202606191200_sandbox_production_readiness':
        return nc_202606191200_sandbox_production_readiness;
      case 'nc_202606230001_chat_created_files':
        return nc_202606230001_chat_created_files;
      case 'nc_202606240001_chat_ui_context_record':
        return nc_202606240001_chat_ui_context_record;
      case 'nc_202606251200_form_save_draft_to_browser':
        return nc_202606251200_form_save_draft_to_browser;
      case 'nc_202606260000_plans_license_type':
        return nc_202606260000_plans_license_type;
      case 'nc_202606260001_dedupe_user_emails':
        return nc_202606260001_dedupe_user_emails;
      case 'nc_202606271200_hook_comment_config':
        return nc_202606271200_hook_comment_config;
      case 'nc_202606290001_sort_lookup_col':
        return nc_202606290001_sort_lookup_col;
      case 'nc_202607030001_ltar_order_columns':
        return nc_202607030001_ltar_order_columns;
      case 'nc_202607071200_comment_attachments':
        return nc_202607071200_comment_attachments;
      case 'nc_202607090505_snapshot_schedule':
        return nc_202607090505_snapshot_schedule;
      case 'nc_202607091000_comments_meta':
        return nc_202607091000_comments_meta;
      case 'nc_202607251200_interfaces':
        return nc_202607251200_interfaces;
      case 'nc_202607271818_composite_pk_missing_tables_2':
        return nc_202607271818_composite_pk_missing_tables_2;
      case 'nc_202607281200_snapshot_schedule_daily_floor':
        return nc_202607281200_snapshot_schedule_daily_floor;
      case 'nc_202607121506_credit_system':
        return nc_202607121506_credit_system;
      case 'nc_202608071500_ai_col_global_model_reset':
        return nc_202608071500_ai_col_global_model_reset;
      case 'nc_202608121200_base_sections':
        return nc_202608121200_base_sections;
      case 'nc_202608191200_credit_hold_ref_scoped':
        return nc_202608191200_credit_hold_ref_scoped;
      case 'nc_202608201200_automation_sections':
        return nc_202608201200_automation_sections;
      case 'nc_202608211200_widen_entity_id_columns':
        return nc_202608211200_widen_entity_id_columns;
      case 'nc_202608281200_comment_notification_pref_index':
        return nc_202608281200_comment_notification_pref_index;
      case 'nc_202609021200_admin_suspend':
        return nc_202609021200_admin_suspend;
      case 'nc_202609021200_apps':
        return nc_202609021200_apps;
      case 'nc_202609021201_environments':
        return nc_202609021201_environments;
      case 'nc_202609021202_marketplace':
        return nc_202609021202_marketplace;
      case 'nc_202609031200_agents':
        return nc_202609031200_agents;
      case 'nc_202609171500_invite_links':
        return nc_202609171500_invite_links;
      case 'nc_202609091200_mcp_token_permissions':
        return nc_202609091200_mcp_token_permissions;
      case 'nc_202609161200_chat_sessions_agents':
        return nc_202609161200_chat_sessions_agents;
      case 'nc_202609181111_oauth_grant_permissions':
        return nc_202609181111_oauth_grant_permissions;
      case 'nc_202609191200_app_factory':
        return nc_202609191200_app_factory;
      case 'nc_202609211109_code_projects':
        return nc_202609211109_code_projects;
      case 'nc_202609250735_oauth_scope_text':
        return nc_202609250735_oauth_scope_text;
      case 'nc_202609251200_vaults':
        return nc_202609251200_vaults;
      case 'nc_202609260900_interface_detail_default_config':
        return nc_202609260900_interface_detail_default_config;
      case 'nc_202609300900_vault_permissions':
        return nc_202609300900_vault_permissions;
      case 'nc_202610011000_automation_executions_run_control':
        return nc_202610011000_automation_executions_run_control;
      case 'nc_202610040132_normalize_datetime_field_meta_keys':
        return nc_202610040132_normalize_datetime_field_meta_keys;
      case 'nc_202610051531_hq_roadmap':
        return nc_202610051531_hq_roadmap;
      case 'nc_202610071500_invite_links_interface':
        return nc_202610071500_invite_links_interface;
      case 'nc_202610081200_users_recanonicalize_proton_emails':
        return nc_202610081200_users_recanonicalize_proton_emails;
      case 'nc_202610081300_invite_links_app':
        return nc_202610081300_invite_links_app;
      case 'nc_202610081400_col_button_workflow_meta':
        return nc_202610081400_col_button_workflow_meta;
      case 'nc_202610121136_file_references_url_index':
        return nc_202610121136_file_references_url_index;
      case 'nc_202610131500_factory_machines':
        return nc_202610131500_factory_machines;
      case 'nc_202610141200_abuse_reports':
        return nc_202610141200_abuse_reports;
      case 'nc_202610141300_abuse_reports_moderation':
        return nc_202610141300_abuse_reports_moderation;
      case 'nc_202610201426_chat_sessions_factory_slug':
        return nc_202610201426_chat_sessions_factory_slug;
      case 'nc_202610221200_mcp_token_hash':
        return nc_202610221200_mcp_token_hash;
      case 'nc_202610260820_users_sessions_revoked_at':
        return nc_202610260820_users_sessions_revoked_at;
      case 'nc_202610271333_sort_option_order':
        return nc_202610271333_sort_option_order;
      case 'nc_202610271400_factory_repos_coding_agents':
        return nc_202610271400_factory_repos_coding_agents;
      case 'nc_202610301155_compute_instances_widen_compute_id':
        return nc_202610301155_compute_instances_widen_compute_id;
      case 'nc_202610301200_api_token_ip_allowlist':
        return nc_202610301200_api_token_ip_allowlist;
      case 'nc_202610301400_automation_executions_latest_idx':
        return nc_202610301400_automation_executions_latest_idx;
      case 'nc_202611021126_automation_executions_chain':
        return nc_202611021126_automation_executions_chain;
      case 'nc_202611041200_col_rollup_rollup_formula':
        return nc_202611041200_col_rollup_rollup_formula;
      case 'nc_202611051315_list_view_columns_aggregation':
        return nc_202611051315_list_view_columns_aggregation;
      case 'nc_202611060705_teams_scim_team_path':
        return nc_202611060705_teams_scim_team_path;
      case 'nc_202611061200_agents_scope':
        return nc_202611061200_agents_scope;
      case 'nc_202611062030_kanban_view_stack_summary':
        return nc_202611062030_kanban_view_stack_summary;
      case 'nc_202611100742_subscriptions_price_switch':
        return nc_202611100742_subscriptions_price_switch;
      case 'nc_202611111200_auth_token_hash':
        return nc_202611111200_auth_token_hash;
      case 'nc_202611141200_automation_executions_triggered_by':
        return nc_202611141200_automation_executions_triggered_by;
      case 'nc_202611131200_gallery_view_columns_group_by':
        return nc_202611131200_gallery_view_columns_group_by;
      case 'nc_202611151411_user_comments_notifications_preference_last_read_at':
        return nc_202611151411_user_comments_notifications_preference_last_read_at;
      case 'nc_202611231714_comments_fk_column_id':
        return nc_202611231714_comments_fk_column_id;
      case 'nc_202611271200_subscriptions_seat_model_v2':
        return nc_202611271200_subscriptions_seat_model_v2;
      case 'nc_202611281400_plans_seat_product':
        return nc_202611281400_plans_seat_product;
      case 'nc_202612071200_automation_email':
        return nc_202612071200_automation_email;
      case 'nc_202612081000_mobile_sessions':
        return nc_202612081000_mobile_sessions;
      case 'nc_202612091200_session_device':
        return nc_202612091200_session_device;
      case 'nc_202612091430_idempotency_keys':
        return nc_202612091430_idempotency_keys;
      case 'nc_202612101000_app_repos':
        return nc_202612101000_app_repos;
      case 'nc_202612141200_push_devices':
        return nc_202612141200_push_devices;
      case 'nc_202612161800_data_reflection_encrypted':
        return nc_202612161800_data_reflection_encrypted;
      case 'nc_202612241018_meta_times_and_automation_text':
        return nc_202612241018_meta_times_and_automation_text;
      case 'nc_202612251200_abuse_labels':
        return nc_202612251200_abuse_labels;
      case 'nc_202612251330_automation_execution_steps':
        return nc_202612251330_automation_execution_steps;
      case 'nc_202612251400_automations_draft_revision':
        return nc_202612251400_automations_draft_revision;
      case 'nc_202612261300_user_recent_views':
        return nc_202612261300_user_recent_views;
      case 'nc_202612261400_mcp_connectors':
        return nc_202612261400_mcp_connectors;
      case 'nc_202612281018_users_internal_meta':
        return nc_202612281018_users_internal_meta;
      case 'nc_202612291124_notion_imports':
        return nc_202612291124_notion_imports;
    }
  }
}
