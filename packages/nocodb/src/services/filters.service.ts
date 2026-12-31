import RowColorCondition from 'src/models/RowColorCondition';
import { Injectable, Logger } from '@nestjs/common';
import {
  AppEvents,
  comparisonOpList,
  EventType,
  MetaEventType,
} from 'nocodb-sdk';
import type { FilterReqType, FilterType, UITypes, UserType } from 'nocodb-sdk';
import type { NcRequest } from '~/interface/config';
import type { ViewWebhookManager } from '~/utils/view-webhook-manager';
import { MetaService } from '~/meta/meta.service';
import { NcContext } from '~/interface/config';
import { ViewWebhookManagerBuilder } from '~/utils/view-webhook-manager';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { MetaDependencyEventHandler } from '~/services/meta-dependency/event-handler.service';
import { validatePayload } from '~/helpers';
import { NcError } from '~/helpers/catchError';
import { isReplay } from '~/helpers/replayScope';
import { isTableVisible } from '~/helpers/tableHelpers';
import { assertViewConfigEditable } from '~/helpers/viewLockHelpers';
import { assertDateFiltersReadable } from '~/helpers/filterVerify';
import {
  FILTER_OWNER_KEYS,
  withFilterOwner,
} from '~/helpers/filterOwnerHelpers';
import NocoSocket from '~/socket/NocoSocket';
import { Column, Filter, Hook, View } from '~/models';
import Noco from '~/Noco';
import { MetaTable } from '~/utils/globals';
import {
  assertBasePermission,
  userHasBasePermission,
} from '~/helpers/basePermission';
import { TraceCommand } from '~/decorators/trace-command.decorator';
import { OperationName } from '~/command-registry/op-names';

@Injectable()
export class FiltersService {
  protected readonly logger = new Logger(FiltersService.name);
  constructor(
    protected readonly appHooksService: AppHooksService,
    protected readonly metaDependencyEventHandler: MetaDependencyEventHandler,
  ) {}

  async hookFilterCreate(
    context: NcContext,
    param: {
      filter: FilterReqType;
      hookId: any;
      user: UserType;
      req: NcRequest;
    },
  ) {
    validatePayload('swagger.json#/components/schemas/FilterReq', param.filter);

    const hook = await Hook.get(context, param.hookId);

    if (!hook) {
      NcError.badRequest('Hook not found');
    }

    await assertDateFiltersReadable(context, [param.filter]);

    const filter = await Filter.insert(
      context,
      withFilterOwner(param.filter, { fk_hook_id: param.hookId }),
    );

    this.appHooksService.emit(AppEvents.FILTER_CREATE, {
      filter,
      hook,
      req: param.req,
      context,
    });
    return filter;
  }

  async hookFilterList(context: NcContext, param: { hookId: any }) {
    return Filter.rootFilterListByHook(context, { hookId: param.hookId });
  }

  async buttonFilterCreate(
    _context: NcContext,
    _param: {
      filter: FilterReqType;
      buttonColId: any;
      user: UserType;
      req: NcRequest;
    },
  ): Promise<any> {
    // placeholder method — button visibility conditions are an EE-only feature
    // (Business+ / licensed). EE overrides this with the real implementation.
    return null;
  }

  async buttonFilterList(context: NcContext, param: { buttonColId: string }) {
    return Filter.rootFilterListByButtonColumn(context, {
      buttonColId: param.buttonColId,
    });
  }

  async filterDelete(
    context: NcContext,
    param: { filterId: string; req: NcRequest },
    ncMeta?: MetaService,
  ) {
    if (context.schema_locked) {
      NcError.get(context).schemaLocked();
    }

    const filter = await Filter.get(context, param.filterId);

    if (!filter) {
      NcError.get(context).filterNotFound(param.filterId);
    }

    this.assertFilterOwnerEditable(context, filter, param.req);

    const parentData = await filter.extractRelatedParentMetas();

    let viewWebhookManager: ViewWebhookManager;
    if (filter.fk_view_id) {
      // includeDeleted: a trashed view keeps its lock; only the webhook needs it live.
      const view = await View.get(context, filter.fk_view_id, true, ncMeta);
      assertViewConfigEditable(context, view, param.req);
      if (view && !view.deleted) {
        viewWebhookManager = (
          await (
            await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
              view.fk_model_id,
            )
          ).withViewId(filter.fk_view_id)
        ).forUpdate();
      }
    } else if (filter.fk_row_color_condition_id) {
      const rowColorCondition = await RowColorCondition.getById(
        context,
        filter.fk_row_color_condition_id,
        ncMeta,
      );
      const view =
        rowColorCondition &&
        (await View.get(context, rowColorCondition.fk_view_id, true, ncMeta));
      assertViewConfigEditable(context, view, param.req);
      if (view && !view.deleted) {
        viewWebhookManager = (
          await (
            await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
              view.fk_model_id,
            )
          ).withViewId(rowColorCondition.fk_view_id)
        ).forUpdate();
      }
    }
    await Filter.delete(context, param.filterId);

    this.appHooksService.emit(AppEvents.FILTER_DELETE, {
      filter,
      req: param.req,
      context,
      ...parentData,
    });

    if (filter.fk_view_id) {
      await this.metaDependencyEventHandler.handleEvent(context, {
        eventType: MetaEventType.FILTER_DELETED,
        oldEntity: filter,
      });
    }

    // RLS policy filters are owner-only: not broadcast to the base.
    if (!filter.fk_rls_policy_id) {
      NocoSocket.broadcastEvent(
        context,
        {
          event: EventType.META_EVENT,
          payload: {
            action: 'filter_delete',
            payload: filter,
          },
        },
        context.socket_id,
      );
    }

    if (viewWebhookManager) {
      (
        await viewWebhookManager.withNewViewId(viewWebhookManager.getViewId())
      ).emit();
    }
    return true;
  }

  async filterCreate(
    context: NcContext,
    param: {
      filter: FilterReqType;
      viewId: string;
      user: UserType;
      req: NcRequest;
    },
  ) {
    validatePayload('swagger.json#/components/schemas/FilterReq', param.filter);

    if (param.filter.fk_column_id) {
      const column = await Column.get(context, {
        colId: param.filter.fk_column_id,
      });
      if (
        column?.colOptions?.error &&
        !(column?.colOptions as { data_error?: boolean }).data_error
      ) {
        NcError.get(context).badRequest(
          `Cannot use column '${column.title}' in filter: ${column.colOptions.error}`,
        );
      }
    }

    const view = await View.get(context, param.viewId);
    assertViewConfigEditable(context, view, param.req);

    // A form field condition names its field, which must be a column of this view's table.
    const parentColumnIds = new Set<string>();
    const collectParentColumns = (node?: FilterType) => {
      if (!node) return;
      if (node.fk_parent_column_id) {
        parentColumnIds.add(node.fk_parent_column_id);
      }
      node.children?.forEach(collectParentColumns);
    };
    collectParentColumns(param.filter as FilterType);
    for (const columnId of parentColumnIds) {
      const column = await Column.get(context, { colId: columnId });
      if (!column || column.fk_model_id !== view?.fk_model_id) {
        NcError.get(context).fieldNotFound(columnId);
      }
    }

    await assertDateFiltersReadable(context, [param.filter]);

    if (param.filter.fk_parent_id) {
      const parent = await Filter.get(context, param.filter.fk_parent_id);
      if (!parent || parent.fk_view_id !== param.viewId) {
        NcError.get(context).filterNotFound(param.filter.fk_parent_id);
      }
    }

    const viewWebhookManager: ViewWebhookManager = (
      await (
        await new ViewWebhookManagerBuilder(context).withModelId(
          view.fk_model_id,
        )
      ).withViewId(param.viewId)
    ).forUpdate();

    const { fk_parent_column_id } = param.filter as FilterType;
    const filter = await Filter.insert(
      context,
      withFilterOwner(param.filter, {
        fk_view_id: param.viewId,
        ...(fk_parent_column_id ? { fk_parent_column_id } : {}),
      }),
    );

    this.appHooksService.emit(AppEvents.FILTER_CREATE, {
      filter,
      view,
      req: param.req,
      context,
    });

    await this.metaDependencyEventHandler.handleEvent(context, {
      eventType: MetaEventType.FILTER_CREATED,
      newEntity: filter,
    });

    if (!filter.fk_rls_policy_id) {
      NocoSocket.broadcastEvent(
        context,
        {
          event: EventType.META_EVENT,
          payload: {
            action: 'filter_create',
            payload: filter,
          },
        },
        context.socket_id,
      );
    }

    if (viewWebhookManager) {
      (
        await viewWebhookManager.withNewViewId(viewWebhookManager.getViewId())
      ).emit();
    }
    return filter;
  }

  async filterUpdate(
    context: NcContext,
    param: {
      filter: FilterReqType;
      filterId: string;
      user: UserType;
      req: NcRequest;
    },
    ncMeta?: MetaService,
  ) {
    validatePayload('swagger.json#/components/schemas/FilterReq', param.filter);

    if (param.filter.fk_column_id) {
      const column = await Column.get(
        context,
        { colId: param.filter.fk_column_id },
        ncMeta,
      );
      if (
        column?.colOptions?.error &&
        !(column?.colOptions as { data_error?: boolean }).data_error
      ) {
        NcError.get(context).badRequest(
          `Cannot use column '${column.title}' in filter: ${column.colOptions.error}`,
        );
      }
    }

    const filter = await Filter.get(context, param.filterId, ncMeta);

    if (!filter) {
      NcError.get(context).filterNotFound(param.filterId);
    }

    this.assertFilterOwnerEditable(context, filter, param.req);

    // a partial update is checked as the filter it leaves behind
    await assertDateFiltersReadable(context, [
      {
        fk_column_id: filter.fk_column_id,
        comparison_op: filter.comparison_op,
        comparison_sub_op: filter.comparison_sub_op,
        value: filter.value,
        is_group: filter.is_group,
        ...param.filter,
      },
    ]);

    // Filter.update checks the new parent is a group of the same owner.
    if (
      param.filter.fk_parent_id &&
      param.filter.fk_parent_id !== filter.fk_parent_id
    ) {
      const parent = await Filter.get(
        context,
        param.filter.fk_parent_id,
        ncMeta,
      );
      if (!parent) {
        NcError.get(context).filterNotFound(param.filter.fk_parent_id);
      }

      // Moving under its own descendant would store a cycle.
      const visited = new Set<string>([parent.id]);
      let ancestorId = parent.fk_parent_id;
      while (ancestorId && !visited.has(ancestorId)) {
        if (ancestorId === filter.id) {
          NcError.get(context).filterNotFound(param.filter.fk_parent_id);
        }
        visited.add(ancestorId);
        ancestorId = (await Filter.get(context, ancestorId, ncMeta))
          ?.fk_parent_id;
      }
    }

    let viewWebhookManager: ViewWebhookManager;
    if (filter.fk_view_id) {
      // includeDeleted: a trashed view keeps its lock; only the webhook needs it live.
      const view = await View.get(context, filter.fk_view_id, true, ncMeta);
      assertViewConfigEditable(context, view, param.req);
      if (view && !view.deleted) {
        viewWebhookManager = (
          await (
            await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
              view.fk_model_id,
            )
          ).withViewId(filter.fk_view_id)
        ).forUpdate();
      }
    } else if (filter.fk_row_color_condition_id) {
      const rowColorCondition = await RowColorCondition.getById(
        context,
        filter.fk_row_color_condition_id,
        ncMeta,
      );
      const view =
        rowColorCondition &&
        (await View.get(context, rowColorCondition.fk_view_id, true, ncMeta));
      assertViewConfigEditable(context, view, param.req);
      if (view && !view.deleted) {
        viewWebhookManager = (
          await (
            await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
              view.fk_model_id,
            )
          ).withViewId(rowColorCondition.fk_view_id)
        ).forUpdate();
      }
    }

    // todo: type correction
    const res = await Filter.update(
      context,
      param.filterId,
      param.filter as Filter,
      ncMeta,
    );

    const parentData = await filter.extractRelatedParentMetas(ncMeta);

    this.appHooksService.emit(AppEvents.FILTER_UPDATE, {
      filter: { ...filter, ...param.filter },
      oldFilter: filter,
      req: param.req,
      ...parentData,
      context,
    });

    if (filter.fk_view_id) {
      await this.metaDependencyEventHandler.handleEvent(
        context,
        {
          eventType: MetaEventType.FILTER_UPDATED,
          oldEntity: filter,
          newEntity: { ...filter, ...param.filter },
        },
        ncMeta,
      );
    }

    if (!filter.fk_rls_policy_id) {
      NocoSocket.broadcastEvent(
        context,
        {
          event: EventType.META_EVENT,
          payload: {
            action: 'filter_update',
            payload: {
              ...filter,
              ...param.filter,
              // The body cannot move a filter, and its owner decides who hears.
              ...Object.fromEntries(
                FILTER_OWNER_KEYS.map((k) => [k, filter[k]]),
              ),
            },
          },
        },
        context.socket_id,
      );
    }

    if (viewWebhookManager) {
      (
        await viewWebhookManager.withNewViewId(viewWebhookManager.getViewId())
      ).emit();
    }
    return res;
  }

  @TraceCommand(OperationName.filterBulkLogicalOpUpdate)
  async filterBulkLogicalOpUpdate(
    context: NcContext,
    param: {
      filters: Array<{
        filterId: string;
        logical_op: 'and' | 'or' | 'not';
      }>;
      req: NcRequest;
    },
    ncMeta?: MetaService,
  ) {
    if (!param.filters?.length) return [];

    const loaded: Array<{ before: Filter; logical_op: 'and' | 'or' | 'not' }> =
      [];
    for (const { filterId, logical_op } of param.filters) {
      const before = await Filter.get(context, filterId, ncMeta);
      if (!before) NcError.get(context).badRequest('Filter not found');
      loaded.push({ before, logical_op });
    }

    const firstViewId = loaded[0].before.fk_view_id;
    if (!firstViewId) {
      NcError.get(context).badRequest(
        'Bulk logical_op update only supports view-scoped filters',
      );
    }
    const firstParentId = loaded[0].before.fk_parent_id ?? null;
    for (const { before } of loaded) {
      if (before.fk_view_id !== firstViewId) {
        NcError.get(context).badRequest(
          'All filters must belong to the same view',
        );
      }
      if ((before.fk_parent_id ?? null) !== firstParentId) {
        NcError.get(context).badRequest(
          'All filters must share the same parent (be siblings)',
        );
      }
    }

    // One shared webhook manager — single firing covers the whole bulk
    // action. Audit (`AppEvents.FILTER_UPDATE`) and realtime
    // `filter_update` still fire per row so listeners and other tabs see
    // each change individually.
    const view = await View.get(context, firstViewId, false, ncMeta);
    // The filter ids name no table, so check the view's table as the
    // single-filter routes do. A sandbox merge replays someone else's edit.
    if (
      !view ||
      (param.req?.user &&
        !isReplay() &&
        !(await isTableVisible(context, view.fk_model_id, param.req.user)))
    ) {
      NcError.get(context).badRequest('Filter not found');
    }
    assertViewConfigEditable(context, view, param.req);
    const sharedViewWebhookManager: ViewWebhookManager = (
      await (
        await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
          view.fk_model_id,
        )
      ).withViewId(firstViewId)
    ).forUpdate();

    const updated: Filter[] = [];
    for (const { before, logical_op } of loaded) {
      if (before.logical_op === logical_op) continue;

      const res = await Filter.update(
        context,
        before.id,
        { logical_op } as Filter,
        ncMeta,
      );
      const after = await Filter.get(context, before.id, ncMeta);

      const parentData = await before.extractRelatedParentMetas(ncMeta);

      this.appHooksService.emit(AppEvents.FILTER_UPDATE, {
        filter: { ...before, logical_op },
        oldFilter: before,
        req: param.req,
        ...parentData,
        context,
      });

      await this.metaDependencyEventHandler.handleEvent(
        context,
        {
          eventType: MetaEventType.FILTER_UPDATED,
          oldEntity: before,
          newEntity: { ...before, logical_op },
        },
        ncMeta,
      );

      if (!after.fk_rls_policy_id) {
        NocoSocket.broadcastEvent(
          context,
          {
            event: EventType.META_EVENT,
            payload: {
              action: 'filter_update',
              payload: after,
            },
          },
          context.socket_id,
        );
      }

      updated.push(res);
    }

    (
      await sharedViewWebhookManager.withNewViewId(
        sharedViewWebhookManager.getViewId(),
      )
    ).emit();

    return updated;
  }

  async filterChildrenList(
    context: NcContext,
    param: { filterId: string; req?: NcRequest },
  ) {
    const parent = await Filter.get(context, param.filterId);
    this.assertFilterReadable(context, parent, param.req);
    return Filter.parentFilterList(context, {
      parentId: param.filterId,
    });
  }

  async filterGet(
    context: NcContext,
    param: { filterId: string; req?: NcRequest },
  ) {
    const filter = await Filter.get(context, param.filterId);
    this.assertFilterReadable(context, filter, param.req);
    return filter;
  }

  /**
   * The permission that creates a filter of this owner, which the generic
   * filter routes also require to read, change or delete it. Editors hold
   * `filterUpdate` / `filterDelete` for view filters; that must not reach a
   * webhook's or a link field's filters. View and row-colour filters (view
   * lock), widget filters (dashboard guard) and RLS-policy filters (owner-only)
   * have their own checks and return undefined.
   */
  protected filterOwnerPermission(filter: Filter): string | undefined {
    if (filter.fk_view_id || filter.fk_row_color_condition_id) return undefined;
    if (filter.fk_widget_id || filter.fk_rls_policy_id) return undefined;
    if (filter.fk_hook_id) return 'hookFilterCreate';
    if (filter.fk_link_col_id) return 'linkFilterCreate';
    if (filter.fk_button_col_id) return 'buttonFilterCreate';
    // No owner we know of: fail closed to the roles that manage the schema.
    return 'columnUpdate';
  }

  // A shared-base visitor never edits a non-view filter: legacy editor share
  // links would otherwise act as an Editor here.
  protected assertFilterOwnerEditable(
    context: NcContext,
    filter: Filter | undefined,
    req?: Pick<NcRequest, 'user'>,
  ) {
    if (!filter) return;
    const permission = this.filterOwnerPermission(filter);
    if (permission) assertBasePermission(context, req, permission);
  }

  // Viewers read a view's filters, as `filterList` lets them. Other filters
  // stay with the roles that may edit them.
  protected assertFilterReadable(
    context: NcContext,
    filter: Filter | undefined,
    req?: NcRequest,
  ) {
    if (!filter || filter.fk_view_id) return;
    const ownerPermission = this.filterOwnerPermission(filter);
    if (
      (ownerPermission &&
        (req?.user as { isPublicBase?: boolean } | undefined)?.isPublicBase) ||
      !userHasBasePermission(req, ownerPermission ?? 'filterUpdate')
    ) {
      NcError.get(context).genericNotFound('Filter', filter.id);
    }
  }

  async filterList(
    context: NcContext,
    param: { viewId: string; includeAllFilters?: boolean },
  ) {
    const filter = await (param.includeAllFilters
      ? Filter.allViewFilterList(context, { viewId: param.viewId })
      : Filter.rootFilterList(context, { viewId: param.viewId }));

    return filter;
  }

  async linkFilterCreate(
    _context: NcContext,
    _param: {
      filter: any;
      columnId: string;
      user: UserType;
      req: NcRequest;
    },
  ): Promise<any> {
    // placeholder method
    return null;
  }

  /**
   * Transform filters for a column type change - remove incompatible ones
   * Works for all filter types: hook, link, grid, etc.
   */
  async transformFiltersForColumnTypeChange(
    context: NcContext,
    params: {
      columnId: string;
      newColumnType: UITypes;
      oldColumnType: UITypes;
      sqlUi: any;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<void> {
    const { columnId, newColumnType, oldColumnType, sqlUi } = params;

    // Get all filters that reference this column from all tables
    const filtersToCheck = await this.getAllFiltersForColumn(
      context,
      columnId,
      ncMeta,
    );

    // Remove incompatible filters
    for (const filter of filtersToCheck) {
      const validation = this.validateFilterForTypeChange(
        filter,
        newColumnType,
        oldColumnType,
        sqlUi,
      );
      if (validation.shouldRemove) {
        await this.deleteFilter(context, filter.id, ncMeta);
      }
    }
  }

  /**
   * Get all filters that reference a specific column from all filter tables
   */
  private async getAllFiltersForColumn(
    context: NcContext,
    columnId: string,
    ncMeta = Noco.ncMeta,
  ): Promise<FilterType[]> {
    const filters: FilterType[] = [];

    try {
      // Query nc_filter table directly for all filters referencing this column
      const filterResults = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.FILTER_EXP,
        {
          xcCondition: {
            _or: [
              {
                fk_column_id: {
                  eq: columnId,
                },
              },
              {
                fk_value_col_id: {
                  eq: columnId,
                },
              },
            ],
          },
        },
      );

      // Convert to FilterType objects
      for (const row of filterResults) {
        filters.push({
          id: row.id,
          fk_column_id: row.fk_column_id,
          comparison_op: row.comparison_op,
          comparison_sub_op: row.comparison_sub_op,
          value: row.value,
          logical_op: row.logical_op,
          is_group: row.is_group,
          fk_view_id: row.fk_view_id,
          fk_hook_id: row.fk_hook_id,
          fk_parent_id: row.fk_parent_id,
          children: [], // Will be populated if needed
        });
      }
    } catch (error) {
      console.warn(
        `Failed to query filters for column ${columnId}: ${error.message}`,
      );
    }

    return filters;
  }

  /**
   * Delete a filter directly from the database
   */
  private async deleteFilter(
    context: NcContext,
    filterId: string,
    ncMeta = Noco.ncMeta,
  ): Promise<void> {
    await Filter.delete(context, filterId, ncMeta);
  }

  /**
   * Check if an operator is compatible with a column type
   */
  isOperatorCompatible(
    operator: string,
    columnType: UITypes,
    oldColumnType: UITypes,
  ): boolean {
    const operators = comparisonOpList(columnType);
    const oldOperators = comparisonOpList(oldColumnType);

    const oldOperator = oldOperators.find((op) => op.value === operator);
    const newOperator = operators.find((op) => op.value === operator);

    // If operator doesn't exist in either type, it's not compatible
    if (!oldOperator || !newOperator) {
      return false;
    }

    // Check if type-specific semantic types match - this is the most reliable method
    if (oldOperator.typeSpecificSemantic && newOperator.typeSpecificSemantic) {
      const oldTypeSpecificSemantic =
        oldOperator.typeSpecificSemantic(oldColumnType);
      const newTypeSpecificSemantic =
        newOperator.typeSpecificSemantic(columnType);
      return oldTypeSpecificSemantic === newTypeSpecificSemantic;
    }

    // Fallback to basic semantic type comparison
    if (oldOperator.semanticType && newOperator.semanticType) {
      return oldOperator.semanticType === newOperator.semanticType;
    }

    // Final fallback to text comparison
    return oldOperator.text === newOperator.text;
  }

  /**
   * Validate if a filter should be removed due to column type change
   */
  validateFilterForTypeChange(
    filter: FilterType,
    newColumnType: UITypes,
    oldColumnType: UITypes,
    sqlUI: any,
  ): { shouldRemove: boolean; reason?: string } {
    const operator = filter.comparison_op;
    if (!operator) {
      return {
        shouldRemove: true,
        reason: 'Filter has no comparison operator',
      };
    }

    // check if abstract type changed
    const oldAbstractType = sqlUI.getAbstractType({ uidt: oldColumnType });
    const newAbstractType = sqlUI.getAbstractType({ uidt: newColumnType });

    if (oldAbstractType !== newAbstractType) {
      return {
        shouldRemove: true,
        reason: `Column abstract type changed from ${oldAbstractType} to ${newAbstractType}`,
      };
    }

    // Operator is not compatible, filter must be removed
    if (!this.isOperatorCompatible(operator, newColumnType, oldColumnType)) {
      return {
        shouldRemove: true,
        reason: `Operator ${operator} is not compatible with column type ${newColumnType}`,
      };
    }

    // Operator is compatible, no removal needed
    return { shouldRemove: false };
  }

  /**
   * Get all operators compatible with a column type
   */
  getCompatibleOperators(columnType: UITypes): string[] {
    const operators = comparisonOpList(columnType);
    return operators.map((op) => op.value);
  }
}
