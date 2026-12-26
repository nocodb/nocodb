import { Injectable, Logger } from '@nestjs/common';
import {
  isLinksOrLTAR,
  isLinkV2,
  NcSDKError,
  NcSDKErrorV2,
  ViewTypes,
} from 'nocodb-sdk';
import { NcApiVersion } from 'nocodb-sdk';
import type { BaseModelSqlv2 } from '~/db/BaseModelSqlv2';
import type { PathParams } from '~/helpers/dataHelpers';
import type { Filter, LinkToAnotherRecordColumn } from '~/models';
import { NcContext } from '~/interface/config';
import { NcBaseError, NcError } from '~/helpers/catchError';
import {
  assertLinkColOptions,
  getViewAndModelByAliasOrId,
} from '~/helpers/dataHelpers';
import {
  restrictNestedLinkQuery,
  restrictNestedLinkQueryForColumn,
} from '~/helpers/nestedLinkQueryHelpers';
import { isSameGroupKey } from '~/helpers/groupKeyHelpers';
import { hasLimitedLinkTargetAccess } from '~/helpers/tableHelpers';
import { LIST_ARG_ALIASES } from '~/helpers/listArgAliases';
import { parseFilterArrJson } from '~/helpers/filterArrJsonHelper';
import getAst from '~/helpers/getAst';
import { PagedResponseImpl } from '~/helpers/PagedResponse';
import { Base, Column, FormView, Model, Source, View } from '~/models';
import { nocoExecute } from '~/utils';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { QUERY_STRING_FIELD_ID_ON_RESULT } from '~/constants';
import { TraceCommand } from '~/decorators/trace-command.decorator';
import { OperationName } from '~/command-registry/op-names';
import { QueryAbortedError } from '~/db/queryGuard';

const LINK_PICKER_QUERY_KEYS = [
  'limit',
  'l',
  'offset',
  'o',
  'page',
  'p',
  'linkColumnId',
  'linkBaseId',
  'linkRowData',
];

@Injectable()
export class DatasService {
  protected logger = new Logger(DatasService.name);

  constructor() {}

  async dataList(
    context: NcContext,
    param: (PathParams | { view?: View; model: Model }) & {
      query: any;
      disableOptimization?: boolean;
      ignorePagination?: boolean;
      limitOverride?: number;
      throwErrorIfInvalidParams?: boolean;
      getHiddenColumns?: boolean;
      includeSortAndFilterColumns?: boolean;
      includeRowColorColumns?: boolean;
      includeButtonFilterColumns?: boolean;
      apiVersion?: NcApiVersion;
      ignoreViewFilterAndSort?: boolean;
      baseModel?: BaseModelSqlv2;
      skipSortBasedOnOrderCol?: boolean;
      customConditions?: Filter[];
    },
  ) {
    let { model, view } = param as { view?: View; model?: Model };

    if (!model) {
      const modelAndView = await getViewAndModelByAliasOrId(
        context,
        param as PathParams,
      );
      model = modelAndView.model;
      view = modelAndView.view;
    }

    let restrictedQuery: Record<string, any> | null = null;

    // check for linkColumnId query param and handle it
    if (param.query.linkColumnId) {
      const linkColumn = await Column.get<LinkToAnotherRecordColumn>(context, {
        colId: param.query.linkColumnId,
      });

      if (
        !linkColumn ||
        !isLinksOrLTAR(linkColumn) ||
        !linkColumn.colOptions ||
        linkColumn.colOptions.fk_related_model_id !== model.id
      ) {
        NcError.get(context).fieldNotFound(param.query?.linkColumnId, {
          customMessage: `Link column with id ${param.query.linkColumnId} not found`,
        });
      }

      if (linkColumn.colOptions?.fk_target_view_id) {
        view = await View.get(context, linkColumn.colOptions.fk_target_view_id);
      }

      restrictedQuery = await this.restrictLinkPickerQuery(
        context,
        linkColumn,
        model,
        param.query,
        { optimised: false },
      );
    }

    return await this.getDataList(context, {
      model,
      view,
      query: restrictedQuery ?? param.query,
      throwErrorIfInvalidParams: true,
      ignorePagination: param.ignorePagination,
      limitOverride: param.limitOverride,
      getHiddenColumns: !restrictedQuery && param.getHiddenColumns,
      apiVersion: param.apiVersion,
      includeSortAndFilterColumns:
        !restrictedQuery && param.includeSortAndFilterColumns,
      includeRowColorColumns: !restrictedQuery && param.includeRowColorColumns,
      includeButtonFilterColumns:
        !restrictedQuery && param.includeButtonFilterColumns,
      ignoreViewFilterAndSort: param.ignoreViewFilterAndSort,
      baseModel: param.baseModel,
      customConditions: param.customConditions,
    });
  }

  /**
   * The new-record link picker reads the related table directly, so it must
   * expose what the existing-record picker on the same fetch path does:
   *  - optimised path: restrict iff the user lacks access to the related table;
   *  - unoptimised path: also restrict any cross-base link (pk/pv-only fetcher).
   * When restricted, rebuilds the query from an allow-list (pagination,
   * linkRowData, where/sort stripped to exposed columns) and pins `fields` to
   * pk + display value. Returns `null` when unrestricted.
   */
  protected async restrictLinkPickerQuery(
    context: NcContext,
    linkColumn: Column<LinkToAnotherRecordColumn>,
    model: Model,
    query: Record<string, any>,
    { optimised }: { optimised: boolean },
  ): Promise<Record<string, any> | null> {
    const colOptions = linkColumn.colOptions;
    // Related base's own context — its permissions, not the request base's.
    const { refContext } = colOptions.getRelContext();
    const hasLimitedAccess = await hasLimitedLinkTargetAccess(
      context,
      colOptions,
      model.id,
    );

    if (!hasLimitedAccess && (optimised || !colOptions.isCrossBaseLink())) {
      return null;
    }

    const restricted: Record<string, any> = {};
    for (const key of [
      ...LINK_PICKER_QUERY_KEYS,
      ...LIST_ARG_ALIASES.where,
      ...LIST_ARG_ALIASES.sort,
    ]) {
      if (query?.[key] !== undefined) restricted[key] = query[key];
    }

    await restrictNestedLinkQuery(context, colOptions, model, restricted, {
      hasLimitedAccess: true,
    });

    const columns = await Column.list(refContext, { fk_model_id: model.id });
    restricted.fields = columns
      .filter(
        (c) => c.pk || c.pv || c.id === colOptions.fk_display_value_column_id,
      )
      .map((c) => c.title);

    return restricted;
  }

  async dataFindOne(context: NcContext, param: PathParams & { query: any }) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);
    return await this.getFindOne(context, { model, view, query: param.query });
  }

  async dataGroupBy(context: NcContext, param: PathParams & { query: any }) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);
    return await this.getDataGroupBy(context, {
      model,
      view,
      query: param.query,
    });
  }

  async dataGroupByCount(
    context: NcContext,
    param: PathParams & { query: any },
  ) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);
    return await this.getDataGroupByCount(context, {
      model,
      view,
      query: param.query,
    });
  }

  async dataCount(context: NcContext, param: PathParams & { query: any }) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const countArgs: any = { ...param.query, throwErrorIfInvalidParams: true };
    countArgs.filterArr = parseFilterArrJson(context, countArgs.filterArrJson);

    const count: number = await baseModel.count(countArgs);

    return { count };
  }

  @TraceCommand(OperationName.recordInsert)
  async dataInsert(
    context: NcContext,
    param: PathParams & {
      body: unknown;
      cookie: any;
      disableOptimization?: boolean;
      query: any;
    },
  ) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);

    // Check form scheduling restrictions
    if (view?.type === ViewTypes.FORM) {
      await FormView.validateFormScheduling(context, view.id);
    }

    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    return await baseModel.nestedInsert(
      param.body,
      param.cookie,
      null,
      param?.query,
    );
  }

  @TraceCommand(OperationName.recordUpdate)
  async dataUpdate(
    context: NcContext,
    param: PathParams & {
      body: unknown;
      cookie: any;
      rowId: string;
      disableOptimization?: boolean;
    },
  ) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);
    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    return await baseModel.updateByPk(
      param.rowId,
      param.body,
      null,
      param.cookie,
      param.disableOptimization,
      { typecast: (param.cookie?.query?.typecast ?? '') === 'true' },
    );
  }

  @TraceCommand(OperationName.recordDelete)
  async dataDelete(
    context: NcContext,
    param: PathParams & { rowId: string; cookie: any },
  ) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);
    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);
    const baseModel = await Model.getBaseModelSQL(context, {
      model,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    // delByPk cleans up link references itself (mm junction rows are deleted,
    // hm child FKs are nulled — see shouldCascadeLinkCleanup), the same as for
    // meta bases and the v3/data-table delete paths. The old external-only
    // hasLTARData guard predated that cascade logic and only ever fired once
    // external-source links became real LTAR, blocking deletes that internal
    // bases allow. Drop it so external behaves consistently.
    return await baseModel.delByPk(param.rowId, null, param.cookie);
  }

  async getDataList(
    context: NcContext,
    param: {
      model: Model;
      view?: View;
      query: any;
      baseModel?: BaseModelSqlv2;
      throwErrorIfInvalidParams?: boolean;
      ignoreViewFilterAndSort?: boolean;
      ignorePagination?: boolean;
      limitOverride?: number;
      customConditions?: Filter[];
      getHiddenColumns?: boolean;
      apiVersion?: NcApiVersion;
      includeSortAndFilterColumns?: boolean;
      includeRowColorColumns?: boolean;
      includeButtonFilterColumns?: boolean;
      skipSortBasedOnOrderCol?: boolean;
      /** Serve the system order column (client caches sort live inserts by it). */
      extractOrderColumn?: boolean;
    },
  ) {
    const {
      model,
      view: view,
      query = {},
      ignoreViewFilterAndSort = false,
      includeSortAndFilterColumns = false,
      skipSortBasedOnOrderCol = false,
      apiVersion,
    } = param;

    const source = await Source.get(context, model.source_id);

    const baseModel =
      param.baseModel ||
      (await Model.getBaseModelSQL(context, {
        id: model.id,
        viewId: view?.id,
        dbDriver: await NcConnectionMgrv2.get(source),
        source,
      }));

    const { ast, dependencyFields } = await getAst(context, {
      model,
      query,
      view: view,
      throwErrorIfInvalidParams: param.throwErrorIfInvalidParams,
      getHiddenColumn: param.getHiddenColumns,
      apiVersion,
      includeSortAndFilterColumns: includeSortAndFilterColumns,
      includeRowColorColumns: param.includeRowColorColumns,
      includeButtonFilterColumns: param.includeButtonFilterColumns,
      extractOrderColumn: param.extractOrderColumn,
      skipSubstitutingColumnIds:
        query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
    });

    const listArgs: any = dependencyFields;
    try {
      listArgs.filterArr = JSON.parse(listArgs.filterArrJson);
    } catch (e) {}
    try {
      listArgs.sortArr = JSON.parse(listArgs.sortArrJson);
    } catch (e) {}

    listArgs.customConditions = param.customConditions;

    const [count, data] = await Promise.all([
      apiVersion === NcApiVersion.V3 && query.excludeCount === true
        ? undefined
        : baseModel.count(listArgs, false, param.throwErrorIfInvalidParams),
      (async () => {
        let data = [];
        try {
          data = await nocoExecute(
            ast,
            await baseModel.list(
              { ...listArgs, apiVersion: param.apiVersion },
              {
                ignoreViewFilterAndSort,
                throwErrorIfInvalidParams: param.throwErrorIfInvalidParams,
                ignorePagination: param.ignorePagination,
                limitOverride: param.limitOverride,
                skipSubstitutingColumnIds:
                  context.api_version === NcApiVersion.V3 &&
                  query?.[QUERY_STRING_FIELD_ID_ON_RESULT] === 'true',
                skipSortBasedOnOrderCol,
              },
            ),
            {},
            listArgs,
          );
        } catch (e) {
          // the SDK's filter/sort parse errors are client errors (422)
          if (
            e instanceof NcBaseError ||
            e instanceof NcSDKError ||
            e instanceof NcSDKErrorV2
          )
            throw e;
          if (e instanceof QueryAbortedError) throw e;
          this.logger.error(`Error fetching data: ${e?.message}`, e?.stack);
          NcError.get(context).internalServerError(
            'Please check server log for more details',
          );
        }
        return data;
      })(),
    ]);
    return new PagedResponseImpl(data, {
      ...query,
      ...(param.limitOverride ? { limitOverride: param.limitOverride } : {}),
      count,
    });
  }

  async getFindOne(
    context: NcContext,
    param: { model: Model; view: View; query: any },
  ) {
    const { model, view, query = {} } = param;

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const args: any = { ...query };
    try {
      args.filterArr = JSON.parse(args.filterArrJson);
    } catch (e) {}
    try {
      args.sortArr = JSON.parse(args.sortArrJson);
    } catch (e) {}

    const { ast, dependencyFields } = await getAst(context, {
      model,
      query: args,
      view,
    });

    const data = await baseModel.findOne({ ...args, ...dependencyFields });
    return data ? await nocoExecute(ast, data, {}, dependencyFields) : {};
  }

  async getDataGroupBy(
    context: NcContext,
    param: { model: Model; view?: View; query?: any },
  ) {
    const { model, view, query = {} } = param;

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const listArgs: any = { ...query };

    try {
      listArgs.filterArr = JSON.parse(listArgs.filterArrJson);
    } catch (e) {}
    try {
      listArgs.sortArr = JSON.parse(listArgs.sortArrJson);
    } catch (e) {}

    const data = await baseModel.groupBy(listArgs);
    // A split list already holds every group: counting would run it again.
    const count = data.some((r) => '__nc_split_id' in r)
      ? data.length
      : await baseModel.groupByCount(listArgs);

    return new PagedResponseImpl(data, {
      ...query,
      count,
    });
  }

  async getDataGroupByCount(
    context: NcContext,
    param: { model: Model; view: View; query?: any },
  ) {
    const { model, view, query = {} } = param;

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const listArgs: any = { ...query };

    try {
      listArgs.filterArr = JSON.parse(listArgs.filterArrJson);
    } catch (e) {}
    try {
      listArgs.sortArr = JSON.parse(listArgs.sortArrJson);
    } catch (e) {}

    return await baseModel.groupByCount(listArgs);
  }

  async dataRead(
    context: NcContext,
    param: PathParams & {
      query: any;
      rowId: string;
      disableOptimization?: boolean;
      getHiddenColumn?: boolean;
    },
  ) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });
    const row = await baseModel.readByPk(param.rowId, false, param.query, {
      getHiddenColumn: param.getHiddenColumn,
    });

    if (!row) {
      NcError.get(context).recordNotFound(param.rowId);
    }

    return row;
  }

  async dataExist(
    context: NcContext,
    param: PathParams & { rowId: string; query: any },
  ) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    return await baseModel.exist(param.rowId);
  }

  // todo: Handle the error case where view doesnt belong to model
  async groupedDataList(
    context: NcContext,
    param: PathParams & { query: any; columnId: string },
  ) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);
    const groupedData = await this.getGroupedDataList(context, {
      model,
      view,
      query: param.query,
      columnId: param.columnId,
    });
    return groupedData;
  }

  async getGroupedDataList(
    context: NcContext,
    param: {
      model;
      /** Optional — view-less callers (interface pages) scope via query.filterArrJson. */
      view?: View;
      query: any;
      columnId: string;
    },
  ) {
    const { model, view, query = {} } = param;

    const source = await Source.get(context, model.source_id);

    // Use singleQueryGroupedList for PostgreSQL to avoid nocoExecute
    // It handles nested columns/rollups directly in SQL
    if (source.type === 'pg' && param.query?.opt === 'true') {
      const { dependencyFields } = await getAst(context, {
        model,
        query,
        view,
        includeRowColorColumns: query.include_row_color === 'true',
        includeButtonFilterColumns:
          query.include_button_filter_columns === 'true',
      });

      const listArgs: any = { ...dependencyFields };
      try {
        listArgs.filterArr = JSON.parse(listArgs.filterArrJson);
      } catch (e) {}
      try {
        listArgs.sortArr = JSON.parse(listArgs.sortArrJson);
      } catch (e) {}
      try {
        listArgs.options = JSON.parse(listArgs.optionsArrJson);
      } catch (e) {}

      const baseModel = await Model.getBaseModelSQL(context, {
        id: model.id,
        viewId: view?.id,
        dbDriver: await NcConnectionMgrv2.get(source),
        source,
      });

      // Run both queries in parallel for better performance
      const [groupedData, countArr] = await Promise.all([
        await baseModel.groupedList({
          ...listArgs,
          groupColumnId: param.columnId,
          includeRowColorColumns: query.include_row_color === 'true',
          includeButtonFilterColumns:
            query.include_button_filter_columns === 'true',
        }),
        baseModel.groupedListCount({
          ...listArgs,
          groupColumnId: param.columnId,
        }),
      ]);

      return groupedData.map((item) => {
        const count =
          countArr.find((countItem: any) =>
            isSameGroupKey(countItem.key, item.key),
          )?.count ?? 0;

        return {
          ...item,
          value: new PagedResponseImpl(item.value, {
            ...query,
            count: count,
          }),
        };
      });
    }

    // Fallback to original implementation for non-PostgreSQL databases
    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const { ast, dependencyFields } = await getAst(context, {
      model,
      query: { ...query },
      view,
      includeRowColorColumns: query?.include_row_color === 'true',
      includeButtonFilterColumns:
        query?.include_button_filter_columns === 'true',
    });

    const listArgs: any = { ...dependencyFields };
    try {
      listArgs.filterArr = JSON.parse(listArgs.filterArrJson);
    } catch (e) {}
    try {
      listArgs.sortArr = JSON.parse(listArgs.sortArrJson);
    } catch (e) {}
    try {
      listArgs.options = JSON.parse(listArgs.optionsArrJson);
    } catch (e) {}

    let data = [];

    const groupedData = await baseModel.groupedList({
      ...listArgs,
      groupColumnId: param.columnId,
      includeRowColorColumns: query?.include_row_color === 'true',
      includeButtonFilterColumns:
        query?.include_button_filter_columns === 'true',
    });
    data = await nocoExecute({ key: 1, value: ast }, groupedData, {}, listArgs);
    const countArr = await baseModel.groupedListCount({
      ...listArgs,
      groupColumnId: param.columnId,
    });
    data = data.map((item) => {
      // todo: use map to avoid loop
      const count =
        countArr.find((countItem: any) =>
          isSameGroupKey(countItem.key, item.key),
        )?.count ?? 0;

      item.value = new PagedResponseImpl(item.value, {
        ...query,
        count: count,
      });
      return item;
    });

    return data;
  }

  async dataListByViewId(
    context: NcContext,
    param: { viewId: string; query: any; apiVersion?: NcApiVersion },
  ) {
    const view = await View.get(context, param.viewId);

    const model = await Model.getByIdOrName(context, {
      id: view?.fk_model_id || param.viewId,
    });

    if (!model)
      NcError.get(context).tableNotFound(view?.fk_model_id || param.viewId);

    return await this.getDataList(context, {
      model,
      view,
      query: param.query,
      apiVersion: param.apiVersion,
    });
  }

  async mmList(
    context: NcContext,
    param: {
      viewId: string;
      colId: string;
      query: any;
      rowId: string;
    },
  ) {
    // NOTE: view-hidden columns stay queryable here and in the sibling
    // nested-link methods below — field visibility is the column-level ACL,
    // not view `show`, so we do NOT strip where/sort just because a column is
    // hidden in the view (see the DESIGN NOTE in public-datas.service.ts).
    // The `restrictNestedLinkQueryForColumn` calls below are a SEPARATE
    // boundary: they gate on cross-base / no-visibility-access related tables,
    // not on view `show`.
    const view = await View.get(context, param.viewId);

    const model = await Model.getByIdOrName(context, {
      id: view?.fk_model_id || param.viewId,
    });

    if (!model)
      NcError.get(context).tableNotFound(view?.fk_model_id || param.viewId);

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const column = await Column.get(context, { colId: param.colId });

    await assertLinkColOptions(context, column);

    // Strip caller-supplied where/sort references to columns the link doesn't
    // expose (cross-base / visibility-limited related tables). Mutates
    // `param.query`, which both the data fetch and the count read from.
    await restrictNestedLinkQueryForColumn(context, column, param.query);

    const key = `${model.title}List`;
    const requestObj: any = {
      [key]: 1,
    };

    const data = (
      await nocoExecute(
        requestObj,
        {
          [key]: async (args) => {
            return await baseModel.mmList(
              {
                colId: param.colId,
                parentId: param.rowId,
              },
              args,
            );
          },
        },
        {},

        { nested: { [key]: param.query } },
      )
    )?.[key];

    const count: any = await baseModel.mmListCount(
      {
        colId: param.colId,
        parentId: param.rowId,
      },
      param.query,
    );

    return new PagedResponseImpl(data, {
      count,
      ...param.query,
    });
  }

  async mmExcludedList(
    context: NcContext,
    param: {
      viewId: string;
      colId: string;
      query: any;
      rowId: string;
    },
  ) {
    const view = await View.get(context, param.viewId);

    const model = await Model.getByIdOrName(context, {
      id: view?.fk_model_id || param.viewId,
    });

    if (!model)
      NcError.get(context).tableNotFound(view?.fk_model_id || param.viewId);

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const column = await Column.get(context, { colId: param.colId });

    await assertLinkColOptions(context, column);

    // Strip caller-supplied where/sort references to columns the link doesn't
    // expose (cross-base / visibility-limited related tables — NOT the view-`show`
    // dimension, which stays queryable). The excluded (link-picker) fetch is
    // `pkAndPvOnly`-restricted just like the linked list, so an unsanitized
    // predicate on a non-exposed column is the same one-bit oracle — over the
    // *unlinked* rows here. Mutates `param.query`, which both the data fetch and
    // the count read from.
    await restrictNestedLinkQueryForColumn(context, column, param.query);

    const key = 'List';
    const requestObj: any = {
      [key]: 1,
    };

    const data = (
      await nocoExecute(
        requestObj,
        {
          [key]: async (args) => {
            return await baseModel.getMmChildrenExcludedList(
              {
                colId: param.colId,
                pid: param.rowId,
              },
              args,
            );
          },
        },
        {},

        { nested: { [key]: param.query } },
      )
    )?.[key];

    const count = await baseModel.getMmChildrenExcludedListCount(
      {
        colId: param.colId,
        pid: param.rowId,
      },
      param.query,
    );

    return new PagedResponseImpl(data, {
      count,
      ...param.query,
    });
  }

  async hmExcludedList(
    context: NcContext,
    param: {
      viewId: string;
      colId: string;
      query: any;
      rowId: string;
    },
  ) {
    const view = await View.get(context, param.viewId);

    const model = await Model.getByIdOrName(context, {
      id: view?.fk_model_id || param.viewId,
    });

    if (!model)
      NcError.get(context).tableNotFound(view?.fk_model_id || param.viewId);

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const column = await Column.get(context, { colId: param.colId });

    await assertLinkColOptions(context, column);

    // Strip caller-supplied where/sort references to columns the link doesn't
    // expose (cross-base / visibility-limited related tables — NOT the view-`show`
    // dimension, which stays queryable). The excluded (link-picker) fetch is
    // `pkAndPvOnly`-restricted just like the linked list, so an unsanitized
    // predicate on a non-exposed column is the same one-bit oracle — over the
    // *unlinked* rows here. Mutates `param.query`, which both the data fetch and
    // the count read from.
    await restrictNestedLinkQueryForColumn(context, column, param.query);

    const key = 'List';
    const requestObj: any = {
      [key]: 1,
    };

    const data = (
      await nocoExecute(
        requestObj,
        {
          [key]: async (args) => {
            return await baseModel.getHmChildrenExcludedList(
              {
                colId: param.colId,
                pid: param.rowId,
              },
              args,
            );
          },
        },
        {},

        { nested: { [key]: param.query } },
      )
    )?.[key];

    const count = await baseModel.getHmChildrenExcludedListCount(
      {
        colId: param.colId,
        pid: param.rowId,
      },
      param.query,
    );

    return new PagedResponseImpl(data, {
      count,
      ...param.query,
    });
  }

  async btExcludedList(
    context: NcContext,
    param: {
      viewId: string;
      colId: string;
      query: any;
      rowId: string;
    },
  ) {
    const view = await View.get(context, param.viewId);

    const model = await Model.getByIdOrName(context, {
      id: view?.fk_model_id || param.viewId,
    });

    if (!model)
      return NcError.get(context).tableNotFound(
        view?.fk_model_id || param.viewId,
      );

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const column = await Column.get(context, { colId: param.colId });

    await assertLinkColOptions(context, column);

    // Strip caller-supplied where/sort references to columns the link doesn't
    // expose (cross-base / visibility-limited related tables — NOT the view-`show`
    // dimension, which stays queryable). The excluded (link-picker) fetch is
    // `pkAndPvOnly`-restricted just like the linked list, so an unsanitized
    // predicate on a non-exposed column is the same one-bit oracle — over the
    // *unlinked* rows here. Mutates `param.query`, which both the data fetch and
    // the count read from.
    await restrictNestedLinkQueryForColumn(context, column, param.query);

    const key = 'List';
    const requestObj: any = {
      [key]: 1,
    };

    const data = (
      await nocoExecute(
        requestObj,
        {
          [key]: async (args) => {
            return await baseModel.getBtChildrenExcludedList(
              {
                colId: param.colId,
                cid: param.rowId,
              },
              args,
            );
          },
        },
        {},

        { nested: { [key]: param.query } },
      )
    )?.[key];

    const count = await baseModel.getBtChildrenExcludedListCount(
      {
        colId: param.colId,
        cid: param.rowId,
      },
      param.query,
    );

    return new PagedResponseImpl(data, {
      count,
      ...param.query,
    });
  }

  async ooExcludedList(
    context: NcContext,
    param: {
      viewId: string;
      colId: string;
      query: any;
      rowId: string;
    },
  ) {
    const view = await View.get(context, param.viewId);

    const model = await Model.getByIdOrName(context, {
      id: view?.fk_model_id || param.viewId,
    });

    if (!model)
      NcError.get(context).tableNotFound(view?.fk_model_id || param.viewId);

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const column = await Column.get(context, { colId: param.colId });

    await assertLinkColOptions(context, column);

    // Strip caller-supplied where/sort references to columns the link doesn't
    // expose (cross-base / visibility-limited related tables — NOT the view-`show`
    // dimension, which stays queryable). The excluded (link-picker) fetch is
    // `pkAndPvOnly`-restricted just like the linked list, so an unsanitized
    // predicate on a non-exposed column is the same one-bit oracle — over the
    // *unlinked* rows here. Mutates `param.query`, which both the data fetch and
    // the count read from.
    await restrictNestedLinkQueryForColumn(context, column, param.query);

    const key = 'List';
    const requestObj: any = {
      [key]: 1,
    };

    let data;
    let count;

    if (isLinkV2(column)) {
      data = (
        await nocoExecute(
          requestObj,
          {
            [key]: async (args) => {
              return await baseModel.getMmChildrenExcludedList(
                {
                  colId: param.colId,
                  pid: param.rowId,
                },
                args,
              );
            },
          },
          {},

          { nested: { [key]: param.query } },
        )
      )?.[key];

      count = await baseModel.getMmChildrenExcludedListCount(
        {
          colId: param.colId,
          pid: param.rowId,
        },
        param.query,
      );
    } else {
      data = (
        await nocoExecute(
          requestObj,
          {
            [key]: async (args) => {
              return await baseModel.getExcludedOneToOneChildrenList(
                {
                  colId: param.colId,
                  cid: param.rowId,
                },
                args,
              );
            },
          },
          {},

          { nested: { [key]: param.query } },
        )
      )?.[key];

      count = await baseModel.countExcludedOneToOneChildren(
        {
          colId: param.colId,
          cid: param.rowId,
        },
        param.query,
      );
    }

    return new PagedResponseImpl(data, {
      count,
      ...param.query,
    });
  }

  async hmList(
    context: NcContext,
    param: {
      viewId: string;
      colId: string;
      query: any;
      rowId: string;
    },
  ) {
    const view = await View.get(context, param.viewId);

    const model = await Model.getByIdOrName(context, {
      id: view?.fk_model_id || param.viewId,
    });

    if (!model)
      NcError.get(context).tableNotFound(view?.fk_model_id || param.viewId);

    const source = await Source.get(context, model.source_id);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    const column = await Column.get(context, { colId: param.colId });

    await assertLinkColOptions(context, column);

    // Strip caller-supplied where/sort references to columns the link doesn't
    // expose (cross-base / visibility-limited related tables — NOT the view-`show`
    // dimension, which stays queryable). Mutates `param.query`, which both the
    // data fetch and the count read from.
    await restrictNestedLinkQueryForColumn(context, column, param.query);

    const key = `${model.title}List`;
    const requestObj: any = {
      [key]: 1,
    };

    const data = (
      await nocoExecute(
        requestObj,
        {
          [key]: async (args) => {
            return await baseModel.hmList(
              {
                colId: param.colId,
                id: param.rowId,
              },
              args,
            );
          },
        },
        {},
        { nested: { [key]: param.query } },
      )
    )?.[key];

    const count = await baseModel.hmListCount(
      {
        colId: param.colId,
        id: param.rowId,
      },
      param.query,
    );

    return new PagedResponseImpl(data, {
      totalRows: count,
    } as any);
  }

  async dataReadByViewId(
    context: NcContext,
    param: { viewId: string; rowId: string; query: any },
  ) {
    try {
      const model = await Model.getByIdOrName(context, {
        id: param.viewId,
      });
      if (!model) NcError.get(context).tableNotFound(param.viewId);

      const source = await Source.get(context, model.source_id);

      const baseModel = await Model.getBaseModelSQL(context, {
        id: model.id,
        dbDriver: await NcConnectionMgrv2.get(source),
        source,
      });

      const { ast, dependencyFields } = await getAst(context, {
        model,
        query: param.query,
      });

      return await nocoExecute(
        ast,
        await baseModel.readByPk(param.rowId, false),
        {},
        dependencyFields,
      );
    } catch (e) {
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      this.logger.error('Please check server log for more details', e);
      NcError.get(context).internalServerError(
        'Please check server log for more details',
      );
    }
  }

  async dataInsertByViewId(
    context: NcContext,
    param: { viewId: string; body: any; cookie: any },
  ) {
    const model = await Model.getByIdOrName(context, {
      id: param.viewId,
    });
    if (!model) return NcError.get(context).tableNotFound(param.viewId);

    // Check form scheduling restrictions
    const view = await View.get(context, param.viewId);
    if (view?.type === ViewTypes.FORM) {
      await FormView.validateFormScheduling(context, param.viewId);
    }

    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    return await baseModel.insert(param.body, null, param.cookie);
  }

  async dataUpdateByViewId(
    context: NcContext,
    param: {
      viewId: string;
      rowId: string;
      body: any;
      cookie: any;
    },
  ) {
    const model = await Model.getByIdOrName(context, {
      id: param.viewId,
    });
    if (!model) NcError.get(context).tableNotFound(param.viewId);

    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    return await baseModel.updateByPk(
      param.rowId,
      param.body,
      null,
      param.cookie,
    );
  }

  async dataDeleteByViewId(
    context: NcContext,
    param: {
      viewId: string;
      rowId: string;
      cookie: any;
    },
  ) {
    const model = await Model.getByIdOrName(context, {
      id: param.viewId,
    });
    if (!model) NcError.get(context).tableNotFound(param.viewId);

    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    return await baseModel.delByPk(param.rowId, null, param.cookie);
  }

  async relationDataDelete(
    context: NcContext,
    param: {
      viewId: string;
      colId: string;
      childId: string;
      rowId: string;
      cookie: any;
    },
  ) {
    const view = await View.get(context, param.viewId);

    const model = await Model.getByIdOrName(context, {
      id: view?.fk_model_id || param.viewId,
    });

    if (!model)
      NcError.get(context).tableNotFound(view?.fk_model_id || param.viewId);

    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    await baseModel.removeChild({
      colId: param.colId,
      childId: param.childId,
      rowId: param.rowId,
      cookie: param.cookie,
    });

    return true;
  }

  async relationDataAdd(
    context: NcContext,
    param: {
      viewId: string;
      colId: string;
      childId: string;
      rowId: string;
      cookie: any;
    },
  ) {
    const view = await View.get(context, param.viewId);

    const model = await Model.getByIdOrName(context, {
      id: view?.fk_model_id || param.viewId,
    });

    if (!model)
      NcError.get(context).tableNotFound(view?.fk_model_id || param.viewId);

    const source = await Source.get(context, model.source_id);
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
      source,
    });

    await baseModel.addChild({
      colId: param.colId,
      childId: param.childId,
      rowId: param.rowId,
      cookie: param.cookie,
    });

    return true;
  }

  async getViewAndModelFromRequestByAliasOrId(
    context: NcContext,
    req,
    // :
    // | Request<{ baseName: string; tableName: string; viewName?: string }>
    // | Request,
  ) {
    const base = await Base.getWithInfoByTitleOrId(
      context,
      req.params.baseId ?? req.params.baseName,
    );

    const model = await Model.getByAliasOrId(context, {
      base_id: base.id,
      aliasOrId: req.params.tableName,
    });
    const view =
      req.params.viewName &&
      (await View.getByTitleOrId(context, {
        titleOrId: req.params.viewName,
        fk_model_id: model.id,
      }));
    if (!model) NcError.get(context).tableNotFound(req.params.tableName);
    return { model, view };
  }

  async getColumnByIdOrName(
    context: NcContext,
    columnNameOrId: string,
    model: Model,
  ) {
    const column = (await model.getColumns()).find(
      (c) =>
        c.title === columnNameOrId ||
        c.id === columnNameOrId ||
        c.column_name === columnNameOrId,
    );

    if (!column) NcError.get(context).fieldNotFound(columnNameOrId);

    return column;
  }
}
