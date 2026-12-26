import {
  isArrayShapeLtar,
  isLinksOrLTAR,
  isVirtualCol,
  NcApiVersion,
  NcErrorType,
  recordsV2ToV3,
  recordV2ToV3,
  RelationTypes,
  UITypes,
} from 'nocodb-sdk';
import { Injectable, Logger } from '@nestjs/common';
import { LTARColsUpdater } from 'src/db/BaseModelSqlv2/ltar-cols-updater';
import type { ModelMeta } from 'nocodb-sdk';
import type { Knex } from 'knex';
import type {
  DataDeleteParams,
  DataInsertParams,
  DataListParams,
  DataListResponse,
  DataReadParams,
  DataRecord,
  DataRecordWithDeleted,
  DataUpdateParams,
  DataUpsertParams,
  DataUpsertRecordResponse,
  NestedDataListParams,
} from '~/services/v3/data-v3.types';
import type { NcContext } from '~/interface/config';
import type { LinkToAnotherRecordColumn } from '~/models';
import type { ReusableParams } from '~/utils';
import type { RecordWriteConditionInput } from '~/db/BaseModelSqlv2/record-write-condition';
import { captureLinkHookRowsForColumn } from '~/db/BaseModelSqlv2/add-remove-links';
import { runIdempotent } from '~/helpers/idempotency';
import {
  runLinkWrite,
  warmLinkWriteMeta,
} from '~/helpers/linkWriteTransaction';
import {
  conflictSummary,
  RecordWriteConflict,
} from '~/db/BaseModelSqlv2/record-write-condition';
import { dataWrapper } from '~/helpers/dbHelpers';
import {
  getLtarDisplayValueContext,
  resolveLtarDisplayValuesToPks,
} from '~/helpers/ltarDisplayValueResolver';
import { NcError, UniqueConstraintViolationError } from '~/helpers/catchError';
import { markErrorSentinels } from '~/helpers/errorSentinel';
import { Column, Filter, Model, Source } from '~/models';
import { FieldHandler } from '~/db/field-handler';
import { parseFilterArrJson } from '~/helpers/filterArrJsonHelper';
import {
  PagedResponseImpl,
  PagedResponseV3Impl,
} from '~/helpers/PagedResponse';
import { DataTableService } from '~/services/data-table.service';
import { BaseModelSqlv2 } from '~/db/BaseModelSqlv2';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import {
  MAX_NESTING_DEPTH,
  QUERY_STRING_FIELD_ID_ON_RESULT,
  QUERY_STRING_LINKS_AS_LTAR,
  V3_DATA_PAYLOAD_LIMIT,
} from '~/constants';
import { reuseOrSave } from '~/utils';
import { Profiler } from '~/helpers/profiler';

interface ModelInfo {
  model: Model;
  primaryKey: Column;
  primaryKeys: Column[];
  columns: Column[];
}

interface RelatedModelInfo {
  model: Model;
  primaryKey: Column;
  primaryKeys: Column[];
}

export const UPSERT_MAX_MERGE_FIELDS = 3;
const UPSERT_DISALLOWED_UITYPES = new Set([
  UITypes.ID,
  UITypes.Attachment,
  UITypes.LinkToAnotherRecord,
  UITypes.Lookup,
  UITypes.Rollup,
  UITypes.Formula,
  UITypes.Links,
  UITypes.CreatedTime,
  UITypes.LastModifiedTime,
  UITypes.CreatedBy,
  UITypes.LastModifiedBy,
  UITypes.AutoNumber,
  UITypes.Barcode,
  UITypes.QrCode,
  UITypes.Button,
]);

/**
 * A page past the end is an empty page, not an error; its `prev` points at
 * the last page with records. Every other error is rethrown.
 */
function pastEndPage(e: unknown): PagedResponseImpl<Record<string, any>> {
  const err = e as {
    error?: string;
    details?: { offset?: number; limit?: number; totalRows?: number };
  };
  if (
    err?.error !== NcErrorType.ERR_INVALID_OFFSET_VALUE ||
    err.details?.totalRows === undefined
  ) {
    throw e;
  }
  const { limit, offset, totalRows } = err.details;
  return new PagedResponseImpl([], {
    count: totalRows,
    limit,
    // On a page boundary, so `prev` gets a page number for any offset.
    offset: Math.ceil(offset / limit) * limit,
    allowPastEnd: true,
  });
}

/**
 * Read-back `fields` for a caller that keeps only `returnFields`: excluded
 * link fields are then neither read nor resolved. The key is kept to match
 * rows back to ids.
 */
function readBackFields(
  primaryKeys: Column[],
  returnFields: string[] | undefined,
): { fields?: string[] } {
  if (!returnFields) return {};
  return {
    fields: [
      ...new Set([...primaryKeys.map((pk) => pk.title), ...returnFields]),
    ],
  };
}

@Injectable()
export class DataV3Service {
  constructor(protected dataTableService: DataTableService) {}
  logger = new Logger(DataV3Service.name);
  /**
   * Get model information including primary key and columns
   */
  private async getModelInfo(
    context: NcContext,
    modelId: string,
    user?: any,
  ): Promise<ModelInfo> {
    const { model } = await this.dataTableService.getModelAndView(context, {
      modelId,
      user,
    });
    const columns = await model.getColumns();
    const primaryKey = model.primaryKey;
    const primaryKeys = model.primaryKeys;

    return {
      model,
      primaryKey,
      primaryKeys,
      columns,
    };
  }

  /**
   * Get related model information for LTAR columns
   */
  private async getRelatedModelInfo(
    _context: NcContext,
    column: Column,
  ): Promise<RelatedModelInfo | null> {
    const colOptions = column.colOptions as LinkToAnotherRecordColumn;

    // A link column can outlive its nc_col_relations row; skip it rather than
    // failing every read of the table.
    if (!colOptions) {
      this.logger.warn(`Relation metadata missing for column ${column.id}`);
      return null;
    }

    const relatedModel = await colOptions.getRelatedTable();

    if (!relatedModel) {
      this.logger.warn(
        `Related model not found for column ${column.id} (fk_related_model_id: ${colOptions.fk_related_model_id})`,
      );
      return null;
    }

    await relatedModel.getColumns();
    const relatedPrimaryKey = relatedModel.primaryKey;
    const primaryKeys = relatedModel.primaryKeys;

    return { model: relatedModel, primaryKey: relatedPrimaryKey, primaryKeys };
  }

  /**
   * Extract requested fields from query parameters
   */
  private getRequestedFields(query: any): string[] | undefined {
    const fields = query?.fields || query?.f;
    if (!fields) return undefined;

    if (Array.isArray(fields)) {
      return fields;
    }

    if (typeof fields === 'string') {
      return fields.split(',').map((f) => f.trim());
    }

    return undefined;
  }

  /**
   * Pre-resolve related model info for LTAR/Links/Lookup/Rollup columns
   * into a modelMap (modelId → ModelMeta) and columnModelMap (columnId → modelId).
   * Recurses up to MAX_NESTING_DEPTH for nested LTAR columns.
   */
  private async buildModelMaps(
    context: NcContext,
    columns: Column[],
    depth: number,
    reuse: ReusableParams,
    linksAsLtar: boolean,
    // model id -> shallowest depth its columns have been walked at. Shared across the
    // whole recursion so a model first reached near the depth cap, where there was no
    // budget left to walk it, is walked again when a shorter path reaches it.
    expandedAt: Map<string, number> = new Map(),
    // The rows being transformed at this level. When given, only link fields the rows
    // carry are resolved, and recursion follows the nested rows: walking every link of
    // every related model hydrates wide hub tables hundreds of times per request.
    records?: Record<string, any>[],
  ): Promise<{
    modelMap: Record<string, ModelMeta>;
    columnModelMap: Record<string, string>;
  }> {
    const modelMap: Record<string, ModelMeta> = {};
    const columnModelMap: Record<string, string> = {};

    if (depth >= MAX_NESTING_DEPTH) return { modelMap, columnModelMap };

    // Pass 1: LTAR/Links columns — resolve related models
    for (const column of columns) {
      if (
        column.uidt !== UITypes.LinkToAnotherRecord &&
        !(column.uidt === UITypes.Links && linksAsLtar)
      ) {
        continue;
      }

      let nestedRecords: Record<string, any>[] | undefined;
      if (records) {
        // A null or scalar value is rendered without the related model (null / []
        // or dropped), so only arrays and objects need it.
        const values = records.flatMap((r) =>
          r ? [r[column.title], r[column.id]] : [],
        );
        if (!values.some((v) => v && typeof v === 'object')) continue;
        nestedRecords = values.flatMap((v) =>
          (Array.isArray(v) ? v : [v]).filter(
            (n) => n && typeof n === 'object',
          ),
        );
      }

      const info = await reuseOrSave(
        `relatedModelInfo_${column.id}`,
        reuse,
        async () => this.getRelatedModelInfo(context, column),
      );

      if (!info) continue;

      const modelId = info.model.id;
      columnModelMap[column.id] = modelId;

      if (!modelMap[modelId]) {
        modelMap[modelId] = {
          id: modelId,
          title: info.model.title,
          primaryKeys: info.primaryKeys,
          columns: info.model.columns,
        };
      }

      // Walk the related model's columns the first time, and again whenever a shorter
      // path reaches it: registering the model is not the same as having walked it, and
      // a model first seen at the depth cap has none of its own links mapped. Recursion
      // still terminates on `depth >= MAX_NESTING_DEPTH`, so a cycle cannot loop here.
      const nextDepth = depth + 1;
      const walkedAt = expandedAt.get(modelId);
      // With rows, the walk follows the data (bounded by the depth cap); without,
      // each model is walked once at its shallowest depth.
      const walk = nestedRecords
        ? nestedRecords.length > 0
        : walkedAt === undefined || walkedAt > nextDepth;
      if (walk) {
        if (!nestedRecords) expandedAt.set(modelId, nextDepth);

        // Recurse into the related model's columns using the related model's
        // base context. Without this, same-base links within a cross-base
        // related model would be looked up in the original request's base
        // instead of the related model's base.
        const relatedModelContext = info.model.base_id
          ? { ...context, base_id: info.model.base_id }
          : context;

        const nested = await this.buildModelMaps(
          relatedModelContext,
          info.model.columns,
          nextDepth,
          reuse,
          linksAsLtar,
          expandedAt,
          nestedRecords,
        );
        Object.assign(modelMap, nested.modelMap);
        Object.assign(columnModelMap, nested.columnModelMap);
      }
    }

    // Pass 2: Lookup/Rollup columns — map to their LTAR's related model
    for (const column of columns) {
      if (column.uidt !== UITypes.Lookup && column.uidt !== UITypes.Rollup) {
        continue;
      }

      const colOptions = column.colOptions as any;
      const relationColumnId = colOptions?.fk_relation_column_id;

      if (relationColumnId && columnModelMap[relationColumnId]) {
        columnModelMap[column.id] = columnModelMap[relationColumnId];
      }
    }

    return { modelMap, columnModelMap };
  }

  /**
   * Transform a record to the v3 format {id, fields}
   */
  private async transformRecordToV3Format(param: {
    context: NcContext;
    record: any;
    primaryKey: Column;
    primaryKeys?: Column[];
    requestedFields?: string[];
    columns?: Column[];
    nestedLimit?: number;
    skipSubstitutingColumnIds?: boolean;
    reuse?: ReusableParams;
    depth?: number;
    linksAsLtar?: boolean;
  }): Promise<DataRecord> {
    const {
      columns,
      context,
      reuse = {},
      linksAsLtar = false,
      depth = 0,
    } = param;

    const { modelMap, columnModelMap } = columns
      ? await this.buildModelMaps(
          context,
          columns,
          depth,
          reuse,
          linksAsLtar,
          undefined,
          [param.record],
        )
      : { modelMap: undefined, columnModelMap: undefined };

    const pks = param.primaryKeys ?? [param.primaryKey];

    return recordV2ToV3(param.record, {
      primaryKeys: pks,
      columns,
      requestedFields: param.requestedFields,
      useColumnId: param.skipSubstitutingColumnIds,
      linksAsLtar,
      modelMap,
      columnModelMap,
      nestedLimit: param.nestedLimit,
      maxDepth: MAX_NESTING_DEPTH,
      depth,
    });
  }

  /**
   * Transform multiple records to v3 format
   */
  public async transformRecordsToV3Format(param: {
    context: NcContext;
    records: any[];
    primaryKey: Column;
    primaryKeys?: Column[];
    requestedFields?: string[];
    columns?: Column[];
    nestedLimit?: number;
    skipSubstitutingColumnIds?: boolean;
    reuse?: ReusableParams;
    depth?: number;
    linksAsLtar?: boolean;
  }): Promise<DataRecord[]> {
    const {
      records,
      columns,
      context,
      reuse = {},
      linksAsLtar = false,
      depth = 0,
    } = param;

    // Pre-resolve all related model info once for the batch
    const { modelMap, columnModelMap } = columns
      ? await this.buildModelMaps(
          context,
          columns,
          depth,
          reuse,
          linksAsLtar,
          undefined,
          records,
        )
      : { modelMap: undefined, columnModelMap: undefined };

    const pks = param.primaryKeys ?? [param.primaryKey];

    return recordsV2ToV3(records, {
      primaryKeys: pks,
      columns,
      requestedFields: param.requestedFields,
      useColumnId: param.skipSubstitutingColumnIds,
      linksAsLtar,
      modelMap,
      columnModelMap,
      nestedLimit: param.nestedLimit,
      maxDepth: MAX_NESTING_DEPTH,
      depth,
    });
  }

  async validateDataListQueryParams(
    context: NcContext,
    param: DataListParams & { modelInfo: ModelInfo },
  ) {
    const columns = param.modelInfo.columns;
    if (param.query.sort) {
      let fieldsArr: string[] = [];
      let parsedSortJSON;

      if (typeof param.query.sort === 'string') {
        try {
          parsedSortJSON = JSON.parse(param.query.sort);
        } catch {
          NcError.get(context).invalidRequestBody(
            `Query parameter 'sort' needs to a JSON string in format of [{"field": "fieldId", "direction": "asc"}]`,
          );
        }
      } else if (typeof param.query.sort === 'object') {
        parsedSortJSON = param.query.sort;
      } else {
        NcError.get(context).invalidRequestBody(
          `Query parameter 'sort' needs to be a single string`,
        );
      }
      const parsedSort: any | any[] = Array.isArray(parsedSortJSON)
        ? parsedSortJSON
        : [parsedSortJSON];

      if (
        parsedSort.some(
          (s) => s.direction && !['asc', 'desc'].includes(s.direction),
        )
      ) {
        NcError.get(context).invalidRequestBody(
          `Query parameter 'sort' direction value can only be 'asc' or 'desc'`,
        );
      }

      fieldsArr = parsedSort.map((s) => s.field);
      const idList = columns.map((col) => col.id);
      const titleList = columns.map((col) => col.title);
      const columnNameList = columns.map((col) => col.column_name);
      const hayStack = [...idList, ...titleList, ...columnNameList];
      const notFoundField = fieldsArr.find(
        (field) => !hayStack.includes(field),
      );
      if (notFoundField) {
        NcError.get(context).fieldNotFound({
          field: notFoundField,
          onSection: `'sort' query parameter`,
        });
      }
    }
    if (param.query.fields) {
      let fieldsArr: string[] = [];
      if (typeof param.query.fields !== 'string') {
        if (Array.isArray(param.query.fields)) {
          fieldsArr = param.query.fields;
        } else {
          NcError.get(context).invalidRequestBody(
            `Query parameter 'fields' needs to be a single string`,
          );
        }
      }
      // in array format
      else if (param.query.fields.startsWith('[')) {
        try {
          fieldsArr = JSON.parse(param.query.fields);
          param.query.fields = fieldsArr;
        } catch {
          NcError.get(context).invalidRequestBody(
            `Query parameter fields need to be an array of string, or a comma separated`,
          );
        }
      } else {
        fieldsArr = param.query.fields.split(',');
      }
      const idList = columns.map((col) => col.id);
      const titleList = columns.map((col) => col.title);
      const columnNameList = columns.map((col) => col.column_name);
      const hayStack = [...idList, ...titleList, ...columnNameList];
      const notFoundField = fieldsArr.find(
        (field) => !hayStack.includes(field),
      );
      if (notFoundField) {
        NcError.get(context).fieldNotFound({
          field: notFoundField,
          onSection: `'fields' query parameter`,
        });
      }
    }
  }

  private async verifyStrictLinkFilters(
    context: NcContext,
    model: Model,
    filterArrJson: string | Filter[] | undefined,
  ) {
    let filters = parseFilterArrJson(context, filterArrJson);
    if (!filters?.length) return;

    // Disabled filters never reach the query, so they must not fail it.
    if (await Filter.supportToggle(context)) {
      filters = dropDisabledFilters(filters);
    }

    const source = await Source.get(context, model.source_id);
    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });
    await FieldHandler.fromBaseModel(baseModel).verifyFilters(filters, {
      strictLinkFilters: true,
    });
  }

  async dataList<T extends boolean>(
    context: NcContext,
    param: DataListParams,
    pagination: T = true as T,
  ): Promise<T extends true ? DataListResponse : DataRecord[]> {
    const modelInfo = await this.getModelInfo(context, param.modelId);
    const { primaryKey, primaryKeys, columns } = modelInfo;
    await this.validateDataListQueryParams(context, { ...param, modelInfo });
    if (param.strictLinkFilters) {
      await this.verifyStrictLinkFilters(
        context,
        modelInfo.model,
        param.query?.filterArrJson,
      );
    }

    const pagedData = await this.dataTableService
      .dataList(context, {
        ...(param as Omit<DataListParams, 'req'>),
        query: {
          ...param.query,
          limit: +param.query?.limit || +param.query?.pageSize,
          // Any value reaching the list is truthy, so pass only a real `true`.
          excludeCount: ['true', true].includes(param.query?.excludeCount)
            ? true
            : undefined,
        },
        apiVersion: NcApiVersion.V3,
      })
      .catch(pastEndPage);

    // Extract requested fields from query parameters
    const requestedFields = this.getRequestedFields(param.query);

    // Extract nested page limit
    const nestedLimit =
      +param.query?.nestedLimit || BaseModelSqlv2.config.ltarV3Limit;
    const nestedPage = Math.max(+param.query?.nestedPage || 1, 1);

    const nestedPrevPageAvail = nestedPage > 1;

    const pagedResponse = new PagedResponseV3Impl(pagedData, {
      context,
      tableId: param.modelId,
      baseUrl: param.req.ncSiteUrl,
      nestedNextPageAvail: false, // Will be set based on transformed data
      nestedPrevPageAvail,
      queryParams: param.query,
    });

    const linksAsLtar = param.query[QUERY_STRING_LINKS_AS_LTAR] === 'true';

    // Transform records with LTAR handling
    const transformedRecords = markErrorSentinels(
      await this.transformRecordsToV3Format({
        context: context,
        records: pagedResponse.list,
        primaryKey: primaryKey,
        primaryKeys: primaryKeys,
        requestedFields: requestedFields,
        columns: columns,
        nestedLimit: nestedLimit,
        skipSubstitutingColumnIds:
          param.query[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
        reuse: {}, // Create reuse cache for this data list operation
        depth: 0, // Start at depth 0 for main records
        linksAsLtar,
      }),
    );

    if (!pagination) {
      return transformedRecords as T extends true
        ? DataListResponse
        : DataRecord[];
    }

    // Check if any LTAR fields were truncated
    const hasNextPage = transformedRecords.some((record) =>
      Object.values(record.fields).some(
        (value) => Array.isArray(value) && value.length === nestedLimit,
      ),
    );

    return {
      records: transformedRecords,
      next: pagedResponse.pageInfo.next,
      prev: pagedResponse.pageInfo.prev,
      nestedNext: hasNextPage ? pagedResponse.pageInfo.nestedNext : null,
      nestedPrev: pagedResponse.pageInfo.nestedPrev,
    } as T extends true ? DataListResponse : DataRecord[];
  }

  /**
   * Transform LTAR fields from v3 format to internal format
   */
  /**
   * Resolves link targets supplied as display values into `{ id }` form,
   * in place, so the rest of the write path only ever sees record ids.
   *
   * A link entry is treated as a display value when it is a bare string or
   * number; an object carrying `id` is left alone. Both forms may be mixed in
   * one array:
   *
   *   "Brand":  "Acme"                     → single (belongs-to / one-to-one)
   *   "Cities": ["Paris", "Lyon"]          → many
   *   "Cities": ["Paris", { id: 5 }]       → mixed
   *   "Cities": [] | null                  → untouched (unlink)
   *
   * Matching reuses `resolveLtarDisplayValuesToPks`, shared with grid paste,
   * file import and text→link conversion, so "which column counts as the
   * display value" stays one answer across the product: the link's
   * `fk_display_value_column_id` if set, else the related table's primary
   * value.
   *
   * Two ways this is deliberately stricter than grid paste:
   *
   *  - Matching is **exact** (`caseInsensitiveFallback: false`). Paste is
   *    lenient because a human pasting "paris" means the row titled "Paris";
   *    an API caller sending the same payload twice should get the same rows
   *    both times, whatever the database collation says. It also skips the
   *    `like` query, an unindexed scan on the related table.
   *  - Values that match no row raise a 400 naming them, rather than being
   *    skipped silently. An unattended sync should hear about a brand it could
   *    not find instead of writing a record with the link quietly missing —
   *    and this matches how an unresolvable *id* already behaves on the
   *    validated link path.
   *
   * Known divergence: a display value matching more than one row resolves to
   * the first row, inherited from the shared resolver. Reporting ambiguity
   * would change paste and import behaviour too, so it is left alone here.
   */
  private async resolveLinkDisplayValues(
    context: NcContext,
    records: { fields: Record<string, any> }[],
    ltarColumns: Column[],
  ): Promise<void> {
    if (!ltarColumns.length) return;

    const isDisplayValue = (entry: any) =>
      typeof entry === 'string' || typeof entry === 'number';

    for (const column of ltarColumns) {
      // Collect every display value for this column across the whole request,
      // so each link column costs one resolution query rather than one per row.
      const pending: { fields: Record<string, any>; key: string }[] = [];
      const uniqueValues = new Set<string>();

      for (const record of records) {
        if (!record?.fields) continue;

        const key = dataWrapper(record.fields).getColumnKeyName(column);
        const value = record.fields[key];
        if (value === null || value === undefined) continue;
        // A to-many `0` / `""` is an empty-link echo, dropped by the transform.
        if (!value && isArrayShapeLtar(column)) continue;

        const entries = Array.isArray(value) ? value : [value];
        if (!entries.some(isDisplayValue)) continue;

        pending.push({ fields: record.fields, key });
        for (const entry of entries) {
          if (isDisplayValue(entry)) uniqueValues.add(String(entry));
        }
      }

      if (!pending.length) continue;

      const groupCtx = await getLtarDisplayValueContext(context, column);
      const valueToPk = await resolveLtarDisplayValuesToPks(
        groupCtx,
        uniqueValues,
        { caseInsensitiveFallback: false },
      );

      const unmatched = [...uniqueValues].filter((v) => !valueToPk.has(v));
      if (unmatched.length) {
        NcError.get(context).invalidRequestBody(
          `Link field '${column.title}': no record in '${
            groupCtx.relatedModel.title
          }' has an exact ${
            groupCtx.displayValueColumn.title
          } match for ${unmatched.map((v) => `'${v}'`).join(', ')}`,
        );
      }

      for (const { fields, key } of pending) {
        const value = fields[key];
        const entries = Array.isArray(value) ? value : [value];
        const resolved = entries.map((entry) =>
          isDisplayValue(entry) ? { id: valueToPk.get(String(entry)) } : entry,
        );

        fields[key] = Array.isArray(value) ? resolved : resolved[0];
      }
    }
  }

  /**
   * A to-many link takes an array. A bare id or display value there is read as
   * "link exactly this one record", so echoing a read back - where a to-many
   * link is a count - silently replaced every link with one to the record whose
   * id equalled the count (#10712). `isArrayShapeLtar` is the same rule the v3
   * read uses to decide array vs object, so writes now accept what reads emit.
   * `0` and `""` (an echo of no links) are dropped by the transform instead.
   */
  private assertArrayShapeLinks(
    context: NcContext,
    fields: any,
    ltarColumns: Column[],
    option?: { byDisplayValue?: boolean },
  ): void {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return;

    for (const column of ltarColumns) {
      if (!isArrayShapeLtar(column)) continue;

      const value = fields[dataWrapper(fields).getColumnKeyName(column)];
      // Objects are left alone: `{id}` states a single target explicitly,
      // while a count echo is always a bare number.
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      if (!value) continue;

      const single = JSON.stringify(
        option?.byDisplayValue ? [value] : [{ id: value }],
      );
      NcError.get(context).unprocessableEntity(
        `Link field '${column.title}' links many records, so it takes an array. ` +
          `Omit the field to leave its links unchanged, send ${single} to link ` +
          `only that record, or [] to unlink all. ` +
          `A bare value would replace every link on this record.`,
      );
    }
  }

  private async transformLTARFieldsToInternal(
    context: NcContext,
    fields: any,
    ltarColumns: Column[],
    option?: {
      skipSubstitutingColumnIds?: boolean;
    },
  ): Promise<any> {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
      return fields ?? {};
    }
    this.assertArrayShapeLinks(context, fields, ltarColumns);
    const transformedFields = { ...fields };
    const getPrimaryKey = (column: Column) => {
      return option?.skipSubstitutingColumnIds ? column.id : column.title;
    };

    for (const column of ltarColumns) {
      const key = dataWrapper(fields).getColumnKeyName(column);
      // A to-many `0` / `""` echoes a record with no links: leave them alone.
      if (
        (fields[key] === 0 || fields[key] === '') &&
        isArrayShapeLtar(column)
      ) {
        delete transformedFields[key];
        continue;
      }
      if (fields[key]) {
        const info = await this.getRelatedModelInfo(context, column);

        if (!info) continue;

        const {
          primaryKey: relatedPrimaryKey,
          primaryKeys: relatedPrimaryKeys,
        } = info;

        const fieldValue = fields[key];

        // Handle v3 format consistently for all relation types
        if (Array.isArray(fieldValue)) {
          // Array of records - each an {id} object or a bare id
          transformedFields[key] = fieldValue.map((nestedRecord) =>
            this.convertRecordIdToInternal(
              context,
              this.toLinkedRecordRef(
                context,
                nestedRecord,
                column,
                relatedPrimaryKeys,
              ),
              relatedPrimaryKey,
              relatedPrimaryKeys,
              getPrimaryKey,
            ),
          );
        } else if (
          fieldValue &&
          typeof fieldValue === 'object' &&
          fieldValue.id
        ) {
          // Single record with id property (v3 format)
          transformedFields[key] = this.convertRecordIdToInternal(
            context,
            fieldValue,
            relatedPrimaryKey,
            relatedPrimaryKeys,
            getPrimaryKey,
          );
        }
      }
    }

    return transformedFields;
  }

  /**
   * One entry of a link-field array as `{ id }`. Bare ids and the related
   * primary key's own name are accepted, matching the single-value path.
   */
  private toLinkedRecordRef(
    context: NcContext,
    entry: any,
    column: Column,
    relatedPrimaryKeys: Column[],
  ): { id: string | number } {
    if (typeof entry === 'string' || typeof entry === 'number') {
      return { id: entry };
    }
    if (entry && typeof entry === 'object') {
      if (entry.id !== undefined && entry.id !== null) return entry;

      const [pk] = relatedPrimaryKeys;
      const pkValue =
        relatedPrimaryKeys.length === 1
          ? entry[pk.title] ?? entry[pk.column_name]
          : undefined;
      if (pkValue !== undefined && pkValue !== null) return { id: pkValue };
    }
    NcError.get(context).unprocessableEntity(
      `Link field '${column.title}': each linked record must be a record id or {"id": <record id>}`,
    );
  }

  /**
   * Convert a record ID from v3 format to internal format
   */
  private convertRecordIdToInternal(
    context: NcContext,
    nestedRecord: any,
    relatedPrimaryKey: Column,
    relatedPrimaryKeys: Column[],
    getPrimaryKey: (column: Column) => string,
  ): any {
    // For composite PKs, split the id and create the appropriate object
    if (relatedPrimaryKeys.length > 1) {
      const idString = String(nestedRecord.id);
      const idParts = idString.split('___');

      // Validate that we have the correct number of parts
      if (idParts.length !== relatedPrimaryKeys.length) {
        NcError.get(context).unprocessableEntity(
          `Invalid composite key: expected ${relatedPrimaryKeys.length} parts but got ${idParts.length} in "${idString}"`,
        );
      }

      const pkObject = {};
      relatedPrimaryKeys.forEach((pk, index) => {
        const part = idParts[index];

        // Validate that the part exists and is not empty
        if (part === undefined || part === null) {
          NcError.get(context).unprocessableEntity(
            `Invalid composite key part at index ${index}: got ${part} in "${idString}"`,
          );
        }

        // Handle escaped underscores, but validate the result
        const cleanedPart = part.replaceAll('\\_', '_');

        // Don't allow completely empty string primary keys (after cleaning)
        if (cleanedPart === '') {
          NcError.get(context).unprocessableEntity(
            `Empty primary key part at index ${index} after cleaning in "${idString}"`,
          );
        }

        pkObject[getPrimaryKey(pk)] = cleanedPart;
      });
      return pkObject;
    } else {
      // Single primary key - validate it's not empty
      const pkValue = String(nestedRecord.id);
      if (pkValue === '' || pkValue === 'undefined' || pkValue === 'null') {
        NcError.get(context).unprocessableEntity(
          `Invalid primary key value: "${pkValue}"`,
        );
      }

      return {
        [getPrimaryKey(relatedPrimaryKey)]: pkValue,
      };
    }
  }

  async dataInsert(
    context: NcContext,
    param: DataInsertParams,
  ): Promise<{
    records: DataRecord[];
    warnings?: string[];
    ignored_fields?: string[];
  }> {
    if (param.idempotencyKey) {
      const { idempotencyKey, ...rest } = param;
      return runIdempotent(
        context,
        {
          key: idempotencyKey,
          operation: 'insert',
          request: writeFingerprint(rest),
        },
        () => this.dataInsert(context, rest),
      );
    }
    // validate insert
    this.validateRequestFormat(context, {
      body: param.body,
      validateAdditionalProp: true,
    });

    const { model, primaryKey, primaryKeys, columns } = await this.getModelInfo(
      context,
      param.modelId,
    );

    const ltarColumns = columns.filter((col) => isLinksOrLTAR(col));

    // Transform the request body to match internal format
    const transformedBody = Array.isArray(param.body)
      ? await Promise.all(
          param.body.map(async (record) =>
            this.transformLTARFieldsToInternal(
              context,
              rekeyAmbiguousFields(record.fields, columns),
              ltarColumns,
            ),
          ),
        )
      : [
          await this.transformLTARFieldsToInternal(
            context,
            rekeyAmbiguousFields(param.body.fields, columns),
            ltarColumns,
          ),
        ];

    const insertPayloadLimit =
      param.maxPayloadOverride ?? V3_DATA_PAYLOAD_LIMIT;
    if (transformedBody.length > insertPayloadLimit) {
      NcError.get(context).maxPayloadLimitExceeded(insertPayloadLimit);
    }

    const result = await this.withWriteConflicts(
      context,
      { model, primaryKey, primaryKeys, columns },
      param.cookie,
      () =>
        this.dataTableService.dataInsert(context, {
          ...param,
          body: transformedBody,
          apiVersion: NcApiVersion.V3,
        }),
    );

    // Transform the response to match the new format
    if (!result || typeof result !== 'object') {
      return { records: [] };
    }

    // Fetch full records using baseModel.chunkList() for better performance
    const source = await Source.get(context, model.source_id);
    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    // extractPksValues reads baseModel.model.primaryKeys, which is null until
    // columns are loaded. The fresh model from getBaseModelSQL isn't hydrated in
    // CE, so load columns before the first extractPksValues call below (the
    // sibling nestedLink path does the same).
    await baseModel.model.getColumns();

    // Extract inserted record PK values via extractPksValues (NOT the single
    // primaryKey) so composite-PK tables get the full `___`-joined string. This
    // keeps the chunkList lookup and the recordMap keys consistent — keying by
    // only `id` would never match the composite map keys built below.
    const insertedPks = (Array.isArray(result) ? result : [result])
      .map((record) => baseModel.extractPksValues(record, true))
      .filter((pk) => pk != null && pk !== 'N/A');

    if (insertedPks.length === 0) {
      return { records: [] };
    }

    const ignored = computedFieldsIn(param.body, columns);
    try {
      return withIgnoredFields(
        await this.readBackInserted(
          context,
          param,
          { model, primaryKey, primaryKeys, columns },
          baseModel,
          insertedPks,
        ),
        ignored,
      );
    } catch (e) {
      // The rows are committed; a failed read-back must not look like a failed
      // insert, or a retry duplicates them.
      if (!param.tolerateReadbackFailure) throw e;

      this.logger.error(
        `Inserted ${insertedPks.length} record(s) but the read-back failed: ${e?.message}`,
        e?.stack,
      );
      const ids = insertedPks.map((pk) => String(pk)).join(', ');
      return withIgnoredFields(
        {
          records: insertedPks.map((pk) => ({ id: String(pk), fields: {} })),
          warnings: [
            `${insertedPks.length} record(s) were inserted (id ${ids}), ` +
              'but reading them back failed, so their values are not shown. ' +
              'Read them with queryRecords or getRecord.',
          ],
        },
        ignored,
      );
    }
  }

  private async readBackInserted(
    context: NcContext,
    param: DataInsertParams,
    { primaryKey, primaryKeys, columns }: ModelInfo,
    baseModel: BaseModelSqlv2,
    insertedPks: (string | number)[],
  ): Promise<{ records: DataRecord[] }> {
    const linksAsLtar =
      param.cookie.query?.[QUERY_STRING_LINKS_AS_LTAR] === 'true';

    // Fetch all records in bulk.
    // ignoreRls: the caller just created these rows and must get them back as the
    // creation confirmation, even when the new row falls outside the caller's own
    // RLS policy (e.g. an "Assigned To = me" policy and an unset Assigned-To on
    // insert). This mirrors every other post-write read-back in BaseModelSqlv2
    // (single insert / bulkInsert). Without it, a caller subject to RLS — which,
    // since the owner-exemption removal, now includes base owners — gets an empty
    // `records: []` and the insert looks like it silently failed.
    const fullRecords = await baseModel.chunkList({
      pks: insertedPks.map((pk) => String(pk)),
      apiVersion: NcApiVersion.V3,
      ignoreRls: true,
      args: {
        ...(linksAsLtar ? { linksAsLtar: 'true' } : {}),
        ...readBackFields(primaryKeys, param.returnFields),
      },
    });

    // Create a map for quick lookup by PK
    const recordMap = new Map();
    for (const record of fullRecords) {
      const recordId = baseModel.extractPksValues(record, true);
      recordMap.set(String(recordId), record);
    }

    // Maintain the original order of inserted records
    const orderedRecords = [];
    for (const pk of insertedPks) {
      const record = recordMap.get(String(pk));
      if (record) {
        orderedRecords.push(record);
      }
    }

    // Transform and return full records in V3 format
    return {
      records: markErrorSentinels(
        await this.transformRecordsToV3Format({
          context: context,
          records: orderedRecords,
          primaryKey: primaryKey,
          primaryKeys: primaryKeys,
          requestedFields: undefined,
          columns: columns,
          nestedLimit: undefined,
          skipSubstitutingColumnIds:
            param.cookie.query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
          reuse: {}, // Create reuse cache for this data insert operation
          depth: 0, // Start at depth 0 for main records
          linksAsLtar,
        }),
      ),
    };
  }

  async dataUpsert(
    context: NcContext,
    param: DataUpsertParams,
  ): Promise<{
    records: DataUpsertRecordResponse[];
    warnings?: string[];
    ignored_fields?: string[];
  }> {
    if (param.idempotencyKey) {
      const { idempotencyKey, ...rest } = param;
      return runIdempotent(
        context,
        {
          key: idempotencyKey,
          operation: 'upsert',
          request: writeFingerprint(rest),
        },
        () => this.dataUpsert(context, rest),
      );
    }
    const { body } = param;

    // 1. Validate top-level request structure
    if (!body.records) {
      NcError.get(context).invalidRequestBody("Property 'records' is required");
    }

    const records = Array.isArray(body.records) ? body.records : [body.records];

    if (records.length === 0) {
      NcError.get(context).invalidRequestBody("'records' must not be empty");
    }

    // Validate each record has 'fields'
    for (const [index, record] of records.entries()) {
      if (!record.fields || typeof record.fields !== 'object') {
        NcError.get(context).invalidRequestBody(
          `Property 'fields' is required on record at index ${index}`,
        );
      }
      const otherProps = Object.keys(record).filter(
        (prop) => prop !== 'fields',
      );
      if (otherProps.length) {
        NcError.get(context).invalidRequestBody(
          `Properties ${otherProps
            .map((f) => `'${f}'`)
            .join(
              ',',
            )} on record at index ${index} are not allowed. Only 'fields' is accepted.`,
        );
      }
    }

    const upsertPayloadLimit =
      param.maxPayloadOverride ?? V3_DATA_PAYLOAD_LIMIT;
    if (records.length > upsertPayloadLimit) {
      NcError.get(context).maxPayloadLimitExceeded(upsertPayloadLimit);
    }

    // 2. Get model info
    const { model, primaryKey, primaryKeys, columns } = await this.getModelInfo(
      context,
      param.modelId,
    );

    // 2b. Validate that records do not contain primary key fields
    const pkTitles = new Set(primaryKeys.map((pk) => pk.title));

    for (const [index, record] of records.entries()) {
      const pkFieldsInRecord = Object.keys(record.fields).filter((key) =>
        pkTitles.has(key),
      );
      if (pkFieldsInRecord.length) {
        NcError.get(context).invalidRequestBody(
          `Record at index ${index} contains primary key field${
            pkFieldsInRecord.length > 1 ? 's' : ''
          } ${pkFieldsInRecord
            .map((f) => `'${f}'`)
            .join(
              ', ',
            )} in 'fields'. Primary key fields are not allowed in upsert records.`,
        );
      }
    }

    // 3. Resolve merge fields to columns
    if (!body.fieldsToMergeOn?.length) {
      NcError.get(context).invalidRequestBody(
        `fieldsToMergeOn is required and must contain at least one field`,
      );
    }

    if (body.fieldsToMergeOn.length > UPSERT_MAX_MERGE_FIELDS) {
      NcError.get(context).invalidRequestBody(
        `fieldsToMergeOn exceeds maximum of ${UPSERT_MAX_MERGE_FIELDS} fields`,
      );
    }

    const mergeColumns: Column[] = [];
    for (const fieldRef of body.fieldsToMergeOn) {
      // Support both field title and column id
      const col = columns.find(
        (c) => c.title === fieldRef || c.id === fieldRef,
      );
      if (!col) {
        NcError.get(context).invalidRequestBody(
          `fieldsToMergeOn: field '${fieldRef}' does not exist in table`,
        );
      }
      if (UPSERT_DISALLOWED_UITYPES.has(col.uidt as UITypes)) {
        NcError.get(context).invalidRequestBody(
          `fieldsToMergeOn: field '${col.title}' has unsupported type '${col.uidt}' for merge matching`,
        );
      }
      mergeColumns.push(col);
    }

    // Validate that every record provides values for all merge fields
    for (const [index, record] of records.entries()) {
      for (const mergeCol of mergeColumns) {
        // Check by both title and id to support either key format in record fields
        if (
          record.fields[mergeCol.title] === undefined &&
          record.fields[mergeCol.id] === undefined
        ) {
          NcError.get(context).invalidRequestBody(
            `Record at index ${index} is missing value for merge field '${mergeCol.title}'`,
          );
        }
      }
    }

    // 4. Transform LTAR fields
    const ltarColumns = columns.filter((col) => isLinksOrLTAR(col));

    // Before resolution, which would turn a bare display value into `{id}` and
    // hide it from the array-shape check.
    for (const record of records) {
      this.assertArrayShapeLinks(context, record?.fields, ltarColumns, {
        byDisplayValue: true,
      });
    }

    // Resolve any link targets given as display values into {id} form before
    // the normal transform runs, so everything downstream still sees ids.
    await this.resolveLinkDisplayValues(context, records, ltarColumns);

    const transformedBody = await Promise.all(
      records.map(async (record) =>
        this.transformLTARFieldsToInternal(
          context,
          rekeyAmbiguousFields(record.fields, columns),
          ltarColumns,
        ),
      ),
    );

    // 5. Get base model
    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);
    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    // 6. Call bulkUpsert with merge columns. It resolves the insert/update
    // split internally and reports it back, so there's no second merge-field
    // lookup here — and no risk of the two disagreeing.
    let updatedPkSet = new Set<string>();

    const upsert = () =>
      baseModel.bulkUpsert(structuredClone(transformedBody), {
        cookie: param.cookie,
        mergeColumns,
        throwOnDuplicate: true,
        apiVersion: NcApiVersion.V3,
        triggerLinkUpdateHooks: true,
        onUpsertSplit: ({ updatedPks }) => {
          updatedPkSet = new Set(updatedPks);
        },
      });
    const modelInfo = { model, primaryKey, primaryKeys, columns };
    const allRecords = await this.withWriteConflicts(
      context,
      modelInfo,
      param.cookie,
      async () => {
        try {
          return await upsert();
        } catch (e) {
          // A concurrent upsert inserted the same key between our lookup and
          // insert; the rerun's lookup finds that row and updates it.
          if (
            e instanceof UniqueConstraintViolationError &&
            mergeColumns.some((c) => c.title === e.fieldName)
          ) {
            return upsert();
          }
          throw e;
        }
      },
    );

    // 7. Build ID-to-status mapping
    const statusMap = new Map<string, 'inserted' | 'updated'>();

    for (const record of allRecords) {
      const pk = String(baseModel.extractPksValues(record, true));
      statusMap.set(pk, updatedPkSet.has(pk) ? 'updated' : 'inserted');
    }

    const linksAsLtar =
      param.cookie.query?.[QUERY_STRING_LINKS_AS_LTAR] === 'true';

    // 8. Transform to V3 format
    const v3Records = await this.transformRecordsToV3Format({
      context,
      records: allRecords,
      primaryKey,
      primaryKeys,
      requestedFields: undefined,
      columns,
      nestedLimit: undefined,
      skipSubstitutingColumnIds:
        param.cookie.query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
      reuse: {},
      depth: 0,
      linksAsLtar,
    });

    // 9. Attach status to each record
    const result: DataUpsertRecordResponse[] = markErrorSentinels(
      v3Records,
    ).map((record) => ({
      ...record,
      status: statusMap.get(String(record.id)) ?? 'inserted',
    }));

    return withIgnoredFields(
      { records: result },
      computedFieldsIn(records, columns),
    );
  }

  /**
   * Build the internal `{ pkTitle: value }` lookup from a V3 record `id`.
   *
   * V3 serialises a composite primary key as its parts joined by `___`, with
   * a literal `_` escaped to `\_` (`getCompositePkValue`). Assigning that whole
   * string to the first key alone leaves the remaining keys `undefined`, which
   * can never match a row — update/delete then fail on every composite-PK
   * table even though list/read hand that same id back.
   */
  private buildPkLookup(
    context: NcContext,
    primaryKeys: Column[],
    id: string | number,
  ): Record<string, any> {
    if (primaryKeys.length <= 1) {
      return { [primaryKeys[0].title]: id };
    }

    const parts = `${id}`.split('___').map((p) => p.replaceAll('\\_', '_'));

    // Same guard as `_wherePk`: an incomplete composite id would otherwise
    // build a WHERE with undefined bindings.
    if (parts.length < primaryKeys.length) {
      NcError.get(context).invalidPrimaryKey(
        id,
        primaryKeys.map((pk) => pk.title).join(','),
      );
    }

    return Object.fromEntries(primaryKeys.map((pk, i) => [pk.title, parts[i]]));
  }

  async dataDelete(
    context: NcContext,
    param: DataDeleteParams,
  ): Promise<{ records: DataRecordWithDeleted[] }> {
    if (param.idempotencyKey) {
      const { idempotencyKey, ...rest } = param;
      return runIdempotent(
        context,
        {
          key: idempotencyKey,
          operation: 'delete',
          request: writeFingerprint(rest),
        },
        () => this.dataDelete(context, rest),
      );
    }
    // validate update
    this.validateRequestFormat(context, {
      body: param.body,
      validateId: true,
      allowExpected: true,
    });

    // Merge the request body with the records in query params
    param.body = [
      ...(Array.isArray(param.body)
        ? param.body
        : param.body
        ? [param.body]
        : []),
      ...(param.queryRecords
        ? Array.isArray(param.queryRecords)
          ? param.queryRecords.map((id) => ({ id }))
          : [{ id: param.queryRecords }]
        : []),
    ];

    const modelInfo = await this.getModelInfo(context, param.modelId);
    const { primaryKeys } = modelInfo;

    // Transform the request body to match internal format
    const recordIds = param.body.map((record) =>
      this.buildPkLookup(context, primaryKeys, record.id),
    );

    const deletePayloadLimit =
      param.maxPayloadOverride ?? V3_DATA_PAYLOAD_LIMIT;
    if (recordIds.length > deletePayloadLimit) {
      NcError.get(context).maxPayloadLimitExceeded(deletePayloadLimit);
    }
    const conditions = this.buildWriteConditions(
      context,
      param.body,
      modelInfo,
    );
    await this.withWriteConflicts(context, modelInfo, param.cookie, () =>
      this.dataTableService.dataDelete(context, {
        ...param,
        body: recordIds,
        conditions,
      }),
    );

    // Transform the response to match the new format
    return {
      records: param.body.map((record) => ({
        id: record.id,
        deleted: true,
      })),
    };
  }

  async dataUpdate(
    context: NcContext,
    param: DataUpdateParams,
  ): Promise<{
    records: DataRecord[];
    warnings?: string[];
    ignored_fields?: string[];
  }> {
    if (param.idempotencyKey) {
      const { idempotencyKey, ...rest } = param;
      return runIdempotent(
        context,
        {
          key: idempotencyKey,
          operation: 'update',
          request: writeFingerprint(rest),
        },
        () => this.dataUpdate(context, rest),
      );
    }
    // validate update
    this.validateRequestFormat(context, {
      body: param.body,
      validateAdditionalProp: true,
      validateId: true,
      allowExpected: true,
    });

    const profiler = Profiler.start(`data-v3/dataUpdate`);
    const modelInfo = await this.getModelInfo(context, param.modelId);
    const { primaryKeys, columns } = modelInfo;
    profiler.log(`getModelInfo done`);
    const ltarColumns = columns.filter((col) => isLinksOrLTAR(col));

    // Transform the request body to match internal format
    const transformedBody = Array.isArray(param.body)
      ? await Promise.all(
          param.body.map(async (record) => ({
            ...this.buildPkLookup(context, primaryKeys, record.id),
            ...(await this.transformLTARFieldsToInternal(
              context,
              rekeyAmbiguousFields(record.fields, columns),
              ltarColumns,
            )),
          })),
        )
      : [
          {
            ...this.buildPkLookup(context, primaryKeys, param.body.id),
            ...(await this.transformLTARFieldsToInternal(
              context,
              rekeyAmbiguousFields(param.body.fields, columns),
              ltarColumns,
            )),
          },
        ];
    profiler.log(`transformLTARFieldsToInternal done`);

    const updatePayloadLimit =
      param.maxPayloadOverride ?? V3_DATA_PAYLOAD_LIMIT;
    if (transformedBody.length > updatePayloadLimit) {
      NcError.get(context).maxPayloadLimitExceeded(updatePayloadLimit);
    }

    const conditions = this.buildWriteConditions(
      context,
      Array.isArray(param.body) ? param.body : [param.body],
      modelInfo,
    );
    await this.withWriteConflicts(context, modelInfo, param.cookie, () =>
      this.dataTableService.dataUpdate(context, {
        ...param,
        body: transformedBody,
        apiVersion: NcApiVersion.V3,
        conditions,
      }),
    );
    profiler.log(`dataTableService.dataUpdate done`);

    // Extract updated record IDs
    const updatedIds = Array.isArray(param.body)
      ? param.body.map((record) => record.id)
      : [param.body.id];

    if (updatedIds.length === 0) {
      profiler.end();
      return { records: [] };
    }

    const resultRecords = await this.readRecordsV3(
      context,
      modelInfo,
      updatedIds,
      param.cookie,
      param.returnFields,
    );
    profiler.end();

    // Transform and return full records in V3 format
    return withIgnoredFields(
      { records: markErrorSentinels(resultRecords) },
      computedFieldsIn(param.body, columns),
    );
  }

  /**
   * Reads records as the caller would through v3 (RLS applied), in the order
   * of `ids`; ids the caller can't see are left out.
   */
  private async readRecordsV3(
    context: NcContext,
    { model, primaryKey, primaryKeys, columns }: ModelInfo,
    ids: (string | number)[],
    cookie: any,
    returnFields?: string[],
  ): Promise<DataRecord[]> {
    const source = await Source.get(context, model.source_id);
    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const linksAsLtar = cookie?.query?.[QUERY_STRING_LINKS_AS_LTAR] === 'true';

    // NOTE: deliberately RLS-applied (unlike the insert read-back): the ids are
    // client-supplied, so an ignoreRls read could echo back a row the caller
    // referenced but cannot see.
    const fullRecords = await baseModel.chunkList({
      pks: ids.map((id) => String(id)),
      // Default to V3 like the insert read-back: it is what drops system
      // columns (the `_nc_m2m_*` junction link). Only fills in for callers that
      // reach this service directly with no version on the context (MCP); the
      // AI `update_records` tool inherits a V2 chat context and keeps it, so
      // its read-back shape is unchanged. Effective on the EE optimised query
      // clients — `chunkList`'s sqlite/unsupported-MariaDB fallback builds its
      // ast without an apiVersion.
      apiVersion: context.api_version ?? NcApiVersion.V3,
      args: {
        ...(linksAsLtar ? { linksAsLtar: 'true' } : {}),
        ...readBackFields(primaryKeys, returnFields),
      },
    });

    const recordMap = new Map();
    for (const record of fullRecords) {
      recordMap.set(String(baseModel.extractPksValues(record, true)), record);
    }
    const orderedRecords = ids
      .map((id) => recordMap.get(String(id)))
      .filter(Boolean);

    return this.transformRecordsToV3Format({
      context,
      records: orderedRecords,
      primaryKey,
      primaryKeys,
      requestedFields: undefined,
      columns,
      nestedLimit: undefined,
      skipSubstitutingColumnIds:
        cookie?.query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
      reuse: {},
      depth: 0,
      linksAsLtar,
    });
  }

  /** Per-record `expected` conditions, or undefined when no record has one. */
  private buildWriteConditions(
    context: NcContext,
    records: { id?: string | number; expected?: Record<string, unknown> }[],
    { primaryKeys, columns }: ModelInfo,
  ): RecordWriteConditionInput[] | undefined {
    const conditions = records
      .filter((record) => record?.expected !== undefined)
      .map((record) => ({
        pk: this.buildPkLookup(context, primaryKeys, record.id),
        expected: rekeyAmbiguousFields(record.expected, columns),
      }));
    return conditions.length ? conditions : undefined;
  }

  /**
   * A failed `expected` or a unique field's existing value becomes a 409 that
   * carries the records involved, as far as the caller can read them.
   */
  private async withWriteConflicts<T>(
    context: NcContext,
    modelInfo: ModelInfo,
    cookie: any,
    write: () => Promise<T>,
  ): Promise<T> {
    try {
      return await write();
    } catch (e) {
      if (e instanceof UniqueConstraintViolationError) {
        await this.attachExistingRecord(context, modelInfo, cookie, e);
        throw e;
      }
      if (!(e instanceof RecordWriteConflict)) throw e;

      const current = await this.readRecordsV3(
        context,
        modelInfo,
        e.conflicts.map((c) => c.id),
        cookie,
      );
      const byId = new Map(
        current.map((record) => [
          String(
            modelInfo.primaryKeys.length > 1
              ? dataWrapper(record.id_fields).extractPksValue(
                  modelInfo.model,
                  true,
                )
              : record.id,
          ),
          record,
        ]),
      );
      const records = e.conflicts.map(({ id, mismatched }) => {
        const record = byId.get(id);
        return record
          ? { id: record.id, fields: record.fields, mismatched }
          : { id, mismatched };
      });
      NcError.get(context).recordConflict(conflictSummary(records), {
        details: { records },
      });
    }
  }

  /** Adds the record that already holds the unique value, if the caller can read it. */
  private async attachExistingRecord(
    context: NcContext,
    modelInfo: ModelInfo,
    cookie: any,
    e: UniqueConstraintViolationError,
  ) {
    try {
      const column = modelInfo.columns.find(
        (c) =>
          c.unique &&
          (c.title === e.fieldName || c.column_name === e.fieldName),
      );
      if (!column || e.value === undefined || e.value === 'unknown') return;

      const source = await Source.get(context, modelInfo.model.source_id);
      const baseModel = await Model.getBaseModelSQL(context, {
        id: modelInfo.model.id,
        dbDriver: await NcConnectionMgrv2.get(source),
        source,
      });
      const qb = baseModel
        .dbDriver(baseModel.getTnPath(baseModel.model))
        .select(modelInfo.primaryKeys.map((pk) => pk.column_name))
        .where(column.column_name, e.value)
        .limit(1);
      const softDeleteFilter = await baseModel.getSoftDeleteFilter();
      if (softDeleteFilter) qb.where(softDeleteFilter);
      const rows = (await baseModel.execAndParse(qb, null, {
        raw: true,
      })) as Record<string, any>[];
      if (!rows?.length) return;

      const records = await this.readRecordsV3(
        context,
        modelInfo,
        [String(baseModel.extractPksValues(rows[0], true))],
        cookie,
      );
      e.details = {
        records: records.map((r) => ({ id: r.id, fields: r.fields })),
      };
    } catch (lookupError) {
      // The 409 stands without the record.
      this.logger.warn(
        `Could not read the record holding a unique value: ${lookupError?.message}`,
      );
    }
  }

  validateRequestFormat(
    context: NcContext,
    param: {
      body: any;
      validateAdditionalProp?: boolean;
      validateId?: boolean;
      /** Accept a per-record `expected` condition (update, delete). */
      allowExpected?: boolean;
    },
  ) {
    for (const [index, row] of (Array.isArray(param.body)
      ? param.body
      : [param.body]
    ).entries()) {
      // Reject non-object records before any property access. Without this,
      // a client sending `[ "{'Name': 'x'}" ]` (a Python repr or any other
      // stringified payload) makes it all the way to BaseModelSqlv2.bulkInsert,
      // where `'Id' in d` throws `Cannot use 'in' operator to search for 'Id'
      // in {'Name': 'x'}` — the V8 in-error format shows the primitive's value,
      // which is what surfaced in prod. Same shielding for `null` / arrays.
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        NcError.get(context).invalidRequestBody(
          `Record at index ${index} must be a JSON object${
            param.validateAdditionalProp ? ` with a 'fields' property` : ''
          }; got ${
            row === null ? 'null' : Array.isArray(row) ? 'array' : typeof row
          }`,
        );
      }
      if (param.validateId) {
        if (!row.id) {
          NcError.get(context).invalidRequestBody(
            `Property 'id' is required on index ${index}`,
          );
        }
      }
      if (
        param.allowExpected &&
        row.expected !== undefined &&
        (!row.expected ||
          typeof row.expected !== 'object' ||
          Array.isArray(row.expected) ||
          !Object.keys(row.expected).length)
      ) {
        NcError.get(context).invalidRequestBody(
          `Property 'expected' on index ${index} must be a JSON object naming at least one field`,
        );
      }
      if (param.validateAdditionalProp) {
        // `fields` must be an object — a string here would be returned as-is
        // by transformLTARFieldsToInternal and reach bulkInsert as a primitive,
        // producing the same 'Id' in <string> crash. null and arrays are also
        // invalid envelopes.
        if (
          !row.fields ||
          typeof row.fields !== 'object' ||
          Array.isArray(row.fields)
        ) {
          NcError.get(context).invalidRequestBody(
            `Property 'fields' on index ${index} must be a JSON object; got ${
              row.fields === null
                ? 'null'
                : Array.isArray(row.fields)
                ? 'array'
                : typeof row.fields
            }`,
          );
        }
        const allowedProps = param.allowExpected
          ? ['id', 'fields', 'expected']
          : ['id', 'fields'];
        const otherProps = Object.keys(row).filter(
          (prop) => !allowedProps.includes(prop),
        );
        if (otherProps.length) {
          NcError.get(context).invalidRequestBody(
            `Properties ${otherProps
              .map((field) => `'${field}'`)
              .join(
                ',',
              )} on index ${index} is not allowed. All record parameters need to be put inside 'fields' property`,
          );
        }
      }
    }
  }

  async nestedDataList(
    context: NcContext,
    param: NestedDataListParams,
  ): Promise<DataListResponse> {
    const response = await this.dataTableService
      .nestedDataList(context, {
        ...(param as Omit<NestedDataListParams, 'req'>),
        query: {
          ...param.query,
          limit: +param.query?.limit || +param.query?.pageSize,
        },
        apiVersion: NcApiVersion.V3,
      })
      .catch(pastEndPage);

    const column = await Column.get(context, { colId: param.columnId });
    const relatedModelInfo = await this.getRelatedModelInfo(context, column);

    if (!relatedModelInfo) {
      NcError.get(context).fieldNotFound(param.columnId);
    }

    const { primaryKey: relatedPrimaryKey, primaryKeys: relatedPrimaryKeys } =
      relatedModelInfo;

    const colOptions =
      (await column.getColOptions()) as LinkToAnotherRecordColumn;

    const isSingleRelation =
      colOptions.type === RelationTypes.BELONGS_TO ||
      colOptions.type === RelationTypes.ONE_TO_ONE;

    // Handle case where response is a single object (ONE_TO_ONE, BELONGS_TO)
    if (
      response &&
      typeof response === 'object' &&
      (relatedPrimaryKey.title in response || relatedPrimaryKey.id in response)
    ) {
      // Extract requested fields from query parameters for nested data
      const requestedFields = this.getRequestedFields(param.query);

      // Get related model columns for LTAR transformation
      const relatedModel = await colOptions.getRelatedTable();
      const relatedColumns = await relatedModel.getColumns();

      const linksAsLtar = param.query?.[QUERY_STRING_LINKS_AS_LTAR] === 'true';

      const transformedRecord = await this.transformRecordToV3Format({
        context: context,
        record: response,
        primaryKey: relatedPrimaryKey,
        primaryKeys: relatedPrimaryKeys,
        requestedFields: requestedFields,
        columns: relatedColumns,
        nestedLimit: undefined,
        skipSubstitutingColumnIds:
          param.query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
        reuse: {}, // Create reuse cache for this nested data list operation
        depth: 0, // Start at depth 0 for main records
        linksAsLtar,
      });

      // For single relations, return the record directly, for others return as array
      return isSingleRelation
        ? {
            record: transformedRecord,
            next: null,
            prev: null,
            nestedNext: null,
            nestedPrev: null,
          }
        : {
            records: [transformedRecord],
            next: null,
            prev: null,
            nestedNext: null,
            nestedPrev: null,
          };
    }

    // Handle case where response is a paginated list (HAS_MANY, MANY_TO_MANY)
    if (!response || !('list' in response) || !('pageInfo' in response)) {
      // For single relations, return null record, for others return empty array
      return isSingleRelation
        ? {
            record: null,
            next: null,
            prev: null,
            nestedNext: null,
            nestedPrev: null,
          }
        : {
            records: [],
            next: null,
            prev: null,
            nestedNext: null,
            nestedPrev: null,
          };
    }

    const pagedResponse = new PagedResponseV3Impl(
      response as PagedResponseImpl<Record<string, any>>,
      {
        context,
        tableId: param.modelId,
        // Page the link list, not the parent table's records.
        path: `/api/v3/data/${context.base_id}/${
          param.modelId
        }/links/${encodeURIComponent(param.columnId)}/${encodeURIComponent(
          param.rowId,
        )}`,
        baseUrl: param.req.ncSiteUrl,
        queryParams: param.query,
      },
    );

    // Extract requested fields from query parameters for nested data
    const requestedFields = this.getRequestedFields(param.query);

    // Get related model columns for LTAR transformation
    const relatedModel = await colOptions.getRelatedTable();
    const relatedColumns = await relatedModel.getColumns();

    // Extract nested page limit
    const nestedLimit =
      +param.query?.nestedLimit || BaseModelSqlv2.config.ltarV3Limit;

    const linksAsLtar = param.query?.[QUERY_STRING_LINKS_AS_LTAR] === 'true';

    const transformedRecords = markErrorSentinels(
      await this.transformRecordsToV3Format({
        context: context,
        records: pagedResponse.list,
        primaryKey: relatedPrimaryKey,
        primaryKeys: relatedPrimaryKeys,
        requestedFields: requestedFields,
        columns: relatedColumns,
        nestedLimit: nestedLimit,
        skipSubstitutingColumnIds:
          param.query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
        reuse: {}, // Create reuse cache for this nested data list operation
        depth: 0, // Start at depth 0 for main records
        linksAsLtar,
      }),
    );

    // Check if any LTAR fields were truncated
    const hasNextPage = transformedRecords.some((record) =>
      Object.values(record.fields).some(
        (value) => Array.isArray(value) && value.length === nestedLimit,
      ),
    );

    // For single relations, return the record directly, for others return as array
    if (isSingleRelation) {
      const singleResponse: DataListResponse = {
        record: transformedRecords[0] || null,
        next: pagedResponse.pageInfo.next,
        prev: pagedResponse.pageInfo.prev,
        nestedPrev: pagedResponse.pageInfo.nestedPrev,
      };
      if (hasNextPage) {
        singleResponse.nestedNext = pagedResponse.pageInfo.nestedNext;
      }
      return singleResponse;
    }

    const listResponse: DataListResponse = {
      records: transformedRecords,
      next: pagedResponse.pageInfo.next,
      prev: pagedResponse.pageInfo.prev,
      nestedPrev: pagedResponse.pageInfo.nestedPrev,
    };
    if (hasNextPage) {
      listResponse.nestedNext = pagedResponse.pageInfo.nestedNext;
    }
    return listResponse;
  }

  async dataRead(
    context: NcContext,
    param: DataReadParams,
  ): Promise<DataRecord> {
    const { primaryKey, primaryKeys, columns } = await this.getModelInfo(
      context,
      param.modelId,
    );

    // Extract requested fields from query parameters
    const requestedFields = this.getRequestedFields(param.query);

    const result = await this.dataTableService.dataRead(context, {
      ...(param as Omit<DataReadParams, 'req'>),
      apiVersion: NcApiVersion.V3,
    });

    // Transform the response to match the new format
    if (!result || typeof result !== 'object') {
      return { id: '', fields: {} };
    }

    const hasPrimaryKey = (obj: any): obj is Record<string, any> => {
      return primaryKey.title in obj || primaryKey.id in obj;
    };

    const linksAsLtar = param.query[QUERY_STRING_LINKS_AS_LTAR] === 'true';

    return hasPrimaryKey(result)
      ? markErrorSentinels(
          await this.transformRecordToV3Format({
            context: context,
            record: result,
            primaryKey: primaryKey,
            primaryKeys: primaryKeys,
            requestedFields: requestedFields,
            columns: columns,
            nestedLimit: undefined,
            skipSubstitutingColumnIds:
              param.query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
            reuse: {}, // Create reuse cache for this data read operation
            depth: 0, // Start at depth 0 for main records
            linksAsLtar,
          }),
        )
      : { id: '', fields: {} };
  }

  /**
   * Normalize various refRowIds formats to string[]
   */
  private normalizeRefRowIds(
    refRowIds:
      | string
      | string[]
      | number
      | number[]
      | Record<string, any>
      | Record<string, any>[],
  ): string[] {
    // Handle array of objects with id property (lowercase - APIv3 format)
    if (
      Array.isArray(refRowIds) &&
      refRowIds.length > 0 &&
      typeof refRowIds[0] === 'object' &&
      'id' in refRowIds[0]
    ) {
      return refRowIds.map((record) => String(record.id));
    }

    // Handle array of strings/numbers
    if (Array.isArray(refRowIds)) {
      return refRowIds.map((id) => String(id));
    }

    // Handle single object with id property (lowercase - APIv3 format)
    if (
      typeof refRowIds === 'object' &&
      refRowIds !== null &&
      'id' in refRowIds
    ) {
      return [String(refRowIds.id)];
    }

    // Handle single string/number
    return [String(refRowIds)];
  }

  async nestedLink(
    context: NcContext,
    param: {
      modelId: string;
      columnId: string;
      rowId: string;
      refRowIds:
        | string
        | string[]
        | number
        | number[]
        | Record<string, any>
        | Record<string, any>[];
      query?: any;
      cookie?: any;
      viewId?: string;
      /** Joins this transaction; the caller commits. */
      trx?: Knex.Transaction;
    },
  ): Promise<{ success: boolean }> {
    this.dataTableService.validateIds(context, param.refRowIds);

    // Normalize the input to the expected format
    const normalizedRefRowIds = this.normalizeRefRowIds(param.refRowIds);
    const { model, view } = await this.dataTableService.getModelAndView(
      context,
      param,
    );
    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);

    const column = await this.dataTableService.getColumn(context, param);

    // A many-to-one / belongs-to / one-to-one field holds one record; a second
    // target would silently replace the first.
    const targetCount = new Set(normalizedRefRowIds).size;
    if (
      targetCount > 1 &&
      [
        RelationTypes.BELONGS_TO,
        RelationTypes.MANY_TO_ONE,
        RelationTypes.ONE_TO_ONE,
      ].includes(
        (await column.getColOptions<LinkToAnotherRecordColumn>())
          ?.type as RelationTypes,
      )
    ) {
      NcError.get(context).unprocessableEntity(
        `Field "${column.title}" links at most one record, but ${targetCount} were given.`,
      );
    }

    await runLinkWrite(
      {
        context,
        source,
        trx: param.trx,
        prepare: () => warmLinkWriteMeta(context, model.id, column),
      },
      async (trx) => {
        const baseModel = await Model.getBaseModelSQL(context, {
          id: model.id,
          viewId: view?.id,
          dbDriver: await NcConnectionMgrv2.get(source),
          transaction: trx,
        });

        await baseModel.model.getColumns();

        const fireLinkHooks = await captureLinkHookRowsForColumn({
          baseModel,
          column,
          rowId: param.rowId,
          refRowIds: normalizedRefRowIds,
          linkedRefRowIds: normalizedRefRowIds,
          req: param.cookie,
        });

        await LTARColsUpdater({
          baseModel,
          logger: this.logger,
        }).updateLTARCol({
          linkDataPayload: {
            data: [
              {
                rowId: param.rowId,
                links: Array.isArray(normalizedRefRowIds)
                  ? normalizedRefRowIds
                  : [normalizedRefRowIds],
              },
            ],
          },
          col: column,
          cookie: param.cookie,
          trx: baseModel.dbDriver,
        });

        // Waits for the commit when in a transaction
        fireLinkHooks();
      },
    );

    return { success: true };
  }

  async nestedUnlink(
    context: NcContext,
    param: {
      modelId: string;
      columnId: string;
      rowId: string;
      refRowIds:
        | string
        | string[]
        | number
        | number[]
        | Record<string, any>
        | Record<string, any>[];
      query?: any;
      cookie?: any;
      viewId?: string;
      /** Joins this transaction; the caller commits. */
      trx?: Knex.Transaction;
    },
  ): Promise<{ success: boolean }> {
    // Normalize the input to the expected format
    const normalizedRefRowIds = this.normalizeRefRowIds(param.refRowIds);

    await this.dataTableService.nestedUnlink(context, {
      modelId: param.modelId,
      rowId: param.rowId,
      columnId: param.columnId,
      refRowIds: normalizedRefRowIds,
      query: param.query || {},
      cookie: param.cookie,
      viewId: param.viewId,
      trx: param.trx,
    });

    return { success: true };
  }
}

/**
 * Computed fields named in a write payload. The data layer skips them without
 * a word, so the response names them.
 */
function computedFieldsIn(records: unknown, columns: Column[]): string[] {
  const titles = new Set<string>();
  for (const record of Array.isArray(records) ? records : [records]) {
    const fields = (record as { fields?: Record<string, unknown> })?.fields;
    if (!fields || typeof fields !== 'object') continue;
    for (const key of Object.keys(fields)) {
      const column =
        columns.find((c) => c.id === key) ??
        columns.find((c) => c.title === key) ??
        columns.find((c) => c.column_name === key);
      if (column && isVirtualCol(column) && !isLinksOrLTAR(column)) {
        titles.add(column.title);
      }
    }
  }
  return [...titles];
}

function withIgnoredFields<T extends { records: unknown[] }>(
  result: T & { warnings?: string[] },
  ignored: string[],
): T & { warnings?: string[]; ignored_fields?: string[] } {
  if (!ignored.length) return result;
  return {
    ...result,
    ignored_fields: ignored,
    warnings: [
      ...(result.warnings ?? []),
      `Computed fields were not written: ${ignored.join(', ')}. ` +
        'NocoDB calculates their values.',
    ],
  };
}

/**
 * The data layer matches each column by column_name, then title, then id, one
 * column at a time, so a key that is one field's title (or id) and another
 * field's column_name writes both. Re-key such a key to the id of the field it
 * names.
 */
function rekeyAmbiguousFields(
  fields: Record<string, unknown>,
  columns: Column[],
): Record<string, unknown> {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    return fields;
  }
  let rekeyed = fields;
  for (const key of Object.keys(fields)) {
    const named =
      columns.find((c) => c.id === key) ?? columns.find((c) => c.title === key);
    if (
      !named ||
      named.id === key ||
      !columns.some((c) => c !== named && c.column_name === key)
    ) {
      continue;
    }
    if (rekeyed === fields) rekeyed = { ...fields };
    rekeyed[named.id] = rekeyed[key];
    delete rekeyed[key];
  }
  return rekeyed;
}

function dropDisabledFilters(filters: Filter[]): Filter[] {
  return filters
    .filter(
      (filter) => filter && filter.enabled !== false && filter.enabled !== 0,
    )
    .map((filter) =>
      filter.is_group
        ? ({
            ...filter,
            children: dropDisabledFilters(filter.children ?? []),
          } as Filter)
        : filter,
    );
}

/** What makes two keyed writes the same request: table, view, body, result-shaping flags. */
function writeFingerprint(param: {
  modelId: string;
  viewId?: string;
  body?: unknown;
  queryRecords?: unknown;
  cookie?: { query?: Record<string, unknown> };
}) {
  const query = param.cookie?.query ?? {};
  return {
    modelId: param.modelId,
    viewId: param.viewId,
    body: param.body,
    queryRecords: param.queryRecords,
    typecast: query.typecast,
    linksAsLtar: query[QUERY_STRING_LINKS_AS_LTAR],
    fieldIdOnResult: query[QUERY_STRING_FIELD_ID_ON_RESULT],
  };
}
