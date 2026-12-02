import { Injectable } from '@nestjs/common';
import {
  AppEvents,
  EventType,
  nodejsTimezones,
  parseProp,
  timezoneAliases,
} from 'nocodb-sdk';
import type {
  FilterCreateUpdateV3Type,
  FilterCreateV3Type,
  FilterGroupV3Type,
  FilterReqType,
  FilterType,
  FilterUpdateV3Type,
  FilterV3Type,
  UserType,
} from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import type { MetaService } from '~/meta/meta.service';
import type { ViewWebhookManager } from '~/utils/view-webhook-manager';
import { validatePayload } from '~/helpers';
import { withFilterOwner } from '~/helpers/filterOwnerHelpers';
import { NcError } from '~/helpers/catchError';
import { assertViewIdConfigEditable } from '~/helpers/viewLockHelpers';
import { assertFiltersReadable } from '~/helpers/filterVerify';
import { Column, Filter, Hook, View } from '~/models';
import RowColorCondition from '~/models/RowColorCondition';
import Noco from '~/Noco';
import NocoSocket from '~/socket/NocoSocket';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { FiltersService } from '~/services/filters.service';
import { addDummyRootAndNest } from '~/services/v3/filters-v3.helper';
import {
  filterBuilder,
  filterRevBuilder,
} from '~/utils/api-v3-data-transformation.builder';
import { ViewWebhookManagerBuilder } from '~/utils/view-webhook-manager';

function extractLogicalOp(group_operator: 'AND' | 'OR') {
  return group_operator?.toLowerCase() as 'and' | 'or';
}

const isKnownTimezone = (timezone: unknown) =>
  typeof timezone === 'string' &&
  // own keys only: `constructor` etc. would pass a plain lookup
  (nodejsTimezones.has(timezone) || Object.hasOwn(timezoneAliases, timezone));

export const assertTimezone = (context: NcContext, timezone: unknown) => {
  if (timezone !== undefined && timezone !== null && !isKnownTimezone(timezone))
    NcError.get(context).invalidRequestBody(
      `Invalid timezone '${timezone}': expected an IANA time zone such as Asia/Kolkata`,
    );
};

// Non-root `parent_id`s referenced anywhere in a v3 filter tree.
const collectParentIds = (node: any, ids: string[] = []): string[] => {
  if (!node) return ids;
  if (node.parent_id && node.parent_id !== 'root') ids.push(node.parent_id);
  if (Array.isArray(node.filters)) {
    for (const child of node.filters) collectParentIds(child, ids);
  }
  return ids;
};

@Injectable()
export class FiltersV3Service {
  constructor(
    protected readonly appHooksService: AppHooksService,
    protected readonly filtersService: FiltersService,
  ) {}

  async filterCreate(
    context: NcContext,
    param: {
      filter: FilterCreateV3Type;
      user: UserType;
      req: NcRequest;
    } & { viewId: string }, // | { hookId: string } | { linkColumnId: string }),
  ) {
    await assertViewIdConfigEditable(context, param.viewId, param.req);
    await this.assertViewFiltersReadable(context, param.viewId, param.filter);
    for (const parentId of collectParentIds(param.filter)) {
      const parent = await Filter.get(context, parentId);
      if (!parent || parent.fk_view_id !== param.viewId) {
        NcError.get(context).filterNotFound(parentId);
      }
    }

    const insertedFilters: Filter[] = [];

    await this.insertFilterGroup({
      context,
      param,
      groupOrFilter: param.filter,
      viewId: param.viewId,
      insertedFilters,
    });

    // Emit realtime events for each inserted filter
    if (insertedFilters.length) {
      const view = await View.get(context, param.viewId);

      for (const filter of insertedFilters) {
        this.appHooksService.emit(AppEvents.FILTER_CREATE, {
          filter,
          view,
          req: param.req,
          context,
        });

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
    }

    const list = this.filterList(context, param);

    return list;
  }

  /**
   * Refuse conditions the read path would refuse (unknown field, operator the
   * field does not support): stored, they break every read of the view.
   */
  protected async assertViewFiltersReadable(
    context: NcContext,
    viewId: string,
    tree: FilterCreateV3Type | FilterCreateUpdateV3Type,
  ) {
    const view = await View.get(context, viewId);
    if (!view) NcError.get(context).viewNotFound(viewId);

    await this.assertFilterTreeReadable(context, view.fk_model_id, tree);
  }

  /** The same check for a tree not attached to a view yet (view create). */
  async assertFilterTreeReadable(
    context: NcContext,
    modelId: string,
    tree: FilterCreateV3Type | FilterCreateUpdateV3Type,
  ) {
    const leaves: Partial<FilterType>[] = [];
    const collect = (node: any) => {
      if (!node) return;
      if (Array.isArray(node.filters)) node.filters.forEach(collect);
      else if (node.field_id) {
        assertTimezone(context, node.timezone);
        leaves.push(filterRevBuilder().build(node) as FilterType);
      }
    };
    collect(tree);

    await assertFiltersReadable(context, modelId, leaves);
  }

  async insertFilterGroup({
    context,
    param,
    groupOrFilter,
    parentId = null,
    logicalOp = null,
    isRoot = true, // Flag to check if it's the root group
    viewId,
    viewWebhookManager,
    insertedFilters,
    fkLevelId,
    keepEnabled = false,
    ncMeta = Noco.ncMeta,
  }: {
    context: any;
    param:
      | { viewId: string }
      | { hookId: string }
      | { linkColumnId: string }
      | { rowColorConditionId: string };
    groupOrFilter: FilterCreateV3Type | FilterCreateUpdateV3Type;
    parentId?: string | null;
    logicalOp?: 'AND' | 'OR' | null;
    isRoot?: boolean;
    viewId: string;
    viewWebhookManager?: ViewWebhookManager;
    insertedFilters?: Filter[];
    /** List views only — scopes every inserted filter/group to a level. */
    fkLevelId?: string;
    /** Copying a view's filters: keep each node's on/off state, which the public API ignores. */
    keepEnabled?: boolean;
    ncMeta?: MetaService;
  }): Promise<void> {
    const enabledOf = (node: any) =>
      keepEnabled && typeof node?.enabled === 'boolean'
        ? { enabled: node.enabled }
        : {};

    validatePayload(
      'swagger-v3.json#/components/schemas/FilterCreate',
      groupOrFilter,
      true,
      context,
    );

    let currentParentId = parentId;
    const { additionalProps } = await this.extractAdditionalProps(
      param,
      context,
      ncMeta,
    );
    // Scope every inserted node (group + leaf) to the list level. additionalProps
    // is spread into all Filter.insert calls below, so this covers the whole tree.
    if (fkLevelId) {
      (additionalProps as any).fk_level_id = fkLevelId;
    }
    let innerViewWebhookManager: ViewWebhookManager;
    if ((param as any).viewId && !viewWebhookManager) {
      const view = await View.get(
        context,
        (param as any).viewId,
        false,
        ncMeta,
      );
      innerViewWebhookManager = (param as any).viewId
        ? (
            await (
              await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
                view.fk_model_id,
              )
            ).withViewId(view.id)
          ).forUpdate()
        : null;
    } else if ((param as any).rowColorConditionId && !viewWebhookManager) {
      const rowColorCondition = await RowColorCondition.getById(
        context,
        (param as any).rowColorConditionId,
        ncMeta,
      );
      const view = await View.get(
        context,
        rowColorCondition.fk_view_id,
        false,
        ncMeta,
      );
      innerViewWebhookManager = (
        await (
          await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
            view.fk_model_id,
          )
        ).withViewId(rowColorCondition.fk_view_id)
      ).forUpdate();
    }

    // if logicalOp is not provided, extract based on the parent group
    if (!logicalOp) {
      logicalOp =
        (
          await this.extractGroup(
            context,
            {
              viewId: viewId,
              parentFilterId:
                parentId || (groupOrFilter as any)?.parent_id || 'root',
            },
            ncMeta,
          )
        )?.group_operator || 'AND';
    }

    // if not filter group simply insert filter
    if ('field_id' in groupOrFilter && (groupOrFilter as any).field_id) {
      const filterColumn = await Column.get(
        context,
        { colId: (groupOrFilter as any).field_id },
        ncMeta,
      );
      if (
        filterColumn?.colOptions?.error &&
        !(filterColumn?.colOptions as { data_error?: boolean }).data_error
      ) {
        NcError.get(context).badRequest(
          `Cannot use column '${filterColumn.title}' in filter: ${filterColumn.colOptions.error}`,
        );
      }

      const filter = await Filter.insert(
        context,
        {
          ...(await this.withCallerTimezone(
            context,
            groupOrFilter as FilterV3Type,
            ncMeta,
          )),
          ...enabledOf(groupOrFilter),
          fk_parent_id: parentId === 'root' ? null : parentId,
          ...additionalProps,
          logical_op: extractLogicalOp(logicalOp),
          id: undefined,
        },
        ncMeta,
      );
      insertedFilters?.push(filter);
      return;
    }

    if (isRoot) {
      // Check if parentId exists within groupOrFilter
      const hasParentInGroup =
        'parent_id' in groupOrFilter && groupOrFilter.parent_id;
      if (!hasParentInGroup) {
        // Root group handling when parent_id is not provided in groupOrFilter
        const existingRootFilters = (
          await Filter.rootFilterList(
            context,
            {
              viewId,
            },
            ncMeta,
          )
        ).filter((f) => !f.fk_parent_column_id);
        const existingRootFilter =
          existingRootFilters[1] || existingRootFilters[0];
        if (existingRootFilter) {
          if (
            'group_operator' in groupOrFilter &&
            existingRootFilter.logical_op !==
              extractLogicalOp(groupOrFilter.group_operator)
          ) {
            NcError.get(context).badRequest(
              `A root group with a different group operator already exists. Existing: ${existingRootFilter.logical_op?.toUpperCase()}, New: ${
                groupOrFilter.group_operator
              }`,
            );
          } else if (!('group_operator' in groupOrFilter)) {
            NcError.get(context).badRequest(
              `A root group already exists. Cannot add a standalone filter to the root.`,
            );
          }
        }
        currentParentId = null;
      } else {
        // Insert root group
        const rootGroupResponse = await Filter.insert(
          context,
          {
            is_group: true,
            ...enabledOf(groupOrFilter),
            fk_parent_id: null, // Root groups have no parent
            logical_op: extractLogicalOp(logicalOp),
            ...additionalProps,
            id: undefined,
          },
          ncMeta,
        );
        insertedFilters?.push(rootGroupResponse);
        currentParentId = rootGroupResponse.id;
      }
    } else if (parentId === 'root') {
      currentParentId = null;
    } else {
      // Insert nested group
      const rootGroupResponse = await Filter.insert(
        context,
        {
          is_group: true,
          ...enabledOf(groupOrFilter),
          fk_parent_id: parentId, // Root groups have no parent
          logical_op: extractLogicalOp(logicalOp),
          ...additionalProps,
          id: undefined,
        },
        ncMeta,
      );
      insertedFilters?.push(rootGroupResponse);
      currentParentId = rootGroupResponse.id;
    }

    if ('group_operator' in groupOrFilter) {
      // Handle nested groups and filters recursively
      for (const child of groupOrFilter.filters || []) {
        if ('field_id' in child) {
          // Insert individual filter
          const filter = await Filter.insert(
            context,
            {
              ...(await this.withCallerTimezone(
                context,
                child as FilterV3Type,
                ncMeta,
              )),
              ...enabledOf(child),
              fk_parent_id: currentParentId, // Link to the parent group
              logical_op:
                extractLogicalOp(groupOrFilter.group_operator) || 'and', // Pass the logical operator
              ...additionalProps,
              id: undefined,
            },
            ncMeta,
          );
          insertedFilters?.push(filter);
        } else if ('group_operator' in child) {
          // Recursively handle nested groups
          await this.insertFilterGroup({
            context,
            param,
            groupOrFilter: child,
            parentId: currentParentId, // Pass the current group's ID as parent
            logicalOp: groupOrFilter.group_operator, // Pass the current group's logical operator
            isRoot: false, // Indicate it's not the root
            viewId,
            viewWebhookManager,
            insertedFilters,
            fkLevelId,
            keepEnabled,
            ncMeta,
          });
        }
      }
    } else if ('field_id' in groupOrFilter) {
      // Handle a single filter directly
      const filter = await Filter.insert(
        context,
        {
          ...withFilterOwner(groupOrFilter),
          ...enabledOf(groupOrFilter),
          fk_parent_id: currentParentId, // Link to the parent group or root
          logical_op: extractLogicalOp(logicalOp), // Pass the logical operator
          ...additionalProps,
          id: undefined,
        },
        ncMeta,
      );
      insertedFilters?.push(filter);
    } else {
      NcError.get(context).badRequest(
        'Invalid structure: Expected a group or filter.',
      );
    }

    if (innerViewWebhookManager) {
      (
        await innerViewWebhookManager.withNewViewId(
          innerViewWebhookManager.getViewId(),
        )
      ).emit();
    }
  }

  /**
   * Internal filter for a v3 leaf. A date filter sent without a zone keeps the
   * caller's (`whereTz`), as the UI stores the browser zone, unless the field
   * has its own zone, which already takes precedence over the request's.
   */
  private async withCallerTimezone(
    context: NcContext,
    leaf: FilterV3Type,
    ncMeta?: MetaService,
  ) {
    // Every create path inserts leaves through here
    assertTimezone(context, leaf.timezone);
    // An explicit null means no zone, as on update
    if (
      leaf.timezone === undefined &&
      leaf.sub_operator &&
      isKnownTimezone(context.timezone)
    ) {
      const column = await Column.get(
        context,
        { colId: leaf.field_id },
        ncMeta,
      );
      if (column && !parseProp(column.meta).timezone) {
        // Written onto the request body so the sandbox changelog and undo
        // log record it; replay has no `whereTz`.
        leaf.timezone = context.timezone;
      }
    }
    return filterRevBuilder().build(leaf) as FilterType;
  }

  private async extractAdditionalProps(
    param:
      | {
          viewId: string;
        }
      | { hookId: string }
      | {
          linkColumnId: string;
        }
      | { rowColorConditionId: string },
    context: NcContext,
    ncMeta?: MetaService,
  ) {
    let additionalProps = {};
    let additionalAuditProps = {};

    if ('hookId' in param && param.hookId) {
      const hook = await Hook.get(context, param.hookId);

      if (!hook) {
        NcError.hookNotFound(param.hookId);
      }

      additionalProps = {
        fk_hook_id: param.hookId,
      };
      additionalAuditProps = {
        hook,
      };
    } else if ('rowColorConditionId' in param && param.rowColorConditionId) {
      const rowColorCondition = await RowColorCondition.getById(
        context,
        param.rowColorConditionId,
        ncMeta,
      );
      if (!rowColorCondition) {
        NcError.get(context).invalidRequestBody(
          `Row color condition with id ${param.rowColorConditionId} not found`,
        );
      }
      additionalProps = {
        fk_row_color_condition_id: param.rowColorConditionId,
      };
      additionalAuditProps = {
        rowColorCondition,
      };
    } else if ('viewId' in param && param.viewId) {
      const view = await View.get(context, param.viewId);

      if (!view) {
        NcError.viewNotFound(param.viewId);
      }

      additionalProps = {
        fk_view_id: param.viewId,
      };
      additionalAuditProps = {
        view,
      };
    }
    return { additionalProps, additionalAuditProps };
  }

  async filterDelete(
    context: NcContext,
    param: { filterId: string; req: NcRequest; viewId: string },
  ) {
    await assertViewIdConfigEditable(context, param.viewId, param.req);

    // if filter id is `root` then delete whole filters of the view
    if (param.filterId === 'root') {
      await Filter.deleteAll(context, param.viewId);
      return {};
    }

    // confirm if filter belongs to view
    const filter = await Filter.get(context, param.filterId ?? '');

    if (!filter || filter.fk_view_id !== param.viewId) {
      NcError.badRequest('Filter not found');
    }

    // `viewId` isn't consumed by the v2 filterDelete (the filter is resolved by
    // id) and isn't in the strict filterDelete command schema — pass only the
    // recognized keys so a sandbox changelog entry isn't polluted / dropped.
    await this.filtersService.filterDelete(context, {
      filterId: param.filterId,
      req: param.req,
    });

    return {};
  }

  async filterUpdate(
    context: NcContext,
    param: {
      filter: FilterUpdateV3Type;
      filterId: string;
      viewId: string;
      user: UserType;
      req: NcRequest;
    },
  ) {
    validatePayload(
      'swagger-v3.json#/components/schemas/FilterUpdate',
      param.filter,
      true,
    );

    // confirm if filter belongs to view — without this an editor on view A can
    // PATCH a filter of view B in the same base (incl. locked/personal views).
    // Same guard and same error as filterDelete.
    // The table-scoped route resolves ids from tableId, so an unknown view gets here.
    const view = await View.get(context, param.viewId);
    if (!view) NcError.get(context).viewNotFound(param.viewId);
    const filter = await Filter.get(context, param.filterId ?? '');

    if (!filter || filter.fk_view_id !== param.viewId) {
      NcError.badRequest('Filter not found');
    }
    await assertViewIdConfigEditable(context, param.viewId, param.req);

    // if group operator is changed, update all children logical_op
    if (filter.is_group) {
      if ((param.filter as FilterGroupV3Type).group_operator) {
        await Filter.updateAllChildrenLogicalOp(context, {
          viewId: param.viewId,
          parentFilterId: param.filterId,
          logicalOp: extractLogicalOp(
            (param.filter as FilterGroupV3Type).group_operator,
          ),
        });
      }
    } else {
      assertTimezone(context, (param.filter as FilterV3Type).timezone);
      const remappedFilter = filterRevBuilder().build(
        param.filter as FilterGroupV3Type | FilterV3Type,
      ) as FilterType & { meta?: Record<string, any> };
      delete remappedFilter.logical_op;
      // Filter.update replaces meta, so carry the stored keys over
      const meta = { ...parseProp(filter.meta), ...remappedFilter.meta };
      if ((param.filter as FilterV3Type).timezone === null) {
        delete meta.timezone;
      }
      remappedFilter.meta = meta;

      await assertFiltersReadable(context, view.fk_model_id, [
        {
          fk_column_id: remappedFilter.fk_column_id ?? filter.fk_column_id,
          comparison_op: remappedFilter.comparison_op ?? filter.comparison_op,
          comparison_sub_op:
            remappedFilter.comparison_sub_op !== undefined
              ? remappedFilter.comparison_sub_op
              : filter.comparison_sub_op,
          value:
            remappedFilter.value !== undefined
              ? remappedFilter.value
              : filter.value,
        },
      ]);
      await this.filtersService.filterUpdate(context, {
        filterId: param.filterId,
        filter: remappedFilter as FilterReqType,
        user: param.user,
        req: param.req,
      });
    }

    // if (filter.is_group) {
    //   return await this.extractGroup(context, {
    //     viewId: param.viewId,
    //     parentFilterId: param.filterId,
    //   });
    // }

    return this.filterList(context, {
      viewId: param.viewId,
    });
  }

  private async extractGroup(
    context: NcContext,
    param: {
      viewId: string;
      parentFilterId: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    // get nested list
    const list = await this.filterList(
      context,
      {
        viewId: param.viewId,
      },
      ncMeta,
    );

    if (param.parentFilterId === 'root') {
      return list;
    }

    // iterate recursively and extract filter and return
    const extractFilter = (list: any[]) => {
      for (const item of list) {
        if (item.id === param.parentFilterId) {
          return item;
        }
        if (item.filters) {
          const filter = extractFilter(item.filters);
          if (filter) {
            return filter;
          }
        }
      }
    };
    return extractFilter(list?.filters);
  }

  async filterList(
    context: NcContext,
    param: { viewId: string } | { hookId: string } | { linkColumnId: string },
    ncMeta = Noco.ncMeta,
  ) {
    let filters = [];

    if ('hookId' in param && param.hookId) {
      filters = await Filter.allHookFilterList(
        context,
        {
          hookId: param.hookId,
        },
        ncMeta,
      );
    } else if ('linkColumnId' in param && param.linkColumnId) {
      filters = await Filter.allLinkFilterList(
        context,
        {
          linkColumnId: param.linkColumnId,
        },
        ncMeta,
      );
    } else if ('viewId' in param && param.viewId) {
      // Form-field conditions share fk_view_id but are not view filters.
      filters = (
        await Filter.allViewFilterList(
          context,
          {
            viewId: param.viewId,
          },
          ncMeta,
        )
      ).filter((f) => !f.fk_parent_column_id);
    }

    return addDummyRootAndNest(filterBuilder().build(filters) as Filter[]);
  }

  /**
   * List view filters scoped to a single list level (`fk_level_id`). Reuses the
   * same flat-list → nested-tree build as `filterList`, pre-filtered by level.
   */
  async filterListByLevel(
    context: NcContext,
    param: { viewId: string; levelId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const filters = (
      await Filter.allViewFilterList(context, { viewId: param.viewId }, ncMeta)
    ).filter((f) => (f as any).fk_level_id === param.levelId);
    return addDummyRootAndNest(filterBuilder().build(filters) as Filter[]);
  }

  async filterReplace(
    context: NcContext,
    param: {
      filter: FilterCreateV3Type;
      user: UserType & {
        base_roles?: Record<string, boolean>;
        workspace_roles?: Record<string, boolean>;
        provider?: string;
      };
      req: NcRequest;
    } & { viewId: string }, // | { hookId: string } | { linkColumnId: string }),
  ) {
    // Validate the incoming group up front: filterCreate below only validates
    // once it recurses into insertFilterGroup, i.e. *after* deleteAll has
    // already wiped the view's filters. Validating here keeps a bad/missing
    // payload from destroying the existing set.
    validatePayload(
      'swagger-v3.json#/components/schemas/FilterCreate',
      param.filter,
      true,
      context,
    );
    await assertViewIdConfigEditable(context, param.viewId, param.req);
    await this.assertViewFiltersReadable(context, param.viewId, param.filter);
    // Replace deletes every filter of the view, so no existing group can be a parent.
    if (collectParentIds(param.filter).length) {
      NcError.get(context).invalidRequestBody(
        'parent_id must be root when replacing filters',
      );
    }

    // delete existing filters
    await Filter.deleteAll(context, param.viewId);

    // then create filters using filterCreate
    return this.filterCreate(context, {
      filter: param.filter,
      user: param.user,
      req: param.req,
      ...param,
    });
  }

  // skip viewWebhookManager for this, deleteAll is not a standalone operation, it's invoked by view service
  // No request here: callers (v3 view update, copy view settings) check the view lock first.
  async filterDeleteAll(
    context: NcContext,
    param: {
      viewId: string;
    },
    ncMeta?: MetaService,
  ) {
    return Filter.deleteAll(context, param.viewId, ncMeta);
  }
}
