import { PublicAttachmentScope } from 'nocodb-sdk';

export const NC_LICENSE_KEY = 'nc-license-key';
export const NC_APP_SETTINGS = 'nc-app-settings';
export const NC_NON_ATTACHMENT_FIELD_SIZE =
  +process.env['NC_FORM_FIELD_MAX_SIZE'] ||
  +process.env['NC_NON_ATTACHMENT_FIELD_SIZE'] ||
  10 * 1024 * 1024; // 10 MB
export const NC_ATTACHMENT_FIELD_SIZE =
  +process.env['NC_ATTACHMENT_FIELD_SIZE'] || 20 * 1024 * 1024; // 20 MB
// Multipart field-name caps; spread into route-level `limits`, which replace the global ones.
export const NC_MULTIPART_FIELD_LIMITS = {
  fieldArrayIndexLimit: 500,
  fieldNestingDepth: 10,
  fields: 2000,
};
export const NC_WEB_ARTIFACT_MAX_SIZE =
  +process.env['NC_WEB_ARTIFACT_MAX_SIZE'] || 20 * 1024 * 1024; // 20 MB, matches the attachment cap
export const NC_DATA_IMPORT_FILE_SIZE =
  +process.env['NC_DATA_IMPORT_FILE_SIZE'] || 100 * 1024 * 1024; // 100 MB
// xlsx parts exceljs holds in memory: everything but worksheet XML (e.g. sharedStrings)
export const NC_DATA_IMPORT_XLSX_MAX_PART_SIZE =
  +process.env['NC_DATA_IMPORT_XLSX_MAX_PART_SIZE'] ||
  Math.max(200 * 1024 * 1024, 2 * NC_DATA_IMPORT_FILE_SIZE); // 200 MB at the default file size
// whole unzipped workbook; worksheet XML is streamed, so this one is generous
export const NC_DATA_IMPORT_XLSX_MAX_UNZIPPED_SIZE =
  +process.env['NC_DATA_IMPORT_XLSX_MAX_UNZIPPED_SIZE'] ||
  Math.max(1024 * 1024 * 1024, 30 * NC_DATA_IMPORT_FILE_SIZE); // 3 GB at the default file size
export const NC_MAX_ATTACHMENTS_ALLOWED =
  +process.env['NC_MAX_ATTACHMENTS_ALLOWED'] || 10;
export const NC_REFRESH_TOKEN_EXP_IN_DAYS =
  parseInt(process.env.NC_REFRESH_TOKEN_EXP_IN_DAYS, 10) || 30;

// throw error if user provided invalid value
if (!NC_REFRESH_TOKEN_EXP_IN_DAYS || NC_REFRESH_TOKEN_EXP_IN_DAYS <= 0) {
  throw new Error('NC_REFRESH_TOKEN_EXP_IN_DAYS must be a positive number');
}

export const NC_MAX_TEXT_LENGTH = +process.env['NC_MAX_TEXT_LENGTH'] || 100000;

// Ceiling on a single external-source query result buffered into this process.
// Uncapped, one wide page of large text columns can reach hundreds of MB, and
// V8 aborts the process (`Fatal process out of memory: Zone`) before the heap
// limit is ever reached. axios aborts mid-stream at this size, so the bytes are
// never accumulated.
export const NC_EXTERNAL_QUERY_MAX_RESPONSE_SIZE =
  +process.env['NC_EXTERNAL_QUERY_MAX_RESPONSE_SIZE'] || 64 * 1024 * 1024; // 64 MB

// The mail preview scripts point this at packages/nc-mail-assets. Anything but
// an absolute http(s) URL falls back to the CDN: inboxes can't load other paths.
const NC_EMAIL_ASSETS_BASE_URL_ENV = (
  process.env['NC_EMAIL_ASSETS_BASE_URL'] || ''
)
  .trim()
  .replace(/\/+$/, '');
export const NC_EMAIL_ASSETS_BASE_URL = /^https?:\/\/[^/\s]+/i.test(
  NC_EMAIL_ASSETS_BASE_URL_ENV,
)
  ? NC_EMAIL_ASSETS_BASE_URL_ENV
  : 'https://cdn.nocodb.com/emails/v2';

export const NC_RECURSIVE_MAX_DEPTH = 7;

export const QUERY_STRING_FIELD_ID_ON_RESULT = 'fieldIdOnResult';
export const QUERY_STRING_LINKS_AS_LTAR = 'linksAsLtar';

export const S3_PATCH_KEYS = [
  'uploads',
  'thumbnails',
  ...(Object.values(PublicAttachmentScope) as string[]),
];

export const V1_V2_DATA_PAYLOAD_LIMIT =
  +process.env['NC_API_BULK_OPERATION_MAX_RECORDS'] ||
  +process.env['NC_DATA_PAYLOAD_LIMIT'] ||
  100;
export const V3_DATA_PAYLOAD_LIMIT =
  +process.env['NC_API_BULK_OPERATION_MAX_RECORDS'] ||
  +process.env['NC_DATA_PAYLOAD_LIMIT'] ||
  10;
export const V3_META_REQUEST_LIMIT = 10;
// MCP record tools pass this as `maxPayloadOverride`; the public V3 cap above
// is untouched. Same pattern as the AI chat's NC_AI_DATA_PAYLOAD_LIMIT.
// Clamped to the v1/v2 cap: an api-token MCP session is re-checked against that
// one downstream, so a higher value here would only fail later with a different
// number in the message.
export const MCP_DATA_PAYLOAD_LIMIT = Math.min(
  +process.env['NC_MCP_DATA_PAYLOAD_LIMIT'] || 100,
  V1_V2_DATA_PAYLOAD_LIMIT,
);
// Links one MCP link call writes in its single transaction, across all entries
export const MCP_LINK_WRITE_LIMIT =
  +process.env['NC_MCP_LINK_WRITE_LIMIT'] || 1000;

// Max number of rows a user can select as a range in the grid UI (drag / shift-arrow).
// Bounds client-side copy/paste/fill range size; surfaced to the frontend via appInfo.
// Not related to V1_V2_DATA_PAYLOAD_LIMIT, which guards programmatic (api-token) bulk requests.
export const NC_GRID_MAX_SELECTION_LIMIT =
  +process.env['NC_GRID_MAX_SELECTION_LIMIT'] || 1000;
// Max link ids per link request, and per link field in a record body. Link ids
// are cheap next to records, so api tokens get the session budget too: the
// 100/10 record caps would break integrations that link in bulk.
export const LINK_PAYLOAD_LIMIT = Math.max(
  NC_GRID_MAX_SELECTION_LIMIT,
  V1_V2_DATA_PAYLOAD_LIMIT,
);
// Terms per UNION ALL chain, which SQLite caps at 500
// (SQLITE_MAX_COMPOUND_SELECT). knex compiles a multi-row INSERT on SQLite as
// one, so it bounds those too.
export const COMPOUND_SELECT_CHUNK_SIZE = 500;
// Rows per UPDATE matched by an OR of primary keys: SQLite caps expression
// depth at 1000 (SQLITE_MAX_EXPR_DEPTH).
export const UPDATE_BY_PK_CHUNK_SIZE = 500;
// MSSQL rejects a request with more than 2100 bindings; keep some headroom.
export const MSSQL_MAX_BINDINGS = 2000;
// Most rows a bulk update-all snapshots for undo; past it the update isn't undoable.
// Surfaced to the frontend via appInfo so the UI can warn before the write.
export const NC_BULK_UPDATE_UNDO_LIMIT =
  +process.env['NC_BULK_UPDATE_UNDO_LIMIT'] || 10000;
export const MAX_NESTING_DEPTH = 3;
export const MAX_CONCURRENT_TRANSFORMS = 50;
export const NC_ATTACHMENT_URL_MAX_REDIRECT = 3;

export const EMIT_EVENT = {
  HANDLE_ATTACHMENT_URL_UPLOAD: '__nc_handleAttachmentUrlUpload',
};

export const CONTEXT_INFO_EXTRACT_COLUMN_ALIAS = 'extractColumnAlias';
export const CONTEXT_INFO_IS_CACHE_EXTRACT_COLUMN = 'isCacheExtractColumn';

export const META_COL_NAME = 'nc_row_meta';
