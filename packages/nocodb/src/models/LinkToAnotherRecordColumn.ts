import { isMMOrMMLike, RelationTypes } from 'nocodb-sdk';
import type { BoolType } from 'nocodb-sdk';
import type Filter from '~/models/Filter';
import type { NcContext } from '~/interface/config';
import Model from '~/models/Model';
import Column from '~/models/Column';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import { extractProps } from '~/helpers/extractProps';
import { CacheGetType, CacheScope, MetaTable } from '~/utils/globals';
import { View } from '~/models/index';
import {
  getModelContext,
  setModelContext,
  throwMissingContext,
} from '~/helpers/modelContext';

export default class LinkToAnotherRecordColumn {
  protected _context: {
    refContext: NcContext;
    mmContext: NcContext;
  };
  protected _parentChildContext: {
    parentContext: NcContext;
    childContext: NcContext;
    refContext: NcContext;
    mmContext: NcContext;
  };

  id: string;

  fk_workspace_id?: string;
  base_id?: string;

  fk_column_id: string;
  fk_child_column_id?: string;
  fk_parent_column_id?: string;
  fk_mm_model_id?: string;
  fk_mm_child_column_id?: string;
  fk_mm_parent_column_id?: string;
  // Per-link ordering (v2 links only). Two system Order columns on the junction
  // table, one grouped by each FK: the "child order" column orders rows within
  // each child (i.e. orders the parents linked to a child), the "parent order"
  // column orders rows within each parent. Null for v1 links / external sources.
  fk_mm_child_order_column_id?: string;
  fk_mm_parent_order_column_id?: string;
  fk_related_model_id?: string;

  // following columns will be only used for cross base link and for normal link, these will be null
  fk_related_base_id?: string;
  fk_mm_base_id?: string;
  fk_related_source_id?: string;
  fk_mm_source_id?: string;

  fk_target_view_id?: string | null;
  fk_display_value_column_id?: string | null;

  dr?: string;
  ur?: string;
  fk_index_name?: string;

  type: 'hm' | 'bt' | 'mm' | 'oo' | 'om' | 'mo';
  virtual: BoolType;

  mmModel?: Model;
  relatedTable?: Model;
  // childModel?: Model;
  // parentModel?: Model;
  mmChildColumn?: Column;
  mmParentColumn?: Column;
  childColumn?: Column;
  parentColumn?: Column;

  filter?: Filter;
  version?: number;

  constructor(data: Partial<LinkToAnotherRecordColumn>) {
    Object.assign(this, {
      virtual: false,
      ...data,
    });
  }

  get context(): NcContext {
    const ctx = getModelContext(this);
    if (ctx) return ctx;
    if (this.fk_workspace_id && this.base_id) {
      return {
        workspace_id: this.fk_workspace_id,
        base_id: this.base_id,
      } as NcContext;
    }
    throwMissingContext('LinkToAnotherRecordColumn');
  }

  public async getChildColumn(ncMeta = Noco.ncMeta): Promise<Column> {
    const { childContext } = await this.getParentChildContext();
    return (this.childColumn = await Column.get(
      childContext,
      {
        colId: this.fk_child_column_id,
      },
      ncMeta,
    ));
  }

  public async getMMChildColumn(ncMeta = Noco.ncMeta): Promise<Column> {
    const { mmContext } = this.getRelContext();

    return (this.mmChildColumn = await Column.get(
      mmContext,
      {
        colId: this.fk_mm_child_column_id,
      },
      ncMeta,
    ));
  }

  // The junction Order column grouped by the child FK (orders parents per child).
  // mmContext is resolved from this link's own context (see getRelContext), so
  // a same-base junction (fk_mm_base_id null) is never looked up in a caller's
  // unrelated base.
  public async getMMChildOrderColumn(
    ncMeta = Noco.ncMeta,
  ): Promise<Column | null> {
    if (!this.fk_mm_child_order_column_id) return null;
    const { mmContext } = this.getRelContext();
    return Column.get(
      mmContext,
      { colId: this.fk_mm_child_order_column_id },
      ncMeta,
    );
  }

  // The junction Order column grouped by the parent FK (orders children per parent).
  public async getMMParentOrderColumn(
    ncMeta = Noco.ncMeta,
  ): Promise<Column | null> {
    if (!this.fk_mm_parent_order_column_id) return null;
    const { mmContext } = this.getRelContext();
    return Column.get(
      mmContext,
      { colId: this.fk_mm_parent_order_column_id },
      ncMeta,
    );
  }

  public async getParentColumn(ncMeta = Noco.ncMeta): Promise<Column> {
    const { parentContext } = await this.getParentChildContext();

    return (this.parentColumn = await Column.get(
      parentContext,
      {
        colId: this.fk_parent_column_id,
      },
      ncMeta,
    ));
  }

  public async getMMParentColumn(ncMeta = Noco.ncMeta): Promise<Column> {
    const { mmContext } = this.getRelContext();
    return (this.mmParentColumn = await Column.get(
      mmContext,
      {
        colId: this.fk_mm_parent_column_id,
      },
      ncMeta,
    ));
  }

  public async getMMModel(ncMeta = Noco.ncMeta): Promise<Model> {
    // mmContext is resolved relative to THIS link's own base (like
    // getRelatedTable / getMMChildColumn), never a caller's context. Otherwise
    // a different base (e.g. a cross-base lookup chain) plus a same-base
    // junction (fk_mm_base_id null) would resolve the junction model in the
    // wrong base and miss it.
    const { mmContext } = this.getRelContext();
    return (this.mmModel = await Model.getByIdOrName(
      mmContext,
      {
        id: this.fk_mm_model_id,
      },
      ncMeta,
    ));
  }

  public async getRelatedTable(ncMeta = Noco.ncMeta): Promise<Model> {
    const { refContext } = this.getRelContext();
    return (this.relatedTable = await Model.getByIdOrName(
      refContext,
      {
        id: this.fk_related_model_id,
      },
      ncMeta,
    ));
  }

  public static async insert(
    context: NcContext,
    data: Partial<LinkToAnotherRecordColumn>,
    ncMeta = Noco.ncMeta,
  ) {
    const insertObj = extractProps(data, [
      'fk_column_id',
      'type',
      'fk_child_column_id',
      'fk_parent_column_id',
      'fk_mm_model_id',
      'fk_mm_child_column_id',
      'fk_mm_parent_column_id',
      'fk_mm_child_order_column_id',
      'fk_mm_parent_order_column_id',
      'fk_target_view_id',
      'fk_display_value_column_id',
      'ur',
      'dr',
      'fk_index_name',
      'fk_related_model_id',
      'virtual',
      'fk_related_base_id',
      'fk_mm_base_id',
      'fk_related_source_id',
      'fk_mm_source_id',
      'version',
    ]);

    await ncMeta.metaInsert2(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_RELATIONS,
      insertObj,
    );
    return this.read(context, data.fk_column_id, ncMeta);
  }

  async getChildView(table: Model = undefined, ncMeta = Noco.ncMeta) {
    const context = table?.context ?? this.context;
    if (this.fk_target_view_id) {
      return View.get(context, this.fk_target_view_id, false, ncMeta);
    }
    if (!table?.id) return;
    // Fall back to the table's default view — the first collaborative GRID
    // view (cached) — not the raw index-0 view, which is unordered and can be
    // another user's personal view.
    return View.getFirstCollaborativeView(context, table.id, ncMeta);
  }

  public static async read(
    context: NcContext,
    columnId: string,
    ncMeta = Noco.ncMeta,
    // already read from the cache by `Column.list`
    cached?: Record<string, unknown> | null,
  ) {
    let colData =
      columnId &&
      (cached !== undefined
        ? cached
        : await NocoCache.get(
            context,
            `${CacheScope.COL_RELATION}:${columnId}`,
            CacheGetType.TYPE_OBJECT,
          ));
    if (!colData) {
      colData = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.COL_RELATIONS,
        { fk_column_id: columnId },
      );
      await NocoCache.set(
        context,
        `${CacheScope.COL_RELATION}:${columnId}`,
        colData,
      );
    }
    if (!colData) return null;
    const instance = new LinkToAnotherRecordColumn(colData);
    setModelContext(instance, context);
    return instance;
  }

  static async update(
    _context: NcContext,
    _fk_column_id: string,
    _param: {
      fk_target_view_id?: string | null;
      fk_display_value_column_id?: string | null;
    },
    _ncMeta = Noco.ncMeta,
  ) {
    // placeholder method
  }

  getRelContext() {
    if (this._context) {
      return this._context;
    }

    const context = this.context;
    let refContext = context;
    let mmContext = context;

    // if the related table is in different base
    if (
      this.fk_related_base_id &&
      this.fk_related_base_id !== context.base_id
    ) {
      refContext = {
        ...context,
        base_id: this.fk_related_base_id,
        // `permissions` is base-scoped (the request base's, preloaded by
        // middleware). Drop it so visibility checks against the related table
        // resolve the related base's own permissions instead of silently
        // inheriting the request base's — otherwise a cross-base
        // TABLE_VISIBILITY restriction is read against the wrong base, finds no
        // matching rule, and defaults to accessible (leaking the related table).
        permissions: undefined,
      };
    }

    // if the junction table is in different base
    if (this.fk_mm_base_id && this.fk_mm_base_id !== context.base_id) {
      mmContext = {
        ...context,
        base_id: this.fk_mm_base_id,
        // base-scoped — see the refContext note above
        permissions: undefined,
      };
    }

    // propagate cache map
    if (context.cacheMap) {
      refContext.cacheMap = context.cacheMap;
      if (mmContext) mmContext.cacheMap = context.cacheMap;
    }

    return (this._context = {
      refContext,
      mmContext,
    });
  }

  async getParentChildContext(column?: Column, ncMeta = Noco.ncMeta) {
    if (this._parentChildContext) {
      return this._parentChildContext;
    }

    const context = this.context;
    const { refContext, mmContext } = this.getRelContext();

    let childContext = context;
    let parentContext = context;

    if (this.fk_related_base_id) {
      const col =
        column ||
        (await Column.get(context, { colId: this.fk_column_id }, ncMeta));

      // V2 om/mo/mm all use junction tables — parent always in related table
      if (isMMOrMMLike(col)) {
        parentContext = refContext;
      } else if (this.type === RelationTypes.HAS_MANY) {
        // hm: child (FK column) belongs to the related table
        childContext = refContext;
      } else if (this.type === RelationTypes.BELONGS_TO) {
        // bt: parent (PK column) belongs to the related table
        parentContext = refContext;
      } else if (this.type === RelationTypes.ONE_TO_ONE) {
        // oo: depends on which side holds the FK
        if (col?.meta?.bt) {
          parentContext = refContext;
        } else {
          childContext = refContext;
        }
      }
    }

    // propagate cache map
    if (context.cacheMap) {
      refContext.cacheMap = context.cacheMap;
      if (mmContext) mmContext.cacheMap = context.cacheMap;
      childContext.cacheMap = context.cacheMap;
      parentContext.cacheMap = context.cacheMap;
    }

    return (this._parentChildContext = {
      childContext,
      parentContext,
      mmContext,
      refContext,
    });
  }

  isCrossBaseLink() {
    return !!(
      (this.fk_related_base_id && this.fk_related_base_id !== this.base_id) ||
      (this.fk_mm_base_id && this.fk_mm_base_id !== this.base_id)
    );
  }
}
