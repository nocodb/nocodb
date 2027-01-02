import { ViewLockType } from 'nocodb-sdk'

export { ClientType, IntegrationCategoryType, SyncDataType } from 'nocodb-sdk'

export enum Language {
  ar = 'العربية',
  bn_IN = 'বাংলা',
  cs = 'Czech',
  da = 'Dansk',
  de = 'Deutsch',
  el = 'Ελληνικά',
  en = 'English',
  es = 'Español',
  eu = 'Basque',
  fa = 'فارسی',
  fi = 'Suomalainen',
  fr = 'Français',
  he = 'עברית',
  hi = 'हिन्दी',
  hr = 'Hrvatski',
  hu = 'Magyar',
  id = 'Bahasa Indonesia',
  it = 'Italiano',
  ja = '日本語',
  kn = 'ಕನ್ನಡ',
  ko = '한국어',
  lv = 'Latviešu',
  ml = 'മലയാളം',
  nl = 'Nederlandse',
  no = 'Norsk',
  pl = 'Polski',
  pt = 'Português',
  pt_BR = 'Português (Brasil)',
  ru = 'Pусский',
  sk = 'Slovenčina',
  sl = 'Slovenščina',
  sv = 'Svenska',
  th = 'ไทย',
  tr = 'Türk',
  uk = 'Українська',
  vi = 'Tiếng Việt',
  'zh-Hans' = '简体中文',
  'zh-Hant' = '繁體中文',
}

export enum LanguageAlias {
  zh_CN = 'zh-Hans',
  zh_TW = 'zh-Hant',
}

export enum NavigateDir {
  NEXT,
  PREV,
}

export { ViewLockType as LockType }

export enum TabType {
  TABLE = 'table',
  VIEW = 'view',
  AUTH = 'auth',
  SQL = 'sql',
  ERD = 'erd',
  DOCUMENT = 'doc',
  LAYOUT = 'layout',
  DB = 'db',
}

export enum SmartsheetStoreEvents {
  SORT_RELOAD = 'sort-reload',
  FILTER_RELOAD = 'filter-reload',
  GROUP_BY_RELOAD = 'group-by-reload',
  DATA_RELOAD = 'data-reload',
    ADD_NEW_ROW = 'add-new-row',
  FIELD_RELOAD = 'field-reload',
  FIELD_ADD = 'field-add',
  MAPPED_BY_COLUMN_CHANGE = 'mapped-by-column-change',
  CLEAR_NEW_ROW = 'clear-new-row',
  GROUP_BY_ADD = 'group-by-add',
  GROUP_BY_REMOVE = 'group-by-remove',
  FILTER_ADD = 'filter-add',
  CELL_SELECTED = 'cell-selected',
  FIELD_UPDATE = 'field-update',
  ROW_COLOR_UPDATE = 'row-color-update',
  TRIGGER_RE_RENDER = 'trigger-re-render',
  ON_ROW_COLOUR_INFO_UPDATE = 'on-row-colour-info-update',
  COPIED_VIEW_CONFIG = 'copied-view-config',
  AGGREGATION_RELOAD = 'aggregation-reload',
  INTERFACE_ROW_REFRESH = 'interface-row-refresh',
  /** Toolbar search next/previous; payload `{ direction: 1 | -1 }`. */
  SEARCH_NAVIGATE = 'search-navigate',
}

export enum SmartsheetScriptActions {
  UPDATE_PROGRESS = 'update-progress',
  RESET_PROGRESS = 'reset-progress',
  ACTION = 'action',

  RELOAD_VIEW = 'reload-view',
  RELOAD_ROW = 'reload-row',

  UPDATE_STEP_TITLE = 'update-step-title',
  START_CELL_UPDATE = 'start-cell-update',
  COMPLETE_CELL_UPDATE = 'complete-cell-update',
  CLEAR_SCRIPT_CELL_UPDATES = 'clear-script-cell-updates',

  BULK_ACTION_START = 'bulk-action-start',
  BULK_ACTION_END = 'bulk-action-end',
  BUTTON_ACTION_START = 'button-action-start',
  BUTTON_ACTION_COMPLETE = 'button-action-complete',
  BUTTON_ACTION_PROGRESS = 'button-action-progress',
  BUTTON_ACTION_ERROR = 'button-action-error',
}

export enum DataSourcesSubTab {
  New = 'New',
  Metadata = 'Metadata',
  ERD = 'ERD',
  UIAcl = 'UI ACL',
  Audit = 'Audit',
  Misc = 'Misc',
  Edit = 'Edit',
}

export enum AutomationLogLevel {
  OFF = 'OFF',
  ERROR = 'ERROR',
  ALL = 'ALL',
}

export enum JobStatus {
  COMPLETED = 'completed',
  WAITING = 'waiting',
  ACTIVE = 'active',
  DELAYED = 'delayed',
  FAILED = 'failed',
  PAUSED = 'paused',
  REFRESH = 'refresh',
}

export enum ImportWorkerOperations {
  PROCESS = 'process',
  SET_TABLES = 'setTables',
  SET_CONFIG = 'setConfig',
  GET_SINGLE_SELECT_OPTIONS = 'getSingleSelectOptions',
  GET_MULTI_SELECT_OPTIONS = 'getMultiSelectOptions',
  INIT_SDK = 'initSDK',
}

export enum ImportWorkerResponse {
  PROCESSED_DATA = 'processedData',
  PROGRESS = 'progress',
  SINGLE_SELECT_OPTIONS = 'singleSelectOptions',
  MULTI_SELECT_OPTIONS = 'multiSelectOptions',
  ERROR = 'error',
}

export enum FeatureFlag {
  MANAGED_APP = 'MANAGED_APP',
}

export enum ImportType {
  EXCEL = 'excel',
  CSV = 'csv',
  JSON = 'json',
}

export enum ImportSource {
  FILE = 'file',
  URL = 'url',
  STRING = 'string',
}

export enum PreFilledMode {
  Default = 'default',
  Hidden = 'hidden',
  Locked = 'locked',
}

export enum RichTextBubbleMenuOptions {
  bold = 'bold',
  italic = 'italic',
  underline = 'underline',
  strike = 'strike',
  code = 'code',
  quote = 'quote',
  heading1 = 'heading1',
  heading2 = 'heading2',
  heading3 = 'heading3',
  blockQuote = 'blockQuote',
  bulletList = 'bulletList',
  numberedList = 'numberedList',
  taskList = 'taskList',
  link = 'link',
  image = 'image',
  table = 'table',
}

export enum CoverImageObjectFit {
  FIT = 'fit',
  COVER = 'cover',
}

export enum AuditLogsDateRange {
  Last24H = 'last24H',
  PastWeek = 'pastWeek',
  PastMonth = 'pastMonth',
  PastYear = 'pastYear',
  Custom = 'custom',
}

export enum ExtensionsEvents {
  ADD = 'add',
  DUPLICATE = 'duplicate',
  CLEARDATA = 'clearData',
}

export enum IntegrationStoreEvents {
  INTEGRATION_ADD = 'integration-add',
  /** The caller connected/disconnected their own account on a per-user
   * integration — payload: `{ id, connected_environment_ids }`. */
  USER_CONNECTION_UPDATE = 'user-connection-update',
}

export enum WorkspaceIconType {
  IMAGE = 'IMAGE',
  EMOJI = 'EMOJI',
  ICON = 'ICON',
}

export const EventBusEnum = {
  SmartsheetStore: Symbol('SmartsheetStore'),
  RealtimeBaseUser: Symbol('RealtimeBaseUser'),
  RealtimeViewMeta: Symbol('RealtimeViewMeta'),
  SmartsheetActions: Symbol('SmartSheetActions'),
  Tour: Symbol('Tour'),
}

export enum NcBaseCreateMode {
  FROM_SCRATCH = 'fromScratch',
  FROM_TEMPLATE = 'fromTemplate',
  BUILD_WITH_AI = 'buildWithAi',
  FROM_APP_STORE = 'fromAppStore',
  MANAGED_APP = 'managedApp',
}
