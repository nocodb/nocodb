import { Injectable, Logger } from '@nestjs/common';
import {
  AuditV1OperationTypes,
  isLinksOrLTAR,
  NcBaseErrorv2,
  NcErrorType,
  parseProp,
  serializeExcelDateValue,
  serializeImportValue,
  UITypes,
} from 'nocodb-sdk';
import type { Job } from 'bull';
import type {
  ColumnReqType,
  ColumnType,
  FileImportOptions,
  FileImportSheet,
  FileImportType,
  HookType,
  NcRequest,
  RelationTypes,
  UserType,
} from 'nocodb-sdk';
import type { DataImportJobData } from '~/interface/Jobs';
import type { NcContext } from '~/interface/config';
import type Column from '~/models/Column';
import type { IBaseModelSqlV2 } from '~/db/IBaseModelSqlV2';
import type { BaseModelSqlv2 } from '~/db/BaseModelSqlv2';
import type { NewSelectOptions } from '~/modules/jobs/jobs/data-import/select-options';
import { isDataConversionError } from '~/helpers/db-error/utils';
import { describeRowError } from '~/modules/jobs/jobs/data-import/error-formatter';
import { extractNotNullColumnName } from '~/helpers/notNullConstraintErrorHandler';
import {
  deleteImportAttachment,
  openImportAttachmentStream,
} from '~/modules/jobs/jobs/data-import/attachment-stream';
import { getImportHandler } from '~/modules/jobs/jobs/data-import/handlers';
import { ImportSelectGuard } from '~/modules/jobs/jobs/data-import/select-options';
import { assertImportSchemaPermission } from '~/modules/jobs/jobs/data-import/schema-permission';
import { formatExcelDate } from '~/modules/jobs/jobs/data-import/handlers/excel-import.handler';
import { JobsLogService } from '~/modules/jobs/jobs/jobs-log.service';
import { TablesService } from '~/services/tables.service';
import { ColumnsService } from '~/services/columns.service';
import { BulkDataAliasService } from '~/services/bulk-data-alias.service';
import {
  Agent,
  Audit,
  Hook,
  Model,
  Permission,
  Source,
  Workflow,
} from '~/models';
import { NcError } from '~/helpers/catchError';
import { elapsedTime, initTime } from '~/modules/jobs/helpers';
import Noco from '~/Noco';
import { MetaTable } from '~/utils/globals';
import { generateAuditV1Payload } from '~/utils/audit';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { processConcurrently } from '~/utils';
import { isDeadlockError } from '~/helpers/db-error/utils';
import { chunkArray } from '~/utils/tsUtils';
import { batchLinkBroadcasts } from '~/db/BaseModelSqlv2/link-broadcast-batch';
import { searchIndexQueue } from '~/db/search/searchIndexQueue';
import {
  getLtarDisplayValueContext,
  resolveLtarDisplayValuesToPks,
} from '~/helpers/ltarDisplayValueResolver';
import {
  DEFAULT_LINK_DELIMITER,
  linkCellDelimiter,
  SINGLE_TARGET_RELATIONS,
  splitDisplayValues,
} from '~/helpers/linkCellValues';

const BATCH_SIZE = 1000;
const MAX_ERROR_SAMPLES = 1000;
// Read at runtime; the env override is for tests, to reach the limit with few rows.
const getMaxSystemErrors = () =>
  Math.max(1, +process.env.NC_DATA_IMPORT_MAX_SYSTEM_ERRORS || 20);
/** Distinct display values resolved per related-table lookup query. */
const LINK_RESOLVE_CHUNK = 200;
/** Parent rows linked in parallel during the link phase. */
const LINK_CONCURRENCY = 25;
/** Retries of a link write the database aborted to break a deadlock. */
const LINK_DEADLOCK_RETRIES = 3;
/**
 * Flush accumulated link intents to the DB once this many pile up, instead of
 * holding the whole sheet's `{pk, values}` map in memory until the end. Keeps
 * import memory bounded regardless of file size (a resolved-value cache carries
 * across flushes so repeated display values aren't re-resolved each time).
 *
 * Read at runtime (not module load) and env-overridable so tests can force the
 * multi-flush path.
 */
const LINK_FLUSH_THRESHOLD_DEFAULT = 50_000;
const getLinkFlushThreshold = () =>
  +process.env.NC_DATA_IMPORT_LINK_FLUSH_THRESHOLD ||
  LINK_FLUSH_THRESHOLD_DEFAULT;
/**
 * Row-level errors are retried one-by-one; everything else fails the batch.
 * A DB data error (bad date, value too long, ...) is row-level too.
 */
const ROW_LEVEL_ERRORS = new Set<NcErrorType>([
  NcErrorType.ERR_DUPLICATE_RECORD,
  NcErrorType.FIELD_UNIQUE_CONSTRAINT_VIOLATION,
  NcErrorType.ERR_INVALID_VALUE_FOR_FIELD,
  NcErrorType.ERR_INVALID_JSON,
  NcErrorType.ERR_INVALID_ATTACHMENT_JSON,
  // A required (NOT NULL) column left empty, e.g. a select value left out.
  NcErrorType.ERR_REQUIRED_FIELD_MISSING,
]);

/** A required (NOT NULL) column left empty. */
function isRequiredFieldError(err: unknown): boolean {
  if (
    err instanceof NcBaseErrorv2 &&
    err.error === NcErrorType.ERR_REQUIRED_FIELD_MISSING
  ) {
    return true;
  }
  return (
    extractNotNullColumnName(err) !== undefined ||
    extractNotNullColumnName((err as { cause?: unknown })?.cause) !== undefined
  );
}

/**
 * A batch error the per-row retry can isolate. On mux sources the driver error
 * is wrapped in an external NcError and kept as its `cause`.
 */
export function isRowLevelImportError(err: unknown): boolean {
  if (err instanceof NcBaseErrorv2 && ROW_LEVEL_ERRORS.has(err.error)) {
    return true;
  }
  const cause = (err as { cause?: unknown })?.cause;
  return (
    isDataConversionError(err) ||
    isDataConversionError(cause) ||
    extractNotNullColumnName(err) !== undefined ||
    extractNotNullColumnName(cause) !== undefined
  );
}

export interface ColumnMapEntry {
  destCn: string;
  uidt: string;
  col: ColumnType;
}

/** A source column mapped to a link (LTAR) destination column. */
interface LtarColMapEntry {
  colId: string;
  /** null = the whole cell is one display value (single-target links). */
  delimiter: string | null;
}

/** One inserted parent row's pk + the display values to link for a column. */
interface LinkAccumEntry {
  pk: string | number;
  values: string[];
}

/**
 * Coerce a raw imported value into the type expected by the destination column.
 *
 * Delegates to the SDK's `serializeImportValue` — the single source of truth
 * shared with the client-side CSV-upload extension so both import paths produce
 * identical rows.
 *
 * Excel-only pre-step: Excel stores dates as numeric serials. When a date cell
 * isn't date-*formatted* (General / numeric format), the xlsx parser yields the
 * raw serial integer rather than a Date; a date-typed destination then receives
 * a bare number and the DB rejects it (`… is of type date but expression is of
 * type integer`). Convert the serial here — gated on Excel + a date column, so
 * CSV/JSON date strings are untouched and flow straight through.
 */
export function coerceValue(
  raw: any,
  mapping: ColumnMapEntry,
  importType: FileImportType,
  dateOptions?: { timezone?: string; applyFieldTimezone?: boolean },
): any {
  const isDateColumn =
    mapping.uidt === UITypes.Date || mapping.uidt === UITypes.DateTime;
  if (importType === 'excel' && raw instanceof Date) {
    // Excel date cells carry no zone: store them as UTC, as serials are
    if (isDateColumn) {
      return serializeExcelDateValue(
        raw.getTime() / 86400000 + 25569,
        mapping.col,
      );
    }
    raw = formatExcelDate(raw);
  }
  if (importType === 'excel' && typeof raw === 'number' && isDateColumn) {
    return serializeExcelDateValue(raw, mapping.col);
  }
  return serializeImportValue(raw, mapping.col, dateOptions);
}

interface SheetResult {
  sheetName?: string;
  tableId: string;
  tableName: string;
  rowsInserted: number;
  rowsFailed: number;
  /** Record links created during the link phase. */
  linksCreated: number;
  /** Display values that matched no related record (skipped). */
  valuesUnmatched: number;
  /** Links that matched a record but failed to attach (addLinks threw). */
  linksFailed: number;
  /** Select values left out because they aren't options of their field. */
  selectValuesSkipped: number;
  errors: Array<{ row: number; error: string }>;
}

@Injectable()
export class DataImportProcessor {
  private readonly logger = new Logger(DataImportProcessor.name);

  constructor(
    private readonly tablesService: TablesService,
    private readonly columnsService: ColumnsService,
    private readonly bulkDataService: BulkDataAliasService,
    private readonly jobsLogService: JobsLogService,
  ) {}

  async job(job: Job<DataImportJobData>) {
    const log = (msg: string, verbose = false) => {
      this.jobsLogService.sendLog(job, { message: msg });
      if (verbose) this.logger.debug(msg);
      else this.logger.log(msg);
    };
    return this.run(job.data, log);
  }

  /**
   * Core import — runnable without a queue. The Bull `job()` wraps this with a
   * job-bound logger; the AI chat import tool calls it directly for a SYNCHRONOUS
   * import, so it can return real row counts to the user instead of "started".
   */
  async run(
    data: Omit<DataImportJobData, 'jobName'>,
    log: (msg: string, verbose?: boolean) => void = () => undefined,
    opts: { cleanupAttachment?: boolean } = {},
  ) {
    const hrTime = initTime();
    const { attachment, importType, sheets, options, user } = data;

    // The MCP and AI chat tools call run() directly, past the service's check.
    assertImportSchemaPermission(data.context, {
      sheets,
      options,
      user,
      scope: data.scope,
    });

    const parentAuditId = await Noco.ncAudit.genNanoid(MetaTable.AUDIT);
    // Roles and base permissions ride along so table/field permission checks
    // in the insert path enforce here as they do on the request.
    const req: NcRequest = {
      user,
      permissions:
        data.context?.permissions ??
        (await Permission.list(data.context, data.baseId)),
      clientIp: data.req?.clientIp,
      ncMcpProvenance: data.req?.ncMcpProvenance,
      ncBaseId: data.baseId,
      ncSourceId: data.sourceId,
      ncParentAuditId: parentAuditId,
    } as NcRequest;

    let auditTableNames: string;
    if (options.importDataOnly) {
      const resolved = await Promise.all(
        sheets
          .map((s) => s.tableId)
          .filter((id): id is string => Boolean(id))
          .map((id) => Model.get(data.context, id)),
      );
      auditTableNames = resolved
        .filter(Boolean)
        .map((m) => m!.title)
        .join(', ');
    } else {
      auditTableNames = sheets
        .map((s) => s.tableName)
        .filter(Boolean)
        .join(', ');
    }

    await Audit.insert(
      await generateAuditV1Payload(AuditV1OperationTypes.DATA_IMPORT, {
        context: data.context,
        details: {
          file_name: attachment.title || `${importType}-import`,
          import_type: importType,
          import_data_only: options.importDataOnly,
          table_name: auditTableNames,
          columns_count: sheets.reduce(
            (sum, s) => sum + (s.columns?.length ?? 0),
            0,
          ),
          sheets_count: sheets.length > 1 ? sheets.length : undefined,
        },
        req,
        id: parentAuditId,
      }),
    );

    log(`Starting ${importType.toUpperCase()} import...`, true);

    const results: SheetResult[] = [];

    try {
      for (const spec of sheets) {
        results.push(
          await this.importSheet({
            context: data.context,
            importType,
            spec,
            options,
            attachment,
            parserConfig: data.parserConfig,
            user,
            baseId: data.baseId,
            sourceId: data.sourceId,
            scope: data.scope,
            req,
            log,
          }),
        );
      }

      const rowsInserted = results.reduce((s, r) => s + r.rowsInserted, 0);
      const rowsFailed = results.reduce((s, r) => s + r.rowsFailed, 0);
      const linksCreated = results.reduce((s, r) => s + r.linksCreated, 0);
      const valuesUnmatched = results.reduce(
        (s, r) => s + r.valuesUnmatched,
        0,
      );
      const linksFailed = results.reduce((s, r) => s + r.linksFailed, 0);
      const selectValuesSkipped = results.reduce(
        (s, r) => s + r.selectValuesSkipped,
        0,
      );
      const errorsCount = results.reduce((s, r) => s + r.errors.length, 0);
      const sampleError = results
        .flatMap((r) => r.errors)
        .find((e) => e?.error)?.error;

      elapsedTime(
        hrTime,
        `${importType.toUpperCase()} import completed for ${
          results.length
        } table(s)`,
        'fileImport',
      );
      log(
        JSON.stringify({
          status: 'completed',
          rowsInserted,
          rowsFailed,
          linksCreated,
          valuesUnmatched,
          linksFailed,
          selectValuesSkipped,
          errorsCount,
          tableIds: results.map((r) => r.tableId),
          ...(sampleError ? { sampleError } : {}),
        }),
        true,
      );
      log(
        `Import completed: ${rowsInserted} rows inserted, ${rowsFailed} failed` +
          (linksCreated || valuesUnmatched || linksFailed
            ? `, ${linksCreated} links created, ${valuesUnmatched} unmatched` +
              (linksFailed ? `, ${linksFailed} failed to link.` : '.')
            : '.') +
          (selectValuesSkipped
            ? ` ${selectValuesSkipped} select value(s) weren't field options and were left out.`
            : ''),
        true,
      );

      return {
        rowsInserted,
        rowsFailed,
        linksCreated,
        valuesUnmatched,
        linksFailed,
        selectValuesSkipped,
        sheets: results,
      };
    } catch (e) {
      this.logger.error(
        `${importType.toUpperCase()} import failed: ${e.message}`,
        e.stack,
      );
      log('Import failed due to an internal error.', true);

      // NcError messages are user-safe; other errors (knex, etc.) may leak
      // schema details — fall back to a generic message.
      const safeMessage =
        e instanceof NcBaseErrorv2
          ? e.message
          : 'Import failed. Please check the file format and try again.';

      const err = new Error(safeMessage) as Error & { data: unknown };
      err.data = { sheets: results };
      if (e?.stack) err.stack = e.stack;
      throw err;
    } finally {
      if (opts.cleanupAttachment !== false) {
        try {
          await deleteImportAttachment(attachment, {
            context: data.context,
            userId: user?.id,
          });
        } catch (e) {
          this.logger.warn(`Failed to cleanup temp file: ${e.message}`);
        }
      }
    }
  }

  /** Create-or-lookup the table, build the column map, then stream rows in. */
  private async importSheet(params: {
    context: NcContext;
    baseId: string;
    sourceId: string;
    importType: FileImportType;
    attachment: DataImportJobData['attachment'];
    parserConfig: DataImportJobData['parserConfig'];
    options: FileImportOptions;
    spec: FileImportSheet;
    user: Partial<UserType>;
    scope?: DataImportJobData['scope'];
    req: NcRequest;
    log: (msg: string, verbose?: boolean) => void;
  }): Promise<SheetResult> {
    const {
      context,
      baseId,
      sourceId,
      importType,
      attachment,
      parserConfig,
      options,
      scope,
      spec,
      user,
      req,
      log,
    } = params;
    const sheetLabel = spec.sheetName ? ` "${spec.sheetName}"` : '';

    // ── Resolve target table (create or look up)
    let tableId = spec.tableId;
    let tableName = spec.tableName;

    if (!options.importDataOnly) {
      log(`Creating table "${tableName}"...`, true);

      const source = await Source.get(context, sourceId);
      if (!source) NcError.sourceNotFound(sourceId);

      const created = await this.tablesService.tableCreate(context, {
        baseId,
        sourceId,
        table: {
          table_name: tableName,
          title: tableName,
          columns: (spec.columns ?? []).map((col) => ({
            title: col.title,
            column_name: col.column_name,
            uidt: col.uidt as UITypes,
            dtxp: col.dtxp,
            meta: col.meta,
          })),
        },
        user: user as UserType,
        req,
        trimTableName: true,
      });

      tableId = created.id;
      tableName = created.title;
      log(`Table "${tableName}" created successfully.`, true);
    }

    if (!tableId) NcError.badRequest('Table ID could not be determined');

    const model = await Model.get(context, tableId);
    if (!model) NcError.tableNotFound(tableId);
    if (!tableName) tableName = model.title;
    await model.getColumns();

    // ── Create any user-requested new columns on the existing table before
    // resolving the map, then refresh so they're picked up below.
    let createdColumns = new Map<string, ColumnType>();
    if (
      !scope &&
      options.importDataOnly &&
      spec.columnMapping?.some((m) => m.enabled && m.createColumn)
    ) {
      createdColumns = await this.createMappedColumns({
        context,
        tableId,
        spec,
        user,
        req,
        log,
      });
      await model.getColumns();
    }

    // ── Build source-col → dest-col map
    const tableColumns = model.columns as any[];
    const findDest = (name: string) =>
      tableColumns.find((c) => c.column_name === name || c.title === name);

    const colMap: Record<string, ColumnMapEntry> = {};
    // Link (LTAR) destinations are handled in a separate post-insert phase —
    // their cells hold display values to resolve, not scalar data to insert.
    const ltarColMap: Record<string, LtarColMapEntry> = {};

    // A scoped (interface page) import writes only its allowed fields, never links.
    const scopeColumnIds = scope ? new Set(scope.allowedColumnIds) : null;

    const classifyDest = (
      srcColName: string,
      dest: any,
      delimiter?: string,
    ) => {
      if (
        scopeColumnIds &&
        (!scopeColumnIds.has(dest.id) || isLinksOrLTAR(dest))
      )
        return;
      if (isLinksOrLTAR(dest)) {
        ltarColMap[srcColName] = {
          colId: dest.id,
          delimiter: delimiter || DEFAULT_LINK_DELIMITER,
        };
      } else {
        colMap[srcColName] = {
          destCn: dest.column_name,
          uidt: dest.uidt,
          col: dest,
        };
      }
    };

    if (options.importDataOnly && spec.columnMapping) {
      // Explicit user mapping wins — disabled/renamed entries are respected.
      for (const m of spec.columnMapping) {
        if (!m.enabled) continue;
        const src = (spec.columns ?? []).find(
          (c) => c.column_name === m.sourceCn || c.title === m.sourceCn,
        );
        // For a "create new field" row, map to the column we actually created
        // (resolved by id). If creation was skipped because the title matched an
        // existing field, fall back to that existing column by TITLE only —
        // never by column_name, so a name-only clash can't silently reroute the
        // imported data into an unrelated existing column.
        if (scope && m.createColumn) continue;
        const dest = m.createColumn
          ? createdColumns.get(m.sourceCn) ??
            tableColumns.find((c) => c.title === m.destCn)
          : findDest(m.destCn);
        if (src && dest) {
          classifyDest(src.column_name, dest, m.linkConfig?.delimiter);
        }
      }
    } else {
      for (const col of spec.columns ?? []) {
        const dest = findDest(col.column_name) ?? findDest(col.title);
        if (dest) classifyDest(col.column_name, dest);
      }
    }

    if (
      Object.keys(colMap).length === 0 &&
      Object.keys(ltarColMap).length === 0
    ) {
      NcError.badRequest(
        'No valid column mappings found. Please check your column configuration.',
      );
    }

    if (!options.shouldImportData) {
      log(`Sheet${sheetLabel}: schema only, no data imported.`, true);
      return {
        sheetName: spec.sheetName,
        tableId,
        tableName: tableName as string,
        rowsInserted: 0,
        rowsFailed: 0,
        linksCreated: 0,
        valuesUnmatched: 0,
        linksFailed: 0,
        selectValuesSkipped: 0,
        errors: [],
      };
    }

    log(
      spec.sheetName
        ? `Importing sheet "${spec.sheetName}" → "${tableName}"...`
        : 'Importing data...',
      true,
    );

    // Rows stay searchable through their marks; indexed once, after the import.
    const releaseSearchIndex = searchIndexQueue.hold(context, model.id);
    const stats = await this.streamSheetData({
      context,
      baseId,
      importType,
      attachment,
      parserConfig,
      options,
      spec,
      tableId,
      tableName: tableName as string,
      model,
      colMap,
      ltarColMap,
      createdColumnIds: new Set([...createdColumns.values()].map((c) => c.id)),
      req,
      log,
    }).finally(releaseSearchIndex);

    log(
      `Sheet${sheetLabel}: ${stats.rowsInserted} rows inserted, ${stats.rowsFailed} failed` +
        (stats.linksCreated || stats.valuesUnmatched || stats.linksFailed
          ? `, ${stats.linksCreated} links created, ${stats.valuesUnmatched} unmatched` +
            (stats.linksFailed ? `, ${stats.linksFailed} failed to link.` : '.')
          : '.'),
      true,
    );

    return {
      sheetName: spec.sheetName,
      tableId,
      tableName: tableName as string,
      rowsInserted: stats.rowsInserted,
      rowsFailed: stats.rowsFailed,
      linksCreated: stats.linksCreated,
      valuesUnmatched: stats.valuesUnmatched,
      linksFailed: stats.linksFailed,
      selectValuesSkipped: stats.selectValuesSkipped,
      errors: stats.errors.slice(0, 100),
    };
  }

  /**
   * Create the new columns requested via `columnMapping[].createColumn` on an
   * existing table. Each new column inherits the source column's title and
   * type (text by default — the importer detects no types in data-only mode).
   *
   * Skipping is keyed on existing column TITLES only: a create request whose
   * title matches an existing title is treated as "map to that field" (and
   * skipped). We intentionally do NOT skip on a `column_name`-only match —
   * `columnAdd` dedupes the generated `column_name`, and skipping there would
   * leave the row to be silently rerouted into an unrelated existing column.
   *
   * A per-column `columnAdd` failure (e.g. plan column limit, sandbox guard) is
   * logged and skipped rather than aborting the whole import.
   *
   * Returns a `sourceCn -> created column` map so the caller can map those rows
   * to the column actually created instead of resolving by name (which could
   * otherwise match a pre-existing column that shares the same name).
   */
  private async createMappedColumns(params: {
    context: NcContext;
    tableId: string;
    spec: FileImportSheet;
    user: Partial<UserType>;
    req: NcRequest;
    log: (msg: string, verbose?: boolean) => void;
  }): Promise<Map<string, ColumnType>> {
    const { context, tableId, spec, user, req, log } = params;

    const model = await Model.get(context, tableId);
    if (!model) NcError.tableNotFound(tableId);
    await model.getColumns();

    // Existing titles — a create request matching one of these maps to the
    // existing field instead of creating a duplicate.
    const takenTitles = new Set<string>();
    for (const c of model.columns as any[]) {
      if (c.title) takenTitles.add(c.title);
    }

    // sourceCn -> title we created for it (resolved to columns after the loop).
    const createdTitleBySource = new Map<string, string>();

    for (const m of spec.columnMapping ?? []) {
      if (!m.enabled || !m.createColumn) continue;

      const src = (spec.columns ?? []).find(
        (c) => c.column_name === m.sourceCn || c.title === m.sourceCn,
      );
      if (!src) continue;

      const title = (m.destCn || src.title || src.column_name)?.trim();
      if (!title || takenTitles.has(title)) continue;

      const column = {
        title,
        uidt: (src.uidt as UITypes) || UITypes.SingleLineText,
        ...(src.dtxp ? { dtxp: src.dtxp } : {}),
        ...(src.meta ? { meta: src.meta } : {}),
      } as ColumnReqType;

      log(`Creating field "${title}"...`, true);
      try {
        await this.columnsService.columnAdd(context, {
          tableId,
          column,
          user: user as UserType,
          req,
        });
        takenTitles.add(title);
        createdTitleBySource.set(m.sourceCn, title);
      } catch (e) {
        // Don't fail the whole import for one field — skip it and let this
        // source column fall through as unmapped.
        log(
          `Failed to create field "${title}": ${
            (e as Error)?.message ?? e
          }. Skipping this field.`,
          true,
        );
      }
    }

    const created = new Map<string, ColumnType>();
    if (createdTitleBySource.size) {
      await model.getColumns();
      const byTitle = new Map<string, any>();
      for (const c of model.columns as any[]) {
        if (c.title) byTitle.set(c.title, c);
      }
      for (const [sourceCn, title] of createdTitleBySource) {
        const col = byTitle.get(title);
        if (col) created.set(sourceCn, col);
      }
    }
    return created;
  }

  /**
   * Stream rows from the handler, coerce types, batch into bulk inserts. On
   * batch failure: retry row-by-row for known row-level errors; bail after
   * too many system-level failures.
   */
  private async streamSheetData(params: {
    context: NcContext;
    baseId: string;
    importType: FileImportType;
    attachment: DataImportJobData['attachment'];
    parserConfig: DataImportJobData['parserConfig'];
    options: FileImportOptions;
    spec: FileImportSheet;
    tableId: string;
    tableName: string;
    model: Model;
    colMap: Record<string, ColumnMapEntry>;
    ltarColMap: Record<string, LtarColMapEntry>;
    /** Columns this import created on an existing table. */
    createdColumnIds: Set<string>;
    req: NcRequest;
    log: (msg: string, verbose?: boolean) => void;
  }) {
    const {
      context,
      baseId,
      importType,
      attachment,
      parserConfig,
      options,
      spec,
      tableId,
      tableName,
      model,
      colMap,
      ltarColMap,
      createdColumnIds,
      req,
      log,
    } = params;

    let baseModel: IBaseModelSqlV2 | undefined;
    const getBaseModel = async () =>
      (baseModel ??= await Model.getBaseModelSQL(context, {
        model,
        dbDriver: await NcConnectionMgrv2.get(
          await Source.get(context, model.source_id),
        ),
      }));

    // Fields this import created took their options from a sample of the file,
    // so the rest of the file may add more; existing fields only take new
    // options when the user allowed it.
    const selectGuard = await ImportSelectGuard.create(
      Object.values(colMap).map((m) => ({
        destCn: m.destCn,
        col: m.col as Column,
      })),
      (col) =>
        !!options.typecast ||
        !options.importDataOnly ||
        createdColumnIds.has(col.id),
      getBaseModel,
    );

    const readStream = await openImportAttachmentStream(
      importType,
      attachment,
      { context, userId: req?.user?.id },
      parserConfig.encoding,
    );
    const handler = getImportHandler(importType);
    // The grid shows a field's own timezone only when EE is active (appInfo.ee)
    const dateOptions = {
      timezone: options.timezone,
      applyFieldTimezone: Noco.isEE(),
    };

    // Imports skip hooks for speed, so nothing listening for inserts ever fired
    // on CSV upload — not "record matches condition", not after-insert webhooks.
    // Keep the fast path unless the table actually has a listener; the readback
    // and per-row audit that hooks cost are then paid only where they're wanted.
    // Resolved once per sheet. Best-effort: a metadata hiccup here must not
    // abort the sheet — fall back to the pre-existing skip-hooks behavior.
    const [hasRecordWorkflows, hasRecordAgents, insertHooks] =
      await Promise.all([
        Workflow.hasRecordInsertTriggers(context, tableId).catch((e) => {
          this.logger.warn(
            `Failed to resolve record-insert workflow triggers for model ${tableId}: ${e?.message}`,
          );
          return false;
        }),
        // Agents subscribe to the same record events workflows do, through
        // their own dependency rows — asking only about workflows meant an
        // agent watching for new records never woke up on a file import.
        Agent.hasRecordInsertTriggers(context, tableId).catch((e) => {
          this.logger.warn(
            `Failed to resolve record-insert agent triggers for model ${tableId}: ${e?.message}`,
          );
          return false;
        }),
        // Same lookup handleHooks itself performs for 'after.bulkInsert', so
        // the gate can't drift from what would actually be dispatched.
        Hook.list(context, {
          fk_model_id: tableId,
          event: 'after',
          operation: 'bulkInsert' as HookType['operation'][0],
        }).catch((e) => {
          this.logger.warn(
            `Failed to resolve after-insert hooks for model ${tableId}: ${e?.message}`,
          );
          return [];
        }),
      ]);
    // A User field set to notify added users counts as a listener too: the
    // after-insert path sends them one notification per batch.
    const hasNotifyUserField = (await model.getColumns()).some(
      (c) => c.uidt === UITypes.User && parseProp(c.meta)?.notify,
    );
    const skipHooks = !(
      hasRecordWorkflows ||
      hasRecordAgents ||
      hasNotifyUserField ||
      insertHooks.some((hook) => hook.active)
    );

    const stats = {
      rowsInserted: 0,
      rowsFailed: 0,
      linksCreated: 0,
      valuesUnmatched: 0,
      linksFailed: 0,
      selectValuesSkipped: 0,
      errors: [] as Array<{ row: number; error: string }>,
    };
    let batch: Record<string, any>[] = [];
    let processedRows = 0;
    let systemErrorCount = 0;
    const linkFlushThreshold = getLinkFlushThreshold();

    // Link phase bookkeeping: per LTAR column id → inserted rows' pk + the
    // display values to link. Only rows with at least one link value are kept.
    const ltarSrcCols = Object.keys(ltarColMap);
    const hasLtar = ltarSrcCols.length > 0;
    const linkAccum = new Map<string, LinkAccumEntry[]>();
    // Parallel to `batch`: each entry is the row's [colId, values][] or null.
    let batchLtar: Array<Array<[string, string[]]> | null> = [];
    // Parallel to `batch`: each row's select values left out (counted once it
    // lands) and new options (added once it lands).
    let batchSelect: Array<ReturnType<ImportSelectGuard['apply']>> = [];
    // Number of {pk, values} entries currently held in `linkAccum` — drives the
    // periodic flush so memory stays bounded on large imports.
    let pendingLinkRows = 0;
    // Per-column display-value → pk (or null = resolved-but-unmatched) cache,
    // shared across flushes so each distinct value is resolved at most once.
    const resolvedLinkCache = new Map<
      string,
      Map<string, string | number | null>
    >();

    // Insert hooks for rows with link values wait until the link step has
    // written them, so listeners see the links. Other rows fire on insert.
    const deferHooks = !skipHooks && hasLtar;
    let deferredHookPks: (string | number)[] = [];

    // dispatchInsertHooks reads rows back by pk, so a pk-less table can't defer.
    const hasPk = !!model.primaryKeys?.length;

    const dispatchHooks = async (pks: (string | number)[]) => {
      if (!pks.length) return;
      // The rows are committed; a hook failure must not fail the import, and
      // one failing chunk must not skip the chunks after it.
      for (const chunk of chunkArray(pks.map(String), BATCH_SIZE)) {
        try {
          await (await getBaseModel()).dispatchInsertHooks(chunk, req);
        } catch (e: any) {
          this.logger.error(
            `after-insert hooks failed on import for model ${model.id}: ${e?.message}`,
            e?.stack,
          );
        }
      }
    };

    const fireInsertHooks = async (pks: (string | number)[]) => {
      if (deferHooks) await dispatchHooks(pks);
    };

    const fireDeferredInsertHooks = async () => {
      const pks = deferredHookPks;
      deferredHookPks = [];
      await fireInsertHooks(pks);
    };

    // Self-referential link columns (related table == the table being imported)
    // may reference rows that appear LATER in the same file, so they can only be
    // resolved correctly once every row is inserted. If any mapped link is
    // self-referential, skip mid-stream flushing and resolve once at the end
    // (the original behavior) so forward self-references aren't missed — memory
    // in that rare case stays bounded by the import file-size cap. Cross-table
    // links (target table not mutated by this import) still flush incrementally.
    let hasSelfRefLink = false;
    if (hasLtar) {
      for (const srcCol of ltarSrcCols) {
        const col = (model.columns as any[]).find(
          (c) => c.id === ltarColMap[srcCol].colId,
        );
        if (!col) continue;
        const colOpt = (await col.getColOptions()) as {
          fk_related_model_id?: string;
          type?: string;
        } | null;
        ltarColMap[srcCol].delimiter = linkCellDelimiter(
          ltarColMap[srcCol].delimiter,
          SINGLE_TARGET_RELATIONS.includes(colOpt?.type as RelationTypes),
        );
        if (colOpt?.fk_related_model_id === model.id) {
          hasSelfRefLink = true;
        }
      }
    }

    // `fireNow` collects the pks of rows with no link values to hook on insert.
    const accumulateRow = (
      pk: string | number,
      rowLtar: Array<[string, string[]]> | null,
      fireNow: (string | number)[],
    ) => {
      if (pk === undefined || pk === null) return;
      if (!rowLtar) {
        fireNow.push(pk);
        return;
      }
      deferredHookPks.push(pk);
      for (const [colId, values] of rowLtar) {
        let arr = linkAccum.get(colId);
        if (!arr) {
          arr = [];
          linkAccum.set(colId, arr);
        }
        arr.push({ pk, values });
        pendingLinkRows++;
      }
    };

    const insert = async (
      rows: Record<string, any>[],
      onInsertedPks?: (pks: (string | number)[]) => void,
      deferBatchHooks = false,
    ) => {
      // When pks are captured, bulkInsert (EE) reports them once the rows are
      // committed: a later step failing (search index, stats) must not count
      // them as failed. Batches that capture no pks keep the old behaviour.
      let committed = false;
      try {
        await this.bulkDataService.bulkDataInsert(context, {
          baseName: baseId,
          tableName: tableId,
          body: rows,
          cookie: req,
          skip_hooks: skipHooks || deferHooks || deferBatchHooks,
          raw: true,
          skipPayloadLimit: true,
          ...(options.typecast ? { typecast: 'true' } : {}),
          ...(onInsertedPks
            ? {
                onInsertedPks: (pks: (string | number)[]) => {
                  committed = true;
                  onInsertedPks(pks);
                },
              }
            : {}),
        });
      } catch (e: any) {
        if (!committed) throw e;
        this.logger.error(
          `Import insert failed after its rows were committed: ${e?.message}`,
          e?.stack,
        );
      }
    };

    const progressKey = spec.tableName || tableName;

    const reportProgress = () =>
      log(
        JSON.stringify({
          status: 'progress',
          tableName: progressKey,
          sheetName: spec.sheetName,
          rowsInserted: stats.rowsInserted,
          rowsFailed: stats.rowsFailed,
          totalProcessed: processedRows,
        }),
        true,
      );

    const flush = async () => {
      if (!batch.length) return;
      const pending = batch;
      const pendingLtar = batchLtar;
      const pendingSelect = batchSelect;
      batch = [];
      batchLtar = [];
      batchSelect = [];
      const batchStartRow = processedRows - pending.length + 1;
      // Rows that landed with values that aren't options yet.
      const landedNew: NewSelectOptions[] = [];
      // Hooks see the new options: they fire once those are added.
      const deferForOptions =
        !skipHooks &&
        !deferHooks &&
        hasPk &&
        pendingSelect.some((sel) => sel.newOptions);
      const capturePks = hasLtar || deferForOptions;
      // Pks whose insert hooks fire after the options are added.
      const hookPks: (string | number)[] = [];

      try {
        let insertedPks: (string | number)[] = [];
        await insert(
          pending,
          capturePks ? (pks) => (insertedPks = pks) : undefined,
          deferForOptions,
        );
        stats.rowsInserted += pending.length;
        if (deferForOptions) hookPks.push(...insertedPks);
        for (let i = 0; i < pending.length; i++) {
          stats.selectValuesSkipped += pendingSelect[i].removed;
          if (pendingSelect[i].newOptions) {
            landedNew.push(pendingSelect[i].newOptions);
          }
        }
        if (hasLtar) {
          // PG `returning` / mysql-sqlite one-by-one keep insertion order, so
          // insertedPks[i] corresponds to pending[i].
          for (let i = 0; i < pendingLtar.length; i++) {
            accumulateRow(insertedPks[i], pendingLtar[i], hookPks);
          }
        }
      } catch (err: any) {
        this.logger.error(
          `Bulk insert failed for batch of ${pending.length} rows at row ~${processedRows}: ${err.message}`,
          err.stack,
        );

        const isRowLevel = isRowLevelImportError(err);
        if (!isRowLevel) {
          stats.rowsFailed += pending.length;
          // Surface the underlying message (DB constraint text, etc.) once
          // per batch so the UI has something concrete to show rather than
          // a generic placeholder.
          if (stats.errors.length < MAX_ERROR_SAMPLES) {
            stats.errors.push({
              row: batchStartRow,
              error: describeRowError(err),
            });
          }
          if (++systemErrorCount >= getMaxSystemErrors()) throw err;
          return;
        }

        // Retry one-by-one so well-formed rows in the batch still make it in.
        const insertedBefore = stats.rowsInserted;
        // Rows that failed on a missing required value, and one such error: the
        // reason a stop reports.
        let requiredFailed = 0;
        let requiredErr: unknown;
        for (let i = 0; i < pending.length; i++) {
          try {
            let rowPk: string | number | undefined;
            await insert(
              [pending[i]],
              capturePks ? (pks) => (rowPk = pks[0]) : undefined,
              deferForOptions,
            );
            stats.rowsInserted += 1;
            stats.selectValuesSkipped += pendingSelect[i].removed;
            if (pendingSelect[i].newOptions) {
              landedNew.push(pendingSelect[i].newOptions);
            }
            if (rowPk !== undefined) {
              if (hasLtar) accumulateRow(rowPk, pendingLtar[i], hookPks);
              else if (deferForOptions) hookPks.push(rowPk);
            }
          } catch (rowErr) {
            if (isRequiredFieldError(rowErr)) {
              requiredFailed++;
              requiredErr ??= rowErr;
            }
            stats.rowsFailed += 1;
            if (stats.errors.length < MAX_ERROR_SAMPLES) {
              // Pass the row so the formatter can match an embedded value
              // (e.g. `numeric: "$500.00"`) back to its column name.
              stats.errors.push({
                row: batchStartRow + i,
                error: describeRowError(rowErr, pending[i]),
              });
            }
          }
        }

        // A batch that lands no row on retry, mostly because rows miss a
        // required value, counts as a failed batch, as before such errors were
        // retried: a file missing the value on most rows stops after the limit.
        // (The batch error itself may be another row's, e.g. a bad number.)
        if (
          stats.rowsInserted === insertedBefore &&
          requiredFailed * 2 > pending.length &&
          ++systemErrorCount >= getMaxSystemErrors()
        ) {
          // Report the missing value, not the batch error (maybe another row's).
          throw requiredErr;
        }
      }

      // Only now: a refused insert must leave the fields' options unchanged.
      let optionsError: any;
      try {
        await selectGuard.addOptions(landedNew);
      } catch (optErr: any) {
        optionsError = optErr;
      }

      // The rows are in either way, so their hooks fire.
      if (deferHooks || deferForOptions) await dispatchHooks(hookPks);

      if (optionsError) {
        this.logger.error(
          `Adding select options failed after rows ~${batchStartRow}-${processedRows}: ${optionsError.message}`,
          optionsError.stack,
        );
        // The rows are in; stop rather than report a clean import.
        NcError.get(context).internalServerError(
          `Couldn't add new options to ${selectGuard
            .fieldsWithNewValues(landedNew)
            .map((t) => `"${t}"`)
            .join(
              ', ',
            )}. Rows up to ${processedRows} were processed and those imported may hold values that aren't options yet: add those options to the field. Links in those rows may not have been created.`,
        );
      }
    };

    // Resolve + create links for everything accumulated so far, then clear the
    // accumulator. Counters accumulate (+=) since this may run several times.
    // The rows it linked then get their insert hooks.
    const flushLinks = async () => {
      if (!hasLtar || !linkAccum.size) return;
      log('Creating record links...', true);
      // Linking can take long: don't sit on new options through it.
      await selectGuard.broadcast();
      const linkStats = await this.processLinks({
        context,
        model,
        linkAccum,
        req,
        log,
        resolvedCache: resolvedLinkCache,
      });
      stats.linksCreated += linkStats.linksCreated;
      stats.valuesUnmatched += linkStats.valuesUnmatched;
      stats.linksFailed += linkStats.linksFailed;
      linkAccum.clear();
      pendingLinkRows = 0;
      await fireDeferredInsertHooks();
    };

    // On abort the pending links are never written; their rows still get
    // their insert hooks, as they did before the hooks were deferred.
    try {
      for await (const sourceRow of handler.streamRows(
        readStream,
        parserConfig,
        spec.columns ?? [],
        spec.sheetName,
      )) {
        // Map source columns to dest columns + type coercion
        const dbRow: Record<string, any> = {};
        for (const [srcCol, mapping] of Object.entries(colMap)) {
          dbRow[mapping.destCn] = coerceValue(
            sourceRow[srcCol],
            mapping,
            importType,
            dateOptions,
          );
        }

        const select = selectGuard.apply(dbRow);

        // Extract link display values for the post-insert link phase.
        let rowLtar: Array<[string, string[]]> | null = null;
        if (hasLtar) {
          for (const srcCol of ltarSrcCols) {
            const { colId, delimiter } = ltarColMap[srcCol];
            const raw = sourceRow[srcCol];
            const values = splitDisplayValues(
              raw instanceof Date ? formatExcelDate(raw) : raw,
              delimiter,
            );
            if (values.length) (rowLtar ??= []).push([colId, values]);
          }
        }

        batch.push(dbRow);
        batchLtar.push(rowLtar);
        batchSelect.push(select);
        processedRows++;
        if (batch.length >= BATCH_SIZE) {
          await flush();
          // Here so that a batch that failed as a whole doesn't skip it.
          await selectGuard.broadcastIfDue();
          reportProgress();
          // Keep link bookkeeping bounded: drain it once enough has piled up.
          // Skipped when a self-referential link is present (see hasSelfRefLink) —
          // those must resolve against the fully-inserted table at the end.
          if (!hasSelfRefLink && pendingLinkRows >= linkFlushThreshold) {
            await flushLinks();
          }
        }
      }

      await flush();
      reportProgress();
      // Process any links accumulated since the last flush.
      await flushLinks();
    } finally {
      // Also when the sheet fails: options already added are saved.
      await selectGuard.broadcast();
      await fireDeferredInsertHooks();
    }

    return stats;
  }

  /**
   * Link phase: for each LTAR column, resolve the captured display values to
   * related-record pks (case-insensitive, batched) and create the links via
   * `addLinks` (append-only — import never unlinks). Unmatched values are
   * skipped and counted; ambiguous values resolve to the first match;
   * single-link relations take only the first matched value.
   */
  private async processLinks(params: {
    context: NcContext;
    model: Model;
    linkAccum: Map<string, LinkAccumEntry[]>;
    req: NcRequest;
    log: (msg: string, verbose?: boolean) => void;
    /**
     * Optional cross-flush cache (colId → display value → pk, or null for
     * resolved-but-unmatched). A value's match is stable for the whole import
     * (the related table isn't mutated here), so this resolves each distinct
     * value at most once across all flushes.
     */
    resolvedCache?: Map<string, Map<string, string | number | null>>;
  }): Promise<{
    linksCreated: number;
    valuesUnmatched: number;
    linksFailed: number;
  }> {
    const { context, model, linkAccum, req, log, resolvedCache } = params;

    const source = await Source.get(context, model.source_id);
    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      dbDriver: await NcConnectionMgrv2.get(source),
    });

    let linksCreated = 0;
    let valuesUnmatched = 0;
    let linksFailed = 0;

    for (const [colId, rows] of linkAccum) {
      const column = (model.columns as any[]).find((c) => c.id === colId);
      if (!column) continue;

      // Snapshot the cumulative counters so the per-column log line below
      // reports this column's own deltas, not every prior column's totals.
      const linksCreatedBefore = linksCreated;
      const valuesUnmatchedBefore = valuesUnmatched;
      const linksFailedBefore = linksFailed;

      let groupCtx;
      try {
        groupCtx = await getLtarDisplayValueContext(context, column);
      } catch (e) {
        // No usable display value column etc. — skip, count intents as missed.
        this.logger.warn(
          `Skipping links for column "${column.title}": ${e.message}`,
        );
        for (const r of rows) valuesUnmatched += r.values.length;
        continue;
      }

      // Collect distinct display values for this flush.
      const distinct = new Set<string>();
      for (const r of rows) for (const v of r.values) distinct.add(v);

      // Reuse the cross-flush cache: serve cached matches, skip cached
      // unmatched (null), and only resolve values seen for the first time.
      let colCache = resolvedCache?.get(colId);
      if (resolvedCache && !colCache) {
        colCache = new Map();
        resolvedCache.set(colId, colCache);
      }

      const valueToPk = new Map<string, string | number>();
      const toResolve: string[] = [];
      for (const v of distinct) {
        const cached = colCache?.get(v);
        if (cached === undefined) {
          toResolve.push(v);
        } else if (cached !== null) {
          valueToPk.set(v, cached);
        }
      }

      // Resolve the uncached values in bounded chunks so a huge import doesn't
      // build one giant OR query; record both matches and unmatched in cache.
      for (let i = 0; i < toResolve.length; i += LINK_RESOLVE_CHUNK) {
        const chunk = toResolve.slice(i, i + LINK_RESOLVE_CHUNK);
        const resolved = await resolveLtarDisplayValuesToPks(groupCtx, chunk);
        for (const v of chunk) {
          const pk = resolved.get(v);
          if (pk !== undefined && pk !== null) {
            valueToPk.set(v, pk);
            colCache?.set(v, pk);
          } else {
            colCache?.set(v, null);
          }
        }
      }

      // One link broadcast per table instead of two per row.
      await batchLinkBroadcasts(() =>
        processConcurrently(
          rows,
          async (r) => {
            const seen = new Set<string>();
            const childIds: (string | number)[] = [];
            for (const v of r.values) {
              const pk = valueToPk.get(v);
              if (pk === undefined || pk === null) {
                valuesUnmatched += 1;
                continue;
              }
              const key = String(pk);
              if (seen.has(key)) continue;
              seen.add(key);
              childIds.push(pk);
            }
            if (!childIds.length) return;

            const finalChildIds = groupCtx.isSingleLink
              ? [childIds[0]]
              : childIds;
            try {
              await this.addLinksRetryingDeadlocks(baseModel, {
                cookie: req,
                colId,
                rowId: String(r.pk),
                childIds: finalChildIds,
              });
              linksCreated += finalChildIds.length;
            } catch (e) {
              // Matched a record but the link write failed (FK violation, related
              // row deleted mid-import, etc.). Count it so the import summary
              // doesn't silently overstate completeness — distinct from
              // "unmatched" (no related record found at all).
              linksFailed += finalChildIds.length;
              this.logger.warn(
                `Failed to link row ${r.pk} on "${column.title}": ${e.message}`,
              );
            }
          },
          LINK_CONCURRENCY,
        ),
      );

      const colLinksCreated = linksCreated - linksCreatedBefore;
      const colValuesUnmatched = valuesUnmatched - valuesUnmatchedBefore;
      const colLinksFailed = linksFailed - linksFailedBefore;
      log(
        `Column "${column.title}": ${colLinksCreated} links created` +
          (colValuesUnmatched ? `, ${colValuesUnmatched} unmatched` : '') +
          (colLinksFailed ? `, ${colLinksFailed} failed to link.` : '.'),
        true,
      );
    }

    return { linksCreated, valuesUnmatched, linksFailed };
  }

  /**
   * Safe to repeat: `addLinks` skips links that already exist, and off a
   * transaction the junction insert may have committed before the deadlock.
   */
  private async addLinksRetryingDeadlocks(
    baseModel: BaseModelSqlv2,
    params: Parameters<BaseModelSqlv2['addLinks']>[0],
  ) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await baseModel.addLinks(params);
      } catch (e) {
        if (attempt >= LINK_DEADLOCK_RETRIES || !isDeadlockError(e)) throw e;
        await new Promise((resolve) =>
          setTimeout(resolve, (attempt + 1) * (20 + Math.random() * 80)),
        );
      }
    }
  }
}
