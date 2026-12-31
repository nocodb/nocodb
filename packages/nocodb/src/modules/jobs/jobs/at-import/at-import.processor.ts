import moment from 'moment';
import {
  AirtableImportIssueCategory,
  AirtableImportIssueKind,
  AuditV1OperationTypes,
  generateUniqueCopyName,
  isCreatedOrLastModifiedTimeCol,
  isSupportedDisplayValueColumn,
  isSystemColumn,
  OperationSource,
  ROLLUP_FORMULA_FUNCTION,
  SortOrderBy,
  SqlUiFactory,
  UITypes,
} from 'nocodb-sdk';
import hash from 'object-hash';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import tinycolor from 'tinycolor2';
import { isLinksOrLTAR } from 'nocodb-sdk';
import debug from 'debug';
import { Injectable, Logger } from '@nestjs/common';
import PQueue from 'p-queue';
import { JobsLogService } from '../jobs-log.service';
import FetchAT from './helpers/fetchAT';
import { importData } from './helpers/readAndProcessData';
import {
  buildSharedViewImport,
  isSharedViewPayload,
} from './helpers/sharedView';
import EntityMap from './helpers/EntityMap';
import { ATImportEngine } from './engine';
import type { ATSession } from './helpers/fetchAT';
import type {
  AirtableImportFailPayload,
  AirtableImportPayload,
  NcRequest,
} from 'nocodb-sdk';
import type { Job } from 'bull';
import type {
  AirtableImportIssue,
  AirtableImportReport,
  UserType,
} from 'nocodb-sdk';
import type { AtImportJobData } from '~/interface/Jobs';
import type { NcContext } from '~/interface/config';
import type { SharedViewImport } from './helpers/sharedView';
import {
  extractNonSystemProps,
  generateAuditV1Payload,
  transformToSnakeCase,
} from '~/utils';
import { type Base, Model, Source, SyncSource } from '~/models';
import { sanitizeColumnName } from '~/helpers';
import { getUniqueColumnAliasName } from '~/helpers/getUniqueName';
import { pgRegclassText } from '~/helpers/sqlSanitize';
import { AttachmentsService } from '~/services/attachments.service';
import { ColumnsService } from '~/services/columns.service';
import { BulkDataAliasService } from '~/services/bulk-data-alias.service';
import { FiltersService } from '~/services/filters.service';
import { FormColumnsService } from '~/services/form-columns.service';
import { GalleriesService } from '~/services/galleries.service';
import { GridsService } from '~/services/grids.service';
import { BaseUsersService } from '~/services/base-users/base-users.service';
import { BasesService } from '~/services/bases.service';
import { SortsService } from '~/services/sorts.service';
import { TablesService } from '~/services/tables.service';
import { ViewColumnsService } from '~/services/view-columns.service';
import { ViewsService } from '~/services/views.service';
import { FormsService } from '~/services/forms.service';
import { GridColumnsService } from '~/services/grid-columns.service';
import { TelemetryService } from '~/services/telemetry.service';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import Noco from '~/Noco';
import { MetaTable } from '~/utils/globals';
import { Audit } from '~/models';

const logger = new Logger('at-import');

dayjs.extend(utc);

const selectColors = {
  // normal
  blue: '#cfdfff',
  cyan: '#d0f0fd',
  teal: '#c2f5e9',
  green: '#d1f7c4',
  orange: '#fee2d5',
  yellow: '#ffeab6',
  red: '#ffdce5',
  pink: '#ffdaf6',
  purple: '#ede2fe',
  gray: '#eee',
  // medium
  blueMedium: '#9cc7ff',
  cyanMedium: '#77d1f3',
  tealMedium: '#72ddc3',
  greenMedium: '#93e088',
  orangeMedium: '#ffa981',
  yellowMedium: '#ffd66e',
  redMedium: '#ff9eb7',
  pinkMedium: '#f99de2',
  purpleMedium: '#cdb0ff',
  grayMedium: '#ccc',
  // dark
  blueDark: '#2d7ff9',
  cyanDark: '#18bfff',
  tealDark: '#20d9d2',
  greenDark: '#20c933',
  orangeDark: '#ff6f2c',
  yellowDark: '#fcb400',
  redDark: '#f82b60',
  pinkDark: '#ff08c2',
  purpleDark: '#8b46ff',
  grayDark: '#666',
  // darker
  blueDarker: '#2750ae',
  cyanDarker: '#0b76b7',
  tealDarker: '#06a09b',
  greenDarker: '#338a17',
  orangeDarker: '#d74d26',
  yellowDarker: '#b87503',
  redDarker: '#ba1e45',
  pinkDarker: '#b2158b',
  purpleDarker: '#6b1cb0',
  grayDarker: '#444',
};

// Jobs queued before the token left the payload still carry it.
export const withSyncCredentials = async (
  context: NcContext,
  data: AtImportJobData,
): Promise<AtImportJobData & { apiKey?: string }> => {
  if ('apiKey' in data || !data.syncId) return data;

  const syncSource = await SyncSource.get(context, data.syncId);

  return { ...data, apiKey: syncSource?.details?.apiKey };
};

@Injectable()
export class AtImportProcessor {
  private readonly debugLog = debug('nc:jobs:at-import');
  private attachmentQueue = new PQueue({ concurrency: 1 });

  constructor(
    private readonly tablesService: TablesService,
    private readonly viewsService: ViewsService,
    private readonly basesService: BasesService,
    private readonly attachmentsService: AttachmentsService,
    private readonly columnsService: ColumnsService,
    private readonly filtersService: FiltersService,
    private readonly formColumnsService: FormColumnsService,
    private readonly formsService: FormsService,
    private readonly galleriesService: GalleriesService,
    private readonly gridsService: GridsService,
    private readonly baseUsersService: BaseUsersService,
    private readonly viewColumnsService: ViewColumnsService,
    private readonly sortsService: SortsService,
    private readonly bulkDataAliasService: BulkDataAliasService,
    private readonly jobsLogService: JobsLogService,
    private readonly gridColumnService: GridColumnsService,
    private readonly telemetryService: TelemetryService,
  ) {}

  async job(job: Job<AtImportJobData>) {
    this.debugLog(`job started for ${job.id}`);

    const context = job.data.context;

    const syncDB = await withSyncCredentials(context, job.data);

    // Jobs queued by an older pod carry the token; keep it out of the stored job.
    if ('apiKey' in job.data && typeof job.update === 'function') {
      const { apiKey: _apiKey, ...data } = job.data as AtImportJobData & {
        apiKey?: string;
      };
      try {
        await job.update(data);
      } catch (e) {
        logger.warn(
          `Could not drop the token from job ${job.id}: ${e?.message}`,
        );
      }
    }

    const parentAuditId = await Noco.ncAudit.genNanoid(MetaTable.AUDIT);
    const req = {
      user: {
        id: syncDB.user.id,
        email: syncDB.user.email,
      },
      clientIp: syncDB.clientIp,
      ncSourceId: syncDB.sourceId,
      ncBaseId: syncDB.baseId,
      ncParentAuditId: parentAuditId,
    } as NcRequest;

    if (Noco.isEE()) {
      await Audit.insert(
        await generateAuditV1Payload<AirtableImportPayload>(
          AuditV1OperationTypes.AIRTABLE_IMPORT,
          {
            context,
            details: {
              airtable_sync_id: syncDB.syncId,
              ...transformToSnakeCase(extractNonSystemProps(syncDB.options)),
            },
            req,
            id: parentAuditId,
          },
        ),
      );
    }

    const sMapEM = new EntityMap('aTblId', 'ncId', 'ncName', 'ncParent');
    await sMapEM.init();
    const userRole = syncDB.user.roles
      .split(',')
      .reduce((rolesObj, role) => ({ [role]: true, ...rolesObj }));

    const sMap = {
      // static mapping records between aTblId && ncId
      async addToMappingTbl(aTblId, ncId, ncName, ncParent?) {
        await sMapEM.addRow({ aTblId, ncId, ncName, ncParent });
      },

      // get NcID from airtable ID
      async getNcIdFromAtId(aId) {
        return (await sMapEM.getRow('aTblId', aId, ['ncId']))?.ncId;
      },

      // get nc Parent from airtable ID
      async getNcParentFromAtId(aId) {
        return (await sMapEM.getRow('aTblId', aId, ['ncParent']))?.ncParent;
      },

      // get nc-title from airtable ID
      async getNcNameFromAtId(aId) {
        return (await sMapEM.getRow('aTblId', aId, ['ncName']))?.ncName;
      },
    };

    const logBasic = (log) => {
      this.jobsLogService.sendLog(job, { message: log });
      this.debugLog(log);
    };

    const logWarning = (log) => {
      this.jobsLogService.sendLog(job, { message: `WARNING: ${log}` });
      this.debugLog(log);
    };

    const logDetailed = (log) => {
      if (debugMode) this.jobsLogService.sendLog(job, { message: log });
      this.debugLog(log);
    };

    const perfStats = [];

    const recordPerfStart = () => {
      if (!debugMode) return 0;
      return Date.now();
    };

    const recordPerfStats = (start, event) => {
      if (!debugMode) return;
      const duration = Date.now() - start;
      perfStats.push({ d: duration, e: event });
    };

    let atBase, atBaseId;
    let atSession: ATSession;
    // set when the link is a shared view rather than a shared base
    let sharedView: SharedViewImport | undefined;
    const start = Date.now();
    const enableErrorLogs = false;
    const generate_migrationStats = true;
    const debugMode = false;
    let g_aTblSchema = [];
    let ncCreatedProjectSchema: Partial<Base> = {};
    const ncLinkMappingTable: any[] = [];
    const nestedLookupTbl: any[] = [];
    const nestedRollupTbl: any[] = [];
    const ncSysFields = { id: 'ncRecordId', hash: 'ncRecordHash' };
    const storeLinks = false;
    const ncLinkDataStore = new Map<
      string,
      Map<string, { id: string; fields: Map<string, unknown> }>
    >();
    const insertedAssocRef: any = {};

    // ncTableId -> ncTitle -> Airtable link name
    const atNcAliasRef = new Map<string, Map<string, string>>();

    // ncTableTitle -> Airtable field alias -> nc field title
    const atFieldAliasToNcFieldAlias = new Map<string, Map<string, string>>();

    const addFieldAlias = (
      ncTableTitle: string,
      atFieldAlias: string,
      ncFieldAlias: string,
    ) => {
      if (!atFieldAliasToNcFieldAlias.has(ncTableTitle)) {
        atFieldAliasToNcFieldAlias.set(ncTableTitle, new Map());
      }
      atFieldAliasToNcFieldAlias
        .get(ncTableTitle)
        .set(atFieldAlias, ncFieldAlias);
    };
    const getUniqueNameGenerator = createUniqueNameGenerators();
    const uniqueTableNameGen = getUniqueNameGenerator('sheet');

    const getNcFieldAlias = (ncTableTitle: string, atFieldAlias: string) => {
      return atFieldAliasToNcFieldAlias.get(ncTableTitle)?.get(atFieldAlias);
    };

    // Track existing table names (populate at start with existing tables)
    const existingTableTitles: string[] = [];

    // Track view names per table (key: tableId, value: array of view names)
    const viewNamesByTable = new Map<string, string[]>();

    // Helper to get or initialize view names array for a table
    const getViewNames = (tableId: string): string[] => {
      if (!viewNamesByTable.has(tableId)) {
        viewNamesByTable.set(tableId, []);
      }
      return viewNamesByTable.get(tableId)!;
    };

    // run time counter (statistics)
    const rtc = {
      sort: 0,
      filter: 0,
      view: {
        total: 0,
        grid: 0,
        gallery: 0,
        form: 0,
      },
      fetchAt: {
        count: 0,
        time: 0,
      },
      data: {
        records: 0,
        nestedLinks: 0,
      },
    };

    // Everything that did not come across as-is; returned as the job result.
    const issues: AirtableImportIssue[] = [];
    const issueLabel: Record<AirtableImportIssueKind, string> = {
      [AirtableImportIssueKind.SKIPPED]: 'Skipped',
      [AirtableImportIssueKind.APPROXIMATED]: 'Approximated',
      [AirtableImportIssueKind.FAILED]: 'Failed',
    };

    const recordIssue = (issue: AirtableImportIssue) => {
      issues.push(issue);
      const where = [issue.table, issue.view].filter(Boolean).join(' / ');
      const field = issue.field
        ? `${issue.field}${
            issue.airtable_type ? ` (${issue.airtable_type})` : ''
          }`
        : '';
      logWarning(
        `${issueLabel[issue.kind]} ${[where, field, issue.reason]
          .filter(Boolean)
          .join(' :: ')}`,
      );
    };

    const updateMigrationSkipLog = (
      tbl: string,
      col: string,
      type: string,
      reason?: string,
      extra?: Partial<AirtableImportIssue>,
    ) => {
      recordIssue({
        kind: AirtableImportIssueKind.SKIPPED,
        category: AirtableImportIssueCategory.COLUMN,
        table: tbl,
        field: col,
        airtable_type: type,
        reason,
        ...extra,
      });
    };

    const buildReport = (): AirtableImportReport => {
      const counts = {
        [AirtableImportIssueKind.SKIPPED]: 0,
        [AirtableImportIssueKind.APPROXIMATED]: 0,
        [AirtableImportIssueKind.FAILED]: 0,
      };
      const byCategory: AirtableImportReport['by_category'] = {};
      for (const issue of issues) {
        counts[issue.kind]++;
        byCategory[issue.category] = (byCategory[issue.category] ?? 0) + 1;
      }
      return {
        version: 1,
        summary: {
          tables: ncSchema.tables.length,
          columns: ncSchema.tables.reduce(
            (n, t) =>
              n + (t.columns ?? []).filter((c) => !isSystemColumn(c)).length,
            0,
          ),
          views: rtc.view.total,
          filters: rtc.filter,
          sorts: rtc.sort,
          records: rtc.data.records,
          nested_links: rtc.data.nestedLinks,
          duration_ms: Date.now() - start,
        },
        counts,
        by_category: byCategory,
        ...fitIssues(),
      };
    };

    // The report is stored in nc_jobs.result, a TEXT column (64KB on MySQL).
    // Keep the issue list under that; counts above still cover every issue.
    const MAX_REPORT_ISSUE_BYTES = 48 * 1024;
    const fitIssues = () => {
      const kept: AirtableImportIssue[] = [];
      let size = 0;
      for (const issue of issues) {
        size += Buffer.byteLength(JSON.stringify(issue));
        if (size > MAX_REPORT_ISSUE_BYTES) break;
        kept.push(issue);
      }
      return kept.length < issues.length
        ? { issues: kept, truncated: issues.length - kept.length }
        : { issues: kept };
    };

    // One failing item must not take the whole import down with it.
    const guard = async <T>(
      issue: Omit<AirtableImportIssue, 'kind' | 'reason'>,
      fn: () => Promise<T>,
    ): Promise<T | undefined> => {
      try {
        return await fn();
      } catch (e) {
        recordIssue({
          ...issue,
          kind: AirtableImportIssueKind.FAILED,
          reason: e?.message ?? `${e}`,
        });
        return undefined;
      }
    };

    // mapping table
    //

    const getAirtableSchema = async (sDB) => {
      const start = Date.now();
      if (!sDB.shareId)
        throw {
          message:
            'Invalid Airtable link :: Use a shared base or shared view link (airtable.com/app.../shr...). Refer https://dub.sh/import-airtable-to-nocodb for details',
        };

      if (sDB.shareId.startsWith('exp')) {
        const template = await FetchAT.readTemplate(sDB.shareId);
        atSession = await FetchAT.initialize(
          template.template.exploreApplication.shareId,
        );
      } else {
        atSession = await FetchAT.initialize(sDB.shareId, sDB.appId);
      }
      const ft = await FetchAT.read(atSession);
      const duration = Date.now() - start;
      rtc.fetchAt.count++;
      rtc.fetchAt.time += duration;

      if (!ft.baseId) {
        throw {
          message:
            'Invalid Airtable link :: Use a shared base or shared view link (airtable.com/app.../shr...). Refer https://dub.sh/import-airtable-to-nocodb for details',
        };
      }

      atBaseId = ft.baseId;

      if (isSharedViewPayload(ft.schema)) {
        sharedView = buildSharedViewImport(ft.schema);
        atBase = sharedView.atBase;
        g_aTblSchema = sharedView.tableSchemas;
        logBasic(
          `Shared view :: '${sharedView.tableSchemas[0].name}' / '${sharedView.view.name}' (${sharedView.rowCount} records)`,
        );
        return { tableSchemas: sharedView.tableSchemas };
      }

      if (!sDB.apiKey && sDB.options.syncData) {
        throw {
          message:
            'A personal access token is required to import records from a shared base. Shared view links do not need one.',
        };
      }

      const file = ft.schema;
      // the Airtable SDK throws without a token, and only records need it
      if (sDB.options.syncData) {
        atBase = ATImportEngine.get().atBase({
          apiKey: sDB.apiKey,
          baseId: atBaseId,
        });
      }
      // store copy of airtable schema globally
      g_aTblSchema = file.tableSchemas;

      return file;
    };

    const getViewData = async (viewId) => {
      // a shared view carries its own config; readData is not allowed for it
      if (sharedView) return sharedView.view;

      const start = Date.now();
      const ft = await FetchAT.readView(viewId, atSession);
      const duration = Date.now() - start;
      rtc.fetchAt.count++;
      rtc.fetchAt.time += duration;

      return ft.view;
    };

    const getRootDbType = () => {
      return ncCreatedProjectSchema?.sources.find(
        (el) => el.id === syncDB.sourceId,
      )?.type;
    };

    // base mapping table
    const aTblNcTypeMap = {
      foreignKey: UITypes.LinkToAnotherRecord,
      text: UITypes.SingleLineText,
      multilineText: UITypes.LongText,
      richText: UITypes.LongText,
      multipleAttachment: UITypes.Attachment,
      checkbox: UITypes.Checkbox,
      multiSelect: UITypes.MultiSelect,
      select: UITypes.SingleSelect,
      collaborator: UITypes.Collaborator,
      multiCollaborator: UITypes.Collaborator,
      date: UITypes.Date,
      phone: UITypes.PhoneNumber,
      number: UITypes.Decimal,
      rating: UITypes.Rating,
      formula: UITypes.Formula,
      rollup: UITypes.Rollup,
      count: UITypes.Rollup,
      lookup: UITypes.Lookup,
      autoNumber: UITypes.Decimal,
      barcode: UITypes.SingleLineText,
      button: UITypes.Button,
    };

    //-----------------------------------------------------------------------------
    // aTbl helper routines
    //

    const nc_getSanitizedColumnName = (name, table_name) => {
      const uniqueColNameGen = getUniqueNameGenerator('column', table_name);
      const uniqueFieldNameGen = getUniqueNameGenerator('field', table_name);

      // truncate to 50 chars if character if exceeds above 50
      const col_name = sanitizeColumnName(name, getRootDbType())?.slice(0, 50);

      // for knex, replace . with _
      const col_alias = name.trim().replace(/\./g, '_');

      return {
        title: uniqueFieldNameGen(col_alias),
        column_name: uniqueColNameGen(col_name),
      };
    };

    const ncSchema = {
      tables: [],
      tablesById: {},
    };

    // aTbl: retrieve column name from column ID
    //
    const aTbl_getColumnName = (colId): any => {
      for (let i = 0; i < g_aTblSchema.length; i++) {
        const sheetObj = g_aTblSchema[i];
        const column = sheetObj.columns.find((col) => col.id === colId);
        if (column !== undefined)
          return {
            tn: sheetObj.name,
            cn: column.name,
          };
      }
    };

    const aTbl_getColumn = (
      colId,
    ): { tn: string; cn: string; type: string } | undefined => {
      for (const sheetObj of g_aTblSchema) {
        const column = sheetObj.columns.find((col) => col.id === colId);
        if (column)
          return { tn: sheetObj.name, cn: column.name, type: column.type };
      }
    };

    // retrieve nc column schema from using aTbl field ID as reference
    //
    const nc_getColumnSchema = async (aTblFieldId) => {
      const ncTblId = await sMap.getNcParentFromAtId(aTblFieldId);
      const ncColId = await sMap.getNcIdFromAtId(aTblFieldId);

      // not migrated column, skip
      if (!ncColId || !ncTblId) return 0;

      return ncSchema.tablesById[ncTblId].columns.find((x) => x.id === ncColId);
    };

    // retrieve nc table schema using table name
    // optimize: create a look-up table & re-use information
    //
    const nc_getTableSchema = async (tableName) => {
      return ncSchema.tables.find((x) => x.title === tableName);
    };

    // map UIDT
    //
    const getNocoType = (col) => {
      // start with default map
      let ncType = aTblNcTypeMap[col.type];

      // types email & url are marked as text
      // types currency & percent, duration are marked as number
      // types CreatedTime & modifiedTime are marked as formula

      switch (col.type) {
        case 'text':
          if (col.typeOptions?.validatorName === 'email')
            ncType = UITypes.Email;
          else if (col.typeOptions?.validatorName === 'url')
            ncType = UITypes.URL;
          break;

        case 'number':
          // kludge: currency validation error with decimal places
          if (col.typeOptions?.format === 'percentV2') ncType = UITypes.Percent;
          else if (col.typeOptions?.format === 'duration')
            ncType = UITypes.Duration;
          else if (col.typeOptions?.format === 'currency')
            ncType = UITypes.Currency;
          else if (col.typeOptions?.precision > 0) ncType = UITypes.Decimal;
          break;

        case 'formula':
          if (col.typeOptions?.formulaTextParsed === 'CREATED_TIME()')
            ncType = UITypes.DateTime;
          else if (
            col.typeOptions?.formulaTextParsed === 'LAST_MODIFIED_TIME()'
          )
            ncType = UITypes.DateTime;
          break;

        case 'computation':
          if (col.typeOptions?.resultType === 'collaborator')
            ncType = UITypes.Collaborator;
          break;

        case 'date':
          if (col.typeOptions?.isDateTime) ncType = UITypes.DateTime;
          break;
      }

      return ncType;
    };

    // retrieve additional options associated with selected data types
    //
    const getNocoTypeOptions = async (
      col: any,
      tableName?: string,
    ): Promise<any> => {
      switch (col.type) {
        case 'select':
        case 'multiSelect': {
          // prepare options list in CSV format
          // note: NC doesn't allow comma's in options
          //
          const options = [];
          let order = 1;
          // Follow Airtable's displayed option order (choiceOrder) so sorts
          // migrated as option-order sorts match.
          const choices = col.typeOptions.choices ?? {};
          const choiceOrder: string[] = (
            col.typeOptions.choiceOrder ?? []
          ).filter((id: string) => choices[id]);
          const orderedChoiceIds = [
            ...choiceOrder,
            ...Object.keys(choices).filter((id) => !choiceOrder.includes(id)),
          ];
          for (const value of orderedChoiceIds.map((id) => choices[id])) {
            // max length of option is 255 chars
            // truncate to 255 chars if character if exceeds above 255
            (value as any).name = (value as any).name?.slice(0, 255).trim();

            // replace commas with dot for multiselect
            if (col.type === 'multiSelect') {
              (value as any).name = (value as any).name.replace(/,/g, '.');
            }
            // we don't allow empty records, placeholder instead
            if ((value as any).name === '') {
              (value as any).name = 'nc_empty';
            }
            // nc option titles are unique (case-insensitively on MySQL, where
            // they back an ENUM/SET), Airtable's are not: fold a duplicate into
            // the option already created, and still map its choice id so view
            // filters naming it resolve.
            const caseInsensitive = ['mysql', 'mysql2'].includes(
              getRootDbType(),
            );
            const sameTitle = (a: string, b: string) =>
              caseInsensitive ? a?.toLowerCase() === b?.toLowerCase() : a === b;
            const existing = options.find((el) =>
              sameTitle(el.title, (value as any).name),
            );
            if (existing) {
              await sMap.addToMappingTbl(
                (value as any).id,
                undefined,
                existing.title,
              );
              recordIssue({
                kind: AirtableImportIssueKind.APPROXIMATED,
                category: AirtableImportIssueCategory.SELECT_OPTION,
                table: tableName,
                field: col.name,
                airtable_type: col.type,
                reason:
                  existing.title === (value as any).name
                    ? `Airtable has more than one option named '${existing.title}'; kept as one`
                    : `option '${(value as any).name}' merged into '${
                        existing.title
                      }', which differs only in case`,
              });
              continue;
            }
            options.push({
              order: order++,
              title: (value as any).name,
              color: selectColors[(value as any).color]
                ? selectColors[(value as any).color]
                : tinycolor.random().toHexString(),
            });

            await sMap.addToMappingTbl(
              (value as any).id,
              undefined,
              (value as any).name,
            );
          }
          return { type: col.type, data: options };
        }
        default:
          return { type: undefined };
      }
    };

    // convert to Nc schema (basic, excluding relations)
    //
    const tablesPrepare = async (tblSchema: any[]) => {
      const tables: any[] = [];

      for (let i = 0; i < tblSchema.length; ++i) {
        const table: any = {};

        if (syncDB.options.syncViews) {
          rtc.view.total += tblSchema[i].views.reduce(
            (acc, cur) =>
              ['grid', 'form', 'gallery'].includes(cur.type) ? ++acc : acc,
            0,
          );
        } else {
          rtc.view.total = tblSchema.length;
        }

        // set tblSchema[i].name to not be duplicated with existing tables
        tblSchema[i].name = generateUniqueCopyName(
          tblSchema[i].name,
          existingTableTitles,
          { prefix: null, separator: '_', counterFormat: '{counter}' },
        );
        // Enable to use aTbl identifiers as is: table.id = tblSchema[i].id;
        table.title = tblSchema[i].name;
        // Track this table name for subsequent imports in this session
        existingTableTitles.push(table.title);

        let sanitizedName = sanitizeColumnName(
          tblSchema[i].name,
          getRootDbType(),
        );

        // truncate to 47 chars to leave room for _XX suffix (e.g., _2, _10)
        sanitizedName = sanitizedName?.slice(0, 47);

        // check for duplicate and populate a unique name if already exist
        table.table_name = uniqueTableNameGen(sanitizedName);

        // add description to table
        if (tblSchema[i].description) {
          table.description = tblSchema[i].description;
        }

        table.columns = [];

        const source = await Source.get(context, syncDB.sourceId);

        const sqlUi = SqlUiFactory.create({ client: source.type });

        const sysColumns = [
          ...sqlUi.getNewTableColumns().filter((c) => c.column_name === 'id'),
          {
            title: ncSysFields.id,
            column_name: ncSysFields.id,
            uidt: UITypes.SingleLineText,
            system: true,
          },
          {
            title: ncSysFields.hash,
            column_name: ncSysFields.hash,
            uidt: UITypes.SingleLineText,
            system: true,
          },
        ];

        table.columns.push(...sysColumns);

        for (const sysCol of sysColumns) {
          // call to avoid clash with system columns
          nc_getSanitizedColumnName(sysCol.title, table.table_name);
          addFieldAlias(table.title, sysCol.title, sysCol.title);
        }

        for (let j = 0; j < tblSchema[i].columns.length; j++) {
          const col = tblSchema[i].columns[j];

          // skip link, lookup, rollup fields in this iteration
          if (['foreignKey', 'lookup', 'rollup', 'count'].includes(col.type)) {
            continue;
          }

          // base column schema
          const ncName: any = nc_getSanitizedColumnName(
            col.name,
            table.table_name,
          );

          // keyed the way lookups normalize the Airtable name
          addFieldAlias(
            table.title,
            col.name.trim().replace(/\./g, '_'),
            ncName.title,
          );

          const ncCol: any = {
            // Enable to use aTbl identifiers as is: id: col.id,
            title: ncName.title,
            column_name: ncName.column_name,
            uidt: getNocoType(col),
          };

          // Add description to column
          if (col?.description) {
            ncCol.description = col.description;
          }

          // not supported datatype: pure formula field
          // allow formula based computed fields (created time/ modified time to go through)
          if (ncCol.uidt === UITypes.Formula) {
            if (!syncDB.options.syncFormula) {
              updateMigrationSkipLog(
                tblSchema[i].name,
                ncName.title,
                col.type,
                'column type not supported yet',
              );
              continue;
            } else {
              ncCol.formula = '""';
              ncCol.formula_raw = '""';

              let formulaTextParsed = col.typeOptions?.formulaTextParsed || '';
              // Replace any column_*_fldId pattern with the corresponding column title
              formulaTextParsed = formulaTextParsed.replace(
                /{column_[^{}]*?_(fld[a-zA-Z0-9]+)}/g,
                (match, fldId) => {
                  const colSchema = aTbl_getColumnName(fldId);
                  return colSchema ? `{${colSchema.cn}}` : match;
                },
              );
              formulaTextParsed = formulaTextParsed.replace(
                /column_[^{}]*?_(fld[a-zA-Z0-9]+)/g,
                (match, fldId) => {
                  const colSchema = aTbl_getColumnName(fldId);
                  return colSchema ? `{${colSchema.cn}}` : match;
                },
              );
              ncCol.description = formulaTextParsed;
            }
          }

          // not supported datatype: pure button field
          // allow button based fields
          if (ncCol.uidt === UITypes.Button) {
            updateMigrationSkipLog(
              tblSchema[i].name,
              ncName.title,
              col.type,
              'column type not supported yet',
            );
            continue;
          }

          // change from default 'tinytext' as airtable allows more than 255 characters
          // for single line text column type
          if (col.type === 'text') ncCol.dt = 'text';

          // #fix-2363-decimal-out-of-range
          if (['sqlite3', 'mysql2'].includes(getRootDbType())) {
            if (ncCol.uidt === UITypes.Decimal) {
              ncCol.dt = 'double';
              ncCol.dtxp = 22;
              ncCol.dtxs = '2';
            }
          }

          // additional column parameters when applicable
          const colOptions = await getNocoTypeOptions(col, tblSchema[i].name);

          switch (colOptions.type) {
            case 'select':
            case 'multiSelect':
              ncCol.colOptions = {
                options: [...colOptions.data],
              };

              if (['mysql', 'mysql2'].includes(getRootDbType())) {
                // if options are empty, configure '' as an option
                ncCol.dtxp =
                  colOptions.data
                    .map((el) => `'${el.title.replace(/'/gi, "''")}'`)
                    .join(',') || "''";
              }

              break;
            case undefined:
              break;
          }
          table.columns.push(ncCol);
        }

        tables.push(table);
      }
      return tables;
    };

    // A table the server rejects in one step is recreated bare and filled in
    // column by column, so one bad column costs that column, not the import.
    // Only a table that cannot be created even bare is fatal.
    const createTableResilient = async (tableDef: any) => {
      const create = (table: any) =>
        this.tablesService.tableCreate(context, {
          sourceId: syncDB.sourceId,
          baseId: ncCreatedProjectSchema.id,
          table,
          user: syncDB.user,
          req,
          operationSource: OperationSource.AT_IMPORT,
          trimTableName: true,
        });
      const copyColumns = (columns: any[]) => columns.map((c) => ({ ...c }));

      try {
        return await create({
          ...tableDef,
          columns: copyColumns(tableDef.columns),
        });
      } catch (e) {
        logWarning(
          `${tableDef.title} :: could not be created in one step (${e.message}); retrying column by column`,
        );
      }

      const isSystem = (c) => c.system || c.pk || c.column_name === 'id';
      const bare: any = await create({
        ...tableDef,
        columns: copyColumns(tableDef.columns.filter(isSystem)),
      });
      for (const column of tableDef.columns.filter((c) => !isSystem(c))) {
        await guard(
          {
            category: AirtableImportIssueCategory.COLUMN,
            table: tableDef.title,
            field: column.title,
          },
          () =>
            this.columnsService.columnAdd(context, {
              tableId: bare.id,
              column: { ...column },
              req,
              user: syncDB.user,
              operationSource: OperationSource.AT_IMPORT,
            }),
        );
      }
      return this.tablesService.getTableWithAccessibleViews(context, {
        tableId: bare.id,
        user: { ...syncDB.user, base_roles: { owner: true } },
      });
    };

    const nocoCreateBaseSchema = async (aTblSchema) => {
      // base schema preparation: exclude
      const tables: any[] = await tablesPrepare(aTblSchema);

      // for each table schema, create nc table
      for (let idx = 0; idx < tables.length; idx++) {
        logBasic(`:: [${idx + 1}/${tables.length}] ${tables[idx].title}`);

        logDetailed(`NC API: base.tableCreate ${tables[idx].title}`);

        let _perfStart = recordPerfStart();
        const table: any = await createTableResilient(tables[idx]);
        recordPerfStats(_perfStart, 'dbTable.create');

        updateNcTblSchema(table);

        // update mapping table
        await sMap.addToMappingTbl(aTblSchema[idx].id, table.id, table.title);
        for (let colIdx = 0; colIdx < table.columns.length; colIdx++) {
          const aId = aTblSchema[idx].columns.find(
            (x) =>
              getNcFieldAlias(
                table.title,
                x.name.trim().replace(/\./g, '_'),
              ) === table.columns[colIdx].title,
          )?.id;
          if (aId)
            await sMap.addToMappingTbl(
              aId,
              table.columns[colIdx].id,
              table.columns[colIdx].title,
              table.id,
            );
        }

        // update default view name- to match it to airtable view name
        logDetailed(`NC API: dbView.list ${table.id}`);
        _perfStart = recordPerfStart();
        const view = { list: [] };
        view['list'] = await this.viewsService.viewList(context, {
          tableId: table.id,
          user: {
            roles: userRole,
            base_roles: {
              owner: true,
            },
            id: syncDB.user.id,
          },
        });
        recordPerfStats(_perfStart, 'dbView.list');

        const aTbl_grid = aTblSchema[idx].views.find((x) => x.type === 'grid');
        logDetailed(
          `NC API: dbView.update ${view.list[0].id} ${aTbl_grid.name}`,
        );
        _perfStart = recordPerfStart();
        await this.viewsService.viewUpdate(context, {
          viewId: view.list[0].id,
          view: { title: aTbl_grid.name },
          req,
        });
        recordPerfStats(_perfStart, 'dbView.update');

        // tracked under its final title: the pre-rename one is the table's
        getViewNames(table.id).push(aTbl_grid.name);

        await updateNcTblSchemaById(table.id);

        await sMap.addToMappingTbl(
          aTbl_grid.id,
          table.views[0].id,
          aTbl_grid.name,
          table.id,
        );
      }

      return tables;
    };

    // Auto-created reverse link columns are titled after their parent table
    // (`Projects`, `Projects1`, ...), so one may already hold the title an
    // Airtable field needs. Move such an occupant aside on a placeholder (its
    // own turn renames it properly); any other occupant keeps its title and
    // the newcomer is suffixed instead.
    const claimColumnTitle = async (
      tbl: any,
      title: string,
      exceptColumnId?: string,
    ): Promise<string> => {
      const occupant = tbl.columns.find(
        (c) => c.id !== exceptColumnId && c.title === title,
      );
      if (!occupant) return title;
      if (!isLinksOrLTAR(occupant)) {
        return getUniqueColumnAliasName(tbl.columns, title);
      }
      const placeholder = getUniqueColumnAliasName(tbl.columns, occupant.title);
      logDetailed(
        `NC API: dbTableColumn.update park symmetric column ${occupant.title} as ${placeholder}`,
      );
      const _perfStart = recordPerfStart();
      const parked: any = await this.columnsService.columnUpdate(context, {
        columnId: occupant.id,
        column: { ...occupant, title: placeholder },
        user: syncDB.user,
        req,
      });
      recordPerfStats(_perfStart, 'dbTableColumn.update');
      updateNcTblSchema(parked);
      return title;
    };

    // A one-way Airtable link has no counterpart field, but an nc link always
    // has two ends. Name the auto-created end after the relationship
    // ("All teams (Dev Manager)") rather than leaving "All teams1", "All teams2".
    const nameOneWayReverseColumn = async (
      forwardColumnId: string,
      srcTableId: string,
      childTableId: string,
      srcTitle: string,
      forwardName: string,
    ) => {
      const owner = { ...syncDB.user, base_roles: { owner: true } };
      const childTbl: any =
        await this.tablesService.getTableWithAccessibleViews(context, {
          tableId: childTableId,
          user: owner,
        });
      const srcTbl: any =
        childTableId === srcTableId
          ? childTbl
          : await this.tablesService.getTableWithAccessibleViews(context, {
              tableId: srcTableId,
              user: owner,
            });
      const mmModelId = srcTbl.columns.find((c) => c.id === forwardColumnId)
        ?.colOptions?.fk_mm_model_id;
      if (!mmModelId) return;

      const reverse = childTbl.columns.find(
        (c) =>
          c.id !== forwardColumnId &&
          isLinksOrLTAR(c) &&
          c.colOptions?.fk_mm_model_id === mmModelId,
      );
      if (!reverse) return;

      const desired = `${srcTitle} (${forwardName})`.slice(0, 255);
      const title = getUniqueColumnAliasName(
        childTbl.columns.filter((c) => c.id !== reverse.id),
        nc_getSanitizedColumnName(desired, childTbl.table_name).title,
      );
      if (reverse.title === title) return;

      const updated: any = await this.columnsService.columnUpdate(context, {
        columnId: reverse.id,
        column: { ...reverse, title },
        user: syncDB.user,
        req,
      });
      updateNcTblSchema(updated);
    };

    const nocoCreateLinkToAnotherRecord = async (aTblSchema) => {
      // Link to another RECORD
      for (let idx = 0; idx < aTblSchema.length; idx++) {
        const aTblLinkColumns = aTblSchema[idx].columns.filter(
          (x) => x.type === 'foreignKey',
        );

        // Link columns exist
        //
        if (aTblLinkColumns.length) {
          for (let i = 0; i < aTblLinkColumns.length; i++) {
            await guard(
              {
                category: AirtableImportIssueCategory.LINK,
                table: aTblSchema[idx].name,
                field: aTblLinkColumns[i].name,
                airtable_type: aTblLinkColumns[i].type,
              },
              async () => {
                logDetailed(
                  `[${idx + 1}/${aTblSchema.length}] Configuring Links :: [${
                    i + 1
                  }/${aTblLinkColumns.length}] ${aTblSchema[idx].name}`,
                );

                // for self links, there is no symmetric column
                {
                  const src = aTbl_getColumnName(aTblLinkColumns[i].id);
                  const dst = aTbl_getColumnName(
                    aTblLinkColumns[i].typeOptions?.symmetricColumnId,
                  );
                  logDetailed(
                    `LTAR ${src.tn}:${src.cn} <${aTblLinkColumns[i].typeOptions.relationship}> ${dst?.tn}:${dst?.cn}`,
                  );
                }

                // check if link already established?
                if (!nc_isLinkExists(aTblLinkColumns[i].id)) {
                  // parent table ID
                  const srcTableId = await sMap.getNcIdFromAtId(
                    aTblSchema[idx].id,
                  );

                  // find child table name from symmetric column ID specified
                  // self link, symmetricColumnId field will be undefined
                  const childTable = aTbl_getColumnName(
                    aTblLinkColumns[i].typeOptions?.symmetricColumnId,
                  );

                  // retrieve child table ID (nc) from table name
                  let childTableId = srcTableId;
                  if (childTable) {
                    childTableId = (await nc_getTableSchema(childTable.tn)).id;
                  } else if (aTblLinkColumns[i].typeOptions?.foreignTableId) {
                    // One-way Airtable link: no symmetric column to read the target
                    // from, but the link still names its foreign table. Without
                    // this it would fall through to srcTableId and import as a
                    // self link.
                    childTableId =
                      (await sMap.getNcIdFromAtId(
                        aTblLinkColumns[i].typeOptions.foreignTableId,
                      )) || srcTableId;
                  }

                  // check if already a column exists with this name?
                  let _perfStart = recordPerfStart();
                  const srcTbl: any =
                    await this.tablesService.getTableWithAccessibleViews(
                      context,
                      {
                        tableId: srcTableId,
                        user: { ...syncDB.user, base_roles: { owner: true } },
                      },
                    );
                  recordPerfStats(_perfStart, 'dbTable.read');

                  // create link
                  const ncName = nc_getSanitizedColumnName(
                    aTblLinkColumns[i].name,
                    srcTbl.table_name,
                  );
                  // reached for the second side of a link whose first side
                  // failed, where an auto-named reverse column may sit on it
                  ncName.title = await claimColumnTitle(srcTbl, ncName.title);

                  // LTAR alias ref to AT
                  if (!atNcAliasRef.has(srcTbl.id)) {
                    atNcAliasRef.set(srcTbl.id, new Map());
                  }
                  atNcAliasRef
                    .get(srcTbl.id)
                    .set(ncName.title, aTblLinkColumns[i].name);

                  logDetailed(
                    `NC API: dbTableColumn.create LinkToAnotherRecord ${ncName.title}`,
                  );
                  _perfStart = recordPerfStart();
                  const ncTbl: any = await this.columnsService.columnAdd(
                    context,
                    {
                      tableId: srcTableId,
                      column: {
                        uidt: UITypes.LinkToAnotherRecord,
                        title: ncName.title,
                        column_name: ncName.column_name,
                        parentId: srcTableId,
                        childId: childTableId,
                        type: 'mm',
                      },
                      req,
                      user: syncDB.user,
                      operationSource: OperationSource.AT_IMPORT,
                    },
                  );
                  recordPerfStats(_perfStart, 'dbTableColumn.create');

                  updateNcTblSchema(ncTbl);

                  const ncId = ncTbl.columns.find(
                    (x) => x.title === ncName.title,
                  )?.id;
                  await sMap.addToMappingTbl(
                    aTblLinkColumns[i].id,
                    ncId,
                    ncName.title,
                    ncTbl.id,
                  );

                  if (!aTblLinkColumns[i].typeOptions?.symmetricColumnId) {
                    await nameOneWayReverseColumn(
                      ncId,
                      srcTableId,
                      childTableId,
                      srcTbl.title,
                      aTblLinkColumns[i].name,
                    );
                  }

                  // store link information in separate table
                  // this information will be helpful in identifying relation pair
                  const link = {
                    nc: {
                      title: ncName.title,
                      parentId: srcTableId,
                      childId: childTableId,
                      type: 'mm',
                    },
                    aTbl: {
                      tblId: aTblSchema[idx].id,
                      ...aTblLinkColumns[i],
                    },
                  };

                  ncLinkMappingTable.push(link);
                } else {
                  // if link already exists, we need to change name of linked column
                  // to what is represented in airtable

                  // 1. extract associated link information from link table
                  // 2. retrieve parent table information (source)
                  // 3. using foreign parent & child column ID, find associated mapping in child table
                  // 4. update column name
                  const x = ncLinkMappingTable.findIndex(
                    (x) =>
                      x.aTbl.tblId ===
                        aTblLinkColumns[i].typeOptions.foreignTableId &&
                      x.aTbl.id ===
                        aTblLinkColumns[i].typeOptions.symmetricColumnId,
                  );

                  let _perfStart = recordPerfStart();
                  const childTblSchema: any =
                    await this.tablesService.getTableWithAccessibleViews(
                      context,
                      {
                        tableId: ncLinkMappingTable[x].nc.childId,
                        user: { ...syncDB.user, base_roles: { owner: true } },
                      },
                    );
                  recordPerfStats(_perfStart, 'dbTable.read');

                  _perfStart = recordPerfStart();
                  const parentTblSchema: any =
                    await this.tablesService.getTableWithAccessibleViews(
                      context,
                      {
                        tableId: ncLinkMappingTable[x].nc.parentId,
                        user: { ...syncDB.user, base_roles: { owner: true } },
                      },
                    );
                  recordPerfStats(_perfStart, 'dbTable.read');

                  let parentLinkColumn = parentTblSchema.columns.find(
                    (col) => col.title === ncLinkMappingTable[x].nc.title,
                  );

                  if (parentLinkColumn === undefined) {
                    updateMigrationSkipLog(
                      parentTblSchema?.title,
                      ncLinkMappingTable[x].nc.title,
                      UITypes.LinkToAnotherRecord,
                      'Link error',
                      {
                        category: AirtableImportIssueCategory.LINK,
                      },
                    );
                    return;
                  }

                  // hack // fix me
                  if (!isLinksOrLTAR(parentLinkColumn)) {
                    parentLinkColumn = parentTblSchema.columns.find(
                      (col) =>
                        col.title === ncLinkMappingTable[x].nc.title + '_2',
                    );
                  }

                  let childLinkColumn: any = {};

                  if (parentLinkColumn.colOptions.type == 'hm') {
                    // for hm:
                    // mapping between child & parent column id is direct
                    //
                    childLinkColumn = childTblSchema.columns.find(
                      (col) =>
                        isLinksOrLTAR(col) &&
                        col.colOptions.fk_child_column_id ===
                          parentLinkColumn.colOptions.fk_child_column_id &&
                        col.colOptions.fk_parent_column_id ===
                          parentLinkColumn.colOptions.fk_parent_column_id,
                    );
                  } else {
                    // for mm:
                    // mapping between child & parent column id is inverted
                    //
                    childLinkColumn = childTblSchema.columns.find(
                      (col) =>
                        isLinksOrLTAR(col) &&
                        col.colOptions.fk_child_column_id ===
                          parentLinkColumn.colOptions.fk_parent_column_id &&
                        col.colOptions.fk_parent_column_id ===
                          parentLinkColumn.colOptions.fk_child_column_id &&
                        col.colOptions.fk_mm_model_id ===
                          parentLinkColumn.colOptions.fk_mm_model_id,
                    );
                  }

                  // rename
                  // note that: current rename API requires us to send all parameters,
                  // not just title being renamed
                  const ncName = nc_getSanitizedColumnName(
                    aTblLinkColumns[i].name,
                    childTblSchema.table_name,
                  );

                  ncName.title = await claimColumnTitle(
                    childTblSchema,
                    ncName.title,
                    childLinkColumn.id,
                  );

                  logDetailed(
                    `NC API: dbTableColumn.update rename symmetric column ${ncName.title}`,
                  );
                  _perfStart = recordPerfStart();
                  const ncTbl: any = await this.columnsService.columnUpdate(
                    context,
                    {
                      columnId: childLinkColumn.id,
                      column: {
                        ...childLinkColumn,
                        title: ncName.title,
                        column_name: ncName.column_name,
                      },
                      user: syncDB.user,
                      req,
                    },
                  );
                  recordPerfStats(_perfStart, 'dbTableColumn.update');

                  updateNcTblSchema(ncTbl);

                  const ncId = ncTbl.columns.find(
                    (x) => x.title === ncName.title,
                  )?.id;
                  await sMap.addToMappingTbl(
                    aTblLinkColumns[i].id,
                    ncId,
                    ncName.title,
                    ncTbl.id,
                  );
                }
              },
            );
          }
        }
      }
    };

    // Why a lookup or rollup could not resolve its link or target.
    const reportUnresolvedField = async (
      col: any,
      category: AirtableImportIssueCategory,
    ) => {
      const isRollup = (t?: { type: string }) =>
        ['rollup', 'count'].includes(t?.type);
      const link = aTbl_getColumn(col.typeOptions?.relationColumnId);
      const target = aTbl_getColumn(
        col.typeOptions?.foreignTableRollupColumnId,
      );
      const targetName = target ? `${target.tn}/${target.cn}` : undefined;

      let reason: string;
      if (
        link &&
        !(await sMap.getNcIdFromAtId(col.typeOptions.relationColumnId))
      ) {
        reason = `its link field '${link.cn}' was not imported`;
      } else if (isRollup(target) && !syncDB.options.syncRollup) {
        reason = `its target field ${targetName} is a rollup, and 'Import rollup columns' was off`;
      } else if (
        isRollup(target) &&
        category === AirtableImportIssueCategory.ROLLUP
      ) {
        reason = `rollup over another rollup (${targetName}) not supported yet`;
      } else if (target) {
        reason = `its target field ${targetName} (${target.type}) was not imported`;
      } else {
        reason = 'its target field was not found';
      }
      updateMigrationSkipLog(
        ncSchema.tablesById[col.srcTableId]?.title,
        col.name,
        col.type,
        reason,
        { category },
      );
    };

    // What a shared view import could only bring across as values.
    const reportSharedViewApproximations = (tableName: string) => {
      for (const a of sharedView.approximations) {
        recordIssue({
          kind: AirtableImportIssueKind.APPROXIMATED,
          table: tableName,
          ...a,
        });
      }
      if (sharedView.missingRowCount) {
        recordIssue({
          kind: AirtableImportIssueKind.SKIPPED,
          category: AirtableImportIssueCategory.DATA,
          table: tableName,
          reason: `Airtable sent ${sharedView.rowCount} of ${
            sharedView.rowCount + sharedView.missingRowCount
          } records in the shared view`,
        });
      }
    };

    // Fields an import option switched off still belong in the report.
    const reportNotImported = (
      aTblSchema: any[],
      types: string[],
      category: AirtableImportIssueCategory,
      option: string,
    ) => {
      for (const table of aTblSchema) {
        for (const col of table.columns) {
          if (!types.includes(col.type)) continue;
          updateMigrationSkipLog(
            table.name,
            col.name,
            col.type,
            `not imported: '${option}' was off`,
            { category },
          );
        }
      }
    };

    const nocoCreateLookups = async (aTblSchema) => {
      // LookUps
      for (let idx = 0; idx < aTblSchema.length; idx++) {
        const aTblColumns = aTblSchema[idx].columns.filter(
          (x) => x.type === 'lookup',
        );

        // parent table ID
        const srcTableId = await sMap.getNcIdFromAtId(aTblSchema[idx].id);
        const srcTableSchema = ncSchema.tablesById[srcTableId];

        if (aTblColumns.length) {
          // Lookup
          for (let i = 0; i < aTblColumns.length; i++) {
            logDetailed(
              `[${idx + 1}/${aTblSchema.length}] Configuring Lookup :: [${
                i + 1
              }/${aTblColumns.length}] ${aTblSchema[idx].name}`,
            );

            // something is not right, skip
            if (
              aTblColumns[i]?.typeOptions?.dependencies?.invalidColumnIds
                ?.length
            ) {
              if (enableErrorLogs)
                logger.log(`## Invalid column IDs mapped; skip`);

              updateMigrationSkipLog(
                srcTableSchema.title,
                aTblColumns[i].name,
                aTblColumns[i].type,
                'invalid column ID in dependency list',
                {
                  category: AirtableImportIssueCategory.LOOKUP,
                },
              );
              continue;
            }

            const ncRelationColumnId = await sMap.getNcIdFromAtId(
              aTblColumns[i].typeOptions.relationColumnId,
            );
            const ncLookupColumnId = await sMap.getNcIdFromAtId(
              aTblColumns[i].typeOptions.foreignTableRollupColumnId,
            );

            if (!ncLookupColumnId || !ncRelationColumnId) {
              aTblColumns[i]['srcTableId'] = srcTableId;
              nestedLookupTbl.push(aTblColumns[i]);
              continue;
            }

            const ncName = nc_getSanitizedColumnName(
              aTblColumns[i].name,
              srcTableSchema.table_name,
            );

            logDetailed(`NC API: dbTableColumn.create LOOKUP ${ncName.title}`);
            const _perfStart = recordPerfStart();
            const ncTbl: any = await guard(
              {
                category: AirtableImportIssueCategory.LOOKUP,
                table: srcTableSchema?.title,
                field: aTblColumns[i].name,
                airtable_type: aTblColumns[i].type,
              },
              () =>
                this.columnsService.columnAdd(context, {
                  tableId: srcTableId,
                  column: {
                    uidt: UITypes.Lookup,
                    title: ncName.title,
                    column_name: ncName.column_name,
                    fk_relation_column_id: ncRelationColumnId,
                    fk_lookup_column_id: ncLookupColumnId,
                  },
                  req,
                  user: syncDB.user,
                  operationSource: OperationSource.AT_IMPORT,
                }),
            );
            if (!ncTbl) {
              continue;
            }
            recordPerfStats(_perfStart, 'dbTableColumn.create');

            updateNcTblSchema(ncTbl);

            const ncId = ncTbl.columns.find(
              (x) => x.title === aTblColumns[i].name,
            )?.id;
            await sMap.addToMappingTbl(
              aTblColumns[i].id,
              ncId,
              aTblColumns[i].name,
              ncTbl.id,
            );
          }
        }
      }

      let level = 2;
      let nestedCnt = 0;
      while (nestedLookupTbl.length) {
        // if nothing has changed from previous iteration, skip rest
        if (nestedCnt === nestedLookupTbl.length) {
          // With rollups on, what is left may target a rollup: it gets a
          // second pass once rollups exist, which reports what still fails.
          if (!syncDB.options.syncRollup) {
            for (const lookup of nestedLookupTbl.splice(0)) {
              await reportUnresolvedField(
                lookup,
                AirtableImportIssueCategory.LOOKUP,
              );
            }
          }
          if (enableErrorLogs)
            logger.log(
              `## Failed to configure ${nestedLookupTbl.length} lookups`,
            );
          break;
        }

        // Nested lookup
        nestedCnt = nestedLookupTbl.length;
        for (let i = 0; i < nestedLookupTbl.length; i++) {
          const srcTableId = nestedLookupTbl[0].srcTableId;

          const srcTableSchema = ncSchema.tablesById[srcTableId];

          const ncRelationColumnId = await sMap.getNcIdFromAtId(
            nestedLookupTbl[0].typeOptions.relationColumnId,
          );
          const ncLookupColumnId = await sMap.getNcIdFromAtId(
            nestedLookupTbl[0].typeOptions.foreignTableRollupColumnId,
          );

          if (!ncLookupColumnId || !ncRelationColumnId) {
            continue;
          }

          const ncName = nc_getSanitizedColumnName(
            nestedLookupTbl[0].name,
            srcTableSchema.table_name,
          );

          logDetailed(
            `Configuring Nested Lookup: Level-${level} [${i + 1}/${nestedCnt} ${
              ncName.title
            }]`,
          );

          logDetailed(`NC API: dbTableColumn.create LOOKUP ${ncName.title}`);
          const _perfStart = recordPerfStart();
          const ncTbl: any = await guard(
            {
              category: AirtableImportIssueCategory.LOOKUP,
              table: srcTableSchema?.title,
              field: nestedLookupTbl[0].name,
              airtable_type: nestedLookupTbl[0].type,
            },
            () =>
              this.columnsService.columnAdd(context, {
                tableId: srcTableId,
                column: {
                  uidt: UITypes.Lookup,
                  title: ncName.title,
                  column_name: ncName.column_name,
                  fk_relation_column_id: ncRelationColumnId,
                  fk_lookup_column_id: ncLookupColumnId,
                },
                req: {
                  user: syncDB.user.email,
                  clientIp: '',
                } as any,
                user: syncDB.user,
                operationSource: OperationSource.AT_IMPORT,
              }),
          );
          if (!ncTbl) {
            nestedLookupTbl.splice(0, 1);
            continue;
          }
          recordPerfStats(_perfStart, 'dbTableColumn.create');

          updateNcTblSchema(ncTbl);

          const ncId = ncTbl.columns.find(
            (x) => x.title === nestedLookupTbl[0].name,
          )?.id;
          await sMap.addToMappingTbl(
            nestedLookupTbl[0].id,
            ncId,
            nestedLookupTbl[0].name,
            ncTbl.id,
          );

          // remove entry
          nestedLookupTbl.splice(0, 1);
        }
        level++;
      }
    };

    const getRollupNcFunction = (aTblFunction) => {
      const fn = aTblFunction.split('(')[0];
      const aTbl_ncRollUp = {
        AND: '',
        ARRAYCOMPACT: '',
        ARRAYJOIN: '',
        ARRAYUNIQUE: '',
        AVERAGE: 'avg',
        CONCATENATE: '',
        COUNT: 'count',
        COUNTA: '',
        COUNTALL: 'countAll',
        MAX: 'max',
        MIN: 'min',
        OR: '',
        SUM: 'sum',
        XOR: '',
      };
      return aTbl_ncRollUp[fn];
    };

    const nocoCreateRollup = async (aTblSchema) => {
      // Rollup
      for (let idx = 0; idx < aTblSchema.length; idx++) {
        const aTblColumns = aTblSchema[idx].columns.filter(
          (x) => x.type === 'rollup' || x.type === 'count',
        );

        // parent table ID
        const srcTableId = await sMap.getNcIdFromAtId(aTblSchema[idx].id);
        const srcTableSchema = ncSchema.tablesById[srcTableId];

        if (aTblColumns.length) {
          // rollup exist
          for (let i = 0; i < aTblColumns.length; i++) {
            logDetailed(
              `[${idx + 1}/${aTblSchema.length}] Configuring Rollup :: [${
                i + 1
              }/${aTblColumns.length}] ${aTblSchema[idx].name}`,
            );

            // a plain `FN(values)` keeps the matching rollup function; any other
            // Airtable aggregation imports as a rollup formula
            const formulaText: string | undefined =
              aTblColumns[i].typeOptions?.formulaTextParsed?.trim();
            let ncRollupFn =
              aTblColumns[i].type === 'count'
                ? 'count'
                : /^\w+\(\s*values\s*\)$/i.test(formulaText ?? '')
                ? getRollupNcFunction(formulaText)
                : '';
            if (
              !ncRollupFn &&
              aTblColumns[i].type === 'rollup' &&
              formulaText
            ) {
              ncRollupFn = ROLLUP_FORMULA_FUNCTION;
            }

            if (ncRollupFn === '' || ncRollupFn === undefined) {
              updateMigrationSkipLog(
                srcTableSchema.title,
                aTblColumns[i].name,
                aTblColumns[i].type,
                `rollup function ${aTblColumns[i].typeOptions.formulaTextParsed} not supported yet`,
                {
                  category: AirtableImportIssueCategory.ROLLUP,
                },
              );
              continue;
            }

            // something is not right, skip
            if (
              aTblColumns[i]?.typeOptions?.dependencies?.invalidColumnIds
                ?.length
            ) {
              if (enableErrorLogs)
                logger.log(`## Invalid column IDs mapped; skip`);

              updateMigrationSkipLog(
                srcTableSchema.title,
                aTblColumns[i].name,
                aTblColumns[i].type,
                'invalid column ID in dependency list',
                {
                  category: AirtableImportIssueCategory.ROLLUP,
                },
              );
              continue;
            }

            const ncRelationColumnId = await sMap.getNcIdFromAtId(
              aTblColumns[i].typeOptions.relationColumnId,
            );
            let ncRollupColumnId = await sMap.getNcIdFromAtId(
              aTblColumns[i].typeOptions.foreignTableRollupColumnId,
            );

            if (!ncRollupColumnId && aTblColumns[i].type === 'count') {
              const ncRelationColumn = await nc_getColumnSchema(
                aTblColumns[i].typeOptions.relationColumnId,
              );
              const ncRelatedModelId =
                ncRelationColumn?.colOptions?.fk_related_model_id;
              if (ncRelatedModelId) {
                ncRollupColumnId = ncSchema.tablesById[
                  ncRelatedModelId
                ].columns.find((x) => x.pk)?.id;
              }
            }

            if (!ncRollupColumnId) {
              aTblColumns[i]['srcTableId'] = srcTableId;
              nestedRollupTbl.push(aTblColumns[i]);
              continue;
            }

            // the rollup functions can't aggregate these; a rollup formula can
            const ncColSchema = await nc_getColumnSchema(
              aTblColumns[i].typeOptions.foreignTableRollupColumnId,
            );
            if (
              ncRollupFn !== 'count' &&
              formulaText &&
              [
                UITypes.Formula,
                UITypes.Rollup,
                UITypes.Checkbox,
                UITypes.Lookup,
              ].includes(ncColSchema?.uidt)
            ) {
              ncRollupFn = ROLLUP_FORMULA_FUNCTION;
            }
            if (
              ncRollupFn !== ROLLUP_FORMULA_FUNCTION &&
              [
                UITypes.Formula,
                UITypes.Rollup,
                UITypes.Checkbox,
                UITypes.Lookup,
              ].includes(ncColSchema?.uidt)
            ) {
              updateMigrationSkipLog(
                srcTableSchema.title,
                aTblColumns[i].name,
                aTblColumns[i].type,
                'rollup referring to a column type not supported yet',
                {
                  category: AirtableImportIssueCategory.ROLLUP,
                },
              );
              continue;
            }

            const ncName = nc_getSanitizedColumnName(
              aTblColumns[i].name,
              srcTableSchema.table_name,
            );

            logDetailed(`NC API: dbTableColumn.create ROLLUP ${ncName.title}`);
            const _perfStart = recordPerfStart();
            try {
              const ncTbl: any = await this.columnsService.columnAdd(context, {
                tableId: srcTableId,
                column: {
                  uidt: UITypes.Rollup,
                  title: ncName.title,
                  column_name: ncName.column_name,
                  fk_relation_column_id: ncRelationColumnId,
                  fk_rollup_column_id: ncRollupColumnId,
                  rollup_function: ncRollupFn,
                  ...(ncRollupFn === ROLLUP_FORMULA_FUNCTION
                    ? { rollup_formula: formulaText }
                    : {}),
                },
                req,
                user: syncDB.user,
                operationSource: OperationSource.AT_IMPORT,
              });
              recordPerfStats(_perfStart, 'dbTableColumn.create');

              updateNcTblSchema(ncTbl);

              const ncId = ncTbl.columns.find(
                (x) => x.title === aTblColumns[i].name,
              )?.id;
              await sMap.addToMappingTbl(
                aTblColumns[i].id,
                ncId,
                aTblColumns[i].name,
                ncTbl.id,
              );
            } catch (e) {
              recordIssue({
                kind: AirtableImportIssueKind.FAILED,
                category: AirtableImportIssueCategory.ROLLUP,
                table: srcTableSchema?.title,
                field: aTblColumns[i].name,
                airtable_type: aTblColumns[i].type,
                reason: e.message,
              });
            }
          }
        }
      }
      logDetailed(`Nested rollup: ${nestedRollupTbl.length}`);
      for (const rollup of nestedRollupTbl) {
        await reportUnresolvedField(rollup, AirtableImportIssueCategory.ROLLUP);
      }
    };

    const nocoLookupForRollup = async () => {
      // lookups nocoCreateLookups could not resolve before rollups existed
      const pending = nestedLookupTbl.splice(0);
      for (let i = 0; i < pending.length; i++) {
        const lookup = pending[i];
        const srcTableId = lookup.srcTableId;
        const srcTableSchema = ncSchema.tablesById[srcTableId];

        const ncRelationColumnId = await sMap.getNcIdFromAtId(
          lookup.typeOptions.relationColumnId,
        );
        const ncLookupColumnId = await sMap.getNcIdFromAtId(
          lookup.typeOptions.foreignTableRollupColumnId,
        );

        if (!ncLookupColumnId || !ncRelationColumnId) {
          await reportUnresolvedField(
            lookup,
            AirtableImportIssueCategory.LOOKUP,
          );
          continue;
        }

        const ncName = nc_getSanitizedColumnName(
          lookup.name,
          srcTableSchema.table_name,
        );

        logDetailed(
          `Configuring Lookup over Rollup :: [${i + 1}/${pending.length}] ${
            ncName.title
          }`,
        );

        logDetailed(`NC API: dbTableColumn.create LOOKUP ${ncName.title}`);
        const _perfStart = recordPerfStart();
        const ncTbl: any = await guard(
          {
            category: AirtableImportIssueCategory.LOOKUP,
            table: srcTableSchema?.title,
            field: lookup.name,
            airtable_type: lookup.type,
          },
          () =>
            this.columnsService.columnAdd(context, {
              tableId: srcTableId,
              column: {
                uidt: UITypes.Lookup,
                title: ncName.title,
                column_name: ncName.column_name,
                fk_relation_column_id: ncRelationColumnId,
                fk_lookup_column_id: ncLookupColumnId,
              },
              req,
              user: syncDB.user,
              operationSource: OperationSource.AT_IMPORT,
            }),
        );
        recordPerfStats(_perfStart, 'dbTableColumn.create');
        if (!ncTbl) continue;

        updateNcTblSchema(ncTbl);

        const ncId = ncTbl.columns.find((x) => x.title === lookup.name)?.id;
        await sMap.addToMappingTbl(lookup.id, ncId, lookup.name, ncTbl.id);
      }
    };

    // Airtable allows primary field types NocoDB cannot use as a display value
    // (long text), and every imported formula lands as a `""` placeholder - the
    // real expression survives only in the field description - so a formula
    // display value would render blank on every record. Mirrors
    // mapDefaultDisplayValue's checks, which already ran at tableCreate.
    const isEligibleDisplayValue = (col) =>
      !!col &&
      !col.pk &&
      !isSystemColumn(col) &&
      isSupportedDisplayValueColumn(col) &&
      !isCreatedOrLastModifiedTimeCol(col) &&
      !(
        col.uidt === UITypes.Formula &&
        (col.colOptions?.formula === '""' ||
          col.colOptions?.formula_raw === '""')
      );

    const nocoSetPrimary = async (aTblSchema) => {
      for (let idx = 0; idx < aTblSchema.length; idx++) {
        logDetailed(
          `[${idx + 1}/${aTblSchema.length}] Configuring Display value : ${
            aTblSchema[idx].name
          }`,
        );

        const aTbl = aTblSchema[idx];
        const ncTblId = await sMap.getNcIdFromAtId(aTbl.id);
        if (!ncTblId) continue;

        // a display value is a nice-to-have: a throw here reaches the job's
        // outer catch, which drops every table created so far
        try {
          // refresh - link/lookup/rollup columns were added after tableCreate
          await updateNcTblSchemaById(ncTblId);
          const table = ncSchema.tablesById[ncTblId];

          const aTblPCol = aTbl.columns?.find(
            (x) => x.id === aTbl.primaryColumnId,
          );
          const ncPColId = await sMap.getNcIdFromAtId(aTbl.primaryColumnId);
          const aTblPrimary = table.columns.find((x) => x.id === ncPColId);

          let displayValue = isEligibleDisplayValue(aTblPrimary)
            ? aTblPrimary
            : null;

          if (!displayValue) {
            const label = aTblPCol
              ? `'${aTblPCol.name}' (${aTblPCol.type})`
              : 'the Airtable primary field';
            const reason = aTblPrimary
              ? `${label} cannot be used as display value`
              : `${label} was not imported`;

            displayValue = table.columns.find(isEligibleDisplayValue);

            if (displayValue) {
              recordIssue({
                kind: AirtableImportIssueKind.APPROXIMATED,
                category: AirtableImportIssueCategory.DISPLAY_VALUE,
                table: aTbl.name,
                reason: `${reason} :: using '${displayValue.title}' as display value`,
              });
            } else {
              // no field in the table qualifies - add one to label records
              // with. nc_getSanitizedColumnName is no use here: its name
              // generator is keyed by the pre-create table name, and
              // tableCreate prefixes table_name, so it would hand back a title
              // the table already has. 'Title' needs no sanitizing.
              const taken = new Set(
                table.columns
                  .flatMap((x) => [x.title, x.column_name])
                  .filter(Boolean)
                  .map((name) => name.toLowerCase()),
              );
              let title = 'Title';
              for (let i = 1; taken.has(title.toLowerCase()); i++) {
                title = `Title_${i}`;
              }

              recordIssue({
                kind: AirtableImportIssueKind.APPROXIMATED,
                category: AirtableImportIssueCategory.DISPLAY_VALUE,
                table: aTbl.name,
                reason: `${reason} and no other field can be used :: adding '${title}' as display value`,
              });

              const _perfStart = recordPerfStart();
              const ncTbl: any = await this.columnsService.columnAdd(context, {
                tableId: ncTblId,
                column: {
                  uidt: UITypes.SingleLineText,
                  title,
                  column_name: title,
                },
                req,
                user: syncDB.user,
                operationSource: OperationSource.AT_IMPORT,
              });
              recordPerfStats(_perfStart, 'dbTableColumn.create');

              updateNcTblSchema(ncTbl);
              displayValue = ncTbl.columns.find((x) => x.title === title);
            }
          }

          // mapDefaultDisplayValue may already have picked this one at create
          if (!displayValue || displayValue.pv) continue;

          logDetailed(`NC API: dbTableColumn.primaryColumnSet`);
          const _perfStart = recordPerfStart();
          await this.columnsService.columnSetAsPrimary(context, {
            columnId: displayValue.id,
            req,
          });
          recordPerfStats(_perfStart, 'dbTableColumn.primaryColumnSet');

          // update schema
          await updateNcTblSchemaById(ncTblId);
        } catch (e) {
          recordIssue({
            kind: AirtableImportIssueKind.FAILED,
            category: AirtableImportIssueCategory.DISPLAY_VALUE,
            table: aTbl.name,
            reason: `Failed to configure display value: ${e.message}`,
          });
        }
      }
    };

    // retrieve nc-view column ID from corresponding nc-column ID
    const nc_getViewColumnId = async (viewId, viewType, ncColumnId) => {
      // retrieve view Info
      let viewDetails;

      const _perfStart = recordPerfStart();
      if (viewType === 'form') {
        viewDetails = (
          await this.formsService.formViewGet(context, { formViewId: viewId })
        ).columns;
        recordPerfStats(_perfStart, 'dbView.formRead');
      } else if (viewType === 'gallery') {
        viewDetails = (
          await this.galleriesService.galleryViewGet(context, {
            galleryViewId: viewId,
          })
        ).columns;
        recordPerfStats(_perfStart, 'dbView.galleryRead');
      } else {
        viewDetails = await this.viewColumnsService.columnList(context, {
          viewId: viewId,
        });
        recordPerfStats(_perfStart, 'dbView.gridColumnsList');
      }

      return viewDetails.find((x) => x.fk_column_id === ncColumnId)?.id;
    };

    //////////  Data processing

    const nocoBaseDataProcessing_v2 = async (sDB, table, record) => {
      const recordHash = hash(record);
      const rec = { ...record.fields };

      // kludge -
      // trim spaces on either side of column name
      // leads to error in NocoDB
      Object.keys(rec).forEach((key) => {
        const replacedKey = getNcFieldAlias(
          table.title,
          key.trim().replace(/\./g, '_'),
        );
        if (key !== replacedKey) {
          rec[replacedKey] = rec[key];
          delete rec[key];
        }
      });

      // post-processing on the record
      for (const [key, value] of Object.entries(
        rec as { [key: string]: any },
      )) {
        // retrieve datatype
        const dt = table.columns.find((x) => x.title === key)?.uidt;

        // always process LTAR, Lookup, Formula and Rollup columns as we delete the key after processing
        // 0 and false are values, not blanks
        if (
          (value === null || value === undefined || value === '') &&
          !isLinksOrLTAR(dt) &&
          dt !== UITypes.Lookup &&
          dt !== UITypes.Rollup &&
          dt !== UITypes.Formula
        ) {
          rec[key] = null;
          continue;
        }

        switch (dt) {
          // https://www.npmjs.com/package/validator
          // default value: digits_after_decimal: [2]
          // if currency, set decimal place to 2
          //
          case UITypes.Currency:
            rec[key] = (+value).toFixed(2);
            break;

          // we will pick up LTAR once all table data's are in place
          case UITypes.LinkToAnotherRecord:
          case UITypes.Links:
            if (storeLinks) {
              if (!ncLinkDataStore.has(table.title)) {
                ncLinkDataStore.set(table.title, new Map());
              }
              const tableLinks = ncLinkDataStore.get(table.title);
              if (!tableLinks.has(record.id)) {
                tableLinks.set(record.id, { id: record.id, fields: new Map() });
              }
              tableLinks.get(record.id).fields.set(key, value);
            }
            delete rec[key];
            break;

          // these will be automatically populated depending on schema configuration
          case UITypes.Lookup:
          case UITypes.Rollup:
            delete rec[key];
            break;

          case UITypes.Collaborator: {
            // a shared view may not expose emails
            const label = (u) =>
              u?.email ? `${u?.name} <${u.email}>` : u?.name;
            // in case of multi-collaborator, this will be an array
            if (Array.isArray(value)) {
              let collaborators = '';
              for (let i = 0; i < value.length; i++) {
                collaborators += `${label(value[i])}, `;
                rec[key] = collaborators;
              }
            } else rec[key] = label(value);
            break;
          }

          case UITypes.Button:
            rec[key] = `${value?.label} <${value?.url}>`;
            break;

          case UITypes.DateTime:
          case UITypes.CreatedTime:
          case UITypes.LastModifiedTime:
            rec[key] = dayjs(value).format('YYYY-MM-DD HH:mm:ss');
            break;

          case UITypes.Date:
            if (/\d{5,}/.test(value)) {
              // skip
              rec[key] = null;
              logBasic(`:: Invalid date ${value}`);
            } else {
              rec[key] = dayjs(value).format('YYYY-MM-DD');
            }
            break;

          case UITypes.SingleSelect:
            if (value === '') {
              rec[key] = 'nc_empty';
            }
            rec[key] = value?.trim();
            break;

          case UITypes.MultiSelect:
            rec[key] = value
              ?.map((v) => {
                if (v === '') {
                  return 'nc_empty';
                }
                return `${v.replace(/,/g, '.').trim()}`;
              })
              .join(',');
            break;

          case UITypes.Attachment:
            if (!syncDB.options.syncAttachment) rec[key] = null;
            else {
              const tempArr = [];

              try {
                logBasic(
                  ` :: Retrieving ${value?.length || 0} attachment(s) :: ${value
                    ?.map((a) => a.filename?.split('?')?.[0])
                    .join(', ')}`,
                );
                const path = `${moment().format('YYYY/MM/DD')}/${hash(
                  syncDB.user.id,
                )}`;

                // Queue each attachment download individually to process one URL at a time
                for (const attachment of value || []) {
                  const uploadedAttachment = await this.attachmentQueue
                    .add(async () => {
                      const result = await this.attachmentsService.uploadViaURL(
                        {
                          path,
                          urls: [
                            {
                              fileName: attachment.filename?.split('?')?.[0],
                              url: attachment.url,
                              size: attachment.size,
                              mimetype: attachment.type,
                            },
                          ],
                          req,
                        },
                      );
                      return result[0]; // uploadViaURL returns an array, we want the first item
                    })
                    // One failed file must not drop the rest of the cell.
                    .catch((e) => {
                      logger.log(e);
                    });

                  if (uploadedAttachment) {
                    tempArr.push(uploadedAttachment);
                  }
                }
              } catch (e) {
                logger.log(e);
              }

              rec[key] = JSON.stringify(tempArr);
            }
            break;

          case UITypes.SingleLineText:
            if (value?.text) {
              // Barcode data
              rec[key] = value.text;
            } else if (value?.value) {
              // AI generated text
              rec[key] = value.value;
            } else if (value && typeof value === 'object') {
              // AI field with no generated text (empty/error state): drop the
              // object, it would be stored as "[object Object]"
              delete rec[key];
            }
            break;

          case UITypes.LongText:
            // eslint-disable-next-line no-control-regex
            rec[key] = value.replace(/\u0000/g, '');
            break;

          case UITypes.Formula:
            // we need to delete to avoid writing
            delete rec[key];
            break;

          default:
            break;
        }
      }

      // insert airtable record ID explicitly into each records
      rec[ncSysFields.id] = record.id;
      rec[ncSysFields.hash] = recordHash;

      return rec;
    };

    const nc_isLinkExists = (airtableFieldId) => {
      return !!ncLinkMappingTable.find(
        (x) => x.aTbl.typeOptions.symmetricColumnId === airtableFieldId,
      );
    };

    const nocoCreateProject = async (projName) => {
      // create empty base (XC-DB)
      logDetailed(`Create Base: ${projName}`);
      const _perfStart = recordPerfStart();

      ncCreatedProjectSchema = await this.basesService.baseCreate({
        base: { title: projName, fk_workspace_id: context.workspace_id },
        user: { id: syncDB.user.id },
        req,
      });

      recordPerfStats(_perfStart, 'base.create');
    };

    const nocoGetProject = async (projId) => {
      // create empty base (XC-DB)
      logDetailed(`Getting base meta: ${projId}`);
      const _perfStart = recordPerfStart();
      ncCreatedProjectSchema = await this.basesService.getProjectWithInfo(
        context,
        {
          baseId: projId,
        },
      );
      recordPerfStats(_perfStart, 'base.read');
    };

    const nocoConfigureGalleryView = async (sDB, aTblSchema) => {
      if (!sDB.options.syncViews) return;
      for (let idx = 0; idx < aTblSchema.length; idx++) {
        const tblId = (await nc_getTableSchema(aTblSchema[idx].name)).id;
        const galleryViews = aTblSchema[idx].views.filter(
          (x) => x.type === 'gallery',
        );

        const configuredViews =
          rtc.view.grid + rtc.view.gallery + rtc.view.form;
        rtc.view.gallery += galleryViews.length;

        for (let i = 0; i < galleryViews.length; i++) {
          await guard(
            {
              category: AirtableImportIssueCategory.VIEW,
              table: aTblSchema[idx].name,
              view: galleryViews[i]?.name,
            },
            async () => {
              logDetailed(`   Axios fetch view-data`);

              // create view
              await getViewData(galleryViews[i].id);
              const aView = aTblSchema[idx].views.find(
                (x) => x.id === galleryViews[i].id,
              );

              const viewNames = getViewNames(tblId);
              const viewName = generateUniqueCopyName(
                aView?.name || 'Gallery',
                viewNames,
                { prefix: null, separator: '_', counterFormat: '{counter}' },
              );
              viewNames.push(viewName); // Add to tracking
              const viewDescription = aView?.description;

              logBasic(
                `:: [${configuredViews + i + 1}/${rtc.view.total}] Gallery : ${
                  aTblSchema[idx].name
                } / ${viewName}`,
              );

              logDetailed(`NC API dbView.galleryCreate :: ${viewName}`);
              const _perfStart = recordPerfStart();
              await this.galleriesService.galleryViewCreate(context, {
                tableId: tblId,
                gallery: {
                  title: viewName,
                  description: viewDescription,
                },
                user: syncDB.user,
                req,
              });
              recordPerfStats(_perfStart, 'dbView.galleryCreate');

              await updateNcTblSchemaById(tblId);
            },
          );
        }
      }
    };

    const nocoConfigureFormView = async (sDB, aTblSchema) => {
      if (!sDB.options.syncViews) return;
      for (let idx = 0; idx < aTblSchema.length; idx++) {
        const tblId = await sMap.getNcIdFromAtId(aTblSchema[idx].id);
        const formViews = aTblSchema[idx].views.filter(
          (x) => x.type === 'form',
        );

        const configuredViews =
          rtc.view.grid + rtc.view.gallery + rtc.view.form;
        rtc.view.form += formViews.length;
        for (let i = 0; i < formViews.length; i++) {
          await guard(
            {
              category: AirtableImportIssueCategory.VIEW,
              table: aTblSchema[idx].name,
              view: formViews[i]?.name,
            },
            async () => {
              logDetailed(`   Axios fetch view-data`);

              // create view
              const vData = await getViewData(formViews[i].id);
              const aView = aTblSchema[idx].views.find(
                (x) => x.id === formViews[i].id,
              );

              const viewNames = getViewNames(tblId);
              const viewName = generateUniqueCopyName(
                aView?.name || 'Form',
                viewNames,
                { prefix: null, separator: '_', counterFormat: '{counter}' },
              );
              viewNames.push(viewName); // Add to tracking
              const viewDescription = aView?.description;

              logBasic(
                `:: [${configuredViews + i + 1}/${rtc.view.total}] Form : ${
                  aTblSchema[idx].name
                } / ${viewName}`,
              );

              // everything is default
              let refreshMode = 'NO_REFRESH';
              let msg = 'Thank you for submitting the form!';
              let desc = '';

              // response will not include form object if everything is default
              //
              if (vData.metadata?.form) {
                if (vData.metadata.form?.refreshAfterSubmit)
                  refreshMode = vData.metadata.form.refreshAfterSubmit;
                if (vData.metadata.form?.afterSubmitMessage)
                  msg = vData.metadata.form.afterSubmitMessage;
                if (vData.metadata.form?.description)
                  desc = vData.metadata.form.description;
              }

              const formData = {
                title: viewName,
                heading: viewName,
                description: viewDescription,
                subheading: desc,
                success_msg: msg,
                submit_another_form: refreshMode.includes('REFRESH_BUTTON'),
                show_blank_form: refreshMode.includes('AUTO_REFRESH'),
              };

              logDetailed(`NC API dbView.formCreate :: ${viewName}`);
              const _perfStart = recordPerfStart();
              // const f = await api.dbView.formCreate(tblId, formData);
              const f = await this.formsService.formViewCreate(context, {
                tableId: tblId,
                body: formData,
                user: syncDB.user,
                req,
              });
              recordPerfStats(_perfStart, 'dbView.formCreate');

              logDetailed(
                `[${idx + 1}/${aTblSchema.length}][Form View][${i + 1}/${
                  formViews.length
                }] Create ${viewName}`,
              );

              await updateNcTblSchemaById(tblId);

              logDetailed(`   Configure show/hide columns`);
              await nc_configureFields(
                f.id,
                vData,
                aTblSchema[idx].name,
                'form',
              );
            },
          );
        }
      }
    };

    const nocoConfigureGridView = async (sDB, aTblSchema) => {
      for (let idx = 0; idx < aTblSchema.length; idx++) {
        const tblId = await sMap.getNcIdFromAtId(aTblSchema[idx].id);
        const gridViews = aTblSchema[idx].views.filter(
          (x) => x.type === 'grid',
        );

        let viewCnt = idx;
        if (syncDB.options.syncViews)
          viewCnt = rtc.view.grid + rtc.view.gallery + rtc.view.form;
        rtc.view.grid += gridViews.length;

        for (
          let i = 0;
          i < (sDB.options.syncViews ? gridViews.length : 1);
          i++
        ) {
          await guard(
            {
              category: AirtableImportIssueCategory.VIEW,
              table: aTblSchema[idx].name,
              view: gridViews[i]?.name,
            },
            () =>
              nocoConfigureOneGridView(
                aTblSchema,
                idx,
                i,
                gridViews,
                tblId,
                viewCnt,
              ),
          );
        }
      }
    };

    const nocoConfigureOneGridView = async (
      aTblSchema: any[],
      idx: number,
      i: number,
      gridViews: any[],
      tblId: string,
      viewCnt: number,
    ) => {
      logDetailed(`   Axios fetch view-data`);
      // fetch viewData JSON
      const vData = await getViewData(gridViews[i].id);

      // retrieve view name & associated NC-ID
      const aView = aTblSchema[idx].views.find((x) => x.id === gridViews[i].id);

      // the first grid view is the table's default view, already renamed
      const viewNames = getViewNames(tblId);
      const viewName =
        i === 0
          ? aView?.name || 'Grid'
          : generateUniqueCopyName(aView?.name || 'Grid', viewNames, {
              prefix: null,
              separator: '_',
              counterFormat: '{counter}',
            });
      if (i > 0) viewNames.push(viewName);
      const viewDescription = aView?.description;

      const _perfStart = recordPerfStart();
      // const viewList: any = await api.dbView.list(tblId);
      const viewList = { list: [] };
      viewList['list'] = await this.viewsService.viewList(context, {
        tableId: tblId,
        user: {
          roles: userRole,
          base_roles: {
            owner: true,
          },
        } as any,
      });
      recordPerfStats(_perfStart, 'dbView.list');

      let ncViewId =
        (i === 0 && (await sMap.getNcIdFromAtId(gridViews[i].id))) ||
        viewList?.list?.find((x) => x.tn === viewName)?.id;

      logBasic(
        `:: [${viewCnt + i + 1}/${rtc.view.total}] Grid : ${
          aTblSchema[idx].name
        } / ${viewName}`,
      );

      // create view (default already created)
      if (i > 0) {
        logDetailed(`NC API dbView.gridCreate :: ${viewName}`);
        const _perfStart = recordPerfStart();
        const viewCreated = await this.gridsService.gridViewCreate(context, {
          tableId: tblId,
          grid: {
            title: viewName,
            description: viewDescription,
          },
          req,
        });
        recordPerfStats(_perfStart, 'dbView.gridCreate');

        await updateNcTblSchemaById(tblId);
        await sMap.addToMappingTbl(
          gridViews[i].id,
          viewCreated.id,
          viewName,
          tblId,
        );
        ncViewId = viewCreated.id;
      }

      const vctx: ViewCtx = { table: aTblSchema[idx].name, view: viewName };

      // each step on its own, so one failing does not cost the others
      logDetailed(`   Configure show/hide columns`);
      await guard(
        { category: AirtableImportIssueCategory.FIELD_VISIBILITY, ...vctx },
        () => nc_configureFields(ncViewId, vData, aTblSchema[idx].name, 'grid'),
      );

      if (vData?.filters) {
        logDetailed(`   Configure filter set`);
        await guard(
          { category: AirtableImportIssueCategory.FILTER, ...vctx },
          () => nc_configureFilters(ncViewId, vData.filters, vctx),
        );
      }

      if (vData?.lastSortsApplied?.sortSet.length) {
        logDetailed(`   Configure sort set`);
        await guard(
          { category: AirtableImportIssueCategory.SORT, ...vctx },
          () => nc_configureSort(ncViewId, vData.lastSortsApplied, vctx),
        );
      }

      if (vData?.groupLevels) {
        logDetailed(`   Configure group set`);
        await guard(
          { category: AirtableImportIssueCategory.GROUP, ...vctx },
          () => nc_configureGroup(ncViewId, vData.groupLevels, vctx),
        );
      }
    };

    /* TODO: AT import user handling
    const nocoAddUsers = async (aTblSchema) => {
      const userRoles = {
        owner: 'owner',
        create: 'creator',
        edit: 'editor',
        comment: 'commenter',
        read: 'viewer',
        none: 'viewer',
      };
      const userList = aTblSchema.appBlanket.userInfoById;
      const totalUsers = Object.keys(userList).length;
      let cnt = 0;

      for (const [, value] of Object.entries(
        userList as { [key: string]: any },
      )) {
        logDetailed(
          `[${++cnt}/${totalUsers}] NC API auth.baseUserAdd :: ${value.email}`,
        );
        const _perfStart = recordPerfStart();
        await this.baseUsersService
          .userInvite(
            {
              workspace_id: context.workspace_id,
              base_id: ncCreatedProjectSchema.id,
            },
            {
              baseId: ncCreatedProjectSchema.id,
              baseUser: {
                email: value.email,
                roles: userRoles[value.permissionLevel],
              },
              req,
            },
          )
          .catch((e) => {
            if (e.message) {
              // TODO enable after fixing user invite role issue
              // logWarning(e.message);
            } else {
              logger.log(e);
            }
          });
        recordPerfStats(_perfStart, 'auth.baseUserAdd');
      }
    };
    */

    const updateNcTblSchema = (tblSchema) => {
      const tblId = tblSchema.id;

      // replace entry from array if already exists
      const idx = ncSchema.tables.findIndex((x) => x.id === tblId);
      if (idx !== -1) ncSchema.tables.splice(idx, 1);
      ncSchema.tables.push(tblSchema);

      // overwrite object if it exists
      ncSchema.tablesById[tblId] = tblSchema;
    };

    const updateNcTblSchemaById = async (tblId) => {
      const _perfStart = recordPerfStart();
      const ncTbl: any = await this.tablesService.getTableWithAccessibleViews(
        context,
        {
          tableId: tblId,
          user: { ...syncDB.user, base_roles: { owner: true } },
        },
      );
      recordPerfStats(_perfStart, 'dbTable.read');

      updateNcTblSchema(ncTbl);
    };

    ///////////////////////

    // statistics
    //
    const migrationStats = [];

    const generateMigrationStats = async (aTblSchema) => {
      const migrationStatsObj = {
        table_name: '',
        aTbl: {
          columns: 0,
          links: 0,
          lookup: 0,
          rollup: 0,
        },
        nc: {
          columns: 0,
          links: 0,
          lookup: 0,
          rollup: 0,
          invalidColumn: 0,
        },
      };
      for (let idx = 0; idx < aTblSchema.length; idx++) {
        migrationStatsObj.table_name = aTblSchema[idx].name;

        const aTblLinkColumns = aTblSchema[idx].columns.filter(
          (x) => x.type === 'foreignKey',
        );
        const aTblLookup = aTblSchema[idx].columns.filter(
          (x) => x.type === 'lookup',
        );
        const aTblRollup = aTblSchema[idx].columns.filter(
          (x) => x.type === 'rollup' || x.type === 'count',
        );

        let invalidColumnId = 0;
        for (let i = 0; i < aTblLookup.length; i++) {
          if (
            aTblLookup[i]?.typeOptions?.dependencies?.invalidColumnIds?.length
          ) {
            invalidColumnId++;
          }
        }
        for (let i = 0; i < aTblRollup.length; i++) {
          if (
            aTblRollup[i]?.typeOptions?.dependencies?.invalidColumnIds?.length
          ) {
            invalidColumnId++;
          }
        }

        migrationStatsObj.aTbl.columns = aTblSchema[idx].columns.length;
        migrationStatsObj.aTbl.links = aTblLinkColumns.length;
        migrationStatsObj.aTbl.lookup = aTblLookup.length;
        migrationStatsObj.aTbl.rollup = aTblRollup.length;

        const ncTbl = await nc_getTableSchema(aTblSchema[idx].name);
        const linkColumn = ncTbl.columns.filter((x) => isLinksOrLTAR(x));
        const lookup = ncTbl.columns.filter((x) => x.uidt === UITypes.Lookup);
        const rollup = ncTbl.columns.filter((x) => x.uidt === UITypes.Rollup);

        // all links hardwired as m2m. m2m generates additional tables per link
        // hence link/2
        migrationStatsObj.nc.columns =
          ncTbl.columns.length - linkColumn.length / 2;
        migrationStatsObj.nc.links = linkColumn.length / 2;
        migrationStatsObj.nc.lookup = lookup.length;
        migrationStatsObj.nc.rollup = rollup.length;
        migrationStatsObj.nc.invalidColumn = invalidColumnId;

        const temp = JSON.parse(JSON.stringify(migrationStatsObj));
        migrationStats.push(temp);
      }

      const columnSum = migrationStats.reduce((accumulator, object) => {
        return accumulator + object.nc.columns;
      }, 0);
      const linkSum = migrationStats.reduce((accumulator, object) => {
        return accumulator + object.nc.links;
      }, 0);
      const lookupSum = migrationStats.reduce((accumulator, object) => {
        return accumulator + object.nc.lookup;
      }, 0);
      const rollupSum = migrationStats.reduce((accumulator, object) => {
        return accumulator + object.nc.rollup;
      }, 0);

      logBasic(`Quick Summary:`);
      logBasic(`:: Total Tables:   ${aTblSchema.length}`);
      logBasic(`:: Total Columns:  ${columnSum}`);
      logBasic(`::   Links:        ${linkSum}`);
      logBasic(`::   Lookup:       ${lookupSum}`);
      logBasic(`::   Rollup:       ${rollupSum}`);
      logBasic(`:: Total Filters:  ${rtc.filter}`);
      logBasic(`:: Total Sort:     ${rtc.sort}`);
      logBasic(`:: Total Views:    ${rtc.view.total}`);
      logBasic(`::   Grid:         ${rtc.view.grid}`);
      logBasic(`::   Gallery:      ${rtc.view.gallery}`);
      logBasic(`::   Form:         ${rtc.view.form}`);
      logBasic(`:: Total Records:  ${rtc.data.records}`);
      logBasic(`:: Total Nested Links: ${rtc.data.nestedLinks}`);

      const duration = Date.now() - start;
      logBasic(`:: Migration time:      ${duration}`);
      logBasic(`:: Axios fetch count:   ${rtc.fetchAt.count}`);
      logBasic(`:: Axios fetch time:    ${rtc.fetchAt.time}`);

      this.telemetryService.sendEvent({
        evt_type: 'a:airtable-import:success',
        user_id: syncDB.user.id,
        email: syncDB.user.email,
        data: {
          stats: {
            migrationTime: duration,
            totalTables: aTblSchema.length,
            totalColumns: columnSum,
            links: linkSum,
            lookup: lookupSum,
            rollup: rollupSum,
            totalFilters: rtc.filter,
            totalSort: rtc.sort,
            view: {
              total: rtc.view.total,
              grid: rtc.view.grid,
              gallery: rtc.view.gallery,
              form: rtc.view.form,
            },
            axios: {
              count: rtc.fetchAt.count,
              time: rtc.fetchAt.time,
            },
            totalRecords: rtc.data.records,
            nestedLinks: rtc.data.nestedLinks,
          },
        },
      });
    };

    //////////////////////////////
    // filters

    const filterMap = {
      '=': 'eq',
      '!=': 'neq',
      '<': 'lt',
      '<=': 'lte',
      '>': 'gt',
      '>=': 'gte',
      isEmpty: 'blank',
      isNotEmpty: 'notblank',
      contains: 'like',
      doesNotContain: 'nlike',
      isAnyOf: 'anyof',
      isNoneOf: 'nanyof',
      '|': 'anyof',
      '&': 'allof',
    };

    type ViewCtx = { table: string; view: string };

    // Airtable `isWithin` modes -> nc `comparison_sub_op`.
    const isWithinMap = {
      pastWeek: 'pastWeek',
      pastMonth: 'pastMonth',
      pastYear: 'pastYear',
      nextWeek: 'nextWeek',
      nextMonth: 'nextMonth',
      nextYear: 'nextYear',
      pastNumberOfDays: 'pastNumberOfDays',
      nextNumberOfDays: 'nextNumberOfDays',
      thisCalendarWeek: 'thisCalendarWeek',
      thisCalendarMonth: 'thisCalendarMonth',
      thisCalendarYear: 'thisCalendarYear',
    };

    // The shared-view payload carries no week start, so the report says so.
    const isWithinApprox: Record<string, string> = {
      thisCalendarWeek:
        "'this calendar week' imported as a Monday-Sunday week: Airtable's starts on Sunday in some locales, so rows on the week's edges can differ",
    };

    // Airtable modes for the comparison operators (=, <, >, ...). Both
    // spellings of the day-offset modes map to the nc one.
    const dateModeMap: Record<string, string> = {
      today: 'today',
      tomorrow: 'tomorrow',
      yesterday: 'yesterday',
      oneWeekAgo: 'oneWeekAgo',
      oneWeekFromNow: 'oneWeekFromNow',
      oneMonthAgo: 'oneMonthAgo',
      oneMonthFromNow: 'oneMonthFromNow',
      daysAgo: 'daysAgo',
      numberOfDaysAgo: 'daysAgo',
      daysFromNow: 'daysFromNow',
      numberOfDaysFromNow: 'daysFromNow',
      exactDate: 'exactDate',
    };

    const dateTypes = [
      UITypes.Date,
      UITypes.DateTime,
      UITypes.CreatedTime,
      UITypes.LastModifiedTime,
    ];

    const isAtRecordId = (v: unknown) =>
      typeof v === 'string' && /^rec[A-Za-z0-9]{14}$/.test(v);

    // Airtable link operators over record ids -> nc link filters on the
    // related record's display value.
    const linkFilterOps: Record<
      string,
      { op: 'eq' | 'neq'; join: 'or' | 'and'; approx?: string }
    > = {
      '|': { op: 'eq', join: 'or' },
      isAnyOf: { op: 'eq', join: 'or' },
      '&': { op: 'eq', join: 'and' },
      '=': {
        op: 'eq',
        join: 'and',
        approx:
          "'is exactly' imported as 'has all of': records linked to further records also match",
      },
      isNoneOf: { op: 'neq', join: 'and' },
      '!=': { op: 'neq', join: 'and' },
    };

    // Record-id link filters, created once records exist to resolve them.
    const deferredLinkFilters: {
      viewId: string;
      vctx: ViewCtx;
      parentId?: string;
      conjunction: string;
      operator: string;
      recordIds: string[];
      column: any;
    }[] = [];

    const createFilter = async (
      viewId: string,
      vctx: ViewCtx,
      field: string | undefined,
      filter: Record<string, any>,
    ) => {
      const _perfStart = recordPerfStart();
      const created = await guard(
        { category: AirtableImportIssueCategory.FILTER, ...vctx, field },
        () =>
          this.filtersService.filterCreate(context, {
            viewId,
            filter,
            user: syncDB.user,
            req,
          }),
      );
      recordPerfStats(_perfStart, 'dbTableFilter.create');
      if (created) rtc.filter++;
      return created as any;
    };

    const skipFilter = (
      vctx: ViewCtx,
      field: string | undefined,
      type: string | undefined,
      reason: string,
    ) =>
      updateMigrationSkipLog(vctx.table, field, type, reason, {
        category: AirtableImportIssueCategory.FILTER,
        view: vctx.view,
      });

    const nc_configureFilters = async (
      viewId: string,
      f,
      vctx: ViewCtx,
      parentId?: string,
    ) => {
      for (let i = 0; i < f.filterSet.length; i++) {
        const filter = f.filterSet[i];

        // nested filter group — create the group row, then recurse under it
        if (Array.isArray(filter.filterSet)) {
          const group = await createFilter(viewId, vctx, undefined, {
            is_group: true,
            logical_op: f.conjunction,
            ...(parentId ? { fk_parent_id: parentId } : {}),
          });
          if (group?.id) {
            await nc_configureFilters(viewId, filter, vctx, group.id);
          }
          continue;
        }

        const colSchema = await nc_getColumnSchema(filter.columnId);

        // column not available; one of not migrated column
        if (!colSchema) {
          skipFilter(
            vctx,
            aTbl_getColumnName(filter.columnId)?.cn,
            undefined,
            'filter config skipped; column not migrated',
          );
          continue;
        }
        const columnId = colSchema.id;
        const datatype = colSchema.uidt;
        const ncFilters = [];
        const hasValue =
          filter.value !== null &&
          filter.value !== undefined &&
          filter.value !== '';

        if (['isEmpty', 'isNotEmpty'].includes(filter.operator)) {
          ncFilters.push({
            fk_column_id: columnId,
            logical_op: f.conjunction,
            comparison_op: filterMap[filter.operator],
            value: '',
          });
        } else if (datatype === UITypes.LinkToAnotherRecord) {
          if (
            ['contains', 'doesNotContain'].includes(filter.operator) &&
            typeof filter.value === 'string'
          ) {
            ncFilters.push({
              fk_column_id: columnId,
              logical_op: f.conjunction,
              comparison_op: filterMap[filter.operator],
              value: filter.value,
            });
          } else {
            // Airtable stores these as record ids; views are configured before
            // records exist, so resolve them after the data import.
            const values = (
              Array.isArray(filter.value) ? filter.value : [filter.value]
            ).filter((v) => v !== null && v !== undefined && v !== '');
            if (!values.length) continue; // incomplete in Airtable too
            const recordIds = values.filter(isAtRecordId);
            if (!recordIds.length) {
              skipFilter(
                vctx,
                colSchema.title,
                colSchema.uidt,
                'filter config skipped; its value is not a list of linked records',
              );
              continue;
            }
            if (!linkFilterOps[filter.operator]) {
              skipFilter(
                vctx,
                colSchema.title,
                colSchema.uidt,
                `filter config skipped; link operator '${filter.operator}' not supported yet`,
              );
              continue;
            }
            deferredLinkFilters.push({
              viewId,
              vctx,
              parentId,
              conjunction: f.conjunction,
              operator: filter.operator,
              recordIds,
              column: colSchema,
            });
            continue;
          }
        }

        // single-select & multi-select
        else if (
          datatype === UITypes.SingleSelect ||
          datatype === UITypes.MultiSelect
        ) {
          if (filter.operator === 'doesNotContain') {
            filter.operator = 'isNoneOf';
          }

          // if array, break it down to multiple filters
          if (Array.isArray(filter.value)) {
            for (let j = 0; j < filter.value.length; j++) {
              filter.value[j] = await sMap.getNcNameFromAtId(filter.value[j]);
            }

            const fx = {
              fk_column_id: columnId,
              logical_op: f.conjunction,
              comparison_op: filterMap[filter.operator],
              value: filter.value.join(','),
            };
            ncFilters.push(fx);
          }
          // not array - add as is
          else if (hasValue) {
            const fx = {
              fk_column_id: columnId,
              logical_op: f.conjunction,
              comparison_op: filterMap[filter.operator],
              value: await sMap.getNcNameFromAtId(filter.value),
            };
            ncFilters.push(fx);
          }
        } else if (dateTypes.includes(datatype)) {
          const mode = filter.value?.mode;
          if (!mode) continue; // incomplete in Airtable too
          // relative dates resolve in the filter's own timezone
          const meta = filter.value?.timeZone
            ? { timezone: filter.value.timeZone }
            : undefined;
          if (filter.operator === 'isWithin') {
            const subOp = isWithinMap[mode];
            if (!subOp) {
              skipFilter(
                vctx,
                colSchema.title,
                colSchema.uidt,
                `filter config skipped; '${mode}' date range not supported yet`,
              );
              continue;
            }
            ncFilters.push({
              fk_column_id: columnId,
              logical_op: f.conjunction,
              comparison_op: filter.operator,
              comparison_sub_op: subOp,
              value: filter.value?.numberOfDays,
              meta,
            });
            if (isWithinApprox[mode]) {
              recordIssue({
                kind: AirtableImportIssueKind.APPROXIMATED,
                category: AirtableImportIssueCategory.FILTER,
                ...vctx,
                field: colSchema.title,
                airtable_type: colSchema.uidt,
                reason: isWithinApprox[mode],
              });
            }
          } else {
            const subOp = dateModeMap[mode];
            if (!subOp) {
              skipFilter(
                vctx,
                colSchema.title,
                colSchema.uidt,
                `filter config skipped; '${mode}' date mode not supported yet`,
              );
              continue;
            }
            ncFilters.push({
              fk_column_id: columnId,
              logical_op: f.conjunction,
              comparison_op: filterMap[filter.operator],
              comparison_sub_op: subOp,
              // day offsets carry a count, exactDate an absolute date
              value: ['daysAgo', 'daysFromNow'].includes(subOp)
                ? filter.value?.numberOfDays
                : subOp === 'exactDate'
                ? filter.value?.exactDate
                : undefined,
              meta,
            });
          }
        }

        // other data types (number/ text/ long text/ ..)
        else if (hasValue) {
          if (Array.isArray(filter.value) && filter.value.some(isAtRecordId)) {
            skipFilter(
              vctx,
              colSchema.title,
              colSchema.uidt,
              'filter config skipped; filter on a lookup of linked records not supported yet',
            );
            continue;
          }
          if (typeof filter.value === 'object' && filter.value?.mode) {
            skipFilter(
              vctx,
              colSchema.title,
              colSchema.uidt,
              'filter config skipped; date filter on a column that was not imported as a date',
            );
            continue;
          }
          ncFilters.push({
            fk_column_id: columnId,
            logical_op: f.conjunction,
            comparison_op: filterMap[filter.operator],
            value: filter.value,
          });
        }

        for (const ncFilter of ncFilters) {
          if (!ncFilter.comparison_op) {
            skipFilter(
              vctx,
              colSchema.title,
              colSchema.uidt,
              `filter config skipped; operator '${filter.operator}' not supported yet`,
            );
            continue;
          }
          await createFilter(viewId, vctx, colSchema.title, {
            ...ncFilter,
            ...(parentId ? { fk_parent_id: parentId } : {}),
          });
        }
      }
    };

    // Resolve deferred link filters: Airtable record id -> nc row id (idMap)
    // -> the related record's display value, which is what an nc link filter
    // compares against.
    const nocoResolveDeferredLinkFilters = async (
      idMap: Map<string, number> | null,
    ) => {
      if (!deferredLinkFilters.length) return;
      logBasic('Resolving linked-record filters');

      const relatedOf = (col) => col.colOptions?.fk_related_model_id;

      const idsByTable = new Map<string, Set<number>>();
      for (const d of deferredLinkFilters) {
        const rel = relatedOf(d.column);
        if (!rel || !idMap) continue;
        const ids = idsByTable.get(rel) ?? new Set<number>();
        for (const rid of d.recordIds) {
          const ncId = idMap.get(rid);
          if (ncId !== undefined) ids.add(ncId);
        }
        idsByTable.set(rel, ids);
      }

      const displayByTable = new Map<string, Map<number, string>>();
      const source = idsByTable.size
        ? await Source.get(context, syncDB.sourceId)
        : null;
      for (const [tableId, ids] of idsByTable) {
        if (!ids.size) continue;
        const tbl = ncSchema.tablesById[tableId];
        await guard(
          { category: AirtableImportIssueCategory.FILTER, table: tbl?.title },
          async () => {
            const pv = tbl?.columns?.find((c) => c.pv);
            const pk = tbl?.columns?.find((c) => c.pk);
            if (!pv || !pk) return;
            const baseModel = await Model.getBaseModelSQL(context, {
              id: tableId,
              viewId: null,
              dbDriver: await NcConnectionMgrv2.get(source),
            });
            const rows = await baseModel.chunkList({
              pks: [...ids].map(String),
              extractOnlyPrimaries: true,
              ignoreRls: true,
            });
            const byId = new Map<number, string>();
            for (const row of rows) {
              const v = row[pv.title];
              if (v !== null && v !== undefined && `${v}` !== '') {
                byId.set(Number(row[pk.title]), `${v}`);
              }
            }
            displayByTable.set(tableId, byId);
          },
        );
      }

      for (const d of deferredLinkFilters) {
        const shape = linkFilterOps[d.operator];
        const field = d.column.title;
        const values: string[] = [];
        let unresolved = 0;
        for (const rid of d.recordIds) {
          const ncId = idMap?.get(rid);
          const v =
            ncId !== undefined
              ? displayByTable.get(relatedOf(d.column))?.get(ncId)
              : undefined;
          if (v === undefined) unresolved++;
          else values.push(v);
        }
        const unique = [...new Set(values)];

        if (!unique.length) {
          skipFilter(
            d.vctx,
            field,
            d.column.uidt,
            syncDB.options.syncData
              ? `filter config skipped; none of the ${d.recordIds.length} linked record(s) it names were imported`
              : 'filter config skipped; it names linked records and records were not imported',
          );
          continue;
        }

        const leaf = (value: string, logical_op: string, fk_parent_id?) => ({
          fk_column_id: d.column.id,
          logical_op,
          comparison_op: shape.op,
          value,
          ...(fk_parent_id ? { fk_parent_id } : {}),
        });

        if (unique.length === 1) {
          await createFilter(
            d.viewId,
            d.vctx,
            field,
            leaf(unique[0], d.conjunction, d.parentId),
          );
        } else {
          const group = await createFilter(d.viewId, d.vctx, field, {
            is_group: true,
            logical_op: d.conjunction,
            ...(d.parentId ? { fk_parent_id: d.parentId } : {}),
          });
          if (!group?.id) continue;
          for (const value of unique) {
            await createFilter(
              d.viewId,
              d.vctx,
              field,
              leaf(value, shape.join, group.id),
            );
          }
        }

        const notes = [
          shape.approx,
          unresolved
            ? `${unresolved} of ${d.recordIds.length} linked record(s) were not imported and were dropped from the filter`
            : null,
        ].filter(Boolean);
        if (notes.length) {
          recordIssue({
            kind: AirtableImportIssueKind.APPROXIMATED,
            category: AirtableImportIssueCategory.FILTER,
            ...d.vctx,
            field,
            airtable_type: d.column.uidt,
            reason: notes.join('; '),
          });
        }
      }
    };

    //////////////////////////////
    // group

    const nc_configureGroup = async (viewId, g, vctx: ViewCtx) => {
      const ncGroup = [];

      for (let i = 0; i < g.length; i++) {
        const group = g[i];
        const colSchema = await nc_getColumnSchema(group.columnId);

        // column not available; one of not migrated column
        if (!colSchema) {
          updateMigrationSkipLog(
            vctx.table,
            aTbl_getColumnName(group.columnId)?.cn,
            undefined,
            'group config skipped; column not migrated',
            { category: AirtableImportIssueCategory.GROUP, view: vctx.view },
          );
          continue;
        }

        const columnId = colSchema.id;
        const datatype = colSchema.uidt;

        if (
          datatype === UITypes.Date ||
          datatype === UITypes.DateTime ||
          datatype === UITypes.LinkToAnotherRecord ||
          datatype === UITypes.MultiSelect ||
          datatype === UITypes.SingleSelect ||
          datatype === UITypes.SingleLineText ||
          datatype === UITypes.Formula ||
          datatype === UITypes.Checkbox ||
          datatype === UITypes.Collaborator ||
          datatype === UITypes.Number
        ) {
          ncGroup.push({
            group_column_id: columnId,
            group_title: colSchema.title,
            direction: group.order,
          });
        } else {
          // skip group by over other data types
          updateMigrationSkipLog(
            vctx.table,
            colSchema.title,
            colSchema.uidt,
            `group config skipped; group over ${datatype} not supported yet`,
            { category: AirtableImportIssueCategory.GROUP, view: vctx.view },
          );
          continue;
        }
      }

      // insert group
      const viewDetails = await this.viewColumnsService.columnList(context, {
        viewId: viewId,
      });
      for (let i = 0; i < ncGroup.length; i++) {
        const ncViewColumnId = viewDetails.find(
          (x) => x.fk_column_id === ncGroup[i].group_column_id,
        )?.id;
        await guard(
          {
            category: AirtableImportIssueCategory.GROUP,
            ...vctx,
            field: ncGroup[i].group_title,
          },
          () =>
            this.gridColumnService.gridColumnUpdate(context, {
              gridViewColumnId: ncViewColumnId,
              grid: {
                group_by: true,
                group_by_order: i + 1,
                group_by_sort:
                  ncGroup[i].direction === 'ascending' ? 'asc' : 'desc',
              },
              req,
            }),
        );
      }
    };

    //////////////////////////////

    const nc_configureSort = async (viewId, s, vctx: ViewCtx) => {
      for (let i = 0; i < s.sortSet.length; i++) {
        const colSchema = await nc_getColumnSchema(s.sortSet[i].columnId);

        if (!colSchema) {
          updateMigrationSkipLog(
            vctx.table,
            aTbl_getColumnName(s.sortSet[i].columnId)?.cn,
            undefined,
            'sort config skipped; column not migrated',
            { category: AirtableImportIssueCategory.SORT, view: vctx.view },
          );
          continue;
        }

        const _perfStart = recordPerfStart();
        const created = await guard(
          {
            category: AirtableImportIssueCategory.SORT,
            ...vctx,
            field: colSchema.title,
          },
          () =>
            this.sortsService.sortCreate(context, {
              viewId: viewId,
              sort: {
                fk_column_id: colSchema.id,
                direction: s.sortSet[i].ascending ? 'asc' : 'desc',
                // Airtable sorts selects by option order, not by text.
                ...(colSchema.uidt === UITypes.SingleSelect
                  ? { order_by: SortOrderBy.OPTION_ORDER }
                  : {}),
              },
              req,
            }),
        );
        recordPerfStats(_perfStart, 'dbTableSort.create');
        if (created !== undefined) rtc.sort++;
      }
    };

    const nc_configureFields = async (viewId, _c, tblName, viewType?) => {
      // force hide PK column
      const hiddenColumns = [ncSysFields.id, ncSysFields.hash];
      const c = _c.columnOrder;

      // column order corrections
      // retrieve table schema
      const ncTbl = await nc_getTableSchema(tblName);

      let viewDetails;

      const _perfStart = recordPerfStart();
      if (viewType === 'form') {
        viewDetails = (
          await this.formsService.formViewGet(context, { formViewId: viewId })
        ).columns;
        recordPerfStats(_perfStart, 'dbView.formRead');
      } else if (viewType === 'gallery') {
        viewDetails = (
          await this.galleriesService.galleryViewGet(context, {
            galleryViewId: viewId,
          })
        ).columns;
        recordPerfStats(_perfStart, 'dbView.galleryRead');
      } else {
        viewDetails = await this.viewColumnsService.columnList(context, {
          viewId: viewId,
        });
        recordPerfStats(_perfStart, 'dbView.gridColumnsList');
      }

      // nc-specific columns; default hide.
      for (let j = 0; j < hiddenColumns.length; j++) {
        const ncColumnId = ncTbl.columns.find(
          (x) => x.title === hiddenColumns[j],
        ).id;
        const ncViewColumnId = viewDetails.find(
          (x) => x.fk_column_id === ncColumnId,
        )?.id;
        if (ncViewColumnId === undefined) continue;

        // first two positions held by record id & record hash
        const _perfStart = recordPerfStart();
        await this.viewColumnsService.columnUpdate(context, {
          viewId: viewId,
          columnId: ncViewColumnId,
          internal: true,
          column: {
            show: false,
            order: j + 1 + c.length,
          },
          req,
        });
        recordPerfStats(_perfStart, 'dbViewColumn.update');
      }

      // rest of the columns from airtable- retain order & visibility property
      for (let j = 0; j < c.length; j++) {
        const ncColumnId = await sMap.getNcIdFromAtId(c[j].columnId);
        const ncViewColumnId = await nc_getViewColumnId(
          viewId,
          viewType,
          ncColumnId,
        );
        if (ncViewColumnId === undefined) continue;

        // first two positions held by record id & record hash
        const configData = { show: c[j].visibility, order: j + 1 };
        if (viewType === 'form') {
          if (_c?.metadata?.form?.fieldsByColumnId?.[c[j].columnId]) {
            const x = _c.metadata.form.fieldsByColumnId[c[j].columnId];
            const formData = { ...configData };
            if (x?.title) formData[`label`] = x.title;
            if (x?.required) formData[`required`] = x.required;
            if (x?.description) formData[`description`] = x.description;
            const _perfStart = recordPerfStart();
            await this.formColumnsService.columnUpdate(context, {
              formViewColumnId: ncViewColumnId,
              formViewColumn: formData,
              req,
            });
            recordPerfStats(_perfStart, 'dbView.formColumnUpdate');
          }
        }
        const _perfStart = recordPerfStart();
        await this.viewColumnsService.columnUpdate(context, {
          viewId: viewId,
          columnId: ncViewColumnId,
          column: configData,
          req,
        });
        recordPerfStats(_perfStart, 'dbViewColumn.update');
      }
    };

    ///////////////////////////////////////////////////////////////////////////////
    try {
      logBasic('SDK initialized');

      // clear all tables if debug mode
      if (debugMode) {
        const tables = await this.tablesService.getAccessibleTables(context, {
          baseId: syncDB.baseId,
          sourceId: syncDB.sourceId,
          roles: { ...userRole, owner: true },
          user: { ...req?.user, base_roles: { owner: true } },
        });
        for (const table of tables) {
          await this.tablesService.tableDelete(context, {
            tableId: table.id,
            forceDeleteRelations: true,
            req,
          });
        }
      }

      logDetailed('Base initialization started');

      logDetailed('Base initialized');

      logBasic('Retrieving Airtable schema');
      // read schema file
      const schema = await getAirtableSchema(syncDB);
      const aTblSchema = schema.tableSchemas;
      logDetailed('Base schema extraction completed');

      if (!syncDB.baseId) {
        if (!syncDB.baseName) throw new Error('Base name or id not provided');
        // create empty base
        await nocoCreateProject(syncDB.baseName);
        logDetailed('Base created');
      } else {
        await nocoGetProject(syncDB.baseId);
        syncDB.baseName = ncCreatedProjectSchema?.title;
        syncDB.sourceId =
          syncDB.sourceId || ncCreatedProjectSchema.sources[0].id;
        logDetailed('Getting existing base meta');

        // Fetch existing table names to prevent duplicates
        const existingModels = await Model.list(context, {
          base_id: syncDB.baseId,
          source_id: syncDB.sourceId,
        });

        // Populate unique table names array
        for (const existingModel of existingModels) {
          uniqueTableNameGen(existingModel.table_name);
        }

        // Populate existingTableTitles array
        existingTableTitles.push(...existingModels.map((model) => model.title));
        logDetailed(`Found ${existingTableTitles.length} existing tables`);
      }

      logBasic('Importing Tables...');
      // prepare table schema (source)
      await nocoCreateBaseSchema(aTblSchema);
      logDetailed('Table creation completed');

      if (sharedView) reportSharedViewApproximations(aTblSchema[0].name);

      logDetailed('Configuring Links');
      // add LTAR
      await nocoCreateLinkToAnotherRecord(aTblSchema);
      logDetailed('Migrating LTAR columns completed');

      if (syncDB.options.syncLookup) {
        logDetailed(`Configuring Lookup`);
        // add look-ups
        await nocoCreateLookups(aTblSchema);
        logDetailed('Migrating Lookup columns completed');
      } else {
        reportNotImported(
          aTblSchema,
          ['lookup'],
          AirtableImportIssueCategory.LOOKUP,
          'Import lookup columns',
        );
      }

      if (!syncDB.options.syncRollup) {
        reportNotImported(
          aTblSchema,
          ['rollup', 'count'],
          AirtableImportIssueCategory.ROLLUP,
          'Import rollup columns',
        );
      }

      if (syncDB.options.syncRollup) {
        logDetailed('Configuring Rollup');
        // add roll-ups
        await nocoCreateRollup(aTblSchema);
        logDetailed('Migrating Rollup columns completed');

        if (syncDB.options.syncLookup) {
          logDetailed('Migrating Lookup form Rollup columns');
          // lookups for rollup
          await nocoLookupForRollup();
          logDetailed('Migrating Lookup form Rollup columns completed');
        }
      }
      logDetailed('Configuring Display Value column');
      // configure Display Value
      await nocoSetPrimary(aTblSchema);
      logDetailed('Configuring Display Value column completed');

      /* TODO implement user part
      if (syncDB.options.syncUsers) {
        logBasic('Configuring User(s)');
        // add users
        await nocoAddUsers(schema);
        logDetailed('Adding users completed');
      } */

      // hide-fields
      // await nocoReconfigureFields(aTblSchema);

      logBasic('Syncing views');
      // configure views
      await nocoConfigureGridView(syncDB, aTblSchema);
      await nocoConfigureFormView(syncDB, aTblSchema);
      await nocoConfigureGalleryView(syncDB, aTblSchema);
      logDetailed('Syncing views completed');

      // Airtable record id -> nc row id, filled by the data import.
      const idMap = new Map<string, number>();
      const idCounter: Record<string, number> = {};

      if (syncDB.options.syncData) {
        try {
          const _perfStart = recordPerfStart();
          const ncTblList = { list: [] };
          ncTblList['list'] = await this.tablesService.getAccessibleTables(
            context,
            {
              baseId: ncCreatedProjectSchema.id,
              sourceId: syncDB.sourceId,
              roles: { ...userRole, owner: true },
              user: { ...req?.user, base_roles: { owner: true } },
            },
          );

          const source = await Source.get(context, syncDB.sourceId);

          recordPerfStats(_perfStart, 'base.tableList');

          logBasic('Reading Records...');

          for (let i = 0; i < ncTblList.list.length; i++) {
            // not a migrated table, skip
            if (
              undefined ===
              aTblSchema.find((x) => x.name === ncTblList.list[i].title)
            )
              continue;

            const _perfStart = recordPerfStart();
            const ncTbl: any =
              await this.tablesService.getTableWithAccessibleViews(context, {
                tableId: ncTblList.list[i].id,
                user: { ...syncDB.user, base_roles: { owner: true } },
              });
            recordPerfStats(_perfStart, 'dbTable.read');

            const importStats = await importData(context, {
              baseName: syncDB.baseId,
              table: ncTbl,
              atBase,
              nocoBaseDataProcessing_v2,
              syncDB,
              source,
              services: {
                tableService: this.tablesService,
                bulkDataService: this.bulkDataAliasService,
              },
              fields: null, //Object.values(tblLinkGroup).flat(),
              insertedAssocRef,
              atNcAliasRef,
              ncLinkMappingTable,
              idMap,
              idCounter,
              logBasic,
              logDetailed,
              logWarning,
              req,
            });

            if (source.type === 'pg') {
              const baseModel = await Model.getBaseModelSQL(context, {
                id: ncTblList.list[i].id,
                viewId: null,
                dbDriver: await NcConnectionMgrv2.get(source),
              });
              await baseModel.dbDriver.raw(
                `SELECT setval(pg_get_serial_sequence(?, ?), ?);`,
                [
                  pgRegclassText(
                    baseModel.getTnPath(ncTblList.list[i].table_name),
                  ),
                  'id',
                  baseModel.dbDriver.raw(`(SELECT MAX(id) FROM ??)`, [
                    baseModel.getTnPath(ncTblList.list[i].table_name),
                  ]),
                ],
              );
            }

            rtc.data.records += importStats.importedCount;
            rtc.data.nestedLinks += importStats.nestedLinkCount;

            logDetailed(`Data inserted from ${ncTbl.title}`);
          }
        } catch (error) {
          logBasic(
            sharedView
              ? 'There was an error while migrating data!'
              : 'There was an error while migrating data! Please make sure your API key is correct.',
          );
          logBasic(`Data migration failed: ${error}`);
          recordIssue({
            kind: AirtableImportIssueKind.FAILED,
            category: AirtableImportIssueCategory.DATA,
            reason: `data import failed: ${error?.message ?? error}`,
          });
        }
      }

      await guard({ category: AirtableImportIssueCategory.FILTER }, () =>
        nocoResolveDeferredLinkFilters(syncDB.options.syncData ? idMap : null),
      );

      if (generate_migrationStats) {
        await generateMigrationStats(aTblSchema);
      }
    } catch (e) {
      if (Noco.isEE()) {
        await Audit.insert(
          await generateAuditV1Payload<AirtableImportFailPayload>(
            AuditV1OperationTypes.AIRTABLE_IMPORT_ERROR,
            {
              context,
              details: {
                airtable_sync_id: syncDB.syncId,
                error: e?.message,
              },
              req,
              id: parentAuditId,
            },
          ),
        );
      }

      // delete tables that were created
      for (const table of ncSchema.tables) {
        await this.tablesService.tableDelete(context, {
          tableId: table.id,
          forceDeleteRelations: true,
          req,
        });
      }
      try {
        e.data = { ...(e.data ?? {}), report: buildReport() };
      } catch {
        // a non-extensible error just goes without the report
      }
      if (e.message) {
        this.telemetryService.sendEvent({
          evt_type: 'a:airtable-import:error',
          user_id: syncDB.user.id,
          email: syncDB.user.email,
          data: { error: e.message },
        });
        logger.log(e);
      }
      throw e;
    }

    this.debugLog(`job completed for ${job.id}`);
    return { report: buildReport() };
  }
}

// Names taken so far, per job.
const createUniqueNameGenerators = () => {
  const namesRef = new Map<string, Set<string>>();

  return (defaultName = 'name', context = 'default') => {
    const finalContext = `${context}_${defaultName}}`;
    if (!namesRef.has(finalContext)) namesRef.set(finalContext, new Set());
    const taken = namesRef.get(finalContext);
    return (initName: string = defaultName): string => {
      let name = initName === '_' ? defaultName : initName;
      let c = 0;
      while (taken.has(name.toLowerCase())) {
        name = `${initName}_${++c}`;
      }
      taken.add(name.toLowerCase());
      return name;
    };
  };
};

export interface AirtableSyncConfig {
  syncId: string;
  baseURL: string;
  authToken: string;
  baseName?: string;
  baseId?: string;
  sourceId?: string;
  apiKey: string;
  appId?: string;
  shareId: string;
  user: Partial<UserType>;
  options: {
    syncViews: boolean;
    syncData: boolean;
    syncRollup: boolean;
    syncLookup: boolean;
    syncFormula: boolean;
    syncAttachment: boolean;
  };
}
