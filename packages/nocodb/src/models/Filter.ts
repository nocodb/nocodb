import { Logger } from '@nestjs/common';
import type {
  BoolType,
  COMPARISON_OPS,
  COMPARISON_SUB_OPS,
  FilterType,
} from 'nocodb-sdk';
import type { Knex } from 'knex';
import type { NcContext } from '~/interface/config';
import Model from '~/models/Model';
import Column from '~/models/Column';
import Hook from '~/models/Hook';
import View from '~/models/View';
import ListViewLevel from '~/models/ListViewLevel';
import Noco from '~/Noco';
import { NcCache } from '~/decorators/nc-cache.decorator';
import {
  CacheDelDirection,
  CacheGetType,
  CacheScope,
  FilterCacheScope,
  MetaTable,
} from '~/utils/globals';
import NocoCache from '~/cache/NocoCache';
import { NcError } from '~/helpers/catchError';
import { extractProps } from '~/helpers/extractProps';
import { parseMetaProp, stringifyMetaProp } from '~/utils/modelUtils';
import { isReplay } from '~/helpers/replayScope';
import { compareByKey } from '~/cache/listOrder';
import {
  getModelContext,
  setModelContext,
  throwMissingContext,
} from '~/helpers/modelContext';
import {
  FILTER_OWNER_KEYS,
  type FilterOwner,
} from '~/helpers/filterOwnerHelpers';

const logger = new Logger('Filter');

/**
 * Sort a meta-DB read the way a cache hit sorts it. Legacy rows can have a
 * NULL `order`, which SQLite/MySQL put first and the cache puts last.
 */
export function sortByFilterOrder<T extends { order?: number }>(
  rows: T[],
): T[] {
  return rows?.sort(compareByKey('order'));
}

/**
 * Link flat filter rows into root filters with their `children` populated.
 *
 * No depth cap on purpose. A cap would silently drop the conditions below it,
 * and for RLS a dropped condition is not a narrower filter — an unpopulated
 * `children` makes `getChildren()` fall through and reload the raw rows from
 * cache, undoing any substitution already applied to them. Truncating here
 * fails *open*.
 *
 * It also isn't needed: every row has exactly one `fk_parent_id` and the walk
 * starts only at rows that have none, so each row is reached at most once, via
 * its single parent. Rows in a `fk_parent_id` cycle have no root in their
 * component and are therefore never reached at all — the traversal can't
 * revisit a node, let alone loop.
 *
 * Exported for tests; `rootFilterTreeByRlsPolicy` is the real entry point.
 */
export function linkFilterRowsIntoTree<
  T extends { id?: string; fk_parent_id?: string; children?: T[] },
>(rows: T[]): T[] {
  const roots: T[] = [];
  const childrenByParent = new Map<string, T[]>();

  for (const row of rows ?? []) {
    if (!row.fk_parent_id) {
      roots.push(row);
      continue;
    }
    const siblings = childrenByParent.get(row.fk_parent_id) ?? [];
    siblings.push(row);
    childrenByParent.set(row.fk_parent_id, siblings);
  }

  const attachChildren = (row: T) => {
    const children = row.id && childrenByParent.get(row.id);
    if (!children?.length) return;
    row.children = children;
    for (const child of children) attachChildren(child);
  };

  for (const root of roots) attachChildren(root);

  return roots;
}

// Set only on filters built from a stored row (castType). Request JSON can't
// carry a Symbol key, so a caller can't claim another base through it.
export const FILTER_STORED_BASE: unique symbol = Symbol.for(
  'nc_filter_stored_base',
);

// A leaf compiled by this callback instead of its column. Set only in code
// (search index); request JSON can't carry a Symbol key.
export const FILTER_RAW_CLAUSE: unique symbol = Symbol.for(
  'nc_filter_raw_clause',
);

export type FilterRawClause = (qb: Knex.QueryBuilder, alias?: string) => void;

export function markStoredFilter(instance: Filter, row: Filter) {
  if (row?.base_id) instance[FILTER_STORED_BASE] = row.base_id;
}

// Set only on conditions the server enforces (RLS policies, link conditions).
// Request JSON can't carry a Symbol key, so a caller can't claim it.
export const FILTER_ENFORCED: unique symbol = Symbol.for('nc_filter_enforced');

export function markEnforcedFilters<T extends Filter>(filters: T[]): T[] {
  for (const filter of filters ?? []) {
    if (!filter) continue;
    filter[FILTER_ENFORCED] = true;
    if (Array.isArray(filter.children)) markEnforcedFilters(filter.children);
  }
  return filters;
}

// Set on conditions composed from saved builder config (interface pages). Only
// exempts them from conditionV2's request-column check; unlike FILTER_ENFORCED,
// hidden-table reads still compare as blank.
export const FILTER_FROM_CONFIG: unique symbol = Symbol.for(
  'nc_filter_from_config',
);

// The source row a cross-table dynamic filter compares against, set by
// replaceDynamicFieldWithValue. Symbol keys so request JSON can't pin a row.
export const FILTER_CROSS_TABLE_ROW_ID: unique symbol = Symbol.for(
  'nc_filter_cross_table_row_id',
);
// The unsaved source row's link values, when it has no pk yet.
export const FILTER_CROSS_TABLE_ROW_DATA: unique symbol = Symbol.for(
  'nc_filter_cross_table_row_data',
);

export function markConfigFilters<T extends Filter>(filters: T[]): T[] {
  for (const filter of filters ?? []) {
    if (!filter) continue;
    filter[FILTER_FROM_CONFIG] = true;
    if (Array.isArray(filter.children)) markConfigFilters(filter.children);
  }
  return filters;
}

export default class Filter implements FilterType {
  id: string;

  [FILTER_STORED_BASE]?: string;
  [FILTER_ENFORCED]?: boolean;
  [FILTER_FROM_CONFIG]?: boolean;
  [FILTER_CROSS_TABLE_ROW_ID]?: string;
  [FILTER_CROSS_TABLE_ROW_DATA]?: Record<string, any>;

  [FILTER_RAW_CLAUSE]?: FilterRawClause;

  fk_workspace_id?: string;
  fk_model_id?: string;
  fk_view_id?: string;
  fk_hook_id?: string;
  fk_level_id?: string;
  fk_parent_column_id?: string;
  fk_column_id?: string;
  fk_parent_id?: string;
  fk_row_color_condition_id: string;
  fk_link_col_id?: string;
  fk_value_col_id?: string;
  fk_rls_policy_id?: string;
  fk_button_col_id?: string;
  fk_widget_id?: string;
  // Runtime-only: text eq/neq compares ignoring case. Set by the app-action
  // query path for caller-supplied filters, honoured only inside
  // `runWithCaseInsensitiveFilters`; never persisted.
  case_insensitive?: boolean;

  comparison_op?: (typeof COMPARISON_OPS)[number];
  comparison_sub_op?: (typeof COMPARISON_SUB_OPS)[number];

  value?: string;

  logical_op?: 'and' | 'or' | 'not';
  is_group?: BoolType;
  children?: Filter[];
  base_id?: string;
  source_id?: string;
  column?: Column;
  order?: number;
  meta?: any;
  enabled?: BoolType;

  get context(): NcContext {
    const ctx = getModelContext(this);
    if (ctx) return ctx;
    if (this.fk_workspace_id && this.base_id) {
      return {
        workspace_id: this.fk_workspace_id,
        base_id: this.base_id,
      } as NcContext;
    }
    throwMissingContext('Filter');
  }

  constructor(data: Filter | FilterType) {
    Object.assign(this, data);
    this.meta = parseMetaProp(this);
  }

  public static castType(filter: Filter, context?: NcContext): Filter {
    if (!filter) return filter;
    const instance = new Filter(filter);
    markStoredFilter(instance, filter);
    const ctx = context ?? getModelContext(filter);
    if (ctx) setModelContext(instance, ctx);
    return instance;
  }

  public castType(filter: Filter): Filter {
    if (!filter) return filter;
    const instance = new Filter(filter);
    markStoredFilter(instance, filter);
    const ctx = getModelContext(this) ?? getModelContext(filter);
    if (ctx) setModelContext(instance, ctx);
    return instance;
  }

  static async supportToggle(_context: NcContext) {
    return false;
  }

  public async getModel(ncMeta = Noco.ncMeta): Promise<Model> {
    const context = this.context;
    return this.fk_view_id
      ? (await View.get(context, this.fk_view_id, false, ncMeta)).getModel(
          ncMeta,
        )
      : Model.getByIdOrName(
          context,
          {
            id: this.fk_model_id,
          },
          ncMeta,
        );
  }

  /**
   * A filter's parent must be a group of the same owner (view, hook, column,
   * widget, row colouring, RLS policy): children are read by `fk_parent_id`,
   * so a cross-owner parent would make the filter part of another owner's
   * tree. Every create and every move checks it here.
   */
  static async assertParentOfSameOwner(
    context: NcContext,
    filter: FilterOwner & { id?: string },
    parentId: string,
    ncMeta = Noco.ncMeta,
  ) {
    const parent = await ncMeta.metaGet2(
      context.workspace_id,
      context.base_id,
      MetaTable.FILTER_EXP,
      parentId,
    );
    if (
      parent?.is_group &&
      parent.id !== filter.id &&
      FILTER_OWNER_KEYS.every(
        (key) => (parent[key] ?? null) === (filter[key] ?? null),
      )
    ) {
      return;
    }
    if (parent?.fk_rls_policy_id || filter.fk_rls_policy_id) {
      NcError.get(context).forbidden(
        'Row-level security policy filters can only be changed through the policy',
      );
    }
    NcError.get(context).filterNotFound(parentId);
  }

  public static async insert(
    context: NcContext,
    filter: Partial<
      FilterType & { meta?: any | string; fk_value_col_id?: string }
    >,
    ncMeta = Noco.ncMeta,
  ) {
    if (filter.fk_parent_id) {
      await this.assertParentOfSameOwner(
        context,
        filter,
        filter.fk_parent_id,
        ncMeta,
      );
    }
    const insertObj = extractProps(filter, [
      'id',
      'fk_view_id',
      'fk_hook_id',
      'fk_level_id',
      'fk_link_col_id',
      'fk_value_col_id',
      'fk_parent_column_id',
      'fk_row_color_condition_id',
      'fk_rls_policy_id',
      'fk_button_col_id',
      'fk_column_id',
      'comparison_op',
      'comparison_sub_op',
      'value',
      'fk_parent_id',
      'is_group',
      'logical_op',
      'base_id',
      'source_id',
      'order',
      'meta',
      'enabled',
    ]);

    const referencedModelColName = [
      'fk_parent_column_id',
      'fk_view_id',
      'fk_hook_id',
      'fk_row_color_condition_id',
      'fk_link_col_id',
      'fk_rls_policy_id',
      'fk_button_col_id',
    ].find((k) => filter[k]);
    const replayKeepOrder = isReplay() && filter.order != null;
    if (!replayKeepOrder) {
      insertObj.order = await ncMeta.metaGetNextOrder(MetaTable.FILTER_EXP, {
        [referencedModelColName]: filter[referencedModelColName],
      });
    }

    if (!filter.source_id) {
      let model: { base_id?: string; source_id?: string };
      if (filter.fk_view_id && !filter.fk_parent_column_id) {
        model = await View.get(context, filter.fk_view_id, false, ncMeta);
      } else if (filter.fk_hook_id) {
        model = await Hook.get(context, filter.fk_hook_id, false, ncMeta);
      } else if (filter.fk_link_col_id) {
        model = await Column.get(
          context,
          { colId: filter.fk_link_col_id },
          ncMeta,
        );
      } else if (filter.fk_parent_column_id) {
        model = await Column.get(
          context,
          { colId: filter.fk_parent_column_id },
          ncMeta,
        );
      } else if (filter.fk_button_col_id) {
        model = await Column.get(
          context,
          { colId: filter.fk_button_col_id },
          ncMeta,
        );
      } else if (filter.fk_column_id) {
        model = await Column.get(
          context,
          { colId: filter.fk_column_id },
          ncMeta,
        );
      } else if (filter.fk_level_id) {
        const level = await ListViewLevel.get(
          context,
          filter.fk_level_id,
          ncMeta,
        );
        if (level?.fk_model_id) {
          model = await Model.get(context, level.fk_model_id, false, ncMeta);
        }
      } else {
        NcError.invalidFilter(JSON.stringify(filter));
      }

      if (model != null) {
        insertObj.source_id = model.source_id;
      }
    }
    if (!insertObj.meta) {
      insertObj.meta = {};
    }
    insertObj.meta = stringifyMetaProp(insertObj);

    const row = await ncMeta.metaInsert2(
      context.workspace_id,
      context.base_id,
      MetaTable.FILTER_EXP,
      insertObj,
    );
    // Sequential: each child reads the next `order` before inserting, so
    // concurrent inserts would all take the same one.
    for (const f of filter?.children ?? []) {
      await this.insert(
        context,
        {
          ...f,
          // The parent's owner, every key of it: the parent check compares them all.
          ...Object.fromEntries(FILTER_OWNER_KEYS.map((k) => [k, filter[k]])),
          fk_parent_id: row.id,
        },
        ncMeta,
      );
    }
    return await this.redisPostInsert(context, row.id, filter, ncMeta);
  }

  static async redisPostInsert(
    context: NcContext,
    id,
    filter: Partial<FilterType>,
    ncMeta = Noco.ncMeta,
  ) {
    if (
      !(
        id &&
        (filter.fk_view_id ||
          filter.fk_hook_id ||
          filter.fk_parent_column_id ||
          filter.fk_level_id ||
          filter.fk_button_col_id)
      )
    ) {
      NcError.get(context).badRequest(
        `Mandatory fields missing in FILTER_EXP cache population : id(${id}), fk_view_id(${filter.fk_view_id}), fk_hook_id(${filter.fk_hook_id}), fk_parent_column_id(${filter.fk_parent_column_id}), fk_level_id(${filter.fk_level_id}), fk_button_col_id(${filter.fk_button_col_id})`,
      );
    }
    const key = `${CacheScope.FILTER_EXP}:${id}`;
    let value = await NocoCache.get(context, key, CacheGetType.TYPE_OBJECT);
    if (!value) {
      /* get from db */
      value = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.FILTER_EXP,
        id,
      );

      /* store in redis */
      await NocoCache.set(context, key, value).then(async () => {
        /* append key to relevant lists */
        const p = [];
        if (filter.fk_view_id) {
          p.push(
            NocoCache.appendToList(
              context,
              CacheScope.FILTER_EXP,
              [FilterCacheScope.VIEW, filter.fk_view_id],
              key,
            ),
          );
        }
        if (filter.fk_hook_id) {
          p.push(
            NocoCache.appendToList(
              context,
              CacheScope.FILTER_EXP,
              [FilterCacheScope.HOOK, filter.fk_hook_id],
              key,
            ),
          );
        }
        if (filter.fk_parent_column_id) {
          p.push(
            NocoCache.appendToList(
              context,
              CacheScope.FILTER_EXP,
              [FilterCacheScope.PARENT_COLUMN, filter.fk_parent_column_id],
              key,
            ),
          );
        }
        if (filter.fk_parent_id) {
          if (filter.fk_view_id) {
            p.push(
              NocoCache.appendToList(
                context,
                CacheScope.FILTER_EXP,
                [FilterCacheScope.VIEW, filter.fk_view_id, filter.fk_parent_id],
                key,
              ),
            );
          }
          if (filter.fk_hook_id) {
            p.push(
              NocoCache.appendToList(
                context,
                CacheScope.FILTER_EXP,
                [FilterCacheScope.HOOK, filter.fk_hook_id, filter.fk_parent_id],
                key,
              ),
            );
          }
          if (filter.fk_parent_column_id) {
            p.push(
              NocoCache.appendToList(
                context,
                CacheScope.FILTER_EXP,
                [
                  FilterCacheScope.PARENT_COLUMN,
                  filter.fk_parent_column_id,
                  filter.fk_parent_id,
                ],
                key,
              ),
            );
          }
          if (filter.fk_rls_policy_id) {
            p.push(
              NocoCache.appendToList(
                context,
                CacheScope.FILTER_EXP,
                [
                  FilterCacheScope.RLS_POLICY,
                  filter.fk_rls_policy_id,
                  filter.fk_parent_id,
                ],
                key,
              ),
            );
          }
          p.push(
            NocoCache.appendToList(
              context,
              CacheScope.FILTER_EXP,
              [FilterCacheScope.PARENT, filter.fk_parent_id],
              key,
            ),
          );
        }
        if (filter.fk_column_id) {
          p.push(
            NocoCache.appendToList(
              context,
              CacheScope.FILTER_EXP,
              [FilterCacheScope.COLUMN, filter.fk_column_id],
              key,
            ),
          );
        }
        if (filter.fk_rls_policy_id) {
          p.push(
            NocoCache.appendToList(
              context,
              CacheScope.FILTER_EXP,
              [FilterCacheScope.RLS_POLICY, filter.fk_rls_policy_id],
              key,
            ),
          );
        }
        if (filter.fk_button_col_id) {
          p.push(
            NocoCache.appendToList(
              context,
              CacheScope.FILTER_EXP,
              [FilterCacheScope.BUTTON_COLUMN, filter.fk_button_col_id],
              key,
            ),
          );
        }
        await Promise.all(p);
      });
    }

    // on new filter creation delete any optimised single query cache
    {
      // if not a view filter then no need to delete
      if (filter.fk_view_id) {
        const view = await View.get(context, filter.fk_view_id, false, ncMeta);

        // View may be missing if it was deleted concurrently or the filter
        // is orphaned — skip cache invalidation rather than throwing.
        if (view) {
          await View.clearSingleQueryCache(
            context,
            view.fk_model_id,
            [view],
            ncMeta,
          );
        }
      }
    }

    return this.castType(value, context);
  }

  static async update(
    context: NcContext,
    id,
    filter: Partial<Filter>,
    ncMeta = Noco.ncMeta,
  ) {
    const updateObj = extractProps(filter, [
      'fk_column_id',
      'comparison_op',
      'comparison_sub_op',
      'value',
      'fk_parent_id',
      // Allow re-tagging a filter to a list-view level. Needed so the GUI can heal
      // legacy filters that were saved with fk_level_id = null (counted but never
      // applied) by assigning them to the level that owns their column.
      'fk_level_id',
      'is_group',
      'logical_op',
      'fk_value_col_id',
      'meta',
      'order',
      'enabled',
    ]);

    const current =
      'fk_parent_id' in updateObj
        ? await ncMeta.metaGet2(
            context.workspace_id,
            context.base_id,
            MetaTable.FILTER_EXP,
            id,
          )
        : null;
    const movedFrom =
      current &&
      (current.fk_parent_id ?? null) !== (updateObj.fk_parent_id ?? null)
        ? current
        : null;

    if (movedFrom && updateObj.fk_parent_id) {
      await this.assertParentOfSameOwner(
        context,
        movedFrom,
        updateObj.fk_parent_id,
        ncMeta,
      );
    }

    if (!updateObj.meta) {
      updateObj.meta = {};
    }
    updateObj.meta = stringifyMetaProp(updateObj);

    // set meta
    const res = await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.FILTER_EXP,
      updateObj,
      id,
    );

    // Awaited on purpose: off a transaction `attachToTransaction` runs the
    // callback inline, and the `this.get` below would otherwise read the
    // pre-update row out of cache while this query is still in flight. On a
    // transaction it queues and returns undefined, so awaiting is a no-op.
    await ncMeta.knex.attachToTransaction(async () => {
      // Merge the committed row rather than `updateObj`: `value` is a TEXT
      // column, so the row the DB now holds is not the one the caller sent
      // (100 vs "100"). Never del+set here - `set` rebuilds parentKeys from
      // the existing wrapper, so dropping the key first would leave this
      // filter with no child->parent pointers for `deepDel` to prune.
      const cacheKey = `${CacheScope.FILTER_EXP}:${id}`;
      try {
        if (movedFrom) {
          await this.clearMovedFilterLists(
            context,
            movedFrom,
            updateObj.fk_parent_id,
          );
        }

        const cached = await NocoCache.get(
          context,
          cacheKey,
          CacheGetType.TYPE_OBJECT,
        );
        if (!cached) return;

        // Not `ncMeta`: queued callbacks drain after the commit, so a
        // transactional `ncMeta` is already complete and would throw here.
        // The row is committed by then, so the base connection sees it.
        const row = await Noco.ncMeta.metaGet2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          { id },
        );
        if (row) await NocoCache.update(context, cacheKey, row);
      } catch (e) {
        // A stale cache entry must not fail the update that succeeded.
        logger.error(`Failed to refresh filter cache for ${id}`, e);
      }
    });

    // on update delete any optimised single query cache
    {
      const filter = await this.get(context, id, ncMeta);
      // if not a view filter then no need to delete
      if (filter?.fk_view_id) {
        const view = await View.get(context, filter.fk_view_id, false, ncMeta);
        if (view) {
          await View.clearSingleQueryCache(
            context,
            view.fk_model_id,
            [{ id: filter.fk_view_id }],
            ncMeta,
          );
        }
      }
    }

    return res;
  }

  // Child lists are keyed by parent, so a move leaves the filter listed under
  // its old group. Drop both groups' lists; they reload from the DB.
  protected static async clearMovedFilterLists(
    context: NcContext,
    filter: Filter,
    newParentId: string | null | undefined,
  ) {
    const owners: [FilterCacheScope, string | undefined][] = [
      [FilterCacheScope.VIEW, filter.fk_view_id],
      [FilterCacheScope.HOOK, filter.fk_hook_id],
      [FilterCacheScope.PARENT_COLUMN, filter.fk_parent_column_id],
      [FilterCacheScope.RLS_POLICY, filter.fk_rls_policy_id],
      [FilterCacheScope.WIDGET, filter.fk_widget_id],
    ];
    const listKey = (...parts: string[]) =>
      `${CacheScope.FILTER_EXP}:${parts.join(':')}:list`;

    const keys: string[] = [];
    for (const parentId of [filter.fk_parent_id, newParentId]) {
      if (!parentId) continue;
      keys.push(listKey(FilterCacheScope.PARENT, parentId));
      for (const [scope, ownerId] of owners) {
        if (ownerId) keys.push(listKey(scope, ownerId, parentId));
      }
    }
    // The widget root list holds only top-level filters.
    if (filter.fk_widget_id) {
      keys.push(listKey(FilterCacheScope.WIDGET, filter.fk_widget_id));
    }

    if (keys.length) await NocoCache.del(context, keys);
  }

  static async delete(context: NcContext, id: string, ncMeta = Noco.ncMeta) {
    const filter = await this.get(context, id, ncMeta);

    // Guard against deleting an already-removed filter
    if (!filter) return;

    const deleteRecursively = async (filter: Filter) => {
      if (!filter || filter.id === filter.fk_parent_id) return;
      for (const f of (await filter?.getChildren(ncMeta)) || [])
        await deleteRecursively(f);
      await ncMeta.metaDelete(
        context.workspace_id,
        context.base_id,
        MetaTable.FILTER_EXP,
        filter.id,
      );
      await NocoCache.deepDel(
        context,
        `${CacheScope.FILTER_EXP}:${filter.id}`,
        CacheDelDirection.CHILD_TO_PARENT,
      );
    };
    await deleteRecursively(filter);

    // delete any optimised single query cache
    {
      // if not a view filter then no need to delete
      if (filter.fk_view_id) {
        const view = await View.get(context, filter.fk_view_id, false, ncMeta);

        if (view) {
          await View.clearSingleQueryCache(
            context,
            view.fk_model_id,
            [{ id: filter.fk_view_id }],
            ncMeta,
          );
        }
      }
    }
  }

  public getColumn(ncMeta = Noco.ncMeta): Promise<Column> {
    if (!this.fk_column_id) return null;
    return Column.get(
      this.context,
      {
        colId: this.fk_column_id,
      },
      ncMeta,
    );
  }

  public static async getFiltersByColumn(
    context: NcContext,
    columnId: string,
    ncMeta = Noco.ncMeta,
  ): Promise<Filter[]> {
    if (!columnId) return null;

    const filters = sortByFilterOrder(
      await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.FILTER_EXP,
        {
          condition: {
            fk_column_id: columnId,
          },
          orderBy: {
            order: 'asc',
          },
        },
      ),
    );

    return filters?.map((f) => this.castType(f, context));
  }

  public async getGroup(ncMeta = Noco.ncMeta): Promise<Filter> {
    if (!this.fk_parent_id) return null;
    const context = this.context;
    let filterObj = await NocoCache.get(
      context,
      `${CacheScope.FILTER_EXP}:${this.fk_parent_id}`,
      2,
    );
    if (!filterObj) {
      filterObj = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.FILTER_EXP,
        {
          id: this.fk_parent_id,
        },
      );
      await NocoCache.set(
        context,
        `${CacheScope.FILTER_EXP}:${this.fk_parent_id}`,
        filterObj,
      );
    }
    return this.castType(filterObj);
  }

  public async getChildren(ncMeta = Noco.ncMeta): Promise<Filter[]> {
    if (this.children) return this.children;
    if (!this.is_group || !this.id) return null;
    const context = this.context;
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.PARENT, this.id],
      {
        key: 'order',
      },
    );
    let { list: childFilters } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !childFilters.length) {
      childFilters = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: {
              fk_parent_id: this.id,
            },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.PARENT, this.id],
        childFilters,
      );
    }
    return childFilters && childFilters.map((f) => this.castType(f));
  }

  // public static async getFilter({
  //   viewId
  // }: {
  //   viewId: string;
  // }): Promise<Filter> {
  //   if (!viewId) return null;
  //
  //   const filterObj = await ncMeta.metaGet2(
  // context.workspace_id,
  // context.base_id,
  //     MetaTable.FILTER_EXP,
  //     { fk_view_id: viewId, fk_parent_id: null }
  //   );
  //   return filterObj && new Filter(filterObj);
  // }

  public static async getFilterObject(
    context: NcContext,
    {
      viewId,
      hookId,
      linkColId,
      parentColId,
      widgetId,
      rlsPolicyId,
      buttonColId,
    }: {
      viewId?: string;
      hookId?: string;
      linkColId?: string;
      parentColId?: string;
      widgetId?: string;
      rlsPolicyId?: string;
      buttonColId?: string;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<FilterType> {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [
        parentColId ||
          viewId ||
          hookId ||
          linkColId ||
          widgetId ||
          rlsPolicyId ||
          buttonColId,
      ],
      {
        key: 'order',
      },
    );
    let { list: filters } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !filters.length) {
      const condition: Record<string, string> = {};

      if (viewId && !parentColId) {
        condition.fk_view_id = viewId;
      } else if (hookId) {
        condition.fk_hook_id = hookId;
      } else if (linkColId) {
        condition.fk_link_col_id = linkColId;
      } else if (parentColId) {
        condition.fk_parent_column_id = parentColId;
      } else if (widgetId) {
        condition.fk_widget_id = widgetId;
      } else if (rlsPolicyId) {
        condition.fk_rls_policy_id = rlsPolicyId;
      } else if (buttonColId) {
        condition.fk_button_col_id = buttonColId;
      }

      filters = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition,
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );

      let filterCacheScope: FilterCacheScope;

      if (parentColId) {
        filterCacheScope = FilterCacheScope.PARENT_COLUMN;
      } else if (viewId) {
        filterCacheScope = FilterCacheScope.VIEW;
      } else if (hookId) {
        filterCacheScope = FilterCacheScope.HOOK;
      } else if (linkColId) {
        filterCacheScope = FilterCacheScope.LINK_COL;
      } else if (widgetId) {
        filterCacheScope = FilterCacheScope.WIDGET;
      } else if (rlsPolicyId) {
        filterCacheScope = FilterCacheScope.RLS_POLICY;
      } else if (buttonColId) {
        filterCacheScope = FilterCacheScope.BUTTON_COLUMN;
      }

      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [
          filterCacheScope,
          parentColId ||
            viewId ||
            hookId ||
            linkColId ||
            widgetId ||
            rlsPolicyId ||
            buttonColId,
        ],
        filters,
      );
    }

    const result: FilterType = {
      is_group: true,
      children: [],
      logical_op: 'and',
    };

    /**
     * NOTE:
     * Earlier implementation relied on filter creation order when attaching children.
     * Now that filters support reordering, creation order is no longer reliable.
     *
     * This caused flattened filters to appear in the wrong sequence, leading to
     * incorrect parent–child relationships during import / duplicate base flows.
     *
     * The new approach explicitly groups by `fk_parent_id`, sorts by `order`,
     * and flattens the tree deterministically to preserve correct hierarchy.
     */

    // parentId -> children
    const childrenMap = new Map<string, FilterType[]>();

    // 1️⃣ Group by fk_parent_id
    for (const filter of filters) {
      const parentId = filter.fk_parent_id ?? 'root';

      if (!childrenMap.has(parentId)) {
        childrenMap.set(parentId, []);
      }

      childrenMap.get(parentId)!.push(filter);
    }

    // 2️⃣ Sort siblings by order
    for (const [, list] of childrenMap) {
      list.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
    }

    // 3️⃣ DFS → FLAT push (parent first, then children)
    const flat: FilterType[] = [];

    const walk = (parentId: string) => {
      const children = childrenMap.get(parentId);
      if (!children) return;

      for (const child of children) {
        flat.push(child);
        walk(child.id!);
      }
    };

    walk('root');

    // 4️⃣ Assign flat ordered result
    result.children = flat;

    return result;
  }

  // skip viewWebhookManager for this, deleteAll is not a standalone operation, it's invoked by view service
  // Form-field conditions also carry fk_view_id; they are kept unless the view itself is deleted.
  static async deleteAll(
    context: NcContext,
    viewId: string,
    ncMeta = Noco.ncMeta,
    {
      includeFieldConditions = false,
    }: { includeFieldConditions?: boolean } = {},
  ) {
    const filter = await this.getFilterObject(context, { viewId }, ncMeta);
    if (!includeFieldConditions) {
      filter.children = filter.children?.filter((f) => !f.fk_parent_column_id);
    }

    const deleteRecursively = async (filter) => {
      if (!filter) return;
      for (const f of filter?.children || []) await deleteRecursively(f);
      if (filter.id) {
        await ncMeta.metaDelete(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          filter.id,
        );
        await NocoCache.deepDel(
          context,
          `${CacheScope.FILTER_EXP}:${filter.id}`,
          CacheDelDirection.CHILD_TO_PARENT,
        );
      }
    };
    await deleteRecursively(filter);

    // on update delete any optimised single query cache
    {
      const view = await View.get(context, viewId, false, ncMeta);
      if (view) {
        await View.clearSingleQueryCache(
          context,
          view.fk_model_id,
          [view],
          ncMeta,
        );
      }
    }
  }

  static async deleteAllByHook(
    context: NcContext,
    hookId: string,
    ncMeta = Noco.ncMeta,
  ) {
    const filter = await this.getFilterObject(context, { hookId }, ncMeta);

    const deleteRecursively = async (filter) => {
      if (!filter) return;
      for (const f of filter?.children || []) await deleteRecursively(f);
      if (filter.id) {
        await ncMeta.metaDelete(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          filter.id,
        );
        await NocoCache.deepDel(
          context,
          `${CacheScope.FILTER_EXP}:${filter.id}`,
          CacheDelDirection.CHILD_TO_PARENT,
        );
      }
    };
    await deleteRecursively(filter);
  }

  static async deleteAllByRlsPolicy(
    context: NcContext,
    rlsPolicyId: string,
    ncMeta = Noco.ncMeta,
  ) {
    const filter = await this.getFilterObject(context, { rlsPolicyId }, ncMeta);

    const deleteRecursively = async (filter) => {
      if (!filter) return;
      for (const f of filter?.children || []) await deleteRecursively(f);
      if (filter.id) {
        await ncMeta.metaDelete(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          filter.id,
        );
        await NocoCache.deepDel(
          context,
          `${CacheScope.FILTER_EXP}:${filter.id}`,
          CacheDelDirection.CHILD_TO_PARENT,
        );
      }
    };
    await deleteRecursively(filter);
  }

  static async deleteAllByParentColumn(
    context: NcContext,
    parentColId: string,
    ncMeta = Noco.ncMeta,
  ) {
    const filter = await this.getFilterObject(context, { parentColId }, ncMeta);

    const deleteRecursively = async (filter) => {
      if (!filter) return;
      for (const f of filter?.children || []) await deleteRecursively(f);
      if (filter.id) {
        await ncMeta.metaDelete(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          filter.id,
        );
        await NocoCache.deepDel(
          context,
          `${CacheScope.FILTER_EXP}:${filter.id}`,
          CacheDelDirection.CHILD_TO_PARENT,
        );
      }
    };
    await deleteRecursively(filter);
  }

  public static async get(
    context: NcContext,
    id: string,
    ncMeta = Noco.ncMeta,
  ) {
    let filterObj =
      id &&
      (await NocoCache.get(
        context,
        `${CacheScope.FILTER_EXP}:${id}`,
        CacheGetType.TYPE_OBJECT,
      ));
    if (!filterObj) {
      filterObj = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.FILTER_EXP,
        {
          id,
        },
      );
      await NocoCache.set(context, `${CacheScope.FILTER_EXP}:${id}`, filterObj);
    }
    return this.castType(filterObj, context);
  }

  static async allViewFilterList(
    context: NcContext,
    { viewId }: { viewId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.VIEW, viewId],
      // Ordering the DB read alone would only fix a cache miss. Affects the
      // v3 filter tree and filterList?includeAllFilters=true response order —
      // record filtering reads through rootFilterList, already ordered.
      { key: 'order' },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;

    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: { fk_view_id: viewId },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.VIEW, viewId],
        filterObjs,
      );
    }

    return filterObjs?.map((f) => this.castType(f, context)) || [];
  }

  static async allHookFilterList(
    context: NcContext,
    { hookId }: { hookId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.HOOK, hookId],
      { key: 'order' },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;

    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: { fk_hook_id: hookId },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.HOOK, hookId],
        filterObjs,
      );
    }

    return filterObjs?.map((f) => this.castType(f, context)) || [];
  }

  static async rootFilterList(
    context: NcContext,
    { viewId }: { viewId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.VIEW, viewId],
      {
        key: 'order',
      },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;

    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: { fk_view_id: viewId },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.VIEW, viewId],
        filterObjs,
      );
    }

    return filterObjs
      ?.filter((f) => !f.fk_parent_id)
      ?.map((f) => this.castType(f, context));
  }

  static async rootFilterListByHook(
    context: NcContext,
    { hookId }: { hookId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.VIEW, hookId],
      { key: 'order' },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: { fk_hook_id: hookId },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.HOOK, hookId],
        filterObjs,
      );
    }
    return filterObjs
      ?.filter((f) => !f.fk_parent_id)
      ?.map((f) => this.castType(f, context));
  }

  /** Every filter row of an RLS policy, roots and nested children alike. */
  protected static async filterObjsByRlsPolicy(
    context: NcContext,
    { rlsPolicyId }: { rlsPolicyId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.RLS_POLICY, rlsPolicyId],
      { key: 'order' },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: { fk_rls_policy_id: rlsPolicyId },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.RLS_POLICY, rlsPolicyId],
        filterObjs,
      );
    }
    return filterObjs;
  }

  static async rootFilterListByRlsPolicy(
    context: NcContext,
    { rlsPolicyId }: { rlsPolicyId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const filterObjs = await this.filterObjsByRlsPolicy(
      context,
      { rlsPolicyId },
      ncMeta,
    );
    return filterObjs
      ?.filter((f) => !f.fk_parent_id)
      ?.map((f) => this.castType(f, context));
  }

  /**
   * The same policy's filters, but as root filters with their `children`
   * already populated in memory.
   *
   * RLS enforcement must use this, not `rootFilterListByRlsPolicy`. That one
   * returns root rows with `children` unset, so `getChildren` reloads them
   * straight from the cache *after* `resolveRlsDynamicValues` has run — a
   * placeholder nested inside a filter group would never be substituted and
   * would reach SQL as literal `{currentUser.x}` text. Under a negated
   * operator that literal inverts into a match-everything clause.
   *
   * Resolving the whole tree up front also makes `getChildren` a no-op: it
   * short-circuits on an already-set `children`, so the substituted children
   * are the ones that get compiled.
   */
  static async rootFilterTreeByRlsPolicy(
    context: NcContext,
    { rlsPolicyId }: { rlsPolicyId: string },
    ncMeta = Noco.ncMeta,
  ): Promise<Filter[]> {
    const filterObjs = await this.filterObjsByRlsPolicy(
      context,
      { rlsPolicyId },
      ncMeta,
    );

    return linkFilterRowsIntoTree(
      (filterObjs ?? []).map((f) => this.castType(f, context)),
    );
  }

  static async rootFilterListByParentColumn(
    context: NcContext,
    { parentColId }: { parentColId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.PARENT_COLUMN, parentColId],
      { key: 'order' },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: { fk_parent_column_id: parentColId },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.PARENT_COLUMN, parentColId],
        filterObjs,
      );
    }
    return filterObjs
      ?.filter((f) => !f.fk_parent_id)
      ?.map((f) => this.castType(f, context));
  }

  static async parentFilterList(
    context: NcContext,
    {
      parentId,
    }: {
      parentId: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.PARENT, parentId],
      { key: 'order' },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: {
              fk_parent_id: parentId,
              // fk_view_id: viewId,
            },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.PARENT, parentId],
        filterObjs,
      );
    }
    return filterObjs?.map((f) => this.castType(f, context));
  }

  static async parentFilterListByHook(
    context: NcContext,
    {
      hookId,
      parentId,
    }: {
      hookId: string;
      parentId: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.HOOK, hookId, parentId],
      {
        key: 'order',
      },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: {
              fk_parent_id: parentId,
              fk_hook_id: hookId,
            },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.HOOK, hookId, parentId],
        filterObjs,
      );
    }
    return filterObjs?.map((f) => this.castType(f, context));
  }

  static async parentFilterListByParentColumn(
    context: NcContext,
    {
      parentColId,
      parentId,
    }: {
      parentColId: string;
      parentId: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.PARENT_COLUMN, parentColId, parentId],
      {
        key: 'order',
      },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: {
              fk_parent_id: parentId,
              fk_parent_column_id: parentColId,
            },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.PARENT_COLUMN, parentColId, parentId],
        filterObjs,
      );
    }
    return filterObjs?.map((f) => this.castType(f, context));
  }

  static async hasEmptyOrNullFilters(
    context: NcContext,
    baseId: string,
    ncMeta = Noco.ncMeta,
  ) {
    const emptyOrNullFilterObjs = await ncMeta.metaList2(
      context.workspace_id,
      context.base_id,
      MetaTable.FILTER_EXP,
      {
        condition: {
          base_id: baseId,
        },
        xcCondition: {
          _or: [
            {
              comparison_op: {
                eq: 'null',
              },
            },
            {
              comparison_op: {
                eq: 'notnull',
              },
            },
            {
              comparison_op: {
                eq: 'empty',
              },
            },
            {
              comparison_op: {
                eq: 'notempty',
              },
            },
          ],
        },
      },
    );
    return emptyOrNullFilterObjs.length > 0;
  }

  static async rootFilterListByLink(
    _context: NcContext,
    { columnId: _columnId }: { columnId: string },
    _ncMeta = Noco.ncMeta,
  ) {
    return [];
  }

  @NcCache({ key: (args) => args[1].linkColumnId })
  static async allLinkFilterList(
    context: NcContext,
    { linkColumnId }: { linkColumnId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.LINK_COL, linkColumnId],
      { key: 'order' },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;

    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: { fk_link_col_id: linkColumnId },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.LINK_COL, linkColumnId],
        filterObjs,
      );
    }

    return filterObjs?.map((f) => this.castType(f, context)) || [];
  }

  static async updateAllChildrenLogicalOp(
    context: NcContext,
    {
      parentFilterId,
      logicalOp,
      viewId,
    }: { viewId: string; parentFilterId: string; logicalOp: 'and' | 'or' },
    ncMeta = Noco.ncMeta,
  ) {
    let filters;
    if (parentFilterId === 'root') {
      filters = await Filter.rootFilterList(context, { viewId }, ncMeta);
    } else {
      const filter = await this.get(context, parentFilterId);
      if (!filter.is_group) {
        return;
      }
      filters = await filter.getChildren(ncMeta);
    }

    for (const child of filters || []) {
      await Filter.update(context, child.id, { logical_op: logicalOp }, ncMeta);
    }
  }

  async extractRelatedParentMetas(ncMeta = Noco.ncMeta) {
    const context = this.context;
    let parentData:
      | {
          view: View;
        }
      | {
          hook: Hook;
        }
      | {
          linkColumn: Column;
        };

    if (this.fk_view_id) {
      parentData = {
        view: await View.get(context, this.fk_view_id, false, ncMeta),
      };
    } else if (this.fk_hook_id) {
      parentData = {
        hook: await Hook.get(context, this.fk_hook_id, false, ncMeta),
      };
    } else if (this.fk_link_col_id) {
      parentData = {
        linkColumn: await Column.get(
          context,
          { colId: this.fk_link_col_id },
          ncMeta,
        ),
      };
    }

    return parentData;
  }

  static async rootFilterListByWidget(
    _context: NcContext,
    _params: any,
    _ncMeta = Noco.ncMeta,
  ) {
    return [];
  }

  static async allButtonFilterList(
    context: NcContext,
    { buttonColId }: { buttonColId: string },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(
      context,
      CacheScope.FILTER_EXP,
      [FilterCacheScope.BUTTON_COLUMN, buttonColId],
      { key: 'order' },
    );
    let { list: filterObjs } = cachedList;
    const { isNoneList } = cachedList;

    if (!isNoneList && !filterObjs.length) {
      filterObjs = sortByFilterOrder(
        await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          {
            condition: { fk_button_col_id: buttonColId },
            orderBy: {
              order: 'asc',
            },
          },
        ),
      );
      await NocoCache.setList(
        context,
        CacheScope.FILTER_EXP,
        [FilterCacheScope.BUTTON_COLUMN, buttonColId],
        filterObjs,
      );
    }

    return filterObjs?.map((f) => this.castType(f, context)) || [];
  }

  static async rootFilterListByButtonColumn(
    _context: NcContext,
    { buttonColId: _buttonColId }: { buttonColId: string },
    _ncMeta = Noco.ncMeta,
  ) {
    return [];
  }

  static async deleteAllByButtonColumn(
    context: NcContext,
    buttonColId: string,
    ncMeta = Noco.ncMeta,
  ) {
    const filter = await this.getFilterObject(context, { buttonColId }, ncMeta);

    const deleteRecursively = async (filter) => {
      if (!filter) return;
      for (const f of filter?.children || []) await deleteRecursively(f);
      if (filter.id) {
        await ncMeta.metaDelete(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          filter.id,
        );
        await NocoCache.deepDel(
          context,
          `${CacheScope.FILTER_EXP}:${filter.id}`,
          CacheDelDirection.CHILD_TO_PARENT,
        );
      }
    };
    await deleteRecursively(filter);
  }
}
