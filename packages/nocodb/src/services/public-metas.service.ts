import { Injectable } from '@nestjs/common';
import {
  isCreatedOrLastModifiedByCol,
  isLinksOrLTAR,
  ncIsObject,
  RelationTypes,
  UITypes,
  ViewLockType,
  ViewTypes,
} from 'nocodb-sdk';
import type {
  CalendarView,
  LinkToAnotherRecordColumn,
  LookupColumn,
  RollupColumn,
  TimelineRange,
  TimelineView,
} from '~/models';
import type { NcContext } from '~/interface/config';
import {
  Base,
  Column,
  GalleryViewColumn,
  GridViewColumn,
  Model,
  Permission,
  PresignedUrl,
  Source,
  View,
} from '~/models';
import { NcError } from '~/helpers/catchError';
import { extractProps } from '~/helpers/extractProps';
import { getUsersWithBaseAccess } from '~/helpers/baseAccessHelpers';
import { setModelContext } from '~/helpers/modelContext';
import { hasDefaultTableVisibility } from '~/helpers/tableHelpers';
import { isSharedViewAccess } from '~/helpers/accessSource';
import { DISPLAY_VALUE_LINK_MAX_DEPTH } from '~/helpers/displayValueCycle';
import {
  getSharedModelVisibility,
  markDisplayValueHop,
  projectRelatedMetas,
  unmarkDisplayValueHop,
} from '~/helpers/relatedMetaProjection';
import {
  formWithoutRecipients,
  withoutViewSecrets,
} from '~/helpers/publicViewSecrets';
import {
  getViewExposedColumnIds,
  resolveViewVisibleColumns,
} from '~/helpers/viewVisibleColumns';

// The exact Model each map entry was loaded (and access-filtered) as. An entry
// a caller replaced since, e.g. with a projected copy, is loaded again.
const loadedMetas = new WeakMap<object, Map<string, Model>>();

function isLoadedMeta(relatedMetas: Record<string, Model>, id: string) {
  const meta = relatedMetas[id];
  return !!meta && loadedMetas.get(relatedMetas)?.get(id) === meta;
}

function markLoadedMeta(relatedMetas: Record<string, Model>, id: string) {
  const loaded = loadedMetas.get(relatedMetas) ?? new Map<string, Model>();
  loaded.set(id, relatedMetas[id]);
  loadedMetas.set(relatedMetas, loaded);
}

@Injectable()
export class PublicMetasService {
  async viewMetaGet(
    context: NcContext,
    param: { sharedViewUuid: string; password: string },
  ) {
    return this.pruneToExposedColumns(
      context,
      await this.loadViewMeta(context, param),
    );
  }

  // Runs after every edition has added to `view.model.columns`. Keeps the
  // layout columns (cover, kanban stack, ranges) the data path also returns.
  protected async pruneToExposedColumns<
    T extends View & { model?: Model; columns?: View['columns'] },
  >(context: NcContext, view: T): Promise<T> {
    if (!view?.model?.columns) return view;

    const { allowedCols, groupByColumnIds } = await resolveViewVisibleColumns(
      context,
      { model: view.model, view },
    );
    const exposedIds = new Set<string>(view.model.columns.map((c) => c.id));
    for (const [id, allowed] of Object.entries(allowedCols ?? {})) {
      if (allowed) exposedIds.add(id);
    }
    for (const id of groupByColumnIds) exposedIds.add(id);

    const columnsById = Object.fromEntries(
      Object.entries(view.model.columnsById ?? {}).filter(([id]) =>
        exposedIds.has(id),
      ),
    );

    view.model = Object.assign(
      Object.create(Object.getPrototypeOf(view.model)),
      view.model,
      { columnsById },
    );
    if (view.columns) {
      view.columns = view.columns.filter((c) => exposedIds.has(c.fk_column_id));
    }

    return view;
  }

  protected async loadViewMeta(
    context: NcContext,
    param: { sharedViewUuid: string; password: string },
  ) {
    const view: View & {
      relatedMetas?: { [ket: string]: Model };
      users?: { id: string; display_name: string; email: string }[];
      client?: string;
      source?: Pick<Source, 'id' | 'type' | 'is_meta' | 'is_local'>;
    } = await View.getByUUID(context, param.sharedViewUuid);

    if (!view) NcError.get(context).viewNotFound(param.sharedViewUuid);

    if (!(await View.verifySharePassword(view, param.password))) {
      NcError.get(context).invalidSharedViewPassword();
    }

    const base = await Base.get(context, view.base_id);

    this.checkViewBaseType(view, base);

    view.lock_type = ViewLockType.Collaborative;

    await view.getFilters();
    await view.getSorts();

    await view.getViewWithInfo();
    await view.getColumns();
    await view.getModelWithInfo();

    // A shared view can outlive its table: trashing a table soft-deletes only
    // the model row (Model.softDelete), leaving the view + its share UUID intact.
    // View.getByUUID still resolves, but the model is gone. The shared frontend
    // calls viewMetaGet first to load the schema, so guard here to return a clean
    // 4xx instead of a 500 on page load, before the data endpoints are reached.
    //
    // Two cases to cover: Model.getWithInfo returns null on a cache-miss (DB query
    // filters soft-deleted rows) → view.model is unset; on a cache-hit it returns
    // the cached row without re-checking the flag → view.model.deleted is true.
    if (!view.model || view.model.deleted) {
      NcError.get(context).tableNotFound(view.fk_model_id);
    }

    await view.model.getColumns();

    // Grouping by a field the share doesn't expose (e.g. a timeline's hidden
    // group field) is refused on the data path — drop it so the link shows the
    // rows ungrouped instead of nothing. Copies: the columns may be cached.
    const isGroupedBy = (c: object) =>
      'group_by' in c && !!(c as { group_by?: unknown }).group_by;
    if (isSharedViewAccess(context) && view.columns?.some(isGroupedBy)) {
      const exposed = await getViewExposedColumnIds(context, {
        model: view.model,
        view,
      });
      view.columns = view.columns.map((c) =>
        isGroupedBy(c) && !exposed.has(c.fk_column_id)
          ? Object.assign(Object.create(Object.getPrototypeOf(c)), c, {
              group_by: false,
            })
          : c,
      );
    }

    const source = await Source.get(context, view.model.source_id);
    view.client = source.type;
    view.source = {
      id: source.id,
      type: source.type,
      is_meta: source.is_meta,
      is_local: source.is_local,
    };

    // Required for Calendar / Timeline views — the date columns that drive
    // the bar / event positions are usually hidden in the field menu, so the
    // visibility filter below would drop them from view.model.columns and
    // leave the shared frontend with no range columns to render.
    const rangeColumns = [];

    if (view.type === ViewTypes.CALENDAR) {
      const calendarRange = (view.view as CalendarView)?.calendar_range ?? [];
      for (const c of calendarRange) {
        if (c.fk_from_column_id) {
          rangeColumns.push(c.fk_from_column_id);
        } else if ((c as any).fk_to_column_id) {
          rangeColumns.push((c as any).fk_to_column_id);
        }
      }
    } else if (view.type === ViewTypes.TIMELINE) {
      // Timeline ranges can have both from and to date columns.
      const timelineRange = ((view.view as TimelineView)?.timeline_range ??
        []) as TimelineRange[];
      for (const c of timelineRange) {
        if (c.fk_from_column_id) rangeColumns.push(c.fk_from_column_id);
        if (c.fk_to_column_id) rangeColumns.push(c.fk_to_column_id);
      }
    }

    // A grid/gallery group field renders in the group headers even when hidden.
    const isGridGroupBy = (c: object) =>
      (c instanceof GridViewColumn || c instanceof GalleryViewColumn) &&
      !!c.group_by;
    const isShown = (columnId: string) =>
      view.columns.some(
        (vc) => vc.fk_column_id === columnId && (vc.show || isGridGroupBy(vc)),
      );

    // A hidden required column stays out: a shared form submits shown fields
    // only. A Lookup/Rollup brings its link only when the share shows it.
    view.model.columns = view.columns
      .filter((c) => {
        const column = view.model.columnsById[c.fk_column_id];

        if (rangeColumns.includes(c.fk_column_id)) {
          return true;
        }
        // Check if column exists to prevent processing non-existent columns
        if (!column) return false;

        return (
          isGridGroupBy(c) ||
          c.show ||
          column.pk ||
          view.model.columns.some(
            (c1) =>
              isLinksOrLTAR(c1.uidt) &&
              (<LinkToAnotherRecordColumn>c1.colOptions).type ===
                RelationTypes.BELONGS_TO &&
              isShown(c1.id) &&
              (<LinkToAnotherRecordColumn>c1.colOptions).fk_child_column_id ===
                c.fk_column_id,
          ) ||
          view.model.columns.some(
            (c1) =>
              (UITypes.Lookup === c1.uidt || UITypes.Rollup === c1.uidt) &&
              isShown(c1.id) &&
              c1.colOptions &&
              (<LookupColumn | RollupColumn>c1.colOptions)
                .fk_relation_column_id === c.fk_column_id,
          )
        );
      })
      .map((c) =>
        setModelContext(
          new Column({
            ...c,
            ...view.model.columnsById[c.fk_column_id],
          } as any),
          context,
        ),
      ) as any;

    const relatedMetas = {};

    // load related table metas
    for (const col of view.model.columns) {
      await this.extractRelatedMetas(context, { col, relatedMetas });
    }

    // Some times related metas are null, so we need to filter them out
    for (const key in relatedMetas) {
      if (relatedMetas[key] == null) delete relatedMetas[key];
      else relatedMetas[key] = withoutViewSecrets(relatedMetas[key]);
    }

    // `extractRelatedMetas` above attaches each related/junction table's FULL
    // column set, so an anonymous consumer would get the names, types and select
    // options of columns the share never exposes. Project down to what the DATA
    // path returns under `pkAndPvOnly` — the two must agree, or the frontend
    // renders fields the API refuses to return.
    if (isSharedViewAccess(context)) {
      projectRelatedMetas(
        relatedMetas,
        view.model.columns,
        [],
        getSharedModelVisibility(
          view.model.id,
          view.model.columns,
          view.columns,
        ),
      );
    }

    view.relatedMetas = relatedMetas;

    // A form only renders its User inputs; other views also show who
    // created / modified a record.
    if (
      view.model.columns.some(
        (c) =>
          c.uidt === UITypes.User ||
          (view.type !== ViewTypes.FORM && isCreatedOrLastModifiedByCol(c)),
      )
    ) {
      const baseUsers = await getUsersWithBaseAccess(context, {
        baseId: view.model.base_id,
      });

      await PresignedUrl.signMetaIconImage(baseUsers);

      view.users = baseUsers.map((u) => ({
        id: u.id,
        // No email fallback: it would expose the address's local part. The
        // id-based label keeps an unnamed member selectable and searchable.
        display_name: u.display_name || `Member ${u.id.slice(-4)}`,
        email: '',
        meta: ncIsObject(u.meta)
          ? extractProps(u.meta, ['icon', 'iconType'])
          : null,
        deleted: u.deleted,
      }));
    }

    // Never leak the stored password to the public viewer. Return a shallow
    // copy with password stripped — don't mutate the loaded instance, so the
    // strip stays safe even if `View.getByUUID` ever gains caching. Mirrors
    // the EE dashboardMetaGet pattern.
    const publicView = Object.assign(
      Object.create(Object.getPrototypeOf(view)),
      view,
      {
        password: undefined,
      },
    );

    // The strip above only covers the requested view — `getModelWithInfo` also
    // attaches every sibling view on the table.
    publicView.model = withoutViewSecrets(publicView.model);

    if (publicView.type === ViewTypes.FORM) {
      publicView.view = formWithoutRecipients(publicView.view);
    }

    return publicView;
  }

  protected async extractRelatedMetas(
    context: NcContext,
    {
      col,
      relatedMetas = {},
    }: {
      col: Column<any>;
      relatedMetas: Record<string, Model>;
    },
  ) {
    if (isLinksOrLTAR(col.uidt)) {
      await this.extractLTARRelatedMetas(context, {
        ltarColOption: await col.getColOptions<LinkToAnotherRecordColumn>(),
        relatedMetas,
      });
    } else if (UITypes.Lookup === col.uidt) {
      const lookupColOption = await col.getColOptions<LookupColumn>();
      if (lookupColOption?.error) return;
      await this.extractLookupRelatedMetas(context, {
        lookupColOption,
        relatedMetas,
      });
    }
  }

  protected async extractLTARRelatedMetas(
    context: NcContext,
    {
      ltarColOption,
      relatedMetas = {},
    }: {
      ltarColOption: LinkToAnotherRecordColumn;
      relatedMetas: { [key: string]: Model };
    },
  ) {
    const { refContext, mmContext } = ltarColOption.getRelContext();

    unmarkDisplayValueHop(relatedMetas, ltarColOption.fk_related_model_id);
    // Many links reach the same table: load it once per map.
    if (!isLoadedMeta(relatedMetas, ltarColOption.fk_related_model_id)) {
      relatedMetas[ltarColOption.fk_related_model_id] = await Model.getWithInfo(
        refContext,
        {
          id: ltarColOption.fk_related_model_id,
        },
      );
      await this.filterIfLimitedAccess(
        context,
        refContext,
        relatedMetas,
        ltarColOption.fk_related_model_id,
      );
      markLoadedMeta(relatedMetas, ltarColOption.fk_related_model_id);
    }
    await this.extractDisplayValueChainMetas(context, {
      ltarColOption,
      relatedMetas,
    });
    if (ltarColOption.type === 'mm') {
      unmarkDisplayValueHop(relatedMetas, ltarColOption.fk_mm_model_id);
      if (!isLoadedMeta(relatedMetas, ltarColOption.fk_mm_model_id)) {
        relatedMetas[ltarColOption.fk_mm_model_id] = await Model.getWithInfo(
          mmContext,
          {
            id: ltarColOption.fk_mm_model_id,
          },
        );
        await this.filterIfLimitedAccess(
          context,
          mmContext,
          relatedMetas,
          ltarColOption.fk_mm_model_id,
        );
        markLoadedMeta(relatedMetas, ltarColOption.fk_mm_model_id);
      }
    }
  }

  // A related table whose display value is a link shows the linked record's display value,
  // so the tables further down that chain are needed to render it.
  protected async extractDisplayValueChainMetas(
    context: NcContext,
    {
      ltarColOption,
      relatedMetas,
    }: {
      ltarColOption: LinkToAnotherRecordColumn;
      relatedMetas: { [key: string]: Model };
    },
  ) {
    const visited = new Set<string>();
    let opt = ltarColOption;

    for (let depth = 0; depth < DISPLAY_VALUE_LINK_MAX_DEPTH; depth++) {
      const related = relatedMetas[opt.fk_related_model_id];
      if (!related?.columns || visited.has(related.id)) return;
      visited.add(related.id);

      // The link's own display column replaces the related table's display value. Checked on
      // the id: limited access may already have stripped that column from the meta.
      if (opt.fk_display_value_column_id) return;
      const pv = related.displayValue;
      if (!pv || !isLinksOrLTAR(pv)) return;

      const pvOpt = await pv.getColOptions<LinkToAnotherRecordColumn>();
      if (!pvOpt?.fk_related_model_id) return;

      const { refContext } = pvOpt.getRelContext();
      if (!relatedMetas[pvOpt.fk_related_model_id]) {
        markDisplayValueHop(
          relatedMetas,
          pvOpt.fk_related_model_id,
          pvOpt.fk_display_value_column_id
            ? [pvOpt.fk_display_value_column_id]
            : [],
        );
        relatedMetas[pvOpt.fk_related_model_id] = await Model.getWithInfo(
          refContext,
          { id: pvOpt.fk_related_model_id },
        );
        await this.filterIfLimitedAccess(
          context,
          refContext,
          relatedMetas,
          pvOpt.fk_related_model_id,
        );
      }
      opt = pvOpt;
    }
  }

  // TABLE_VISIBILITY rules live in the table's own base, so a cross-base
  // table is checked against that base's permissions.
  private async filterIfLimitedAccess(
    context: NcContext,
    tableContext: NcContext,
    relatedMetas: {
      [p: string]: Model;
    },
    tableId: string,
  ) {
    if (!relatedMetas[tableId]?.columns) return;

    const permissions =
      tableContext.base_id === context.base_id && context.permissions
        ? context.permissions
        : await Permission.list(tableContext, tableContext.base_id);

    if (!hasDefaultTableVisibility(tableId, permissions)) {
      relatedMetas[tableId].columns = relatedMetas[tableId].columns.filter(
        (col) => {
          return col.pk || col.pv;
        },
      );
    }
  }

  protected async extractLookupRelatedMetas(
    context: NcContext,
    {
      lookupColOption,
      relatedMetas = {},
    }: {
      lookupColOption: LookupColumn;
      relatedMetas: { [key: string]: Model };
    },
  ) {
    const relationCol = await Column.get(context, {
      colId: lookupColOption.fk_relation_column_id,
    });

    if (!relationCol) return;

    const relation =
      await relationCol.getColOptions<LinkToAnotherRecordColumn>();
    const refContext = relation ? relation.getRelContext().refContext : context;

    const lookedUpCol = await Column.get(refContext, {
      colId: lookupColOption.fk_lookup_column_id,
    });

    if (!lookedUpCol) return;

    unmarkDisplayValueHop(relatedMetas, relationCol.fk_model_id);
    unmarkDisplayValueHop(relatedMetas, lookedUpCol.fk_model_id);

    // extract meta for table which belongs the relation column
    // if not already extracted
    if (!relatedMetas[relationCol.fk_model_id]) {
      relatedMetas[relationCol.fk_model_id] = await Model.getWithInfo(context, {
        id: relationCol.fk_model_id,
      });

      await this.filterIfLimitedAccess(
        context,
        context,
        relatedMetas,
        relationCol.fk_model_id,
      );
    }

    // extract meta for table in which looked up column belongs
    // if not already extracted
    if (!relatedMetas[lookedUpCol.fk_model_id]) {
      relatedMetas[lookedUpCol.fk_model_id] = await Model.getWithInfo(
        refContext,
        {
          id: lookedUpCol.fk_model_id,
        },
      );
      await this.filterIfLimitedAccess(
        context,
        refContext,
        relatedMetas,
        lookedUpCol.fk_model_id,
      );
    }

    // extract metas related to the looked up column
    await this.extractRelatedMetas(refContext, {
      col: lookedUpCol,
      relatedMetas,
    });
  }

  async publicSharedBaseGet(
    context: NcContext,
    param: { sharedBaseUuid: string },
  ): Promise<any> {
    const base = await Base.getByUuid(context, param.sharedBaseUuid);

    if (!base) {
      NcError.baseNotFound(param.sharedBaseUuid);
    }

    this.checkBaseType(base);

    return { base_id: base.id, base_title: base.title };
  }

  public checkBaseType(_base: Base) {
    // placeholder for future checks
  }

  public checkViewBaseType(_view: View, _base: Base) {
    // placeholder for future checks
  }
}
