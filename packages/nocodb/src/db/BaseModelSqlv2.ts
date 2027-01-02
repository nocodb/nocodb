import { Logger } from '@nestjs/common';
import autoBind from 'auto-bind';
import BigNumber from 'bignumber.js';
import DataLoader from 'dataloader';
import PQueue from 'p-queue';
import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc.js';
import equal from 'fast-deep-equal';
import groupBy from 'lodash/groupBy';
import {
  AppEvents,
  AuditOperationSubTypes,
  AuditV1OperationTypes,
  ClientType,
  CURRENT_USER_TOKEN,
  EventType,
  extractFilterFromXwhere,
  getKanbanStackType,
  getRollupResultUidt,
  isAIPromptCol,
  isAttachment,
  isBtLikeV2Junction,
  isCreatedOrLastModifiedByCol,
  isCreatedOrLastModifiedTimeCol,
  isDeletedCol,
  isFkBelongsToLink,
  isKanbanJunctionLink,
  isLinksOrLTAR,
  isLinkV2,
  isMMOrMMLike,
  isOrderCol,
  isSelfLinkCol,
  isSystemColumn,
  isVirtualCol,
  KanbanStackType,
  LongTextAiMetaProp,
  NC_ERROR_SENTINEL,
  NcApiVersion,
  NcErrorType,
  ncIsNull,
  ncIsNullOrUndefined,
  ncIsObject,
  ncIsUndefined,
  parseHelper,
  parseProp,
  PermissionEntity,
  PermissionKey,
  RelationTypes,
  resolveCurrentUserToken,
  restoreEarlyYear,
  UITypes,
} from 'nocodb-sdk';
import { v4 as uuidv4 } from 'uuid';
import debug from 'debug';
import type { RecordWriteConditionInput } from '~/db/BaseModelSqlv2/record-write-condition';
import type {
  BulkAuditV1OperationTypes,
  DataBulkDeletePayload,
  DataBulkUpdateAllPayload,
  DataBulkUpdatePayload,
  DataDeletePayload,
  DataInsertPayload,
  DataLinkPayload,
  DataUnlinkPayload,
  DataUpdatePayload,
  FilterType,
  HookType,
  NcRequest,
  ParsedFormulaNode,
  UpdatePayload,
} from 'nocodb-sdk';
import type { Knex } from 'knex';
import type CustomKnex from '~/db/CustomKnex';
import type { XKnex } from '~/db/CustomKnex';
import type {
  IBaseModelSqlV2,
  PermanentDeleteOptions,
  TrashAwareFkGroupParent,
} from '~/db/IBaseModelSqlV2';
import type { NestedLinkLastModifiedEntry } from '~/db/BaseModelSqlv2/nested-link-preparator';
import type {
  XcFilter,
  XcFilterWithAlias,
} from '~/db/sql-data-mapper/lib/BaseModel';
import type { NcContext } from '~/interface/config';
import type LookupColumn from '~/models/LookupColumn';
import type { SignAttachmentParams } from '~/models/PresignedUrl';
import type { ResolverObj } from '~/utils';
import type { FormulaColumn, LinkToAnotherRecordColumn } from '~/models';
import type { LinkHookChange } from '~/db/BaseModelSqlv2/add-remove-links';
import { assertLinkSourceWritable } from '~/helpers/linkSourceHelpers';
import { groupKeyOf } from '~/helpers/groupKeyHelpers';
import {
  getLinkValue,
  LTARColsUpdater,
} from '~/db/BaseModelSqlv2/ltar-cols-updater';
import { BaseModelDelete } from '~/db/BaseModelSqlv2/delete';
import { capSearchCountQuery, getSearchFilters } from '~/db/search';
import {
  execPgWithGuard,
  getQueryGuard,
  shouldGuardQuery,
} from '~/db/queryGuard';
import {
  ncIsStringHasValue,
  ncLikeContainsPattern,
  ncLikeEscapeClause,
} from '~/db/field-handler/utils/handlerUtils';
import { AttachmentUrlUploadPreparator } from '~/db/BaseModelSqlv2/attachment-url-upload-preparator';
import { FieldHandler } from '~/db/field-handler';
import { selectObject } from '~/db/BaseModelSqlv2/select-object';
import { relationDataFetcher } from '~/db/BaseModelSqlv2/relation-data-fetcher';
import {
  broadcastNestedLinkRefRows,
  NestedLinkPreparator,
} from '~/db/BaseModelSqlv2/nested-link-preparator';
import { baseModelInsert } from '~/db/BaseModelSqlv2/insert';
import {
  collectLinkAudit,
  collectLinkBroadcast,
} from '~/db/BaseModelSqlv2/link-broadcast-batch';
import {
  mssqlBuildBulkInsertWithCapture,
  mssqlChunkSize,
  mssqlNeedsIdentityInsert,
  mssqlTableHasTriggers,
} from '~/db/BaseModelSqlv2/mssql-insert-sql';
import {
  addOrRemoveLinks,
  captureLinkHooks,
  captureNestedLinkHooks,
  extractCorrespondingLinkColumn,
  isWebhookIgnored,
} from '~/db/BaseModelSqlv2/add-remove-links';
import { groupBy as baseModelGroupBy } from '~/db/BaseModelSqlv2/group-by';
import conditionV2, {
  applyRelatedRls,
  getLinkRelFilters,
} from '~/db/conditionV2';
import { DBQueryClient } from '~/dbQueryClient';
import formulaQueryBuilderv2, {
  checkStoredFormulaError,
} from '~/db/formulav2/formulaQueryBuilderv2';
import { RelationManager } from '~/db/relation-manager';
import sortV2 from '~/db/sortV2';
import { customValidators } from '~/db/util/customValidators';
import { RecordWriteConditionChecker } from '~/db/BaseModelSqlv2/record-write-condition';
import { handleUniqueConstraintError } from '~/helpers/uniqueConstraintErrorHandler';
import { NcError, OptionsNotExistsError } from '~/helpers/catchError';
import { handleConstraintError } from '~/helpers/constraintErrorHandler';
import { readsHiddenTable } from '~/helpers/tableHelpers';
import { untrackedWriteOutcome } from '~/helpers/writeOutcome';
import {
  formatPgDateTime,
  padShortFraction,
} from '~/helpers/dateTimePrecision';
import {
  _wherePk,
  applyPaginate,
  boolSqlLiteral,
  coerceOracleReturnedPk,
  dataWrapper,
  deletedColValue,
  displayValueMapKey,
  extractLinkFieldsByTitle,
  extractSortsObject,
  formatDataForAudit,
  formMappingColumns,
  getAliasedSoftDeleteFilter,
  getAs,
  getBaseModelSqlFromModelId,
  getCompositePkValue,
  getListArgs,
  isDataAuditEnabled as isDataAuditEnabledFn,
  isPrimitiveType,
  linkedRecordColumnIds,
  nanoidv2,
  populatePk,
  shouldCascadeLinkCleanup,
  transformObjectKeys,
  validateFuncOnColumn,
} from '~/helpers/dbHelpers';
import { defaultLimitConfig } from '~/helpers/extractLimitAndOffset';
import {
  DISPLAY_VALUE_LINK_MAX_DEPTH,
  getLinkDisplayOverride,
} from '~/helpers/displayValueCycle';
import { flattenDisplayValue } from '~/helpers/flattenDisplayValue';
import { extractProps } from '~/helpers/extractProps';
import { mapNonFiniteToString } from '~/helpers/formulaNonFinite';
import { isNonFiniteFormulaHandlingEnabled } from '~/db/formulav2/pg-ieee';
import {
  dropAttachmentSignatures,
  needsAttachmentOwnership,
  signableAttachmentFilter,
} from '~/helpers/attachmentHelpers';
import { extractDisplayNameFromEmail } from '~/utils/emailUtils';
import getAst from '~/helpers/getAst';
import { setModelContext } from '~/helpers/modelContext';
import {
  escapeBindingPlaceholders,
  jsonSafeRow,
  rawFromBuilder,
  sanitize,
  unsanitize,
} from '~/helpers/sqlSanitize';
import {
  Agent,
  Audit,
  BaseUser,
  Column,
  FileReference,
  Filter,
  Hook,
  Model,
  PresignedUrl,
  SelectOption,
  Sort,
  Source,
  User,
  View,
  Workflow,
} from '~/models';
import Noco from '~/Noco';
import { HANDLE_WEBHOOK } from '~/services/hook-handler.service';
import {
  extractColsMetaForAudit,
  extractExcludedColumnNames,
  generateAuditV1Payload,
  nocoExecute,
  populateUpdatePayloadDiff,
  processConcurrently,
  remapWithAlias,
  removeBlankPropsAndMask,
} from '~/utils';
import { MetaTable } from '~/utils/globals';
import {
  getDataQueryTimeout,
  ROW_POSITION_TIMEOUT_MS,
} from '~/utils/nc-config';
import { chunkArray } from '~/utils/tsUtils';
import {
  NC_BULK_UPDATE_UNDO_LIMIT,
  QUERY_STRING_FIELD_ID_ON_RESULT,
  QUERY_STRING_LINKS_AS_LTAR,
  UPDATE_BY_PK_CHUNK_SIZE,
} from '~/constants';
import NocoSocket from '~/socket/NocoSocket';
import { tableForBroadcast } from '~/helpers/publicViewSecrets';
import { prepareMetaUpdateQuery } from '~/helpers/metaColumnHelpers';
import { supportsThumbnails } from '~/utils/attachmentUtils';
import { Profiler } from '~/helpers/profiler';
import { StageTimer } from '~/helpers/stageTimer';
import {
  flagFailingRollups,
  isRollupDataError,
  retryLinkedReadOnRollupError,
  shouldRetryFailedRead,
} from '~/db/rollupReadFallback';
import {
  isExternalSourceError,
  isTransientError,
} from '~/helpers/db-error/utils';
import {
  captureForTrace,
  isTraceActive,
  isTraceRecordable,
} from '~/decorators/trace-command.decorator';
import { isReplay } from '~/helpers/replayScope';
import { abuseSignalsActive } from '~/helpers/abuseSignals';
import { reportXssInRecord } from '~/helpers/xssSignals';
import { pickChangedFieldsForUpdatePrev } from '~/utils/dataUtils';

const debugCount = debug('nc:db:query:basemodel:count');

dayjs.extend(utc);

dayjs.extend(timezone);

const logger = new Logger('BaseModelSqlv2');

// Max rows a bulkUpdateAll will snapshot pre-update values for. Bounds the
// heaviest part of the after.bulkUpdate emission — a formatted record per
// matched row, held until the UPDATE lands. Not the whole cost: the PK list
// itself is still held whole (see collectAffectedPks).
const BULK_UPDATE_ALL_PREV_SNAPSHOT_LIMIT = 10000;

const JSON_COLUMN_TYPES = [UITypes.Button];

const ORDER_STEP_INCREMENT = 1;

const MAX_RECURSION_DEPTH = 2;

// Safety ceiling on distinct group values, NOT a page size — groupedList gives
// each discovered value its own cloned subquery, so a high-cardinality group
// column builds an enormous statement. Deliberately decoupled from
// `defaultGroupByLimitConfig.limitGroup`, which is a published client page size
// (appInfo.defaultGroupByLimit) with a floor clamp only.
export const MAX_GROUPING_VALUES = 1000;

// SQLite refuses a compound SELECT past SQLITE_MAX_COMPOUND_SELECT (500) terms,
// and groupedList unions one term per discovered value plus the appended
// `null`. Measured on sqlite3 5.1.7 / SQLite 3.44.2: 500 terms run, 501 fails
// with "too many terms in compound SELECT statement". Above this the request
// would die as a raw SQLITE_ERROR instead of the clean 400 the ceiling exists
// to return, so SQLite gets its own — 499 values + the null term = 500.
export const MAX_GROUPING_VALUES_SQLITE = 499;

const SELECT_REGEX = /^(\(|)select/i;
const INSERT_REGEX = /^(\(|)insert/i;

export interface ExecAndParseOptions {
  skipDateConversion?: boolean;
  skipFormulaNonFiniteConversion?: boolean;
  skipAttachmentConversion?: boolean;
  skipSubstitutingColumnIds?: boolean;
  skipUserConversion?: boolean;
  skipJsonConversion?: boolean;
  raw?: boolean;
  first?: boolean;
  bulkAggregate?: boolean;
  apiVersion?: NcApiVersion;
  // Bypass the public-viewer email redaction in convertUserFormat. Used by
  // write paths that need full emails to flow into webhook hooks; they apply
  // the redaction themselves on the response copy after firing hooks.
  skipPublicRedaction?: boolean;
  // ms; pg only (statement_timeout), ignored on other dialects
  queryTimeout?: number;
}

/** Args stashed on DataLoader instances for relation queries (hm/mm/bt/oo). */
interface RelationLoaderArgs {
  limit?: number;
  offset?: number;
  fieldsSet?: Set<string>;
  fieldSet?: Set<string>;
  // set when the rows feed a Lookup that has link conditions
  lookupColumn?: Column;
}

/** DataLoader with a typed side-channel for query args. */
class DataLoaderWithArgs<K, V> extends DataLoader<K, V> {
  args?: RelationLoaderArgs;
}

/**
 * Fresh Filter instances for a memoized condition tree — conditionV2 normalizes
 * `comparison_op` / `value` in place, so handing out the cached objects would let
 * one query's normalization reach the next.
 */
function cloneFilters(filters: Filter[]): Filter[] {
  return filters.map(
    (filter) =>
      new Filter({
        ...filter,
        ...(filter.children ? { children: cloneFilters(filter.children) } : {}),
      }),
  );
}

// A filtered Lookup's link conditions over `refBaseModel`'s rows
async function lookupLinkFilters(
  refBaseModel: IBaseModelSqlV2,
  lookupColumn?: Column,
): Promise<Filter[] | undefined> {
  if (!lookupColumn) return;
  const filters = await getLinkRelFilters({
    column: lookupColumn,
    table: refBaseModel.model,
    context: refBaseModel.context,
  });
  return filters.length ? filters : undefined;
}

// User ids in a stored User cell value (objects, JSON or comma-separated ids).
function storedUserIds(value: unknown): Set<string> {
  let parsed = value;
  if (typeof parsed === 'string' && /^\s*[{[]/.test(parsed)) {
    try {
      parsed = JSON.parse(parsed);
    } catch {}
  }
  if (typeof parsed === 'string') {
    return new Set(
      parsed
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    );
  }
  return new Set(
    [parsed]
      .flat()
      .map((user) => (user as { id?: string } | null)?.id)
      .filter((id): id is string => !!id),
  );
}

/**
 * Base class for models
 *
 * @class
 * @classdesc Base class for models
 */
class BaseModelSqlv2 implements IBaseModelSqlV2 {
  /** The base database driver (always non-transactional) */
  protected _dbDriver: XKnex;
  /** Optional transaction instance - when set, operations use this instead of _dbDriver */
  protected _activeTransaction?: XKnex;
  protected _viewId: string;
  public get viewId() {
    return this._viewId;
  }
  protected _proto: any;
  /**
   * Serial query queue shared across the entire resolution tree.
   * All DataLoader batch callbacks are wrapped with queue.add() so that
   * actual DB queries execute one at a time, preventing connection pool
   * exhaustion while nocoExecute fires all .load() calls in parallel.
   * Propagated to child BaseModel instances via Model.getBaseModelSQL({ queryQueue }).
   */
  protected _queryQueue: PQueue;
  protected _columns = {};
  protected _softDeleteColumnName: Promise<string | null> | undefined;
  protected _rlsConditions: Promise<Filter[]> | undefined;
  private _trashAwareFkGroupParents = new Map<
    string,
    Promise<TrashAwareFkGroupParent | null>
  >();
  // lookup column id -> its resolved target; read by every execAndParse pass
  protected _nestedColumns = new Map<string, Promise<Column | any>>();
  // set when columns are edited under this instance: its loaded columns may be stale
  protected _columnsChanged = false;
  protected source: Source;
  public model: Model;
  public context: NcContext;
  public schema?: string;
  public formulaDryRunFailed?: boolean;
  protected logger = new Logger('BaseModelSqlv2');

  public static config: any = defaultLimitConfig;

  /**
   * Returns the active database driver for operations.
   * If a transaction is active, returns the transaction; otherwise returns the base driver.
   * This ensures all operations within a transaction use the same transaction context.
   */
  public get dbDriver() {
    return this._activeTransaction || this._dbDriver;
  }

  private _nonPublicClone?: BaseModelSqlv2;

  /**
   * The same model compiling SQL as for a signed-in user: formulas over user
   * fields keep emails, and reads skip public redaction. For stored view
   * conditions and hook reads on a public request, never for a response.
   */
  public getNonPublicClone(): this {
    if (!this.context?.is_public) return this;
    if (!this._nonPublicClone) {
      this._nonPublicClone = new (this.constructor as typeof BaseModelSqlv2)({
        dbDriver: this._dbDriver,
        model: this.model,
        viewId: this.viewId,
        context: { ...this.context, is_public: false },
        schema: this.schema,
        queryQueue: this._queryQueue,
      });
    }
    this._nonPublicClone._activeTransaction = this._activeTransaction;
    return this._nonPublicClone as this;
  }

  /**
   * Creates a new BaseModelSqlv2 instance that uses the base database driver
   * instead of any active transaction. This is useful for operations that need
   * to run outside of the current transaction context, such as broadcasting
   * link updates to avoid transaction conflicts.
   *
   * @returns A new BaseModelSqlv2 instance with non-transactional database access
   */
  public getNonTransactionalClone() {
    return new BaseModelSqlv2({
      dbDriver: this._dbDriver,
      model: this.model,
      viewId: this.viewId,
      context: this.context,
      schema: this.schema,
      queryQueue: this._queryQueue,
    });
  }

  /**
   * Returns the base (non-transactional) database driver.
   * This is always the original database connection, regardless of transaction state.
   */
  public get knex() {
    return this._dbDriver;
  }

  /**
   * Shared serial query queue (see `_queryQueue`). Exposed so out-of-band
   * relation resolvers can route their batched fetches through the same
   * pool-safety mechanism nocoExecute uses.
   */
  public get queryQueue(): PQueue {
    return this._queryQueue;
  }

  constructor({
    dbDriver,
    model,
    viewId,
    context,
    schema,
    transaction,
    queryQueue,
  }: {
    [key: string]: any;
    model: Model;
    schema?: string;
  }) {
    this._dbDriver = dbDriver;
    this._activeTransaction = transaction;
    this.model = model;
    this._viewId = viewId;
    this.context = context;
    this.schema = schema;
    // Reuse parent's queue if provided (nested resolution), otherwise create
    // a new one. Concurrency defaults to 1 (serial) to prevent pool exhaustion.
    this._queryQueue =
      queryQueue ??
      new PQueue({
        concurrency: +(process.env.NC_DB_QUERY_QUEUE_CONCURRENCY || 1),
      });
    autoBind(this);
  }

  public async readByPk(
    id?: any,
    validateFormula = false,
    query: any = {},
    {
      ignoreView = false,
      getHiddenColumn = false,
      throwErrorIfInvalidParams = false,
      extractOnlyPrimaries = false,
      apiVersion,
      extractOrderColumn = false,
      ignoreRls = false,
      fk_display_value_column_id,
      skipPublicRedaction = false,
      applyViewFilters = false,
    }: {
      ignoreView?: boolean;
      getHiddenColumn?: boolean;
      throwErrorIfInvalidParams?: boolean;
      extractOnlyPrimaries?: boolean;
      apiVersion?: NcApiVersion;
      extractOrderColumn?: boolean;
      ignoreRls?: boolean;
      fk_display_value_column_id?: string | null;
      skipPublicRedaction?: boolean;
      // Also apply the view's row filters, so the record is only returned when
      // visible in the view. Opt-in: the public shared-view checks rely on it as
      // the anonymous caller's access boundary.
      applyViewFilters?: boolean;
    } = {},
  ): Promise<any> {
    const qb = this.dbDriver(this.tnPath);
    const { ast, dependencyFields, parsedQuery } = await getAst(this.context, {
      query,
      model: this.model,
      view: ignoreView
        ? null
        : this.viewId && (await View.get(this.context, this.viewId)),
      getHiddenColumn,
      throwErrorIfInvalidParams,
      extractOnlyPrimaries,
      extractOrderColumn,
      apiVersion,
      fk_display_value_column_id,
      skipSubstitutingColumnIds:
        this.context.api_version === NcApiVersion.V3 &&
        query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
    });

    const linksAsLtar =
      apiVersion === NcApiVersion.V3 &&
      query?.[QUERY_STRING_LINKS_AS_LTAR] === 'true';

    await this.selectObject({
      ...(dependencyFields ?? {}),
      qb,
      validateFormula,
      linksAsLtar,
    });

    qb.where(_wherePk(this.model.primaryKeys, id));

    // Apply RLS conditions to readByPk
    const rlsConditionsReadByPk = ignoreRls
      ? []
      : await this.getRlsConditions();
    if (rlsConditionsReadByPk.length) {
      await conditionV2(
        this,
        [new Filter({ children: rlsConditionsReadByPk, is_group: true })],
        qb,
      );
    }

    // Mirrors list()/count(): a record filtered out of the view is not visible.
    if (applyViewFilters && !ignoreView && this.viewId) {
      await conditionV2(
        this,
        [
          new Filter({
            children:
              (await Filter.rootFilterList(this.context, {
                viewId: this.viewId,
              })) || [],
            is_group: true,
          }),
        ],
        qb,
      );
    }

    // Exclude soft-deleted records
    const softDeleteFilterReadByPk = await this.getSoftDeleteFilter();
    if (softDeleteFilterReadByPk) {
      qb.where(softDeleteFilterReadByPk);
    }

    let data;

    try {
      data = await this.execAndParse(qb, null, {
        first: true,
        apiVersion,
        skipSubstitutingColumnIds:
          this.context.api_version === NcApiVersion.V3 &&
          query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
        skipPublicRedaction,
      });
    } catch (e) {
      const skipFormulaRetry = isTransientError(e) || isExternalSourceError(e);

      if (
        skipFormulaRetry ||
        validateFormula ||
        !(await shouldRetryFailedRead(this, await this.model.getColumns(), e))
      )
        throw e;
      logger.log(e);
      return this.readByPk(id, true, query, {
        apiVersion,
        skipPublicRedaction,
        // Must be re-forwarded: it is the caller's row-visibility boundary, so
        // dropping it here would make the retry fail open.
        applyViewFilters,
      });
    }

    if (data) {
      const proto = await this.getProto({ linksAsLtar });
      data.__proto__ = proto;
    }

    return data
      ? await nocoExecute(ast, data as ResolverObj, {}, parsedQuery)
      : null;
  }

  public async readByPkFromModel(
    model = this.model,
    viewId?: string,
    extractDisplayValueData?: boolean,
    ...rest: Parameters<BaseModelSqlv2['readByPk']>
  ): Promise<any> {
    let context = this.context;
    let data;
    if (this.model.id === model.id) {
      data = await this.readByPk(...rest);
    } else {
      context = { ...this.context, base_id: model.base_id };
      const baseModel = await Model.getBaseModelSQL(context, {
        model,
        viewId: viewId,
        dbDriver: this.dbDriver,
        queryQueue: this._queryQueue,
      });

      data = await baseModel.readByPk(...rest);
    }

    // load columns if not loaded already
    await model.getCachedColumns();

    if (extractDisplayValueData) {
      return data ? await flattenDisplayValue(data, model.displayValue) : '';
    }

    return data;
  }

  public async readOnlyPrimariesByPkFromModel(
    props: {
      model: Model;
      id: any;
      extractDisplayValueData?: boolean;
      // When set, the returned display value is taken from this column
      // (the LTAR's custom display value override) and this column is
      // requested in the underlying getAst so it's present in the record.
      displayColumn?: Column;
    }[],
  ): Promise<any[]> {
    if (!props.length) return [];

    // Small inputs (1-2 items): direct readByPk is cheaper than chunkList setup
    if (props.length <= 2) {
      const results: any[] = [];
      for (const {
        model,
        id,
        extractDisplayValueData = true,
        displayColumn,
      } of props) {
        const data = await this.readByPkFromModel(
          model,
          undefined,
          false, // don't let readByPkFromModel extract PV — we pick the field ourselves below
          id,
          false,
          {},
          {
            ignoreView: true,
            getHiddenColumn: true,
            extractOnlyPrimaries: true,
            fk_display_value_column_id: displayColumn?.id,
          },
        );
        if (extractDisplayValueData) {
          results.push(
            data
              ? await flattenDisplayValue(
                  data,
                  model.displayValue,
                  displayColumn,
                )
              : '',
          );
        } else {
          results.push(data);
        }
      }
      return results;
    }

    // Bulk: group by model and batch-fetch via chunkList (1 SQL query per chunk).
    // Group key is model.id + displayColumn.id so each group has a single AST.
    const modelGroups = new Map<
      string,
      { model: Model; pks: Set<string>; displayColumn?: Column }
    >();

    for (const { model, id, displayColumn } of props) {
      const key = `${model.id}::${displayColumn?.id ?? ''}`;
      let group = modelGroups.get(key);
      if (!group) {
        group = { model, pks: new Set(), displayColumn };
        modelGroups.set(key, group);
      }
      group.pks.add(String(id));
    }

    // Fetch all records per (model, displayColumn) using chunkList
    const recordsByKey = new Map<string, Map<string, any>>();

    for (const [key, { model, pks, displayColumn }] of modelGroups) {
      const context = { ...this.context, base_id: model.base_id };
      const baseModel =
        this.model.id === model.id
          ? this
          : await Model.getBaseModelSQL(context, {
              model,
              dbDriver: this.dbDriver,
              queryQueue: this._queryQueue,
            });

      const records = await baseModel.chunkList({
        pks: [...pks],
        extractOnlyPrimaries: true,
        fk_display_value_column_id: displayColumn?.id,
      });

      await model.getCachedColumns();

      const pkMap = new Map<string, any>();
      for (const record of records) {
        const pk = baseModel.extractPksValues(record, true);
        pkMap.set(String(pk), record);
      }
      recordsByKey.set(key, pkMap);
    }

    // Reassemble results in original order
    return Promise.all(
      props.map(
        async ({
          model,
          id,
          extractDisplayValueData = true,
          displayColumn,
        }) => {
          const key = `${model.id}::${displayColumn?.id ?? ''}`;
          const record = recordsByKey.get(key)?.get(String(id));
          if (extractDisplayValueData) {
            return record
              ? await flattenDisplayValue(
                  record,
                  model.displayValue,
                  displayColumn,
                )
              : '';
          }
          return record ?? null;
        },
      ),
    );
  }

  public async fetchDisplayValueMap(
    props: { model: Model; id: any; displayColumn?: Column }[],
  ): Promise<Map<string, any>> {
    const dvMap = new Map<string, any>();
    if (!props.length) return dvMap;
    const values = await this.readOnlyPrimariesByPkFromModel(props);
    for (let i = 0; i < props.length; i++) {
      dvMap.set(displayValueMapKey(props[i]), values[i]);
    }
    return dvMap;
  }

  // Hook for resolving a per-LTAR display value override Column for the ref
  // side. No override is applied here; subclasses may override.
  protected async resolveLtarDisplayCol(
    _columnId: string | undefined,
    _refModel: Model,
  ): Promise<Column | undefined> {
    return undefined;
  }

  // Hook for resolving the paired (reverse) LTAR's display value override
  // Column against the source `model`. No override is applied here.
  protected async resolveReverseLtarDisplayCol(
    _columnId: string | undefined,
    _model: Model,
    _refModel: Model,
  ): Promise<Column | undefined> {
    return undefined;
  }

  // Hook for resolving the LTAR's display value override Column against
  // `model` (own direction or paired). No override is applied here.
  public async getLtarDisplayColumnOverride(
    _ltarColumn: Column,
    _model: Model,
  ): Promise<Column | undefined> {
    return undefined;
  }

  // Batch hook for resolving LTAR display value overrides per unique columnId.
  // `hasAny: false` is the fast-out gate that lets callers skip threading
  // `displayColumn` through `fetchDisplayValueMap`/`displayValueMapKey`.
  protected async resolveLtarOverrideColsForBatch(
    _auditObjs: Array<{
      columnId?: string;
      model: Model;
      refModel?: Model;
    }>,
  ): Promise<{
    refByColId: Map<string, Column | undefined>;
    sourceByColId: Map<string, Column | undefined>;
    hasAny: boolean;
  }> {
    return {
      refByColId: new Map(),
      sourceByColId: new Map(),
      hasAny: false,
    };
  }

  public async exist(id?: any): Promise<any> {
    const qb = this.dbDriver(this.tnPath);
    await this.model.getColumns();
    const pks = this.model.primaryKeys;

    if (!pks.length) return false;

    qb.select(pks[0].column_name);

    if ((id + '').split('___').length != pks?.length) {
      return false;
    }
    qb.where(_wherePk(pks, id)).first();

    // Apply RLS conditions to exist check
    const rlsConditionsExist = await this.getRlsConditions();
    if (rlsConditionsExist.length) {
      await conditionV2(
        this,
        [new Filter({ children: rlsConditionsExist, is_group: true })],
        qb,
      );
    }

    // Exclude soft-deleted records
    const softDeleteFilterExist = await this.getSoftDeleteFilter();
    if (softDeleteFilterExist) {
      qb.where(softDeleteFilterExist);
    }

    return !!(await this.execAndParse(qb, null, { raw: true, first: true }));
  }

  // todo: add support for sortArrJson
  public async findOne(
    args: {
      where?: string;
      filterArr?: Filter[];
      sort?: string | string[];
    } = {},
    validateFormula = false,
  ): Promise<any> {
    const columns = await this.model.getColumns();
    const { where, ...rest } = this._getListArgs(args);
    const qb = this.dbDriver(this.tnPath);
    await this.selectObject({ ...args, qb, validateFormula, columns });

    const aliasColObjMap = await this.model.getAliasColObjMap(columns);
    const sorts = extractSortsObject(this.context, rest?.sort, aliasColObjMap);
    const { filters: filterObj } = extractFilterFromXwhere(
      this.context,
      where,
      aliasColObjMap,
    );

    // Resolve RLS conditions for findOne
    const rlsConditionsFindOne = await this.getRlsConditions();
    const rlsFilterGroupFindOne = rlsConditionsFindOne.length
      ? [new Filter({ children: rlsConditionsFindOne, is_group: true })]
      : [];

    await conditionV2(
      this,
      [
        ...rlsFilterGroupFindOne,
        new Filter({
          children: args.filterArr || [],
          is_group: true,
          logical_op: 'and',
        }),
        new Filter({
          children: filterObj,
          is_group: true,
          logical_op: 'and',
        }),
      ],
      qb,
    );

    // Exclude soft-deleted records
    const softDeleteFilterFindOne = await this.getSoftDeleteFilter();
    if (softDeleteFilterFindOne) {
      qb.where(softDeleteFilterFindOne);
    }

    const orderColumn = columns.find((c) => isOrderCol(c));

    if (Array.isArray(sorts) && sorts?.length) {
      await sortV2(this, sorts, qb);
    } else if (orderColumn) {
      qb.orderBy(orderColumn.column_name);
    } else if (this.model.primaryKey) {
      // sort by primary key if not autogenerated string
      // if autogenerated string sort by created_at column if present
      qb.orderBy(this.model.primaryKey.column_name);
    }

    let data;

    try {
      data = await this.execAndParse(qb, null, { first: true });
    } catch (e) {
      const skipFormulaRetry = isTransientError(e) || isExternalSourceError(e);

      if (
        skipFormulaRetry ||
        validateFormula ||
        !(await shouldRetryFailedRead(this, columns, e))
      )
        throw e;
      logger.log(e);
      return this.findOne(args, true);
    }

    if (data) {
      data.__proto__ = await this.getProto();
    }
    return data;
  }

  public async list(
    args: {
      where?: string;
      limit?;
      offset?;
      filterArr?: Filter[];
      sortArr?: Sort[];
      sort?: string | string[];
      fieldsSet?: Set<string>;
      limitOverride?: number;
      pks?: string;
      customConditions?: Filter[];
      apiVersion?: NcApiVersion;
      linksAsLtar?: boolean | string;
      search?: string;
    } = {},
    options: {
      ignoreViewFilterAndSort?: boolean;
      ignorePagination?: boolean;
      validateFormula?: boolean;
      throwErrorIfInvalidParams?: boolean;
      limitOverride?: number;
      skipSubstitutingColumnIds?: boolean;
      skipSortBasedOnOrderCol?: boolean;
      ignoreRls?: boolean;
      deletedOnly?: boolean;
    } = {},
  ): Promise<any> {
    const {
      ignoreViewFilterAndSort = false,
      ignorePagination = false,
      validateFormula = false,
      throwErrorIfInvalidParams = false,
      limitOverride,
      skipSortBasedOnOrderCol = false,
      ignoreRls: ignoreRlsOpt = false,
      deletedOnly = false,
    } = options;

    const columns = await this.model.getColumns();

    const { where, fields, ...rest } = this._getListArgs(args);

    const qb = this.dbDriver(this.tnPath);

    const linksAsLtar =
      args.linksAsLtar === true || args.linksAsLtar === 'true';

    await this.selectObject({
      qb,
      fieldsSet: args.fieldsSet,
      viewId: this.viewId,
      validateFormula,
      columns,
      linksAsLtar,
    });
    if (+rest?.shuffle) {
      await this.shuffle({ qb });
    }

    const aliasColObjMap = await this.model.getAliasColObjMap(columns);
    let sorts = extractSortsObject(
      this.context,
      rest?.sort,
      aliasColObjMap,
      throwErrorIfInvalidParams,
      args?.apiVersion,
    );
    const { filters: filterObj } = extractFilterFromXwhere(
      this.context,
      where,
      aliasColObjMap,
      throwErrorIfInvalidParams,
    );
    const searchFilters = await getSearchFilters(this, args);
    // Resolve RLS (Row-Level Security) conditions
    const rlsConditions = ignoreRlsOpt ? [] : await this.getRlsConditions();
    const rlsFilterGroup = rlsConditions.length
      ? [new Filter({ children: rlsConditions, is_group: true })]
      : [];

    // Soft-delete filter: exclude deleted records normally, or select ONLY deleted for trash listing
    if (deletedOnly) {
      const deletedCol = this.model.columns.find((c) => isDeletedCol(c));
      if (deletedCol) {
        qb.where(deletedCol.column_name, deletedColValue(this, true));
      } else {
        // No soft-delete column — no trashed records can exist, return nothing
        qb.whereRaw('1 = 0');
      }
    } else {
      const softDeleteFilterList = await this.getSoftDeleteFilter();
      if (softDeleteFilterList) {
        qb.where(softDeleteFilterList);
      }
    }

    // todo: replace with view id
    if (!ignoreViewFilterAndSort && this.viewId) {
      await conditionV2(
        this,
        [
          // RLS filters — always first, always applied
          ...rlsFilterGroup,
          ...(args.customConditions
            ? [
                new Filter({
                  children: args.customConditions,
                  is_group: true,
                }),
              ]
            : []),
          new Filter({
            children:
              (await Filter.rootFilterList(this.context, {
                viewId: this.viewId,
              })) || [],
            is_group: true,
          }),
          new Filter({
            children: args.filterArr || [],
            is_group: true,
            logical_op: 'and',
          }),
          new Filter({
            children: filterObj,
            is_group: true,
            logical_op: 'and',
          }),
          ...searchFilters,
        ],
        qb,
        undefined,
        throwErrorIfInvalidParams,
      );

      if (!sorts)
        sorts = args.sortArr?.length
          ? args.sortArr
          : await Sort.list(this.context, { viewId: this.viewId });

      await sortV2(this, sorts, qb, undefined, throwErrorIfInvalidParams);
    } else {
      await conditionV2(
        this,
        [
          // RLS filters — always first, always applied
          ...rlsFilterGroup,
          ...(args.customConditions
            ? [
                new Filter({
                  children: args.customConditions,
                  is_group: true,
                }),
              ]
            : []),
          new Filter({
            children: args.filterArr || [],
            is_group: true,
            logical_op: 'and',
          }),
          new Filter({
            children: filterObj,
            is_group: true,
            logical_op: 'and',
          }),
          ...searchFilters,
        ],
        qb,
        undefined,
        throwErrorIfInvalidParams,
      );

      if (!sorts) sorts = args.sortArr;

      await sortV2(this, sorts, qb, undefined, throwErrorIfInvalidParams);
    }

    // skip sorting based on order column if specified in options
    if (!skipSortBasedOnOrderCol) {
      const orderColumn = columns.find((c) => isOrderCol(c));

      // sort by order column if present
      if (orderColumn) {
        qb.orderBy(orderColumn.column_name);
      }
    }

    // Ensure stable ordering:
    // - Use auto-increment PK if available
    // - Otherwise, fall back to the primary key column(s)
    // - Otherwise, fall back to system CreatedTime
    // Without a tie-breaker, paginated reads sorted by a non-unique column
    // can duplicate or skip rows at page boundaries (see issue #13931).
    if (this.model.primaryKey && this.model.primaryKey.ai) {
      qb.orderBy(this.model.primaryKey.column_name);
    } else if (this.model.primaryKeys?.length) {
      for (const pk of this.model.primaryKeys) qb.orderBy(pk.column_name);
    } else {
      const createdCol = this.model.columns.find(
        (c) => c.uidt === UITypes.CreatedTime && c.system,
      );
      if (createdCol) {
        qb.orderBy(createdCol.column_name);
      } else if (this.isMssql) {
        if (this.model.primaryKeys?.length) {
          for (const pk of this.model.primaryKeys) {
            qb.orderBy(pk.column_name);
          }
        } else {
          qb.orderByRaw('(SELECT NULL)');
        }
      }
    }

    if (rest.pks) {
      const pks = rest.pks.split(',');
      qb.where((innerQb) => {
        pks.forEach((pk) => {
          innerQb.orWhere(_wherePk(this.model.primaryKeys, pk));
        });
        return innerQb;
      });
    }

    // if limitOverride is provided, use it as limit for the query (for internal usage eg. calendar, export)
    // NOTE: an explicit `limitOverride: 0` is treated the same as "not provided"
    // here (falls through to the default page size) — every current caller
    // passes a positive length (chunk/batch sizes), so this hasn't mattered,
    // but it's pinned by a test in interface-data-viz.test.ts
    // (tableGanttDataList's `limit=0` case) that depends on this behavior.
    if (!ignorePagination) {
      if (!limitOverride) {
        applyPaginate(qb, rest);
      } else {
        applyPaginate(qb, { ...rest, limit: limitOverride });
      }
    }
    const proto = await this.getProto({ linksAsLtar });

    let data;
    try {
      data = await this.execAndParse(qb, undefined, {
        apiVersion: args.apiVersion ?? this.context.api_version,
        skipSubstitutingColumnIds: options.skipSubstitutingColumnIds,
      });
    } catch (e) {
      const skipFormulaRetry = isTransientError(e) || isExternalSourceError(e);

      if (
        skipFormulaRetry ||
        validateFormula ||
        !(await shouldRetryFailedRead(this, columns, e))
      )
        throw e;
      logger.log(e);
      return this.list(args, { ...options, validateFormula: true });
    }

    return data?.map((d) => {
      d.__proto__ = proto;
      return d;
    });
  }

  public async count(
    args: {
      where?: string;
      limit?;
      filterArr?: Filter[];
      customConditions?: Filter[];
      search?: string;
    } = {},
    ignoreViewFilterAndSort = false,
    throwErrorIfInvalidParams = false,
  ): Promise<any> {
    try {
      return await this.countRecords(
        args,
        ignoreViewFilterAndSort,
        throwErrorIfInvalidParams,
      );
    } catch (e) {
      // a filter on a formula rollup that fails on the data matches no rows
      // once flagged; anything else rethrows before an await, or a parallel
      // list() rejection would be reported instead
      if (
        !isRollupDataError(e) ||
        !(await flagFailingRollups(this, await this.model.getColumns(), e))
      )
        throw e;
      return await this.countRecords(
        args,
        ignoreViewFilterAndSort,
        throwErrorIfInvalidParams,
      );
    }
  }

  private async countRecords(
    args: {
      where?: string;
      limit?;
      filterArr?: Filter[];
      customConditions?: Filter[];
    },
    ignoreViewFilterAndSort: boolean,
    throwErrorIfInvalidParams: boolean,
  ): Promise<number | string | undefined> {
    const columns = await this.model.getColumns();
    const { where } = this._getListArgs(args);

    const qb = this.dbDriver(this.tnPath);

    // qb.xwhere(where, await this.model.getAliasColMapping());
    const aliasColObjMap = await this.model.getAliasColObjMap(columns);
    const { filters: filterObj } = extractFilterFromXwhere(
      this.context,
      where,
      aliasColObjMap,
      throwErrorIfInvalidParams,
    );

    const searchFilters = await getSearchFilters(this, args);

    // Resolve RLS conditions for count
    const rlsConditionsCount = await this.getRlsConditions();
    const rlsFilterGroupCount = rlsConditionsCount.length
      ? [new Filter({ children: rlsConditionsCount, is_group: true })]
      : [];

    // Exclude soft-deleted records
    const softDeleteFilterCount = await this.getSoftDeleteFilter();
    if (softDeleteFilterCount) {
      qb.where(softDeleteFilterCount);
    }

    if (!ignoreViewFilterAndSort && this.viewId) {
      await conditionV2(
        this,
        [
          ...rlsFilterGroupCount,
          ...(args.customConditions
            ? [
                new Filter({
                  children: args.customConditions,
                  is_group: true,
                }),
              ]
            : []),
          new Filter({
            children:
              (await Filter.rootFilterList(this.context, {
                viewId: this.viewId,
              })) || [],
            is_group: true,
          }),
          new Filter({
            children: args.filterArr || [],
            is_group: true,
            logical_op: 'and',
          }),
          new Filter({
            children: filterObj,
            is_group: true,
            logical_op: 'and',
          }),
          ...searchFilters,
        ],
        qb,
        undefined,
        throwErrorIfInvalidParams,
      );
    } else {
      await conditionV2(
        this,
        [
          ...rlsFilterGroupCount,
          ...(args.customConditions
            ? [
                new Filter({
                  children: args.customConditions,
                  is_group: true,
                }),
              ]
            : []),
          new Filter({
            children: args.filterArr || [],
            is_group: true,
            logical_op: 'and',
          }),
          new Filter({
            children: filterObj,
            is_group: true,
            logical_op: 'and',
          }),
          ...searchFilters,
        ],
        qb,
        undefined,
        throwErrorIfInvalidParams,
      );
    }

    const countQb = searchFilters.length
      ? capSearchCountQuery(
          this.dbDriver,
          qb,
          sanitize(this.model.primaryKey?.column_name),
        )
      : qb
          .count(sanitize(this.model.primaryKey?.column_name) || '*', {
            as: 'count',
          })
          .first();
    debugCount(countQb.toQuery());
    return (
      await this.execAndParse(countQb, null, {
        raw: true,
        first: true,
        queryTimeout: getDataQueryTimeout(),
      })
    )?.count;
  }

  /**
   * 0-based index of the row `pk` in this view's list order (view filters,
   * sorts, order column and pk tie-break, as `list()` applies them), or null
   * when the row is not in the view or the dialect can't number rows.
   */
  async rowPosition(args: {
    pk: unknown;
    where?: string;
    filterArr?: Filter[];
    sortArr?: Sort[];
    sort?: string | string[];
  }): Promise<number | null> {
    if (!(this.isPg || this.isSqlite || this.isMySQL)) return null;

    const columns = await this.model.getColumns();
    if (!this.model.primaryKeys?.length) return null;
    const { where, ...rest } = this._getListArgs(args);
    const aliasColObjMap = await this.model.getAliasColObjMap(columns);

    const qb = this.dbDriver(this.tnPath);

    const softDeleteFilter = await this.getSoftDeleteFilter();
    if (softDeleteFilter) qb.where(softDeleteFilter);

    const { filters: filterObj } = extractFilterFromXwhere(
      this.context,
      where,
      aliasColObjMap,
    );
    const rlsConditions = await this.getRlsConditions();
    await conditionV2(
      this,
      [
        ...(rlsConditions.length
          ? [new Filter({ children: rlsConditions, is_group: true })]
          : []),
        ...(this.viewId
          ? [
              new Filter({
                children:
                  (await Filter.rootFilterList(this.context, {
                    viewId: this.viewId,
                  })) || [],
                is_group: true,
              }),
            ]
          : []),
        new Filter({
          children: args.filterArr || [],
          is_group: true,
          logical_op: 'and',
        }),
        new Filter({ children: filterObj, is_group: true, logical_op: 'and' }),
      ],
      qb,
    );

    let sorts = extractSortsObject(this.context, rest?.sort, aliasColObjMap);
    if (!sorts)
      sorts = args.sortArr?.length
        ? args.sortArr
        : this.viewId
        ? await Sort.list(this.context, { viewId: this.viewId })
        : [];

    // Same ORDER BY as list(), rendered on a placeholder table and moved into the window
    const sortQb = this.dbDriver('dummy_table');
    await sortV2(this, sorts, sortQb);
    const orderColumn = columns.find((c) => isOrderCol(c));
    if (orderColumn) sortQb.orderBy(orderColumn.column_name);
    if (this.model.primaryKey?.ai) {
      sortQb.orderBy(this.model.primaryKey.column_name);
    } else {
      for (const pk of this.model.primaryKeys) sortQb.orderBy(pk.column_name);
    }
    const sortPrefix = this.dbDriver('dummy_table').toQuery();
    const sortSql = sortQb.toQuery();
    // A sort that adds anything besides ORDER BY (e.g. a join) can't be moved
    if (!sortSql.startsWith(`${sortPrefix} order by `)) return null;
    const orderBySql = sortSql.slice(sortPrefix.length + 1);

    qb.select(this.model.primaryKeys.map((pk) => pk.column_name));
    qb.select(
      this.dbDriver.raw(
        `ROW_NUMBER() OVER (${escapeBindingPlaceholders(
          orderBySql,
        )}) AS __nc_pos`,
      ),
    );

    const posQb = this.dbDriver
      .from(qb.as('__nc_pos_qb'))
      .select('__nc_pos')
      .where(_wherePk(this.model.primaryKeys, args.pk))
      .first();

    const dataTimeout = getDataQueryTimeout();
    const timeout =
      dataTimeout > 0
        ? Math.min(dataTimeout, ROW_POSITION_TIMEOUT_MS)
        : ROW_POSITION_TIMEOUT_MS;

    let row: { __nc_pos?: number | string } | undefined;
    try {
      if (this.isMySQL && !this.dbDriver.isExternal) {
        // The hint only applies to a top-level SELECT, so skip execAndGetRows' derived-table wrap
        posQb.hintComment(`MAX_EXECUTION_TIME(${timeout})`);
        this.knex.applyCte(posQb);
        const [rows] = await this.dbDriver.raw(
          this.sanitizeQuery(posQb.toQuery()),
        );
        row = rows?.[0];
      } else {
        // statement_timeout on internal pg; external sources keep the executor's own limit
        row = await this.execAndParse(posQb, null, {
          raw: true,
          first: true,
          queryTimeout: timeout,
        });
      }
    } catch (e) {
      if (
        (this.isPg && e?.code === '57014') ||
        (this.isMySQL && e?.code === 'ER_QUERY_TIMEOUT')
      ) {
        logger.warn(`rowPosition gave up after ${timeout}ms`);
        return null;
      }
      // MySQL before 8.0 has no window functions: OVER is a syntax error there
      if (!this.isMySQL || e?.code !== 'ER_PARSE_ERROR') throw e;
      logger.warn(`rowPosition unavailable: ${e?.message}`);
      return null;
    }

    return row?.__nc_pos != null ? Number(row.__nc_pos) - 1 : null;
  }

  async groupByAndAggregate(
    aggregateColumnName: string,
    aggregateFn: string,
    args: {
      where?: string;
      limit?;
      offset?;
      sortBy?: {
        column_name: string;
        direction: 'asc' | 'desc';
      };
      groupByColumnName?: string;
    },
  ) {
    const columns = await this.model.getColumns();

    const { where, ...rest } = this._getListArgs(args);

    const qb = this.dbDriver(this.tnPath);
    const aggregateStatement = `${aggregateColumnName} as ${aggregateFn}__${aggregateColumnName}`;

    if (typeof qb[aggregateFn] === 'function') {
      qb[aggregateFn](aggregateStatement);
    } else {
      throw new Error(`Unsupported aggregate function: ${aggregateFn}`);
    }

    qb.select(args.groupByColumnName);

    if (+rest?.shuffle) {
      await this.shuffle({ qb });
    }

    const aliasColObjMap = await this.model.getAliasColObjMap(columns);

    const { filters: filterObj } = extractFilterFromXwhere(
      this.context,
      where,
      aliasColObjMap,
    );
    // Resolve RLS conditions for groupByAndAggregate
    const rlsConditionsGBA = await this.getRlsConditions();
    const rlsFilterGroupGBA = rlsConditionsGBA.length
      ? [new Filter({ children: rlsConditionsGBA, is_group: true })]
      : [];

    await conditionV2(
      this,
      [
        ...rlsFilterGroupGBA,
        new Filter({
          children: filterObj,
          is_group: true,
          logical_op: 'and',
        }),
      ],
      qb,
    );

    // Exclude soft-deleted records
    const softDeleteFilterGBA = await this.getSoftDeleteFilter();
    if (softDeleteFilterGBA) {
      qb.where(softDeleteFilterGBA);
    }

    if (args?.groupByColumnName) {
      qb.groupBy(args?.groupByColumnName);
    }
    if (args?.sortBy?.column_name) {
      qb.orderBy(args.sortBy.column_name, args.sortBy.direction);
    }
    applyPaginate(qb, rest);
    return await this.execAndParse(qb);
  }

  async groupBy(args: {
    where?: string;
    column_name: string;
    subGroupColumnName?: string;
    limit?;
    offset?;
    sort?: string | string[];
    filterArr?: Filter[];
    sortArr?: Sort[];
    minCount?: number; // Minimum count for groups (e.g., 2 to get only duplicates)
  }) {
    // The client filters get their own group: a top-level 'or' filter would
    // otherwise OR past the RLS group.
    const rlsConditionsGB = await this.getRlsConditions();
    if (rlsConditionsGB.length) {
      args = {
        ...args,
        filterArr: [
          new Filter({ children: rlsConditionsGB, is_group: true }),
          new Filter({
            children: args.filterArr || [],
            is_group: true,
            logical_op: 'and',
          }),
        ],
      };
    }
    try {
      return await baseModelGroupBy(this, logger).list(args);
    } catch (e) {
      // a formula rollup that fails on the data groups as an error once flagged
      if (
        !isRollupDataError(e) ||
        !(await flagFailingRollups(this, await this.model.getColumns(), e))
      )
        throw e;
      return await baseModelGroupBy(this, logger).list(args);
    }
  }

  async groupByCount(args: {
    where?: string;
    column_name: string;
    limit?;
    offset?;
    filterArr?: Filter[];
    minCount?: number; // Minimum count for groups (e.g., 2 to get only duplicates)
  }) {
    // See groupBy: client filters are grouped so they can't OR past RLS.
    const rlsConditionsGBC = await this.getRlsConditions();
    if (rlsConditionsGBC.length) {
      args = {
        ...args,
        filterArr: [
          new Filter({ children: rlsConditionsGBC, is_group: true }),
          new Filter({
            children: args.filterArr || [],
            is_group: true,
            logical_op: 'and',
          }),
        ],
      };
    }
    try {
      return await baseModelGroupBy(this, logger).count(args);
    } catch (e) {
      if (
        !isRollupDataError(e) ||
        !(await flagFailingRollups(this, await this.model.getColumns(), e))
      )
        throw e;
      return await baseModelGroupBy(this, logger).count(args);
    }
  }

  // #region relation list count part 1
  async multipleHmList(
    param: {
      colId: string;
      ids: any[];
      apiVersion?: NcApiVersion;
      nested?: boolean;
      linksAsLtar?: boolean;
    },
    args: {
      limit?;
      offset?;
      fieldsSet?: Set<string>;
      lookupColumn?: Column;
    } = {},
  ) {
    try {
      return await retryLinkedReadOnRollupError(
        this,
        await this.linkColumn(param.colId),
        () =>
          relationDataFetcher({ baseModel: this, logger }).multipleHmList(
            param,
            args,
          ),
      );
    } catch (e) {
      // the fetcher logs and skips other failures; a rollup data error that
      // couldn't be flagged is skipped the same way
      logger.error(e);
    }
  }

  public async mmList(
    param: {
      colId: string;
      parentId: any;
      apiVersion?: NcApiVersion;
      nested?: boolean;
      linksAsLtar?: boolean;
    },
    args: {
      limit?;
      offset?;
      fieldsSet?: Set<string>;
      pkAndPvOnly?: boolean;
      lookupColumn?: Column;
    } = {},
    selectAllRecords = false,
  ) {
    return retryLinkedReadOnRollupError(
      this,
      await this.linkColumn(param.colId),
      () =>
        relationDataFetcher({ baseModel: this, logger }).mmList(
          param,
          args,
          selectAllRecords,
        ),
    );
  }

  public async mmRead(
    param: {
      colId: string;
      parentId: any;
    },
    args: { fieldsSet?: Set<string>; lookupColumn?: Column } = {},
  ) {
    return retryLinkedReadOnRollupError(
      this,
      await this.linkColumn(param.colId),
      () =>
        relationDataFetcher({ baseModel: this, logger }).mmRead(param, args),
    );
  }

  private async linkColumn(colId: string) {
    await this.model.getColumns();
    return this.model.columnsById[colId];
  }

  async multipleHmListCount({ colId, ids }) {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).multipleHmListCount({
      colId,
      ids,
    });
  }

  async hmList(
    param: {
      colId: string;
      id: any;
      apiVersion?: NcApiVersion;
      nested?: boolean;
      linksAsLtar?: boolean;
    },
    args: {
      limit?;
      offset?;
      fieldSet?: Set<string>;
      fieldsSet?: Set<string>;
      pkAndPvOnly?: boolean;
      lookupColumn?: Column;
    } = {},
    selectAllRecords = false,
  ) {
    return retryLinkedReadOnRollupError(
      this,
      await this.linkColumn(param.colId),
      () =>
        relationDataFetcher({ baseModel: this, logger }).hmList(
          param,
          args,
          selectAllRecords,
        ),
    );
  }

  async hmListCount({ colId, id }, args) {
    return relationDataFetcher({ baseModel: this, logger }).hmListCount(
      { colId, id },
      args,
    );
  }

  public async multipleMmList(
    param: {
      colId: string;
      parentIds: any[];
      apiVersion?: NcApiVersion;
      nested?: boolean;
      linksAsLtar?: boolean;
    },
    args: {
      limit?;
      offset?;
      fieldsSet?: Set<string>;
      lookupColumn?: Column;
    } = {},
  ) {
    return retryLinkedReadOnRollupError(
      this,
      await this.linkColumn(param.colId),
      () =>
        relationDataFetcher({ baseModel: this, logger }).multipleMmList(
          param,
          args,
        ),
    );
  }

  // V2 MO/OO batch of mmRead: one record (or null) per parent id
  public async multipleMmRead(
    param: { colId: string; parentIds: any[] },
    args: { fieldsSet?: Set<string>; lookupColumn?: Column } = {},
  ) {
    return retryLinkedReadOnRollupError(
      this,
      await this.linkColumn(param.colId),
      () =>
        relationDataFetcher({ baseModel: this, logger }).multipleMmList(
          param,
          args,
          true,
        ),
    );
  }

  public async multipleMmListCount({ colId, parentIds }) {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).multipleMmListCount({
      colId,
      parentIds,
    });
  }

  public async mmListCount({ colId, parentId }, args) {
    return relationDataFetcher({ baseModel: this, logger }).mmListCount(
      { colId, parentId },
      args,
    );
  }

  // #endregion relation list count part 1

  // #region relation list count part 2
  // todo: naming & optimizing
  public async getMmChildrenExcludedListCount(
    { colId, pid = null },
    args,
  ): Promise<any> {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).getMmChildrenExcludedListCount({ colId, pid }, args);
  }

  // todo: naming & optimizing
  public async getMmChildrenExcludedList(
    { colId, pid = null },
    args,
  ): Promise<any> {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).getMmChildrenExcludedList({ colId, pid }, args);
  }

  // todo: naming & optimizing
  public async getHmChildrenExcludedList(
    { colId, pid = null },
    args,
  ): Promise<any> {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).getHmChildrenExcludedList({ colId, pid }, args);
  }

  // todo: naming & optimizing
  public async getHmChildrenExcludedListCount(
    { colId, pid = null },
    args,
  ): Promise<any> {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).getHmChildrenExcludedListCount({ colId, pid }, args);
  }

  // todo: naming & optimizing
  public async getExcludedOneToOneChildrenList(
    { colId, cid = null },
    args,
  ): Promise<any> {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).getExcludedOneToOneChildrenList({ colId, cid }, args);
  }

  // todo: naming & optimizing
  public async getBtChildrenExcludedListCount(
    { colId, cid = null },
    args,
  ): Promise<any> {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).getBtChildrenExcludedListCount({ colId, cid }, args);
  }

  // todo: naming & optimizing
  public async countExcludedOneToOneChildren(
    { colId, cid = null },
    args,
  ): Promise<any> {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).countExcludedOneToOneChildren({ colId, cid }, args);
  }

  // todo: naming & optimizing
  public async getBtChildrenExcludedList(
    { colId, cid = null },
    args,
  ): Promise<any> {
    return relationDataFetcher({
      baseModel: this,
      logger,
    }).getBtChildrenExcludedList({ colId, cid }, args);
  }

  // #endregion relation list count part 2

  async applySortAndFilter({
    table,
    view,
    where,
    qb,
    sort,
    filters,
    onlySort = false,
    skipViewFilter = false,
    skipSort = false,
    prioritizePvSort = false,
  }: {
    table: Model;
    view?: View;
    where: string;
    filters?: Filter[];
    qb;
    sort?: string | string[];
    onlySort?: boolean;
    skipViewFilter?: boolean;
    skipSort?: boolean;
    prioritizePvSort?: boolean;
  }) {
    const childAliasColMap = await table.getAliasColObjMap();

    if (!onlySort) {
      const { filters: filter } = extractFilterFromXwhere(
        this.context,
        where,
        childAliasColMap,
      );
      await conditionV2(
        this,
        [
          ...(view && !skipViewFilter
            ? [
                new Filter({
                  children:
                    (await Filter.rootFilterList(this.context, {
                      viewId: view.id,
                    })) || [],
                  is_group: true,
                }),
              ]
            : []),
          ...(filter || []),
          ...(filters || []),
        ],
        qb,
      );
    }

    // Highest priority: when searching in LTAR dropdowns, sort PV (display value) matches first
    if (where && !skipSort && prioritizePvSort) {
      if (!table.columns?.length) {
        await table.getColumns();
      }
      const pvColumn = table.columns?.find((col) => col.pv);
      // TODO: support virtual PV columns (Formula, Lookup, Rollup) by building
      // the formula/rollup SQL via formulaQueryBuilderv2 and using it in the CASE WHEN
      if (pvColumn?.column_name && !isVirtualCol(pvColumn)) {
        // Use the structured filter array from extractFilterFromXwhere
        // instead of re-parsing the raw where string
        const { filters: parsedFilters } = extractFilterFromXwhere(
          this.context,
          where,
          childAliasColMap,
        );

        // Find the PV column's filter — may be a top-level filter or inside an OR group
        const pvFilter = (parsedFilters || [])
          .flatMap((f) => (f.is_group ? f.children || [] : [f]))
          .find((f) => f.fk_column_id === pvColumn.id);

        if (pvFilter?.value != null) {
          const op = pvFilter.comparison_op;
          // Currently handles 'like' (text PV) and 'eq' (numeric/date PV)
          // — the only operators the LTAR dropdown search sends
          if (op === 'like') {
            qb.orderByRaw(
              this.dbDriver.raw(
                `CASE WHEN LOWER(??) LIKE ?${ncLikeEscapeClause(
                  this.dbDriver,
                )} THEN 0 ELSE 1 END`,
                [
                  pvColumn.column_name,
                  ncLikeContainsPattern(
                    this.dbDriver,
                    String(pvFilter.value).toLowerCase(),
                  ),
                ],
              ),
            );
          } else if (op === 'eq') {
            qb.orderByRaw(
              this.dbDriver.raw(`CASE WHEN ?? = ? THEN 0 ELSE 1 END`, [
                pvColumn.column_name,
                pvFilter.value,
              ]),
            );
          }
        }
      }
    }

    // First priority on v3 api is sort object if exists
    if (this.context.api_version === NcApiVersion.V3 && sort) {
      const sortObj = extractSortsObject(
        this.context,
        sort,
        childAliasColMap,
        undefined,
        this.context.api_version,
      );
      if (sortObj) await sortV2(this, sortObj, qb);
    }
    // First priority View Sort
    if (view && !skipSort) {
      const sortObj = await view.getSorts();
      await sortV2(this, sortObj, qb);
    }

    if (!skipSort) {
      let orderColumnBy = '';
      await table.getColumns();
      const orderCol = table.columns?.find((col) => col.uidt === UITypes.Order);
      const childTn = await this.getTnPath(table);
      if (orderCol) {
        orderColumnBy = `${childTn}.${orderCol.column_name}`;
      }
      // Second priority Order column sort
      if (orderColumnBy) {
        qb.orderBy(orderColumnBy);
      }

      // backward compatibility: if not v3, apply sort on this priority
      if (this.context.api_version !== NcApiVersion.V3) {
        // Third priority query string sort
        if (!sort) return;
        const sortObj = extractSortsObject(
          this.context,
          sort,
          childAliasColMap,
          undefined,
          this.context.api_version,
        );
        if (sortObj) await sortV2(this, sortObj, qb);
      }
    }
  }

  async getSelectQueryBuilderForFormula(
    column: Column<any>,
    tableAlias?: string,
    validateFormula = false,
    aliasToColumnBuilder = {},
  ) {
    const formula = await column.getColOptions<FormulaColumn>();
    let dryRunLimit: number | undefined;
    if (formula.error) {
      const stored = await checkStoredFormulaError(
        this.context,
        column,
        formula,
      );
      if (stored.blocking) {
        NcError.get(this.context).formulaError(formula.error);
      }
      // the stored error reads as stale — validating this build is what
      // proves the formula works (the success-path clear removes it), and
      // re-flags it if it doesn't. The self-heal probe is bounded; an
      // explicit validation from a column edit stays unbounded.
      if (stored.revalidate && !validateFormula) dryRunLimit = 1;
      validateFormula = validateFormula || stored.revalidate;
    }

    const qb = await formulaQueryBuilderv2({
      baseModel: this,
      tree: formula.formula,
      model: this.model,
      column,
      aliasToColumn: aliasToColumnBuilder,
      tableAlias,
      validateFormula,
      dryRunLimit,
      // a validating build re-reads the columns: a column edit may have changed them
      columns:
        validateFormula || this._columnsChanged
          ? undefined
          : this.model.columns,
    });
    return qb;
  }

  async getProto({
    apiVersion = NcApiVersion.V2,
    linksAsLtar = false,
  }: {
    apiVersion?: NcApiVersion;
    linksAsLtar?: boolean;
  } = {}) {
    if (this._proto) {
      return this._proto as ResolverObj;
    }

    const proto: ResolverObj = {
      // Null prototype: a field titled e.g. `constructor` is not an alias.
      __columnAliases: Object.create(null),
    };
    // A cross-base link reads pk/pv only; its Lookups still need their column.
    const lookupFieldsByRelColId: Record<string, Set<string>> = {};
    const withLookupFields = (
      args: RelationLoaderArgs | undefined,
      relColumn: Column,
      relColOptions: LinkToAnotherRecordColumn,
    ): RelationLoaderArgs | undefined => {
      const lookupFields = lookupFieldsByRelColId[relColumn.id];
      if (!lookupFields?.size || !relColOptions.isCrossBaseLink()) return args;
      return {
        ...args,
        fieldsSet: new Set([...(args?.fieldsSet ?? []), ...lookupFields]),
      };
    };
    // A row read without its pk skips its relations instead of throwing; log
    // it so a field-narrowing regression shows up rather than empty links.
    const warnedMissingPk = new Set<string>();
    const isMissingPk = (pk: unknown, relColumn: Column) => {
      if (pk !== null && pk !== undefined) return false;
      if (warnedMissingPk.has(relColumn.id)) return true;
      warnedMissingPk.add(relColumn.id);
      logger.warn(
        `Relation '${relColumn.title}' (${relColumn.id}) skipped on ${this.model.title}: row has no primary key`,
      );
      return true;
    };
    const columns = await this.model.getColumns();
    // Registers a link column's relation resolver. A Lookup with link
    // conditions gets its own copy under `key`, reading only the rows they keep.
    const registerRelation = async (
      column: Column,
      key?: string,
      lookupColumn?: Column,
    ) => {
      const linksKey =
        key ??
        (column.uidt === UITypes.Links && !linksAsLtar
          ? `_nc_lk_${column.title}`
          : column.title);
      const titleKey = key ?? column.title;
      const withLinkFilter = (args?: RelationLoaderArgs) =>
        lookupColumn ? { ...args, lookupColumn } : args;
      const isMMLike = isMMOrMMLike(column);
      if (!key) this._columns[column.title] = column;
      const colOptions =
        (await column.getColOptions()) as LinkToAnotherRecordColumn;
      if (!colOptions) return;

      const { refContext } = colOptions.getRelContext();

      if (colOptions?.type === 'hm' && !isMMLike) {
        // DataLoader collects all .load(id) calls from the same microtick
        // into a single batch. The batch callback is wrapped in _queryQueue.add()
        // to serialize actual DB execution across all relation types.
        const listLoader = new DataLoaderWithArgs(
          (ids: readonly string[]) =>
            this._queryQueue.add(async () => {
              if (ids.length > 1) {
                const data = await this.multipleHmList(
                  {
                    colId: column.id,
                    ids: ids as string[],
                    apiVersion,
                    linksAsLtar,
                  },
                  listLoader.args,
                );
                return ids.map((id: string) => (data[id] ? data[id] : []));
              } else {
                return [
                  await this.hmList(
                    {
                      colId: column.id,
                      id: ids[0],
                      apiVersion,
                      nested: true,
                      linksAsLtar,
                    },
                    listLoader.args,
                  ),
                ];
              }
            }),
          {
            cache: false,
          },
        );
        const self: BaseModelSqlv2 = this;

        proto[linksKey] = async function (
          args?: RelationLoaderArgs,
        ): Promise<any> {
          const pk = getCompositePkValue(self.model.primaryKeys, this);
          if (isMissingPk(pk, column)) return [];
          listLoader.args = withLinkFilter(
            withLookupFields(args, column, colOptions),
          );
          return listLoader.load(pk);
        };
      } else if (isBtLikeV2Junction(column)) {
        // V2 MO/OO: single-record — return object (like BT)
        const readLoader = new DataLoaderWithArgs(
          (ids: readonly string[]) =>
            this._queryQueue.add(async () => {
              if (ids?.length > 1) {
                return await this.multipleMmRead(
                  {
                    parentIds: ids as string[],
                    colId: column.id,
                  },
                  readLoader.args,
                );
              } else {
                return [
                  await this.mmRead(
                    { parentId: ids[0], colId: column.id },
                    readLoader.args,
                  ),
                ];
              }
            }),
          {
            cache: false,
          },
        );

        const self: BaseModelSqlv2 = this;
        // Resolved here: the resolver must reach `load` without awaiting, or batching breaks.
        const relatedModel = await (
          await colOptions.getParentColumn()
        )?.getModel();
        await relatedModel?.getColumns();
        const relatedPkTitles = (relatedModel?.primaryKeys ?? []).map(
          (pk) => pk.title,
        );
        proto[titleKey] = async function (args?: RelationLoaderArgs) {
          const pk = getCompositePkValue(self.model.primaryKeys, this);
          if (isMissingPk(pk, column)) return null;
          // A lookup through this link narrows fieldsSet to its target; the
          // record's own relation resolvers still load by its pk.
          readLoader.args = withLinkFilter(
            withLookupFields(
              args && {
                ...args,
                fieldsSet: args.fieldsSet?.size
                  ? new Set([...args.fieldsSet, ...relatedPkTitles])
                  : undefined,
              },
              column,
              colOptions,
            ),
          );
          return await readLoader.load(pk);
        };
      } else if (colOptions.type === 'mm' || isMMLike) {
        const listLoader = new DataLoaderWithArgs(
          (ids: readonly string[]) =>
            this._queryQueue.add(async () => {
              if (ids?.length > 1) {
                const data = await this.multipleMmList(
                  {
                    parentIds: ids as string[],
                    colId: column.id,
                    apiVersion,
                    nested: true,
                    linksAsLtar,
                  },
                  listLoader.args,
                );

                return data;
              } else {
                return [
                  await this.mmList(
                    {
                      parentId: ids[0],
                      colId: column.id,
                      apiVersion,
                      nested: true,
                      linksAsLtar,
                    },
                    listLoader.args,
                  ),
                ];
              }
            }),
          {
            cache: false,
          },
        );

        const self: BaseModelSqlv2 = this;
        proto[linksKey] = async function (
          args?: RelationLoaderArgs,
        ): Promise<any> {
          const pk = getCompositePkValue(self.model.primaryKeys, this);
          if (isMissingPk(pk, column)) return [];
          listLoader.args = withLinkFilter(
            withLookupFields(args, column, colOptions),
          );
          return await listLoader.load(pk);
        };
      } else if (colOptions.type === 'bt' && !isMMLike) {
        // @ts-ignore
        const colOptions =
          (await column.getColOptions()) as LinkToAnotherRecordColumn;

        const pCol = await Column.get(refContext, {
          colId: colOptions.fk_parent_column_id,
        });
        const cCol = await Column.get(this.context, {
          colId: colOptions.fk_child_column_id,
        });

        // use dataloader to get batches of parent data together rather than getting them individually
        // it takes individual keys and callback is invoked with an array of values and we can get the
        // result for all those together and return the value in the same order as in the array
        // this way all parents data extracted together
        const readLoader = new DataLoaderWithArgs(
          (_ids: readonly string[]) =>
            this._queryQueue.add(async () => {
              // handle binary(16) foreign keys
              const ids = _ids.map((id) => {
                if (pCol.ct !== 'binary(16)') return id;

                // Cast the id to string.
                const idAsString = id + '';
                // Check if the id is a UUID and the column is binary(16)
                const isUUIDBinary16 =
                  idAsString.length === 36 || idAsString.length === 32;
                // If the id is a UUID and the column is binary(16), convert the id to a Buffer. Otherwise, return null to indicate that the id is not a UUID.
                const idAsUUID = isUUIDBinary16
                  ? idAsString.length === 32
                    ? idAsString.replace(
                        /(.{8})(.{4})(.{4})(.{4})(.{12})/,
                        '$1-$2-$3-$4-$5',
                      )
                    : idAsString
                  : null;

                return idAsUUID
                  ? Buffer.from(idAsUUID.replace(/-/g, ''), 'hex')
                  : id;
              });

              const pBaseModel = await Model.getBaseModelSQL(refContext, {
                id: pCol.fk_model_id,
                dbDriver: this.dbDriver,
                queryQueue: this._queryQueue,
              });
              const data = await pBaseModel.list(
                {
                  // parents are matched back by the referenced column, so fetch it
                  fieldsSet:
                    readLoader.args?.fieldsSet &&
                    new Set([...readLoader.args.fieldsSet, pCol.title]),
                  customConditions: await lookupLinkFilters(
                    pBaseModel,
                    readLoader.args?.lookupColumn,
                  ),
                  filterArr: [
                    new Filter({
                      id: null,
                      fk_column_id: pCol.id,
                      fk_model_id: pCol.fk_model_id,
                      value: ids as any[],
                      comparison_op: 'in',
                    }),
                  ],
                },
                {
                  ignoreViewFilterAndSort: true,
                  ignorePagination: true,
                },
              );

              const groupedList = groupBy(data, pCol.title);
              return _ids.map(async (id: string) => groupedList?.[id]?.[0]);
            }),
          {
            cache: false,
          },
        );

        // defining BelongsTo read resolver method
        proto[titleKey] = async function (args?: RelationLoaderArgs) {
          if (this?.[cCol?.title] === null || this?.[cCol?.title] === undefined)
            return null;

          readLoader.args = withLinkFilter(args);

          return await readLoader.load(this?.[cCol?.title]);
        };
      } else if (colOptions.type === 'oo' && !isMMLike) {
        const isBt = column.meta?.bt;

        if (isBt) {
          // @ts-ignore
          const colOptions =
            (await column.getColOptions()) as LinkToAnotherRecordColumn;
          const pCol = await Column.get(refContext, {
            colId: colOptions.fk_parent_column_id,
          });
          const cCol = await Column.get(this.context, {
            colId: colOptions.fk_child_column_id,
          });

          // use dataloader to get batches of parent data together rather than getting them individually
          // it takes individual keys and callback is invoked with an array of values and we can get the
          // result for all those together and return the value in the same order as in the array
          // this way all parents data extracted together
          const readLoader = new DataLoaderWithArgs(
            (_ids: readonly string[]) =>
              this._queryQueue.add(async () => {
                // handle binary(16) foreign keys
                const ids = _ids.map((id) => {
                  if (pCol.ct !== 'binary(16)') return id;

                  // Cast the id to string.
                  const idAsString = id + '';
                  // Check if the id is a UUID and the column is binary(16)
                  const isUUIDBinary16 =
                    idAsString.length === 36 || idAsString.length === 32;
                  // If the id is a UUID and the column is binary(16), convert the id to a Buffer. Otherwise, return null to indicate that the id is not a UUID.
                  const idAsUUID = isUUIDBinary16
                    ? idAsString.length === 32
                      ? idAsString.replace(
                          /(.{8})(.{4})(.{4})(.{4})(.{12})/,
                          '$1-$2-$3-$4-$5',
                        )
                      : idAsString
                    : null;

                  return idAsUUID
                    ? Buffer.from(idAsUUID.replace(/-/g, ''), 'hex')
                    : id;
                });

                const pBaseModel = await Model.getBaseModelSQL(refContext, {
                  id: pCol.fk_model_id,
                  dbDriver: this.dbDriver,
                  queryQueue: this._queryQueue,
                });
                const data = await pBaseModel.list(
                  {
                    // parents are matched back by the referenced column, so fetch it
                    fieldsSet:
                      readLoader.args?.fieldsSet &&
                      new Set([...readLoader.args.fieldsSet, pCol.title]),
                    customConditions: await lookupLinkFilters(
                      pBaseModel,
                      readLoader.args?.lookupColumn,
                    ),
                    filterArr: [
                      new Filter({
                        id: null,
                        fk_column_id: pCol.id,
                        fk_model_id: pCol.fk_model_id,
                        value: ids as any[],
                        comparison_op: 'in',
                      }),
                    ],
                  },
                  {
                    ignoreViewFilterAndSort: true,
                    ignorePagination: true,
                  },
                );

                const groupedList = groupBy(data, pCol.title);
                return _ids.map(async (id: string) => groupedList?.[id]?.[0]);
              }),
            {
              cache: false,
            },
          );

          // defining BelongsTo read resolver method
          proto[titleKey] = async function (args?: RelationLoaderArgs) {
            if (
              this?.[cCol?.title] === null ||
              this?.[cCol?.title] === undefined
            )
              return null;

            readLoader.args = withLinkFilter(args);

            return await readLoader.load(this?.[cCol?.title]);
          };
        } else {
          const listLoader = new DataLoaderWithArgs(
            (ids: readonly string[]) =>
              this._queryQueue.add(async () => {
                if (ids.length > 1) {
                  const data = await this.multipleHmList(
                    {
                      colId: column.id,
                      ids: ids as string[],
                    },
                    listLoader.args,
                  );
                  return ids.map((id: string) =>
                    data[id] ? data[id]?.[0] : null,
                  );
                } else {
                  return [
                    (
                      await this.hmList(
                        {
                          colId: column.id,
                          id: ids[0],
                        },
                        listLoader.args,
                      )
                    )?.[0] ?? null,
                  ];
                }
              }),
            {
              cache: false,
            },
          );
          const self: BaseModelSqlv2 = this;

          proto[linksKey] = async function (
            args?: RelationLoaderArgs,
          ): Promise<any> {
            const pk = getCompositePkValue(self.model.primaryKeys, this);
            if (isMissingPk(pk, column)) return null;
            listLoader.args = withLinkFilter(
              withLookupFields(args, column, colOptions),
            );
            return listLoader.load(pk);
          };
        }
      }
    };
    await Promise.all(
      columns.map(async (column) => {
        switch (column.uidt) {
          case UITypes.Lookup:
            {
              // @ts-ignore
              const colOptions: LookupColumn = await column.getColOptions();
              // A broken lookup reads as the error sentinel, as on the EE query
              // clients. A value selectObject selected shadows this resolver.
              const brokenLookup = () => {
                proto[column.title] = () => NC_ERROR_SENTINEL;
              };
              if (colOptions?.error) {
                brokenLookup();
                break;
              }
              if (await readsHiddenTable(this.context, column)) {
                proto[column.title] = () => null;
                break;
              }
              const relCol = await Column.get(this.context, {
                colId: colOptions.fk_relation_column_id,
              });
              const relColOptions =
                await relCol?.getColOptions<LinkToAnotherRecordColumn>();
              // A link can outlive its nc_col_relations row; skip it rather
              // than failing every read of the table.
              if (!relColOptions) break;
              // A V2 junction mo/bt/oo link is a `Links` column, but its
              // resolver is registered under the bare title (select-object
              // skips its rollup count), so it must not take the `_nc_lk_`
              // prefix every other Links relation is served under.
              const relColTitle =
                relCol.uidt === UITypes.Links &&
                !linksAsLtar &&
                !isBtLikeV2Junction(relCol)
                  ? `_nc_lk_${relCol.title}`
                  : relCol.title;
              const { refContext: lookupRefContext } =
                relColOptions.getRelContext();
              const lookupCol = await Column.get(lookupRefContext, {
                colId: colOptions.fk_lookup_column_id,
              });
              if (!lookupCol) {
                brokenLookup();
                break;
              }
              // Reading the link's own rows would ignore the lookup's conditions
              let relKey = relColTitle;
              if (parseProp(column.meta)?.enableConditions) {
                relKey = `__nc_lkf_${column.id}`;
                await registerRelation(relCol, relKey, column);
              }
              proto.__columnAliases[column.title] = {
                path: [relKey, lookupCol.title],
              };
              (lookupFieldsByRelColId[relCol.id] ??= new Set()).add(
                lookupCol.title,
              );
            }
            break;
          case UITypes.Links:
          case UITypes.LinkToAnotherRecord:
            await registerRelation(column);
        }
      }),
    );
    this._proto = proto;
    return proto;
  }

  _getListArgs(
    args: XcFilterWithAlias,
    {
      apiVersion = NcApiVersion.V2,
      nested = false,
    }: {
      apiVersion?: NcApiVersion;
      nested?: boolean;
    } = {},
  ): XcFilter {
    return getListArgs(args, this.model, {
      ignoreAssigningWildcardSelect: true,
      apiVersion,
      nested,
    });
  }

  public async shuffle({ qb }: { qb: Knex.QueryBuilder }): Promise<void> {
    if (this.isMySQL) {
      qb.orderByRaw('RAND()');
    } else if (this.isPg || this.isSqlite) {
      qb.orderByRaw('RANDOM()');
    } else if (this.isMssql) {
      qb.orderByRaw('NEWID()');
    } else if (this.isOracle) {
      qb.orderByRaw('DBMS_RANDOM.VALUE');
    }
  }

  public async selectObject(params: {
    fieldsSet?: Set<string>;
    qb: Knex.QueryBuilder & Knex.QueryInterface;
    columns?: Column[];
    fields?: string[] | string;
    extractPkAndPv?: boolean;
    viewId?: string;
    alias?: string;
    validateFormula?: boolean;
    pkAndPvOnly?: boolean;
    linksAsLtar?: boolean;
    fk_display_value_column_id?: string | null;
  }): Promise<void> {
    return await selectObject(this, logger)(params);
  }
  public async afterSoftDeleteCompleted(_params: {
    cookie: NcRequest;
    operationNow: string;
  }): Promise<void> {
    // No-op — overridden in EE.
  }

  async insert(data, request: NcRequest, trx?, _disableOptimization = false) {
    return await baseModelInsert(this).single(
      data,
      request,
      trx,
      _disableOptimization,
    );
  }

  async delByPk(id, _trx?, cookie?) {
    let trx: Knex.Transaction | null = _trx;
    try {
      const source = await this.getSource();
      // retrieve data for handling params in hook
      const data = await this.readRecord({
        idOrRecord: id,
        validateFormula: false,
        ignoreView: true,
        getHiddenColumn: true,
        source,
        skipPublicRedaction: true,
      });
      await this.beforeDelete(id, cookie);

      // Detect soft-delete column for meta sources
      const deletedColumn = this.model.columns.find((c) => isDeletedCol(c));
      const isSoftDelete =
        !!deletedColumn && source.isMeta() && this.model.isTrashEnabled;

      if (isSoftDelete) {
        // Soft-delete: flag the record instead of removing it
        const where = await this._wherePk(id);
        const operationNow = this.now();
        const softDeletePayload: Record<string, any> = {
          [deletedColumn.column_name]: deletedColValue(this, true),
        };
        // Stamp deleted-at / deleted-by so the trash UI can display them
        const lmtCol = this.model.columns.find(
          (c) => c.uidt === UITypes.LastModifiedTime && c.system,
        );
        const lmbCol = this.model.columns.find(
          (c) => c.uidt === UITypes.LastModifiedBy && c.system,
        );
        if (lmtCol) softDeletePayload[lmtCol.column_name] = operationNow;
        if (lmbCol) softDeletePayload[lmbCol.column_name] = cookie?.user?.id;

        // Use the caller's transaction or run without one (single UPDATE, no link cleanup)
        const response = _trx
          ? await _trx(this.tnPath).update(softDeletePayload).where(where)
          : await this.dbDriver(this.tnPath)
              .update(softDeletePayload)
              .where(where);

        await this.softDeleteFileReferences({
          oldData: [data],
          columns: this.model.columns,
        });

        // Update LMT + broadcast on linked records
        await this.updateLinkedRecordsOnDelete([id], cookie);

        await this.afterDelete(
          data,
          cookie,
          AuditV1OperationTypes.DATA_SOFT_DELETE,
        );
        await this.statsUpdate({ count: -1 });

        return response;
      }

      const execQueries: ((trx: Knex.Transaction) => Promise<any>)[] = [];

      // Collect linked record IDs BEFORE the transaction nulls FKs / deletes junction rows
      const linkedRecordNotifications: {
        baseModel: BaseModelSqlv2;
        model: Model;
        ids: string[];
        colId: string;
      }[] = [];

      for (const column of this.model.columns) {
        if (!isLinksOrLTAR(column)) continue;

        const colOptions = await this.getLinkOptionsForDelete(
          column,
          'delByPk',
        );
        if (!colOptions) continue;

        const { mmContext, refContext, parentContext } =
          await colOptions.getParentChildContext();

        const relationType = isMMOrMMLike(column) ? 'mm' : colOptions.type;

        const shouldCascadeHere = await shouldCascadeLinkCleanup(this.context, {
          isMeta: !!source.isMeta(),
          relationType,
          colOptions,
          mmContext,
        });

        switch (relationType) {
          case 'mm':
            {
              if (!shouldCascadeHere) break;

              const mmTable = await Model.get(
                mmContext,
                colOptions.fk_mm_model_id,
              );

              const mmBaseModel = await Model.getBaseModelSQL(mmContext, {
                model: mmTable,
                dbDriver: this.dbDriver,
                queryQueue: this._queryQueue,
              });

              const mmChildCol = await Column.get(mmContext, {
                colId: colOptions.fk_mm_child_column_id,
              });

              // Collect linked parent IDs via junction BEFORE deletion
              const mmParentCol = await Column.get(mmContext, {
                colId: colOptions.fk_mm_parent_column_id,
              });
              const parentTable = await (
                await colOptions.getParentColumn()
              ).getModel();
              await parentTable.getColumns();
              const parentBaseModel = await Model.getBaseModelSQL(
                parentContext,
                { model: parentTable, dbDriver: this.dbDriver },
              );
              const inverseLinkCol = await extractCorrespondingLinkColumn(
                this.context,
                {
                  ltarColumn: column,
                  referencedTable: parentTable,
                  referencedTableColumns: parentTable.columns,
                },
              );

              const mmLinkedRows = await this.execAndParse(
                this.dbDriver(mmBaseModel.getTnPath(mmTable.table_name))
                  .select(mmParentCol.column_name)
                  .where(mmChildCol.column_name, id),
                null,
                { raw: true },
              );
              const mmLinkedIds = mmLinkedRows.map(
                (r) => r[mmParentCol.column_name],
              );
              if (mmLinkedIds.length) {
                linkedRecordNotifications.push({
                  baseModel: parentBaseModel,
                  model: parentTable,
                  ids: mmLinkedIds,
                  colId: inverseLinkCol?.id,
                });
              }

              execQueries.push((trx) =>
                trx(mmBaseModel.getTnPath(mmTable.table_name))
                  .del()
                  .where(mmChildCol.column_name, id),
              );
            }
            break;
          case 'hm':
            {
              if (!shouldCascadeHere) break;

              // skip if it's an mm table column
              const relatedTable = await colOptions.getRelatedTable();

              if (relatedTable.mm) {
                break;
              }

              const refBaseModel = await Model.getBaseModelSQL(refContext, {
                model: relatedTable,
                dbDriver: this.dbDriver,
                queryQueue: this._queryQueue,
              });

              const childColumn = await Column.get(refContext, {
                colId: colOptions.fk_child_column_id,
              });

              await relatedTable.getColumns();

              // Collect linked child IDs BEFORE FK nulling so we can broadcast
              // LMT updates to them later. PG-imported junction tables (and any
              // other PK-less tables) can't be addressed by row id, so we skip
              // the broadcast collection but still queue the FK-nulling exec
              // query below — the delete itself must stay correct.
              if (relatedTable.primaryKey) {
                const inverseLinkCol = await extractCorrespondingLinkColumn(
                  this.context,
                  {
                    ltarColumn: column,
                    referencedTable: relatedTable,
                    referencedTableColumns: relatedTable.columns,
                  },
                );
                const hmLinkedRows = await this.execAndParse(
                  this.dbDriver(refBaseModel.getTnPath(relatedTable.table_name))
                    .select(relatedTable.primaryKey.column_name)
                    .where(childColumn.column_name, id),
                  null,
                  { raw: true },
                );
                const hmLinkedIds = hmLinkedRows.map(
                  (r) => r[relatedTable.primaryKey.column_name],
                );
                if (hmLinkedIds.length) {
                  linkedRecordNotifications.push({
                    baseModel: refBaseModel,
                    model: relatedTable,
                    ids: hmLinkedIds,
                    colId: inverseLinkCol?.id,
                  });
                }
              }

              execQueries.push((trx) =>
                trx(refBaseModel.getTnPath(relatedTable.table_name))
                  .update({
                    [childColumn.column_name]: null,
                  })
                  .where(childColumn.column_name, id),
              );
            }
            break;
          case 'oo':
            {
              if (column.meta?.bt) {
                // BT-side: FK is on the deleted record — no cleanup needed
                // Collect parent IDs for LMT from deleted record's FK
                const btChildColumn = await colOptions.getChildColumn();
                const btParentColumn = await colOptions.getParentColumn();
                const btParentTable = await btParentColumn.getModel();
                await btParentTable.getColumns();
                const btParentBaseModel = await Model.getBaseModelSQL(
                  parentContext,
                  { model: btParentTable, dbDriver: this.dbDriver },
                );
                const btInverseLinkCol = await extractCorrespondingLinkColumn(
                  this.context,
                  {
                    ltarColumn: column,
                    referencedTable: btParentTable,
                    referencedTableColumns: btParentTable.columns,
                  },
                );

                const fkRow = await this.execAndParse(
                  this.dbDriver(this.tnPath)
                    .select(btChildColumn.column_name)
                    .where(await this._wherePk(id))
                    .whereNotNull(btChildColumn.column_name),
                  null,
                  { raw: true, first: true },
                );
                if (fkRow?.[btChildColumn.column_name]) {
                  linkedRecordNotifications.push({
                    baseModel: btParentBaseModel,
                    model: btParentTable,
                    ids: [fkRow[btChildColumn.column_name]],
                    colId: btInverseLinkCol?.id,
                  });
                }
                break;
              }
              // HM-side: FK on child table needs nulling (same as HM)
              const ooRelatedTable = await colOptions.getRelatedTable();

              if (ooRelatedTable.mm) {
                break;
              }

              const ooRefBaseModel = await Model.getBaseModelSQL(refContext, {
                model: ooRelatedTable,
                dbDriver: this.dbDriver,
                queryQueue: this._queryQueue,
              });

              const ooChildColumn = await Column.get(refContext, {
                colId: colOptions.fk_child_column_id,
              });

              await ooRelatedTable.getColumns();

              // Collect linked child ID BEFORE FK nulling. Skip the broadcast
              // collection when the related table has no PK (PG-imported
              // junction tables, etc.); the FK-nulling exec query below still
              // runs so the delete remains correct.
              if (ooRelatedTable.primaryKey) {
                const ooInverseLinkCol = await extractCorrespondingLinkColumn(
                  this.context,
                  {
                    ltarColumn: column,
                    referencedTable: ooRelatedTable,
                    referencedTableColumns: ooRelatedTable.columns,
                  },
                );
                const ooLinkedRows = await this.execAndParse(
                  this.dbDriver(
                    ooRefBaseModel.getTnPath(ooRelatedTable.table_name),
                  )
                    .select(ooRelatedTable.primaryKey.column_name)
                    .where(ooChildColumn.column_name, id),
                  null,
                  { raw: true },
                );
                const ooLinkedIds = ooLinkedRows.map(
                  (r) => r[ooRelatedTable.primaryKey.column_name],
                );
                if (ooLinkedIds.length) {
                  linkedRecordNotifications.push({
                    baseModel: ooRefBaseModel,
                    model: ooRelatedTable,
                    ids: ooLinkedIds,
                    colId: ooInverseLinkCol?.id,
                  });
                }
              }

              execQueries.push((trx) =>
                trx(ooRefBaseModel.getTnPath(ooRelatedTable.table_name))
                  .update({
                    [ooChildColumn.column_name]: null,
                  })
                  .where(ooChildColumn.column_name, id),
              );
            }
            break;
          case 'bt':
            {
              // Collect parent IDs for LMT from deleted record's FK
              const btChildColumn = await colOptions.getChildColumn();
              const btParentColumn = await colOptions.getParentColumn();
              const btParentTable = await btParentColumn.getModel();
              await btParentTable.getColumns();
              const btParentBaseModel = await Model.getBaseModelSQL(
                parentContext,
                { model: btParentTable, dbDriver: this.dbDriver },
              );
              const btInverseLinkCol = await extractCorrespondingLinkColumn(
                this.context,
                {
                  ltarColumn: column,
                  referencedTable: btParentTable,
                  referencedTableColumns: btParentTable.columns,
                },
              );

              const fkRow = await this.execAndParse(
                this.dbDriver(this.tnPath)
                  .select(btChildColumn.column_name)
                  .where(await this._wherePk(id))
                  .whereNotNull(btChildColumn.column_name),
                null,
                { raw: true, first: true },
              );
              if (fkRow?.[btChildColumn.column_name]) {
                linkedRecordNotifications.push({
                  baseModel: btParentBaseModel,
                  model: btParentTable,
                  ids: [fkRow[btChildColumn.column_name]],
                  colId: btInverseLinkCol?.id,
                });
              }
              // No FK cleanup — FK is on the deleted record itself
            }
            break;
        }
      }
      const where = await this._wherePk(id);
      if (!trx) {
        trx = await this.dbDriver.transaction();
      }

      await Promise.all(execQueries.map((q) => q(trx)));

      const response = await trx(this.tnPath).del().where(where);

      if (!_trx) {
        await trx.commit();
        // Transaction is finalized; clear the reference so a post-commit
        // failure below can't trigger rollback() on an already-closed trx
        // (which throws "Transaction is already complete" and masks the
        // original error in the catch block).
        trx = null;
      }

      await this.clearFileReferences({
        oldData: [data],
        columns: this.model.columns,
      });

      // Notify linked records AFTER transaction — using IDs collected BEFORE
      for (const entry of linkedRecordNotifications) {
        try {
          await entry.baseModel.updateLastModified({
            model: entry.model,
            rowIds: entry.ids,
            cookie,
            updatedColIds: [entry.colId].filter(Boolean),
          });
          await entry.baseModel.broadcastLinkUpdates(
            entry.ids,
            linkedRecordColumnIds(entry, this.model.id),
          );
        } catch (e) {
          logger.error(e?.message, e?.stack);
        }
      }

      await this.afterDelete(data, cookie);
      return response;
    } catch (e) {
      if (!_trx) await trx?.rollback();
      await this.errorDelete(e, id, cookie);
      throw e;
    }
  }

  async hasLTARData(rowId, model: Model): Promise<any> {
    const res = [];
    const LTARColumns = (await model.getColumns()).filter(
      (c) => c.uidt === UITypes.LinkToAnotherRecord,
    );
    let i = 0;
    for (const column of LTARColumns) {
      const colOptions =
        (await column.getColOptions()) as LinkToAnotherRecordColumn;
      if (!colOptions) continue;

      const { childContext, mmContext } =
        await colOptions.getParentChildContext();

      const childColumn = await colOptions.getChildColumn();
      const parentColumn = await colOptions.getParentColumn();
      const childModel = await childColumn.getModel();
      await childModel.getColumns();
      const parentModel = await parentColumn.getModel();
      await parentModel.getColumns();
      let cnt = 0;
      if (colOptions.type === RelationTypes.HAS_MANY) {
        const childBaseModel = await Model.getBaseModelSQL(childContext, {
          model: childModel,
          dbDriver: this.dbDriver,
        });
        cnt = +(
          await this.execAndParse(
            this.dbDriver(childBaseModel.getTnPath(childModel.table_name))
              .count(childColumn.column_name, { as: 'cnt' })
              .where(childColumn.column_name, rowId),
            null,
            { raw: true, first: true },
          )
        ).cnt;
      } else if (colOptions.type === RelationTypes.MANY_TO_MANY) {
        const mmModel = await colOptions.getMMModel();
        const mmChildColumn = await colOptions.getMMChildColumn();
        const mmBaseModel = await Model.getBaseModelSQL(mmContext, {
          model: mmModel,
          dbDriver: this.dbDriver,
        });
        const mmTn = mmBaseModel.getTnPath(mmModel.table_name);
        cnt = +(
          await this.execAndParse(
            this.dbDriver(mmTn)
              .where(`${mmTn}.${mmChildColumn.column_name}`, rowId)
              .count(mmChildColumn.column_name, { as: 'cnt' }),
            null,
            { first: true },
          )
        ).cnt;
      }
      if (cnt) {
        res.push(
          `${i++ + 1}. ${model.title}.${
            column.title
          } is a LinkToAnotherRecord of ${childModel.title}`,
        );
      }
    }
    return res;
  }

  async moveRecord({
    rowId,
    beforeRowId,
  }: {
    rowId: string;
    beforeRowId: string;
    cookie?: { user?: any };
  }) {
    const columns = await this.model.getColumns();

    const row = await this.readByPk(
      rowId,
      false,
      {},
      { ignoreView: true, getHiddenColumn: true },
    );

    if (!row) {
      NcError.get(this.context).recordNotFound(rowId);
    }

    const orderCol = columns.find((c) => c.uidt === UITypes.Order);

    if (isTraceActive() && orderCol && this.model.primaryKeys?.length) {
      const currentOrder = (row as any)?.[orderCol.title];
      if (currentOrder != null) {
        const nextQuery = this.dbDriver(this.tnPath)
          .select(...this.model.primaryKeys.map((c) => c.column_name))
          .where(orderCol.column_name, '>', currentOrder)
          .orderBy(orderCol.column_name, 'asc')
          .limit(1)
          .toQuery();
        const next = (await this.execAndParse(nextQuery, null, {
          raw: true,
          first: true,
        })) as Record<string, any> | undefined;
        captureForTrace('movePrev', {
          pk: rowId,
          beforeRowId: next
            ? (this.extractPksValues(next, true) as string)
            : null,
        });
      }
    }

    const newRecordOrder = (
      await this.getUniqueOrdersBeforeItem(beforeRowId, 1)
    )[0];

    return this.dbDriver(this.tnPath)
      .update({
        [columns.find((c) => c.uidt === UITypes.Order).column_name]:
          newRecordOrder.toString(),
      })
      .where(await this._wherePk(rowId));
  }

  async updateByPk(
    id,
    data,
    trx?,
    cookie?,
    _disableOptimization = false,
    { typecast = false }: { typecast?: boolean } = {},
  ) {
    try {
      const columns = await this.model.getColumns();

      const updateObj = await this.model.mapAliasToColumn(
        data,
        this.clientMeta,
        this.dbDriver,
        columns,
      );

      await this.validate(data, columns, { typecast });

      await this.beforeUpdate(data, cookie);

      const btForeignKeyColumn = columns.find(
        (c) =>
          c.uidt === UITypes.ForeignKey && data[c.column_name] !== undefined,
      );

      const btColumn = btForeignKeyColumn
        ? columns.find(
            (c) =>
              c.uidt === UITypes.LinkToAnotherRecord &&
              c.colOptions?.fk_child_column_id === btForeignKeyColumn.id,
          )
        : null;

      // Hook rows are read as for a signed-in user, so they keep emails.
      const hookReader = this.getNonPublicClone();
      const prevData = await hookReader.readByPk(
        id,
        false,
        {},
        { ignoreView: true, getHiddenColumn: true },
      );

      if (!prevData) {
        NcError.get(this.context).recordNotFound(id);
      }

      await this.prepareNocoData(updateObj, false, cookie, prevData);

      // Reject empty payloads explicitly — knex would otherwise throw
      // "Empty .update() call detected" with no usable context for the user.
      if (!updateObj || Object.keys(updateObj).length === 0) {
        NcError.get(this.context).invalidRequestBody(
          'No valid fields provided in update payload',
        );
      }

      const wherePkClause = await this._wherePk(id, true);

      // mssql rejects UPDATEs that touch an IDENTITY column (error 8102:
      // "Cannot update identity column 'X'") even when the new value
      // equals the old. NocoDB never legitimately changes a PK through
      // the update flow, so dropping the PK keys from the payload is
      // safe — only opt in for mssql to avoid churning cached SQL on
      // the other dialects.
      const updateObjForDriver = this.isMssql
        ? Object.fromEntries(
            Object.entries(updateObj).filter(([k]) => !(k in wherePkClause)),
          )
        : updateObj;

      const query = this.dbDriver(this.tnPath)
        .update(jsonSafeRow(updateObjForDriver))
        .where(wherePkClause);

      // Any field can be a custom link's foreign key.
      const trackOldParents = await this.searchIndexOldParents(
        [this.extractPksValues(prevData, true)],
        Object.keys(updateObj),
      );

      // Clearing the FK goes through the general path: addChild needs a parent to link.
      const fkOnlyUpdate =
        btColumn &&
        Object.keys(data || {}).length === 1 &&
        ![null, ''].includes(data[btForeignKeyColumn.column_name]);
      const fireFkLinkHooks = fkOnlyUpdate
        ? null
        : await this.captureFkLinkHooks(prevData, updateObj, cookie);

      await this.execAndParse(query, null, { raw: true });
      await trackOldParents?.();

      const newId = this.extractPksValues(
        {
          ...prevData,
          ...updateObj,
        },
        true,
      );
      // Queued before the readback, which can throw after the write.
      await this.trackSearchIndexWritten([newId]);

      const readNewData = (model: BaseModelSqlv2) =>
        model.readByPk(
          newId,
          false,
          {},
          { ignoreView: true, getHiddenColumn: true },
        );
      const newData = await readNewData(hookReader);

      if (fkOnlyUpdate) {
        await this.addChild({
          colId: btColumn.id,
          rowId: newId,
          childId: updateObj[btForeignKeyColumn.title],
          cookie,
          onlyUpdateAuditLogs: true,
          prevData,
        });
        await this.afterLinkUpdate([prevData], [newData], cookie);
        this.forgetSearchIndexWritten([newId]);
      } else {
        await this.afterUpdate(prevData, newData, cookie, updateObj);
        await this.auditFkLinkChanges(prevData, newData, updateObj, cookie);
        await fireFkLinkHooks?.();
      }
      return hookReader === this ? newData : await readNewData(this);
    } catch (e) {
      await this.errorUpdate(e, data, cookie);
      await handleConstraintError({ error: e, baseModel: this });
      throw e;
    }
  }

  async _wherePk(id, skipGetColumns = false, skipPkValidation = false) {
    if (!skipGetColumns) await this.model.getColumns();
    return _wherePk(this.model.primaryKeys, id, skipPkValidation);
  }

  comparePks(pk1, pk2) {
    // If either pk1 or pk2 is a string or number, convert both to strings and compare
    if (isPrimitiveType(pk1) || isPrimitiveType(pk2)) {
      return `${pk1}` === `${pk2}`;
    }

    // If both are objects (composite keys), compare them using deep equality check
    return equal(pk1, pk2);
  }

  public getTnPath(tb: { table_name: string } | string, alias?: string) {
    const tn = typeof tb === 'string' ? tb : tb.table_name;
    if ((this.isPg || this.isMssql) && this.schema) {
      return `${this.schema}.${tn}${alias ? ` as ${alias}` : ``}`;
    } else if (this.isSnowflake) {
      return `${[
        this.dbDriver.client.config.connection.database,
        this.dbDriver.client.config.connection.schema,
        tn,
      ].join('.')}${alias ? ` as ${alias}` : ``}`;
    } else {
      return `${tn}${alias ? ` as ${alias}` : ``}`;
    }
  }

  public get tnPath() {
    return this.getTnPath(this.model);
  }

  public get clientMeta() {
    return {
      isSqlite: this.isSqlite,
      isPg: this.isPg,
      isMySQL: this.isMySQL,
      isMssql: this.isMssql,
      isOracle: this.isOracle,
      // isSnowflake: this.isSnowflake,
    };
  }

  get isSqlite() {
    return this.clientType === 'sqlite3';
  }

  get isPg() {
    return this.clientType === 'pg';
  }

  get isMySQL() {
    return this.clientType === 'mysql2' || this.clientType === 'mysql';
  }

  get isSnowflake() {
    return this.clientType === 'snowflake';
  }

  get isDatabricks() {
    return this.clientType === 'databricks';
  }

  get isMssql() {
    return this.clientType === 'mssql';
  }

  get isOracle() {
    return this.clientType === 'oracledb';
  }

  get clientType() {
    return this.dbDriver.clientType();
  }

  public async readRecord(params: {
    idOrRecord: string | Record<string, any>;
    fieldsSet?: Set<string>;
    ignoreView?: boolean;
    getHiddenColumn?: boolean;
    validateFormula?: boolean;
    source: Source;
    disableOptimization?: boolean;
    view?: View;
    ignoreRls?: boolean;
    skipPublicRedaction?: boolean;
  }): Promise<any> {
    // An internal read (hooks): formulas must be compiled non-public to keep emails.
    if (params.skipPublicRedaction && this.context?.is_public) {
      const internalModel = await Model.getBaseModelSQL(
        { ...this.context, is_public: false },
        {
          model: this.model,
          viewId: this.viewId,
          dbDriver: this.dbDriver,
          source: params.source,
        },
      );
      return internalModel.readRecord(params);
    }
    return this.readByPk(
      params.idOrRecord,
      false,
      {},
      {
        ignoreView: params.ignoreView,
        getHiddenColumn: params.getHiddenColumn,
        ignoreRls: params.ignoreRls,
        skipPublicRedaction: params.skipPublicRedaction,
      },
    );
  }

  async nestedInsert(data, request: NcRequest, _trx = null, param?) {
    // const driver = trx ? trx : await this.dbDriver.transaction();
    try {
      const source = await this.getSource();

      const columns = await this.model.getColumns();

      // A column_name can equal another field's title, so forms map by title or id.
      const formColumns = formMappingColumns(this.model, param?.formColumns);

      // Exclude auto-increment columns from the insert body so the DB assigns
      // them.
      const dbDataWrapper = dataWrapper(data);
      for (const col of formColumns ?? columns) {
        if (col.ai) {
          if (formColumns) {
            delete data[col.title];
            delete data[col.id];
            continue;
          }
          const keyName = dbDataWrapper.getColumnKeyName(col);
          if (data[keyName]) {
            delete data[keyName];
          }
        }
      }

      await populatePk(this.context, this.model, data);

      const insertObj = await this.model.mapAliasToColumn(
        data,
        this.clientMeta,
        this.dbDriver,
        formColumns ?? columns,
        { byTitleOrId: !!formColumns },
      );
      let rowId = null;

      const nestedCols = columns.filter((c) => isLinksOrLTAR(c));
      const {
        postInsertOps,
        preInsertOps,

        postInsertAuditEntries,

        postInsertLastModifiedEntries,

        displacedRecords,
      } = await this.prepareNestedLinkQb({
        nestedCols,
        data,
        insertObj,
        req: request,
        rejectLinkTakeover: param?.rejectLinkTakeover,
      });
      const attachmentOperations =
        await new AttachmentUrlUploadPreparator().prepareAttachmentUrlUpload(
          this,
          {
            attachmentCols: columns.filter((c) => isAttachment(c)),
            data: insertObj,
            req: request,
          },
        );
      // Dispatched after the commit, so the worker can see the row. See
      // AttachmentUrlUploadPreparator.
      const postCommitOps = attachmentOperations.postCommitOps ?? [];

      await this.validate(insertObj, columns);

      await this.beforeInsert(insertObj, request);

      await this.prepareNocoData(insertObj, true, request, null, {
        ncOrder: null,
        before: param?.before,
        undo: param?.undo,
      });

      // Oracle pins a session NLS datetime format with no offset token, so a
      // raw `…+00:00` value (carried by V1/V2 payloads) raises ORA-01830 on
      // insert. prepareNocoData (called above) skips DateTime offset
      // normalization for inserts, so do DateTime here — mirroring
      // handleValidateBulkInsert. Time is offset-stripped via the field
      // handler's parseUserInput inside prepareNocoData (Oracle + mssql, all
      // insert/update paths), so it needs no inline handling here.
      if (this.isOracle && this.context.api_version !== NcApiVersion.V3) {
        for (const col of columns) {
          const v = insertObj[col.column_name];
          if (v === null || v === undefined) continue;
          if (col.uidt === UITypes.DateTime && dayjs(v).isValid()) {
            insertObj[col.column_name] = this.formatDate(v, col);
          }
        }
      }

      // Read the linked records before any link op runs
      const fireLinkHooks = await captureNestedLinkHooks({
        baseModel: this,
        entries: postInsertLastModifiedEntries,
        req: request,
      });

      // Cap in-flight preInsertOps so many nested LTAR capture SELECTs
      // don't saturate the knex pool. Mutating closures only build
      // .toQuery() strings (no connection), so the cap mainly limits
      // the capture-SELECT side. Resolved strings are handed back to
      // runOps to keep its serial UPDATE/DELETE walk.
      const preInsertResolved = await processConcurrently(
        preInsertOps,
        (f) => f(),
        5,
      );

      // Read before the trx: on MSSQL it would wait on the trx's locks
      const mssqlHasTriggers =
        this.isMssql && this.model.primaryKey
          ? await mssqlTableHasTriggers(this)
          : false;

      // The link writes and the row land together. The mux runs each call on
      // its own, so an external source stays autocommit.
      const trx = this.dbDriver.isExternal
        ? null
        : await this.dbDriver.transaction();
      // `execAndParse` reads meta on the way, which on sqlite would wait on the
      // connection the trx holds; these are raw reads, so run them directly.
      const exec = (qb: Knex.QueryBuilder | string) =>
        trx
          ? this.execAndGetRows(typeof qb === 'string' ? qb : qb.toQuery(), trx)
          : this.execAndParse(qb, null, { raw: true });

      let response;

      try {
        await this.runOps(
          preInsertResolved.map((s) => Promise.resolve(s)),
          trx ?? undefined,
        );

        // Deposit displacement capture for the trace decorator.
        // `displacedRecords` was populated by capture-ops in
        // preInsertOps (SELECTs ran under the concurrency cap above,
        // before runOps walked the resulting UPDATE/DELETE strings serially).
        // Skipped under replay — replay reads from meta.extra, doesn't
        // re-capture.
        if (displacedRecords.length > 0 && !isReplay()) {
          captureForTrace('displacedRecords', displacedRecords);
        }

        // Oracle has no `DEFAULT VALUES` / column-less `VALUES (default)`: an empty
        // insert object compiles to `insert into "t" () values (default)` and fails
        // with ORA-00947. Pin the PK to DEFAULT so it becomes a valid
        // `insert into "t" ("PK") values (DEFAULT)` — other columns take their own
        // defaults; an identity/sequence-trigger PK is generated as usual.
        if (
          this.isOracle &&
          insertObj &&
          Object.keys(insertObj).length === 0 &&
          this.model.primaryKey
        ) {
          insertObj[this.model.primaryKey.column_name] =
            this.dbDriver.raw('DEFAULT');
        }

        const query = this.dbDriver(this.tnPath).insert(insertObj);

        // pg + mssql both support inline RETURNING/OUTPUT — knex's mssql
        // dialect translates `.returning('col as alias')` to
        // `OUTPUT INSERTED.[col] AS [alias]`, returning the same
        // `[{ alias: value }]` shape the downstream extractor expects.
        // Without this, mssql falls into the generic else-branch (shaped
        // for mysql's `insertId`), the new PK gets read as the raw
        // rows-affected count, and `extractCompositePK` returns '' →
        // ERR_INVALID_PK_VALUE.
        if ((this.isPg || this.isMssql) && this.model.primaryKey) {
          query.returning(
            `${this.model.primaryKey.column_name} as ${this.model.primaryKey.id}`,
          );

          if (this.isMssql) {
            // Trigger tables and explicit-IDENTITY inserts can't use the
            // bare OUTPUT INSERTED.* form knex emits — route through the
            // OUTPUT-INTO-table-variable pattern.
            const aiColName =
              this.model.columns?.find((c) => c.ai)?.column_name ?? null;
            const explicitIdentity = mssqlNeedsIdentityInsert(
              [insertObj],
              aiColName,
            );
            if (mssqlHasTriggers || explicitIdentity) {
              const sql = mssqlBuildBulkInsertWithCapture({
                knex: this.dbDriver,
                tnPath: this.tnPath,
                rows: [insertObj],
                pkCols: this.model.primaryKeys ?? [],
                explicitIdentity,
                aliasField: 'id',
              });
              response = await exec(sql);
            } else {
              response = await exec(query);
            }
          } else {
            response = await exec(query);
          }
        }

        const ai = this.model.columns.find((c) => c.ai);

        let ag: Column;
        if (!ai) ag = this.model.columns.find((c) => c.meta?.ag);

        // handle if autogenerated primary key is used
        if (ag) {
          rowId = insertObj[ag.column_name];
          if (!response) await exec(query);
          // The record is read once the trx commits, below
        } else if (
          !response ||
          (typeof response?.[0] !== 'object' && response?.[0] !== null)
        ) {
          if (response?.length) {
            rowId = response[0];
          } else {
            rowId = await exec(query);
            rowId = rowId.id ?? rowId[0]?.insertId ?? rowId;
          }

          if (ai) {
            if (this.isSqlite) {
              // sqlite doesnt return id after insert
              rowId = (
                await exec(
                  this.dbDriver(this.tnPath)
                    .select(ai.column_name)
                    .max(ai.column_name, { as: '__nc_ai_id' }),
                )
              )?.[0]?.__nc_ai_id;
            } else if (this.isSnowflake || this.isDatabricks || this.isOracle) {
              rowId = (
                await exec(
                  this.dbDriver(this.tnPath).max(ai.column_name, {
                    as: '__nc_ai_id',
                  }),
                )
              )?.[0]?.__nc_ai_id;
            }
            // response = await this.readByPk(
            //   id,
            //   false,
            //   {},
            //   { ignoreView: true, getHiddenColumn: true },
            // );
          } else {
            response = data;
          }
        } else if (ai) {
          rowId = Array.isArray(response)
            ? response?.[0]?.[ai.id]
            : response?.[ai.id];
        }
        rowId = this.extractCompositePK({ ai, ag, rowId, insertObj });
        // when auto generated (with default) pk columns
        if (!rowId && response.length === 1) {
          if (this.model.primaryKeys.length === 1) {
            rowId = response[0][this.model.primaryKeys[0].id];
          } else {
            const responseWithColumnTitle = Object.keys(response[0]).reduce(
              (res, colId) => {
                const col = this.model.columns.find((c) => c.id === colId);
                res[col.title] = response[0][colId];
                return res;
              },
              {},
            );
            rowId = this.extractPksValues(responseWithColumnTitle, true);
          }
        }

        await this.runOps(
          postInsertOps.map((f) => f(rowId, trx ?? undefined)),
          trx ?? undefined,
        );

        await trx?.commit();
      } catch (e) {
        await trx?.rollback();
        throw e;
      }

      // Committed: queued before the readback, which can throw after the write.
      if (rowId !== null && rowId !== undefined) {
        await this.trackSearchIndexWritten([rowId]);
      }

      for (const op of postCommitOps) {
        try {
          await op(rowId);
        } catch (e) {
          this.logger.error('Failed to dispatch post-commit op', e);
        }
      }

      // batch-fetch display values and write link audits
      try {
        if (
          postInsertAuditEntries.length &&
          (await this.isDataAuditEnabled())
        ) {
          // Resolve rowId for entries that reference the inserted row
          const resolvedEntries = postInsertAuditEntries.map((entry) => ({
            ...entry,
            rowId: entry.rowIdIsInsertedRow ? rowId : entry.rowId,
            refRowId: entry.refRowIdIsInsertedRow ? rowId : entry.refRowId,
          }));

          // Pre-resolve LTAR display value overrides per unique columnId.
          // When no LTAR in the batch carries `fk_display_value_column_id`
          // we skip threading `displayColumn` entirely — values fall back to
          // the table's primary value (pre-override behavior).
          const { refByColId, hasAny } =
            await this.resolveLtarOverrideColsForBatch(resolvedEntries);

          const refDisplayColFor = (entry: (typeof resolvedEntries)[number]) =>
            hasAny && entry.columnId
              ? refByColId.get(entry.columnId)
              : undefined;

          const dvProps: {
            model: Model;
            id: any;
            displayColumn?: Column;
          }[] = [];
          for (const entry of resolvedEntries) {
            dvProps.push({ model: entry.model, id: entry.rowId });
            dvProps.push({
              model: entry.refModel,
              id: entry.refRowId,
              displayColumn: refDisplayColFor(entry),
            });
          }
          const dvMap = await this.fetchDisplayValueMap(dvProps);

          // Write audits with per-entry isolation
          for (const entry of resolvedEntries) {
            const displayValue = dvMap.get(
              displayValueMapKey({ model: entry.model, id: entry.rowId }),
            );
            const refDisplayValue = dvMap.get(
              displayValueMapKey({
                model: entry.refModel,
                id: entry.refRowId,
                displayColumn: refDisplayColFor(entry),
              }),
            );

            try {
              await Audit.insert(
                await generateAuditV1Payload<DataLinkPayload>(
                  entry.opType ?? AuditV1OperationTypes.DATA_LINK,
                  {
                    context: {
                      ...this.context,
                      source_id: entry.model.source_id,
                      fk_model_id: entry.model.id,
                      row_id: this.extractPksValues(
                        entry.rowId,
                        true,
                      ) as string,
                    },
                    details: {
                      table_title: entry.model.title,
                      ref_table_title: entry.refModel.title,
                      link_field_title: entry.columnTitle,
                      link_field_id: entry.columnId,
                      row_id: entry.rowId,
                      ref_row_id: entry.refRowId,
                      display_value: displayValue,
                      ref_display_value: refDisplayValue,
                      type: entry.type,
                    },
                    req: entry.req,
                  },
                ),
              );
            } catch (e) {
              logger.error(
                `[nestedInsert] audit write failed: ${e.message}`,
                e.stack,
              );
            }
          }
        }
      } catch (e) {
        logger.error(
          `[nestedInsert] audit batch failed: ${e.message}`,
          e.stack,
        );
      }

      // update lastModified for linked tables (independent of audit success)
      try {
        for (const entry of postInsertLastModifiedEntries) {
          await this.updateLastModified({
            model: entry.model,
            rowIds: [rowId],
            cookie: entry.req,
            updatedColIds: [entry.col.id],
          });

          const refTableLinkColumnId = (
            await extractCorrespondingLinkColumn(this.context, {
              ltarColumn: entry.col,
              referencedTable: entry.refBaseModel.model,
            })
          )?.id;

          await entry.refBaseModel.updateLastModified({
            model: entry.refModel,
            rowIds: entry.nestedData,
            cookie: entry.req,
            updatedColIds: [refTableLinkColumnId],
          });
        }
      } catch (e) {
        logger.error(
          `[nestedInsert] lastModified failed: ${e.message}`,
          e.stack,
        );
      }

      await broadcastNestedLinkRefRows(postInsertLastModifiedEntries);

      // Autocommit: the links are written, so this fires now
      await fireLinkHooks();

      if (this.model.primaryKey && rowId !== null && rowId !== undefined) {
        response = await this.readRecord({
          idOrRecord: rowId,
          validateFormula: false,
          ignoreView: true,
          getHiddenColumn: true,
          source,
          ignoreRls: true,
          // Skip public-viewer email redaction during this read — afterInsert
          // fires the webhook with full emails, then we redact `response` in
          // place below before returning to the API caller.
          skipPublicRedaction: true,
        });
      }

      // Check if the inserted row is visible under the user's RLS policy
      const rlsConditions = await this.getRlsConditions();
      if (rlsConditions.length && response) {
        const isVisible = await this.exist(
          this.extractPksValues(response, true),
        );
        if (!isVisible) response.__nc_rls_hidden = true;
      }

      await this.afterInsert({
        data: response,
        req: request,
        insertData: data,
      });

      // The read above is internal; a public caller gets a public re-read, so
      // formula values derived from users carry no emails either.
      if (this.context?.is_public && response) {
        const rlsHidden = response.__nc_rls_hidden;
        response = await this.readRecord({
          idOrRecord: rowId,
          validateFormula: false,
          ignoreView: true,
          getHiddenColumn: true,
          source,
          ignoreRls: true,
        });
        if (response && rlsHidden) response.__nc_rls_hidden = true;
      }

      // Counterpart to `skipPublicRedaction: true` above — restore the
      // public-viewer redaction on the response after the webhook has fired.
      await this.redactPublicForResponse(response);

      await this.statsUpdate({
        count: 1,
      });

      return response;
    } catch (e) {
      await handleConstraintError({ error: e, baseModel: this });
      throw e;
    }
  }

  extractCompositePK({
    ai,
    ag,
    rowId,
    insertObj,
    force = false,
  }: {
    ai: Column<any>;
    ag: Column<any>;
    rowId;
    insertObj: Record<string, any>;
    force?: boolean;
  }) {
    // handle if composite primary key is used along with ai or ag
    if (ag) {
      return insertObj[ag.column_name] ?? rowId;
    } else if (ai && (force || this.model.primaryKeys?.length > 1)) {
      // generate object with ai column and rest of the primary keys
      const pkObj = {};
      for (const pk of this.model.primaryKeys) {
        const key = pk.title;
        if (ai && pk.id === ai.id && !(rowId === null || rowId === undefined)) {
          pkObj[key] = rowId;
        } else {
          pkObj[key] = insertObj[pk.column_name] ?? null;
        }
      }
      rowId = pkObj;
    } else if (!ai && !ag && insertObj) {
      // handle if primary key is not ai or ag
      if (this.model.primaryKeys.length === 1) {
        // Prefer the value supplied in the insert payload; fall back to the
        // DB-returned `rowId` when the PK is database-generated but not flagged
        // `ai`/`ag` in meta (e.g. a sqlite AUTOINCREMENT `id` whose meta lacks
        // the `ai` flag) — otherwise the inserted PK is lost (returns null),
        // which silently breaks `onInsertedPks` consumers like LTAR import.
        return insertObj[this.model.primaryKey.column_name] ?? rowId ?? null;
      } else {
        return this.model.primaryKeys.reduce((acc, pk) => {
          acc[pk.title] = insertObj[pk.column_name] ?? null;
          return acc;
        }, {});
      }
    }

    return rowId;
  }

  async prepareNestedLinkQb(param: {
    nestedCols: Column[];
    data: Record<string, any>;
    insertObj: Record<string, any>;
    req: NcRequest;
    rejectLinkTakeover?: boolean;
  }) {
    return new NestedLinkPreparator().prepareNestedLinkQb(this, param);
  }

  /**
   * Batch-find existing records by merge field values.
   * Returns raw DB rows with column_name keys.
   */
  public async findByMergeFields(
    mergeColumns: Column[],
    mergeValuesPerRecord: unknown[][],
  ): Promise<Record<string, any>[]> {
    if (mergeValuesPerRecord.length === 0) return [];

    await this.model.getColumns();

    const mergeColNames = mergeColumns.map((col) => col.column_name);

    // Deduplicate merge value tuples
    const seen = new Set<string>();
    const uniqueTuples: unknown[][] = [];
    for (const tuple of mergeValuesPerRecord) {
      const key = tuple
        .map((v) => (v === null ? '\0NULL\0' : String(v)))
        .join('\0SEP\0');
      if (!seen.has(key)) {
        seen.add(key);
        uniqueTuples.push(tuple);
      }
    }

    // Build query: WHERE (col1 = ? AND col2 = ?) OR (col1 = ? AND col2 = ?) ...
    const qb = this.dbDriver(this.tnPath);

    qb.where((builder) => {
      for (const tuple of uniqueTuples) {
        builder.orWhere((inner) => {
          for (let i = 0; i < mergeColNames.length; i++) {
            if (tuple[i] === null || tuple[i] === undefined) {
              inner.whereNull(mergeColNames[i]);
            } else {
              inner.where(mergeColNames[i], tuple[i]);
            }
          }
        });
      }
    });

    // Trashed rows must not match
    const softDeleteFilter = await this.getSoftDeleteFilter();
    if (softDeleteFilter) qb.where(softDeleteFilter);

    // Only select PKs + merge columns (minimal data needed)
    const selectCols = [
      ...this.model.primaryKeys.map((pk) => pk.column_name),
      ...mergeColNames,
    ];
    qb.select(selectCols);

    return await qb;
  }

  async bulkUpsert(
    datas: any[],
    {
      chunkSize = 100,
      cookie,
      raw = false,
      foreign_key_checks = true,
      undo = false,
      mergeColumns,
      throwOnDuplicate = false,
      typecast = false,
      apiVersion,
      onUpsertSplit,
      triggerLinkUpdateHooks = false,
    }: {
      chunkSize?: number;
      cookie?: any;
      raw?: boolean;
      foreign_key_checks?: boolean;
      undo?: boolean;
      mergeColumns?: Column[];
      throwOnDuplicate?: boolean;
      typecast?: boolean;
      /** V3 honours inline link fields; earlier versions ignore them. */
      apiVersion?: NcApiVersion;
      /**
       * Reports which pks were matched-and-updated. The return value merges
       * updates and inserts, so callers that need per-record status (v3
       * `status: inserted | updated`) can't derive it otherwise.
       */
      onUpsertSplit?: (split: { updatedPks: string[] }) => void;
      /** Fire update hooks on the records the inline links change — user writes only */
      triggerLinkUpdateHooks?: boolean;
    } = {},
  ) {
    let trx;
    try {
      const columns = await this.model.getColumns();

      let order = await this.getHighestOrderInTable();

      const insertedDatas = [];
      const updatedDatas = [];

      const aiPkCol = this.model.primaryKeys.find((pk) => pk.ai);
      const agPkCol = this.model.primaryKeys.find((pk) => pk.meta?.ag);

      // Typecast: missing select options are added once, after every row
      // has passed validation, so a rejected batch adds none.
      if (!raw && typecast) {
        const missingOptions = new Map<Column, Set<any>>();
        for (const d of datas) {
          await this.validate(d, columns, { typecast, missingOptions });
        }
        await this.appendCollectedOptions(missingOptions);
      }

      const preparedDatas = raw
        ? datas
        : await Promise.all(
            datas.map(async (d) => {
              if (!typecast) await this.validate(d, columns);
              return this.model.mapAliasToColumn(
                d,
                this.clientMeta,
                this.dbDriver,
                columns,
              );
            }),
          );

      // Link columns are virtual, so `mapAliasToColumn` strips them from the
      // prepared rows — the values survive only on the originals. The split
      // below shuffles prepared rows into toInsert/toUpdate, so key the
      // originals by prepared-object identity to find them again afterwards.
      const originalByPrepared = new Map<any, any>();
      preparedDatas.forEach((prepared, i) =>
        originalByPrepared.set(prepared, datas[i]),
      );

      const toInsert = [];
      const toUpdate = [];

      let existingRecords: Record<string, any>[] = [];
      // Matched rows as sent, for the signal below: their stored values are known only later.
      const sentUpdates: Record<string, any>[] = [];

      if (mergeColumns?.length) {
        // --- Merge-field-based matching ---
        const mergeColNames = mergeColumns.map((col) => col.column_name);

        // Extract merge values from each prepared record
        const mergeValuesPerRecord = preparedDatas.map((data) =>
          mergeColNames.map((cn) => data[cn]),
        );

        // Batch lookup: find all existing records matching any merge-value tuple
        const mergeMatchedRecords = await this.findByMergeFields(
          mergeColumns,
          mergeValuesPerRecord,
        );

        // Build a lookup map: stringified merge values → matched records
        const existingMap = new Map<string, Record<string, any>[]>();
        for (const record of mergeMatchedRecords) {
          const key = mergeColNames
            .map((cn) => {
              const v = record[cn];
              return v === null || v === undefined ? '\0NULL\0' : String(v);
            })
            .join('\0SEP\0');
          if (!existingMap.has(key)) {
            existingMap.set(key, [record]);
          } else {
            existingMap.get(key).push(record);
          }
        }

        for (let i = 0; i < preparedDatas.length; i++) {
          const data = preparedDatas[i];
          const key = mergeColNames
            .map((cn) => {
              const v = data[cn];
              return v === null || v === undefined ? '\0NULL\0' : String(v);
            })
            .join('\0SEP\0');
          const matchedRecords = existingMap.get(key);

          if (matchedRecords?.length > 1 && throwOnDuplicate) {
            NcError.get(this.context).invalidRequestBody(
              `Multiple records match fieldsToMergeOn [${mergeColNames.join(
                ', ',
              )}] — the combination must uniquely identify at most one record`,
            );
          }

          const existingRecord = matchedRecords?.[0];

          if (existingRecord) {
            // Inject the PK from the existing record so the update WHERE clause works
            for (const pk of this.model.primaryKeys) {
              data[pk.column_name] = existingRecord[pk.column_name];
            }
            if (abuseSignalsActive()) sentUpdates.push({ ...data });
            await this.prepareNocoData(data, false, cookie, undefined, {
              skipXssSignal: true,
            });
            toUpdate.push(data);
          } else {
            await this.prepareNocoData(data, true, cookie, null, {
              ncOrder: order,
              undo,
            });
            order = order?.plus(1);
            toInsert.push(data);
          }
        }

        // Re-fetch full records for audit/webhook callbacks (merge lookup only returns PK + merge cols)
        if (toUpdate.length > 0) {
          const updatePks = toUpdate.map((d) => this.extractPksValues(d, true));
          existingRecords = await this.chunkList({ pks: updatePks });
        }
      } else {
        // --- Original PK-based matching ---
        const dataWithPks = [];
        const dataWithoutPks = [];

        for (const data of preparedDatas) {
          const pkValues = this.extractPksValues(data, true);
          if (pkValues !== 'N/A' && pkValues !== undefined) {
            dataWithPks.push({ pk: pkValues, data });
          } else {
            await this.prepareNocoData(data, true, cookie, null, {
              ncOrder: order,
              undo,
            });
            order = order?.plus(1);
            dataWithoutPks.push(data);
          }
        }

        // Check which records with PKs exist in the database (active records)
        const dbRecords = await this.chunkList({
          pks: dataWithPks.map((v) => v.pk),
        });

        const existingPkSet = new Set(
          dbRecords.map((r) => this.extractPksValues(r, true)),
        );

        // Also check for trashed records — their PKs still physically exist
        // so an INSERT with the same PK would fail with a duplicate key error.
        // When a PK matches a trashed record, strip the PK and insert as a new record.
        const trashedRecords = await this.chunkList({
          pks: dataWithPks.map((v) => v.pk),
          deletedOnly: true,
        });

        const trashedPkSet = new Set(
          trashedRecords.map((r) => this.extractPksValues(r, true)),
        );

        toInsert.push(...dataWithoutPks);

        for (const { pk, data } of dataWithPks) {
          if (existingPkSet.has(pk)) {
            if (abuseSignalsActive()) sentUpdates.push({ ...data });
            await this.prepareNocoData(data, false, cookie, undefined, {
              skipXssSignal: true,
            });
            toUpdate.push(data);
          } else if (trashedPkSet.has(pk)) {
            // PK belongs to a trashed record — strip the PK and insert as a new record.
            // The old PK is still physically occupied; a fresh auto-generated PK avoids conflicts.
            for (const pkCol of this.model.primaryKeys) {
              delete data[pkCol.column_name];
              delete data[pkCol.title];
            }
            await this.prepareNocoData(data, true, cookie, null, {
              ncOrder: order,
              undo,
            });
            order = order?.plus(1);
            toInsert.push(data);
          } else {
            await this.prepareNocoData(data, true, cookie, null, {
              ncOrder: order,
              undo,
            });
            order = order?.plus(1);
            // const insertObj = this.handleValidateBulkInsert(data, columns);
            toInsert.push(data);
          }
        }

        // Pre-update snapshot for the after-update hooks, as in EE bulkUpsert
        if (toUpdate.length > 0) {
          existingRecords = dbRecords;
        }
      }

      this.reportXssInUpserts(cookie, sentUpdates, existingRecords);

      // V3 accepts inline link fields on upsert. Inserted rows reuse the same
      // preparator `bulkInsert` uses; it mutates `insertObj` with the FK for
      // BELONGS_TO / MANY_TO_ONE, so it has to run before the INSERT is built.
      const nestedCols =
        !raw && apiVersion === NcApiVersion.V3
          ? columns.filter((col) => isLinksOrLTAR(col))
          : [];

      const linkPreInsertOps: ((
        trx?: Knex | Knex.Transaction,
      ) => Promise<string>)[] = [];
      const linkPostInsertOpsMap: Record<
        number,
        ((rowId: any, trx?: Knex | Knex.Transaction) => Promise<string>)[]
      > = {};
      const nestedLinkEntries: NestedLinkLastModifiedEntry[] = [];

      if (nestedCols.length) {
        for (let i = 0; i < toInsert.length; i++) {
          const original = originalByPrepared.get(toInsert[i]);
          if (!original) continue;

          const operations = await this.prepareNestedLinkQb({
            nestedCols,
            // The preparator matches link fields by title only; re-key
            // id/column_name payloads so an inserted row honours the same keys
            // a matched row does.
            data: {
              ...original,
              ...extractLinkFieldsByTitle(original, nestedCols),
            },
            insertObj: toInsert[i],
            req: cookie,
          });

          linkPostInsertOpsMap[i] = operations.postInsertOps;
          nestedLinkEntries.push(...operations.postInsertLastModifiedEntries);
          linkPreInsertOps.push(...operations.preInsertOps);
        }
      }

      // Read the linked records before any link op runs
      const fireLinkHooks = triggerLinkUpdateHooks
        ? await captureNestedLinkHooks({
            baseModel: this,
            entries: nestedLinkEntries,
            req: cookie,
          })
        : null;

      trx = await this.dbDriver.transaction();

      if (linkPreInsertOps.length) {
        await this.runOps(
          linkPreInsertOps.map((f) => f(trx)),
          trx,
        );
      }

      const updatedPks = [];

      if (toUpdate.length > 0) {
        for (const data of toUpdate) {
          if (!raw) await this.validate(data, columns);
          const pkValues = this.extractPksValues(data, true);
          updatedPks.push(pkValues);
          const wherePk = await this._wherePk(pkValues, true);
          // mssql: drop PK keys from the SET — IDENTITY columns reject
          // any UPDATE including same-value writes (error 8102).
          const dataToUpdate = this.isMssql
            ? Object.fromEntries(
                Object.entries(data).filter(([k]) => !(k in wherePk)),
              )
            : data;
          await trx(this.tnPath)
            .update(jsonSafeRow(dataToUpdate))
            .where(wherePk);
        }
      }

      // Matched rows get replace semantics, the same as PATCH: the sent link
      // set becomes the row's link set.
      const linkUpdateDatas = [];

      if (nestedCols.length && toUpdate.length) {
        for (const data of toUpdate) {
          const original = originalByPrepared.get(data);
          if (!original) continue;

          const linkFields = extractLinkFieldsByTitle(original, nestedCols);

          // `null` is not a link value — only `[]` clears. Drop it so the row's
          // links stay untouched, matching PATCH.
          for (const title of Object.keys(linkFields)) {
            if (linkFields[title] == null) delete linkFields[title];
          }

          if (!Object.keys(linkFields).length) continue;

          linkUpdateDatas.push({
            ...this.model.primaryKeys.reduce((acc, pk) => {
              acc[pk.title] = data[pk.column_name];
              return acc;
            }, {}),
            ...linkFields,
          });
        }
      }

      // Everywhere but sqlite the link writes join `trx`, so a rejected link id
      // rolls the field writes back with it. sqlite's pool is a single
      // connection, and in CE a meta source shares it with `Noco.ncMeta`, so
      // there the link writer's own queries would wait on the connection `trx`
      // is holding — a deadlock that only ends at the 60s acquire timeout.
      // Those links are written after the commit instead, giving up atomicity.
      // TODO: drop the split once the sqlite pool can hand out a second
      // connection.
      const deferLinkUpdates = this.isSqlite;

      if (linkUpdateDatas.length && !deferLinkUpdates) {
        await this.updateLTARCols({
          datas: linkUpdateDatas,
          cookie,
          trx,
          triggerUpdateHooks: triggerLinkUpdateHooks,
        });
      }

      if (toInsert.length > 0) {
        if (!foreign_key_checks) {
          if (this.isPg) {
            await trx.raw('set session_replication_role to replica;');
          } else if (this.isMySQL) {
            await trx.raw('SET foreign_key_checks = 0;');
          }
        }
        let responses;

        if (this.isSqlite || this.isMySQL) {
          responses = [];

          for (const insertData of toInsert) {
            const query = trx(this.tnPath).insert(insertData);
            let id = (await query)[0];

            if (agPkCol) {
              id = insertData[agPkCol.column_name];
            }

            responses.push(
              this.extractCompositePK({
                rowId: id,
                ai: aiPkCol,
                ag: agPkCol,
                insertObj: insertData,
                force: true,
              }) || insertData,
            );
          }
        } else {
          // Use the `'col as alias'` string-array form, NOT the plain-object
          // form — knex's mssql dialect silently drops the plain object and
          // emits a bare `OUTPUT` keyword (T-SQL "Incorrect syntax near
          // 'values'"). The string form compiles to `RETURNING "col" AS
          // "alias"` on pg and `OUTPUT inserted.[col] AS [alias]` on mssql.
          // (The object-array form `[{alias: col}]` works at runtime too
          // but isn't in knex's TS signature.)
          const returningSpec = this.model.primaryKeys.map(
            (col) => `${col.column_name} as ${col.title}`,
          );

          if (!raw && this.isMssql && toInsert.length) {
            // MSSQL bulk path — uses the OUTPUT-INTO-table-variable pattern
            // that's safe across all three quirks (triggers, IDENTITY_INSERT,
            // 2100-param cap). See `mssql-insert-sql.ts` for the SQL shape.
            const chunk = mssqlChunkSize(toInsert, chunkSize);
            const aiColName =
              this.model.columns?.find((c) => c.ai)?.column_name ?? null;
            const explicitIdentity = mssqlNeedsIdentityInsert(
              toInsert,
              aiColName,
            );
            const hasTriggers = await mssqlTableHasTriggers(this);

            if (!hasTriggers && !explicitIdentity) {
              responses = await trx
                .batchInsert(this.tnPath, toInsert, chunk)
                .returning(returningSpec.length ? returningSpec : '*');
            } else {
              responses = [];
              for (let i = 0; i < toInsert.length; i += chunk) {
                const slice = toInsert.slice(i, i + chunk);
                const sql = mssqlBuildBulkInsertWithCapture({
                  knex: this.dbDriver,
                  tnPath: this.tnPath,
                  rows: slice,
                  pkCols: this.model.primaryKeys ?? [],
                  explicitIdentity,
                });
                const result: any = await trx.raw(sql);
                const rows: any[] = Array.isArray(result)
                  ? result
                  : result?.rows ?? result?.recordset ?? [];
                responses.push(...rows);
              }
            }
          } else if (
            !raw &&
            this.isOracle &&
            toInsert.length &&
            this.model.primaryKeys?.length
          ) {
            const pkCols = this.model.primaryKeys;
            const rows = await trx
              .batchInsert(this.tnPath, toInsert, chunkSize)
              .returning(pkCols.map((c) => c.column_name));
            responses = ((rows ?? []) as any[]).map((r) =>
              pkCols.reduce((acc, c) => {
                acc[c.title] = coerceOracleReturnedPk(r[c.column_name], c);
                return acc;
              }, {}),
            );
          } else {
            responses =
              !raw && this.isPg
                ? await trx
                    .batchInsert(this.tnPath, toInsert, chunkSize)
                    .returning(returningSpec.length ? returningSpec : '*')
                : await trx.batchInsert(this.tnPath, toInsert, chunkSize);
          }
        }

        if (!foreign_key_checks) {
          if (this.isPg) {
            await trx.raw('set session_replication_role to origin;');
          } else if (this.isMySQL) {
            await trx.raw('SET foreign_key_checks = 1;');
          }
        }
        insertedDatas.push(...responses);

        // Inserted rows only get their pk here, so the link writes that need it
        // run now — still inside `trx`, matching bulkInsert's ordering.
        for (let i = 0; i < responses.length; i++) {
          const ops = linkPostInsertOpsMap[i];
          if (!ops?.length) continue;

          const rowId = this.extractCompositePK({
            rowId: responses[i][this.model.primaryKey?.title],
            ai: aiPkCol,
            ag: agPkCol,
            insertObj: toInsert[i],
          });

          await this.runOps(
            ops.map((f) => f(rowId, trx)),
            trx,
          );
        }
      }

      await trx.commit();
      // Transaction is finalized; clear the reference so a post-commit
      // failure below can't trigger rollback() on an already-closed trx.
      trx = null;

      if (linkUpdateDatas.length && deferLinkUpdates) {
        await this.updateLTARCols({
          datas: linkUpdateDatas,
          cookie,
          triggerUpdateHooks: triggerLinkUpdateHooks,
        });
      }

      await broadcastNestedLinkRefRows(nestedLinkEntries);

      await fireLinkHooks?.();

      const updatedRecords = await this.chunkList({
        pks: updatedPks,
      });
      updatedDatas.push(...updatedRecords);

      const insertedPks = insertedDatas.map((d) =>
        this.extractPksValues(d, true),
      );
      // Insert order — callers map inserted rows back to their input by index
      const insertedDataList =
        insertedDatas.length > 0
          ? this.orderRowsByPks(
              await this.chunkList({ pks: insertedPks }),
              insertedPks,
            )
          : [];

      const updatedDataList =
        updatedDatas.length > 0
          ? await this.chunkList({
              pks: updatedDatas.map((d) => this.extractPksValues(d, true)),
            })
          : [];

      // Per-row outcomes for `recordBulkUpsert` undo. mergeColumns
      // mode is V3-only and not user-undoable. NOT gated on isReplay
      // — redo's `runInChildTraceScope` relies on this firing inside
      // the replay scope to rotate fresh `meta.extra.upsertChanges`.
      if (
        isTraceActive() &&
        !mergeColumns?.length &&
        (toUpdate.length || insertedDataList.length)
      ) {
        const upsertChanges: Array<
          | {
              kind: 'update';
              pk: string | number;
              prev: Record<string, unknown>;
            }
          | { kind: 'insert'; pk: string | number }
        > = [];

        if (toUpdate.length && existingRecords.length) {
          const prevByPk = new Map<string, Record<string, unknown>>();
          for (const r of existingRecords) {
            prevByPk.set(String(this.extractPksValues(r, true)), r);
          }
          for (const u of toUpdate) {
            const pk = this.extractPksValues(u, true);
            const prev = prevByPk.get(String(pk));
            if (prev) upsertChanges.push({ kind: 'update', pk, prev });
          }
        }

        for (const inserted of insertedDataList) {
          upsertChanges.push({
            kind: 'insert',
            pk: this.extractPksValues(inserted, true),
          });
        }

        if (upsertChanges.length) {
          captureForTrace('upsertChanges', upsertChanges);
        }
      }

      if (insertedDatas.length === 1) {
        await this.afterInsert({
          data: insertedDataList[0],
          req: cookie,
          insertData: datas[0],
        });

        await this.statsUpdate({
          count: insertedDataList.length,
        });
      } else if (insertedDatas.length > 1) {
        await this.afterBulkInsert(insertedDataList, cookie);

        await this.statsUpdate({
          count: insertedDataList.length,
        });
      }

      if (updatedDataList.length === 1) {
        await this.afterUpdate(
          existingRecords[0],
          updatedDataList[0],
          cookie,
          datas[0],
        );
      } else {
        await this.afterBulkUpdate(existingRecords, updatedDataList, cookie);
      }

      onUpsertSplit?.({ updatedPks: updatedPks.map((pk) => String(pk)) });

      return [...updatedDataList, ...insertedDataList];
    } catch (e) {
      await trx?.rollback();
      await handleUniqueConstraintError({ error: e, baseModel: this });
      await handleConstraintError({ error: e, baseModel: this });
      throw e;
    }
  }

  async chunkList(args: {
    pks: string[];
    chunkSize?: number;
    apiVersion?: NcApiVersion;
    args?: Record<string, any>;
    ignoreRls?: boolean;
    extractOnlyPrimaries?: boolean;
    deletedOnly?: boolean;
    fk_display_value_column_id?: string | null;
  }) {
    const { pks, chunkSize = 1000 } = args;

    const data = [];

    const chunkedPks = chunkArray(pks, chunkSize);

    const { ast } = await getAst(this.context, {
      model: this.model,
      query: args.args || {},
      extractOnlyPrimaries: args.extractOnlyPrimaries,
      fk_display_value_column_id: args.fk_display_value_column_id,
    });

    for (const chunk of chunkedPks) {
      let chunkData = await this.list(
        {
          pks: chunk.join(','),
          apiVersion: args.apiVersion,
          ...(args.args || {}),
        },
        {
          limitOverride: chunk.length,
          ignoreViewFilterAndSort: true,
          ignoreRls: args.ignoreRls,
          deletedOnly: args.deletedOnly,
        },
      );
      chunkData = await nocoExecute(ast, chunkData, {}, args.args || {});
      data.push(...chunkData);
    }

    return data;
  }

  /** `chunkList` re-reads rows in list order — put them back in `pks` order. */
  protected orderRowsByPks(rows: Record<string, any>[], pks: string[]) {
    const byPk = new Map(
      rows.map((r) => [String(this.extractPksValues(r, true)), r]),
    );
    return pks.map((pk) => byPk.get(String(pk))).filter(Boolean);
  }

  async handleValidateBulkInsert(
    d: Record<string, any>,
    columns?: Column[],
    params: {
      allowSystemColumn: boolean;
      undo: boolean;
      typecast: boolean;
      byTitleOrId?: boolean;
    } = {
      allowSystemColumn: false,
      undo: false,
      typecast: false,
    },
  ) {
    const { allowSystemColumn } = params;
    const cols = columns || (await this.model.getColumns());
    const insertObj = {};

    for (let i = 0; i < cols.length; ++i) {
      const col = cols[i];

      if (col.title in d || col.id in d) {
        if (
          isCreatedOrLastModifiedTimeCol(col) ||
          isCreatedOrLastModifiedByCol(col)
        ) {
          NcError.get(this.context).badRequest(
            `Column "${col.title}" is auto generated and cannot be updated`,
          );
        }

        if (isVirtualCol(col) && !isLinksOrLTAR(col)) {
          NcError.get(this.context).badRequest(
            `Column "${col.title}" is virtual and cannot be updated`,
          );
        }

        if (col.system && !allowSystemColumn) {
          let shouldThrow = true;

          // allow updating order column during undo operation
          if (col.uidt === UITypes.Order && params.undo) {
            shouldThrow = false;
          }
          // allow updating self link column (system counter part)
          else if (isSelfLinkCol(col)) {
            shouldThrow = false;
          }

          if (shouldThrow) {
            NcError.get(this.context).badRequest(
              `Column "${col.title}" is system column and cannot be updated`,
            );
          }
        }

        if (!allowSystemColumn && col.readonly) {
          NcError.get(this.context).badRequest(
            `Column "${col.title}" is readonly column and cannot be updated`,
          );
        }
      }

      // populate pk columns
      if (col.pk) {
        if (col.meta?.ag && !(d[col.title] ?? d[col.id])) {
          if (d[col.id]) {
            d[col.title] = d[col.id];
          } else {
            d[col.title] =
              col.meta?.ag === 'nc' ? `rc_${nanoidv2()}` : uuidv4();
          }
        }
      }

      // map alias to column
      if (!isVirtualCol(col)) {
        let val = params.byTitleOrId
          ? !ncIsUndefined(d?.[col.title])
            ? d?.[col.title]
            : d?.[col.id]
          : !ncIsUndefined(d?.[col.column_name])
          ? d?.[col.column_name]
          : !ncIsUndefined(d?.[col.title])
          ? d?.[col.title]
          : d?.[col.id];
        if (val !== undefined && this.context.api_version !== NcApiVersion.V3) {
          if (col.uidt === UITypes.Attachment && typeof val !== 'string') {
            val = JSON.stringify(val);
          }
          if (col.uidt === UITypes.DateTime && dayjs(val).isValid()) {
            val = this.formatDate(val, col);
          }
          insertObj[sanitize(col.column_name)] = val;
        } else if (val !== undefined) {
          insertObj[sanitize(col.column_name)] = val;
        }
      }

      await this.validateOptions(col, insertObj);

      // validate data
      if (col?.meta?.validate && col?.validate) {
        const validate = col.getValidators();
        const cn = col.column_name;
        const columnTitle = col.title;
        if (validate) {
          await validateFuncOnColumn({
            column: col,
            value:
              insertObj?.[cn] ??
              insertObj?.[columnTitle] ??
              insertObj?.[col.id],
            apiVersion: this.context.api_version,
            customValidators: customValidators as any,
          });
        }
      }
    }
    return insertObj;
  }

  // Helper method to format date
  private formatDate(val: string, col?: Column): Knex.Raw | string {
    const { isMySQL, isSqlite, isPg, isMssql } = this.clientMeta;
    if (val.indexOf('-') < 0 && val.indexOf('+') < 0 && val.slice(-1) !== 'Z') {
      // if no timezone is given,
      // then append +00:00 to make it as UTC
      val += '+00:00';
    }
    if (this.isOracle) {
      // Oracle parses string binds with the session NLS formats pinned at
      // connection time ('YYYY-MM-DD HH24:MI:SS[.FF]'), which carry no offset
      // token — the generic `+00:00` suffix raises ORA-01830/ORA-01861. Emit
      // the UTC wall-clock offset-less. DATE has second precision (a fractional
      // part raises ORA-01830); TIMESTAMP accepts `.SSS` via the FF token, so
      // keep sub-second data there. Mirrors DateTimeOracleHandler.parseUserInput.
      const dt = (col?.dt || '').toLowerCase();
      return dayjs(val)
        .utc()
        .format(
          dt === 'date' ? 'YYYY-MM-DD HH:mm:ss' : 'YYYY-MM-DD HH:mm:ss.SSS',
        );
    }
    if (isMssql) {
      // T-SQL `datetime` / `datetime2` types reject the `+00:00` offset
      // suffix ("Conversion failed when converting date and/or time from
      // character string"). NocoDB stores UTC wall-clock without TZ for
      // mssql, so strip the offset after computing the UTC instant —
      // mirrors `DateTimeMssqlHandler.parseUserInput`.
      return dayjs(val).utc().format('YYYY-MM-DD HH:mm:ss');
    }
    if (isMySQL) {
      // first convert the value to utc
      // from UI
      // e.g. 2022-01-01 20:00:00Z -> 2022-01-01 20:00:00
      // from API
      // e.g. 2022-01-01 20:00:00+08:00 -> 2022-01-01 12:00:00
      // if timezone info is not found - considered as utc
      // e.g. 2022-01-01 20:00:00 -> 2022-01-01 20:00:00
      // if timezone info is found
      // e.g. 2022-01-01 20:00:00Z -> 2022-01-01 20:00:00
      // e.g. 2022-01-01 20:00:00+00:00 -> 2022-01-01 20:00:00
      // e.g. 2022-01-01 20:00:00+08:00 -> 2022-01-01 12:00:00
      // then we use CONVERT_TZ to convert that in the db timezone
      return this.dbDriver.raw(`CONVERT_TZ(?, '+00:00', @@GLOBAL.time_zone)`, [
        dayjs(val).utc().format('YYYY-MM-DD HH:mm:ss'),
      ]);
    } else if (isSqlite) {
      // convert to UTC
      // e.g. 2022-01-01T10:00:00.000Z -> 2022-01-01 04:30:00.000+00:00
      return dayjs(padShortFraction(val))
        .utc()
        .format('YYYY-MM-DD HH:mm:ss.SSSZ');
    } else if (isPg) {
      // convert to UTC
      // e.g. 2023-01-01T12:00:00.000Z -> 2023-01-01 12:00:00.000+00:00
      // then convert to db timezone
      return this.dbDriver.raw(`? AT TIME ZONE CURRENT_SETTING('timezone')`, [
        formatPgDateTime(val, col),
      ]);
    } else {
      // e.g. 2023-01-01T12:00:00.000Z -> 2023-01-01 12:00:00+00:00
      return dayjs(val).utc().format('YYYY-MM-DD HH:mm:ssZ');
    }
  }

  async bulkInsert(
    datas: any[],
    params?: {
      chunkSize?: number;
      cookie?: NcRequest;
      foreign_key_checks?: boolean;
      skip_hooks?: boolean;
      raw?: boolean;
      insertOneByOneAsFallback?: boolean;
      isSingleRecordInsertion?: boolean;
      allowSystemColumn?: boolean;
      typecast?: boolean;
      undo?: boolean;
      apiVersion?: NcApiVersion;
      onInsertedPks?: (pks: (string | number)[]) => void;
      /** Consumed by the EE override to skip per-field edit-permission checks. */
      skipPermissionCheck?: boolean;
      /** Trusted internal copy paths only — see `prepareNocoData`. */
      skipAttachmentOwnershipCheck?: boolean;
      /** Trusted internal copy paths only — see `prepareNocoData`. */
      keepSystemTimestamps?: boolean;
      /** Trusted internal copy paths only — see `prepareNocoData`. */
      keepSystemUsers?: boolean;
      /** Fire update hooks on the records the nested links change — user writes only */
      triggerLinkUpdateHooks?: boolean;
      /** Map only these columns (and the pks), by title or id — see `nestedInsert`. */
      formColumns?: Column[];
    },
  ) {
    return await baseModelInsert(this).bulk(datas, params);
  }

  async bulkUpdate(
    datas: any[],
    {
      cookie,
      raw = false,
      throwExceptionIfNotExist = false,
      isSingleRecordUpdation = false,
      allowSystemColumn = false,
      typecast = false,
      apiVersion,
      inlineLinkWrites = false,
      triggerLinkUpdateHooks = false,
      skip_hooks = false,
      skipPermissionCheck = false,
      formColumns,
      conditions,
    }: {
      cookie?: any;
      raw?: boolean;
      throwExceptionIfNotExist?: boolean;
      isSingleRecordUpdation?: boolean;
      allowSystemColumn?: boolean;
      typecast?: boolean;
      apiVersion?: NcApiVersion;
      /**
       * Write inline link fields without opting into the rest of V3, which also
       * reshapes the rows `chunkList` feeds to hooks and audit.
       */
      inlineLinkWrites?: boolean;
      /** Fire update hooks on the records the inline links change — user writes only */
      triggerLinkUpdateHooks?: boolean;
      skip_hooks?: boolean;
      /** Trusted internal copy paths only — see `prepareNocoData`. */
      skipPermissionCheck?: boolean;
      /** Map only these columns (and the pks), by title or id — see `nestedInsert`. */
      formColumns?: Column[];
      /** Per-record `expected` values, checked under a row lock in the write's trx. */
      conditions?: RecordWriteConditionInput[];
    } = {},
  ) {
    let transaction;
    const readChunkSize = 100;
    const profiler = Profiler.start(`base-model/bulkUpdate`);

    try {
      const columns = await this.model.getColumns();

      const writeCondition = conditions?.length
        ? await RecordWriteConditionChecker.prepare(
            this,
            this.context,
            conditions,
            {
              linksAfterCommit:
                this.isSqlite &&
                (apiVersion === NcApiVersion.V3 || inlineLinkWrites),
            },
          )
        : undefined;

      // validate update data
      if (!raw) {
        // Options are added only once every row has passed validation.
        const missingOptions = new Map<Column, Set<any>>();
        for (const d of datas) {
          await this.validate(d, columns, {
            allowSystemColumn,
            typecast,
            missingOptions,
          });
        }
        await this.appendCollectedOptions(missingOptions);
      }

      const mapColumns = formMappingColumns(this.model, formColumns);
      const updateDatas = raw
        ? datas
        : await Promise.all(
            datas.map((d) =>
              this.model.mapAliasToColumn(
                d,
                this.clientMeta,
                this.dbDriver,
                mapColumns ?? columns,
                { byTitleOrId: !!mapColumns },
              ),
            ),
          );

      const prevData = [];
      const newData = [];
      // Hook rows are read as for a signed-in user, so they keep emails.
      const hookReader = this.getNonPublicClone();
      const updatePkValues = [];
      const toBeUpdated = [];
      const pkAndData: { pk: string; data: any }[] = [];

      for (const d of updateDatas) {
        const pkValues = this.extractPksValues(d, true);

        if (!pkValues) {
          if (throwExceptionIfNotExist)
            NcError.get(this.context).recordNotFound(pkValues);
          continue;
        }

        pkAndData.push({ pk: pkValues, data: d });
      }

      const attachmentCols = columns.filter((col) => isAttachment(col));
      let postUpdateOps: (() => Promise<void>)[] = [];

      for (let i = 0; i < pkAndData.length; i += readChunkSize) {
        const chunk = pkAndData.slice(i, i + readChunkSize);
        const pksToRead = chunk.map((v) => v.pk);

        const oldRecordChunkList = await hookReader.chunkList({
          pks: pksToRead,
        });

        // get ast
        const { ast, parsedQuery } = await getAst(this.context, {
          model: this.model,
          query: {},
          extractOnlyPrimaries: false,
        });
        // nocoexecute
        const oldRecords = await nocoExecute(
          ast,
          oldRecordChunkList,
          {},
          parsedQuery,
        );
        const oldRecordsMap = new Map<string, any>(
          oldRecords.map((r) => [this.extractPksValues(r, true), r]),
        );

        for (const { pk, data } of chunk) {
          const oldRecord = oldRecordsMap.get(pk);

          if (!oldRecord) {
            // removed data from error param, record not found message do not use data
            if (throwExceptionIfNotExist)
              NcError.get(this.context).recordNotFound(pk);
            continue;
          }
          await this.prepareNocoData(data, false, cookie, oldRecord, {
            skipPermissionCheck,
          });
          prevData.push(oldRecord);
          if (attachmentCols.length > 0) {
            const attachmentOperation =
              await new AttachmentUrlUploadPreparator().prepareAttachmentUrlUpload(
                this,
                {
                  attachmentCols,
                  data,
                  req: cookie,
                },
              );
            postUpdateOps = postUpdateOps.concat(
              attachmentOperation.postCommitOps.map((ops) => {
                return () => ops(pk);
              }),
            );
          }

          const wherePk = await this._wherePk(pk, true);

          // mssql rejects UPDATEs that touch an IDENTITY column ("Cannot
          // update identity column 'X'", error 8102) even when the new
          // value equals the old. NocoDB never legitimately changes a PK
          // through the update flow, so dropping the PK keys from the
          // payload is safe — only opt in for mssql to avoid churning
          // cached SQL on the other dialects.
          const dataToUpdate = this.isMssql
            ? Object.fromEntries(
                Object.entries(data).filter(([k]) => !(k in wherePk)),
              )
            : data;

          toBeUpdated.push({ d: dataToUpdate, wherePk });

          updatePkValues.push(
            this.extractPksValues(
              {
                ...oldRecord,
                ...data,
              },
              true,
            ),
          );
        }
      }

      const writeLinks = apiVersion === NcApiVersion.V3 || inlineLinkWrites;
      const updateLinks = (trx?: Knex.Transaction) =>
        this.updateLTARCols({
          datas,
          cookie,
          trx,
          triggerUpdateHooks: triggerLinkUpdateHooks && !skip_hooks,
        });

      const trackOldParents = await this.searchIndexOldParents(
        updatePkValues,
        toBeUpdated.flatMap((o) => Object.keys(o.d)),
      );

      transaction = await this.dbDriver.transaction();
      try {
        await writeCondition?.check(transaction);

        if (
          this.model.primaryKeys.length === 1 &&
          (this.isPg || this.isMySQL || this.isSqlite || this.isMssql)
        ) {
          await DBQueryClient.fromKnex(transaction).batchUpdate({
            knex: transaction,
            tnPath: this.tnPath,
            rows: toBeUpdated.map((o) => jsonSafeRow(o.d)),
            pkColumnName: this.model.primaryKey.column_name,
          });
        } else {
          for (const o of toBeUpdated) {
            await transaction(this.tnPath)
              .update(jsonSafeRow(o.d))
              .where(o.wherePk);
          }
        }

        // In the field trx, so a rejected link rolls the fields back too.
        // sqlite's single connection would deadlock on the link writer's reads.
        if (writeLinks && !this.isSqlite) {
          profiler.log('updateLTARCols start');
          await updateLinks(transaction);
        }

        await transaction.commit();
        transaction = null;
      } catch (ex) {
        // Roll back and propagate — silently swallowing here would let the
        // post-update hooks (afterBulkUpdate, etc.) report success on data
        // that was never written.
        await transaction.rollback();
        // Mark finalized so the outer catch can't try to roll back the
        // already-closed trx if a post-commit op throws.
        transaction = null;
        throw ex;
      }
      // Committed: queue before the readbacks below, which can throw.
      await this.trackSearchIndexWritten(updatePkValues);
      await trackOldParents();

      // sqlite: after the commit, so field and link writes aren't atomic
      if (writeLinks && this.isSqlite) {
        profiler.log('updateLTARCols start');
        await updateLinks();
      }

      if (apiVersion === NcApiVersion.V3) {
        profiler.log('postUpdateOps start');
        await Promise.all(
          postUpdateOps.map((ops) =>
            ops().catch((e) =>
              this.logger.error('Failed to dispatch post-commit op', e),
            ),
          ),
        );
        profiler.log('postUpdateOps end');
      }

      const readUpdatedRecords = async (model: BaseModelSqlv2) => {
        const rows = [];
        for (let i = 0; i < updatePkValues.length; i += readChunkSize) {
          const pksChunk = updatePkValues.slice(i, i + readChunkSize);

          const updatedRecordList = await model.list(
            { pks: pksChunk.join(',') },
            { limitOverride: pksChunk.length },
          );

          // get ast
          const { ast, parsedQuery } = await getAst(this.context, {
            model: this.model,
            query: {},
            extractOnlyPrimaries: false,
          });
          // nocoexecute
          const updatedRecords = await nocoExecute(
            ast,
            updatedRecordList,
            {},
            parsedQuery,
          );
          const updatedRecordsMap = new Map(
            updatedRecords.map((record) => [
              this.extractPksValues(record, true),
              record,
            ]),
          );

          for (const pk of pksChunk) {
            if (updatedRecordsMap.has(pk)) {
              rows.push(updatedRecordsMap.get(pk));
            }
          }
        }
        return rows;
      };

      if (!raw) {
        newData.push(...(await readUpdatedRecords(hookReader)));
      }

      if (!raw && !skip_hooks) {
        if (isSingleRecordUpdation) {
          await this.afterUpdate(prevData[0], newData[0], cookie, datas[0]);
        } else {
          await this.afterBulkUpdate(prevData, newData, cookie);
        }
      }
      if (raw || skip_hooks) await this.trackSearchIndexChange(datas);
      profiler.end();
      return raw || hookReader === this
        ? newData
        : await readUpdatedRecords(this);
    } catch (e) {
      if (transaction) await transaction.rollback();
      await handleConstraintError({ error: e, baseModel: this });
      throw e;
    }
  }

  async updateLTARCols({
    datas,
    cookie,
    trx,
    skipSourceBroadcast,
    triggerUpdateHooks = false,
  }: {
    datas: any[];
    cookie: NcRequest;
    trx?: Knex.Transaction;
    /** The caller broadcasts the updated rows itself. */
    skipSourceBroadcast?: boolean;
    /** Fire update hooks on the linked and displaced records — user writes only */
    triggerUpdateHooks?: boolean;
  }) {
    let fireLinkHooks: Awaited<ReturnType<typeof captureLinkHooks>> = null;
    if (triggerUpdateHooks) {
      const rowIds = datas.map((d) => this.extractPksValues(d, true));
      // One change per link field, so partners are read once per field
      const changes: LinkHookChange[] = [];
      for (const col of await this.model.getColumns()) {
        if (!isLinksOrLTAR(col)) continue;
        const replace = new Map<string, unknown[]>();
        const changeRowIds: unknown[] = [];
        datas.forEach((d, i) => {
          const value = getLinkValue(d, col);
          if (value == null) return;
          changeRowIds.push(rowIds[i]);
          replace.set(
            String(rowIds[i]),
            Array.isArray(value) ? value : [value],
          );
        });
        if (!changeRowIds.length) continue;
        const refRowIds = [...replace.values()].flat();
        changes.push({
          column: col,
          rowIds: changeRowIds,
          refRowIds,
          linkedRefRowIds: refRowIds,
          replace,
        });
      }
      fireLinkHooks = await captureLinkHooks({
        baseModel: this,
        changes,
        req: cookie,
        // The updated rows fire their own afterUpdate
        notifiedRowIds: rowIds,
        trx,
      });
    }

    await LTARColsUpdater({ baseModel: this, logger }).updateLTARCols({
      datas,
      cookie,
      trx,
      skipSourceBroadcast,
    });

    await fireLinkHooks?.(trx ?? this.dbDriver);
  }

  async bulkUpdateAll(
    args: {
      where?: string;
      filterArr?: Filter[];
      viewId?: string;
      skipValidationAndHooks?: boolean;
      /**
       * When true, soft-deleted (trash) rows are included in the update.
       * Used by column-level rewrites (e.g. select option rename/delete)
       * that must keep trash rows in sync so restore lands on valid values.
       */
      includeSoftDeleted?: boolean;
    } = {},
    data,
    {
      cookie,
      skip_hooks = false,
      allowSystemColumn = false,
    }: {
      cookie: NcRequest;
      skip_hooks?: boolean;
      allowSystemColumn?: boolean;
    },
  ) {
    try {
      let count = 0;

      const columns = await this.model.getColumns();

      // bulkUpdateAll only tracks a row count, so afterBulkUpdate can't emit the
      // per-row `after.bulkUpdate` webhook — this is why a bulk update via the
      // Bulk Update extension never triggered webhooks (issue #10432). When an
      // active bulk-update webhook or record-update workflow/agent trigger exists,
      // snapshot the affected rows before and after the update and fire the hook.
      // Gated so the no-listener path is free.
      const hasBulkUpdateHooks =
        !args.skipValidationAndHooks &&
        !skip_hooks &&
        (await this.hasActiveBulkUpdateHooks());

      // Both snapshots address rows by PK, so a PK-less table (common for
      // external/legacy sources) can't be emitted for.
      const emitBulkUpdateHooks =
        hasBulkUpdateHooks && this.model.primaryKeys?.length > 0;

      if (hasBulkUpdateHooks && !emitBulkUpdateHooks) {
        logger.warn(
          `skipping after.bulkUpdate dispatch on ${this.model.id}: table has no primary key`,
        );
      }

      const updateData = await this.model.mapAliasToColumn(
        data,
        this.clientMeta,
        this.dbDriver,
        columns,
      );
      if (!args.skipValidationAndHooks)
        await this.validate(updateData, columns, { allowSystemColumn });

      // if attachment provided error out
      for (const col of columns) {
        if (col.uidt === UITypes.Attachment && updateData[col.column_name]) {
          NcError.get(this.context).notImplemented(
            `Attachment bulk update all`,
          );
        }
      }

      // Before the modified time is taken: an update-all is indexed by it.
      const searchIndexSince = new Date();
      await this.prepareNocoData(updateData, false, cookie);

      const pkValues = this.extractPksValues(updateData);
      if (pkValues !== null && pkValues !== undefined) {
        // pk is specified - by pass
      } else {
        const { where } = this._getListArgs(args);
        const qb = this.dbDriver(this.tnPath);
        const aliasColObjMap = await this.model.getAliasColObjMap(columns);
        const { filters: filterObj } = extractFilterFromXwhere(
          this.context,
          where,
          aliasColObjMap,
          true,
        );

        // Resolve RLS conditions for bulkUpdateAll
        const rlsConditionsBUA = await this.getRlsConditions();
        const rlsFilterGroupBUA = rlsConditionsBUA.length
          ? [new Filter({ children: rlsConditionsBUA, is_group: true })]
          : [];

        const conditionObj = [
          ...rlsFilterGroupBUA,
          new Filter({
            children: args.filterArr || [],
            is_group: true,
            logical_op: 'and',
          }),
          new Filter({
            children: filterObj,
            is_group: true,
            logical_op: 'and',
          }),
        ];

        if (args.viewId) {
          conditionObj.push(
            new Filter({
              children:
                (await Filter.rootFilterList(this.context, {
                  viewId: args.viewId,
                })) || [],
              is_group: true,
            }),
          );
        }

        await conditionV2(this, conditionObj, qb, undefined, true);

        // Exclude soft-deleted records from bulk update unless caller opts in
        if (!args.includeSoftDeleted) {
          const softDeleteFilterBUA = await this.getSoftDeleteFilter();
          if (softDeleteFilterBUA) {
            qb.where(softDeleteFilterBUA);
          }
        }

        count = (
          await this.execAndParse(
            qb.clone().count('*', { as: 'count' }),
            null,
            {
              raw: true,
              first: true,
            },
          )
        )?.count;

        // insert records updating record details to audit table
        await this.bulkAudit({
          qb: qb.clone(),
          data,
          conditions: conditionObj,
          req: cookie,
          event: AuditV1OperationTypes.DATA_BULK_UPDATE,
        });

        // mssql rejects UPDATEs that touch an IDENTITY column even when
        // the new value equals the old (error 8102). Strip PK columns
        // from the payload — bulkUpdateAll targets rows by filter, so
        // the PK should never appear here, but a caller could include
        // it and we'd silently fail.
        const updateDataForDriver = this.isMssql
          ? Object.fromEntries(
              Object.entries(updateData).filter(
                ([k]) =>
                  !this.model.primaryKeys.some((pk) => pk.column_name === k),
              ),
            )
          : updateData;

        // Matched PKs, read once and shared by the undo and hook snapshots.
        // Undo records only tabbed user requests (see maybeRecordUndoEntry).
        const undoable =
          !!cookie?.ncTabId &&
          !args.skipValidationAndHooks &&
          this.model.primaryKeys?.length > 0 &&
          (await isTraceRecordable());
        const captureUndoPrev =
          undoable && Number(count) <= NC_BULK_UPDATE_UNDO_LIMIT;
        if (undoable && !captureUndoPrev) captureForTrace('notUndoable', true);
        let affectedPks: string[] | undefined;

        // Undo snapshot: the changed fields of every matched row, read before the
        // UPDATE. Past the cap, or if the read fails, nothing is captured and the
        // op isn't recorded; the update itself still runs.
        if (captureUndoPrev) {
          try {
            affectedPks = await this.collectAffectedPks(qb.clone());
            const aliasColMap = await this.model.getAliasColObjMap(columns);
            const changedColIds = Object.keys(data)
              .map(
                (k) =>
                  aliasColMap[k] ??
                  columns.find((c) => c.column_name === k || c.id === k),
              )
              .filter((c) => c && !isLinksOrLTAR(c))
              .map((c) => c.id);
            const prevRows = await this.chunkList({
              pks: affectedPks,
              args: {
                ignoreViewFilterAndSort: true,
                fields: [
                  ...this.model.primaryKeys.map((pk) => pk.id),
                  ...changedColIds,
                ],
              },
            });
            captureForTrace(
              'recordPrev',
              prevRows.map((row) =>
                pickChangedFieldsForUpdatePrev(
                  row,
                  data,
                  columns,
                  this.model.primaryKeys,
                ),
              ),
            );
          } catch (e) {
            captureForTrace('notUndoable', true);
            logger.warn(
              `bulkUpdateAll on ${this.model.id}: undo snapshot failed, the update won't be undoable: ${e?.message}`,
            );
          }
        }

        // Snapshot the affected rows (PKs + pre-update values) against the
        // pre-update filter — the update may change the very columns the filter
        // matched on, so re-selecting afterward would target the wrong rows.
        let bulkUpdateHookPks: string[] | undefined;
        let bulkUpdateHookPrev: Map<string, Record<string, any>> | undefined;
        if (emitBulkUpdateHooks) {
          // Webhook bookkeeping must never fail the update itself, same as
          // bulkAudit.
          try {
            bulkUpdateHookPks =
              affectedPks ?? (await this.collectAffectedPks(qb.clone()));

            // The prev snapshot has to be read before the UPDATE, so unlike the
            // emission below it can't be streamed — it would hold the whole
            // matched set in memory. Past the cap, emit without previous values
            // instead: the hook still fires for every row, but enters-view and
            // matches-condition triggers skip rows they can't diff.
            if (
              bulkUpdateHookPks.length <= BULK_UPDATE_ALL_PREV_SNAPSHOT_LIMIT
            ) {
              bulkUpdateHookPrev = await this.readRecordsMapByPks(
                bulkUpdateHookPks,
              );
            } else {
              logger.warn(
                `bulkUpdateAll on ${this.model.id} matched ${bulkUpdateHookPks.length} rows, above the ${BULK_UPDATE_ALL_PREV_SNAPSHOT_LIMIT}-row snapshot cap — after.bulkUpdate will fire without previous values; enters-view and matches-condition triggers skip these rows.`,
              );
            }
          } catch (e) {
            bulkUpdateHookPks = undefined;
            bulkUpdateHookPrev = undefined;
            logger.error(e.message, e.stack);
          }
        }

        // Past the mark cap, by `since`: an id list would ride in the job.
        const searchIndexPks =
          args.skipValidationAndHooks || skip_hooks
            ? undefined
            : await this.searchIndexAffectedPks(qb, bulkUpdateHookPks);

        qb.update(jsonSafeRow(updateDataForDriver));

        await this.execAndParse(qb, null, { raw: true });

        if (!args.skipValidationAndHooks && !skip_hooks) {
          // Too many to list: the rows this update stamped.
          if (searchIndexPks) await this.trackSearchIndexIds(searchIndexPks);
          else await this.trackSearchIndexSince(searchIndexSince);
        }

        if (bulkUpdateHookPks?.length) {
          // Write is already committed here — a failed emission must not 500
          // the request or skip the audit write that follows.
          try {
            await this.emitBulkUpdateAllHooks(
              bulkUpdateHookPks,
              bulkUpdateHookPrev,
              cookie,
            );
          } catch (e) {
            logger.error(e.message, e.stack);
          }
        }

        // Rows aren't re-read, so peers get a table-level change. Column rewrites
        // (skipValidationAndHooks) reload through their column event instead.
        if (+count > 0 && !args.skipValidationAndHooks) {
          // After the commit, if any: peers refetch on it and must read the new rows
          this.dbDriver.attachToTransaction(async () => {
            NocoSocket.broadcastTableRowsChanged(
              this.context,
              this.model.id,
              this.context.socket_id,
            );
          });
        }
      }

      if (!args.skipValidationAndHooks && !skip_hooks)
        await this.afterBulkUpdate(null, count, cookie, true);

      return count;
    } catch (e) {
      throw e;
    }
  }

  // Whether the model has an active webhook interested in bulk updates. Uses the
  // same lookup handleHooks performs for 'after.bulkUpdate' so the gate can't
  // drift from what would actually be dispatched (v3 hooks encode 'update' as a
  // bitmask that also covers the bulk variant — Hook.list normalises this).
  // Workflow and agent triggers ride the same dispatch, so they count too.
  protected async hasActiveBulkUpdateHooks(): Promise<boolean> {
    const hooks = await Hook.list(this.context, {
      fk_model_id: this.model.id,
      event: 'after',
      operation: 'bulkUpdate' as HookType['operation'][0],
    });
    if (hooks.some((hook) => hook.active)) return true;

    const [hasWorkflows, hasAgents] = await Promise.all([
      Workflow.hasRecordUpdateTriggers(this.context, this.model.id),
      Agent.hasRecordUpdateTriggers(this.context, this.model.id),
    ]);
    return hasWorkflows || hasAgents;
  }

  // Single-row updates too: a link change fires after.update for one row.
  public async hasActiveUpdateHooks(): Promise<boolean> {
    const hooks = await Hook.list(this.context, {
      fk_model_id: this.model.id,
      event: 'after',
      operation: 'update',
    });
    if (hooks.some((hook) => hook.active)) return true;
    return this.hasActiveBulkUpdateHooks();
  }

  /** Rows a bulkUpdateAll will touch, for the search index; undefined = track by `since`. */
  protected async searchIndexAffectedPks(
    _qb: Knex.QueryBuilder,
    _knownPks?: Array<string | number>,
  ): Promise<Array<string | number> | undefined> {
    return undefined;
  }

  // Collect the primary-key values of every row matching the (pre-update) query
  // builder. Read in batches so no single query buffers the whole table — but
  // the returned array does hold every matched PK, so a very large
  // bulkUpdateAll on a hooked table pays for it in memory. Only the pre-update
  // value snapshot is capped (BULK_UPDATE_ALL_PREV_SNAPSHOT_LIMIT).
  protected async collectAffectedPks(qb: Knex.QueryBuilder): Promise<string[]> {
    const pks: string[] = [];
    const batchSize = 1000;
    let batchStart = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const pkQb = qb.clone().clear('select');
      for (const pk of this.model.primaryKeys) {
        pkQb.select(
          rawFromBuilder(
            this.dbDriver,
            this.dbDriver.raw('?? as ??', [pk.column_name, pk.title]),
          ),
        );
      }
      pkQb.limit(batchSize).offset(batchStart);
      // Every PK column, not just the first — limit/offset paging needs a total
      // order or a composite PK can skip or repeat rows across batches.
      for (const pk of this.model.primaryKeys) {
        pkQb.orderBy(pk.column_name);
      }

      const rows = await this.execAndParse(pkQb);
      if (!rows?.length) break;

      for (const row of rows) {
        const pkValue = this.extractPksValues(row, true);
        if (pkValue !== null && pkValue !== undefined) pks.push(pkValue);
      }

      if (rows.length < batchSize) break;
      batchStart += batchSize;
    }
    return pks;
  }

  // Read fully-formatted records for the given primary keys, keyed by PK, in
  // chunks. Reused to snapshot rows both before and after a bulkUpdateAll.
  protected async readRecordsMapByPks(
    pks: string[],
  ): Promise<Map<string, Record<string, any>>> {
    const readChunkSize = 100;
    const map = new Map<string, Record<string, any>>();
    const { ast, parsedQuery } = await getAst(this.context, {
      model: this.model,
      query: {},
      extractOnlyPrimaries: false,
    });
    for (let i = 0; i < pks.length; i += readChunkSize) {
      const chunk = pks.slice(i, i + readChunkSize);
      // Hook rows: read as for a signed-in user, so they keep emails.
      const list = await this.getNonPublicClone().list(
        { pks: chunk.join(',') },
        { limitOverride: chunk.length },
      );
      const records = await nocoExecute(ast, list, {}, parsedQuery);
      for (const record of records) {
        map.set(this.extractPksValues(record, true), record);
      }
    }
    return map;
  }

  // Emit `after.bulkUpdate` for a bulkUpdateAll, reading the post-update rows in
  // chunks and firing one hook per chunk so a large update doesn't build a
  // single unbounded webhook payload.
  protected async emitBulkUpdateAllHooks(
    pks: string[],
    prevData: Map<string, Record<string, any>> | undefined,
    cookie: NcRequest,
  ): Promise<void> {
    const emitChunkSize = 100;
    for (let i = 0; i < pks.length; i += emitChunkSize) {
      const chunkPks = pks.slice(i, i + emitChunkSize);
      const newMap = await this.readRecordsMapByPks(chunkPks);

      const prevBatch: Record<string, any>[] = [];
      const newBatch: Record<string, any>[] = [];
      for (const pk of chunkPks) {
        const newRow = newMap.get(pk);
        if (!newRow) continue;
        newBatch.push(newRow);
        prevBatch.push(prevData?.get(pk) ?? null);
      }

      if (newBatch.length) {
        await this.handleHooks('after.bulkUpdate', prevBatch, newBatch, cookie);
      }
    }
  }

  async bulkDelete(
    ids: any[],
    {
      cookie,
      throwExceptionIfNotExist = false,
      isSingleRecordDeletion = false,
      allowSystemColumn = false,
      conditions,
    }: {
      cookie?: any;
      throwExceptionIfNotExist?: boolean;
      isSingleRecordDeletion?: boolean;
      allowSystemColumn?: boolean;
      /** Per-record `expected` values, checked under a row lock in the delete's trx. */
      conditions?: RecordWriteConditionInput[];
    } = {},
  ) {
    const columns = await this.model.getColumns();
    const writeCondition = conditions?.length
      ? await RecordWriteConditionChecker.prepare(
          this,
          this.context,
          conditions,
        )
      : undefined;

    // Each record to delete must be an object carrying its primary key(s)
    // (e.g. `{ Id: 123 }`). A bare primitive blows up in `mapAliasToColumn`'s
    // `in` operator — reject it with a 400 rather than a 500 TypeError.
    for (const d of ids ?? []) {
      if (!d || typeof d !== 'object') {
        NcError.get(this.context).invalidRequestBody(
          'Each record to delete must be an object containing its primary key(s)',
        );
      }
    }

    let transaction;
    try {
      const deleteIds = await Promise.all(
        ids.map((d) =>
          this.model.mapAliasToColumn(
            d,
            this.clientMeta,
            this.dbDriver,
            columns,
          ),
        ),
      );

      const deleted = [];
      const res = [];
      const pkAndData: { pk: any; data: any }[] = [];
      const readChunkSize = 100;
      for (const [i, d] of deleteIds.entries()) {
        const pkValues = getCompositePkValue(
          this.model.primaryKeys,
          this.extractPksValues(d),
        );
        if (!pkValues) {
          // throw or skip if no pk provided
          if (throwExceptionIfNotExist) {
            NcError.get(this.context).recordNotFound(pkValues);
          }
          continue;
        }

        pkAndData.push({ pk: pkValues, data: d });

        if (pkAndData.length >= readChunkSize || i === deleteIds.length - 1) {
          const tempToRead = pkAndData.splice(0, pkAndData.length);
          // Hook rows: read as for a signed-in user, so they keep emails.
          const oldRecords = await this.getNonPublicClone().list(
            {
              pks: tempToRead.map((v) => v.pk).join(','),
            },
            {
              limitOverride: tempToRead.length,
              ignoreViewFilterAndSort: true,
            },
          );

          if (oldRecords.length === tempToRead.length) {
            deleted.push(...oldRecords);
            res.push(...tempToRead.map((v) => v.data));
          } else {
            for (const { pk, data } of tempToRead) {
              const oldRecord = oldRecords.find((r) =>
                this.comparePks(this.extractPksValues(r), pk),
              );

              if (!oldRecord) {
                // throw or skip if no record found
                if (throwExceptionIfNotExist) {
                  NcError.get(this.context).recordNotFound(pk);
                }
                continue;
              }

              deleted.push(oldRecord);
              res.push(data);
            }
          }
        }
      }

      await this.beforeBulkDelete(deleted, cookie, { allowSystemColumn });

      const source = await this.getSource();

      // Detect soft-delete column for meta sources
      const deletedColumn = columns.find((c) => isDeletedCol(c));
      const isSoftDelete =
        !!deletedColumn && source.isMeta() && this.model.isTrashEnabled;

      const collectedNotifications: {
        baseModel: any;
        model: any;
        ids: string[];
        colId: string;
      }[] = [];

      if (isSoftDelete) {
        transaction = await this.dbDriver.transaction();
        await writeCondition?.check(transaction);
        // Soft-delete: flag records instead of removing them, skip link cleanup
        const operationNow = this.now();
        const softDeletePayload: Record<string, any> = {
          [deletedColumn.column_name]: deletedColValue(this, true),
        };
        // Stamp deleted-at / deleted-by so the trash UI can display them
        const lmtCol = this.model.columns.find(
          (c) => c.uidt === UITypes.LastModifiedTime && c.system,
        );
        const lmbCol = this.model.columns.find(
          (c) => c.uidt === UITypes.LastModifiedBy && c.system,
        );
        if (lmtCol) softDeletePayload[lmtCol.column_name] = operationNow;
        if (lmbCol) softDeletePayload[lmbCol.column_name] = cookie?.user?.id;

        if (this.model.primaryKeys.length === 1) {
          // Single PK — batch update with whereIn
          const idsVals = res.map((d) => d[this.model.primaryKey.column_name]);
          await transaction(this.tnPath)
            .update(softDeletePayload)
            .whereIn(this.model.primaryKey.column_name, idsVals);
        } else {
          // Composite PK — per-row update
          for (const d of res) {
            await transaction(this.tnPath).update(softDeletePayload).where(d);
          }
        }
      } else {
        const execQueries: ((
          trx: Knex.Transaction,
          ids: any[],
        ) => Promise<any>)[] = [];

        // Phase 1: Collect linked record IDs BEFORE the transaction nulls FKs / deletes junction rows
        // Phase 2: Notify (LMT + broadcast) AFTER transaction commits
        const bulkLinkedCollectors: ((ids: any[]) => Promise<{
          baseModel: any;
          model: any;
          ids: string[];
          colId: string;
        } | null>)[] = [];

        for (const column of this.model.columns) {
          if (!isLinksOrLTAR(column)) continue;

          const colOptions = await this.getLinkOptionsForDelete(
            column,
            'bulkDelete',
          );
          if (!colOptions) continue;
          const { mmContext, refContext, childContext, parentContext } =
            await colOptions.getParentChildContext();

          const relationType = isMMOrMMLike(column) ? 'mm' : colOptions.type;
          const shouldCascadeHere = await shouldCascadeLinkCleanup(
            this.context,
            {
              isMeta: !!source.isMeta(),
              relationType,
              colOptions,
              mmContext,
            },
          );
          switch (relationType) {
            case 'mm':
              {
                if (!shouldCascadeHere) break;
                const mmTable = await Model.get(
                  mmContext,
                  colOptions.fk_mm_model_id,
                );
                const mmChildCol = await Column.get(mmContext, {
                  colId: colOptions.fk_mm_child_column_id,
                });
                const mmParentCol = await Column.get(mmContext, {
                  colId: colOptions.fk_mm_parent_column_id,
                });
                const parentTable = await (
                  await colOptions.getParentColumn()
                ).getModel();
                await parentTable.getColumns();
                const mmBaseModel = await Model.getBaseModelSQL(mmContext, {
                  model: mmTable,
                  dbDriver: this.dbDriver,
                });
                const parentBaseModel = await Model.getBaseModelSQL(
                  parentContext,
                  { model: parentTable, dbDriver: this.dbDriver },
                );
                const inverseLinkCol = await extractCorrespondingLinkColumn(
                  this.context,
                  {
                    ltarColumn: column,
                    referencedTable: parentTable,
                    referencedTableColumns: parentTable.columns,
                  },
                );

                // Collect linked parent IDs before junction deletion
                bulkLinkedCollectors.push(async (ids) => {
                  const rows = await this.execAndParse(
                    this.dbDriver(mmBaseModel.getTnPath(mmTable.table_name))
                      .select(mmParentCol.column_name)
                      .whereIn(mmChildCol.column_name, ids),
                    null,
                    { raw: true },
                  );
                  const linkedIds = rows.map((r) => r[mmParentCol.column_name]);
                  return linkedIds.length
                    ? {
                        baseModel: parentBaseModel,
                        model: parentTable,
                        ids: linkedIds,
                        colId: inverseLinkCol?.id,
                      }
                    : null;
                });

                execQueries.push((trx, ids) =>
                  trx(mmBaseModel.getTnPath(mmTable.table_name))
                    .del()
                    .whereIn(mmChildCol.column_name, ids),
                );
              }
              break;
            case 'hm':
              {
                if (!shouldCascadeHere) break;
                // skip if it's an mm table column
                const relatedTable = await colOptions.getRelatedTable();
                if (relatedTable.mm) {
                  break;
                }

                const childColumn = await Column.get(childContext, {
                  colId: colOptions.fk_child_column_id,
                });

                await relatedTable.getColumns();
                const refBaseModel = await Model.getBaseModelSQL(refContext, {
                  model: relatedTable,
                  dbDriver: this.dbDriver,
                });
                // Skip the broadcast-id collector when the related table has
                // no PK (PG-imported junction tables, etc.); the FK-nulling
                // exec query below still runs so the delete remains correct.
                if (relatedTable.primaryKey) {
                  const inverseLinkCol = await extractCorrespondingLinkColumn(
                    this.context,
                    {
                      ltarColumn: column,
                      referencedTable: relatedTable,
                      referencedTableColumns: relatedTable.columns,
                    },
                  );

                  // Collect child IDs before FK nulling
                  bulkLinkedCollectors.push(async (ids) => {
                    const rows = await this.execAndParse(
                      this.dbDriver(
                        refBaseModel.getTnPath(relatedTable.table_name),
                      )
                        .select(relatedTable.primaryKey.column_name)
                        .whereIn(childColumn.column_name, ids),
                      null,
                      { raw: true },
                    );
                    const linkedIds = rows.map(
                      (r) => r[relatedTable.primaryKey.column_name],
                    );
                    return linkedIds.length
                      ? {
                          baseModel: refBaseModel,
                          model: relatedTable,
                          ids: linkedIds,
                          colId: inverseLinkCol?.id,
                        }
                      : null;
                  });
                }

                execQueries.push((trx, ids) =>
                  trx(refBaseModel.getTnPath(relatedTable.table_name))
                    .update({ [childColumn.column_name]: null })
                    .whereIn(childColumn.column_name, ids),
                );
              }
              break;
            case 'oo':
              {
                if (column.meta?.bt) {
                  // BT-side: collect parent IDs from deleted records' FKs
                  const btChildColumn = await colOptions.getChildColumn();
                  const btParentColumn = await colOptions.getParentColumn();
                  const btParentTable = await btParentColumn.getModel();
                  await btParentTable.getColumns();
                  const btParentBaseModel = await Model.getBaseModelSQL(
                    parentContext,
                    { model: btParentTable, dbDriver: this.dbDriver },
                  );
                  const btInverseLinkCol = await extractCorrespondingLinkColumn(
                    this.context,
                    {
                      ltarColumn: column,
                      referencedTable: btParentTable,
                      referencedTableColumns: btParentTable.columns,
                    },
                  );

                  bulkLinkedCollectors.push(async (_ids) => {
                    const rows = await this.execAndParse(
                      this.dbDriver(this.tnPath)
                        .select(btChildColumn.column_name)
                        .whereIn(this.model.primaryKey.column_name, _ids)
                        .whereNotNull(btChildColumn.column_name),
                      null,
                      { raw: true },
                    );
                    const parentIds = [
                      ...new Set(rows.map((r) => r[btChildColumn.column_name])),
                    ];
                    return parentIds.length
                      ? {
                          baseModel: btParentBaseModel,
                          model: btParentTable,
                          ids: parentIds as string[],
                          colId: btInverseLinkCol?.id,
                        }
                      : null;
                  });
                  break;
                }
                // HM-side: same as HM
                const ooRelatedTable = await colOptions.getRelatedTable();
                if (ooRelatedTable.mm) break;

                const ooChildColumn = await Column.get(childContext, {
                  colId: colOptions.fk_child_column_id,
                });

                await ooRelatedTable.getColumns();
                const ooRefBaseModel = await Model.getBaseModelSQL(refContext, {
                  model: ooRelatedTable,
                  dbDriver: this.dbDriver,
                });

                // Skip the broadcast-id collector when the related table has
                // no PK (PG-imported junction tables, etc.); the FK-nulling
                // exec query below still runs so the delete remains correct.
                if (ooRelatedTable.primaryKey) {
                  const ooInverseLinkCol = await extractCorrespondingLinkColumn(
                    this.context,
                    {
                      ltarColumn: column,
                      referencedTable: ooRelatedTable,
                      referencedTableColumns: ooRelatedTable.columns,
                    },
                  );

                  bulkLinkedCollectors.push(async (ids) => {
                    const rows = await this.execAndParse(
                      this.dbDriver(
                        ooRefBaseModel.getTnPath(ooRelatedTable.table_name),
                      )
                        .select(ooRelatedTable.primaryKey.column_name)
                        .whereIn(ooChildColumn.column_name, ids),
                      null,
                      { raw: true },
                    );
                    const linkedIds = rows.map(
                      (r) => r[ooRelatedTable.primaryKey.column_name],
                    );
                    return linkedIds.length
                      ? {
                          baseModel: ooRefBaseModel,
                          model: ooRelatedTable,
                          ids: linkedIds,
                          colId: ooInverseLinkCol?.id,
                        }
                      : null;
                  });
                }

                execQueries.push((trx, ids) =>
                  trx(ooRefBaseModel.getTnPath(ooRelatedTable.table_name))
                    .update({ [ooChildColumn.column_name]: null })
                    .whereIn(ooChildColumn.column_name, ids),
                );
              }
              break;
            case 'bt':
              {
                // Collect parent IDs from deleted records' FKs
                const btChildColumn = await colOptions.getChildColumn();
                const btParentColumn = await colOptions.getParentColumn();
                const btParentTable = await btParentColumn.getModel();
                await btParentTable.getColumns();
                const btParentBaseModel = await Model.getBaseModelSQL(
                  parentContext,
                  { model: btParentTable, dbDriver: this.dbDriver },
                );
                const btInverseLinkCol = await extractCorrespondingLinkColumn(
                  this.context,
                  {
                    ltarColumn: column,
                    referencedTable: btParentTable,
                    referencedTableColumns: btParentTable.columns,
                  },
                );

                bulkLinkedCollectors.push(async (_ids) => {
                  const rows = await this.execAndParse(
                    this.dbDriver(this.tnPath)
                      .select(btChildColumn.column_name)
                      .whereIn(this.model.primaryKey.column_name, _ids)
                      .whereNotNull(btChildColumn.column_name),
                    null,
                    { raw: true },
                  );
                  const parentIds = [
                    ...new Set(rows.map((r) => r[btChildColumn.column_name])),
                  ];
                  return parentIds.length
                    ? {
                        baseModel: btParentBaseModel,
                        model: btParentTable,
                        ids: parentIds as string[],
                        colId: btInverseLinkCol?.id,
                      }
                    : null;
                });
                // No FK cleanup — FK is on the deleted record itself
              }
              break;
          }
        }

        // Phase 1: Collect linked IDs BEFORE transaction (data still intact).
        const idsVals = res.map((d) => d[this.model.primaryKey.column_name]);

        for (const collector of bulkLinkedCollectors) {
          try {
            const result = await collector(idsVals);
            if (result) collectedNotifications.push(result);
          } catch (e) {
            logger.error(e?.message, e?.stack);
          }
        }

        transaction = await this.dbDriver.transaction();
        // Before the link cleanup and the delete, which run in this trx.
        await writeCondition?.check(transaction);

        // execQueries are pre-filtered above: pushed only when NocoDB must
        // cascade itself (meta source, or external FK with dr === 'NO ACTION').
        if (execQueries.length > 0) {
          for (const execQuery of execQueries) {
            await execQuery(transaction, idsVals);
          }
        }

        for (const d of res) {
          await transaction(this.tnPath).del().where(d);
        }
      }

      await transaction.commit();
      // Transaction is finalized; clear the reference so a post-commit
      // failure below can't trigger rollback() on an already-closed trx.
      transaction = null;

      const deletedIds = res.map((d) =>
        this.model.primaryKeys.length === 1
          ? d[this.model.primaryKey.column_name]
          : this.extractPksValues(d, true),
      );
      if (isSoftDelete) {
        // Mark file references as soft-deleted (excluded from storage count,
        // but physical files preserved for restore)
        await this.softDeleteFileReferences({
          oldData: deleted,
          columns: columns,
        });
        // Soft-delete: data still intact, updateLinkedRecordsOnDelete queries live data
        await this.updateLinkedRecordsOnDelete(deletedIds, cookie);
      } else {
        // Hard-delete: mark deleted — physical files cleaned up by file cleanup job
        await this.clearFileReferences({
          oldData: deleted,
          columns: columns,
        });

        // Phase 2: Notify linked records AFTER transaction commit — using IDs collected BEFORE
        for (const entry of collectedNotifications) {
          try {
            await entry.baseModel.updateLastModified({
              model: entry.model,
              rowIds: entry.ids,
              cookie,
              updatedColIds: [entry.colId].filter(Boolean),
            });
            await entry.baseModel.broadcastLinkUpdates(
              entry.ids,
              linkedRecordColumnIds(entry, this.model.id),
            );
          } catch (e) {
            logger.error(e?.message, e?.stack);
          }
        }
      }

      if (isSingleRecordDeletion) {
        await this.afterDelete(
          deleted[0],
          cookie,
          isSoftDelete
            ? AuditV1OperationTypes.DATA_SOFT_DELETE
            : AuditV1OperationTypes.DATA_DELETE,
        );
      } else {
        await this.afterBulkDelete(
          deleted,
          cookie,
          false,
          isSoftDelete
            ? AuditV1OperationTypes.DATA_BULK_SOFT_DELETE
            : AuditV1OperationTypes.DATA_BULK_DELETE,
          isSoftDelete
            ? AuditV1OperationTypes.DATA_SOFT_DELETE
            : AuditV1OperationTypes.DATA_DELETE,
        );
      }

      if (isSoftDelete) {
        await this.statsUpdate({ count: -deleted.length });
      }

      return res;
    } catch (e) {
      if (transaction) await transaction.rollback();
      throw e;
    }
  }

  async bulkDeleteAll(
    args: {
      where?: string;
      filterArr?: Filter[];
      viewId?: string;
      skipPks?: string;
      search?: string;
      searchTz?: string;
      permanentDelete?: boolean;
    } = {},
    {
      cookie,
      skip_hooks = false,
    }: {
      cookie: NcRequest;
      skip_hooks?: boolean;
      // Honored by the EE override (skips the TABLE_RECORD_DELETE check for
      // system sweeps). No-op in CE.
      skipPermissionCheck?: boolean;
    },
  ) {
    return await new BaseModelDelete(this).bulkAll({
      args,
      cookie,
      skip_hooks,
    });
  }

  async permanentDeleteByIds(
    rowIds: string[],
    cookie: NcRequest,
    isBulkAllOperation = false,
    options: PermanentDeleteOptions = {},
  ) {
    return await new BaseModelDelete(this).permanentDeleteByIds(
      rowIds,
      cookie,
      isBulkAllOperation,
      options,
    );
  }

  /**
   *  Hooks
   * */

  public async handleRichTextMentions(
    _prevData: Record<string, any> | Record<string, any>[] | null,
    _newData: Record<string, any> | Record<string, any>[],
    _req: NcRequest,
  ) {
    return;
  }

  public async beforeInsert(
    data: Record<string, any>,
    req: NcRequest,
    params?: {
      allowSystemColumn?: boolean;
    },
  ): Promise<void> {
    const { allowSystemColumn = false } = params || {};

    if (!allowSystemColumn && this.model.synced) {
      NcError.get(this.context).prohibitedSyncTableOperation({
        modelName: this.model.title,
        operation: 'insert',
      });
    }

    await this.handleHooks('before.insert', null, data, req);
  }

  public async beforeBulkInsert(
    data: Record<string, any>[],
    req: NcRequest,
    params?: {
      allowSystemColumn?: boolean;
      // Honored by the EE override (skips the TABLE_RECORD_ADD check for trusted
      // internal copies — duplication / snapshot / import). No-op in CE.
      skipPermissionCheck?: boolean;
    },
  ): Promise<void> {
    const { allowSystemColumn = false } = params || {};

    if (!allowSystemColumn && this.model.synced) {
      NcError.get(this.context).prohibitedSyncTableOperation({
        modelName: this.model.title,
        operation: 'insert',
      });
    }

    await this.handleHooks('before.bulkInsert', null, data, req);
  }

  public async afterInsert({
    data,
    insertData,
    req,
  }: {
    data: Record<string, any>;
    insertData: Record<string, any>;
    req: NcRequest;
  }): Promise<void> {
    await this.trackSearchIndexChange(data);
    await this.handleHooks('after.insert', null, data, req);
    const id = this.extractPksValues(data);
    const filteredAuditData = removeBlankPropsAndMask(insertData || data, [
      'CreatedAt',
      'UpdatedAt',
      // exclude virtual columns
      ...this.model.columns
        .filter((c) => isVirtualCol(c) || isSystemColumn(c))
        .map((c) => c.title),
    ]);

    // disable external source audit in cloud
    if (await this.isDataAuditEnabled()) {
      await Audit.insert(
        await generateAuditV1Payload<DataInsertPayload>(
          AuditV1OperationTypes.DATA_INSERT,
          {
            context: {
              ...this.context,
              source_id: this.model.source_id,
              fk_model_id: this.model.id,
              row_id: this.extractPksValues(id, true),
            },
            details: {
              data: formatDataForAudit(filteredAuditData, this.model.columns),
              column_meta: extractColsMetaForAudit(
                this.model.columns,
                filteredAuditData,
              ),
            },
            req,
          },
        ),
      );
    }
    await this.handleRichTextMentions(null, data, req);
  }

  public async dispatchInsertHooks(
    pks: string[],
    req: NcRequest,
  ): Promise<void> {
    if (!pks.length) return;
    // A PK-less table's readback pk filter resolves to an empty where-clause,
    // so chunkList would return pre-existing rows instead of the inserted ones.
    if (!this.model.primaryKeys?.length) {
      logger.warn(
        `skipping after-insert hook dispatch for model ${this.model?.id}: table has no primary key columns to re-read inserted rows by`,
      );
      return;
    }
    const rows = await this.chunkList({ pks });
    const { ast, parsedQuery } = await getAst(this.context, {
      model: this.model,
      query: {},
      extractOnlyPrimaries: false,
    });
    const data = await nocoExecute(ast, rows, {}, parsedQuery);
    await this.afterBulkInsert(data, req);
  }

  public async afterBulkInsert(
    data: Record<string, any>[],
    req: NcRequest,
  ): Promise<void> {
    await this.trackSearchIndexChange(data);
    await this.handleHooks('after.bulkInsert', null, data, req);
    let parentAuditId;

    // disable external source audit in cloud
    if (!req.ncParentAuditId && (await this.isDataAuditEnabled())) {
      parentAuditId = await Noco.ncAudit.genNanoid(MetaTable.AUDIT);

      await Audit.insert(
        await generateAuditV1Payload<DataBulkDeletePayload>(
          AuditV1OperationTypes.DATA_BULK_INSERT,
          {
            details: {},
            context: {
              ...this.context,
              source_id: this.model.source_id,
              fk_model_id: this.model.id,
            },
            req,
            id: parentAuditId,
          },
        ),
      );

      req.ncParentAuditId = parentAuditId;
    }

    // disable external source audit in cloud
    if (await this.isDataAuditEnabled()) {
      // data here is not mapped to column alias
      await Audit.insert(
        await Promise.all(
          data.map((d) => {
            const data = remapWithAlias({
              data: d,
              columns: this.model.columns,
            });

            return generateAuditV1Payload<DataInsertPayload>(
              AuditV1OperationTypes.DATA_INSERT,
              {
                context: {
                  ...this.context,
                  source_id: this.model.source_id,
                  fk_model_id: this.model.id,
                  row_id: this.extractPksValues(data, true),
                },
                details: {
                  data: formatDataForAudit(
                    removeBlankPropsAndMask(data, [
                      'created_at',
                      'updated_at',
                      'created_by',
                      'updated_by',
                    ]),
                    this.model.columns,
                  ),
                  column_meta: extractColsMetaForAudit(
                    this.model.columns,
                    data,
                  ),
                },
                req,
              },
            );
          }),
        ),
      );
    }

    await this.handleRichTextMentions(null, data, req);
  }

  public async afterDelete(
    data: Record<string, any>,
    req: NcRequest,
    eventType: AuditV1OperationTypes = AuditV1OperationTypes.DATA_DELETE,
  ): Promise<void> {
    await this.trackSearchIndexChange(data);
    const id = this.extractPksValues(data);

    // disable external source audit in cloud
    if (await this.isDataAuditEnabled()) {
      await Audit.insert(
        await generateAuditV1Payload<DataDeletePayload>(eventType, {
          details: {
            data: removeBlankPropsAndMask(data, ['CreatedAt', 'UpdatedAt']),
            column_meta: extractColsMetaForAudit(this.model.columns, data),
          },
          context: {
            ...this.context,
            source_id: this.model.source_id,
            fk_model_id: this.model.id,
            row_id: this.extractPksValues(id, true),
          },
          req,
        }),
      );
    }

    await this.handleHooks('after.delete', null, data, req);
  }

  public async afterBulkDelete(
    data: Record<string, any>[],
    req: NcRequest,
    isBulkAllOperation = false,
    bulkEventType: AuditV1OperationTypes = AuditV1OperationTypes.DATA_BULK_DELETE,
    rowEventType: AuditV1OperationTypes = AuditV1OperationTypes.DATA_DELETE,
  ): Promise<void> {
    if (data?.length) await this.trackSearchIndexChange(data);
    await this.handleHooks('after.bulkDelete', null, data, req);

    // bulkAll chunks rows into 100-row batches and calls afterBulkDelete per
    // chunk. The first chunk creates the parent audit; later chunks reuse
    // req.ncParentAuditId so the whole operation appears as one event in
    // the trash UI instead of N (one per 100-row chunk).
    const reuseParent = isBulkAllOperation && !!req.ncParentAuditId;
    const parentAuditId = reuseParent
      ? req.ncParentAuditId
      : await Noco.ncAudit.genNanoid(MetaTable.AUDIT);

    // disable external source audit in cloud
    if (!reuseParent && (await this.isDataAuditEnabled())) {
      await Audit.insert(
        await generateAuditV1Payload<DataBulkDeletePayload>(bulkEventType, {
          details: {},
          context: {
            ...this.context,
            source_id: this.model.source_id,
            fk_model_id: this.model.id,
          },
          req,
          id: parentAuditId,
        }),
      );
    }
    req.ncParentAuditId = parentAuditId;

    const column_meta = extractColsMetaForAudit(this.model.columns);

    // disable external source audit in cloud
    if (await this.isDataAuditEnabled()) {
      await Audit.insert(
        await Promise.all(
          data?.map?.((d) =>
            generateAuditV1Payload<DataDeletePayload>(rowEventType, {
              details: {
                data: d
                  ? formatDataForAudit(
                      removeBlankPropsAndMask(d, ['CreatedAt', 'UpdatedAt']),
                      this.model.columns,
                    )
                  : null,
                column_meta,
              },
              context: {
                ...this.context,
                source_id: this.model.source_id,
                fk_model_id: this.model.id,
                row_id: this.extractPksValues(d, true),
              },
              req,
            }),
          ),
        ),
      );
    }
  }

  public async afterBulkRestore(
    data: any,
    req,
    isBulkAllOperation = false,
  ): Promise<void> {
    if (data?.length) await this.trackSearchIndexChange(data);
    const isBulk = data?.length > 1;
    // Streamed restore calls afterBulkRestore per chunk. First chunk creates
    // the parent audit; later chunks reuse req.ncParentAuditId so the whole
    // operation appears as one event instead of N.
    const reuseParent = isBulkAllOperation && !!req.ncParentAuditId;
    const parentAuditId = reuseParent
      ? req.ncParentAuditId
      : isBulk || isBulkAllOperation
      ? await Noco.ncAudit.genNanoid(MetaTable.AUDIT)
      : undefined;

    if (
      !reuseParent &&
      (isBulk || isBulkAllOperation) &&
      (await this.isDataAuditEnabled())
    ) {
      await Audit.insert(
        await generateAuditV1Payload<DataBulkDeletePayload>(
          AuditV1OperationTypes.DATA_BULK_RESTORE,
          {
            details: {},
            context: {
              ...this.context,
              source_id: this.model.source_id,
              fk_model_id: this.model.id,
            },
            req,
            id: parentAuditId,
          },
        ),
      );
    }
    if (parentAuditId) req.ncParentAuditId = parentAuditId;

    const column_meta = extractColsMetaForAudit(this.model.columns);

    if (await this.isDataAuditEnabled()) {
      await Audit.insert(
        await Promise.all(
          data?.map?.((d) =>
            generateAuditV1Payload<DataDeletePayload>(
              AuditV1OperationTypes.DATA_RESTORE,
              {
                details: {
                  data: d
                    ? formatDataForAudit(
                        removeBlankPropsAndMask(d, ['CreatedAt', 'UpdatedAt']),
                        this.model.columns,
                      )
                    : null,
                  column_meta,
                },
                context: {
                  ...this.context,
                  source_id: this.model.source_id,
                  fk_model_id: this.model.id,
                  row_id: this.extractPksValues(d, true),
                },
                req,
              },
            ),
          ),
        ),
      );
    }

    // Re-add the restored records to the active row count
    await this.statsUpdate({ count: data?.length ?? 0 });
  }

  public async afterBulkUpdate(
    prevData: Record<string, any>[] | null,
    newData: Record<string, any>[] | number,
    req: NcRequest,
    isBulkAllOperation = false,
  ): Promise<void> {
    // bulkUpdateAll passes a count and tracks its rows itself.
    if (Array.isArray(newData) || !isBulkAllOperation) {
      await this.trackSearchIndexChange(
        Array.isArray(newData) ? newData : null,
        prevData,
      );
    }
    if (!isBulkAllOperation && Array.isArray(newData)) {
      await this.handleHooks('after.bulkUpdate', prevData, newData, req);
    }

    if (!Array.isArray(newData)) return;

    if (newData.length > 0) {
      const parentAuditId = await Noco.ncAudit.genNanoid(MetaTable.AUDIT);

      // disable external source audit in cloud
      if (await this.isDataAuditEnabled()) {
        await Audit.insert(
          await generateAuditV1Payload<DataBulkUpdatePayload>(
            AuditV1OperationTypes.DATA_BULK_UPDATE,
            {
              details: {},
              context: {
                ...this.context,
                source_id: this.model.source_id,
                fk_model_id: this.model.id,
              },
              req,
              id: parentAuditId,
            },
          ),
        );

        req.ncParentAuditId = parentAuditId;

        await Audit.insert(
          (
            await Promise.all(
              newData.map(async (d, i) => {
                const formattedOldData = formatDataForAudit(
                  prevData?.[i]
                    ? formatDataForAudit(
                        removeBlankPropsAndMask(
                          prevData?.[i],
                          ['CreatedAt', 'UpdatedAt'],
                          true,
                        ),
                        this.model.columns,
                      )
                    : null,
                  this.model.columns,
                );
                const formattedData = formatDataForAudit(
                  d
                    ? formatDataForAudit(
                        removeBlankPropsAndMask(
                          d,
                          ['CreatedAt', 'UpdatedAt'],
                          true,
                        ),
                        this.model.columns,
                      )
                    : null,
                  this.model.columns,
                );

                const updateDiff = populateUpdatePayloadDiff({
                  keepUnderModified: true,
                  prev: formattedOldData,
                  next: formattedData,
                  exclude: extractExcludedColumnNames(this.model.columns),
                  excludeNull: false,
                  excludeBlanks: false,
                  keepNested: true,
                }) as UpdatePayload;

                if (updateDiff) {
                  return await generateAuditV1Payload<DataUpdatePayload>(
                    AuditV1OperationTypes.DATA_UPDATE,
                    {
                      context: {
                        ...this.context,
                        source_id: this.model.source_id,
                        fk_model_id: this.model.id,
                        row_id: this.extractPksValues(d, true),
                      },
                      details: {
                        old_data: updateDiff.previous_state,
                        data: updateDiff.modifications,
                        column_meta: extractColsMetaForAudit(
                          this.model.columns.filter(
                            (c) => c.title in updateDiff.modifications,
                          ),
                          d,
                          prevData?.[i],
                        ),
                      },
                      req,
                    },
                  );
                } else {
                  return [];
                }
              }),
            )
          ).flat(),
        );
      }
    }

    await this.handleRichTextMentions(prevData, newData, req);
  }

  public async beforeUpdate(
    data: Record<string, any>,
    req: NcRequest,
  ): Promise<void> {
    const ignoreWebhook = req.query?.ignoreWebhook;
    if (ignoreWebhook) {
      if (ignoreWebhook != 'true' && ignoreWebhook != 'false') {
        NcError.get(this.context).badRequest(
          'ignoreWebhook value can be either true or false',
        );
      }
    }
    if (ignoreWebhook === undefined || ignoreWebhook === 'false') {
      await this.handleHooks('before.update', null, data, req);
    }
  }

  public async afterUpdate(
    prevData: Record<string, any>,
    newData: Record<string, any>,
    req: NcRequest,
    updateObj?: Record<string, any>,
  ): Promise<void> {
    await this.trackSearchIndexChange(newData, prevData);
    // TODO this is a temporary fix for the audit log / DOMPurify causes issue for long text
    const id = this.extractPksValues(newData);

    const oldData: { [key: string]: any } = {};
    const data: { [key: string]: any } = {};

    if (updateObj) {
      updateObj = await this.model.mapColumnToAlias(updateObj);

      for (const k of Object.keys(updateObj)) {
        oldData[k] = prevData[k];
        data[k] = newData[k];
      }
    } else {
      Object.assign(oldData, prevData);
      Object.assign(data, newData);
    }

    // disable external source audit in cloud
    if (await this.isDataAuditEnabled()) {
      const formattedOldData = formatDataForAudit(oldData, this.model.columns);
      const formattedData = formatDataForAudit(data, this.model.columns);

      const updateDiff = populateUpdatePayloadDiff({
        keepUnderModified: true,
        prev: formattedOldData,
        next: formattedData,
        exclude: extractExcludedColumnNames(this.model.columns),
        excludeNull: false,
        excludeBlanks: false,
        keepNested: true,
      }) as UpdatePayload;

      if (updateDiff) {
        await Audit.insert(
          await generateAuditV1Payload<DataUpdatePayload>(
            AuditV1OperationTypes.DATA_UPDATE,
            {
              context: {
                ...this.context,
                source_id: this.model.source_id,
                fk_model_id: this.model.id,
                row_id: id,
              },
              details: {
                old_data: updateDiff.previous_state,
                data: updateDiff.modifications,
                column_meta: extractColsMetaForAudit(
                  this.model.columns.filter(
                    (c) => c.title in updateDiff.modifications,
                  ),
                  data,
                  oldData,
                ),
              },
              req,
            },
          ),
        );
      }
    }

    const ignoreWebhook = req.query?.ignoreWebhook;
    if (ignoreWebhook) {
      if (ignoreWebhook != 'true' && ignoreWebhook != 'false') {
        NcError.get(this.context).badRequest(
          'ignoreWebhook value can be either true or false',
        );
      }
    }
    if (ignoreWebhook === undefined || ignoreWebhook === 'false') {
      await this.handleHooks('after.update', prevData, newData, req);
    }
    await this.handleRichTextMentions(prevData, newData, req);
  }

  public async beforeDelete(
    data: Record<string, any>,
    req: NcRequest,
    params?: {
      allowSystemColumn?: boolean;
    },
  ): Promise<void> {
    const { allowSystemColumn = false } = params || {};

    if (!allowSystemColumn && this.model.synced) {
      NcError.get(this.context).prohibitedSyncTableOperation({
        modelName: this.model.title,
        operation: 'delete',
      });
    }

    await this.handleHooks('before.delete', null, data, req);
  }

  public async beforeBulkDelete(
    _data: Record<string, any>[],
    _req: NcRequest,
    params?: {
      allowSystemColumn?: boolean;
    },
  ): Promise<void> {
    const { allowSystemColumn = false } = params || {};

    if (!allowSystemColumn && this.model.synced) {
      NcError.get(this.context).prohibitedSyncTableOperation({
        modelName: this.model.title,
        operation: 'delete',
      });
    }
  }

  protected async handleHooks(
    hookName: string,
    prevData: Record<string, any> | Record<string, any>[] | null,
    newData: Record<string, any> | Record<string, any>[] | null,
    req: NcRequest,
  ): Promise<void> {
    // Webhook destinations are server-side and configured by the workspace
    // owner — they receive whatever the caller passes here. Public-viewer
    // email redaction is applied at the API response boundary (in afterX
    // methods, after this hook fires), not in the data layer, so write paths
    // that opt in via `skipPublicRedaction` on their read deliver full emails
    // to webhooks while the API response remains redacted.
    //
    // The webhook listener runs asynchronously (it yields on its first await),
    // but `redactPublicForResponse` mutates the SAME data object in place
    // immediately after this emit. In public-viewer context that means the
    // listener would otherwise read already-redacted (blank) emails. Snapshot
    // the payload here so the webhook keeps the full, unredacted values.
    //
    // Only `after.*` events carry the read-back row that gets redacted later;
    // `before.*` events carry the raw write payload (which may hold
    // non-cloneable values like knex builders), so they are never cloned. The
    // try/catch is a final guard: a non-cloneable payload must never crash the
    // write — worst case the webhook gets the live object (a public email may
    // show a blank user), which is strictly better than failing the insert.
    const snapshot = (d: typeof prevData) => {
      if (!this.context?.is_public || !d || !hookName?.startsWith('after')) {
        return d;
      }
      try {
        return structuredClone(d);
      } catch (e) {
        logger.warn(
          `handleHooks: could not snapshot ${hookName} payload: ${e?.message}`,
        );
        return d;
      }
    };

    Noco.eventEmitter.emit(HANDLE_WEBHOOK, {
      // Webhook reads are server-side: never public, so formulas keep emails.
      context: {
        ...this.context,
        cache: false,
        cacheMap: undefined,
        is_public: false,
      },
      hookName,
      prevData: snapshot(prevData),
      newData: snapshot(newData),
      user: req?.user,
      viewId: this.viewId,
      modelId: this.model.id,
      tnPath: this.tnPath,
    });
  }

  // Apply public-viewer email redaction to data destined for the API response,
  // after webhook hooks have fired with full emails. Idempotent — redacting
  // already-redacted data is a no-op. Variadic so callers can pass multiple
  // payloads in one call (e.g. prevData + newData on updates).
  protected async redactPublicForResponse(...payloads: any[]): Promise<void> {
    if (!this.context?.is_public) return;
    const userColumns = await this._getUserBearingColumns();
    if (!userColumns.length) return;
    for (const p of payloads) {
      if (p == null) continue;
      await this._applyPublicEmailRedaction(p, userColumns);
    }
  }

  public async errorInsert(
    _e: Error,
    _data: Record<string, any>,
    _cookie: NcRequest,
  ) {}

  public async errorUpdate(
    _e: Error,
    _data: Record<string, any>,
    _cookie: NcRequest,
  ) {}

  // todo: handle composite primary key
  public extractPksValues(data: Record<string, any>, asString = false) {
    return dataWrapper(data).extractPksValue(this.model, asString);
  }

  // Search index tracking is EE: the EE model overrides these no-ops.

  /** Queue rows for the search index. */
  public async trackSearchIndexChange(
    _rows: Record<string, any>[] | Record<string, any> | null,
    _prev?: Record<string, any>[] | Record<string, any> | null,
  ) {}

  /** Rows whose links changed, by pk. */
  public async trackSearchIndexIds(_ids: Array<string | number>) {}

  /** Rows just written, tracked before a readback that can throw. */
  public async trackSearchIndexWritten(_ids: Array<string | number>) {}

  /** For a write whose after hook doesn't report its rows again. */
  public forgetSearchIndexWritten(_ids: Array<string | number>) {}

  /** Rows a bulk insert just committed; resolves to the ids to forget after its hooks. */
  public async trackSearchIndexInserted(
    _rows: Record<string, any>[],
  ): Promise<Array<string | number> | undefined> {
    return undefined;
  }

  /** Rows a bulk write stamped at or after `since`, ids unknown. */
  public async trackSearchIndexSince(_since: Date) {}

  /** Belongs-to parents rows are about to move away from; call the result after the write. */
  public async searchIndexOldParents(
    _rowIds: Array<string | number>,
    _columnNames: Iterable<string>,
  ): Promise<() => Promise<void>> {
    return async () => {};
  }

  protected async errorDelete(
    _e: Error,
    _id: Record<string, any>,
    _cookie: NcRequest,
  ) {}

  async validate(
    data: Record<string, any>,
    columns?: Column[],
    {
      typecast,
      allowSystemColumn,
      missingOptions,
    }: {
      typecast?: boolean;
      allowSystemColumn?: boolean;
      // Typecast: collects missing options for the caller to add once every
      // row has passed; without it, this row's are added once it passes.
      missingOptions?: Map<Column, Set<any>>;
    } = {
      typecast: false,
      allowSystemColumn: false,
    },
  ): Promise<boolean> {
    const cols = columns || (await this.model.getColumns());
    const rowMissingOptions = missingOptions ?? new Map<Column, Set<any>>();
    // let cols = Object.keys(this.columns);
    for (let i = 0; i < cols.length; ++i) {
      const column = this.model.columns[i];

      if (column.title in data) {
        if (
          isCreatedOrLastModifiedTimeCol(column) ||
          isCreatedOrLastModifiedByCol(column)
        ) {
          NcError.get(this.context).badRequest(
            `Column "${column.title}" is auto generated and cannot be updated`,
          );
        }

        if (column.system && !allowSystemColumn) {
          let shouldThrow = true;

          // allow updating order column (required for undo/redo operations)
          // TODO: add undo flag here
          if (column.uidt === UITypes.Order) {
            shouldThrow = false;
          }

          // allow updating ForeignKey since we are using it for belongs to
          if (column.uidt === UITypes.ForeignKey) {
            shouldThrow = false;
          }

          // allow updating self link column (system counter part)
          else if (isSelfLinkCol(column)) {
            shouldThrow = false;
          }

          if (shouldThrow) {
            NcError.get(this.context).badRequest(
              `Column "${column.title}" is system column and cannot be updated`,
            );
          }
        }

        if (!allowSystemColumn && column.readonly) {
          NcError.get(this.context).badRequest(
            `Column "${column.title}" is readonly column and cannot be updated`,
          );
        }
      }
      try {
        await this.validateOptions(column, data);
      } catch (ex) {
        if (ex instanceof OptionsNotExistsError && typecast) {
          this.collectMissingOptions(rowMissingOptions, column, ex.options);
        } else {
          throw ex;
        }
      }

      // Validates the constraints on the data based on the column definitions
      this.validateConstraints(column, data);

      // skip validation if `validate` is undefined or false
      if (!column?.meta?.validate || !column?.validate) continue;

      const validate = column.getValidators();
      const cn = column.column_name;
      const columnTitle = column.title;
      if (!validate) continue;

      await validateFuncOnColumn({
        value: data?.[cn] ?? data?.[columnTitle] ?? data?.[column.id],
        column,
        apiVersion: this.context.api_version,
        customValidators: customValidators as any,
      });
    }
    if (!missingOptions) {
      await this.appendCollectedOptions(rowMissingOptions);
    }
    return true;
  }

  /*
   *  Utility method to validate database constraints
   */
  protected validateConstraints(
    column: Column<any>,
    data: Record<string, any>,
  ) {
    if (
      // skip dtxp length check for date/time columns where dtxp represents precision, not max length
      ![UITypes.Date, UITypes.DateTime, UITypes.Time].includes(column.uidt) &&
      typeof data[column.title] === 'string' &&
      typeof column.dtxp === 'number' &&
      column.dtxp < data[column.title]?.length
    ) {
      NcError.get(this.context).badRequest(
        `Column "${column.title}" value exceeds the maximum length of ${column.dtxp}`,
      );
    }
  }

  public async getHighestOrderInTable(): Promise<BigNumber> {
    const orderColumn = this.model.columns.find(
      (c) => c.uidt === UITypes.Order,
    );

    if (!orderColumn) {
      return null;
    }

    const qb = this.dbDriver(this.tnPath)
      .max(`${orderColumn.column_name} as max_order`)
      .first();

    const softDeleteFilter = await this.getSoftDeleteFilter();
    if (softDeleteFilter) {
      qb.where(softDeleteFilter);
    }

    const orderQuery = await qb;

    const order = new BigNumber(orderQuery ? orderQuery['max_order'] || 0 : 0);

    return order.plus(ORDER_STEP_INCREMENT);
  }

  // method for validating otpions if column is single/multi select
  protected async validateOptions(
    column: Column<any>,
    insertOrUpdateObject: Record<string, any>,
  ) {
    const res = await this.findMissingOptions(column, insertOrUpdateObject);
    if (res?.missing.length) {
      NcError.get(this.context).optionsNotExists({
        columnTitle: column.title,
        validOptions: res.options,
        options: res.missing,
      });
    }
  }

  /** Values of a select cell that aren't options of the column yet. */
  protected async findMissingOptions(
    column: Column<any>,
    insertOrUpdateObject: Record<string, any>,
  ): Promise<{ options: string[]; missing: any[] } | undefined> {
    // if SingleSelect or MultiSelect, then validate the options
    if (
      !(
        column.uidt === UITypes.SingleSelect ||
        column.uidt === UITypes.MultiSelect
      )
    ) {
      return;
    }

    const columnTitle = column.title;
    const columnName = column.column_name;
    const columnValue =
      insertOrUpdateObject?.[columnTitle] ?? insertOrUpdateObject?.[columnName];
    if (!columnValue) {
      return;
    }

    // Checked per row: the column's loaded options, not a re-read each time.
    const selectOptionsMeta = (column.colOptions ??
      (await column.getColOptions())) as { options: SelectOption[] };
    const options = selectOptionsMeta?.options?.map((opt) => opt.title) || [];

    let columnValueArr: any[];

    // if multi select, then split the values if it is not an array
    if (column.uidt === UITypes.MultiSelect) {
      if (Array.isArray(columnValue)) {
        columnValueArr = columnValue;
      } else {
        columnValueArr = `${columnValue}`.split(',').map((val) => {
          // If options has any extra space option then return as it is
          if (options.includes(val)) return val;

          // If options does not have the option then return the trimmed value
          return val.trim();
        });
      }
    } else {
      columnValueArr = [columnValue];
    }

    const notExistedOptions: any[] = [];
    for (let j = 0; j < columnValueArr.length; ++j) {
      const val = columnValueArr[j];
      if (!options.includes(val) && !options.includes(`'${val}'`)) {
        notExistedOptions.push(val);
      }
    }
    return { options, missing: notExistedOptions };
  }

  protected collectMissingOptions(
    missingOptions: Map<Column, Set<any>>,
    column: Column,
    titles: any[],
  ) {
    const titlesOfColumn = missingOptions.get(column) ?? new Set<any>();
    titles.forEach((title) => titlesOfColumn.add(title));
    missingOptions.set(column, titlesOfColumn);
  }

  /** Typecast: adds the options `validate` found missing, one append per column. */
  protected async appendCollectedOptions(
    missingOptions: Map<Column, Set<any>>,
    broadcast = true,
  ) {
    for (const [column, titles] of missingOptions) {
      await this.appendSelectOptions(column, [...titles], broadcast);
    }
  }

  /**
   * Adds `titles` as options of a select column. Open grids aren't told: call
   * `broadcastSelectOptions` once the last options are in.
   */
  public async addSelectOptions(column: Column, titles: string[]) {
    await this.appendSelectOptions(column, titles, false);
  }

  /** Creates `titles` as options of `column` and refreshes what the request holds. */
  protected async appendSelectOptions(
    column: Column,
    titles: any[],
    broadcast: boolean,
  ) {
    const options = await SelectOption.appendMissing(
      this.context,
      column,
      titles,
    );
    column.colOptions = { options };

    // Refresh only what can hold this column in the request's meta cache. The
    // getColOptions entry gets the new options, so rebuilds don't reread the
    // whole list; the rest is dropped. Instances still held elsewhere (e.g. a
    // Model cached by alias) share the column objects updated above.
    const cacheMap = this.context.cacheMap;
    if (cacheMap) {
      for (const key of [...cacheMap.keys()]) {
        // Column.getColOptions `<colId>`
        if (key.endsWith(`:${column.id}`)) {
          cacheMap.set(key, Promise.resolve(column.colOptions));
        } else if (
          // Column.get `<colId>:[d]`
          key.endsWith(`:${column.id}:`) ||
          key.endsWith(`:${column.id}:d`) ||
          // Column.list `<modelId>:<viewId>:[d]`, Model.get / getByIdOrName `<modelId>:[d]`
          key.includes(`:${column.fk_model_id}:`) ||
          // Model.getByAliasOrId `<baseId>:<sourceId>:<modelId>`
          key.endsWith(`:${column.fk_model_id}`)
        ) {
          cacheMap.delete(key);
        }
      }
    }

    if (broadcast) await this.broadcastSelectOptions(column);
  }

  /** Tells open grids that `column` has new options. */
  public async broadcastSelectOptions(column: Column) {
    const UpdatedColumn = await Column.get(this.context, {
      colId: column.id,
    });

    const table = await Model.getWithInfo(this.context, {
      id: column.fk_model_id,
    });

    NocoSocket.broadcastEvent(this.context, {
      event: EventType.META_EVENT,
      payload: {
        action: 'column_update',
        payload: {
          table: tableForBroadcast(table),
          column: UpdatedColumn,
          // Appending options leaves every existing row as it was.
          skipDataReload: true,
        },
      },
    });
  }

  async addChild({
    colId,
    rowId,
    childId,
    cookie,
    onlyUpdateAuditLogs,
    prevData,
  }: {
    colId: string;
    rowId: string;
    childId: string;
    cookie?: any;
    onlyUpdateAuditLogs?: boolean;
    prevData?: Record<string, any>;
  }) {
    await this.checkPermission({
      entity: PermissionEntity.FIELD,
      entityId: colId,
      permission: PermissionKey.RECORD_FIELD_EDIT,
      user: cookie?.user,
      req: cookie,
    });

    await this.model.getColumns();
    const column = this.model.columnsById[colId];

    if (
      !column ||
      ![UITypes.LinkToAnotherRecord, UITypes.Links].includes(column.uidt)
    )
      NcError.get(this.context).fieldNotFound(colId);

    const colOptions = await column.getColOptions<LinkToAnotherRecordColumn>();

    // return if onlyUpdateAuditLogs is true and is not bt column
    if (onlyUpdateAuditLogs && colOptions.type !== RelationTypes.BELONGS_TO) {
      return;
    }

    await assertLinkSourceWritable(this.context, column);

    const relationManager = await RelationManager.getRelationManager(
      this,
      colId,
      { rowId, childId },
    );
    await relationManager.addChild({
      onlyUpdateAuditLogs,
      prevData,
      req: cookie,
    });

    await this.writeLinkAudits(
      await relationManager.getAuditUpdateObj(cookie),
      'addChild',
    );
  }

  /**
   * Update hooks for the parents a multi-field update links or unlinks through
   * belongs-to FKs, as the link API fires them. Call before the write; the
   * updated row gets its event from afterUpdate.
   */
  protected async captureFkLinkHooks(
    prevData: Record<string, any>,
    updateObj: Record<string, any>,
    cookie: any,
  ): Promise<Awaited<ReturnType<typeof captureLinkHooks>> | null> {
    try {
      const columns = await this.model.getColumns();
      const updatedFkColumns = columns.filter(
        (c) => c.uidt === UITypes.ForeignKey && c.column_name in updateObj,
      );
      if (!updatedFkColumns.length || isWebhookIgnored(cookie)) return null;

      const rowId = this.extractPksValues(prevData, true);
      const changes: LinkHookChange[] = [];
      for (const column of columns) {
        if (column.uidt !== UITypes.LinkToAnotherRecord || isLinkV2(column))
          continue;
        const colOptions =
          await column.getColOptions<LinkToAnotherRecordColumn>();
        if (colOptions.type !== RelationTypes.BELONGS_TO) continue;
        const fkColumn = updatedFkColumns.find(
          (c) => c.id === colOptions.fk_child_column_id,
        );
        if (!fkColumn) continue;
        const prevFk = prevData?.[fkColumn.title] ?? null;
        const newFk = updateObj[fkColumn.column_name] ?? null;
        if (`${prevFk}` === `${newFk}`) continue;
        const parentColumn = await colOptions.getParentColumn();
        if (!parentColumn) continue;

        if (parentColumn.pk) {
          const parentIds = newFk === null ? [] : [newFk];
          changes.push({
            column,
            rowIds: [rowId],
            refRowIds: parentIds,
            linkedRefRowIds: parentIds,
            // Picks up the current parent, so an unlink notifies it too
            replace: new Map([[String(rowId), parentIds]]),
          });
          continue;
        }

        // FK on a non-key column: the current parent can't be read by pk, so resolve both
        const relationContext = (
          await RelationManager.getRelationManager(this, column.id, {
            rowId,
            childId: newFk ?? prevFk,
          })
        ).getRelationContext();
        // The lookups below query the parent table: skip them when no hook listens
        if (!(await relationContext.parentBaseModel.hasActiveUpdateHooks()))
          continue;
        const oldParentId = await this.fkParentPk(
          relationContext,
          prevFk,
          prevData?.[column.title],
        );
        const newParentId = await this.fkParentPk(relationContext, newFk);
        const linked = ncIsNullOrUndefined(newParentId) ? [] : [newParentId];
        changes.push({
          column,
          rowIds: [rowId],
          refRowIds: ncIsNullOrUndefined(oldParentId)
            ? linked
            : [oldParentId, ...linked],
          linkedRefRowIds: linked,
        });
      }
      if (!changes.length) return null;
      return await captureLinkHooks({
        baseModel: this,
        changes,
        req: cookie,
        notifiedRowIds: [rowId],
      });
    } catch (e) {
      logger.error(`[updateByPk] link hooks failed: ${e.message}`, e.stack);
      return null;
    }
  }

  /**
   * Link/unlink audits for the belongs-to FKs a multi-field update changed: the update's own audit
   * leaves out FK (system) columns. Audits only; the update has written the FKs.
   */
  protected async auditFkLinkChanges(
    prevData: Record<string, any>,
    newData: Record<string, any>,
    updateObj: Record<string, any>,
    cookie: any,
  ) {
    try {
      const columns = await this.model.getColumns();
      const updatedFkColumns = columns.filter(
        (c) => c.uidt === UITypes.ForeignKey && c.column_name in updateObj,
      );
      if (!updatedFkColumns.length || !(await this.isDataAuditEnabled()))
        return;

      const rowId = this.extractPksValues(newData, true);

      for (const column of columns) {
        if (column.uidt !== UITypes.LinkToAnotherRecord || isLinkV2(column))
          continue;
        const colOptions =
          await column.getColOptions<LinkToAnotherRecordColumn>();
        if (colOptions.type !== RelationTypes.BELONGS_TO) continue;

        const fkColumn = updatedFkColumns.find(
          (c) => c.id === colOptions.fk_child_column_id,
        );
        if (!fkColumn) continue;

        const prevFk = prevData?.[fkColumn.title] ?? null;
        const newFk = newData?.[fkColumn.title] ?? null;
        if (`${prevFk}` === `${newFk}`) continue;

        const relationManager = await RelationManager.getRelationManager(
          this,
          column.id,
          { rowId, childId: newFk ?? prevFk },
        );
        const relationContext = relationManager.getRelationContext();
        relationManager.collectFkChangeAudits({
          oldParentId: await this.fkParentPk(
            relationContext,
            prevFk,
            prevData?.[column.title],
          ),
          newParentId: await this.fkParentPk(
            relationContext,
            newFk,
            newData?.[column.title],
          ),
        });
        await this.writeLinkAudits(
          await relationManager.getAuditUpdateObj(cookie),
          'updateByPk',
        );
      }
    } catch (e) {
      logger.error(`[updateByPk] link audit failed: ${e.message}`, e.stack);
    }
  }

  /**
   * Parent pk for a belongs-to FK value. The FK can reference a non-key column: take the key
   * from the nested parent record, else look it up. Null when no parent row matches.
   */
  protected async fkParentPk(
    {
      parentTable,
      parentColumn,
      parentBaseModel,
      parentTn,
    }: ReturnType<RelationManager['getRelationContext']>,
    fk: string | null,
    parent?: Record<string, any>,
  ): Promise<string | null> {
    if (ncIsNullOrUndefined(fk)) return null;
    if (parent) return getCompositePkValue(parentTable.primaryKeys, parent);
    if (parentColumn.pk) return fk;
    const row = await parentBaseModel.execAndParse(
      parentBaseModel
        .dbDriver(parentTn)
        .select(parentTable.primaryKeys.map((pk) => pk.column_name))
        .where(parentColumn.column_name, fk)
        .first(),
      null,
      { raw: true, first: true },
    );
    return row ? getCompositePkValue(parentTable.primaryKeys, row) : null;
  }

  private async writeLinkAudits(
    auditObjs: Awaited<ReturnType<RelationManager['getAuditUpdateObj']>>,
    callerTag: string,
  ) {
    try {
      if (!auditObjs.length || !(await this.isDataAuditEnabled())) return;

      // Pre-resolve LTAR display value overrides per unique columnId. When
      // no LTAR in the batch carries `fk_display_value_column_id` (the >99%
      // case), `hasAny` is false and we skip threading `displayColumn`
      // through `fetchDisplayValueMap`/`displayValueMapKey` entirely — the
      // values fall back to the table's primary value (pre-override behavior).
      const { refByColId, sourceByColId, hasAny } =
        await this.resolveLtarOverrideColsForBatch(auditObjs);

      const refDisplayColFor = (obj: (typeof auditObjs)[number]) =>
        hasAny && obj.columnId ? refByColId.get(obj.columnId) : undefined;
      const sourceDisplayColFor = (obj: (typeof auditObjs)[number]) =>
        hasAny && obj.columnId ? sourceByColId.get(obj.columnId) : undefined;

      const missingDvProps: {
        model: Model;
        id: any;
        displayColumn?: Column;
      }[] = [];
      for (const obj of auditObjs) {
        if (obj.displayValue === undefined)
          missingDvProps.push({
            model: obj.model,
            id: obj.rowId,
            displayColumn: sourceDisplayColFor(obj),
          });
        if (obj.refDisplayValue === undefined && obj.refModel) {
          missingDvProps.push({
            model: obj.refModel,
            id: obj.refRowId,
            displayColumn: refDisplayColFor(obj),
          });
        }
      }
      const dvMap = await this.fetchDisplayValueMap(missingDvProps);

      for (const obj of auditObjs) {
        const displayValue =
          obj.displayValue ??
          dvMap.get(
            displayValueMapKey({
              model: obj.model,
              id: obj.rowId,
              displayColumn: sourceDisplayColFor(obj),
            }),
          );
        const refDisplayValue =
          obj.refDisplayValue ??
          dvMap.get(
            displayValueMapKey({
              model: obj.refModel,
              id: obj.refRowId,
              displayColumn: refDisplayColFor(obj),
            }),
          );

        const opType =
          obj.opSubType === AuditOperationSubTypes.LINK_RECORD
            ? AuditV1OperationTypes.DATA_LINK
            : AuditV1OperationTypes.DATA_UNLINK;

        try {
          await Audit.insert(
            await generateAuditV1Payload<DataLinkPayload | DataUnlinkPayload>(
              opType,
              {
                context: {
                  ...this.context,
                  source_id: obj.model.source_id,
                  fk_model_id: obj.model.id,
                  row_id: this.extractPksValues(obj.rowId, true) as string,
                },
                details: {
                  table_title: obj.model.title,
                  ref_table_title: obj.refModel.title,
                  link_field_title: obj.columnTitle,
                  link_field_id: obj.columnId,
                  row_id: obj.rowId,
                  ref_row_id: obj.refRowId,
                  display_value: displayValue,
                  ref_display_value: refDisplayValue,
                  type: obj.type,
                },
                req: obj.req,
              },
            ),
          );
        } catch (e) {
          logger.error(
            `[${callerTag}] audit write failed: ${e.message}`,
            e.stack,
          );
        }
      }
    } catch (e) {
      logger.error(`[${callerTag}] audit batch failed: ${e.message}`, e.stack);
    }
  }

  public async afterAddChild({
    columnTitle,
    columnId,
    rowId,
    refRowId,
    req,
    model = this.model,
    refModel = this.model,
    displayValue,
    refDisplayValue,
    type,
  }: {
    columnTitle: string;
    columnId: string;
    refColumnTitle: string;
    rowId: unknown;
    refRowId: unknown;
    req: NcRequest;
    model: Model;
    refModel: Model;
    displayValue: unknown;
    refDisplayValue: unknown;
    type: RelationTypes;
  }): Promise<void> {
    // disable external source audit in cloud
    if (!(await this.isDataAuditEnabled())) {
      return;
    }

    if (!refDisplayValue) {
      refDisplayValue = await this.readByPkFromModel(
        refModel,
        undefined,
        true,
        refRowId,
        false,
        {},
        { ignoreView: true, getHiddenColumn: true, extractOnlyPrimaries: true },
      );
    }

    if (!displayValue) {
      displayValue = await this.readByPkFromModel(
        model,
        undefined,
        true,
        rowId,
        false,
        {},
        { ignoreView: true, getHiddenColumn: true, extractOnlyPrimaries: true },
      );
    }

    await Audit.insert(
      await generateAuditV1Payload<DataLinkPayload>(
        AuditV1OperationTypes.DATA_LINK,
        {
          context: {
            ...this.context,
            source_id: model.source_id,
            fk_model_id: model.id,
            row_id: this.extractPksValues(rowId, true) as string,
          },
          details: {
            table_title: model.title,
            ref_table_title: refModel.title,
            link_field_title: columnTitle,
            link_field_id: columnId,
            row_id: rowId,
            ref_row_id: refRowId,
            display_value: displayValue,
            ref_display_value: refDisplayValue,
            type,
          },
          req,
        },
      ),
    );
  }

  /** Rows as update hooks receive them, for a link change's before/after. */
  public async readRowsForLinkHooks(
    rowIds: unknown[],
    trx?: Knex.Transaction,
  ): Promise<Record<string, any>[]> {
    const pks = [...new Set(rowIds.map((id) => `${id}`))];
    if (!pks.length) return [];
    const reader = this.getNonPublicClone();
    const trxReader =
      trx &&
      new (this.constructor as typeof BaseModelSqlv2)({
        dbDriver: trx,
        model: this.model,
        viewId: this.viewId,
        context: reader.context,
        schema: this.schema,
        queryQueue: this._queryQueue,
      });
    return (trxReader ?? reader).chunkList({ pks, ignoreRls: true });
  }

  // A link change is audited as DATA_LINK / DATA_UNLINK, so only the update
  // hooks run here: workflows, webhooks and agents watching the link field.
  public async afterLinkUpdate(
    prevData: Record<string, any>[],
    newData: Record<string, any>[],
    req: NcRequest,
  ): Promise<void> {
    const ignoreWebhook = req?.query?.ignoreWebhook;
    if (ignoreWebhook !== undefined && ignoreWebhook !== 'false') return;

    const prevByPk = new Map(
      (prevData ?? []).map((d) => [`${this.extractPksValues(d, true)}`, d]),
    );
    const prev: Record<string, any>[] = [];
    const next: Record<string, any>[] = [];
    for (const d of newData ?? []) {
      const p = prevByPk.get(`${this.extractPksValues(d, true)}`);
      // Rows the link left untouched would read as no-op updates
      if (!p || equal(p, d)) continue;
      prev.push(p);
      next.push(d);
    }
    if (!next.length) return;

    if (next.length === 1) {
      await this.handleHooks('after.update', prev[0], next[0], req);
    } else {
      await this.handleHooks('after.bulkUpdate', prev, next, req);
    }
  }

  async afterAddOrRemoveChild(
    commonAuditObj: {
      opType: AuditV1OperationTypes;
      model: Model;
      refModel: Model;
      columnTitle: string;
      columnId: string;
      refColumnTitle: string;
      refColumnId: string;
      req: NcRequest;
    },
    auditObjs: Array<{
      rowId: unknown;
      refRowId: unknown;
      displayValue?: unknown;
      refDisplayValue?: unknown;
      type: RelationTypes;
    }>,
  ): Promise<void> {
    if (!(await this.isDataAuditEnabled())) {
      return;
    }

    if (collectLinkAudit(this, commonAuditObj, auditObjs)) return;

    const { opType, model, refModel, columnTitle, columnId, req } =
      commonAuditObj;

    const context = {
      ...this.context,
      base_id: model.base_id,
    };

    const refContext = {
      ...this.context,
      base_id: refModel.base_id,
    };

    // populate missing display values
    const refBaseModel = await Model.getBaseModelSQL(refContext, {
      model: refModel,
      dbDriver: this.dbDriver,
      queryQueue: this._queryQueue,
    });
    // a link is audited on both sides through one clone, so `model` need not be this.model
    const sourceBaseModel =
      model.id === this.model.id && model.base_id === this.model.base_id
        ? this
        : await Model.getBaseModelSQL(context, {
            model,
            dbDriver: this.dbDriver,
            queryQueue: this._queryQueue,
          });

    await model.getColumns();
    await refModel.getColumns();

    const missingDisplayValues = auditObjs.filter(
      (auditObj) => !auditObj.displayValue,
    );

    const missingRefDisplayValues = auditObjs.filter(
      (auditObj) => !auditObj.refDisplayValue,
    );

    // Per-LTAR display value override: ref-side reads this LTAR's
    // fk_display_value_column_id; source-side reads the paired (reverse) LTAR's
    // override. Both fall back to the table PV when no override is configured.
    const sourceDisplayCol = await this.resolveReverseLtarDisplayCol(
      columnId,
      model,
      refModel,
    );
    const refDisplayCol = await this.resolveLtarDisplayCol(columnId, refModel);

    const displayValueColumn = sourceDisplayCol ?? model.displayValue;
    const refDisplayValueColumn = refDisplayCol ?? refModel.displayValue;

    const displayValueMap = new Map<string, string>();
    const refDisplayValueMap = new Map<string, string>();

    if (missingDisplayValues.length > 0) {
      for (let i = 0; i < missingDisplayValues.length; i += 100) {
        const chunk = missingDisplayValues.slice(i, i + 100);

        const displayValues = await sourceBaseModel.list(
          {
            pks: chunk.map((auditObj) => auditObj.rowId).join(','),
            fieldsSet: new Set(
              [model.primaryKey?.title, displayValueColumn?.title].filter(
                Boolean,
              ),
            ),
          },
          {
            limitOverride: chunk.length,
            ignoreViewFilterAndSort: true,
          },
        );

        for (const displayValue of displayValues) {
          const pk = sourceBaseModel.extractPksValues(displayValue, true);

          displayValueMap.set(
            pk,
            await flattenDisplayValue(displayValue, displayValueColumn),
          );
        }
      }
    }

    if (missingRefDisplayValues.length > 0) {
      for (let i = 0; i < missingRefDisplayValues.length; i += 100) {
        const chunk = missingRefDisplayValues.slice(i, i + 100);

        const refDisplayValues = await refBaseModel.list(
          {
            pks: chunk.map((auditObj) => auditObj.refRowId).join(','),
            fieldsSet: new Set(
              [refModel.primaryKey?.title, refDisplayValueColumn?.title].filter(
                Boolean,
              ),
            ),
          },
          {
            limitOverride: chunk.length,
            ignoreViewFilterAndSort: true,
          },
        );

        for (const refDisplayValue of refDisplayValues) {
          const pk = refBaseModel.extractPksValues(refDisplayValue, true);

          refDisplayValueMap.set(
            pk,
            await flattenDisplayValue(refDisplayValue, refDisplayValueColumn),
          );
        }
      }
    }

    const auditPayloads = await Promise.all(
      auditObjs.map(async (auditObj) => {
        if (!auditObj.refDisplayValue) {
          auditObj.refDisplayValue = refDisplayValueMap.get(
            `${auditObj.refRowId}`,
          );
        }
        if (!auditObj.displayValue) {
          auditObj.displayValue = displayValueMap.get(`${auditObj.rowId}`);
        }
        // Build and return the audit payload.
        return generateAuditV1Payload<DataLinkPayload>(opType, {
          context: {
            ...context,
            source_id: model.source_id,
            fk_model_id: model.id,
            row_id: this.extractPksValues(auditObj.rowId, true) as string,
          },
          details: {
            table_title: model.title,
            ref_table_title: refModel.title,
            link_field_title: columnTitle,
            link_field_id: columnId,
            row_id: auditObj.rowId,
            ref_row_id: auditObj.refRowId,
            display_value: auditObj.displayValue,
            ref_display_value: auditObj.refDisplayValue,
            type: auditObj.type,
          },
          req,
        });
      }),
    );

    await Audit.insert(auditPayloads);
  }

  async removeChild({
    colId,
    rowId,
    childId,
    cookie,
  }: {
    colId: string;
    rowId: string;
    childId: string;
    cookie?: any;
  }) {
    await this.checkPermission({
      entity: PermissionEntity.FIELD,
      entityId: colId,
      permission: PermissionKey.RECORD_FIELD_EDIT,
      user: cookie?.user,
      req: cookie,
    });

    await this.model.getColumns();
    const column = this.model.columnsById[colId];
    if (
      !column ||
      ![UITypes.LinkToAnotherRecord, UITypes.Links].includes(column.uidt)
    )
      NcError.get(this.context).fieldNotFound(colId);

    await assertLinkSourceWritable(this.context, column);

    const relationManager = await RelationManager.getRelationManager(
      this,
      colId,
      { rowId, childId },
    );
    await relationManager.removeChild({
      req: cookie,
    });

    await this.writeLinkAudits(
      await relationManager.getAuditUpdateObj(cookie),
      'removeChild',
    );
  }

  public async afterRemoveChild({
    columnTitle,
    columnId,
    rowId,
    refRowId,
    req,
    model = this.model,
    refModel = this.model,
    displayValue,
    refDisplayValue,
    type,
  }: {
    columnTitle: string;
    columnId: string;
    refColumnTitle: string;
    rowId: unknown;
    refRowId: unknown;
    req: NcRequest;
    model: Model;
    refModel: Model;
    displayValue: unknown;
    refDisplayValue: unknown;
    type: RelationTypes;
  }): Promise<void> {
    // disable external source audit in cloud
    if (!(await this.isDataAuditEnabled())) {
      return;
    }
    if (!refDisplayValue) {
      refDisplayValue = await this.readByPkFromModel(
        refModel,
        undefined,
        true,
        refRowId,
        false,
        {},
        { ignoreView: true, getHiddenColumn: true, extractOnlyPrimaries: true },
      );
    }

    if (!displayValue) {
      displayValue = await this.readByPkFromModel(
        model,
        undefined,
        true,
        rowId,
        false,
        {},
        { ignoreView: true, getHiddenColumn: true, extractOnlyPrimaries: true },
      );
    }

    await Audit.insert(
      await generateAuditV1Payload<DataUnlinkPayload>(
        AuditV1OperationTypes.DATA_UNLINK,
        {
          context: {
            ...this.context,
            source_id: model.source_id,
            fk_model_id: model.id,
            row_id: this.extractPksValues(rowId, true) as string,
          },
          details: {
            table_title: model.title,
            ref_table_title: refModel.title,
            link_field_title: columnTitle,
            link_field_id: columnId,
            row_id: rowId,
            ref_row_id: refRowId,
            display_value: displayValue,
            ref_display_value: refDisplayValue,
            type,
          },
          req,
        },
      ),
    );
  }

  /**
   * Column a kanban groups by. A foreign-key link groups by the foreign key it
   * owns; a link kept in a junction table is returned itself (with colOptions),
   * and groups by `getGroupingKeyQuery`.
   */
  public async resolveGroupingColumn(groupColumnId: string): Promise<Column> {
    const columns = await this.model.getColumns();
    const column = columns?.find((col) => col.id === groupColumnId);

    if (!column) NcError.get(this.context).fieldNotFound(groupColumnId);

    if (
      column.uidt !== UITypes.LinkToAnotherRecord &&
      column.uidt !== UITypes.Links
    )
      return column;

    const colOptions = await column.getColOptions<LinkToAnotherRecordColumn>();
    const linkColumn = setModelContext(
      new Column({ ...column, colOptions }),
      this.context,
    );

    // Junction links group through a correlated subquery, supported on Postgres only
    if (isKanbanJunctionLink(linkColumn) && !this.isPg)
      NcError.get(this.context).notImplemented(
        'Stacking by a many-to-one link outside Postgres',
      );

    if (
      getKanbanStackType(linkColumn, { junctionLinks: true }) !==
      KanbanStackType.Link
    )
      NcError.get(this.context).notImplemented('Grouping for virtual columns');

    if (isKanbanJunctionLink(linkColumn)) return linkColumn;

    const fkColumn = columns.find(
      (col) => col.id === colOptions.fk_child_column_id,
    );
    if (!fkColumn)
      NcError.get(this.context).notImplemented('Grouping for virtual columns');

    return fkColumn;
  }

  /** Whether a grouping column (from `resolveGroupingColumn`) is a junction link. */
  public isJunctionGroupingColumn(column: Column) {
    return (
      (column.uidt === UITypes.LinkToAnotherRecord ||
        column.uidt === UITypes.Links) &&
      isKanbanJunctionLink(column)
    );
  }

  /**
   * For a belongs-to link's foreign key whose linked table keeps trashed
   * records: a subquery of the live linked record a row names, so a key naming
   * a trashed one groups as empty, as the link itself reads. Null otherwise.
   * Memoised per column: one instance serves one request.
   */
  public getTrashAwareFkGroupParent(
    column: Column,
  ): Promise<TrashAwareFkGroupParent | null> {
    if (isVirtualCol(column)) return Promise.resolve(null);
    let parent = this._trashAwareFkGroupParents.get(column.id);
    if (!parent) {
      parent = this.resolveTrashAwareFkGroupParent(column);
      this._trashAwareFkGroupParents.set(column.id, parent);
    }
    return parent;
  }

  private async resolveTrashAwareFkGroupParent(
    column: Column,
  ): Promise<TrashAwareFkGroupParent | null> {
    for (const linkColumn of await this.model.getColumns()) {
      if (!isLinksOrLTAR(linkColumn)) continue;
      const relation =
        await linkColumn.getColOptions<LinkToAnotherRecordColumn>();
      if (
        relation?.fk_child_column_id !== column.id ||
        !isFkBelongsToLink({ ...linkColumn, colOptions: relation })
      )
        continue;

      const { parentContext } = await relation.getParentChildContext(
        linkColumn,
      );
      const parentColumn = await relation.getParentColumn();
      const parentModel = await parentColumn?.getModel();
      // A cross-base parent shares the connection, as the link's own filters assume
      if (
        !parentModel ||
        (parentModel.source_id !== this.model.source_id &&
          !relation.isCrossBaseLink())
      )
        return null;
      const parentBaseModel = await Model.getBaseModelSQL(parentContext, {
        model: parentModel,
        dbDriver: this.dbDriver,
      });
      const parentAlias = '__nc_grp_parent';
      const softDeleteFilter = await getAliasedSoftDeleteFilter(
        parentBaseModel,
        parentAlias,
      );
      if (!softDeleteFilter) return null;

      const parentRef = `${parentAlias}.${parentColumn.column_name}`;
      return {
        parentRef,
        liveParent: (rootRef: string = this.tnPath) =>
          this.dbDriver(
            parentBaseModel.getTnPath(parentModel.table_name, parentAlias),
          )
            .where(
              parentRef,
              this.dbDriver.raw('??', [`${rootRef}.${column.column_name}`]),
            )
            .where(softDeleteFilter),
      };
    }
    return null;
  }

  /** Whether a grouping column's key is an expression (`getGroupingKeyQuery`), not the column. */
  public async usesGroupingKeyQuery(column: Column) {
    return (
      this.isJunctionGroupingColumn(column) ||
      !!(await this.getTrashAwareFkGroupParent(column))
    );
  }

  /**
   * Narrows `qb` to one stack of a keyed grouping column, or undefined for a
   * column compared directly.
   */
  public async getGroupingStackFilter(column: Column) {
    if (this.isJunctionGroupingColumn(column))
      return this.getJunctionStackFilter(column);

    const fkParent = await this.getTrashAwareFkGroupParent(column);
    if (!fkParent) return undefined;
    const fkRef = `${this.tnPath}.${column.column_name}`;
    return (qb: Knex.QueryBuilder, key: string | number | null) => {
      const live = fkParent.liveParent().select(this.dbDriver.raw('1'));
      if (key === null)
        return qb.where((inner) =>
          inner.whereNull(fkRef).orWhereNotExists(live),
        );
      return qb.where(fkRef, key).whereExists(live);
    };
  }

  /**
   * SQL for a row's group key: the column itself, or for a junction link the id
   * of the one record it names (null when unlinked or that record is deleted),
   * as for a belongs-to foreign key whose linked table keeps trashed records.
   * `rootRef` is how the outer query names this table. Wrapped: a Knex.Raw is
   * thenable, so resolving a promise with one would run it.
   */
  public async getGroupingKeyQuery(
    column: Column,
    rootRef: string = this.tnPath,
  ): Promise<{ sql: Knex.Raw }> {
    if (!this.isJunctionGroupingColumn(column)) {
      const fkParent = await this.getTrashAwareFkGroupParent(column);
      if (fkParent) {
        return {
          sql: rawFromBuilder(
            this.dbDriver,
            fkParent.liveParent(rootRef).select(fkParent.parentRef),
          ).wrap('(', ')'),
        };
      }
      return {
        sql: this.dbDriver.raw('??', [`${rootRef}.${column.column_name}`]),
      };
    }

    const relation = column.colOptions as LinkToAnotherRecordColumn;
    const { parentContext, mmContext } = await relation.getParentChildContext(
      column,
    );
    const childColumn = await relation.getChildColumn();
    const parentColumn = await relation.getParentColumn();
    const parentModel = await parentColumn.getModel();
    const mmModel = await relation.getMMModel();
    const mmChildColumn = await relation.getMMChildColumn();
    const mmParentColumn = await relation.getMMParentColumn();

    const parentBaseModel = await Model.getBaseModelSQL(parentContext, {
      model: parentModel,
      dbDriver: this.dbDriver,
    });
    const mmBaseModel = await Model.getBaseModelSQL(mmContext, {
      model: mmModel,
      dbDriver: this.dbDriver,
    });

    const parentAlias = '__nc_grp_parent';
    const mmAlias = '__nc_grp_mm';

    const keyQb = this.dbDriver(
      parentBaseModel.getTnPath(parentModel.table_name, parentAlias),
    )
      .select(`${parentAlias}.${parentColumn.column_name}`)
      .innerJoin(
        mmBaseModel.getTnPath(mmModel.table_name, mmAlias),
        `${mmAlias}.${mmParentColumn.column_name}`,
        `${parentAlias}.${parentColumn.column_name}`,
      )
      .where(
        `${mmAlias}.${mmChildColumn.column_name}`,
        this.dbDriver.raw('??', [`${rootRef}.${childColumn.column_name}`]),
      )
      // Stable when stray junction rows link one card twice
      .orderBy(`${parentAlias}.${parentColumn.column_name}`)
      .limit(1);

    const softDeleteFilter = await getAliasedSoftDeleteFilter(
      parentBaseModel,
      parentAlias,
    );
    if (softDeleteFilter) keyQb.where(softDeleteFilter);

    return { sql: rawFromBuilder(this.dbDriver, keyQb).wrap('(', ')') };
  }

  /**
   * Linked (non-deleted) records of a junction link, joined to its junction
   * table, and how a row of this table is referenced from outside.
   */
  private async getJunctionLinkedRows(column: Column) {
    const relation = column.colOptions as LinkToAnotherRecordColumn;
    const { parentContext, mmContext } = await relation.getParentChildContext(
      column,
    );
    const childColumn = await relation.getChildColumn();
    const parentColumn = await relation.getParentColumn();
    const parentModel = await parentColumn.getModel();
    const mmModel = await relation.getMMModel();
    const mmChildColumn = await relation.getMMChildColumn();
    const mmParentColumn = await relation.getMMParentColumn();

    const parentBaseModel = await Model.getBaseModelSQL(parentContext, {
      model: parentModel,
      dbDriver: this.dbDriver,
    });
    const mmBaseModel = await Model.getBaseModelSQL(mmContext, {
      model: mmModel,
      dbDriver: this.dbDriver,
    });
    const softDeleteFilter = await getAliasedSoftDeleteFilter(
      parentBaseModel,
      '__nc_grp_parent',
    );

    const linkedRows = () => {
      const linked = this.dbDriver(
        mmBaseModel.getTnPath(mmModel.table_name, '__nc_grp_mm'),
      ).innerJoin(
        parentBaseModel.getTnPath(parentModel.table_name, '__nc_grp_parent'),
        `__nc_grp_parent.${parentColumn.column_name}`,
        `__nc_grp_mm.${mmParentColumn.column_name}`,
      );
      if (softDeleteFilter) linked.where(softDeleteFilter);
      return linked;
    };

    return {
      linkedRows,
      rowRef: `${this.tnPath}.${childColumn.column_name}`,
      mmChildRef: `__nc_grp_mm.${mmChildColumn.column_name}`,
      mmParentRef: `__nc_grp_mm.${mmParentColumn.column_name}`,
    };
  }

  /**
   * Narrows `qb` to one junction-link stack through the junction table's index
   * on the linked record, instead of comparing every row's key subquery.
   */
  public async getJunctionStackFilter(column: Column) {
    const { linkedRows, rowRef, mmChildRef, mmParentRef } =
      await this.getJunctionLinkedRows(column);
    const keyQuery = (await this.getGroupingKeyQuery(column)).sql;

    return (qb: Knex.QueryBuilder, key: string | number | null) => {
      if (key === null) {
        // NOT EXISTS: a NULL in a NOT IN list would empty the stack
        return qb.whereNotExists(
          linkedRows()
            .select(this.dbDriver.raw('1'))
            .whereRaw('?? = ??', [mmChildRef, rowRef]),
        );
      }
      // The index narrows to the linked rows; the key check keeps a card
      // that stray junction rows link twice in the one stack its key names
      return qb
        .whereIn(
          rowRef,
          linkedRows().select(mmChildRef).where(mmParentRef, key),
        )
        .whereRaw('? = ?', [keyQuery, key]);
    };
  }

  /**
   * Narrows `qb` (on this table, unaliased) to rows that can fall in any of
   * `keys`' junction-link stacks, through the junction table's index. A superset:
   * the caller still matches each row's key.
   */
  public async applyJunctionStacksPrefilter(
    column: Column,
    qb: Knex.QueryBuilder,
    keys: (string | number | null)[],
  ) {
    const { linkedRows, rowRef, mmChildRef, mmParentRef } =
      await this.getJunctionLinkedRows(column);
    const ids = keys.filter((k) => k !== null);
    const withNull = ids.length !== keys.length;

    qb.where((inner) => {
      if (ids.length)
        inner.whereIn(
          rowRef,
          linkedRows().select(mmChildRef).whereIn(mmParentRef, ids),
        );
      if (withNull)
        inner.orWhereNotExists(
          linkedRows()
            .select(this.dbDriver.raw('1'))
            .whereRaw('?? = ??', [mmChildRef, rowRef]),
        );
    });
  }

  /**
   * Extract distinct group column values for grouping operations
   * Handles options parameter, SingleSelect columns, and other column types
   *
   * The distinct-value query is scoped to the same rows the caller's row query
   * can see (RLS + view filter + any link conditions). Without that, a value
   * occurring only in filtered-out rows leaks as a group key — the row list
   * comes back empty, but the key itself is the secret.
   */
  public async extractGroupingValues(
    column: Column,
    options?: (string | number | null | boolean)[],
    scope?: {
      ignoreViewFilterAndSort?: boolean;
      extraConditions?: Filter[];
    },
  ): Promise<Set<any>> {
    const isJunction = this.isJunctionGroupingColumn(column);
    const isKeyed = await this.usesGroupingKeyQuery(column);

    // TODO: Add virtual column support
    if (isVirtualCol(column) && !isJunction) {
      NcError.get(this.context).notImplemented('Grouping for virtual columns');
    }

    let groupingValues: Set<any>;

    if (options?.length) {
      groupingValues = new Set(options);
    } else if (column.uidt === UITypes.SingleSelect) {
      const colOptions = await column.getColOptions<{
        options: SelectOption[];
      }>();
      groupingValues = new Set(
        (colOptions?.options ?? []).map((opt) => opt.title),
      );
      groupingValues.add(null);
    } else {
      const keyAlias = '__nc_grp_key';
      const qb = isKeyed
        ? this.dbDriver(this.tnPath).select(
            this.dbDriver.raw('? as ??', [
              (await this.getGroupingKeyQuery(column)).sql,
              keyAlias,
            ]),
          )
        : this.dbDriver(this.tnPath).select(column.column_name).distinct();

      const softDeleteFilter = await this.getSoftDeleteFilter();
      if (softDeleteFilter) {
        qb.where(softDeleteFilter);
      }

      const rlsConditions = await this.getRlsConditions();
      const scopeConditions: Filter[] = [];

      if (rlsConditions.length) {
        scopeConditions.push(
          new Filter({ children: rlsConditions, is_group: true }),
        );
      }

      if (!scope?.ignoreViewFilterAndSort && this.viewId) {
        scopeConditions.push(
          new Filter({
            children:
              (await Filter.rootFilterList(this.context, {
                viewId: this.viewId,
              })) || [],
            is_group: true,
            logical_op: 'and',
          }),
        );
      }

      if (scope?.extraConditions?.length) {
        scopeConditions.push(
          new Filter({
            children: scope.extraConditions,
            is_group: true,
            logical_op: 'and',
          }),
        );
      }

      if (scopeConditions.length) {
        await conditionV2(this, scopeConditions, qb);
      }

      // Bound the discovery: grouping by a high-cardinality column loads every
      // distinct value and gives groupedList one subquery per value, on a route
      // that is anonymous for shared views. Read one row past the ceiling and
      // reject — callers here have no group-level pagination, so slicing would
      // drop groups from the response silently and with no way to fetch them.
      // Ordered so the ceiling check can't depend on planner row order.
      const maxGroupingValues = this.isSqlite
        ? MAX_GROUPING_VALUES_SQLITE
        : MAX_GROUPING_VALUES;

      // A junction key is an expression: distinct over the scoped rows
      const discoveryQb = isKeyed
        ? this.dbDriver
            .from(qb.as('__nc_grp_keys'))
            .distinct(keyAlias)
            .orderBy(keyAlias)
        : qb.orderBy(column.column_name);
      discoveryQb.limit(maxGroupingValues + 1);

      const discoveredValues = (
        await this.execAndParse(discoveryQb, null, { raw: true })
      ).map((row) => row[isKeyed ? keyAlias : column.column_name]);

      if (discoveredValues.length > maxGroupingValues) {
        NcError.get(this.context).badRequest(
          `Cannot group by '${column.title}': it has more than ${maxGroupingValues} distinct values. Filter the records first or group by a field with fewer values.`,
        );
      }

      groupingValues = new Set(discoveredValues);
      groupingValues.add(null);
    }

    return groupingValues;
  }

  public async groupedList(
    args: {
      groupColumnId: string;
      ignoreViewFilterAndSort?: boolean;
      includeRowColorColumns?: boolean;
      includeButtonFilterColumns?: boolean;
      options?: (string | number | null | boolean)[];
    } & Partial<XcFilter>,
  ): Promise<
    {
      key: string;
      value: Record<string, unknown>[];
    }[]
  > {
    try {
      const { where, ...rest } = this._getListArgs(args);
      const columns = await this.model.getColumns();
      const column = await this.resolveGroupingColumn(args.groupColumnId);
      const isJunction = this.isJunctionGroupingColumn(column);
      const isKeyed = await this.usesGroupingKeyQuery(column);

      if (isVirtualCol(column) && !isJunction)
        NcError.get(this.context).notImplemented(
          'Grouping for virtual columns',
        );

      // extract distinct group column values
      const groupingValues = await this.extractGroupingValues(
        column,
        args.options,
        {
          ignoreViewFilterAndSort: args.ignoreViewFilterAndSort,
          // The interface/kanban path builds its baseModel without a viewId and
          // carries its confinement here instead, so `this.viewId` alone would
          // leave the values unscoped.
          extraConditions: args.filterArr,
        },
      );

      const qb = this.dbDriver(this.tnPath);
      qb.limit(+rest?.limit || 25);
      qb.offset(+rest?.offset || 0);

      await this.selectObject({ qb, extractPkAndPv: true });

      const keyAlias = '__nc_grp_key';
      const keyQuery = isKeyed
        ? (await this.getGroupingKeyQuery(column)).sql
        : undefined;
      if (keyQuery)
        qb.select(this.dbDriver.raw('? as ??', [keyQuery, keyAlias]));
      const filterKeyedStack = await this.getGroupingStackFilter(column);

      // todo: refactor and move to a method (applyFilterAndSort)
      const aliasColObjMap = await this.model.getAliasColObjMap(columns);
      let sorts = extractSortsObject(this.context, args?.sort, aliasColObjMap);
      const { filters: filterObj } = extractFilterFromXwhere(
        this.context,
        where,
        aliasColObjMap,
      );
      // Resolve RLS conditions for groupedList
      const rlsConditionsGL = await this.getRlsConditions();
      const rlsFilterGroupGL = rlsConditionsGL.length
        ? [new Filter({ children: rlsConditionsGL, is_group: true })]
        : [];

      // todo: replace with view id
      if (!args.ignoreViewFilterAndSort && this.viewId) {
        await conditionV2(
          this,
          [
            ...rlsFilterGroupGL,
            new Filter({
              children:
                (await Filter.rootFilterList(this.context, {
                  viewId: this.viewId,
                })) || [],
              is_group: true,
            }),
            new Filter({
              children: args.filterArr || [],
              is_group: true,
              logical_op: 'and',
            }),
            new Filter({
              children: filterObj,
              is_group: true,
              logical_op: 'and',
            }),
          ],
          qb,
        );

        if (!sorts)
          sorts = args.sortArr?.length
            ? args.sortArr
            : await Sort.list(this.context, { viewId: this.viewId });

        if (sorts?.['length']) await sortV2(this, sorts, qb);
      } else {
        await conditionV2(
          this,
          [
            ...rlsFilterGroupGL,
            new Filter({
              children: args.filterArr || [],
              is_group: true,
              logical_op: 'and',
            }),
            new Filter({
              children: filterObj,
              is_group: true,
              logical_op: 'and',
            }),
          ],
          qb,
        );

        if (!sorts) sorts = args.sortArr;

        if (sorts?.['length']) await sortV2(this, sorts, qb);
      }

      // Exclude soft-deleted records
      const softDeleteFilterGL = await this.getSoftDeleteFilter();
      if (softDeleteFilterGL) {
        qb.where(softDeleteFilterGL);
      }

      // sort by primary key if not autogenerated string
      // if autogenerated string sort by created_at column if present
      const orderColumn = columns.find((c) => isOrderCol(c));

      if (orderColumn) {
        qb.orderBy(orderColumn.column_name);
      } else if (this.model.primaryKey && this.model.primaryKey.ai) {
        qb.orderBy(this.model.primaryKey.column_name);
      } else if (
        this.model.columns.find((c) => c.column_name === 'created_at')
      ) {
        qb.orderBy('created_at');
      } else if (this.isMssql) {
        // T-SQL `OFFSET … FETCH` (emitted by knex's mssql dialect when
        // `.offset(N)` is set) requires an ORDER BY in the same query.
        // For external mssql tables without an ai PK or system
        // `created_at`, none of the branches above add one — fall back to
        // the PK (any kind) when available, else a no-op `(SELECT NULL)`
        // (same fallback ladder used in `list-query-enrichment.ts`).
        if (this.model.primaryKey) {
          qb.orderBy(this.model.primaryKey.column_name);
        } else {
          qb.orderByRaw('(SELECT NULL)');
        }
      }

      const groupedQb = this.dbDriver.from(
        this.dbDriver
          .unionAll(
            [...groupingValues].map((r) => {
              const query = qb.clone();
              if (filterKeyedStack) {
                filterKeyedStack(query, r as string | number | null);
              } else if (r === null) {
                query.where((qb) => {
                  qb.whereNull(column.column_name);
                  // Native PG enum columns can't be compared to ''
                  // (PG raises "invalid input value for enum"), and there's
                  // no way for an enum-typed cell to hold an empty string
                  // anyway. Only apply the '' fallback for text-backed
                  // SingleSelect columns.
                  if (
                    column.uidt === UITypes.SingleSelect &&
                    !column.internal_meta?.pg_enum_type_name
                  ) {
                    qb.orWhere(column.column_name, '=', '');
                  }
                });
              } else {
                query.where(column.column_name, r);
              }

              return this.isSqlite || this.isOracle
                ? this.dbDriver.select().from(query)
                : query;
            }),
            !(this.isSqlite || this.isOracle),
          )
          .as('__nc_grouped_list'),
      );

      const proto = await this.getProto();

      const data: any[] = await this.execAndParse(groupedQb);
      const result = data?.map((d) => {
        d.__proto__ = proto;
        return d;
      });

      const groupedResult = result.reduce<Map<unknown, any[]>>(
        (aggObj, row) => {
          // Treat empty strings as null
          const val = groupKeyOf(
            column,
            keyQuery ? row[keyAlias] : row[column.title],
          );
          if (keyQuery) delete row[keyAlias];

          if (!aggObj.has(val)) {
            aggObj.set(val, []);
          }

          aggObj.get(val).push(row);

          return aggObj;
        },
        new Map(),
      );

      return [...groupingValues].map((key) => ({
        key,
        value: groupedResult.get(groupKeyOf(column, key)) ?? [],
      }));
    } catch (e) {
      throw e;
    }
  }

  public async groupedListCount(
    args: {
      groupColumnId: string;
      ignoreViewFilterAndSort?: boolean;
    } & XcFilter,
  ) {
    const columns = await this.model.getColumns();
    const column = await this.resolveGroupingColumn(args.groupColumnId);
    const isJunction = this.isJunctionGroupingColumn(column);
    const isKeyed = await this.usesGroupingKeyQuery(column);

    if (isVirtualCol(column) && !isJunction)
      NcError.get(this.context).notImplemented('Grouping for virtual columns');

    // A key expression (junction link, trash-aware foreign key) can't be
    // grouped directly in some dialects: select it per row, count below
    const qb: Knex.QueryBuilder = isKeyed
      ? this.dbDriver(this.tnPath).select(
          this.dbDriver.raw('? as ??', [
            (await this.getGroupingKeyQuery(column)).sql,
            'key',
          ]),
        )
      : this.dbDriver(this.tnPath).count('*', { as: 'count' });

    if (isKeyed) {
      // grouped by the outer query
    } else if (
      column.uidt === UITypes.SingleSelect &&
      !column.internal_meta?.pg_enum_type_name
    ) {
      // NULLIF(col, '') casts '' to col's type; native PG enums reject ''
      // with "invalid input value for enum". Native enum cells can't hold
      // '' anyway, so skip the normalization for them.
      const dt = (column.dt ?? '').toLowerCase();
      if (this.isMssql && (dt === 'text' || dt === 'ntext')) {
        // T-SQL forbids `=` / `NULLIF` against the legacy text/ntext types.
        // CAST to NVARCHAR(MAX) first — matches the equivalent guard in
        // select-object.ts's SingleSelect branch.
        qb.groupBy(
          this.dbDriver.raw(`NULLIF(CAST(?? AS NVARCHAR(MAX)), '')`, [
            column.column_name,
          ]),
        );
      } else if (this.isOracle) {
        // Oracle stores '' as NULL, so the COALESCE(NULLIF(col, '')) blank
        // normalization is a no-op. Group by the raw column so it matches the
        // `key` column selectObject projects verbatim — Oracle raises
        // ORA-00979 ("must appear in the GROUP BY clause") when the selected
        // column and the GROUP BY expression don't textually agree.
        qb.groupBy(column.column_name);
      } else {
        qb.groupBy(
          this.dbDriver.raw(`COALESCE(NULLIF(??, ''), NULL)`, [
            column.column_name,
          ]),
        );
      }
    } else {
      qb.groupBy(column.column_name);
    }

    // todo: refactor and move to a common method (applyFilterAndSort)
    const aliasColObjMap = await this.model.getAliasColObjMap(columns);
    const { filters: filterObj } = extractFilterFromXwhere(
      this.context,
      args.where,
      aliasColObjMap,
    );
    // Resolve RLS conditions for groupedListCount
    const rlsConditionsGLC = await this.getRlsConditions();
    const rlsFilterGroupGLC = rlsConditionsGLC.length
      ? [new Filter({ children: rlsConditionsGLC, is_group: true })]
      : [];

    // todo: replace with view id

    if (!args.ignoreViewFilterAndSort && this.viewId) {
      await conditionV2(
        this,
        [
          ...rlsFilterGroupGLC,
          new Filter({
            children:
              (await Filter.rootFilterList(this.context, {
                viewId: this.viewId,
              })) || [],
            is_group: true,
          }),
          new Filter({
            children: args.filterArr || [],
            is_group: true,
            logical_op: 'and',
          }),
          new Filter({
            children: filterObj,
            is_group: true,
            logical_op: 'and',
          }),
        ],
        qb,
      );
    } else {
      await conditionV2(
        this,
        [
          ...rlsFilterGroupGLC,
          new Filter({
            children: args.filterArr || [],
            is_group: true,
            logical_op: 'and',
          }),
          new Filter({
            children: filterObj,
            is_group: true,
            logical_op: 'and',
          }),
        ],
        qb,
      );
    }

    // Exclude soft-deleted records
    const softDeleteFilterGLC = await this.getSoftDeleteFilter();
    if (softDeleteFilterGLC) {
      qb.where(softDeleteFilterGLC);
    }

    if (isKeyed) {
      return await this.execAndParse(
        this.dbDriver
          .from(qb.as('__nc_grp_keys'))
          .select('key')
          .count('*', { as: 'count' })
          .groupBy('key'),
        null,
        { raw: true },
      );
    }

    await this.selectObject({
      qb,
      columns: [
        setModelContext(
          new Column({
            ...column,
            title: 'key',
            id: 'key',
          }),
          this.context,
        ),
      ],
    });

    return await this.execAndParse(qb);
  }

  public async execAndGetRows(
    query: string,
    trx?: Knex | CustomKnex,
    timeout?: number,
  ): Promise<Record<string, any>[]> {
    trx = trx || this.dbDriver;

    query = this.sanitizeQuery(query);

    let guard = getQueryGuard();
    if (
      guard &&
      this.isPg &&
      trx === this.dbDriver &&
      !(trx as Knex).isTransaction
    ) {
      // A cancel opens its own connection; never point that at a customer's database.
      if (guard.signal && !(await this.getSource())?.isMeta()) {
        guard = { ...guard, signal: undefined };
      }
      if (shouldGuardQuery(guard, query)) {
        const timeouts = [guard.statementTimeoutMs, timeout].filter(
          (t) => t > 0,
        );
        return await execPgWithGuard(trx, query, {
          ...guard,
          statementTimeoutMs: timeouts.length
            ? Math.min(...timeouts)
            : undefined,
        });
      }
    }

    // pg cancels the statement server-side and frees the connection. SET LOCAL
    // reverts at commit so the pooled connection stays clean; skipped inside a
    // caller's transaction, where it would outlive this read.
    if (timeout > 0 && this.isPg && !(trx as Knex.Transaction).isTransaction) {
      return await untrackedWriteOutcome(() =>
        trx.transaction(async (tx) => {
          await tx.raw(`SET LOCAL statement_timeout = ${Math.floor(timeout)}`);
          return (await tx.raw(query))?.rows;
        }),
      );
    }

    if (this.isPg || this.isSnowflake) {
      return (await trx.raw(query))?.rows;
    } else if (this.isMssql) {
      // T-SQL forbids ORDER BY in a derived-table / subquery without TOP /
      // OFFSET / FOR XML — and the `__nc_alias` wrapper below would turn
      // any ORDER-BY-bearing query into exactly that ("ORDER BY clause is
      // invalid in views, inline functions, derived tables, subqueries,
      // and common table expressions, unless TOP, OFFSET or FOR XML is
      // also specified"). Tedious returns the row array directly from
      // `trx.raw`, so we can skip the wrap entirely.
      return await trx.raw(query);
    } else if (this.isOracle) {
      // knex's oracledb dialect returns SELECT rows as a plain array from
      // `trx.raw`, so the `__nc_alias` wrap is unnecessary — and Oracle
      // rejects it outright (ORA-00911: unquoted identifiers can't start
      // with an underscore).
      return await trx.raw(query);
    } else if (SELECT_REGEX.test(query)) {
      return await trx.from(trx.raw(query).wrap('(', ') __nc_alias'));
    } else if (this.isMySQL && INSERT_REGEX.test(query)) {
      const res = await trx.raw(query);
      if (res?.[0] && res[0].insertId !== undefined) {
        return [{ insertId: res[0].insertId }];
      }
      return res;
    } else {
      return await trx.raw(query);
    }
  }

  public async execAndParse(
    qb: Knex.QueryBuilder | string,
    dependencyColumns: Column[] | undefined | null,
    options: ExecAndParseOptions & { first: true },
  ): Promise<Record<string, any>>;
  public async execAndParse(
    qb: Knex.QueryBuilder | string,
    dependencyColumns?: Column[] | null,
    options?: ExecAndParseOptions,
  ): Promise<Record<string, any>[]>;
  public async execAndParse(
    qb: Knex.QueryBuilder | string,
    dependencyColumns?: Column[],
    options: ExecAndParseOptions = {
      skipDateConversion: false,
      skipFormulaNonFiniteConversion: false,
      skipAttachmentConversion: false,
      skipSubstitutingColumnIds: false,
      skipUserConversion: false,
      skipJsonConversion: false,
      raw: false,
      first: false,
      bulkAggregate: false,
      apiVersion: NcApiVersion.V2,
    },
  ) {
    if (options.raw || options.bulkAggregate) {
      options.skipDateConversion = true;
      options.skipAttachmentConversion = true;
      options.skipSubstitutingColumnIds = true;
      options.skipUserConversion = true;
      options.skipJsonConversion = true;
    }

    const _perf = StageTimer.start('execAndParse');

    if (typeof qb !== 'string') {
      this.knex.applyCte(qb);
    }

    if (options.first && typeof qb !== 'string') {
      qb = qb.limit(1);
    }

    const query = typeof qb === 'string' ? qb : qb.toQuery();
    _perf?.mark('build');

    let data = await this.execAndGetRows(
      query,
      undefined,
      options.queryTimeout,
    );
    _perf?.mark('dbQuery');
    _perf?.set('rows', data?.length ?? 0);
    _perf?.set('client', this.clientType);

    if (!this.model?.columns) {
      await this.model.getColumns();
    }

    // we need to post process lookup fields based on the looked up column instead of the lookup column
    const aliasColumns = {};

    // Only the id-to-title substitutions below read the aliases.
    if (
      !dependencyColumns &&
      (!options.skipSubstitutingColumnIds || options.bulkAggregate)
    ) {
      const nestedColumns = this.model?.columns.filter(
        (col) => col.uidt === UITypes.Lookup,
      );

      for (const col of nestedColumns) {
        const nestedColumn = await this.getNestedColumn(col);
        if (
          nestedColumn &&
          [RelationTypes.BELONGS_TO, RelationTypes.ONE_TO_ONE].includes(
            nestedColumn.colOptions?.type,
          )
        ) {
          aliasColumns[col.id] = nestedColumn;
        }
      }
    }

    _perf?.mark('lookupSetup');

    // update attachment fields
    if (!options.skipAttachmentConversion) {
      data = await this.convertAttachmentType(data, dependencyColumns);
    }
    _perf?.mark('attachment');

    // update date time fields
    if (!options.skipDateConversion) {
      data = this.convertDateFormat(data, dependencyColumns);
    }
    _perf?.mark('date');

    // stringify pg IEEE formula values (Infinity/-Infinity/NaN)
    if (!options.skipFormulaNonFiniteConversion) {
      data = this.convertFormulaNonFinite(data, dependencyColumns);
    }
    _perf?.mark('formulaNonFinite');

    // update user fields
    if (!options.skipUserConversion) {
      data = await this.convertUserFormat(
        data,
        dependencyColumns,
        options?.apiVersion,
        { skipPublicRedaction: options?.skipPublicRedaction },
      );
    }
    _perf?.mark('user');

    if (!options.skipJsonConversion) {
      data = await this.convertJsonTypes(data, dependencyColumns);
    }
    _perf?.mark('json');

    if (options.bulkAggregate) {
      data = await Promise.all(
        data.map(async (d) => {
          for (const key in d) {
            let value = d[key];

            if (typeof value === 'string' && value.startsWith('{')) {
              try {
                value = JSON.parse(value);
              } catch (e) {
                // not JSON — keep as-is
              }
            }

            // Only nested object aggregate values carry column-id keys that
            // need rewriting to titles; scalar results (count/sum/…) pass
            // through untouched. Substitution rebuilds a non-object as a
            // keyless `{}` (e.g. a number → `{}`), so guard on object-ness.
            d[key] =
              value && typeof value === 'object'
                ? (
                    await this.substituteColumnIdsWithColumnTitles(
                      [value],
                      dependencyColumns,
                      aliasColumns,
                    )
                  )[0] ?? value
                : value;
          }
          return d;
        }),
      );
    }

    if (options.apiVersion === NcApiVersion.V3) {
      data = await this.convertMultiSelectTypes(data, dependencyColumns);
      await FieldHandler.fromBaseModel(this).parseDataDbValue({
        data,
        options: {
          additionalColumns: dependencyColumns,
        },
      });
      _perf?.mark('v3Transform');
    }

    if (!options.skipSubstitutingColumnIds) {
      data = await this.substituteColumnIdsWithColumnTitles(
        data,
        dependencyColumns,
        aliasColumns,
      );
    }
    _perf?.mark('substituteIds');
    _perf?.end(this.logger);

    if (options.first) {
      return data?.[0];
    }

    return data;
  }

  sanitizeQuery(query: string): string;
  sanitizeQuery(query: string[]): string[];
  sanitizeQuery(query: string | string[]): string | string[];
  sanitizeQuery(query: string | string[]): string | string[] {
    const fn = (q: string) => {
      if (!this.isPg && !this.isSnowflake) {
        return unsanitize(q);
      } else {
        return sanitize(q);
      }
    };
    return Array.isArray(query) ? query.map(fn) : fn(query);
  }

  async runOps(ops: Promise<string>[], trx = this.dbDriver) {
    const queries = (await Promise.all(ops)).filter((query) =>
      ncIsStringHasValue(query),
    );
    for (const query of queries) {
      await trx.raw(query);
    }
  }

  protected async substituteColumnIdsWithColumnTitles(
    data: Record<string, any>[],
    dependencyColumns?: Column[],
    aliasColumns?: Record<string, Column>,
  ) {
    const modelColumns = this.model?.columns.concat(dependencyColumns ?? []);

    if (!modelColumns || !data.length) {
      return data;
    }

    const idToAliasMap: Record<string, string> = {};
    const ltarMap: Record<string, boolean> = {};
    const missingColumnIds = new Set<string>();
    // link columns, whose values are linked records that may nest another one (a display
    // value that is itself a link)
    const linkColumnIds = new Set<string>();
    // where the keys inside a link's values live: its related table's base
    const valuesContext = new Map<string, NcContext>();

    // Build initial maps and collect missing column IDs
    for (const col of modelColumns) {
      if (aliasColumns && col.id in aliasColumns) {
        aliasColumns[col.id] = col;
      }

      idToAliasMap[col.id] = col.title;
      if (isLinksOrLTAR(col)) linkColumnIds.add(col.id);

      // For Links columns, only treat as LTAR when linksAsLtar produced
      // nested object data (not a count number). Check the actual data to decide.
      const holdsRows = () => {
        const sampleRow = data.find((d) => d[col.id] != null);
        const sampleVal = sampleRow?.[col.id];
        return !!(
          Array.isArray(sampleVal) ||
          (sampleVal && typeof sampleVal === 'object')
        );
      };
      const isLinksAsLtar = col.uidt === UITypes.Links && holdsRows();

      const isLtarColumn =
        [UITypes.LinkToAnotherRecord, UITypes.Lookup].includes(col.uidt) ||
        isLinksAsLtar;
      if (isLtarColumn) {
        if (col.uidt === UITypes.Lookup) {
          const nestedCol = await this.getNestedColumn(col);
          // A lookup of a junction link (mo/om/oo) ends on a Links column and
          // carries its rows keyed by column id, same as LinkToAnotherRecord.
          const nestedIsLtar =
            nestedCol?.uidt === UITypes.LinkToAnotherRecord ||
            (nestedCol?.uidt === UITypes.Links && holdsRows());
          if (!nestedIsLtar) {
            ltarMap[col.id] = false;
            continue;
          }
        } else if (!col.colOptions) {
          // An LTAR/Links column whose colOptions (nc_col_relations) row is
          // missing. This can surface transiently while the relation is being
          // dropped concurrently — most notably a self-referencing link, whose
          // column and its inverse both live on the table being listed, so a
          // list read racing the drop can momentarily see the column without
          // its relation. There's nothing to substitute without a relation, so
          // skip it instead of dereferencing null below (which would 500 the
          // whole list). Mirrors getAst, which already skips such columns.
        } else if (
          // same-base ids resolve below through missingColumnIds
          (col.colOptions as LinkToAnotherRecordColumn)?.fk_related_base_id &&
          (col.colOptions as LinkToAnotherRecordColumn).fk_related_base_id !==
            this.model.base_id
        ) {
          const { refContext } = (
            col.colOptions as LinkToAnotherRecordColumn
          ).getRelContext();
          const columns = await Column.list(refContext, {
            fk_model_id: (col.colOptions as LinkToAnotherRecordColumn)
              .fk_related_model_id,
          });
          for (const refCol of columns) {
            idToAliasMap[refCol.id] = refCol.title;
            if (!isLinksOrLTAR(refCol)) continue;
            linkColumnIds.add(refCol.id);
            // its values (a nested display value) are keyed in its own related base
            const refOpt =
              (refCol.colOptions as LinkToAnotherRecordColumn) ??
              (await refCol.getColOptions<LinkToAnotherRecordColumn>());
            if (refOpt) {
              valuesContext.set(refCol.id, refOpt.getRelContext().refContext);
            }
          }
        }

        ltarMap[col.id] = true;

        // Collect untranslated keys from every nested row: same-base titles come only from here
        for (const d of data) {
          const value = d?.[col.id];
          if (!value || typeof value !== 'object') continue;
          for (const nested of Array.isArray(value) ? value : [value]) {
            if (!nested || typeof nested !== 'object' || Array.isArray(nested))
              continue;
            for (const k of Object.keys(nested)) {
              if (!idToAliasMap[k]) missingColumnIds.add(k);
            }
          }
        }
      } else {
        ltarMap[col.id] = false;
      }
    }

    // A linked record only nests another one when the linked table's display value is itself
    // a link (without its own display column), so only those links are scanned.
    const nestingLinkIds = new Set<string>();
    for (const col of modelColumns) {
      if (!isLinksOrLTAR(col) || !col.colOptions) continue;
      const colOpt = col.colOptions as LinkToAnotherRecordColumn;
      valuesContext.set(col.id, colOpt.getRelContext().refContext);
      if (!colOpt.fk_related_model_id) continue;
      // Only linked rows can nest: a count, a null, an empty list or an absent
      // field has nothing to scan, so its related table isn't loaded (once per
      // link per query otherwise).
      if (
        !data.some((d) => {
          const value = d?.[col.id];
          return Array.isArray(value)
            ? value.length > 0
            : !!value && typeof value === 'object';
        })
      ) {
        continue;
      }
      const related = await colOpt.getRelatedTable();
      if (!related) continue;
      const relatedColumns = await related.getColumns();
      const pv = related.displayValue;
      if (
        pv &&
        isLinksOrLTAR(pv) &&
        !getLinkDisplayOverride(colOpt, relatedColumns)
      ) {
        nestingLinkIds.add(col.id);
      }
    }

    // Fetch missing column aliases concurrently; a linked record that nests another one
    // (a link display value) brings the next level's ids, so repeat until none are left.
    // Each id is read in the base of the table it belongs to.
    const requestedColumnIds = new Set<string>();
    const idContext = new Map<string, NcContext>();
    const collectNestedIds = (value: any, ctx: NcContext) => {
      if (Array.isArray(value)) {
        return value.forEach((v) => collectNestedIds(v, ctx));
      }
      if (!value || typeof value !== 'object') return;
      for (const [k, v] of Object.entries(value)) {
        if (!idToAliasMap[k] && !requestedColumnIds.has(k)) {
          missingColumnIds.add(k);
          idContext.set(k, ctx);
        }
        if (linkColumnIds.has(k)) {
          collectNestedIds(v, valuesContext.get(k) ?? ctx);
        }
      }
    };
    const collectFromRows = () => {
      if (!nestingLinkIds.size) return;
      for (const item of data) {
        for (const k of nestingLinkIds) {
          if (item?.[k] != null) {
            collectNestedIds(item[k], valuesContext.get(k) ?? this.context);
          }
        }
      }
    };
    collectFromRows();
    for (
      let round = 0;
      missingColumnIds.size > 0 && round <= DISPLAY_VALUE_LINK_MAX_DEPTH;
      round++
    ) {
      const toFetch = Array.from(missingColumnIds);
      missingColumnIds.clear();
      toFetch.forEach((k) => requestedColumnIds.add(k));

      const columnResults = await Promise.all(
        toFetch.map(async (k) => {
          try {
            const colContext = idContext.get(k) ?? this.context;
            const col = await Column.get(colContext, { colId: k });
            if (col && isLinksOrLTAR(col)) {
              const colOpt =
                (col.colOptions as LinkToAnotherRecordColumn) ??
                (await col.getColOptions<LinkToAnotherRecordColumn>());
              if (colOpt) {
                valuesContext.set(k, colOpt.getRelContext().refContext);
              }
            }
            return { id: k, title: col?.title, col };
          } catch (e) {
            // ignore error to avoid breaking the entire response
            return {} as { id?: string; title?: string; col?: Column };
          }
        }),
      );

      columnResults.forEach(({ id, title, col }) => {
        if (title) {
          idToAliasMap[id] = title;
          if (isLinksOrLTAR(col)) linkColumnIds.add(id);
        }
      });

      collectFromRows();
    }

    // Transform data in a single pass
    return data.map((item) => {
      if (item === null || typeof item !== 'object') {
        return item;
      }

      const transformedItem = {};

      Object.entries(item).forEach(([key, value]) => {
        const alias = idToAliasMap[key];
        const targetKey = alias || key;

        if (alias && ltarMap[key]) {
          // Handle LTAR/Lookup columns
          if (
            Array.isArray(value) &&
            value.length > 0 &&
            value[0] &&
            typeof value[0] === 'object' &&
            !Array.isArray(value[0])
          ) {
            // Transform array of objects
            transformedItem[targetKey] = value.map((arrVal) => {
              if (!arrVal || typeof arrVal !== 'object') return arrVal;
              return transformObjectKeys(arrVal, idToAliasMap, linkColumnIds);
            });
          } else if (
            value &&
            typeof value === 'object' &&
            !Array.isArray(value)
          ) {
            // Transform non-array objects
            transformedItem[targetKey] = transformObjectKeys(
              value,
              idToAliasMap,
              linkColumnIds,
            );
          } else {
            // Directly assign arrays of primitives or primitive values
            transformedItem[targetKey] = value;
          }
        } else {
          // Non-LTAR/Lookup columns or unmapped columns: direct assignment
          transformedItem[targetKey] = value;
        }
      });

      return transformedItem;
    });
  }

  protected async convertUserFormat(
    data: Record<string, any>[],
    dependencyColumns?: Column[],
    apiVersion?: NcApiVersion,
    options?: { skipPublicRedaction?: boolean },
  ): Promise<Record<string, any>[]>;
  protected async convertUserFormat(
    data: Record<string, any>,
    dependencyColumns?: Column[],
    apiVersion?: NcApiVersion,
    options?: { skipPublicRedaction?: boolean },
  ): Promise<Record<string, any>>;
  protected async convertUserFormat(
    data: Record<string, any>,
    dependencyColumns?: Column[],
    apiVersion?: NcApiVersion,
    options?: { skipPublicRedaction?: boolean },
  ) {
    // user is stored as id within the database
    // convertUserFormat is used to convert the response in id to user object in API response
    if (!data) {
      return data;
    }

    const columns = this.model?.columns.concat(dependencyColumns ?? []);

    // Separate columns by type for more efficient processing
    const directUserColumns = [];
    const lookupColumns = [];

    for (const col of columns) {
      if (col.uidt === UITypes.Lookup) {
        lookupColumns.push(col);
      } else if (
        [UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy].includes(
          col.uidt,
        )
      ) {
        directUserColumns.push(col);
      }
    }

    // Process lookup columns in parallel to find user columns
    const lookupUserColumns =
      lookupColumns.length > 0
        ? await Promise.all(
            lookupColumns.map(async (col) => {
              try {
                const nestedCol = await this.getNestedColumn(col);
                return [
                  UITypes.User,
                  UITypes.CreatedBy,
                  UITypes.LastModifiedBy,
                ].includes(nestedCol?.uidt as UITypes)
                  ? col
                  : null;
              } catch {
                return null;
              }
            }),
          ).then((results) => results.filter(Boolean))
        : [];

    const allUserColumns = [...directUserColumns, ...lookupUserColumns];

    if (!allUserColumns.length) {
      return data;
    }

    // Fetch users and sign meta icons in parallel
    const baseUsers = await BaseUser.getUsersList(this.context, {
      base_id: this.model.base_id,
      include_internal_user: true,
    });

    await PresignedUrl.signMetaIconImage(baseUsers);

    let converted: Record<string, any> | Record<string, any>[];
    if (Array.isArray(data)) {
      const userMap = new Map(baseUsers.map((user) => [user.id, user]));
      converted = await Promise.all(
        data.map((d) =>
          this._convertUserFormat(
            allUserColumns,
            baseUsers,
            d,
            apiVersion,
            userMap,
          ),
        ),
      );
    } else {
      converted = this._convertUserFormat(
        allUserColumns,
        baseUsers,
        data,
        apiVersion,
      );
    }

    // Apply public-viewer redaction at the conversion boundary unless the
    // caller opted out (e.g. the read feeds a webhook hook that needs full
    // emails — the caller will redact again after firing the hook).
    if (!options?.skipPublicRedaction) {
      await this._applyPublicEmailRedaction(converted, allUserColumns);
    }

    return converted;
  }

  protected _convertUserFormat(
    userColumns: Column[],
    baseUsers: Partial<User>[],
    d: Record<string, any>,
    apiVersion?: NcApiVersion,
    userMapInit?: Map<string, Partial<User> & BaseUser>,
  ) {
    try {
      if (d && baseUsers.length) {
        const userMap =
          userMapInit || new Map(baseUsers.map((user) => [user.id, user]));

        const availableUserColumns = userColumns.filter(
          (col) => d[col.id] && d[col.id].length,
        );

        for (const col of availableUserColumns) {
          // Handle JSON array strings from lookup aggregation (json_agg)
          // e.g. '["userId1", "userId2"]' from HM/MM lookup on User fields
          let userIds: string[];
          if (typeof d[col.id] === 'string' && d[col.id].startsWith('[')) {
            try {
              const parsed = JSON.parse(d[col.id]);
              userIds = Array.isArray(parsed)
                ? parsed.map((v) => (typeof v === 'string' ? v : String(v)))
                : d[col.id].split(',');
            } catch {
              userIds = d[col.id].split(',');
            }
          } else {
            userIds = d[col.id].split(',');
          }
          d[col.id] = userIds;

          d[col.id] = d[col.id].map((fid) => {
            const user = userMap.get(fid);
            if (!user) {
              return { id: fid, email: null, display_name: null, meta: null };
            }

            const { id, email, display_name, meta } = user;

            let metaObj: any;
            if (apiVersion !== NcApiVersion.V3) {
              metaObj = ncIsObject(meta)
                ? extractProps(meta, ['icon', 'iconType'])
                : null;
            }

            return {
              id,
              email,
              display_name: display_name?.length ? display_name : null,
              meta: metaObj,
            };
          });

          // CreatedBy and LastModifiedBy are always singular
          if ([UITypes.CreatedBy, UITypes.LastModifiedBy].includes(col.uidt)) {
            d[col.id] = d[col.id][0];
          }
        }
      }
    } catch {}
    return d;
  }

  // Public viewers must not see real emails on User / CreatedBy / LastModifiedBy
  // / Lookup-of-User values. We redact at the API response boundary instead of
  // inside `_convertUserFormat` so write hooks (webhooks, audit) see full data —
  // those destinations are server-side and configured by the workspace owner.
  // Mutates `data` in-place. Walks by column metadata (no shape heuristics) and
  // accepts data keyed by `col.id` (mid-pipeline) or `col.title` (post-alias).
  protected async _applyPublicEmailRedaction<T>(
    data: T,
    userColumns: Column[],
  ): Promise<T> {
    if (!this.context?.is_public || !data || !userColumns?.length) return data;

    const redactUser = (u: any) => {
      if (!u || typeof u !== 'object' || Array.isArray(u)) return;
      if (u.email) {
        u.display_name = extractDisplayNameFromEmail(u.email, u.display_name);
      }
      u.email = '';
    };

    const redactColumnValue = (value: any) => {
      if (value == null) return;
      if (Array.isArray(value)) {
        for (const item of value) {
          if (Array.isArray(item)) {
            for (const inner of item) redactUser(inner);
          } else {
            redactUser(item);
          }
        }
        return;
      }
      redactUser(value);
    };

    const redactRow = (row: any) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return;
      for (const col of userColumns) {
        if (col.id && row[col.id] !== undefined) {
          redactColumnValue(row[col.id]);
        } else if (col.title && row[col.title] !== undefined) {
          redactColumnValue(row[col.title]);
        }
      }
    };

    if (Array.isArray(data)) {
      for (const row of data) redactRow(row);
    } else {
      redactRow(data);
    }

    return data;
  }

  // Resolve the User / CreatedBy / LastModifiedBy / Lookup-of-User columns
  // we care about for `_applyPublicEmailRedaction`. Exposed as a helper so
  // afterInsert/afterUpdate can resolve once and reuse.
  protected async _getUserBearingColumns(): Promise<Column[]> {
    const columns = await this.model.getColumns();
    const directUserColumns: Column[] = [];
    const lookupColumns: Column[] = [];

    for (const col of columns) {
      if (col.uidt === UITypes.Lookup) {
        lookupColumns.push(col);
      } else if (
        [UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy].includes(
          col.uidt,
        )
      ) {
        directUserColumns.push(col);
      }
    }

    const lookupUserColumns = lookupColumns.length
      ? (
          await Promise.all(
            lookupColumns.map(async (col) => {
              try {
                const nestedCol = await this.getNestedColumn(col);
                return [
                  UITypes.User,
                  UITypes.CreatedBy,
                  UITypes.LastModifiedBy,
                ].includes(nestedCol?.uidt as UITypes)
                  ? col
                  : null;
              } catch {
                return null;
              }
            }),
          )
        ).filter(Boolean)
      : [];

    return [...directUserColumns, ...lookupUserColumns];
  }

  // also parses the row's attachment cells in place
  protected attachmentsToSign(
    attachmentColumns: Record<string, any>[],
    d: Record<string, any>,
    signFilters?: Map<string, (attachment: unknown) => boolean>,
  ): SignAttachmentParams[] {
    const allAttachments = [];
    const allThumbnails = [];

    try {
      if (!d || !attachmentColumns.length) {
        return [];
      }

      // First pass: parse JSON and collect all attachment instances (no deduplication)
      for (const col of attachmentColumns) {
        if (!d[col.id]) continue;

        // Parse JSON if needed
        if (typeof d[col.id] === 'string') {
          try {
            d[col.id] = JSON.parse(d[col.id]);
          } catch {
            continue;
          }
        }

        const isSignable = signFilters?.get(col.id);
        if (isSignable) dropAttachmentSignatures(d[col.id]);
        if (!Array.isArray(d[col.id]) || !d[col.id].length) continue;

        // Process each attachment instance individually
        for (let i = 0; i < d[col.id].length; i++) {
          const item = d[col.id][i];

          if (typeof item === 'string') {
            try {
              d[col.id][i] = JSON.parse(item);
            } catch {
              continue;
            }
          }

          const attachment = d[col.id][i];

          // Handle array of arrays (lookup case)
          for (const lookedUpAttachment of Array.isArray(attachment)
            ? attachment
            : [attachment]) {
            if (isSignable && !isSignable(lookedUpAttachment)) {
              dropAttachmentSignatures(lookedUpAttachment);
              continue;
            }
            const thumbnails =
              this.prepareAttachmentForSigning(lookedUpAttachment);
            if (
              lookedUpAttachment &&
              (lookedUpAttachment.path || lookedUpAttachment.url)
            ) {
              allAttachments.push(lookedUpAttachment);
              allThumbnails.push(...thumbnails);
            }
          }
        }
      }
    } catch (error) {
      // Log error but don't throw to avoid breaking the entire response
      console.warn('Error in attachmentsToSign:', error.message);
      return [];
    }

    return [
      ...allAttachments.map((item) => ({
        attachment: item,
        filename: item.title,
      })),
      ...allThumbnails.map(({ attachment, thumbnailKey, thumbnailPath }) => ({
        attachment: {
          ...attachment,
          ...(attachment.path
            ? { path: thumbnailPath }
            : { url: thumbnailPath }),
        },
        filename: attachment.title,
        mimetype: 'image/jpeg',
        nestedKeys: ['thumbnails', thumbnailKey],
      })),
    ];
  }

  private prepareAttachmentForSigning(attachment: any) {
    const thumbnails = [];

    if (!attachment || (!attachment.path && !attachment.url)) {
      return thumbnails;
    }

    // Skip data URLs
    if (attachment.url?.startsWith('data:')) {
      return thumbnails;
    }

    if (
      'status' in attachment &&
      ['uploading', 'failed'].includes(attachment.status)
    ) {
      return thumbnails;
    }

    // thumbnails only exist for our uploads; don't derive urls on external links
    if (!attachment.path && !/\/nc\/uploads\//i.test(attachment.url)) {
      return thumbnails;
    }

    // Process thumbnails for images
    if (supportsThumbnails(attachment)) {
      attachment.thumbnails = {
        tiny: {},
        small: {},
        card_cover: {},
      };

      const thumbnailKeys = Object.keys(attachment.thumbnails);

      for (const key of thumbnailKeys) {
        let thumbnailPath: string;

        if (attachment.path) {
          const cleanPath = attachment.path.replace(/^download[/\\]/i, '');
          thumbnailPath = `thumbnails/${cleanPath}/${key}.jpg`;
        } else if (attachment.url) {
          const thumbnailUrl = attachment.url.replace(
            'nc/uploads',
            'nc/thumbnails',
          );
          thumbnailPath = `${thumbnailUrl}/${key}.jpg`;
        }

        if (thumbnailPath) {
          thumbnails.push({
            attachment,
            thumbnailKey: key,
            thumbnailPath,
          });
        }
      }
    }

    return thumbnails;
  }

  protected async _convertJsonType(
    jsonColumns: Record<string, any>[],
    d: Record<string, any>,
  ) {
    if (d) {
      for (const col of jsonColumns) {
        if (d[col.id] && typeof d[col.id] === 'string') {
          try {
            d[col.id] = JSON.parse(d[col.id]);
          } catch {}
        }

        if (d[col.id]?.length) {
          for (let i = 0; i < d[col.id].length; i++) {
            if (typeof d[col.id][i] === 'string') {
              try {
                d[col.id][i] = JSON.parse(d[col.id][i]);
              } catch {}
            }
          }
        }
      }
    }
    return d;
  }

  // this function is used to convert the response in string to array in API response
  protected async _convertMultiSelectType(
    multiSelectColumns: Record<string, any>[],
    d: Record<string, any>,
  ) {
    try {
      if (d) {
        for (const col of multiSelectColumns) {
          if (d[col.id] && typeof d[col.id] === 'string') {
            d[col.id] = d[col.id].split(',');
          } else if (d[col.title] && typeof d[col.title] === 'string') {
            d[col.title] = d[col.title].split(',');
          }
        }
      }
    } catch {
      // ignore
    }
    return d;
  }

  public async getNestedColumn(column: Column, _context = this.context) {
    if (!column)
      return {
        uidt: UITypes.SingleLineText,
      };

    if (column.uidt !== UITypes.Lookup) {
      return column;
    }
    let resolved = this._nestedColumns.get(column.id);
    if (!resolved) {
      resolved = this.resolveNestedColumn(column);
      this._nestedColumns.set(column.id, resolved);
      resolved.catch(() => this._nestedColumns.delete(column.id));
    }
    return resolved;
  }

  // call after editing columns through a reused instance: from then on lookups
  // and formulas re-read column options instead of trusting the loaded ones
  public markColumnsChanged() {
    this._columnsChanged = true;
    this._nestedColumns.clear();
  }

  private async resolveNestedColumn(column: Column) {
    const loaded = column.colOptions as LookupColumn | undefined;
    const colOptions =
      !this._columnsChanged && typeof loaded?.getRelationColumn === 'function'
        ? loaded
        : await column.getColOptions<LookupColumn>();
    if (colOptions?.error) return { uidt: UITypes.SingleLineText };
    const relationCol =
      (!this._columnsChanged &&
        column.fk_model_id === this.model?.id &&
        this.model.columnsById?.[colOptions.fk_relation_column_id]) ||
      (await colOptions.getRelationColumn());
    if (!relationCol) return { uidt: UITypes.SingleLineText };
    const relationColOpt = await (relationCol.colOptions ??
      relationCol.getColOptions<LinkToAnotherRecordColumn>());
    if (!relationColOpt) return { uidt: UITypes.SingleLineText };

    const { refContext } = relationColOpt.getRelContext();
    return this.getNestedColumn(
      await Column.get(refContext, { colId: colOptions.fk_lookup_column_id }),
      refContext,
    );
  }

  public async convertJsonTypes(
    data: Record<string, any>[],
    dependencyColumns?: Column[],
  ): Promise<Record<string, any>[]>;
  public async convertJsonTypes(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ): Promise<Record<string, any>>;
  public async convertJsonTypes(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ) {
    // buttons & AI result are stringified json in Sqlite and need to be parsed
    // converJsonTypes is used to convert the response in string to object in API response
    if (!data) {
      return data;
    }

    const columns = this.model?.columns.concat(dependencyColumns ?? []);

    // Separate JSON and lookup columns for efficient processing
    const directJsonColumns = [];
    const lookupColumns = [];

    for (const col of columns) {
      if (JSON_COLUMN_TYPES.includes(col.uidt) || isAIPromptCol(col)) {
        directJsonColumns.push(col);
      } else if (col.uidt === UITypes.Lookup) {
        lookupColumns.push(col);
      }
    }

    // Process lookup columns in parallel to find JSON columns
    const lookupJsonColumns =
      lookupColumns.length > 0
        ? await Promise.all(
            lookupColumns.map(async (col) => {
              try {
                const lookupNestedCol = await this.getNestedColumn(col);
                return JSON_COLUMN_TYPES.includes(lookupNestedCol.uidt) ||
                  isAIPromptCol(lookupNestedCol)
                  ? col
                  : null;
              } catch (error) {
                // Log error but continue processing
                console.warn(
                  `Error processing lookup column ${col.id}:`,
                  error,
                );
                return null;
              }
            }),
          ).then((results) => results.filter(Boolean))
        : [];

    const allJsonColumns = [...directJsonColumns, ...lookupJsonColumns];

    if (!allJsonColumns.length) {
      return data;
    }

    if (Array.isArray(data)) {
      return Promise.all(
        data.map((d) => this._convertJsonType(allJsonColumns, d)),
      );
    } else {
      return this._convertJsonType(allJsonColumns, data);
    }
  }

  public async convertMultiSelectTypes(
    data: Record<string, any>[],
    dependencyColumns?: Column[],
  ): Promise<Record<string, any>[]>;
  public async convertMultiSelectTypes(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ): Promise<Record<string, any>>;
  public async convertMultiSelectTypes(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ) {
    if (!data) {
      return data;
    }

    const columns = this.model?.columns.concat(dependencyColumns ?? []);
    const multiSelectColumns = columns.filter(
      (col) => col.uidt === UITypes.MultiSelect,
    );

    if (!multiSelectColumns.length) {
      return data;
    }

    if (Array.isArray(data)) {
      return Promise.all(
        data.map((d) => this._convertMultiSelectType(multiSelectColumns, d)),
      );
    } else {
      return this._convertMultiSelectType(multiSelectColumns, data);
    }
  }

  public async convertAttachmentType(
    data: Record<string, any>[],
    dependencyColumns?: Column[],
  ): Promise<Record<string, any>[]>;
  public async convertAttachmentType(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ): Promise<Record<string, any>>;
  public async convertAttachmentType(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ) {
    // attachment is stored in text and parse in UI
    // convertAttachmentType is used to convert the response in string to array of object in API response
    if (!data) {
      return data;
    }

    const columns = this.model?.columns.concat(dependencyColumns ?? []);

    // Separate attachment and lookup columns for efficient processing
    const directAttachmentColumns = [];
    const lookupColumns = [];
    const formulaColumns = [];
    // The Attachment column a lookup's or formula's files come from; null when it can't be found.
    const fileOrigins = new Map<string, Column | null>();

    for (const col of columns) {
      if (col.uidt === UITypes.Attachment) {
        directAttachmentColumns.push(col);
      } else if (col.uidt === UITypes.Lookup) {
        lookupColumns.push(col);
      } else if (
        // focus on PG first
        this.clientType === ClientType.PG &&
        col.uidt === UITypes.Formula
      ) {
        const colOptions = await col.getColOptions<FormulaColumn>();
        const parsedTree: ParsedFormulaNode = colOptions.getParsedTree();
        if (parsedTree?.referencedColumn?.uidt === UITypes.Attachment) {
          formulaColumns.push(col);
          // Through a lookup, `id` is the remote field and `intermediaryId` the lookup.
          const { id, intermediaryId } = parsedTree.referencedColumn;
          const lookup =
            intermediaryId &&
            columns.find((column) => column.id === intermediaryId);
          const referenced = lookup
            ? await this.getNestedColumn(lookup).catch(() => null)
            : columns.find((column) => column.id === id);
          fileOrigins.set(
            col.id,
            referenced instanceof Column &&
              referenced.uidt === UITypes.Attachment
              ? referenced
              : null,
          );
        }
      }
    }

    // Process lookup columns in parallel to find attachment columns
    const lookupAttachmentColumns =
      lookupColumns.length > 0
        ? await Promise.all(
            lookupColumns.map(async (col) => {
              try {
                const nestedCol = await this.getNestedColumn(col);
                if (nestedCol?.uidt !== UITypes.Attachment) return null;
                if (nestedCol instanceof Column) {
                  fileOrigins.set(col.id, nestedCol);
                }
                return col;
              } catch (error) {
                // Log error but continue processing
                console.warn(
                  `Error processing lookup column ${col.id}:`,
                  error,
                );
                return null;
              }
            }),
          ).then((results) => results.filter(Boolean))
        : [];

    const allAttachmentColumns = [
      ...directAttachmentColumns,
      ...lookupAttachmentColumns,
      ...formulaColumns,
    ];

    if (!allAttachmentColumns.length) {
      return data;
    }

    const signFilters = await this.attachmentSignFilters(
      allAttachmentColumns,
      fileOrigins,
      Array.isArray(data) ? data : [data],
    );

    // every row in one batch: one cache read and one write for the whole response
    await PresignedUrl.signAttachments(
      (Array.isArray(data) ? data : [data]).flatMap((d) =>
        this.attachmentsToSign(allAttachmentColumns, d, signFilters),
      ),
    ).catch((error) => {
      // don't throw to avoid breaking the entire response
      logger.warn(`Error signing attachments: ${error.message}`);
    });

    return data;
  }

  // A lookup's files come from the looked-up table, whose source decides what a read signs.
  private async attachmentSignFilters(
    columns: Column[],
    fileOrigins: Map<string, Column | null>,
    rows: Record<string, any>[],
  ) {
    const groups = new Map<
      string,
      { origin?: Column; cleanupPending: boolean; columnIds: string[] }
    >();
    for (const column of columns) {
      const fileOrigin = fileOrigins.get(column.id);
      const origin =
        fileOrigin && fileOrigin.source_id !== this.model.source_id
          ? fileOrigin
          : undefined;
      const cleanupPending =
        fileOrigin === null ||
        !!(fileOrigin ?? column).internal_meta?.attachment_cleanup_pending;
      const key = `${
        origin ? `${origin.base_id}/${origin.source_id}` : ''
      }:${cleanupPending}`;
      if (!groups.has(key)) {
        groups.set(key, { origin, cleanupPending, columnIds: [] });
      }
      groups.get(key).columnIds.push(column.id);
    }

    const filters = new Map<string, (attachment: unknown) => boolean>();
    for (const { origin, cleanupPending, columnIds } of groups.values()) {
      const context = origin
        ? {
            ...this.context,
            workspace_id: origin.fk_workspace_id ?? this.context.workspace_id,
            base_id: origin.base_id,
          }
        : this.context;
      const isSignable = await signableAttachmentFilter(context, {
        source: origin
          ? await Source.get(context, origin.source_id)
          : await this.getSource(),
        values: rows.flatMap((d) => columnIds.map((id) => d?.[id])),
        requireHeld: cleanupPending,
      });
      if (isSignable) columnIds.forEach((id) => filters.set(id, isSignable));
    }
    return filters;
  }

  // TODO(timezone): retrieve the format from the corresponding column meta
  protected _convertDateFormat(
    dateTimeColumns: Record<string, any>[],
    d: Record<string, any>,
  ) {
    if (!d) return d;

    // Cache timezone and regex patterns at the method level for better performance
    const cachedTimeZone = this.isSqlite
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : null;

    // Pre-compile regex patterns to avoid repeated compilation
    // the pre-compiled patterns have mutable `lastIndex` property that we use below, so it cannot be made global to avoid race condition
    const isoRegex = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g;
    const datetimeRegex =
      /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2})?/g;
    const noTimezoneRegex = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/;
    // only pg/sqlite store sub-second values; the other dialects' reads are
    // truncated to seconds, so `.000` there would be false precision
    const dateTimeOutputFormat =
      this.isPg || this.isSqlite
        ? 'YYYY-MM-DD HH:mm:ss.SSSZ'
        : 'YYYY-MM-DD HH:mm:ssZ';

    for (const col of dateTimeColumns) {
      // an errored cell keeps its sentinel (not "Invalid Date")
      if (!d[col.id] || d[col.id] === NC_ERROR_SENTINEL) continue;
      // a date-time rollup result can still be a date-only value (MIN of a
      // date rollup): only rewrite the date-time parts, as for formulas
      if (
        col.uidt === UITypes.Formula ||
        getRollupResultUidt(col) === UITypes.DateTime
      ) {
        // mssql/oracle drivers return MIN/MAX of a datetime as a Date
        if (d[col.id] instanceof Date) {
          if (dayjs(d[col.id]).isValid()) {
            d[col.id] = dayjs(d[col.id]).utc().format('YYYY-MM-DD HH:mm:ssZ');
          }
          continue;
        }
        if (!d[col.id] || typeof d[col.id] !== 'string') {
          continue;
        }

        // remove milliseconds
        if (this.isMySQL) {
          d[col.id] = d[col.id].replace(/\.000000/g, '');
        }

        // Reset regex lastIndex for reuse
        isoRegex.lastIndex = 0;
        if (isoRegex.test(d[col.id])) {
          // convert ISO string (e.g. in MSSQL) to YYYY-MM-DD hh:mm:ssZ
          // e.g. 2023-05-18T05:30:00.000Z -> 2023-05-18 11:00:00+05:30
          isoRegex.lastIndex = 0; // Reset for replace
          d[col.id] = d[col.id].replace(isoRegex, (dateStr: string) => {
            if (!dayjs(dateStr).isValid()) return dateStr;
            if (this.isSqlite) {
              // e.g. DATEADD formula
              return dayjs(dateStr).utc().format('YYYY-MM-DD HH:mm:ssZ');
            }
            return dayjs(dateStr).utc(true).format('YYYY-MM-DD HH:mm:ssZ');
          });
          continue;
        }

        // convert all date time values to utc
        // the datetime is either YYYY-MM-DD hh:mm:ss (xcdb)
        // or YYYY-MM-DD hh:mm:ss+/-xx:yy (ext)
        datetimeRegex.lastIndex = 0; // Reset for replace
        d[col.id] = d[col.id].replace(datetimeRegex, (dateStr: string) => {
          if (!dayjs(dateStr).isValid()) {
            return dateStr;
          }

          if (this.isSqlite) {
            // if there is no timezone info,
            // we assume the input is on NocoDB server timezone
            // then we convert to UTC from server timezone
            // example: datetime without timezone
            // we need to display 2023-04-27 10:00:00 (in HKT)
            // we convert d (e.g. 2023-04-27 18:00:00) to utc, i.e. 2023-04-27 02:00:00+00:00
            // if there is timezone info,
            // we simply convert it to UTC
            // example: datetime with timezone
            // e.g. 2023-04-27 10:00:00+05:30  -> 2023-04-27 04:30:00+00:00
            return dayjs(dateStr)
              .tz(cachedTimeZone)
              .utc()
              .format('YYYY-MM-DD HH:mm:ssZ');
          }

          // set keepLocalTime to true if timezone info is not found
          const keepLocalTime = noTimezoneRegex.test(dateStr);

          return dayjs(dateStr)
            .utc(keepLocalTime)
            .format('YYYY-MM-DD HH:mm:ssZ');
        });
        continue;
      }

      if ((getRollupResultUidt(col) ?? col.uidt) === UITypes.Date) {
        d[col.id] = restoreEarlyYear(
          dayjs(d[col.id]),
          String(d[col.id]),
        ).format('YYYY-MM-DD');
        continue;
      }

      let keepLocalTime = true;

      if (this.isSqlite) {
        if (!col.cdf) {
          if (
            d[col.id].indexOf('-') === -1 &&
            d[col.id].indexOf('+') === -1 &&
            d[col.id].slice(-1) !== 'Z'
          ) {
            // if there is no timezone info,
            // we assume the input is on NocoDB server timezone
            // then we convert to UTC from server timezone
            // e.g. 2023-04-27 10:00:00 (IST) -> 2023-04-27 04:30:00+00:00
            d[col.id] = dayjs(d[col.id])
              .tz(Intl.DateTimeFormat().resolvedOptions().timeZone)
              .utc()
              .format('YYYY-MM-DD HH:mm:ss.SSSZ');
            continue;
          } else {
            // otherwise, we convert from the given timezone to UTC
            keepLocalTime = false;
          }
        }
      }

      if (this.isPg) {
        // postgres - timezone already attached to input
        // e.g. 2023-05-11 16:16:51+08:00
        keepLocalTime = false;
      }

      if (d[col.id] instanceof Date) {
        // e.g. MSSQL
        // Wed May 10 2023 17:47:46 GMT+0800 (Hong Kong Standard Time)
        keepLocalTime = false;
      }

      // MySQL DateTime/CreatedTime/LastModifiedTime selects are wrapped with
      // CONVERT_TZ(...,'+00:00') + a literal '+00:00' suffix in select-object.ts
      // so the string is already correct UTC. Without this branch,
      // dayjs.utc(keepLocalTime=true) would re-anchor the wall clock to the
      // NocoDB server's local timezone before stamping +00:00 — on a non-UTC
      // server (e.g. IST), this re-shifts the value and the displayed records
      // no longer match the group-by SELECT's UTC keys.
      if (
        this.isMySQL &&
        typeof d[col.id] === 'string' &&
        !noTimezoneRegex.test(d[col.id])
      ) {
        keepLocalTime = false;
      }
      // e.g. 01.01.2022 10:00:00+05:30 -> 2022-01-01 04:30:00.000+00:00 (pg/sqlite)
      // e.g. 2023-05-09 11:41:49 -> 2023-05-09 11:41:49+00:00 (other dialects)
      d[col.id] = dayjs(padShortFraction(d[col.id]))
        // keep the local time
        .utc(keepLocalTime)
        // show the timezone even for Mysql
        .format(dateTimeOutputFormat);
    }
    return d;
  }

  public convertDateFormat(
    data: Record<string, any>[],
    dependencyColumns?: Column[],
  ): Record<string, any>[];
  public convertDateFormat(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ): Record<string, any>;
  public convertDateFormat(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ) {
    // Show the date time in UTC format in API response
    // e.g. 2022-01-01 04:30:00+00:00
    if (data) {
      const columns = this.model?.columns.concat(dependencyColumns ?? []);
      const dateTimeColumns = columns.filter(
        (c) =>
          c.uidt === UITypes.DateTime ||
          c.uidt === UITypes.Date ||
          isCreatedOrLastModifiedTimeCol(c) ||
          c.uidt === UITypes.Formula ||
          // a rollup with a date result comes back in the dialect's raw shape
          [UITypes.Date, UITypes.DateTime].includes(getRollupResultUidt(c)),
      );
      if (dateTimeColumns.length) {
        if (Array.isArray(data)) {
          data = data.map((d) => this._convertDateFormat(dateTimeColumns, d));
        } else {
          data = this._convertDateFormat(dateTimeColumns, data);
        }
      }
    }
    return data;
  }

  // PG returns float8 Infinity/-Infinity/NaN as JS numbers, and JSON.stringify
  // collapses all three to null — indistinguishable from a real NULL. Convert
  // them to strings before serialization. PG-only: no other dialect can produce
  // a non-finite value here.
  public convertFormulaNonFinite(
    data: Record<string, any>[],
    dependencyColumns?: Column[],
  ): Record<string, any>[];
  public convertFormulaNonFinite(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ): Record<string, any>;
  public convertFormulaNonFinite(
    data: Record<string, any>,
    dependencyColumns?: Column[],
  ) {
    if (!data || !this.isPg || !isNonFiniteFormulaHandlingEnabled())
      return data;

    const columns = this.model?.columns.concat(dependencyColumns ?? []);
    const formulaColumns = columns?.filter(
      (c) =>
        c.uidt === UITypes.Formula ||
        // a numeric rollup formula carries the same float8 values
        [UITypes.Number, UITypes.Decimal].includes(getRollupResultUidt(c)),
    );
    if (!formulaColumns?.length) return data;

    const apply = (d: Record<string, any>) => {
      if (!d) return d;
      for (const col of formulaColumns) {
        // The select is aliased with getAs (asId || id), not the raw id.
        const key = getAs(col);
        if (key in d) d[key] = mapNonFiniteToString(d[key]);
      }
      return d;
    };

    return Array.isArray(data) ? data.map(apply) : apply(data);
  }

  private async assertLinkWritable(colId: string) {
    await this.model.getColumns();
    const column = this.model.columnsById[colId];
    if (column) await assertLinkSourceWritable(this.context, column);
  }

  async addLinks(params: {
    cookie: any;
    childIds: (string | number)[];
    colId: string;
    rowId: string;
    triggerUpdateHooks?: boolean;
  }) {
    await this.checkPermission({
      entity: PermissionEntity.FIELD,
      entityId: params.colId,
      permission: PermissionKey.RECORD_FIELD_EDIT,
      user: params.cookie?.user,
      req: params.cookie,
    });

    await this.assertLinkWritable(params.colId);

    return addOrRemoveLinks(this).addLinks(params);
  }

  async removeLinks(params: {
    cookie: any;
    childIds: (string | number)[];
    colId: string;
    rowId: string;
    triggerUpdateHooks?: boolean;
  }) {
    await this.checkPermission({
      entity: PermissionEntity.FIELD,
      entityId: params.colId,
      permission: PermissionKey.RECORD_FIELD_EDIT,
      user: params.cookie?.user,
      req: params.cookie,
    });

    await this.assertLinkWritable(params.colId);

    return addOrRemoveLinks(this).removeLinks(params);
  }

  async reorderLink(params: {
    cookie?: any;
    colId: string;
    rowId: string | number;
    childId: string | number;
    before?: string | number | null;
  }) {
    await this.checkPermission({
      entity: PermissionEntity.FIELD,
      entityId: params.colId,
      permission: PermissionKey.RECORD_FIELD_EDIT,
      user: params.cookie?.user,
      req: params.cookie,
    });

    await this.assertLinkWritable(params.colId);

    return addOrRemoveLinks(this).reorderLink(params);
  }

  async ooRead(
    { colId, id }: { colId; id; apiVersion?: NcApiVersion },
    _args: { limit?; offset?; fieldSet?: Set<string> } = {},
  ) {
    try {
      await this.model.getColumns();

      const relColumn = this.model.columnsById[colId];
      if (!relColumn) {
        NcError.get(this.context).fieldNotFound(colId);
      }
      // The FK-holding (`meta.bt`) side reads like a belongs-to.
      if (relColumn.meta?.bt) {
        return this.btRead({ colId, id }, _args);
      }
      const relColOptions =
        (await relColumn.getColOptions()) as LinkToAnotherRecordColumn;
      const relatedContext = await relColOptions.getRelContext();
      const relatedBaseModel = await getBaseModelSqlFromModelId({
        modelId: relColOptions.fk_related_model_id,
        context: relatedContext.refContext,
      });
      // On the parent side the FK lives on the related table. Match it by id:
      // on a self link the parent column (pk) is on the same table too.
      const relatedColumn = (await relatedBaseModel.model.getColumns()).find(
        (col) => col.id === relColOptions.fk_child_column_id,
      );
      if (!relatedColumn) {
        NcError.get(this.context).fieldNotFound(
          relColOptions.fk_child_column_id,
        );
      }

      const ooQb = relatedBaseModel
        .dbDriver(relatedBaseModel.getTnPath(relatedBaseModel.model.table_name))
        .where(relatedColumn.column_name, '=', id);

      // Exclude soft-deleted related records
      const ooSoftDeleteFilter = await relatedBaseModel.getSoftDeleteFilter();
      if (ooSoftDeleteFilter) {
        ooQb.where(ooSoftDeleteFilter);
      }

      const row = await relatedBaseModel.execAndParse(ooQb, null, {
        raw: true,
        first: true,
      });

      // validate rowId
      if (!row) {
        return {};
      }

      return relatedBaseModel.readByPk(
        relatedBaseModel.extractPksValues(row, true),
        row.id,
      );
    } catch (e) {
      throw e;
    }
  }

  async btRead(
    param: { colId; id; apiVersion?: NcApiVersion },
    args: {
      limit?;
      offset?;
      fieldSet?: Set<string>;
      pkAndPvOnly?: boolean;
    } = {},
  ) {
    return retryLinkedReadOnRollupError(
      this,
      await this.linkColumn(param.colId),
      () => this.btReadOnce(param, args),
    );
  }

  private async btReadOnce(
    { colId, id }: { colId; id; apiVersion?: NcApiVersion },
    args: {
      limit?;
      offset?;
      fieldSet?: Set<string>;
      pkAndPvOnly?: boolean;
    } = {},
  ) {
    try {
      await this.model.getColumns();

      const { where, sort } = this._getListArgs(args);
      // todo: get only required fields

      const relColumn = this.model.columnsById[colId];

      const childQb = this.dbDriver(this.tnPath).where(await this._wherePk(id));

      const childSoftDeleteFilter = await this.getSoftDeleteFilter();
      if (childSoftDeleteFilter) {
        childQb.where(childSoftDeleteFilter);
      }

      const row = await this.execAndParse(childQb, null, {
        raw: true,
        first: true,
      });

      // validate rowId
      if (!row) {
        NcError.get(this.context).recordNotFound(id);
      }

      const colOptions =
        (await relColumn.getColOptions()) as LinkToAnotherRecordColumn;

      const { childContext, parentContext } =
        await colOptions.getParentChildContext();

      const parentCol = await colOptions.getParentColumn();
      const parentTable = await parentCol.getModel();
      const chilCol = await colOptions.getChildColumn();
      const childTable = await chilCol.getModel();

      const parentModel = await Model.getBaseModelSQL(parentContext, {
        model: parentTable,
        dbDriver: this.dbDriver,
        queryQueue: this._queryQueue,
      });
      const childBaseModel = await Model.getBaseModelSQL(childContext, {
        model: childTable,
        dbDriver: this.dbDriver,
      });
      await childTable.getColumns();

      const childTn = childBaseModel.getTnPath(childTable);
      const parentTn = parentModel.getTnPath(parentTable);

      const qb = this.dbDriver(parentTn);
      await parentModel.applySortAndFilter({
        table: parentTable,
        where,
        qb,
        sort,
      });

      qb.where(
        parentCol.column_name,
        this.dbDriver(childTn)
          .select(chilCol.column_name)
          .where(_wherePk(childTable.primaryKeys, id)),
      );

      // Exclude soft-deleted parent records
      const parentSoftDeleteFilter = await parentModel.getSoftDeleteFilter();
      if (parentSoftDeleteFilter) {
        qb.where(parentSoftDeleteFilter);
      }
      // Only a parent the related table's RLS lets the requester see.
      await applyRelatedRls(parentModel, qb);

      await parentModel.selectObject({
        qb,
        fieldsSet: args.fieldSet,
        pkAndPvOnly: args.pkAndPvOnly,
      });

      const parent = await this.execAndParse(
        qb,
        await parentTable.getColumns(),
        {
          first: true,
        },
      );

      const proto = await parentModel.getProto();

      if (parent) {
        parent.__proto__ = proto;
      }
      return parent;
    } catch (e) {
      throw e;
    }
  }

  async updateLastModified({
    rowIds,
    cookie,
    model = this.model,
    knex = this.dbDriver,
    baseModel = this,
    updatedColIds,
    timestamp,
  }: {
    rowIds: any | any[];
    cookie?: { user?: any };
    model?: Model;
    knex?: XKnex;
    baseModel?: BaseModelSqlv2;
    updatedColIds: string[];
    // Optional shared timestamp — callers that invoke this once per chunk of
    // a larger operation (e.g. bulkAll) pass in a single value so every
    // affected linked record gets the same LastModifiedTime.
    timestamp?: string;
  }) {
    const columns = await model.getColumns();

    const updateObject = {};

    const lastModifiedTimeColumn = columns.find(
      (c) => c.uidt === UITypes.LastModifiedTime && c.system,
    );

    const lastModifiedByColumn = columns.find(
      (c) => c.uidt === UITypes.LastModifiedBy && c.system,
    );

    const metaColumn = columns.find((c) => c.uidt === UITypes.Meta);

    const now = timestamp ?? this.now();

    if (lastModifiedTimeColumn) {
      updateObject[lastModifiedTimeColumn.column_name] = now;
    }

    if (lastModifiedByColumn) {
      updateObject[lastModifiedByColumn.column_name] = cookie?.user?.id;
    }

    if (metaColumn && updatedColIds.length > 0) {
      const metaUpdate = prepareMetaUpdateQuery({
        knex: this.dbDriver,
        colIds: updatedColIds,
        props: {
          modifiedBy: cookie?.user?.id,
          modifiedTime: now,
        },
        metaColumn,
      });
      // CE stub returns undefined; an undefined value yields an invalid UPDATE
      if (metaUpdate) updateObject[metaColumn.column_name] = metaUpdate;
    }

    if (Object.keys(updateObject).length === 0) return;

    // Trashed rows keep their LMT: record trash entries are keyed by it.
    const deletedColumn = columns.find((c) => isDeletedCol(c));

    const tn = baseModel.getTnPath(model.table_name);
    const pkColumnNames = model.primaryKeys.map((pk) => pk.column_name);
    // One OR term per row, and SQLite caps expression depth at 1000.
    for (const chunk of chunkArray(
      Array.isArray(rowIds) ? rowIds : [rowIds],
      UPDATE_BY_PK_CHUNK_SIZE,
    )) {
      const wherePks = (pkQb: Knex.QueryBuilder) => {
        for (const rowId of chunk) {
          pkQb.orWhere(_wherePk(model.primaryKeys, rowId));
        }
      };
      const qb = knex(tn).update(updateObject);
      if (this.isPg && pkColumnNames.length) {
        // Lock in pk order: a plain UPDATE locks in scan order, so concurrent
        // updates of overlapping rows (link writes) can deadlock.
        const lockedPks = knex(tn)
          .select(pkColumnNames)
          .where(wherePks)
          .orderBy(pkColumnNames)
          .forNoKeyUpdate();
        if (pkColumnNames.length === 1) {
          qb.whereIn(pkColumnNames[0], lockedPks);
        } else {
          qb.whereIn(pkColumnNames, lockedPks);
        }
      } else {
        qb.where(wherePks);
      }
      if (deletedColumn) {
        qb.where((delQb) =>
          delQb
            .whereNull(deletedColumn.column_name)
            .orWhere(
              deletedColumn.column_name,
              deletedColValue(baseModel, false),
            ),
        );
      }
      await this.execAndParse(qb, null, { raw: true });
    }
    const normalizedRowIds = (Array.isArray(rowIds) ? rowIds : [rowIds])
      .filter((id) => id != null && id !== '')
      .map((id) => String(id));
    if (normalizedRowIds.length) {
      Noco.eventEmitter.emit(AppEvents.ROW_LMT_TOUCHED, {
        context: { ...this.context, cache: false, cacheMap: undefined },
        modelId: model.id,
        rowIds: normalizedRowIds,
        user: cookie?.user,
      });
    }
  }

  findIntermediateOrder(before: BigNumber, after: BigNumber): BigNumber {
    if (after.lte(before)) {
      NcError.get(this.context).cannotCalculateIntermediateOrderError();
    }
    return before.plus(after.minus(before).div(2));
  }

  // MySQL rounds writes to the column's scale; round first so a tie is caught here.
  protected roundOrderToColumnScale(
    order: BigNumber,
    orderColumn: Column,
  ): BigNumber {
    if (this.dbDriver.clientType() !== 'mysql2') return order;
    const scale = parseInt(orderColumn.dtxs, 10);
    if (!Number.isInteger(scale) || scale < 0) return order;
    return order.decimalPlaces(scale, BigNumber.ROUND_HALF_UP);
  }

  // Rows already tied by an earlier rounding can't be split by halving.
  protected async isOrderTied(
    orderColumn: Column,
    order: BigNumber,
  ): Promise<boolean> {
    if (this.dbDriver.clientType() !== 'mysql2') return false;
    const query = this.dbDriver(this.tnPath)
      .where(orderColumn.column_name, order.toString())
      .count('* as cnt')
      .toQuery();
    const res = (await this.execAndParse(query, null, {
      raw: true,
      first: true,
    })) as { cnt?: number | string } | undefined;
    return Number(res?.cnt) > 1;
  }

  // MySQL 8 and MariaDB reject window functions in UPDATE ... SET.
  protected getMysqlRecalculateOrderQuery(orderColumnName: string) {
    const primaryKeys = this.model.primaryKeys.map((pk) => pk.column_name);
    return {
      sql: `UPDATE ?? t JOIN (SELECT ${primaryKeys
        .map(() => '??')
        .join(', ')}, ROW_NUMBER() OVER (ORDER BY ?? ASC${primaryKeys
        .map(() => ', ?? ASC')
        .join('')}) rn FROM ??) s ON ${primaryKeys
        .map(() => 't.?? = s.??')
        .join(' AND ')} SET t.?? = s.rn`,
      params: [
        this.tnPath,
        ...primaryKeys,
        orderColumnName,
        ...primaryKeys,
        this.tnPath,
        ...primaryKeys.flatMap((pk) => [pk, pk]),
        orderColumnName,
      ],
    };
  }

  async getUniqueOrdersBeforeItem(before: unknown, amount = 1, depth = 0) {
    try {
      if (depth > MAX_RECURSION_DEPTH) {
        NcError.get(this.context).reorderFailed();
      }

      const orderColumn = this.model.columns.find((c) => isOrderCol(c));
      if (!orderColumn) {
        return;
      }

      if (!before) {
        const highestOrder = await this.getHighestOrderInTable();

        return Array.from({ length: amount }).map((_, i) => {
          return highestOrder.plus(i + 1);
        });
      }

      const row = await this.readByPk(
        before,
        false,
        {},
        { extractOrderColumn: true },
      );

      if (!row) {
        return await this.getUniqueOrdersBeforeItem(null, amount, depth);
      }

      const currentRowOrder = new BigNumber(row[orderColumn.title] ?? 0);

      if (await this.isOrderTied(orderColumn, currentRowOrder)) {
        NcError.get(this.context).cannotCalculateIntermediateOrderError();
      }

      const resultQuery = this.dbDriver(this.tnPath)
        .where(orderColumn.column_name, '<', currentRowOrder.toString())
        .max(orderColumn.column_name + ' as maxOrder')
        .first();

      const softDeleteFilter = await this.getSoftDeleteFilter();
      if (softDeleteFilter) {
        resultQuery.where(softDeleteFilter);
      }

      const result = await resultQuery;

      const adjacentOrder = new BigNumber(result.maxOrder || 0);

      const orders = [];

      for (let i = 0; i < amount; i++) {
        const intermediateOrder = this.roundOrderToColumnScale(
          this.findIntermediateOrder(adjacentOrder.plus(i), currentRowOrder),
          orderColumn,
        );

        if (
          intermediateOrder.eq(adjacentOrder) ||
          intermediateOrder.eq(currentRowOrder)
        ) {
          NcError.get(this.context).cannotCalculateIntermediateOrderError();
        }

        orders.push(intermediateOrder);
      }

      return orders;
    } catch (error) {
      if (error.error === NcErrorType.ERR_CANNOT_CALCULATE_INTERMEDIATE_ORDER) {
        console.error('Error in getUniqueOrdersBeforeItem:', error);
        await this.recalculateFullOrder();
        return await this.getUniqueOrdersBeforeItem(before, amount, depth + 1);
      }
      throw error;
    }
  }

  async recalculateFullOrder() {
    const primaryKeys = this.model.primaryKeys.map((pk) => pk.column_name);

    const sql = {
      mysql2: {
        legacy: {
          // 5.x and below
          init: 'SET @row_number = 0;',
          update:
            'UPDATE ?? SET ?? = (@row_number:=@row_number+1) ORDER BY ?? ASC',
        },
      },
      pg: `UPDATE ?? t SET ?? = s.rn FROM (SELECT ??, ${primaryKeys
        .map((_pk) => `??`)
        .join(
          ', ',
        )}, ROW_NUMBER() OVER (ORDER BY ?? ASC) rn FROM ??) s WHERE ${this.model.primaryKeys
        .map((_pk) => `t.?? = s.??`)
        .join(' AND ')}`,
      sqlite3: `WITH rn AS (SELECT ${this.model.primaryKeys
        .map((_pk) => `??`)
        .join(
          ', ',
        )}, ROW_NUMBER() OVER (ORDER BY ?? ASC) rn FROM ??) UPDATE ?? SET ?? = (SELECT rn FROM rn WHERE ${this.model.primaryKeys
        .map((_pk) => `rn.?? = ??.??`)
        .join(' AND ')})`,
      mssql: `UPDATE t SET ?? = s.rn FROM ?? t INNER JOIN (SELECT ${this.model.primaryKeys
        .map((_pk) => `??`)
        .join(
          ', ',
        )}, ROW_NUMBER() OVER (ORDER BY ?? ASC) rn FROM ??) s ON ${this.model.primaryKeys
        .map((_pk) => `t.?? = s.??`)
        .join(' AND ')}`,
      oracledb: `MERGE INTO ?? t USING (SELECT ${this.model.primaryKeys
        .map((_pk) => `??`)
        .join(
          ', ',
        )}, ROW_NUMBER() OVER (ORDER BY ?? ASC) rn FROM ??) s ON (${this.model.primaryKeys
        .map((_pk) => `t.?? = s.??`)
        .join(' AND ')}) WHEN MATCHED THEN UPDATE SET t.?? = s.rn`,
    };

    const orderColumn = this.model.columns.find((c) => isOrderCol(c));
    if (!orderColumn) {
      NcError.get(this.context).badRequest(
        'Order column not found to recalculateOrder',
      );
    }

    const client = this.dbDriver.clientType();
    if (!sql[client]) {
      NcError.get(this.context).notImplemented(
        'Recalculate order not implemented for this database',
      );
    }

    const params = {
      mysql2: [this.tnPath, orderColumn.column_name, orderColumn.column_name],
      pg: [
        this.tnPath,
        orderColumn.column_name,
        orderColumn.column_name,
        ...primaryKeys,
        orderColumn.column_name,
        this.tnPath,
        ...primaryKeys.flatMap((pk) => [pk, pk]), // Flatten pk array for binding
      ],
      sqlite3: [
        ...primaryKeys,
        orderColumn.column_name,
        this.tnPath,
        this.tnPath,
        orderColumn.column_name,
        ...primaryKeys.flatMap((pk) => [pk, this.tnPath, pk]), // Flatten pk array for binding
      ],
      oracledb: [
        this.tnPath, // MERGE INTO ?? t
        ...primaryKeys, // SELECT (?? per pk)
        orderColumn.column_name, // ORDER BY ?? (inside USING subquery)
        this.tnPath, // FROM ?? (inside USING subquery)
        ...primaryKeys.flatMap((pk) => [pk, pk]), // ON (t.?? = s.??) per pk
        orderColumn.column_name, // SET t.?? = s.rn
      ],
      mssql: [
        orderColumn.column_name, // SET ??
        this.tnPath, // FROM ?? t
        ...primaryKeys, // SELECT (?? per pk)
        orderColumn.column_name, // ORDER BY ?? (inside subquery)
        this.tnPath, // FROM ?? (inside subquery)
        ...primaryKeys.flatMap((pk) => [pk, pk]), // ON t.?? = s.?? per pk
      ],
    };

    // For MySQL, check version and use appropriate query
    if (client === 'mysql2') {
      const version = await this.execAndGetRows('SELECT VERSION()');
      // MariaDB 10.x also parses as >= 8 and has window functions
      const isMySql8Plus = parseFloat(version[0]?.[0]?.['VERSION()']) >= 8.0;

      if (isMySql8Plus) {
        const modern = this.getMysqlRecalculateOrderQuery(
          orderColumn.column_name,
        );
        await this.execAndGetRows(
          this.dbDriver.raw(modern.sql, modern.params).toQuery(),
        );
      } else {
        await this.execAndGetRows(sql[client].legacy.init);
        await this.execAndGetRows(
          this.dbDriver
            .raw(sql[client].legacy.update, params[client])
            .toQuery(),
        );
      }
    } else {
      const query = this.dbDriver.raw(sql[client], params[client]).toQuery();
      await this.execAndGetRows(query);
    }
  }

  // Whether a system CreatedBy/LastModifiedBy actor id may bypass
  // base-membership validation for a captured actor. Default false; edition
  // overrides may relax it.
  protected skipSystemActorMembershipValidation(_column: {
    system?: boolean;
    uidt?: string;
  }): boolean {
    return false;
  }

  // Ids of former workspace members among `userIds`; none in CE.
  protected async filterFormerMemberIds(
    _userIds: string[],
  ): Promise<Set<string>> {
    return new Set();
  }

  // A `path`, or a `url` on our own storage host, must be one the caller owns
  // (uploaded or already stored in this base). A foreign url is an external
  // link and is never signed or read.
  protected async insertAttachmentFileReference(
    column: Column,
    attachment: { url?: string; path?: string; size?: number },
    userId?: string,
    skipOwnershipCheck?: boolean,
  ): Promise<string> {
    if (!skipOwnershipCheck) {
      for (const ref of [attachment.path, attachment.url]) {
        if (!(await needsAttachmentOwnership(ref))) continue;
        const accessible = await FileReference.isFileUrlAccessibleForWrite(
          this.context,
          { fileUrl: ref, userId },
        );
        if (!accessible) {
          NcError.get(this.context).unprocessableEntity(
            'Invalid attachment reference',
          );
        }
      }
    }

    const source = await this.getSource();
    return FileReference.insert(this.context, {
      file_url: attachment.url ?? attachment.path,
      file_size: attachment.size,
      fk_user_id: userId ?? 'anonymous',
      source_id: source.id,
      fk_model_id: this.model.id,
      fk_column_id: column.id,
      is_external: !source.isMeta(),
    });
  }

  /** A row whose stored version isn't among `storedRows` is skipped: it may be unchanged. */
  protected reportXssInUpserts(
    cookie: unknown,
    sentRows: Record<string, any>[],
    storedRows: Record<string, any>[],
  ): void {
    if (!abuseSignalsActive()) return;
    try {
      const stored = new Map(
        storedRows.map((row) => [
          String(this.extractPksValues(row, true)),
          row,
        ]),
      );
      for (const sent of sentRows) {
        const row = stored.get(String(this.extractPksValues(sent, true)));
        if (row) reportXssInRecord(cookie, this.model.columns, sent, row);
      }
    } catch {
      // detection must not affect the write
    }
  }

  async prepareNocoData(
    data,
    isInsertData = false,
    cookie?: { user?: any; system?: boolean; query?: Record<string, any> },
    // oldData uses title as key whereas data uses column_name as key
    oldData?,
    extra?: {
      raw?: boolean;
      ncOrder?: BigNumber;
      before?: string;
      undo?: boolean;
      allowSystemColumn?: boolean;
      // Consumed by the EE override to skip per-field edit-permission checks
      // on trusted internal data-load paths (duplication / snapshot / import).
      skipPermissionCheck?: boolean;
      // Skip the attachment ownership check below. Set only by trusted internal
      // copy paths, which re-insert another base's rows verbatim and so can
      // never satisfy it. Not settable over HTTP.
      skipAttachmentOwnershipCheck?: boolean;
      // Keep incoming system CreatedTime/LastModifiedTime on insert. Trusted
      // snapshot copies only; not settable over HTTP.
      keepSystemTimestamps?: boolean;
      // Keep incoming system CreatedBy/LastModifiedBy ids on insert, null
      // included. Same trust rule; the caller resolves the ids.
      keepSystemUsers?: boolean;
      // The caller inspects the row itself, once it has the stored one.
      skipXssSignal?: boolean;
    },
  ): Promise<void> {
    if (!extra?.skipXssSignal)
      reportXssInRecord(cookie, this.model.columns, data, oldData);

    const runAfterForLoop = [];
    const updatedColIds = [];

    // Handle autoincrement primary key columns for insert operations
    if (isInsertData && !extra?.undo) {
      // Handle primary key
      for (const pkColumn of this.model.primaryKeys) {
        if (pkColumn.ai) {
          const keyName =
            data?.[pkColumn.column_name] !== undefined
              ? pkColumn.column_name
              : pkColumn.title;

          if (data[keyName]) {
            delete data[keyName];
          }
        }
      }
    }

    for (const column of this.model.columns) {
      if (column.uidt === UITypes.Meta && this.isPg) {
        if (!isInsertData)
          runAfterForLoop.push(() => {
            if (!updatedColIds.length) return;

            const metaUpdate = prepareMetaUpdateQuery({
              knex: this.dbDriver,
              colIds: updatedColIds,
              props: {
                modifiedBy: cookie?.user?.id,
                modifiedTime: this.now(),
              },
              metaColumn: column,
            });
            if (metaUpdate) data[column.column_name] = metaUpdate;
          });

        continue;
      }

      if (!ncIsUndefined(data[column.column_name]) && !isInsertData) {
        updatedColIds.push(column.id);
      }

      // Oracle/mssql pin a session datetime format (NLS / CONVERT) that rejects
      // the `+00:00` offset token carried by raw V1/V2 datetime payloads
      // (ORA-01830 / mssql convert error). The insert path normalizes this via
      // handleValidateBulkInsert's `formatDate`, but the update path (this
      // function) otherwise forwards the offset verbatim. Format DateTime
      // offset-less here for the non-V3 update path — V3 goes through
      // parseUserInput below, and inserts (isInsertData) are already normalized
      // upstream, so neither double-formats.
      if (
        !isInsertData &&
        (this.isOracle || this.isMssql) &&
        this.context.api_version !== NcApiVersion.V3 &&
        column.uidt === UITypes.DateTime &&
        !ncIsUndefined(data[column.column_name]) &&
        !ncIsNull(data[column.column_name]) &&
        dayjs(data[column.column_name]).isValid()
      ) {
        data[column.column_name] = this.formatDate(
          data[column.column_name],
          column,
        );
      }

      // Postgres rejects '' for numeric. Only that case is handled here: the
      // Decimal handler casts through Number(), which would cost v1/v2 string
      // values their precision.
      if (
        this.context.api_version !== NcApiVersion.V3 &&
        column.uidt === UITypes.Decimal &&
        (data[column.column_name] === '' ||
          (typeof data[column.column_name] === 'string' &&
            data[column.column_name].trim() === ''))
      ) {
        data[column.column_name] = null;
      }

      // Decimal is not routed through parseUserInput on v1/v2 (see above),
      // so validate the format here without casting: non-numeric text must
      // be rejected like Number/Percent/Currency instead of being stored
      // verbatim in a numeric column. The original string is kept, so
      // precision is preserved. Same pattern as DecimalGeneralHandler.
      // Trusted internal copies (duplication / snapshot / import) set
      // skipPermissionCheck and must keep rows stored before this check.
      if (
        this.context.api_version !== NcApiVersion.V3 &&
        column.uidt === UITypes.Decimal &&
        !extra?.skipPermissionCheck &&
        !ncIsUndefined(data[column.column_name]) &&
        !ncIsNull(data[column.column_name]) &&
        (typeof data[column.column_name] === 'boolean' ||
          (typeof data[column.column_name] === 'string' &&
            !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(
              data[column.column_name].trim(),
            )) ||
          (typeof data[column.column_name] !== 'string' &&
            typeof data[column.column_name] !== 'number'))
      ) {
        NcError.invalidValueForField({
          value: data[column.column_name],
          column: column.title,
          type: column.uidt,
        });
      }

      // SQLite stores any text, so a DateTime string dayjs cannot read would
      // read back as "Invalid Date". Refuse it instead of guessing the day from
      // the field's date_format. Other databases read or refuse it themselves.
      if (
        this.isSqlite &&
        this.context.api_version !== NcApiVersion.V3 &&
        column.uidt === UITypes.DateTime &&
        !extra?.skipPermissionCheck &&
        typeof data[column.column_name] === 'string' &&
        data[column.column_name] !== '' &&
        !dayjs(data[column.column_name]).isValid()
      ) {
        NcError.get(this.context).invalidValueForField({
          value: data[column.column_name],
          column: column.title,
          type: column.uidt,
        });
      }

      if (
        !ncIsUndefined(data[column.column_name]) &&
        !ncIsNull(data[column.column_name]) &&
        // Trusted copies keep stored URLs, Duration seconds (h:mm reads "90"
        // as minutes) and ratings stored before the range check.
        !(
          [UITypes.URL, UITypes.Duration, UITypes.Rating].includes(
            column.uidt as UITypes,
          ) && extra?.skipPermissionCheck
        ) &&
        (this.context.api_version === NcApiVersion.V3 ||
          // partially open the parseUserInput to several UITypes
          [
            UITypes.LongText,
            UITypes.SingleLineText,
            UITypes.PhoneNumber,
            UITypes.Email,
            // Refuses javascript:/data:/vbscript: URLs.
            UITypes.URL,
            UITypes.JSON,
            UITypes.Currency,
            UITypes.Checkbox,
            // Number-like types: the handler rejects fractions, out-of-range
            // years and malformed durations with a named column.
            UITypes.Number,
            UITypes.Percent,
            // Rejects a rating outside 0..max.
            UITypes.Rating,
            UITypes.Year,
            UITypes.Duration,
            UITypes.Date,
          ].includes(column.uidt as UITypes) ||
          // Oracle/mssql pin a session time format that rejects the `+00:00`
          // offset carried by raw V1/V2 Time payloads (ORA-01830 / mssql
          // convert error). Unlike DateTime (normalized via formatDate above),
          // Time has no offset-stripping on this update path — route it through
          // parseUserInput so the dialect's getTimeFormat() drops the offset.
          ((this.isOracle || this.isMssql) && column.uidt === UITypes.Time))
      ) {
        data[column.column_name] = (
          await FieldHandler.fromBaseModel(this).parseUserInput({
            value: data[column.column_name],
            column,
            oldData,
            row: data,
            options: {
              context: this.context,
              logger: logger,
              // Trusted copies carry stored values, including ones past the write limit.
              skipLengthLimit: extra?.skipPermissionCheck,
            },
          })
        ).value;
      }
      if (
        ![
          UITypes.Attachment,
          UITypes.JSON,
          UITypes.User,
          UITypes.CreatedTime,
          UITypes.LastModifiedTime,
          UITypes.CreatedBy,
          UITypes.LastModifiedBy,
          UITypes.LongText,
          UITypes.MultiSelect,
          UITypes.Order,
        ].includes(column.uidt) ||
        (column.uidt === UITypes.LongText &&
          column.meta?.[LongTextAiMetaProp] !== true)
      )
        continue;

      const keepTimestamp =
        isInsertData &&
        extra?.keepSystemTimestamps &&
        column.system &&
        isCreatedOrLastModifiedTimeCol(column) &&
        !ncIsUndefined(data[column.column_name]) &&
        !ncIsNull(data[column.column_name]) &&
        dayjs(data[column.column_name]).isValid();

      if (keepTimestamp) {
        // Same write as a DateTime: pg/mysql store these in the db timezone.
        data[column.column_name] = this.formatDate(
          dayjs(data[column.column_name]).toISOString(),
          column,
        );
      } else if (
        isInsertData &&
        extra?.keepSystemUsers &&
        column.system &&
        isCreatedOrLastModifiedByCol(column) &&
        !ncIsUndefined(data[column.column_name])
      ) {
        // Already a user id of this instance, or null: written as is.
      } else if (column.system) {
        if (isInsertData) {
          if (column.uidt === UITypes.CreatedTime) {
            data[column.column_name] = this.now();
          } else if (column.uidt === UITypes.CreatedBy) {
            data[column.column_name] = cookie?.user?.id;
          } else if (column.uidt === UITypes.Order && !extra?.undo) {
            const presetOrder = data[column.column_name];
            const respectPreset =
              extra?.allowSystemColumn &&
              presetOrder != null &&
              presetOrder !== '';
            if (!respectPreset) {
              if (extra?.before) {
                data[column.column_name] = (
                  await this.getUniqueOrdersBeforeItem(extra?.before, 1)
                )[0].toString();
              } else {
                data[column.column_name] = (
                  extra?.ncOrder ?? (await this.getHighestOrderInTable())
                ).toString();
              }
            }
          }
        }
        if (column.uidt === UITypes.LastModifiedTime) {
          data[column.column_name] = isInsertData ? null : this.now();
        } else if (column.uidt === UITypes.LastModifiedBy) {
          data[column.column_name] = isInsertData ? null : cookie?.user?.id;
        }
      }
      if (
        column.uidt === UITypes.Attachment &&
        this.context.api_version === NcApiVersion.V3
      ) {
        if (column.column_name in data) {
          if (Array.isArray(data[column.column_name])) {
            for (const attachment of data[column.column_name]) {
              // a temp_ id without `uploading` status is an own-storage file
              if (!attachment?.id?.startsWith?.('temp_') || attachment.status) {
                continue;
              }
              attachment.id = await this.insertAttachmentFileReference(
                column,
                attachment,
                cookie?.user?.id,
                extra?.skipAttachmentOwnershipCheck,
              );
            }
          }
          if (
            data &&
            data[column.column_name] &&
            typeof data[column.column_name] === 'object'
          ) {
            data[column.column_name] = JSON.stringify(data[column.column_name]);
          }
        }
      } else if (
        column.uidt === UITypes.Attachment &&
        this.context.api_version !== NcApiVersion.V3
      ) {
        if (column.column_name in data) {
          if (data && data[column.column_name]) {
            try {
              if (typeof data[column.column_name] === 'string') {
                data[column.column_name] = JSON.parse(data[column.column_name]);
              }

              if (
                data[column.column_name] &&
                !Array.isArray(data[column.column_name])
              ) {
                NcError.get(this.context).invalidAttachmentJson(
                  data[column.column_name],
                );
              }
            } catch (e) {
              NcError.get(this.context).invalidAttachmentJson(
                data[column.column_name],
              );
            }

            // Confirm that all urls are valid urls
            for (const attachment of data[column.column_name] || []) {
              if (!('url' in attachment) && !('path' in attachment)) {
                NcError.get(this.context).unprocessableEntity(
                  'Attachment object must contain either url or path',
                );
              }

              if (attachment.url) {
                if (attachment.url.startsWith('data:')) {
                  NcError.get(this.context).unprocessableEntity(
                    `Attachment urls do not support data urls`,
                  );
                }

                if (attachment.url.length > 8 * 1024) {
                  NcError.get(this.context).unprocessableEntity(
                    `Attachment url '${attachment.url}' is too long`,
                  );
                }
              }
            }
          }

          if (oldData && oldData[column.title]) {
            try {
              if (typeof oldData[column.title] === 'string') {
                oldData[column.title] = JSON.parse(oldData[column.title]);
              }
            } catch (e) {}
          }

          const regenerateIds = [];
          const oldAttachmentMap = new Map<
            string,
            { url?: string; path?: string; status?: string; error?: string }
          >(
            !isInsertData &&
            oldData &&
            oldData[column.title] &&
            Array.isArray(oldData[column.title])
              ? oldData[column.title]
                  .filter((att) => att.id)
                  .map((att) => [att.id, att])
              : [],
          );

          if (!isInsertData) {
            const newAttachmentMap = new Map<
              string,
              { url?: string; path?: string }
            >(
              data[column.column_name] &&
              Array.isArray(data[column.column_name])
                ? data[column.column_name]
                    .filter((att) => att.id)
                    .map((att) => [att.id, att])
                : [],
            );

            const deleteIds = [];

            for (const [oldId, oldAttachment] of oldAttachmentMap) {
              if (!newAttachmentMap.has(oldId)) {
                deleteIds.push(oldId);
              } else if (
                (oldAttachment.url &&
                  oldAttachment.url !== newAttachmentMap.get(oldId).url) ||
                (oldAttachment.path &&
                  oldAttachment.path !== newAttachmentMap.get(oldId).path)
              ) {
                deleteIds.push(oldId);
                regenerateIds.push(oldId);
              }
            }

            if (deleteIds.length) {
              await FileReference.delete(this.context, deleteIds);
            }

            for (const [newId, newAttachment] of newAttachmentMap) {
              if (!oldAttachmentMap.has(newId)) {
                regenerateIds.push(newId);
              } else if (
                (newAttachment.url &&
                  newAttachment.url !== oldAttachmentMap.get(newId).url) ||
                (newAttachment.path &&
                  newAttachment.path !== oldAttachmentMap.get(newId).path)
              ) {
                regenerateIds.push(newId);
              }
            }
          }

          const sanitizedAttachments = [];
          if (Array.isArray(data[column.column_name])) {
            for (const attachment of data[column.column_name]) {
              if (!('url' in attachment) && !('path' in attachment)) {
                NcError.get(this.context).unprocessableEntity(
                  'Attachment object must contain either url or path',
                );
              }
              const sanitizedAttachment = extractProps(attachment, [
                'id',
                'url',
                'path',
                'title',
                'mimetype',
                'size',
                'icon',
                'width',
                'height',
              ]);

              if (
                isInsertData ||
                !sanitizedAttachment.id ||
                regenerateIds.includes(sanitizedAttachment.id)
              ) {
                sanitizedAttachment.id =
                  await this.insertAttachmentFileReference(
                    column,
                    sanitizedAttachment,
                    cookie?.user?.id,
                    extra?.skipAttachmentOwnershipCheck,
                  );
              } else if (
                oldAttachmentMap.get(sanitizedAttachment.id)?.status ===
                'failed'
              ) {
                // a failed url download keeps its marker, taken from the
                // stored item so a client can't set it
                const { status, error } = oldAttachmentMap.get(
                  sanitizedAttachment.id,
                );
                Object.assign(sanitizedAttachment, { status, error });
              }

              sanitizedAttachments.push(sanitizedAttachment);
            }
          }

          data[column.column_name] = sanitizedAttachments.length
            ? JSON.stringify(sanitizedAttachments)
            : null;
        }
      } else if (
        [UITypes.User, UITypes.CreatedBy, UITypes.LastModifiedBy].includes(
          column.uidt,
        )
      ) {
        // Resolve @me default only when the field is omitted; an explicit null clears it
        if (
          isInsertData &&
          column.uidt === UITypes.User &&
          data[column.column_name] === undefined &&
          column.cdf &&
          typeof column.cdf === 'string' &&
          column.cdf.includes(CURRENT_USER_TOKEN) &&
          cookie?.user?.id
        ) {
          data[column.column_name] = resolveCurrentUserToken(
            column.cdf,
            cookie.user.id,
          );
        }

        if (this.skipSystemActorMembershipValidation(column)) {
          // System-set actor id (created_by / last_modified_by) — not user
          // input, so accept it as-is and skip base-membership validation.
        } else if (!ncIsNullOrUndefined(data[column.column_name])) {
          const userIds = [];

          // Copy paths carry values across: keep any user that exists on this instance.
          const skipMembershipValidation = !!extra?.skipPermissionCheck;

          // Removed members are not in baseUsers: keep one already in this cell, or any a paste opts in for.
          // Undo/redo replays reuse the undo request, which carries no flag.
          const allowFormerMembers =
            cookie?.query?.allowFormerMembers === 'true' || isReplay();
          const storedIds = storedUserIds(oldData?.[column.title]);
          const formerMemberId = async (idOrEmail: string) => {
            if (!allowFormerMembers && !storedIds.size) return null;
            const id = idOrEmail.includes('@')
              ? (await User.getByEmail(idOrEmail))?.id
              : idOrEmail;
            if (!id || (!allowFormerMembers && !storedIds.has(id))) return null;
            return (await this.filterFormerMemberIds([id])).has(id) ? id : null;
          };

          if (
            typeof data[column.column_name] === 'string' &&
            /^\s*[{[]/.test(data[column.column_name])
          ) {
            try {
              data[column.column_name] = JSON.parse(data[column.column_name]);
            } catch (e) {}
          }

          const baseUsers = await BaseUser.getUsersList(this.context, {
            base_id: this.model.base_id,
            // deleted user may still exists on some fields
            // it's still valid as a historical record
            include_ws_deleted: true,
            include_internal_user: true,
            include_team_users: true,
            include_agents: true,
          });

          if (typeof data[column.column_name] === 'object') {
            const users: { id?: string; email?: string }[] = Array.isArray(
              data[column.column_name],
            )
              ? data[column.column_name]
              : [data[column.column_name]];
            for (const userObj of users) {
              const user = extractProps(userObj, ['id', 'email']);
              try {
                if ('id' in user) {
                  const u = baseUsers.find((u) => u.id === user.id);
                  if (!u) {
                    if (skipMembershipValidation) {
                      // keep the id only if the user exists on this instance
                      if ((await User.get(user.id))?.id) userIds.push(user.id);
                      continue;
                    }
                    const formerId = await formerMemberId(user.id);
                    if (formerId) {
                      userIds.push(formerId);
                      continue;
                    }
                    NcError.get(this.context).unprocessableEntity(
                      `User with id '${user.id}' is not part of this workspace`,
                    );
                  }
                  userIds.push(u.id);
                } else if ('email' in user) {
                  // skip null input
                  if (!user.email) continue;
                  // trim extra spaces
                  user.email = user.email.trim();
                  // skip empty input
                  if (user.email.length === 0) continue;
                  const u = baseUsers.find((u) => u.email === user.email);
                  if (!u) {
                    if (skipMembershipValidation) {
                      // resolve the user globally so the reference survives the
                      // copy; drop it only if no such user exists at all
                      const globalUser = await User.getByEmail(user.email);
                      if (globalUser?.id) userIds.push(globalUser.id);
                      continue;
                    }
                    const formerId = await formerMemberId(user.email);
                    if (formerId) {
                      userIds.push(formerId);
                      continue;
                    }
                    NcError.get(this.context).unprocessableEntity(
                      `User with email '${user.email}' is not part of this workspace`,
                    );
                  }
                  userIds.push(u.id);
                } else {
                  NcError.get(this.context).unprocessableEntity(
                    'Invalid user object',
                  );
                }
              } catch (e) {
                NcError.get(this.context).unprocessableEntity(e.message);
              }
            }
          } else if (typeof data[column.column_name] === 'string') {
            const users = data[column.column_name]
              .split(',')
              .map((u) => u.trim());
            for (const user of users) {
              try {
                if (user.length === 0) continue;
                if (user.includes('@')) {
                  const u = baseUsers.find((u) => u.email === user);
                  if (!u) {
                    if (skipMembershipValidation) {
                      // resolve the user globally so the reference survives the
                      // copy; drop it only if no such user exists at all
                      const globalUser = await User.getByEmail(user);
                      if (globalUser?.id) userIds.push(globalUser.id);
                      continue;
                    }
                    const formerId = await formerMemberId(user);
                    if (formerId) {
                      userIds.push(formerId);
                      continue;
                    }
                    NcError.get(this.context).unprocessableEntity(
                      `User with email '${user}' is not part of this workspace`,
                    );
                  }
                  userIds.push(u.id);
                } else {
                  const u = baseUsers.find((u) => u.id === user);
                  if (!u) {
                    if (skipMembershipValidation) {
                      // keep the id only if the user exists on this instance
                      if ((await User.get(user))?.id) userIds.push(user);
                      continue;
                    }
                    const formerId = await formerMemberId(user);
                    if (formerId) {
                      userIds.push(formerId);
                      continue;
                    }
                    NcError.get(this.context).unprocessableEntity(
                      `User with id '${user}' is not part of this workspace`,
                    );
                  }
                  userIds.push(u.id);
                }
              } catch (e) {
                NcError.get(this.context).unprocessableEntity(e.message);
              }
            }
          } else {
            logger.error(
              `${data[column.column_name]} is not a valid user input`,
            );
            NcError.get(this.context).unprocessableEntity(
              'Invalid user object',
            );
          }

          if (userIds.length === 0) {
            data[column.column_name] = null;
          } else {
            const userSet = new Set(userIds);

            if (userSet.size !== userIds.length) {
              NcError.get(this.context).unprocessableEntity(
                'Duplicate users not allowed for user field',
              );
            }

            if (column.meta?.is_multi) {
              data[column.column_name] = userIds.join(',');
            } else {
              if (userIds.length > 1) {
                NcError.get(this.context).unprocessableEntity(
                  `Multiple users not allowed for '${column.title}'`,
                );
              } else {
                data[column.column_name] = userIds[0];
              }
            }
          }
        }
      } else if (UITypes.JSON === column.uidt) {
        if (
          data[column.column_name] &&
          typeof data[column.column_name] !== 'string'
        ) {
          data[column.column_name] = JSON.stringify(data[column.column_name]);
        }
      } else if (UITypes.MultiSelect === column.uidt) {
        const value = data[column.column_name];
        if (value !== undefined && value !== null && value !== '') {
          // normalize to array (option titles cannot contain commas — validated on option create)
          let vals = Array.isArray(value) ? value : `${value}`.split(',');

          // when the column is alphabetized, persist selected values in alphabetical order
          if (column.meta?.isAlphabetized === true) {
            vals = [...vals].sort((a, b) =>
              `${a ?? ''}`.localeCompare(`${b ?? ''}`),
            );
          }

          data[column.column_name] = vals.join(',');
        }
      } else if (isAIPromptCol(column) && !extra?.raw) {
        if (data[column.column_name]) {
          // value can be stringified object or string
          let value = parseHelper(data[column.column_name]);

          /**
           * IsAiEdited is used to fix edited by ai issue in expanded form as cookie?.system will be undefined in that case
           */
          let isAiEdited = false;

          if (typeof value === 'object') {
            isAiEdited = value.isAiEdited;
            delete value.isAiEdited;

            value = value.value?.toString() ?? '';
          } else {
            value = value?.toString() ?? '';
          }

          const obj: {
            value?: string;
            lastModifiedBy?: string;
            lastModifiedTime?: string;
            isStale?: string;
          } = {};

          if (cookie?.system === true || isAiEdited) {
            Object.assign(obj, {
              value,
              lastModifiedBy: null,
              lastModifiedTime: null,
              isStale: false,
            });
          } else {
            const oldObj = oldData?.[column.title];
            const isStale = oldObj ? oldObj.isStale : false;

            const isModified = oldObj?.value !== value;

            Object.assign(obj, {
              value,
              lastModifiedBy: isModified
                ? cookie?.user?.id
                : oldObj?.lastModifiedBy,
              lastModifiedTime: isModified
                ? this.now()
                : oldObj?.lastModifiedTime,
              isStale: isModified ? false : isStale,
            });
          }

          data[column.column_name] = JSON.stringify(obj);
        }
      }
    }

    if (runAfterForLoop.length) {
      for (const fn of runAfterForLoop) {
        await fn();
      }
    }
  }

  public now() {
    // T-SQL `datetime`/`datetime2` reject the `+00:00` offset suffix that
    // dayjs's `Z` token produces; mysql also stores in local-zone wall
    // clock so it drops the offset. Oracle DATE/TIMESTAMP implicitly
    // convert strings via the session NLS_DATE_FORMAT/NLS_TIMESTAMP_FORMAT
    // (pinned to the offset-less shape at connection time) — so it shares
    // the offset-less form too; selectObject re-attaches `+00:00` on read.
    // pg/sqlite preserve the offset to disambiguate stored TZ.
    const fmt =
      this.isMySQL || this.isMssql || this.isOracle
        ? 'YYYY-MM-DD HH:mm:ss'
        : this.isPg || this.isSqlite
        ? 'YYYY-MM-DD HH:mm:ss.SSSZ'
        : 'YYYY-MM-DD HH:mm:ssZ';
    return dayjs().utc().format(fmt);
  }

  async getCustomConditionsAndApply(params: {
    view?: View;
    column: Column<any>;
    qb?;
    filters?;
    args;
    rowId;
    columns?: Column[];
  }): Promise<any> {
    const { filters, qb, view } = params;
    await conditionV2(
      this,
      [
        ...(view
          ? [
              new Filter({
                children:
                  (await Filter.rootFilterList(this.context, {
                    viewId: view.id,
                  })) || [],
                is_group: true,
              }),
            ]
          : []),
        new Filter({
          children: filters,
          is_group: true,
          logical_op: 'and',
        }),
      ],
      qb,
    );
  }

  async getSource() {
    // return this.source if defined or fetch and return
    return (
      this.source ||
      (this.source = await Source.get(this.context, this.model.source_id))
    );
  }

  protected async clearFileReferences(args: {
    oldData?: Record<string, any>[] | Record<string, any>;
    columns?: Column[];
  }) {
    const { oldData: _oldData, columns } = args;
    const oldData = Array.isArray(_oldData) ? _oldData : [_oldData];

    const modelColumns = columns || (await this.model.getColumns());

    const attachmentColumns = modelColumns.filter(
      (c) => c.uidt === UITypes.Attachment,
    );

    if (attachmentColumns.length === 0) return;

    for (const column of attachmentColumns) {
      const oldAttachments = [];

      if (oldData) {
        for (const row of oldData) {
          let attachmentRecord = row[column.title];
          if (attachmentRecord) {
            try {
              if (typeof attachmentRecord === 'string') {
                attachmentRecord = JSON.parse(row[column.title]);
              }
              for (const attachment of attachmentRecord) {
                oldAttachments.push(attachment);
              }
            } catch (e) {
              logger.error(e);
            }
          }
        }
      }

      if (oldAttachments.length === 0) continue;

      await FileReference.delete(
        this.context,
        oldAttachments.filter((at) => at.id).map((at) => at.id),
      );
    }
  }

  protected async softDeleteFileReferences(args: {
    oldData?: Record<string, any>[] | Record<string, any>;
    columns?: Column[];
  }) {
    const { oldData: _oldData, columns } = args;
    const oldData = Array.isArray(_oldData) ? _oldData : [_oldData];

    const modelColumns = columns || (await this.model.getColumns());

    const attachmentColumns = modelColumns.filter(
      (c) => c.uidt === UITypes.Attachment,
    );

    if (attachmentColumns.length === 0) return;

    for (const column of attachmentColumns) {
      const oldAttachments = [];

      if (oldData) {
        for (const row of oldData) {
          let attachmentRecord = row[column.title];
          if (attachmentRecord) {
            try {
              if (typeof attachmentRecord === 'string') {
                attachmentRecord = JSON.parse(row[column.title]);
              }
              for (const attachment of attachmentRecord) {
                oldAttachments.push(attachment);
              }
            } catch (e) {
              logger.error(e);
            }
          }
        }
      }

      if (oldAttachments.length === 0) continue;

      await FileReference.softDelete(
        this.context,
        oldAttachments.filter((at) => at.id).map((at) => at.id),
      );
    }
  }

  // CE has no realtime clients, so there is nothing to read or send. EE reads and broadcasts the rows.
  protected async broadcastLinkUpdateAwaited(
    _ids: Array<string>,
    _linkColumnIds: string[] = [],
  ) {}

  /**
   * `linkColumnIds`: the link columns that changed (other tables' ids are ignored);
   * empty = any link. Inside `batchLinkBroadcasts` the call is deferred and merged.
   */
  public async broadcastLinkUpdates(
    ids: Array<string>,
    linkColumnIds: string[] = [],
  ) {
    await this.trackSearchIndexIds(ids);
    if (collectLinkBroadcast(this, ids, linkColumnIds)) return;
    this.broadcastLinkUpdateAwaited(ids, linkColumnIds).catch((e) => {
      logger.error(e);
    });
  }

  // A link can outlive its relation row or the tables it points at.
  protected async getLinkOptionsForDelete(
    column: Column,
    caller: string,
  ): Promise<LinkToAnotherRecordColumn | null> {
    const colOptions = await column.getColOptions<LinkToAnotherRecordColumn>();
    const missing = !colOptions
      ? 'relation options'
      : !(await colOptions.getRelatedTable())
      ? `related table ${colOptions.fk_related_model_id}`
      : isMMOrMMLike(column) && !(await colOptions.getMMModel())
      ? `junction table ${colOptions.fk_mm_model_id}`
      : null;
    if (!missing) return colOptions;

    this.logger.warn(
      `${caller}: skipping link cleanup for column ${column.id} on table ${this.model.id} — missing ${missing} (orphaned link)`,
    );
    return null;
  }

  /**
   * After soft-deleting or hard-deleting records, update LMT and broadcast
   * for linked records (HM children, MM targets) so their UI reflects the
   * change in visible links.
   */
  /**
   * After deleting (soft or hard) or restoring records, update LMT and
   * broadcast on linked records so their UI reflects the link change.
   *
   * Relation type routing:
   *   'bt'  → V1 BT only. Deleted record is child → update parent.
   *   'oo'  → V1 OO only. Two sub-cases based on column.meta.bt:
   *           - meta.bt=true  (BT-side): deleted record is child → update parent
   *           - meta.bt=false (HM-side): deleted record is parent → update child
   *   'hm'  → V1 HM only. Deleted record is parent → update children.
   *   'mm'  → V1 MM + ALL V2 (mm/om/mo/oo/bt). Junction-based → update linked via junction.
   */
  /**
   * Collect linked record IDs without writing anything.
   * Used by hard-delete paths to gather IDs BEFORE the transaction,
   * then notify AFTER transaction commits.
   */
  protected async collectLinkedRecordNotifications(
    deletedIds: any[],
  ): Promise<{ baseModel: any; model: any; ids: string[]; colId: string }[]> {
    const result: {
      baseModel: any;
      model: any;
      ids: string[];
      colId: string;
    }[] = [];
    if (!deletedIds.length) return result;

    const columns = await this.model.getColumns();

    for (const column of columns) {
      if (!isLinksOrLTAR(column)) continue;

      const colOptions = await this.getLinkOptionsForDelete(
        column,
        'collectLinkedRecordNotifications',
      );
      if (!colOptions) continue;

      try {
        const { mmContext, parentContext, childContext } =
          await colOptions.getParentChildContext();

        const relationType = isMMOrMMLike(column) ? 'mm' : colOptions.type;

        if (
          relationType === 'bt' ||
          (relationType === 'oo' && column.meta?.bt)
        ) {
          const childColumn = await colOptions.getChildColumn();
          const parentColumn = await colOptions.getParentColumn();
          const parentTable = await parentColumn.getModel();
          await parentTable.getColumns();
          const parentBaseModel = await Model.getBaseModelSQL(parentContext, {
            model: parentTable,
            dbDriver: this.dbDriver,
          });
          const inverseLinkCol = await extractCorrespondingLinkColumn(
            this.context,
            {
              ltarColumn: column,
              referencedTable: parentTable,
              referencedTableColumns: parentTable.columns,
            },
          );

          const fkRows = await this.execAndParse(
            this.dbDriver(this.tnPath)
              .select(childColumn.column_name)
              .whereIn(this.model.primaryKey.column_name, deletedIds)
              .whereNotNull(childColumn.column_name),
            null,
            { raw: true },
          );
          const parentIds = [
            ...new Set(fkRows.map((r) => r[childColumn.column_name])),
          ] as string[];
          if (parentIds.length) {
            result.push({
              baseModel: parentBaseModel,
              model: parentTable,
              ids: parentIds as string[],
              colId: inverseLinkCol?.id,
            });
          }
        } else if (
          relationType === 'hm' ||
          (relationType === 'oo' && !column.meta?.bt)
        ) {
          const childColumn = await colOptions.getChildColumn();
          const childTable = await childColumn.getModel();

          // Skip junction tables (system HM columns from MM point here)
          if (childTable.mm) continue;

          await childTable.getColumns();

          // PK-less child tables (PG-imported junctions, etc.) can't be
          // addressed by row id; skip rather than throwing into the catch.
          if (!childTable.primaryKey) continue;

          const childBaseModel = await Model.getBaseModelSQL(childContext, {
            model: childTable,
            dbDriver: this.dbDriver,
          });
          const inverseLinkCol = await extractCorrespondingLinkColumn(
            this.context,
            {
              ltarColumn: column,
              referencedTable: childTable,
              referencedTableColumns: childTable.columns,
            },
          );

          const linkedRows = await this.execAndParse(
            this.dbDriver(childBaseModel.getTnPath(childTable))
              .select(childTable.primaryKey.column_name)
              .whereIn(childColumn.column_name, deletedIds),
            null,
            { raw: true },
          );
          const linkedIds = linkedRows.map(
            (r) => r[childTable.primaryKey.column_name],
          );
          if (linkedIds.length) {
            result.push({
              baseModel: childBaseModel,
              model: childTable,
              ids: linkedIds,
              colId: inverseLinkCol?.id,
            });
          }
        } else if (relationType === 'mm') {
          const vChildCol = await colOptions.getMMChildColumn();
          const vParentCol = await colOptions.getMMParentColumn();
          const vTable = await colOptions.getMMModel();
          const parentTable = await (
            await colOptions.getParentColumn()
          ).getModel();
          await parentTable.getColumns();
          const assocBaseModel = await Model.getBaseModelSQL(mmContext, {
            model: vTable,
            dbDriver: this.dbDriver,
          });
          const parentBaseModel = await Model.getBaseModelSQL(parentContext, {
            model: parentTable,
            dbDriver: this.dbDriver,
          });
          const inverseLinkCol = await extractCorrespondingLinkColumn(
            this.context,
            {
              ltarColumn: column,
              referencedTable: parentTable,
              referencedTableColumns: parentTable.columns,
            },
          );

          const linkedRows = await this.execAndParse(
            this.dbDriver(assocBaseModel.getTnPath(vTable))
              .select(vParentCol.column_name)
              .whereIn(vChildCol.column_name, deletedIds),
            null,
            { raw: true },
          );
          const linkedIds = linkedRows.map((r) => r[vParentCol.column_name]);
          if (linkedIds.length) {
            result.push({
              baseModel: parentBaseModel,
              model: parentTable,
              ids: linkedIds,
              colId: inverseLinkCol?.id,
            });
          }
        }
      } catch (e) {
        logger.error(e?.message, e?.stack);
      }
    }

    return result;
  }

  public async updateLinkedRecordsOnDelete(deletedIds: any[], cookie?: any) {
    if (!deletedIds.length) return;

    const columns = await this.model.getColumns();
    const deletedSet = new Set(deletedIds.map((id) => String(id)));
    const filterSelfOverlap = <T>(ids: T[], otherModelId: string): T[] =>
      otherModelId === this.model.id
        ? ids.filter((id) => !deletedSet.has(String(id)))
        : ids;

    for (const column of columns) {
      if (!isLinksOrLTAR(column)) continue;

      const colOptions = await this.getLinkOptionsForDelete(
        column,
        'updateLinkedRecordsOnDelete',
      );
      if (!colOptions) continue;

      try {
        const { mmContext, parentContext, childContext } =
          await colOptions.getParentChildContext();

        const relationType = isMMOrMMLike(column) ? 'mm' : colOptions.type;

        // ── V1 BT / V1 OO BT-side ─────────────────────────────────────────
        // Deleted record is the child (holds FK). Parent loses a visible link.
        // Read FK values from deleted records → find affected parent IDs.
        if (
          relationType === 'bt' ||
          (relationType === 'oo' && column.meta?.bt)
        ) {
          const childColumn = await colOptions.getChildColumn();
          const parentColumn = await colOptions.getParentColumn();
          const parentTable = await parentColumn.getModel();
          await parentTable.getColumns();

          const parentBaseModel = await Model.getBaseModelSQL(parentContext, {
            model: parentTable,
            dbDriver: this.dbDriver,
          });

          // Find the inverse link column on the parent table
          const inverseLinkCol = await extractCorrespondingLinkColumn(
            this.context,
            {
              ltarColumn: column,
              referencedTable: parentTable,
              referencedTableColumns: parentTable.columns,
            },
          );

          // Read FK values from deleted records to find which parents are affected
          const fkRows = await this.execAndParse(
            this.dbDriver(this.tnPath)
              .select(childColumn.column_name)
              .whereIn(this.model.primaryKey.column_name, deletedIds)
              .whereNotNull(childColumn.column_name),
            null,
            { raw: true },
          );
          const parentIds = filterSelfOverlap(
            Array.from(
              new Set(fkRows.map((r) => r[childColumn.column_name])),
            ) as string[],
            parentTable.id,
          );

          if (parentIds.length) {
            await parentBaseModel.updateLastModified({
              model: parentTable,
              rowIds: parentIds,
              cookie,
              updatedColIds: [inverseLinkCol?.id].filter(Boolean),
            });
            await parentBaseModel.broadcastLinkUpdates(
              parentIds as string[],
              linkedRecordColumnIds(
                { model: parentTable, colId: inverseLinkCol?.id },
                this.model.id,
              ),
            );
          }
        }

        // ── V1 HM / V1 OO HM-side ─────────────────────────────────────────
        // Deleted record is the parent. Children hold FK → they lose their parent.
        // Query child table for rows whose FK matches deleted IDs.
        else if (
          relationType === 'hm' ||
          (relationType === 'oo' && !column.meta?.bt)
        ) {
          const childColumn = await colOptions.getChildColumn();
          const childTable = await childColumn.getModel();

          // Skip junction tables — they are internal MM tables, not user-facing.
          // System HM columns from V1 MM point to the junction table as child;
          // broadcasting / LMT updates on them fails (composite PK) and is meaningless.
          if (childTable.mm) continue;

          await childTable.getColumns();

          // PK-less child tables (PG-imported junctions, etc.) can't be
          // addressed by row id; skip the LMT broadcast rather than failing.
          if (!childTable.primaryKey) continue;

          const childBaseModel = await Model.getBaseModelSQL(childContext, {
            model: childTable,
            dbDriver: this.dbDriver,
          });

          const inverseLinkCol = await extractCorrespondingLinkColumn(
            this.context,
            {
              ltarColumn: column,
              referencedTable: childTable,
              referencedTableColumns: childTable.columns,
            },
          );

          const linkedRows = await this.execAndParse(
            this.dbDriver(childBaseModel.getTnPath(childTable))
              .select(childTable.primaryKey.column_name)
              .whereIn(childColumn.column_name, deletedIds),
            null,
            { raw: true },
          );
          const linkedIds = filterSelfOverlap(
            linkedRows.map((r) => r[childTable.primaryKey.column_name]),
            childTable.id,
          );

          if (linkedIds.length) {
            await childBaseModel.updateLastModified({
              model: childTable,
              rowIds: linkedIds,
              cookie,
              updatedColIds: [inverseLinkCol?.id].filter(Boolean),
            });
            await childBaseModel.broadcastLinkUpdates(
              linkedIds,
              linkedRecordColumnIds(
                { model: childTable, colId: inverseLinkCol?.id },
                this.model.id,
              ),
            );
          }
        }

        // ── V1 MM + ALL V2 (mm/om/mo/oo/bt) ───────────────────────────────
        // Junction-table-based. Query junction for linked record IDs.
        else if (relationType === 'mm') {
          const vChildCol = await colOptions.getMMChildColumn();
          const vParentCol = await colOptions.getMMParentColumn();
          const vTable = await colOptions.getMMModel();
          const parentTable = await (
            await colOptions.getParentColumn()
          ).getModel();
          await parentTable.getColumns();

          const assocBaseModel = await Model.getBaseModelSQL(mmContext, {
            model: vTable,
            dbDriver: this.dbDriver,
          });
          const parentBaseModel = await Model.getBaseModelSQL(parentContext, {
            model: parentTable,
            dbDriver: this.dbDriver,
          });

          const inverseLinkCol = await extractCorrespondingLinkColumn(
            this.context,
            {
              ltarColumn: column,
              referencedTable: parentTable,
              referencedTableColumns: parentTable.columns,
            },
          );

          const linkedRows = await this.execAndParse(
            this.dbDriver(assocBaseModel.getTnPath(vTable))
              .select(vParentCol.column_name)
              .whereIn(vChildCol.column_name, deletedIds),
            null,
            { raw: true },
          );
          const linkedIds = filterSelfOverlap(
            linkedRows.map((r) => r[vParentCol.column_name]),
            parentTable.id,
          );

          if (linkedIds.length) {
            await parentBaseModel.updateLastModified({
              model: parentTable,
              rowIds: linkedIds,
              cookie,
              updatedColIds: [inverseLinkCol?.id].filter(Boolean),
            });
            await parentBaseModel.broadcastLinkUpdates(
              linkedIds,
              linkedRecordColumnIds(
                { model: parentTable, colId: inverseLinkCol?.id },
                this.model.id,
              ),
            );
          }
        }
      } catch (e) {
        // Don't fail the delete if linked record updates fail
        logger.error(e?.message, e?.stack);
      }
    }
  }

  async bulkAudit({
    qb,
    data,
    conditions,
    req,
    event,
  }: {
    qb: any;
    data?: Record<string, any>;
    conditions: FilterType[];
    req: NcRequest;
    event: BulkAuditV1OperationTypes;
  }) {
    try {
      let batchStart = 0;
      const batchSize = 1000;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const pkQb = qb
          .clone()
          .clear('select')
          .select(
            rawFromBuilder(
              this.dbDriver,
              this.dbDriver.raw('?? as ??', [
                this.model.primaryKey.column_name,
                this.model.primaryKey.title,
              ]),
            ),
          )
          .limit(batchSize)
          .offset(batchStart)
          .orderBy(this.model.primaryKey.column_name);

        // if bulk update include old data as well
        if (event === AuditV1OperationTypes.DATA_BULK_UPDATE) {
          await this.selectObject({
            qb: pkQb,
            fields: Object.keys(data),
          });
        }

        const ids = await this.execAndParse(pkQb);

        if (!ids?.length) break;

        if (event === AuditV1OperationTypes.DATA_BULK_UPDATE) {
          await this.bulkUpdateAudit({
            rowIds: ids,
            req,
            conditions,
            data,
          });
        } else if (
          event === AuditV1OperationTypes.DATA_BULK_DELETE ||
          event === AuditV1OperationTypes.DATA_BULK_SOFT_DELETE ||
          event === AuditV1OperationTypes.DATA_BULK_PERMANENT_DELETE
        ) {
          await this.bulkDeleteAudit({
            rowIds: ids,
            req,
            conditions,
          });
        }
        batchStart += batchSize;
      }
    } catch (e) {
      logger.error(e.message, e.stack);
    }
  }

  public async bulkUpdateAudit({
    rowIds,
    req,
    conditions,
    data,
  }: {
    rowIds: any[];
    conditions: FilterType[];
    data?: Record<string, any>;
    req: NcRequest;
  }) {
    // disable external source audit in cloud
    if (!(await this.isDataAuditEnabled())) return;

    const auditUpdateObj = [];
    for (const rowId of rowIds) {
      const prevData = typeof rowId === 'object' ? rowId : {};
      const updateDiff = populateUpdatePayloadDiff({
        keepUnderModified: true,
        prev: prevData,
        next: data,
        exclude: extractExcludedColumnNames(this.model.columns),
        excludeNull: false,
        excludeBlanks: false,
        keepNested: true,
      }) as UpdatePayload;

      auditUpdateObj.push(
        await generateAuditV1Payload<DataBulkUpdateAllPayload>(
          AuditV1OperationTypes.DATA_BULK_ALL_UPDATE,
          {
            context: {
              ...this.context,
              source_id: this.model.source_id,
              fk_model_id: this.model.id,
              row_id: this.extractPksValues(rowId, true),
            },
            details: {
              old_data: updateDiff.previous_state,
              data: updateDiff.modifications,
              conditions: conditions,
              column_meta: extractColsMetaForAudit(
                this.model.columns,
                data,
                prevData,
              ),
            },
            req,
          },
        ),
      );
    }
    await Audit.insert(auditUpdateObj);
  }

  protected async bulkDeleteAudit(_: {
    rowIds: any[];
    conditions: FilterType[];
    req: NcRequest;
  }) {
    // placeholder
  }

  async isDataAuditEnabled() {
    return isDataAuditEnabledFn() as boolean;
  }

  getViewId() {
    return this.viewId;
  }

  async statsUpdate(_args: { count: number }) {}

  async checkPermission(_params: {
    entity: PermissionEntity;
    entityId: string | string[];
    permission: PermissionKey;
    user: any;
    req: any;
  }) {}

  /**
   * Returns RLS (Row-Level Security) filter conditions for the current user.
   *
   * Memoized per instance — `Model.getBaseModelSQL` constructs a fresh
   * BaseModelSqlv2 on every call and `this.context` is never reassigned after
   * construction, so one instance is always one user. A single request can hit
   * this a dozen times (list + count + each grouped-list query), and the EE
   * resolution is a team expansion plus per-policy filter loads.
   *
   * Callers get their own Filter instances because conditionV2 mutates the
   * filters it is handed (`comparison_op` / `value` normalization).
   */
  public async getRlsConditions(): Promise<Filter[]> {
    this._rlsConditions ??= this.resolveRlsConditions();
    return cloneFilters(await this._rlsConditions);
  }

  /**
   * CE: no-op, no RLS. EE overrides with policy resolution.
   */
  protected async resolveRlsConditions(): Promise<Filter[]> {
    return [];
  }

  /**
   * Returns a knex where-clause callback that excludes soft-deleted records,
   * or null if the table has no __nc_deleted column or is not a meta (NocoDB-managed) source.
   * Pass `tableAlias` when the query joins a table that may also have __nc_deleted.
   */
  public async getSoftDeleteFilter(
    tableAlias?: string,
  ): Promise<Knex.QueryCallback | null> {
    if (this._softDeleteColumnName === undefined) {
      this._softDeleteColumnName = (async () => {
        const columns = await this.model.getColumns();
        const deletedColumn = columns.find((c) => isDeletedCol(c));
        if (!deletedColumn) return null;

        const source = await this.getSource();
        if (!source.isMeta() || !this.model.isTrashEnabled) return null;
        return deletedColumn.column_name;
      })();
    }

    const columnName = await this._softDeleteColumnName;
    if (!columnName) return null;

    const qualifiedName = tableAlias
      ? `${tableAlias}.${columnName}`
      : columnName;
    const notDeletedSql = boolSqlLiteral(this, false);
    return function () {
      this.whereNull(qualifiedName).orWhereRaw(`?? = ${notDeletedSql}`, [
        qualifiedName,
      ]);
    };
  }
}

export { BaseModelSqlv2 };
