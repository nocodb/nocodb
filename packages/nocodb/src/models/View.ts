import crypto from 'crypto';
import {
  AppEvents,
  CommonAggregations,
  DependencyTableType,
  EventType,
  ExpandedFormMode,
  getFirstNonPersonalView,
  isBcryptHash,
  isSelfLinkReverse,
  isSystemColumn,
  NC_VIEW_PASSWORD_PROTECTED_SENTINEL,
  NcBaseError,
  parseProp,
  TABLE_META_HIDE_NEW_FIELDS,
  UITypes,
  ViewLockType,
  ViewTypes,
} from 'nocodb-sdk';
import bcrypt from 'bcryptjs';
import { Logger } from '@nestjs/common';
import { isSupportedDisplayValueColumn } from 'nocodb-sdk';
import type {
  BoolType,
  ColumnReqType,
  ColumnType,
  ExpandedFormModeType,
  FilterType,
  NcRequest,
  ROW_COLORING_MODE,
  ViewType,
} from 'nocodb-sdk';
import type { NcContext } from '~/interface/config';
import { verifyAnonymousSharePassword } from '~/helpers/anonymousSharePassword';
import { NcError } from '~/helpers/ncError';
import { getReplay, isReplay } from '~/helpers/replayScope';
import {
  notDeletedKnexCondition,
  notDeletedXcCondition,
} from '~/utils/trashUtils';
import { RowColorViewHelpers } from '~/helpers/rowColorViewHelpers';
import Model from '~/models/Model';
import FormView from '~/models/FormView';
import GridView from '~/models/GridView';
import KanbanView from '~/models/KanbanView';
import GalleryView from '~/models/GalleryView';
import CalendarView from '~/models/CalendarView';
import TimelineView from '~/models/TimelineView';
import GanttView from '~/models/GanttView';
import GridViewColumn from '~/models/GridViewColumn';
import CalendarViewColumn from '~/models/CalendarViewColumn';
import TimelineViewColumn from '~/models/TimelineViewColumn';
import GanttViewColumn from '~/models/GanttViewColumn';
import DateDependency from '~/models/DateDependency';
import DependencyTracker from '~/models/DependencyTracker';
import CalendarRange from '~/models/CalendarRange';
import TimelineRange from '~/models/TimelineRange';
import Sort from '~/models/Sort';
import Filter from '~/models/Filter';
import GalleryViewColumn from '~/models/GalleryViewColumn';
import FormViewColumn from '~/models/FormViewColumn';
import KanbanViewColumn from '~/models/KanbanViewColumn';
import Column from '~/models/Column';
import MapView from '~/models/MapView';
import MapViewColumn from '~/models/MapViewColumn';
import ListView from '~/models/ListView';
import ListViewColumn from '~/models/ListViewColumn';
import ListViewLevel from '~/models/ListViewLevel';
import { extractProps } from '~/helpers/extractProps';
import {
  captureViewColumnIds,
  recordViewColumnId,
  replayedViewColumnId,
} from '~/helpers/viewColumnReplay';
import NocoCache from '~/cache/NocoCache';
import {
  CacheDelDirection,
  CacheGetType,
  CacheScope,
  MetaTable,
  RootScopes,
} from '~/utils/globals';
import Noco from '~/Noco';
import {
  dropNonStringIcon,
  parseMetaProp,
  prepareForDb,
  prepareForResponse,
  stringifyMetaProp,
} from '~/utils/modelUtils';
import { CustomUrl, LinkToAnotherRecordColumn } from '~/models';
import { cleanCommandPaletteCache } from '~/helpers/commandPaletteHelpers';
import { isEE } from '~/utils';
import { invalidateBaseSchema } from '~/helpers/scriptHelper';
import {
  getModelContext,
  setModelContext,
  throwMissingContext,
} from '~/helpers/modelContext';
import NocoSocket from '~/socket/NocoSocket';
import { tableForBroadcast } from '~/helpers/publicViewSecrets';
import {
  SINGLE_QUERY_DEFAULT_VIEW,
  singleQueryCacheKey,
} from '~/dbQueryClient/cross-db-utils/single-query-cache';

const { v4: uuidv4 } = require('uuid');

const logger = new Logger('View');

const VIEW_COLUMN_META_TABLE: Partial<Record<ViewTypes, string>> = {
  [ViewTypes.GRID]: MetaTable.GRID_VIEW_COLUMNS,
  [ViewTypes.GALLERY]: MetaTable.GALLERY_VIEW_COLUMNS,
  [ViewTypes.FORM]: MetaTable.FORM_VIEW_COLUMNS,
  [ViewTypes.KANBAN]: MetaTable.KANBAN_VIEW_COLUMNS,
  [ViewTypes.MAP]: MetaTable.MAP_VIEW_COLUMNS,
  [ViewTypes.CALENDAR]: MetaTable.CALENDAR_VIEW_COLUMNS,
  [ViewTypes.TIMELINE]: MetaTable.TIMELINE_VIEW_COLUMNS,
  [ViewTypes.GANTT]: MetaTable.GANTT_VIEW_COLUMNS,
  [ViewTypes.LIST]: MetaTable.LIST_VIEW_COLUMNS,
};

/*
type ViewColumn =
  | GridViewColumn
  | FormViewColumn
  | GalleryViewColumn
  | KanbanViewColumn
  | CalendarViewColumn
  | MapViewColumn;

type ViewColumnEnrichedWithTitleAndName = ViewColumn & {
  title: string;
  name: string;
  dt: string;
};
*/

export default class View implements ViewType {
  id?: string;
  title: string;
  description?: string;
  uuid?: string;
  password?: string;
  show: boolean;
  order: number;
  type: ViewTypes;
  lock_type?: ViewType['lock_type'];
  row_coloring_mode?: ROW_COLORING_MODE;
  attachment_mode_column_id?: string;
  allow_sync?: boolean;
  created_by?: string;
  owned_by?: string;
  deleted?: BoolType;

  fk_model_id: string;
  model?: Model;
  view?:
    | FormView
    | GridView
    | KanbanView
    | GalleryView
    | MapView
    | CalendarView
    | TimelineView
    | GanttView;
  columns?: Array<
    | FormViewColumn
    | GridViewColumn
    | GalleryViewColumn
    | KanbanViewColumn
    | MapViewColumn
    | CalendarViewColumn
    | TimelineViewColumn
    | GanttViewColumn
  >;

  sorts: Sort[];
  filter: Filter;
  fk_workspace_id?: string;
  base_id?: string;
  source_id?: string;
  show_system_fields?: boolean;
  meta?: any;
  fk_custom_url_id?: string;
  fk_view_section_id?: string;

  get context(): NcContext {
    const ctx = getModelContext(this);
    if (ctx) return ctx;
    if (this.fk_workspace_id && this.base_id) {
      return {
        workspace_id: this.fk_workspace_id,
        base_id: this.base_id,
      } as NcContext;
    }
    throwMissingContext('View');
  }

  constructor(data: View) {
    Object.assign(this, data);
  }

  public static async get(
    context: NcContext,
    viewId: string,
    includeDeleted = false,
    ncMeta = Noco.ncMeta,
  ) {
    let view =
      viewId &&
      (await NocoCache.get(
        context,
        `${CacheScope.VIEW}:${viewId}`,
        CacheGetType.TYPE_OBJECT,
      ));
    if (!view) {
      view = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.VIEWS,
        viewId,
      );
      if (view) {
        view.meta = parseMetaProp(view);
        await NocoCache.set(context, `${CacheScope.VIEW}:${view.id}`, view);
      }
    }

    if (view?.deleted && !includeDeleted) {
      return null;
    }

    const instance = view && new View(view);
    if (instance) setModelContext(instance, context);
    return instance;
  }

  public static async getByTitleOrId(
    context: NcContext,
    { fk_model_id, titleOrId }: { titleOrId: string; fk_model_id: string },
    ncMeta = Noco.ncMeta,
  ) {
    const viewId =
      titleOrId &&
      (await NocoCache.get(
        context,
        `${CacheScope.VIEW_ALIAS}:${fk_model_id}:${titleOrId}`,
        CacheGetType.TYPE_STRING,
      ));
    if (!viewId) {
      const view = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.VIEWS,
        { fk_model_id },
        null,
        {
          _and: [
            {
              _or: [{ id: { eq: titleOrId } }, { title: { eq: titleOrId } }],
            },
            notDeletedXcCondition,
          ],
        },
      );

      if (view) {
        await NocoCache.set(
          context,
          `${CacheScope.VIEW}:${fk_model_id}:${view.id}`,
          view,
        );
        view.meta = parseMetaProp(view);
        // todo: cache - titleOrId can be viewId so we need a different scope here
        await NocoCache.set(
          context,
          `${CacheScope.VIEW_ALIAS}:${fk_model_id}:${titleOrId}`,
          view.id,
        );
      }
      const instance = view && new View(view);
      if (instance) setModelContext(instance, context);
      return instance;
    }
    return viewId && this.get(context, viewId?.id || viewId);
  }

  public static async getFirstCollaborativeView(
    context: NcContext,
    fk_model_id: string,
    ncMeta = Noco.ncMeta,
  ) {
    let view =
      fk_model_id &&
      (await NocoCache.get(
        context,
        `${CacheScope.VIEW}:${fk_model_id}:default`,
        CacheGetType.TYPE_OBJECT,
      ));
    if (!view) {
      view = getFirstNonPersonalView(
        await this.list(context, fk_model_id, false, ncMeta),
        {
          includeViewType: ViewTypes.GRID,
        },
      );

      if (view) {
        view.meta = parseMetaProp(view);

        await NocoCache.set(
          context,
          `${CacheScope.VIEW}:${fk_model_id}:default`,
          view,
        );
      }
    }
    const instance = view && new View(view);
    if (instance) setModelContext(instance, context);
    return instance;
  }

  public static async list(
    context: NcContext,
    modelId: string,
    includeDeleted = false,
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(context, CacheScope.VIEW, [
      modelId,
    ]);
    let { list: viewsList } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !viewsList.length) {
      viewsList = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.VIEWS,
        {
          condition: {
            fk_model_id: modelId,
          },
          orderBy: {
            order: 'asc',
          },
        },
      );
      for (const view of viewsList) {
        view.meta = parseMetaProp(view);
      }
      await NocoCache.setList(context, CacheScope.VIEW, [modelId], viewsList);
    }

    if (!includeDeleted) {
      viewsList = viewsList.filter((v) => !v.deleted);
    }

    viewsList.sort(
      (a, b) =>
        (a.order != null ? a.order : Infinity) -
        (b.order != null ? b.order : Infinity),
    );
    return viewsList?.map((v) => setModelContext(new View(v), context));
  }

  // todo: refactor and move duplicate logic to service
  static async insert(
    context: NcContext,
    {
      view,
      req,
    }: {
      view: Partial<View> &
        Partial<
          | FormView
          | GridView
          | GalleryView
          | KanbanView
          | MapView
          | CalendarView
          | TimelineView
          | GanttView
        > & {
          copy_from_id?: string;
          fk_grp_col_id?: string;
          calendar_range?: Partial<CalendarRange>[];
          timeline_range?: Partial<TimelineRange>[];
        };
      req: NcRequest;
    },
    ncMeta = Noco.ncMeta,
  ) {
    let copyFromView: View;
    try {
      const insertObj = extractProps(view, [
        'id',
        'title',
        'description',
        'type',
        'fk_model_id',
        'base_id',
        'source_id',
        'meta',
      ]);

      // get order value
      insertObj.order = await ncMeta.metaGetNextOrder(MetaTable.VIEWS, {
        fk_model_id: view.fk_model_id,
      });

      insertObj.show = true;

      if (!insertObj.meta) {
        insertObj.meta = {};
      }

      insertObj.meta = stringifyMetaProp(dropNonStringIcon(insertObj));

      const model = await Model.getByIdOrName(
        context,
        { id: view.fk_model_id },
        ncMeta,
      );

      // get base and base id if missing
      if (!view.source_id) {
        insertObj.source_id = model.source_id;
      }

      copyFromView =
        view.copy_from_id &&
        (await View.get(context, view.copy_from_id, false, ncMeta));
      await copyFromView?.getView();

      const { id: view_id } = await ncMeta.metaInsert2(
        context.workspace_id,
        context.base_id,
        MetaTable.VIEWS,
        insertObj,
      );

      // Include trashed columns so brand-new views still get a view-column
      // row for them (with show: false). Without this, restoring a trashed
      // column wouldn't surface it in views created during the trash window.
      const parentModel = await Model.getByIdOrName(
        context,
        { id: view.fk_model_id },
        ncMeta,
      );
      if (!parentModel) {
        NcError.get(context).tableNotFound(view.fk_model_id);
      }
      let columns: any[] = await parentModel.getColumns(
        ncMeta,
        undefined,
        true,
        true,
      );

      const levelIdMap = new Map<string, string>();
      let defaultLevelId: string | undefined;

      // insert view metadata based on view type
      switch (view.type) {
        case ViewTypes.GRID:
          await GridView.insert(
            context,
            {
              ...((copyFromView?.view as GridView) || {}),
              ...(view as GridView),
              fk_view_id: view_id,
            },
            ncMeta,
          );
          break;
        case ViewTypes.MAP:
          await MapView.insert(
            context,
            {
              ...(view as MapView),
              fk_view_id: view_id,
            },
            ncMeta,
          );
          break;
        case ViewTypes.LIST: {
          await ListView.insert(
            context,
            {
              ...(copyFromView?.view || {}),
              ...view,
              fk_view_id: view_id,
            },
            ncMeta,
          );

          if (copyFromView?.view) {
            const sourceLevels = await ListViewLevel.list(
              context,
              copyFromView.id,
              ncMeta,
            );

            for (const level of sourceLevels) {
              const newLevel = await ListViewLevel.insert(
                context,
                {
                  ...extractProps(level, [
                    'level',
                    'fk_model_id',
                    'fk_link_column_id',
                    'enable_nested_records',
                    'fk_self_link_column_id',
                    'wrap_headers',
                    'meta',
                  ]),
                  fk_view_id: view_id,
                },
                ncMeta,
              );

              if (level.id && newLevel?.id) {
                levelIdMap.set(level.id, newLevel.id);
              }
              if (level.fk_model_id === view.fk_model_id && newLevel?.id) {
                defaultLevelId = newLevel.id;
              }
            }
          } else {
            const defaultLevel = await ListViewLevel.insert(
              context,
              {
                fk_view_id: view_id,
                level: 0,
                fk_model_id: view.fk_model_id,
              },
              ncMeta,
            );
            defaultLevelId = defaultLevel?.id;
          }
          break;
        }
        case ViewTypes.GALLERY:
          await GalleryView.insert(
            context,
            {
              ...(copyFromView?.view || {}),
              ...view,
              fk_view_id: view_id,
            },
            ncMeta,
          );
          break;
        case ViewTypes.FORM:
          await FormView.insert(
            context,
            {
              heading: view.title,
              ...(copyFromView?.view || {}),
              ...view,
              fk_view_id: view_id,
            },
            ncMeta,
          );
          break;
        case ViewTypes.KANBAN:
          // set grouping field
          (view as KanbanView).fk_grp_col_id = view.fk_grp_col_id;

          await KanbanView.insert(
            context,
            {
              ...(copyFromView?.view || {}),
              ...view,
              fk_view_id: view_id,
            },
            ncMeta,
          );
          break;
        case ViewTypes.CALENDAR: {
          // The CALENDAR_VIEW row must be written even with no range
          // configured. Skipping it leaves the view orphaned, and
          // CalendarView.get then resolves to undefined for a view that
          // still exists in nc_views_v2 — which export/import dereferences.
          const obj = extractProps(view, ['calendar_range']);
          const calendarRange = (obj.calendar_range ??
            []) as Partial<CalendarRange>[];
          calendarRange.forEach((range) => {
            range.fk_view_id = view_id;
          });

          await CalendarView.insert(
            context,
            {
              ...(copyFromView?.view || {}),
              ...view,
              fk_view_id: view_id,
            },
            ncMeta,
          );

          if (calendarRange.length) {
            await CalendarRange.bulkInsert(context, calendarRange, ncMeta);
          }
          break;
        }
        case ViewTypes.TIMELINE: {
          // Same orphan hazard as CALENDAR above — always write the
          // TIMELINE_VIEW row, the range is the optional part.
          const obj = extractProps(view, ['timeline_range']);
          const timelineRange = (obj.timeline_range ??
            []) as Partial<TimelineRange>[];
          timelineRange.forEach((range) => {
            range.fk_view_id = view_id;
          });

          await TimelineView.insert(
            context,
            {
              ...(copyFromView?.view || {}),
              ...view,
              fk_view_id: view_id,
            },
            ncMeta,
          );

          if (timelineRange.length) {
            await TimelineRange.bulkInsert(context, timelineRange, ncMeta);
          }
          break;
        }
        case ViewTypes.GANTT: {
          // Gantt resolves start/end/predecessor from a DateDependency
          // rule — either view-owned (fk_gantt_view_id = view.id) or the
          // table-level default (fk_gantt_view_id IS NULL). The per-view
          // rule is the editor's primary surface, so a duplicate should
          // re-create the rule pointing at the new view id — otherwise
          // the user is forced to reconfigure the schedule from scratch
          // on every duplicate.
          await GanttView.insert(
            context,
            {
              ...(copyFromView?.view || {}),
              ...view,
              fk_view_id: view_id,
            },
            ncMeta,
          );

          if (copyFromView?.id && copyFromView.type === ViewTypes.GANTT) {
            const sourceRule = await DateDependency.getByGanttViewId(
              context,
              copyFromView.id,
              ncMeta,
            );
            if (sourceRule) {
              await DateDependency.insert(
                context,
                {
                  fk_model_id: sourceRule.fk_model_id,
                  fk_gantt_view_id: view_id,
                  fk_start_date_field_id: sourceRule.fk_start_date_field_id,
                  fk_end_date_field_id: sourceRule.fk_end_date_field_id,
                  fk_duration_field_id: sourceRule.fk_duration_field_id,
                  fk_dependency_linkrow_field_id:
                    sourceRule.fk_dependency_linkrow_field_id,
                  dependency_linkrow_role: sourceRule.dependency_linkrow_role,
                  dependency_connection_type:
                    sourceRule.dependency_connection_type,
                  dependency_buffer_type: sourceRule.dependency_buffer_type,
                  dependency_buffer_days: sourceRule.dependency_buffer_days,
                  include_weekends: sourceRule.include_weekends,
                  is_active: sourceRule.is_active,
                },
                ncMeta,
              );
            }
          }
          break;
        }
      }

      if (copyFromView) {
        // generate parent audit id and add it to req object
        const eventId = await Noco.ncAudit.genNanoid(MetaTable.AUDIT);
        req.ncParentAuditId = eventId;
        Noco.appHooksService.emit(AppEvents.VIEW_DUPLICATE_START, {
          sourceView: copyFromView,
          destView: view as ViewType,
          req,
          context,
          id: eventId,
        });

        const sorts = await copyFromView.getSorts(ncMeta);
        const filters = await copyFromView.getFilters(ncMeta);
        columns = await copyFromView.getColumns(ncMeta);

        for (const sort of sorts) {
          const sortProps = extractProps(sort, [
            'fk_column_id',
            'fk_level_id',
            'direction',
            'order_by',
            'base_id',
            'source_id',
            'order',
            'enabled',
          ]);
          if (sortProps.fk_level_id) {
            sortProps.fk_level_id =
              levelIdMap.get(sortProps.fk_level_id) || sortProps.fk_level_id;
          }
          await Sort.insert(
            context,
            {
              ...sortProps,
              fk_view_id: view_id,
              id: null,
            },
            ncMeta,
          );
          Noco.appHooksService.emit(AppEvents.SORT_CREATE, {
            sort,
            view: view as ViewType,
            column: await Column.get(context, {
              colId: sort.fk_column_id,
            }),
            req,
            context,
          });
        }

        for (const filter of filters.children) {
          const filterProps = extractProps(filter, [
            'id',
            'fk_level_id',
            'fk_parent_column_id',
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
          ]);
          if (filterProps.fk_level_id) {
            filterProps.fk_level_id =
              levelIdMap.get(filterProps.fk_level_id) ||
              filterProps.fk_level_id;
          }
          const createdFilter = await Filter.insert(
            context,
            {
              ...filterProps,
              fk_view_id: view_id,
              id: null,
            },
            ncMeta,
          );

          Noco.appHooksService.emit(AppEvents.FILTER_CREATE, {
            filter: createdFilter as FilterType,
            column: await Column.get(context, {
              colId: filter.fk_column_id,
            }),

            view: view as ViewType,
            req,
            context,
          });
        }
      }
      {
        let order = 1;
        let galleryShowLimit = 0;
        let kanbanShowLimit = 0;
        let rangeColumns: Array<string> | null = null;
        const viewColumnIds: Record<string, string> = {};

        if (
          view.type === ViewTypes.CALENDAR ||
          view.type === ViewTypes.TIMELINE ||
          view.type === ViewTypes.GANTT
        ) {
          rangeColumns = await View.getRangeColumnsAsArray(
            context,
            view_id,
            ncMeta,
          );
        }

        if (view.type === ViewTypes.KANBAN && !copyFromView) {
          // sort by display value & attachment first, then by singleLineText & Number
          // so that later we can handle control `show` easily
          columns.sort((a, b) => {
            const displayValueOrder = b.pv - a.pv;
            const attachmentOrder =
              +(b.uidt === UITypes.Attachment) -
              +(a.uidt === UITypes.Attachment);
            const singleLineTextOrder =
              +(b.uidt === UITypes.SingleLineText) -
              +(a.uidt === UITypes.SingleLineText);
            const numberOrder =
              +(b.uidt === UITypes.Number) - +(a.uidt === UITypes.Number);
            const defaultOrder = b.order - a.order;
            return (
              displayValueOrder ||
              attachmentOrder ||
              singleLineTextOrder ||
              numberOrder ||
              defaultOrder
            );
          });
        }

        for (const vCol of columns) {
          let show = 'show' in vCol ? vCol.show : true;
          const underline = false;
          const bold = false;
          const italic = false;

          if (view.type === ViewTypes.GALLERY) {
            const galleryView = await GalleryView.get(context, view_id, ncMeta);
            if (
              vCol.id === galleryView.fk_cover_image_col_id ||
              vCol.pv ||
              (galleryShowLimit < 3 && !isSelfLinkReverse(vCol))
            ) {
              show = true;
              galleryShowLimit++;
            } else {
              show = false;
            }
          } else if (view.type === ViewTypes.KANBAN && !copyFromView) {
            const kanbanView = await KanbanView.get(context, view_id, ncMeta);
            if (vCol.id === kanbanView?.fk_grp_col_id) {
              // include grouping field if it exists
              show = true;
            } else if (
              vCol.id === kanbanView.fk_cover_image_col_id ||
              vCol.pv
            ) {
              // Show cover image or primary key
              show = true;
              kanbanShowLimit++;
            } else if (
              kanbanShowLimit < 3 &&
              !isSystemColumn(vCol) &&
              !isSelfLinkReverse(vCol)
            ) {
              // show at most 3 non-system columns
              show = true;
              kanbanShowLimit++;
            } else {
              // other columns will be hidden
              show = false;
            }
          } else if (view.type === ViewTypes.CALENDAR && !copyFromView) {
            const calendarView = await CalendarView.get(
              context,
              view_id,
              ncMeta,
            );
            if (rangeColumns && rangeColumns.includes(vCol.id)) {
              show = true;
            } else
              show = vCol.id === calendarView?.fk_cover_image_col_id || vCol.pv;
            // Show all Fields in Ranges
          } else if (view.type === ViewTypes.TIMELINE && !copyFromView) {
            // Timeline has no cover image, just show range columns and primary value
            if (rangeColumns && rangeColumns.includes(vCol.id)) {
              show = true;
            } else {
              show = vCol.pv;
            }
            // Show all Fields in Ranges
          } else if (view.type === ViewTypes.GANTT && !copyFromView) {
            // Gantt: default to only the display value (matches Timeline
            // and Gantt's own bulkInsertFromMeta path). The bar gets its
            // label from pv and the sidebar shows row identity; other
            // fields are opt-in via the Fields panel. The per-view
            // DateDependency rule is created AFTER this code runs, so
            // rangeColumns is always empty here — range fields stay
            // hidden until the user configures the dependency, then
            // opts them in.
            show = vCol.pv;
          } else if (view.type === ViewTypes.MAP && !copyFromView) {
            const mapView = await MapView.get(context, view_id, ncMeta);
            if (vCol.id === mapView?.fk_geo_data_col_id) {
              show = true;
            }
          }

          // if columns is list of virtual columns then get the parent column
          const col = vCol.fk_column_id
            ? await Column.get(
                context,
                { colId: vCol.fk_column_id, includeDeleted: true },
                ncMeta,
              )
            : vCol;

          if (isSystemColumn(col)) show = false;
          if (!copyFromView && isSelfLinkReverse(col)) show = false;

          // Trashed columns get a row but stay hidden — they only become
          // visible if/when the field is restored.
          if (col?.deleted) show = false;

          const resolvedLevelId =
            vCol.fk_level_id && levelIdMap.has(vCol.fk_level_id)
              ? levelIdMap.get(vCol.fk_level_id)
              : defaultLevelId || undefined;

          const insertedViewColumn = await View.insertColumn(
            context,
            {
              order: order++,
              ...col,
              ...vCol,
              view_id,
              fk_column_id: vCol.fk_column_id || vCol.id,
              show,
              underline,
              bold,
              italic,
              id: null,
              ...(resolvedLevelId ? { fk_level_id: resolvedLevelId } : {}),
            },
            ncMeta,
          );

          recordViewColumnId(
            view_id,
            vCol.fk_column_id || vCol.id,
            (insertedViewColumn as { id?: string })?.id,
            viewColumnIds,
          );
        }

        captureViewColumnIds(viewColumnIds);
      }

      cleanCommandPaletteCache(context.workspace_id).catch(() => {
        logger.error('Failed to clean command palette cache');
      });

      await invalidateBaseSchema(context, ncMeta).catch(() => {
        logger.error('Failed to invalidate the base schema cache');
      });

      if (copyFromView) {
        Noco.appHooksService.emit(AppEvents.VIEW_DUPLICATE_COMPLETE, {
          sourceView: copyFromView,
          destView: view as ViewType,
          req,
          context,
        });
      }
      return View.get(context, view_id, false, ncMeta).then(async (v) => {
        await NocoCache.appendToList(
          context,
          CacheScope.VIEW,
          [view.fk_model_id],
          `${CacheScope.VIEW}:${view_id}`,
        );
        return v;
      });
    } catch (e) {
      if (copyFromView) {
        Noco.appHooksService.emit(AppEvents.VIEW_DUPLICATE_FAIL, {
          sourceView: copyFromView,
          destView: view as ViewType,
          error: e,
          req,
          context,
        });
        if (e instanceof NcError || e instanceof NcBaseError) throw e;
        logger.error('Failed to Duplicate View', e);
        NcError.get(context).internalServerError('Failed to Duplicate View');
      }
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      logger.error('Failed to Duplicate View', e);
      NcError.get(context).internalServerError('Failed to Create View');
    }
  }

  static async getRangeColumnsAsArray(
    context: NcContext,
    viewId: string,
    ncMeta,
  ) {
    // Try CalendarRange first
    const calRange = await CalendarRange.read(context, viewId, ncMeta);
    if (calRange) {
      const calIds: Set<string> = new Set();
      calRange.ranges.forEach((range) => {
        calIds.add(range.fk_from_column_id);
      });
      return Array.from(calIds) as Array<string>;
    }
    // Try TimelineRange
    const tlRange = await TimelineRange.read(context, viewId, ncMeta);
    if (tlRange) {
      const tlIds: Set<string> = new Set();
      tlRange.ranges.forEach((range) => {
        if (range.fk_from_column_id) tlIds.add(range.fk_from_column_id);
        if (range.fk_to_column_id) tlIds.add(range.fk_to_column_id);
      });
      return Array.from(tlIds) as Array<string>;
    }
    // Gantt has no per-view range — skip.
    return [];
  }

  static async insertColumnToAllViews(
    context: NcContext,
    param: {
      fk_column_id: any;
      fk_model_id: any;
      order?: number;
      column_show: {
        show: boolean;
        view_id?: any;
      };
      // Set by callers that re-add an existing field, not a new one.
      skip_hide_new_fields?: boolean;
      hide_in_all_views?: boolean;
    } & Pick<ColumnReqType, 'column_order'>,
    ncMeta = Noco.ncMeta,
  ) {
    const insertObj = {
      fk_column_id: param.fk_column_id,
      fk_model_id: param.fk_model_id,
      order: param.order,
      show: param.column_show.show,
    };
    const views = await this.list(context, param.fk_model_id, false, ncMeta);
    const tableHidesNewFields =
      !param.skip_hide_new_fields &&
      !!parseProp(
        (await Model.get(context, param.fk_model_id, false, ncMeta))?.meta,
      )?.[TABLE_META_HIDE_NEW_FIELDS];

    const newColumn = await Column.get(
      context,
      { colId: param.fk_column_id },
      ncMeta,
    );
    // The whole table is read only for a gallery or kanban view's visible count.
    let colIdMap: Map<string, Column> | undefined;
    const tableColumnsById = async () =>
      (colIdMap ??= new Map(
        (
          await Column.list(context, { fk_model_id: param.fk_model_id }, ncMeta)
        ).map((c) => [c.id, c]),
      ));

    const viewColumnIds: Record<string, string> = {};

    for (const view of views) {
      let inserted: { id?: string } | undefined;

      const hidesNewFields =
        (tableHidesNewFields || !!param.hide_in_all_views) &&
        param.column_show?.view_id !== view.id;
      // Map, list, calendar, timeline and gantt insert from this, not modifiedInsertObj.
      const viewInsertObj =
        param.column_show?.view_id === view.id
          ? { ...insertObj, show: true }
          : hidesNewFields
          ? { ...insertObj, show: false }
          : insertObj;

      const modifiedInsertObj = {
        ...insertObj,
        fk_view_id: view.id,
        source_id: view.source_id,
      };

      if (newColumn?.uidt === UITypes.Order) {
        modifiedInsertObj.show = false;
      } else if (param.column_show?.view_id === view.id) {
        modifiedInsertObj.show = true;
      } else if (hidesNewFields) {
        modifiedInsertObj.show = false;
      } else if (
        view.lock_type === ViewLockType.Personal ||
        view.lock_type === ViewLockType.Locked
      ) {
        // New fields should not auto-appear in personal/locked views;
        // their owners must add them explicitly.
        modifiedInsertObj.show = false;
      } else if (view.uuid) {
        // if view is shared, then keep the show state as it is
      }
      // if gallery/kanban view, show only 3 columns(excluding system columns)
      else if (view.type === ViewTypes.GALLERY) {
        const columnsById = await tableColumnsById();
        const visibleColumnsCount = (
          await GalleryViewColumn.list(context, view.id, ncMeta)
        )?.filter(
          (c) => c.show && !isSystemColumn(columnsById.get(c.fk_column_id)),
        ).length;
        modifiedInsertObj.show = visibleColumnsCount < 3;
      } else if (view.type === ViewTypes.KANBAN) {
        const columnsById = await tableColumnsById();
        const visibleColumnsCount = (
          await KanbanViewColumn.list(context, view.id, ncMeta)
        )?.filter(
          (c) => c.show && !isSystemColumn(columnsById.get(c.fk_column_id)),
        ).length;
        modifiedInsertObj.show = visibleColumnsCount < 3;
      } else if (view.type !== ViewTypes.FORM) {
        modifiedInsertObj.show = true;
      }

      if (param.column_order?.view_id === view.id) {
        modifiedInsertObj.order = param.column_order?.order;
      }

      switch (view.type) {
        case ViewTypes.GRID:
          inserted = await GridViewColumn.insert(
            context,
            modifiedInsertObj,
            ncMeta,
          );
          break;
        case ViewTypes.GALLERY:
          inserted = await GalleryViewColumn.insert(
            context,
            modifiedInsertObj,
            ncMeta,
          );
          break;

        case ViewTypes.MAP:
          inserted = await MapViewColumn.insert(
            context,
            {
              ...viewInsertObj,
              fk_view_id: view.id,
            },
            ncMeta,
          );
          break;
        case ViewTypes.LIST: {
          // Insert the column to the list view level matching the model id
          const level = (
            (await ListViewLevel.list(context, view.id, ncMeta)) || []
          ).find((l) => l.fk_model_id === param.fk_model_id);
          const listOrder = level?.id
            ? await ListViewColumn.getNextOrderForLevel(
                context,
                view.id,
                level.id,
                ncMeta,
              )
            : undefined;
          inserted = await ListViewColumn.insert(
            context,
            {
              ...viewInsertObj,
              fk_level_id: level?.id,
              fk_view_id: view.id,
              order: listOrder,
            },
            ncMeta,
          );
          break;
        }
        case ViewTypes.KANBAN:
          inserted = await KanbanViewColumn.insert(
            context,
            modifiedInsertObj,
            ncMeta,
          );
          break;
        case ViewTypes.CALENDAR:
          inserted = await CalendarViewColumn.insert(
            context,
            {
              ...viewInsertObj,
              fk_view_id: view.id,
            },
            ncMeta,
          );
          break;
        case ViewTypes.TIMELINE:
          inserted = await TimelineViewColumn.insert(
            context,
            {
              ...viewInsertObj,
              fk_view_id: view.id,
            },
            ncMeta,
          );
          break;
        case ViewTypes.GANTT:
          inserted = await GanttViewColumn.insert(
            context,
            {
              ...viewInsertObj,
              fk_view_id: view.id,
            },
            ncMeta,
          );
          break;
        case ViewTypes.FORM:
          inserted = await FormViewColumn.insert(
            context,
            modifiedInsertObj,
            ncMeta,
          );
          break;
      }

      recordViewColumnId(
        view.id,
        param.fk_column_id,
        inserted?.id,
        viewColumnIds,
      );
    }

    captureViewColumnIds(viewColumnIds);
  }

  static async insertColumn(
    context: NcContext,
    param: {
      view_id: any;
      order;
      show;
      underline?;
      bold?;
      italic?;
      fk_column_id;
      id?: string;
    } & Partial<FormViewColumn> &
      Partial<CalendarViewColumn>,
    ncMeta = Noco.ncMeta,
  ) {
    const view = await this.get(context, param.view_id, false, ncMeta);

    let col;
    switch (view.type) {
      case ViewTypes.GRID:
        {
          col = await GridViewColumn.insert(
            context,
            {
              ...param,
              fk_view_id: view.id,
            },
            ncMeta,
          );
        }
        break;
      case ViewTypes.GALLERY:
        {
          col = await GalleryViewColumn.insert(
            context,
            {
              ...param,
              fk_view_id: view.id,
            },
            ncMeta,
          );
        }
        break;
      case ViewTypes.MAP:
        {
          col = await MapViewColumn.insert(
            context,
            {
              ...param,
              fk_view_id: view.id,
            },
            ncMeta,
          );
        }
        break;
      case ViewTypes.LIST:
        {
          col = await ListViewColumn.insert(
            context,
            {
              ...param,
              fk_view_id: view.id,
            },
            ncMeta,
          );
        }
        break;
      case ViewTypes.FORM:
        {
          col = await FormViewColumn.insert(
            context,
            {
              ...param,
              fk_view_id: view.id,
            },
            ncMeta,
          );
        }
        break;
      case ViewTypes.KANBAN:
        {
          col = await KanbanViewColumn.insert(
            context,
            {
              ...param,
              fk_view_id: view.id,
            },
            ncMeta,
          );
        }
        break;
      case ViewTypes.CALENDAR:
        {
          col = await CalendarViewColumn.insert(
            context,
            {
              ...param,
              fk_view_id: view.id,
            },
            ncMeta,
          );
        }
        break;
      case ViewTypes.TIMELINE:
        {
          col = await TimelineViewColumn.insert(
            context,
            {
              ...param,
              fk_view_id: view.id,
            },
            ncMeta,
          );
        }
        break;
      case ViewTypes.GANTT:
        {
          col = await GanttViewColumn.insert(
            context,
            {
              ...param,
              fk_view_id: view.id,
            },
            ncMeta,
          );
        }
        break;
    }

    return col;
  }

  static async listWithInfo(
    context: NcContext,
    id: string,
    ncMeta = Noco.ncMeta,
  ) {
    const list = await this.list(context, id, false, ncMeta);
    for (const item of list) {
      await item.getViewWithInfo(ncMeta);
    }
    return list;
  }

  static async getColumns(
    context: NcContext,
    viewId: string,
    ncMeta = Noco.ncMeta,
  ): Promise<
    Array<
      | GridViewColumn
      | FormViewColumn
      | GalleryViewColumn
      | KanbanViewColumn
      | MapViewColumn
      | CalendarViewColumn
      | TimelineViewColumn
      | GanttViewColumn
    >
  > {
    let columns: Array<GridViewColumn | any> = [];
    const view = await this.get(context, viewId, false, ncMeta);

    // Guard: a stale fk_view_id reference (e.g. a column's column_order.view_id
    // pointing at a deleted view, or a list-view-level referencing a deleted
    // view) returns null here. Without this guard, `view.type` blows up with
    // "Cannot read properties of null (reading 'type')" and the whole caller
    // chain (Column.list → Model.getColumns → ColumnsService.columnAdd/Update)
    // dies. Treat the view as having no columns and let the caller proceed.
    if (!view) return columns;

    // todo:  just get - order & show props
    switch (view.type) {
      case ViewTypes.GRID:
        columns = await GridViewColumn.list(context, viewId, ncMeta);
        break;
      case ViewTypes.GALLERY:
        columns = await GalleryViewColumn.list(context, viewId, ncMeta);
        break;
      case ViewTypes.MAP:
        columns = await MapViewColumn.list(context, viewId, ncMeta);
        break;
      case ViewTypes.LIST:
        columns = await ListViewColumn.list(context, viewId, ncMeta);
        break;
      case ViewTypes.FORM:
        columns = await FormViewColumn.list(context, viewId, ncMeta);
        break;
      case ViewTypes.KANBAN:
        columns = await KanbanViewColumn.list(context, viewId, ncMeta);
        break;
      case ViewTypes.CALENDAR:
        columns = await CalendarViewColumn.list(context, viewId, ncMeta);
        break;
      case ViewTypes.TIMELINE:
        columns = await TimelineViewColumn.list(context, viewId, ncMeta);
        break;
      case ViewTypes.GANTT:
        columns = await GanttViewColumn.list(context, viewId, ncMeta);
        break;
    }

    return columns;
  }

  static async getViewColumnId(
    context: NcContext,
    {
      viewId,
      colId,
    }: {
      viewId: string;
      colId: string;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const view = await this.get(context, viewId);
    if (!view) return undefined;

    let tableName;
    let cacheScope;
    switch (view.type) {
      case ViewTypes.GRID:
        tableName = MetaTable.GRID_VIEW_COLUMNS;
        cacheScope = CacheScope.GRID_VIEW_COLUMN;

        break;
      case ViewTypes.GALLERY:
        tableName = MetaTable.GALLERY_VIEW_COLUMNS;
        cacheScope = CacheScope.GALLERY_VIEW_COLUMN;

        break;
      case ViewTypes.MAP:
        tableName = MetaTable.MAP_VIEW_COLUMNS;
        cacheScope = CacheScope.MAP_VIEW_COLUMN;

        break;
      case ViewTypes.LIST:
        tableName = MetaTable.LIST_VIEW_COLUMNS;
        cacheScope = CacheScope.LIST_VIEW_COLUMN;

        break;
      case ViewTypes.FORM:
        tableName = MetaTable.FORM_VIEW_COLUMNS;
        cacheScope = CacheScope.FORM_VIEW_COLUMN;

        break;
      case ViewTypes.KANBAN:
        tableName = MetaTable.KANBAN_VIEW_COLUMNS;
        cacheScope = CacheScope.KANBAN_VIEW_COLUMN;

        break;
      case ViewTypes.CALENDAR:
        tableName = MetaTable.CALENDAR_VIEW_COLUMNS;
        cacheScope = CacheScope.CALENDAR_VIEW_COLUMN;

        break;
      case ViewTypes.TIMELINE:
        tableName = MetaTable.TIMELINE_VIEW_COLUMNS;
        cacheScope = CacheScope.TIMELINE_VIEW_COLUMN;

        break;
      case ViewTypes.GANTT:
        tableName = MetaTable.GANTT_VIEW_COLUMNS;
        cacheScope = CacheScope.GANTT_VIEW_COLUMN;

        break;
    }

    const key = `${cacheScope}:viewColumnId:${viewId}:${colId}`;
    const o = await NocoCache.get(context, key, CacheGetType.TYPE_STRING);
    if (o) return o;

    const viewColumn = await ncMeta.metaGet2(
      context.workspace_id,
      context.base_id,
      tableName,
      {
        fk_view_id: viewId,
        fk_column_id: colId,
      },
    );
    if (!viewColumn) return undefined;

    await NocoCache.set(context, key, viewColumn.id);

    return viewColumn.id;
  }

  static async updateColumn(
    context: NcContext,
    viewId: string,
    colId: string,
    colData: {
      order?: number;
      show?: BoolType;
      underline?: BoolType;
      bold?: BoolType;
      italic?: BoolType;
      group_by?: BoolType;
      group_by_order?: number;
      group_by_sort?: string;
      group_by_enabled?: BoolType;
    },
    ncMeta = Noco.ncMeta,
    // Set when colId was read from this view's own columns.
    { skipViewCheck = false }: { skipViewCheck?: boolean } = {},
  ) {
    const view = await this.get(context, viewId, false, ncMeta);
    if (!view) NcError.viewNotFound(viewId);
    let table;
    let cacheScope;
    switch (view.type) {
      case ViewTypes.GRID:
        table = MetaTable.GRID_VIEW_COLUMNS;
        cacheScope = CacheScope.GRID_VIEW_COLUMN;
        break;
      case ViewTypes.MAP:
        table = MetaTable.MAP_VIEW_COLUMNS;
        cacheScope = CacheScope.MAP_VIEW_COLUMN;
        break;
      case ViewTypes.LIST:
        table = MetaTable.LIST_VIEW_COLUMNS;
        cacheScope = CacheScope.LIST_VIEW_COLUMN;
        break;
      case ViewTypes.GALLERY:
        table = MetaTable.GALLERY_VIEW_COLUMNS;
        cacheScope = CacheScope.GALLERY_VIEW_COLUMN;
        break;
      case ViewTypes.KANBAN:
        table = MetaTable.KANBAN_VIEW_COLUMNS;
        cacheScope = CacheScope.KANBAN_VIEW_COLUMN;
        break;
      case ViewTypes.FORM:
        table = MetaTable.FORM_VIEW_COLUMNS;
        cacheScope = CacheScope.FORM_VIEW_COLUMN;
        break;
      case ViewTypes.CALENDAR:
        table = MetaTable.CALENDAR_VIEW_COLUMNS;
        cacheScope = CacheScope.CALENDAR_VIEW_COLUMN;
        break;
      case ViewTypes.TIMELINE:
        table = MetaTable.TIMELINE_VIEW_COLUMNS;
        cacheScope = CacheScope.TIMELINE_VIEW_COLUMN;
        break;
      case ViewTypes.GANTT:
        table = MetaTable.GANTT_VIEW_COLUMNS;
        cacheScope = CacheScope.GANTT_VIEW_COLUMN;
    }
    // Only touch a column row that belongs to this view.
    if (
      !skipViewCheck &&
      !(await this.getColumnOfView(context, view, colId, ncMeta))
    ) {
      return;
    }

    // Grid width/group_by* go through GridViewColumn.update
    let updateObj = extractProps(colData, ['order', 'show']);

    // keep primary_value_column always visible and first in grid view
    if (view.type === ViewTypes.GRID) {
      // Junction (m2m) tables don't have a display value column — skip pv logic
      const model = await Model.getByIdOrName(
        context,
        { id: view.fk_model_id },
        ncMeta,
      );

      if (!model?.mm) {
        let primary_value_column_meta = await ncMeta.metaGet2(
          context.workspace_id,
          context.base_id,
          MetaTable.COLUMNS,
          {
            fk_model_id: view.fk_model_id,
            pv: true,
          },
          undefined,
          notDeletedXcCondition,
        );
        if (!primary_value_column_meta) {
          const metaColumns = await ncMeta.metaList2(
            context.workspace_id,
            context.base_id,
            MetaTable.COLUMNS,
            {
              xcCondition: (qb) => {
                qb.where('fk_model_id', view.fk_model_id);
                qb.andWhere((subQb) => {
                  subQb.where('system', false).orWhereNull('system');
                });
                // Column.get rejects deleted rows, so never pick one here.
                qb.andWhere(notDeletedKnexCondition);
              },
              orderBy: { order: 'asc' },
            },
          );
          primary_value_column_meta = metaColumns.find((col) =>
            isSupportedDisplayValueColumn(col),
          );
          if (!primary_value_column_meta) {
            NcError.get(context).internalServerError(
              `No display field setup for table`,
            );
          }
          await Column.update(context, primary_value_column_meta.id, {
            pv: true,
          });
        }

        const primary_value_column = await ncMeta.metaGet2(
          context.workspace_id,
          context.base_id,
          MetaTable.GRID_VIEW_COLUMNS,
          {
            fk_view_id: view.id,
            fk_column_id: primary_value_column_meta.id,
          },
        );

        if (primary_value_column && primary_value_column.id === colId) {
          updateObj.order = 1;
          updateObj.show = true;
        }
      }
    }
    if (
      view.type === ViewTypes.CALENDAR ||
      view.type === ViewTypes.TIMELINE ||
      view.type === ViewTypes.GANTT
    ) {
      updateObj = {
        ...updateObj,
        ...extractProps(colData, ['underline', 'bold', 'italic']),
      };
    }

    if (view.type === ViewTypes.GALLERY) {
      updateObj = {
        ...updateObj,
        ...extractProps(colData, [
          'group_by',
          'group_by_order',
          'group_by_sort',
          'group_by_enabled',
        ]),
      };
    }

    // set meta
    const res = await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      table,
      updateObj,
      colId,
    );

    await NocoCache.update(context, `${cacheScope}:${colId}`, updateObj);

    // on view column update, delete corresponding single query cache
    await View.clearSingleQueryCache(context, view.fk_model_id, [view], ncMeta);

    return res;
  }

  static async getColumn(
    context: NcContext,
    viewId: string,
    colId: string,
    ncMeta = Noco.ncMeta,
  ) {
    const view = await this.get(context, viewId, false, ncMeta);
    return this.getColumnOfView(context, view, colId, ncMeta);
  }

  private static async getColumnOfView(
    context: NcContext,
    view: View,
    colId: string,
    ncMeta = Noco.ncMeta,
  ) {
    let viewColumn;
    switch (view?.type) {
      case ViewTypes.GRID:
        viewColumn = await GridViewColumn.get(context, colId, ncMeta);
        break;
      case ViewTypes.MAP:
        viewColumn = await MapViewColumn.get(context, colId, ncMeta);
        break;
      case ViewTypes.LIST:
        viewColumn = await ListViewColumn.get(context, colId, ncMeta);
        break;
      case ViewTypes.GALLERY:
        viewColumn = await GalleryViewColumn.get(context, colId, ncMeta);
        break;
      case ViewTypes.KANBAN:
        viewColumn = await KanbanViewColumn.get(context, colId, ncMeta);
        break;
      case ViewTypes.FORM:
        viewColumn = await FormViewColumn.get(context, colId, ncMeta);
        break;
      case ViewTypes.CALENDAR:
        viewColumn = await CalendarViewColumn.get(context, colId, ncMeta);
        break;
      case ViewTypes.TIMELINE:
        viewColumn = await TimelineViewColumn.get(context, colId, ncMeta);
        break;
      case ViewTypes.GANTT:
        viewColumn = await GanttViewColumn.get(context, colId, ncMeta);
        break;
    }
    // Ids are table-wide; a column row of another view is not this view's.
    return viewColumn && viewColumn.fk_view_id === view.id ? viewColumn : null;
  }

  static async insertOrUpdateColumn(
    context: NcContext,
    viewId: string,
    fkColId: string,
    colData: {
      order?: number;
      show?: BoolType;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<
    | GridViewColumn
    | FormViewColumn
    | GalleryViewColumn
    | KanbanViewColumn
    | MapViewColumn
    | any
  > {
    const view = await this.get(context, viewId, false, ncMeta);
    if (!view) NcError.viewNotFound(viewId);
    const table = this.extractViewColumnsTableName(view);

    const existingCol = await ncMeta.metaGet2(
      context.workspace_id,
      context.base_id,
      table,
      {
        fk_view_id: viewId,
        fk_column_id: fkColId,
      },
    );

    if (existingCol) {
      await ncMeta.metaUpdate(
        context.workspace_id,
        context.base_id,
        table,
        {
          order: colData.order,
          show: colData.show,
        },
        existingCol.id,
      );

      // on view column update, delete any optimised single query cache
      await View.clearSingleQueryCache(
        context,
        view.fk_model_id,
        [view],
        ncMeta,
      );

      return { ...existingCol, ...colData };
    } else {
      switch (view.type) {
        case ViewTypes.GRID:
          return await GridViewColumn.insert(
            context,
            {
              fk_view_id: viewId,
              fk_column_id: fkColId,
              order: colData.order,
              show: colData.show,
            },
            ncMeta,
          );
        case ViewTypes.GALLERY:
          return await GalleryViewColumn.insert(
            context,
            {
              fk_view_id: viewId,
              fk_column_id: fkColId,
              order: colData.order,
              show: colData.show,
            },
            ncMeta,
          );
        case ViewTypes.KANBAN:
          return await KanbanViewColumn.insert(
            context,
            {
              fk_view_id: viewId,
              fk_column_id: fkColId,
              order: colData.order,
              show: colData.show,
            },
            ncMeta,
          );
        case ViewTypes.MAP:
          return await MapViewColumn.insert(
            context,
            {
              fk_view_id: viewId,
              fk_column_id: fkColId,
              order: colData.order,
              show: colData.show,
            },
            ncMeta,
          );
        case ViewTypes.LIST:
          return await ListViewColumn.insert(
            context,
            {
              fk_view_id: viewId,
              fk_column_id: fkColId,
              order: colData.order,
              show: colData.show,
            },
            ncMeta,
          );
        case ViewTypes.FORM:
          return await FormViewColumn.insert(
            context,
            {
              fk_view_id: viewId,
              fk_column_id: fkColId,
              order: colData.order,
              show: colData.show,
            },
            ncMeta,
          );
        case ViewTypes.CALENDAR:
          return await CalendarViewColumn.insert(
            context,
            {
              fk_view_id: viewId,
              fk_column_id: fkColId,
              order: colData.order,
              show: colData.show,
            },
            ncMeta,
          );
        case ViewTypes.TIMELINE:
          return await TimelineViewColumn.insert(
            context,
            {
              fk_view_id: viewId,
              fk_column_id: fkColId,
              order: colData.order,
              show: colData.show,
            },
            ncMeta,
          );
        case ViewTypes.GANTT:
          return await GanttViewColumn.insert(
            context,
            {
              fk_view_id: viewId,
              fk_column_id: fkColId,
              order: colData.order,
              show: colData.show,
            },
            ncMeta,
          );
      }
      return await ncMeta.metaInsert2(
        context.workspace_id,
        context.base_id,
        table,
        {
          source_id: view.source_id,
          fk_view_id: viewId,
          fk_column_id: fkColId,
          order: colData.order,
          show: colData.show,
        },
      );
    }
  }

  // todo: cache
  static async getByUUID(
    context: NcContext,
    uuid: string,
    ncMeta = Noco.ncMeta,
  ) {
    const view = await ncMeta.metaGet2(
      RootScopes.FULL_BYPASS,
      RootScopes.FULL_BYPASS,
      MetaTable.VIEWS,
      {
        uuid,
      },
      undefined,
      notDeletedXcCondition,
    );

    if (view) {
      view.meta = parseMetaProp(view);
    }

    const instance = view && new View(view);
    if (instance) setModelContext(instance, context);
    return instance;
  }

  static async share(context: NcContext, viewId, ncMeta = Noco.ncMeta) {
    const view = await this.get(context, viewId);
    if (!view) NcError.get(context).viewNotFound(viewId);
    if (!view.uuid) {
      const uuid = uuidv4();
      view.uuid = uuid;

      // set meta
      await ncMeta.metaUpdate(
        context.workspace_id,
        context.base_id,
        MetaTable.VIEWS,
        {
          uuid: view.uuid,
        },
        viewId,
      );

      await NocoCache.update(context, `${CacheScope.VIEW}:${view.id}`, {
        uuid: view.uuid,
      });
    }
    // Download stays off until the owner turns it on.
    if (!view.meta || !('allowCSVDownload' in view.meta)) {
      const defaultMeta = {
        ...(view.meta ?? {}),
        allowCSVDownload: false,
      };
      view.meta = defaultMeta;

      // set meta
      await ncMeta.metaUpdate(
        context.workspace_id,
        context.base_id,
        MetaTable.VIEWS,
        prepareForDb({
          meta: defaultMeta,
        }),
        viewId,
      );

      await NocoCache.update(
        context,
        `${CacheScope.VIEW}:${view.id}`,
        prepareForResponse({
          meta: defaultMeta,
        }),
      );
    }
    return view;
  }

  static async passwordUpdate(
    context: NcContext,
    viewId: string,
    { password }: { password: string },
    ncMeta = Noco.ncMeta,
  ) {
    // Sentinel: client signals "password unchanged" — skip update entirely.
    // Pre-hashed input: refuse to re-hash (defends against stale clients that
    // echo the stored hash back to us).
    if (
      password === NC_VIEW_PASSWORD_PROTECTED_SENTINEL ||
      isBcryptHash(password)
    ) {
      return;
    }

    const hashedPassword = password
      ? await bcrypt.hash(password, 10)
      : password;

    // set meta
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.VIEWS,
      {
        password: hashedPassword,
      },
      viewId,
    );

    await NocoCache.update(context, `${CacheScope.VIEW}:${viewId}`, {
      password: hashedPassword,
    });
  }

  /**
   * Mask the stored password value before returning a view to an
   * owner-facing API consumer.
   *
   * - Any stored value, bcrypt hash or legacy plaintext → replaced with the
   *   sentinel; the frontend renders a masked locked state.
   * - Empty/null → unchanged.
   *
   * Returns a copy when masking is needed so we don't mutate cached View
   * instances. Preserves the prototype so the returned value is still a
   * `View` (methods stay callable on it).
   */
  static maskPasswordForResponse<T extends { password?: string | null }>(
    view: T,
  ): T {
    if (!view || !view.password) return view;
    return Object.assign(Object.create(Object.getPrototypeOf(view)), view, {
      password: NC_VIEW_PASSWORD_PROTECTED_SENTINEL,
    });
  }

  /** Every anonymous (public link) check goes through this, not `verifyPassword`. */
  static async verifySharePassword(
    view: { uuid?: string; password?: string },
    inputPassword: string,
    clientIp?: string,
  ): Promise<boolean> {
    return verifyAnonymousSharePassword({
      share: view,
      inputPassword,
      clientIp,
      verify: () => this.verifyPassword(view, inputPassword),
    });
  }

  static async verifyPassword(
    view: { password?: string },
    inputPassword: string,
  ): Promise<boolean> {
    if (!view.password) return true;
    if (!inputPassword) return false;

    // Support bcrypt hashed passwords (new) and plaintext (legacy)
    if (isBcryptHash(view.password)) {
      return bcrypt.compare(inputPassword, view.password);
    }

    // Timing-safe plaintext fallback for pre-migration view passwords.
    const a = Buffer.from(inputPassword, 'utf-8');
    const b = Buffer.from(view.password, 'utf-8');
    if (a.length !== b.length) {
      crypto.timingSafeEqual(a, Buffer.alloc(a.length));
      return false;
    }
    return crypto.timingSafeEqual(a, b);
  }

  static async sharedViewDelete(
    context: NcContext,
    viewId,
    ncMeta = Noco.ncMeta,
  ) {
    // set meta
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.VIEWS,
      {
        uuid: null,
        ...(isEE ? { fk_custom_url_id: null } : {}),
      },
      viewId,
    );

    await CustomUrl.delete({ view_id: viewId });

    await NocoCache.update(context, `${CacheScope.VIEW}:${viewId}`, {
      uuid: null,
      ...(isEE ? { fk_custom_url_id: null } : {}),
    });
  }

  static async update(
    context: NcContext,
    viewId: string,
    body: {
      title?: string;
      order?: number;
      show_system_fields?: BoolType;
      lock_type?: string;
      password?: string;
      uuid?: string;
      meta?: any;
      owned_by?: string;
      created_by?: string;
      expanded_record_mode?: ExpandedFormModeType;
      attachment_mode_column_id?: string;
      fk_custom_url_id?: string;
      fk_view_section_id?: string | null;
      row_coloring_mode?: ROW_COLORING_MODE;
      allow_sync?: BoolType;
    },
    includeCreatedByAndUpdateBy = false,
    ncMeta = Noco.ncMeta,
  ) {
    const updateObj = extractProps(body, [
      'title',
      'order',
      'description',
      'show_system_fields',
      'lock_type',
      'password',
      'meta',
      'uuid',
      'row_coloring_mode',
      'allow_sync',
      ...(isEE ? ['fk_custom_url_id'] : []),
      ...(isEE ? ['fk_view_section_id'] : []),
      ...(includeCreatedByAndUpdateBy ? ['owned_by', 'created_by'] : []),
      ...(isEE ? ['expanded_record_mode', 'attachment_mode_column_id'] : []),
    ]);

    // Password handling:
    //  - Sentinel → "no change", strip from update so the stored hash is preserved.
    //  - Already-hashed value (stale client echoing back the hash) → strip,
    //    so we never re-hash an existing hash and invalidate the password.
    //  - Plaintext → hash with bcrypt before storage.
    //  - Environment promote carries the lane's hash, applied as is.
    const isPromotedHash =
      isReplay() &&
      !!updateObj.password &&
      updateObj.password === getReplay('promotedPasswordHash');
    if (!isPromotedHash) {
      if (
        updateObj.password === NC_VIEW_PASSWORD_PROTECTED_SENTINEL ||
        isBcryptHash(updateObj.password)
      ) {
        delete updateObj.password;
      } else if (updateObj.password) {
        updateObj.password = await bcrypt.hash(updateObj.password, 10);
      }
    }

    if (isEE) {
      if (!updateObj?.attachment_mode_column_id) {
        updateObj.expanded_record_mode = ExpandedFormMode.FIELD;
      } else {
        updateObj.expanded_record_mode = ExpandedFormMode.ATTACHMENT;
      }
    }

    const oldView = await this.get(context, viewId, false, ncMeta);

    // set meta
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.VIEWS,
      prepareForDb(dropNonStringIcon(updateObj)),
      viewId,
    );

    // reset alias cache
    await NocoCache.del(
      context,
      `${CacheScope.VIEW}:${oldView.fk_model_id}:${oldView.title}`,
    );

    await NocoCache.update(
      context,
      `${CacheScope.VIEW}:${viewId}`,
      prepareForResponse(updateObj),
    );

    // Also invalidate bypass-context cache to prevent stale reads
    // (e.g. internal API ACL checks that may use bypass context)
    const bypassContext = {
      workspace_id: RootScopes.BYPASS,
      base_id: RootScopes.BYPASS,
    };
    await NocoCache.del(bypassContext, `${CacheScope.VIEW}:${viewId}`);

    // Get the first collaborative grid view to update default view cache
    const defaultView = getFirstNonPersonalView(
      await this.list(context, oldView.fk_model_id, false, ncMeta),
      {
        includeViewType: ViewTypes.GRID,
      },
    );

    // Update the default view cache if the first collaborative grid view has changed
    if (defaultView) {
      await NocoCache.set(
        context,
        `${CacheScope.VIEW}:${oldView.fk_model_id}:default`,
        defaultView,
      );
    }

    const view = await this.get(context, viewId, false, ncMeta);

    if (view.type === ViewTypes.GRID) {
      if ('show_system_fields' in updateObj) {
        await View.fixPVColumnForView(context, viewId, ncMeta);
      }
    }

    // on update, delete any optimised single query cache
    await View.clearSingleQueryCache(context, view.fk_model_id, [view], ncMeta);

    cleanCommandPaletteCache(context.workspace_id).catch(() => {
      logger.error('Failed to clean command palette cache');
    });

    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });

    return view;
  }

  static async softDelete(
    context: NcContext,
    viewId: string,
    deleted: boolean,
    ncMeta = Noco.ncMeta,
  ) {
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.VIEWS,
      { deleted },
      viewId,
    );
    await NocoCache.update(context, `${CacheScope.VIEW}:${viewId}`, {
      deleted,
    });
    cleanCommandPaletteCache(context.workspace_id).catch(() => {});
    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
  }

  // @ts-ignore
  static async delete(context: NcContext, viewId, ncMeta = Noco.ncMeta) {
    const view = await this.get(context, viewId, false, ncMeta);
    await Sort.deleteAll(context, viewId, ncMeta);
    await Filter.deleteAll(context, viewId, ncMeta, {
      includeFieldConditions: true,
    });
    const table = this.extractViewTableName(view);

    const tableScope = this.extractViewTableNameScope(view);
    const columnTable = this.extractViewColumnsTableName(view);
    const columnTableScope = this.extractViewColumnsTableNameScope(view);
    await RowColorViewHelpers.withContext(context, { ncMeta }).viewDeleted(
      view,
    );
    await ncMeta.metaDelete(
      context.workspace_id,
      context.base_id,
      columnTable,
      {
        fk_view_id: viewId,
      },
    );
    await ncMeta.metaDelete(context.workspace_id, context.base_id, table, {
      fk_view_id: viewId,
    });
    await ncMeta.metaDelete(
      context.workspace_id,
      context.base_id,
      MetaTable.VIEWS,
      viewId,
    );
    await NocoCache.deepDel(
      context,
      `${tableScope}:${viewId}`,
      CacheDelDirection.CHILD_TO_PARENT,
    );

    // For Calendar View, delete the range associated with viewId
    if (view.type === ViewTypes.CALENDAR) {
      await ncMeta.metaDelete(
        context.workspace_id,
        context.base_id,
        MetaTable.CALENDAR_VIEW_RANGE,
        {
          fk_view_id: viewId,
        },
      );
      await NocoCache.deepDel(
        context,
        `${CacheScope.CALENDAR_VIEW_RANGE}:${viewId}`,
        CacheDelDirection.CHILD_TO_PARENT,
      );
    }

    // For List View, delete the levels associated with viewId
    if (view.type === ViewTypes.LIST) {
      await ncMeta.metaDelete(
        context.workspace_id,
        context.base_id,
        MetaTable.LIST_VIEW_LEVELS,
        {
          fk_view_id: viewId,
        },
      );
      await NocoCache.deepDel(
        context,
        `${CacheScope.LIST_VIEW_LEVEL}:${viewId}`,
        CacheDelDirection.CHILD_TO_PARENT,
      );
    }

    // For Timeline View, delete the range associated with viewId
    if (view.type === ViewTypes.TIMELINE) {
      await ncMeta.metaDelete(
        context.workspace_id,
        context.base_id,
        MetaTable.TIMELINE_VIEW_RANGE,
        {
          fk_view_id: viewId,
        },
      );
      await NocoCache.deepDel(
        context,
        `${CacheScope.TIMELINE_VIEW_RANGE}:${viewId}`,
        CacheDelDirection.CHILD_TO_PARENT,
      );
    }

    // For Gantt View, delete the per-view DateDependency rule (if any) — each
    // Gantt view owns its own rule via nc_date_dependency.fk_gantt_view_id.
    // The table-level default rule (fk_gantt_view_id IS NULL) is untouched.
    //
    // Route through the DateDependency model (instead of a raw metaDelete) so
    // we also (a) clean up nc_dependency_tracker rows that reference this
    // rule's id, and (b) invalidate the per-rule cache key
    // `${CacheScope.DATE_DEPENDENCY}:${rule.id}` — CHILD_TO_PARENT from
    // `:list` does NOT walk to child id-keys, so the previous flow left
    // stale `DateDependency.get(ruleId)` cache entries after the row was
    // gone.
    if (view.type === ViewTypes.GANTT) {
      const ganttRule = await DateDependency.getByGanttViewId(
        context,
        viewId,
        ncMeta,
      );
      if (ganttRule?.id) {
        await DependencyTracker.clearDependencies(
          context,
          DependencyTableType.DateDependency,
          ganttRule.id,
          ncMeta,
        );
        await DateDependency.deleteByGanttViewId(context, viewId, ncMeta);
      }
    }

    await NocoCache.deepDel(
      context,
      `${columnTableScope}:${viewId}`,
      CacheDelDirection.CHILD_TO_PARENT,
    );
    await NocoCache.deepDel(
      context,
      `${CacheScope.VIEW}:${viewId}`,
      CacheDelDirection.CHILD_TO_PARENT,
    );
    await NocoCache.del(context, [
      `${CacheScope.VIEW_ALIAS}:${view.fk_model_id}:${view.title}`,
      `${CacheScope.VIEW_ALIAS}:${view.fk_model_id}:${view.id}`,
    ]);

    if (view?.id) {
      // get all Links associated with the view and remove the view from the link
      const links = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.COL_RELATIONS,
        {
          condition: {
            fk_target_view_id: view.id,
          },
        },
      );

      const contextRef = { ...context };
      for (const link of links) {
        await LinkToAnotherRecordColumn.update(
          context,
          link.fk_column_id,
          {
            fk_target_view_id: null,
          },
          ncMeta,
        );

        // notify all sockets of the change in the related column
        (async (l) => {
          NocoSocket.broadcastEvent(contextRef, {
            event: EventType.META_EVENT,
            payload: {
              action: 'column_update',
              payload: await Column.get(
                context,
                {
                  colId: l.fk_column_id,
                },
                ncMeta,
              ).then(async (col) => ({
                column: col,
                table: tableForBroadcast(
                  await Model.getWithInfo(
                    context,
                    { id: col.fk_model_id },
                    ncMeta,
                  ),
                ),
                skipDataReload: true,
              })),
            },
          });
        })(link).catch((err) => {
          console.log(`Error in related column cache clear:`, err);
        });
      }
    }

    // on update, delete any optimised single query cache
    await View.clearSingleQueryCache(context, view.fk_model_id, [view], ncMeta);

    if (isEE && view.fk_custom_url_id) {
      CustomUrl.delete({ id: view.fk_custom_url_id as string }).catch(() => {
        logger.error(`Failed to delete custom urls of viewId: ${view.id}`);
      });
    }

    cleanCommandPaletteCache(context.workspace_id).catch(() => {
      logger.error('Failed to clean command palette cache');
    });

    await invalidateBaseSchema(context, ncMeta).catch(() => {
      logger.error('Failed to invalidate the base schema cache');
    });
  }

  static async showAllColumns(
    context: NcContext,
    viewId,
    ignoreColdIds = [],
    ncMeta = Noco.ncMeta,
    levelId?: string,
  ) {
    const view = await this.get(context, viewId);
    const table = this.extractViewColumnsTableName(view);
    const scope = this.extractViewColumnsTableNameScope(view);

    const columns = await view
      .getModel(ncMeta)
      .then((meta) => meta.getColumns(ncMeta));
    const viewColumns = await this.getColumns(context, viewId, ncMeta);
    const availableColumnsInView = viewColumns.map(
      (column) => column.fk_column_id,
    );

    // get existing cache
    const cachedList = await NocoCache.getList(context, scope, [viewId]);
    const { list: dataList } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && dataList?.length) {
      for (const o of dataList) {
        if (levelId && o.fk_level_id !== levelId) continue;
        if (!ignoreColdIds?.length || !ignoreColdIds.includes(o.fk_column_id)) {
          // set data
          o.show = true;
          // set cache
          await NocoCache.set(context, `${scope}:${o.id}`, o);
        }
      }
    }

    // insert or update view column
    for (const col of columns) {
      if (ignoreColdIds?.includes(col.id)) continue;

      const colIndex = availableColumnsInView.indexOf(col.id);
      if (colIndex > -1) {
        // Skip columns not belonging to the specified level
        if (levelId && (viewColumns[colIndex] as any).fk_level_id !== levelId)
          continue;

        await this.updateColumn(
          context,
          viewId,
          viewColumns[colIndex].id,
          { show: true },
          ncMeta,
          { skipViewCheck: true },
        );
      } else if (!levelId) {
        // Only insert new columns when not level-scoped
        await this.insertColumn(
          context,
          {
            view_id: viewId,
            order: await ncMeta.metaGetNextOrder(table, {
              fk_view_id: viewId,
            }),
            show: true,
            fk_column_id: col.id,
          },
          ncMeta,
        );
      }

      // return await ncMeta.metaUpdate(
      // context.workspace_id,
      // context.base_id,
      //   table,
      //   { show: true },
      //   {
      //     fk_view_id: viewId,
      //   },
      //   ignoreColdIds?.length
      //     ? {
      //         _not: {
      //           fk_column_id: {
      //             in: ignoreColdIds,
      //           },
      //         },
      //       }
      //     : null
      // );
    }
  }

  static async hideAllColumns(
    context: NcContext,
    viewId,
    ignoreColdIds = [],
    ncMeta = Noco.ncMeta,
    levelId?: string,
  ) {
    const view = await this.get(context, viewId, false, ncMeta);
    const table = this.extractViewColumnsTableName(view);
    const scope = this.extractViewColumnsTableNameScope(view);

    if (view.type === ViewTypes.GRID || view.type === ViewTypes.LIST) {
      const primary_value_column = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.COLUMNS,
        {
          fk_model_id: view.fk_model_id,
          pv: true,
        },
        undefined,
        notDeletedXcCondition,
      );

      // keep primary_value_column always visible
      if (primary_value_column) {
        ignoreColdIds.push(primary_value_column.id);
      }
    }

    // get existing cache
    const cachedList = await NocoCache.getList(context, scope, [viewId]);
    const { list: dataList } = cachedList;
    const { isNoneList } = cachedList;

    const colsEssentialForView =
      view.type === ViewTypes.MAP
        ? [(await MapView.get(context, viewId, ncMeta)).fk_geo_data_col_id]
        : [];

    const mergedIgnoreColdIds = [...ignoreColdIds, ...colsEssentialForView];

    if (!isNoneList && dataList?.length) {
      for (const o of dataList) {
        if (levelId && o.fk_level_id !== levelId) continue;
        if (
          !mergedIgnoreColdIds?.length ||
          !mergedIgnoreColdIds.includes(o.fk_column_id)
        ) {
          // set data
          o.show = false;
          // set cache
          await NocoCache.set(context, `${scope}:${o.id}`, o);
        }
      }
    }

    // set meta
    const condition: Record<string, any> = {
      fk_view_id: viewId,
    };
    if (levelId) {
      condition.fk_level_id = levelId;
    }

    return await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      table,
      { show: false },
      condition,
      mergedIgnoreColdIds?.length
        ? {
            _not: {
              fk_column_id: {
                in: ignoreColdIds,
              },
            },
          }
        : null,
    );
  }

  static async getSharedViewPath(
    context: NcContext,
    viewId,
    ncMeta = Noco.ncMeta,
  ) {
    const view = await this.get(context, viewId, false, ncMeta);
    if (!view.uuid) return null;

    let viewType;
    switch (view.type) {
      case ViewTypes.FORM:
        viewType = 'form';
        break;
      case ViewTypes.KANBAN:
        viewType = 'kanban';
        break;
      case ViewTypes.GALLERY:
        viewType = 'gallery';
        break;
      case ViewTypes.MAP:
        viewType = 'map';
        break;
      case ViewTypes.LIST:
        viewType = 'list';
        break;
      case ViewTypes.CALENDAR:
        viewType = 'calendar';
        break;
      case ViewTypes.TIMELINE:
        viewType = 'timeline';
        break;
      case ViewTypes.GANTT:
        viewType = 'gantt';
        break;
      default:
        viewType = 'view';
    }

    return `${encodeURI(
      `/nc/${viewType}/${view.uuid}${
        parseProp(view.meta)?.surveyMode ? '/survey' : ''
      }`,
    )}`;
  }

  static async shareViewList(
    context: NcContext,
    tableId,
    ncMeta = Noco.ncMeta,
  ) {
    // Reuse the full view list and filter — must NOT write to
    // `view:{tableId}:list` ourselves, since that's the same key
    // `View.list` reads from. Caching a shared-only subset here
    // poisons every subsequent View.list call for this table:
    // tables with no shared views end up with a `NONE` list cache,
    // which then drops them from `getAccessibleTables`.
    const views = await this.list(context, tableId, false, ncMeta);
    return views.filter((v) => v.uuid !== null);
  }

  static async fixPVColumnForView(
    context: NcContext,
    viewId,
    ncMeta = Noco.ncMeta,
  ) {
    // get a list of view columns sorted by order
    const view_columns = await ncMeta.metaList2(
      context.workspace_id,
      context.base_id,
      MetaTable.GRID_VIEW_COLUMNS,
      {
        condition: {
          fk_view_id: viewId,
        },
        orderBy: {
          order: 'asc',
        },
      },
    );
    // Batched, not one read per view column: a view keeps rows for trashed
    // columns, so per-row reads grew with every column ever deleted.
    const liveColumns = new Map<string, ColumnType>();
    const columnIds = [
      ...new Set(view_columns.map((col) => col.fk_column_id).filter(Boolean)),
    ];
    // Chunked to stay under SQLite's bound-parameter limit.
    for (let i = 0; i < columnIds.length; i += 500) {
      const chunk = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.COLUMNS,
        {
          xcCondition: {
            _and: [
              { id: { in: columnIds.slice(i, i + 500) } },
              notDeletedXcCondition,
            ],
          },
        },
      );
      for (const col of chunk) liveColumns.set(col.id, col);
    }

    // Same order as the view, so the first display value column in view order wins.
    const view_columns_meta = view_columns
      .map((col) => liveColumns.get(col.fk_column_id))
      .filter(Boolean);

    const primary_value_column_meta = view_columns_meta.find((col) => col.pv);

    if (primary_value_column_meta) {
      const primary_value_column = view_columns.find(
        (col) => col.fk_column_id === primary_value_column_meta.id,
      );
      const primary_value_column_index = view_columns.findIndex(
        (col) => col.fk_column_id === primary_value_column_meta.id,
      );
      const view_orders = view_columns.map((col) => col.order);
      const view_min_order = Math.min(...view_orders);

      // if primary_value_column is not visible, make it visible
      if (!primary_value_column.show) {
        await ncMeta.metaUpdate(
          context.workspace_id,
          context.base_id,
          MetaTable.GRID_VIEW_COLUMNS,
          { show: true },
          primary_value_column.id,
        );
        await NocoCache.set(
          context,
          `${CacheScope.GRID_VIEW_COLUMN}:${primary_value_column.id}`,
          primary_value_column,
        );
      }

      if (
        primary_value_column.order === view_min_order &&
        view_orders.filter((o) => o === view_min_order).length === 1
      ) {
        // if primary_value_column is in first order do nothing
        return;
      } else {
        // if primary_value_column not in first order, move it to the start of array
        if (primary_value_column_index !== 0) {
          const temp_pv = view_columns.splice(primary_value_column_index, 1);
          view_columns.unshift(...temp_pv);
        }

        // update order of all columns in view to match the order in array
        for (let i = 0; i < view_columns.length; i++) {
          await ncMeta.metaUpdate(
            context.workspace_id,
            context.base_id,
            MetaTable.GRID_VIEW_COLUMNS,
            { order: i + 1 },
            view_columns[i].id,
          );
          await NocoCache.set(
            context,
            `${CacheScope.GRID_VIEW_COLUMN}:${view_columns[i].id}`,
            view_columns[i],
          );
        }
      }
    }

    const views = await ncMeta.metaList2(
      context.workspace_id,
      context.base_id,
      MetaTable.GRID_VIEW_COLUMNS,
      {
        condition: {
          fk_view_id: viewId,
        },
        orderBy: {
          order: 'asc',
        },
      },
    );
    await NocoCache.setList(
      context,
      CacheScope.GRID_VIEW_COLUMN,
      [viewId],
      views,
    );
  }

  public static async clearSingleQueryCache(
    context: NcContext,
    modelId: string,
    views?: { id?: string }[],
    ncMeta = Noco.ncMeta,
  ) {
    if (!Noco.isEE()) return;

    // get all views of the model
    let viewsList =
      views ||
      (await NocoCache.getList(context, CacheScope.VIEW, [modelId])).list;

    if (!views && !viewsList?.length) {
      viewsList = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.VIEWS,
        {
          condition: {
            fk_model_id: modelId,
          },
        },
      );
    }

    // Every singleQuery plan for a (model, view) is a FIELD of a single
    // `singleQuery_v5:{modelId}:{viewIdOrDefault}` HASH, so one `del` wipes
    // every variant for the view (`:queries`, `:count`, `:read:N`, `:ltar`,
    // `:deleted`, `:primaries`, `:rls:*`, `:dvc:*`, and any combination)
    // atomically. There is no separate index to expire or race against, so an
    // entry can never be orphaned and replay stale SQL after a schema change.
    for (const view of viewsList) {
      await NocoCache.del(context, singleQueryCacheKey(modelId, view.id));
    }
    await NocoCache.del(
      context,
      singleQueryCacheKey(modelId, SINGLE_QUERY_DEFAULT_VIEW),
    );
  }

  static async bulkColumnInsertToViews(
    context: NcContext,
    {
      columns,
      viewColumns,
      copyFromView,
    }: {
      copyFromView?: View;
      columns?: ({
        order?: number;
        show?;
      } & Column)[];
      viewColumns?: (
        | GridViewColumn
        | GalleryViewColumn
        | FormViewColumn
        | KanbanViewColumn
        | MapViewColumn
        | CalendarViewColumn
        | TimelineViewColumn
        | GanttViewColumn
      )[];
    },
    view: View,
    ncMeta = Noco.ncMeta,
  ) {
    const insertObjs = [];

    if (viewColumns) {
      for (let i = 0; i < viewColumns.length; i++) {
        const column =
          view.type === ViewTypes.FORM
            ? prepareForDb(viewColumns[i])
            : viewColumns[i];

        const props = extractProps(column, [
          'fk_view_id',
          'fk_column_id',
          'fk_level_id',
          'show',
          'base_id',
          'source_id',
          'order',
          ...(view.type === ViewTypes.CALENDAR ||
          view.type === ViewTypes.TIMELINE ||
          view.type === ViewTypes.GANTT
            ? ['bold', 'italic', 'underline']
            : []),
          ...(view.type === ViewTypes.FORM
            ? [
                'label',
                'help',
                'description',
                'required',
                'enable_scanner',
                'meta',
              ]
            : [
                'width',
                'group_by',
                'group_by_order',
                'group_by_sort',
                'group_by_enabled',
                'aggregation',
              ]),
        ]);

        insertObjs.push({
          ...props,
          fk_view_id: view.id,
          base_id: view.base_id,
          source_id: view.source_id,
        });
      }
    } else {
      if (!columns) {
        columns = await Column.list(context, { fk_model_id: view.fk_model_id });
      }

      if (!copyFromView) {
        // sort by display value first, then other columns
        // so that later we can handle control `show` easily
        columns.sort((a, b) => {
          return +b.pv - +a.pv;
        });
      }

      let order = 1;
      let galleryShowLimit = 0;
      let kanbanShowLimit = 0;

      let calendarRangeColumns;

      if (view.type == ViewTypes.CALENDAR) {
        const calendarRange = await CalendarRange.read(
          context,
          view.id,
          ncMeta,
        );
        if (calendarRange) {
          calendarRangeColumns = calendarRange.ranges
            .map((range) => [
              range.fk_from_column_id,
              (range as any).fk_to_column_id,
            ])
            .flat();
        }
      } else if (view.type == ViewTypes.TIMELINE) {
        const timelineRange = await TimelineRange.read(
          context,
          view.id,
          ncMeta,
        );
        if (timelineRange) {
          calendarRangeColumns = timelineRange.ranges
            .map((range) => [
              range.fk_from_column_id,
              (range as any).fk_to_column_id,
            ])
            .flat();
        }
      }
      // Gantt: no per-view range — start/end come from table-level DateDependency.

      for (let i = 0; i < columns.length; i++) {
        const column = columns[i];

        let show = 'show' in column ? column.show : true;

        const aggregation = CommonAggregations.None;

        if (view.type === ViewTypes.GALLERY) {
          const galleryView = await GalleryView.get(context, view.id, ncMeta);
          // define the limit of columns to show in gallery view, excluding the cover image column and primary value column
          const showLimit = galleryView.fk_cover_image_col_id ? 2 : 3;

          if (
            (column.id === galleryView.fk_cover_image_col_id && column.pv) ||
            (column.id !== galleryView.fk_cover_image_col_id &&
              (column.pv || galleryShowLimit < showLimit) &&
              // exclude system columns
              !column.system &&
              !isSelfLinkReverse(column))
          ) {
            show = true;
            // increment the count of columns shown in gallery view if it is not a primary value or cover image column
            if (!column.pk && column.id !== galleryView.fk_cover_image_col_id) {
              galleryShowLimit++;
            }
          } else {
            show = false;
          }
        } else if (view.type === ViewTypes.KANBAN && !copyFromView) {
          const kanbanView = await KanbanView.get(context, view.id, ncMeta);
          if (column.id === kanbanView?.fk_grp_col_id && column.pv) {
            // include grouping field if it exists
            show = true;
          } else if (
            (column.id === kanbanView.fk_cover_image_col_id && column.pv) ||
            (column.id !== kanbanView.fk_cover_image_col_id && column.pv)
          ) {
            // Show primary key and cover image if it is a primary value; otherwise, it will be redundant.
            show = true;
            kanbanShowLimit++;
          } else if (
            column.id !== kanbanView.fk_cover_image_col_id &&
            kanbanShowLimit < 3 &&
            !isSystemColumn(column) &&
            !isSelfLinkReverse(column)
          ) {
            // show at most 3 non-system columns
            show = true;
            kanbanShowLimit++;
          } else {
            // other columns will be hidden
            show = false;
          }
        } else if (view.type === ViewTypes.MAP && !copyFromView) {
          const mapView = await MapView.get(context, view.id, ncMeta);
          if (column.id === mapView?.fk_geo_data_col_id) {
            show = true;
          }
        } else if (view.type === ViewTypes.FORM && isSystemColumn(column)) {
          show = false;
        } else if (view.type === ViewTypes.CALENDAR) {
          if (!calendarRangeColumns) break;
          if (calendarRangeColumns.includes(column.id)) {
            show = true;
          }
        } else if (view.type === ViewTypes.TIMELINE) {
          if (!calendarRangeColumns) break;
          if (calendarRangeColumns.includes(column.id)) {
            show = true;
          } else if (!copyFromView && !column.pv) {
            // Fresh timeline views default to a minimal visible set:
            // display value (pv) + the configured range columns. Other
            // fields stay hidden so the windowed-fetch payload is a few
            // fields × N records, not the entire row. Users can opt
            // additional fields into the bar via the Fields menu —
            // visibility is per-view-column, fully reversible. Skipped
            // when duplicating a view so the source's column choices
            // carry over.
            show = false;
          }
        } else if (view.type === ViewTypes.GANTT) {
          // Gantt: default-show only the display value (pv) so the bar
          // gets a label and the sidebar shows row identity. Other fields
          // stay hidden — users opt them in via the Fields panel. The
          // date range columns don't need to be `show=true` here since
          // bars read dates straight from row data via ganttRange, not
          // via per-view-column visibility.
          show = !!column.pv;
        }

        if (!copyFromView && isSelfLinkReverse(column)) show = false;

        insertObjs.push({
          fk_column_id: column.id,
          order: order++,
          show,
          fk_view_id: view.id,
          base_id: view.base_id,
          source_id: view.source_id,
          ...(view.type === ViewTypes.GRID
            ? {
                aggregation,
              }
            : {}),
        });
      }
    }

    // Safe to pre-assign here (unlike the per-model inserts): `insertObjs` is
    // built internally, so no caller-supplied `id` can reach it.
    const target = VIEW_COLUMN_META_TABLE[view.type];
    const viewColumnIds: Record<string, string> = {};
    if (target) {
      const replayed = insertObjs.map((o) =>
        replayedViewColumnId(view.id, o.fk_column_id),
      );
      const newIds = await ncMeta.genNanoids(
        target,
        replayed.filter((id) => id == null).length,
      );
      let nextId = 0;
      for (const [i, insertObj] of insertObjs.entries()) {
        insertObj.id = replayed[i] ?? newIds[nextId++];
        recordViewColumnId(
          view.id,
          insertObj.fk_column_id,
          insertObj.id,
          viewColumnIds,
        );
      }
      captureViewColumnIds(viewColumnIds);
    }

    switch (view.type) {
      case ViewTypes.GRID:
        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.GRID_VIEW_COLUMNS,
          insertObjs,
        );
        break;
      case ViewTypes.GALLERY:
        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.GALLERY_VIEW_COLUMNS,
          insertObjs,
        );
        break;
      case ViewTypes.MAP:
        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.MAP_VIEW_COLUMNS,
          insertObjs,
        );
        break;
      case ViewTypes.LIST:
        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.LIST_VIEW_COLUMNS,
          insertObjs,
        );
        break;
      case ViewTypes.KANBAN:
        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.KANBAN_VIEW_COLUMNS,
          insertObjs,
        );
        break;
      case ViewTypes.FORM:
        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.FORM_VIEW_COLUMNS,
          insertObjs,
        );
        break;
      case ViewTypes.CALENDAR:
        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.CALENDAR_VIEW_COLUMNS,
          insertObjs,
        );
        break;
      case ViewTypes.TIMELINE:
        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.TIMELINE_VIEW_COLUMNS,
          insertObjs,
        );
        break;
      case ViewTypes.GANTT:
        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.GANTT_VIEW_COLUMNS,
          insertObjs,
        );
    }
  }

  static async insertMetaOnly(
    context: NcContext,
    {
      view,
      model,
      req,
    }: {
      view: Partial<View> &
        Partial<
          | FormView
          | GridView
          | GalleryView
          | KanbanView
          | MapView
          | CalendarView
          | TimelineView
          | GanttView
        > & {
          copy_from_id?: string;
          fk_grp_col_id?: string;
          calendar_range?: Partial<CalendarRange>[];
          timeline_range?: Partial<TimelineRange>[];
          dependency?: Partial<DateDependency>;
          created_by: string;
          owned_by: string;
          expanded_record_mode?: ExpandedFormModeType;
          attachment_mode_column_id?: string;
        };
      model: {
        getColumns: (ncMeta?) => Promise<Column[]>;
      };
      req: NcRequest;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const insertObj = extractProps(view, [
      'id',
      'title',
      'description',
      'type',
      'fk_model_id',
      'base_id',
      'source_id',
      'meta',
      'created_by',
      'owned_by',
      'lock_type',
      ...(isEE
        ? [
            'expanded_record_mode',
            'attachment_mode_column_id',
            'row_coloring_mode',
            'fk_view_section_id',
          ]
        : []),
    ]);

    const copyFromView =
      view.copy_from_id &&
      (await View.get(context, view.copy_from_id, false, ncMeta));
    await copyFromView?.getView();

    // A duplicate inherits the source's meta and attachment mode unless the
    // body sets them. Only within the same table: both reference its columns.
    const inheritFromSource =
      copyFromView && copyFromView.fk_model_id === view.fk_model_id;

    if (inheritFromSource && !insertObj.meta && copyFromView.meta) {
      insertObj.meta = copyFromView.meta;
    }

    if (
      isEE &&
      inheritFromSource &&
      insertObj.attachment_mode_column_id === undefined &&
      copyFromView.attachment_mode_column_id
    ) {
      insertObj.attachment_mode_column_id =
        copyFromView.attachment_mode_column_id;
    }

    if (
      isEE &&
      inheritFromSource &&
      insertObj.row_coloring_mode == null &&
      copyFromView.row_coloring_mode
    ) {
      insertObj.row_coloring_mode = copyFromView.row_coloring_mode;
    }

    if (isEE) {
      if (!insertObj?.attachment_mode_column_id) {
        insertObj.expanded_record_mode = ExpandedFormMode.FIELD;
      } else {
        insertObj.expanded_record_mode = ExpandedFormMode.ATTACHMENT;
      }
    }

    if (!insertObj.order) {
      // get order value
      insertObj.order = await ncMeta.metaGetNextOrder(MetaTable.VIEWS, {
        fk_model_id: view.fk_model_id,
      });
    }

    insertObj.show = true;

    if (!insertObj.meta) {
      insertObj.meta = {};
    }

    insertObj.meta = stringifyMetaProp(dropNonStringIcon(insertObj));

    // When duplicating a view, keep the copy inside the same section as the
    // source view. A caller-supplied value always wins — including `null`,
    // which means "create at top level, not in the source's section".
    if (isEE && copyFromView && insertObj.fk_view_section_id === undefined) {
      insertObj.fk_view_section_id = copyFromView.fk_view_section_id;
    }

    const table = await Model.getByIdOrName(
      context,
      { id: view.fk_model_id },
      ncMeta,
    );

    // get base and base id if missing
    if (!view.source_id) {
      insertObj.source_id = table.source_id;
    }

    const insertedView = await ncMeta.metaInsert2(
      context.workspace_id,
      context.base_id,
      MetaTable.VIEWS,
      insertObj,
    );

    const { id: view_id } = insertedView;

    // Map old level IDs to new level IDs for sort/filter duplication (list view)
    const levelIdMap = new Map<string, string>();
    let defaultLevelId: string | undefined;

    // insert view metadata based on view type
    switch (view.type) {
      case ViewTypes.GRID:
        await GridView.insert(
          context,
          {
            ...((copyFromView?.view as GridView) || {}),
            ...(view as GridView),
            fk_view_id: view_id,
          },
          ncMeta,
        );
        break;
      case ViewTypes.MAP:
        await MapView.insert(
          context,
          {
            ...(view as MapView),
            fk_view_id: view_id,
          },
          ncMeta,
        );
        break;
      case ViewTypes.LIST: {
        await ListView.insert(
          context,
          {
            ...(copyFromView?.view || {}),
            ...view,
            fk_view_id: view_id,
          },
          ncMeta,
        );

        if (copyFromView?.view) {
          const sourceLevels = await ListViewLevel.list(
            context,
            copyFromView.id,
            ncMeta,
          );
          for (const level of sourceLevels) {
            const newLevel = await ListViewLevel.insert(
              context,
              {
                ...extractProps(level, [
                  'level',
                  'fk_model_id',
                  'fk_link_column_id',
                  'enable_nested_records',
                  'fk_self_link_column_id',
                  'meta',
                ]),
                fk_view_id: view_id,
              },
              ncMeta,
            );
            if (level.id && newLevel?.id) {
              levelIdMap.set(level.id, newLevel.id);
            }
            if (level.fk_model_id === view.fk_model_id && newLevel?.id) {
              defaultLevelId = newLevel.id;
            }
          }
        } else {
          // Auto-create level 0 with the view's table
          const defaultLevel = await ListViewLevel.insert(
            context,
            {
              fk_view_id: view_id,
              level: 0,
              fk_model_id: view.fk_model_id,
            },
            ncMeta,
          );
          defaultLevelId = defaultLevel?.id;
        }
        break;
      }
      case ViewTypes.GALLERY:
        await GalleryView.insert(
          context,
          {
            ...(copyFromView?.view || {}),
            ...view,
            fk_view_id: view_id,
          },
          ncMeta,
        );
        break;
      case ViewTypes.FORM:
        await FormView.insert(
          context,
          {
            heading: view.title,
            ...(copyFromView?.view || {}),
            ...view,
            fk_view_id: view_id,
          },
          ncMeta,
        );
        break;
      case ViewTypes.KANBAN:
        // set grouping field
        (view as KanbanView).fk_grp_col_id = view.fk_grp_col_id;

        await KanbanView.insert(
          context,
          {
            ...(copyFromView?.view || {}),
            ...view,
            fk_view_id: view_id,
          },
          ncMeta,
        );
        break;
      case ViewTypes.CALENDAR: {
        // The CALENDAR_VIEW row must be written even with no range
        // configured. Skipping it leaves the view orphaned, and
        // CalendarView.get then resolves to undefined for a view that
        // still exists in nc_views_v2 — which export/import dereferences.
        const obj = extractProps(view, ['calendar_range']);
        const calendarRange = (obj.calendar_range ??
          []) as Partial<CalendarRange>[];
        calendarRange.forEach((range) => {
          range.fk_view_id = view_id;
        });

        if (calendarRange.length) {
          await CalendarRange.bulkInsert(context, calendarRange, ncMeta);
        }
        await CalendarView.insert(
          context,
          {
            ...(copyFromView?.view || {}),
            ...view,
            fk_view_id: view_id,
          },
          ncMeta,
        );

        break;
      }
      case ViewTypes.TIMELINE: {
        // Same orphan hazard as CALENDAR above — always write the
        // TIMELINE_VIEW row, the range is the optional part.
        const obj = extractProps(view, ['timeline_range']);
        const timelineRange = (obj.timeline_range ??
          []) as Partial<TimelineRange>[];
        timelineRange.forEach((range) => {
          range.fk_view_id = view_id;
        });

        if (timelineRange.length) {
          await TimelineRange.bulkInsert(context, timelineRange, ncMeta);
        }
        await TimelineView.insert(
          context,
          {
            ...(copyFromView?.view || {}),
            ...view,
            fk_view_id: view_id,
          },
          ncMeta,
        );

        break;
      }
      case ViewTypes.GANTT: {
        // Gantt resolves start/end/predecessor from a DateDependency rule
        // — either view-owned (fk_gantt_view_id = view.id) or the
        // table-level default (fk_gantt_view_id IS NULL). Three create
        // paths land here, only one of which lands a rule:
        //  - duplicate of an existing Gantt → clone the source's rule
        //  - fresh create with `dependency` payload → insert that rule
        //  - either with no rule data → view falls back to the table-level
        //    default until the user configures one via the dialog
        // Sitting next to the GanttView.insert call (same ncMeta, same
        // switch arm) mirrors how Calendar/Timeline insert their
        // CalendarRange / TimelineRange — keeping the view + its config
        // row in one place so the failure mode is symmetric.
        await GanttView.insert(
          context,
          {
            ...(copyFromView?.view || {}),
            ...view,
            fk_view_id: view_id,
          },
          ncMeta,
        );

        if (copyFromView?.id && copyFromView.type === ViewTypes.GANTT) {
          const sourceRule = await DateDependency.getByGanttViewId(
            context,
            copyFromView.id,
            ncMeta,
          );
          if (sourceRule) {
            await DateDependency.insert(
              context,
              {
                fk_model_id: sourceRule.fk_model_id,
                fk_gantt_view_id: view_id,
                fk_start_date_field_id: sourceRule.fk_start_date_field_id,
                fk_end_date_field_id: sourceRule.fk_end_date_field_id,
                fk_duration_field_id: sourceRule.fk_duration_field_id,
                fk_dependency_linkrow_field_id:
                  sourceRule.fk_dependency_linkrow_field_id,
                dependency_linkrow_role: sourceRule.dependency_linkrow_role,
                dependency_connection_type:
                  sourceRule.dependency_connection_type,
                dependency_buffer_type: sourceRule.dependency_buffer_type,
                dependency_buffer_days: sourceRule.dependency_buffer_days,
                include_weekends: sourceRule.include_weekends,
                is_active: sourceRule.is_active,
              },
              ncMeta,
            );
          }
        } else if (view.dependency) {
          await DateDependency.insert(
            context,
            {
              ...view.dependency,
              fk_model_id: view.fk_model_id,
              fk_gantt_view_id: view_id,
            },
            ncMeta,
          );
        }

        break;
      }
    }
    try {
      // copy from view
      if (copyFromView) {
        // generate parent audit id and add it to req object
        const eventId = await Noco.ncAudit.genNanoid(MetaTable.AUDIT);
        req.ncParentAuditId = eventId;
        Noco.appHooksService.emit(AppEvents.VIEW_DUPLICATE_START, {
          sourceView: copyFromView,
          destView: view as ViewType,
          req,
          context,
          id: eventId,
        });

        const duplicateRowColorConditions =
          await RowColorViewHelpers.withContext(
            context,
          ).getDuplicateRowColorConditions({
            views: [copyFromView],
            idMap: new Map<string, string>([[copyFromView.id, view_id]]),
          });

        const sorts = await copyFromView.getSorts(ncMeta);
        const filters = await Filter.rootFilterList(
          context,
          { viewId: copyFromView.id },
          ncMeta,
        );
        const viewColumns = await copyFromView.getColumns(ncMeta);

        const sortInsertObjs = [];
        const filterInsertObjs = [];

        for (const sort of sorts) {
          const sortProps = extractProps(sort, [
            'fk_column_id',
            'fk_level_id',
            'direction',
            'base_id',
            'source_id',
            'enabled',
          ]);
          if (sortProps.fk_level_id) {
            sortProps.fk_level_id =
              levelIdMap.get(sortProps.fk_level_id) || sortProps.fk_level_id;
          }
          sortInsertObjs.push({
            ...sortProps,
            fk_view_id: view_id,
            id: undefined,
          });

          Noco.appHooksService.emit(AppEvents.SORT_CREATE, {
            sort: {
              ...sort,
              id: undefined,
            },
            view: view as ViewType,
            column: await Column.get(context, {
              colId: sort.fk_column_id,
            }),
            req,
            context,
          });
        }

        for (const filter of filters) {
          const fn = async (filter, parentId: string = null) => {
            const generatedId = await ncMeta.genNanoid(MetaTable.FILTER_EXP);

            const filterProps = extractProps(filter, [
              'fk_level_id',
              'fk_parent_column_id',
              'fk_row_color_condition_id',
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
            ]);
            if (filterProps.fk_level_id) {
              filterProps.fk_level_id =
                levelIdMap.get(filterProps.fk_level_id) ||
                filterProps.fk_level_id;
            }
            filterInsertObjs.push({
              ...filterProps,
              fk_view_id: view_id,
              id: generatedId,
              fk_parent_id: parentId,
            });
            if (filter.is_group)
              await Promise.all(
                ((await filter.getChildren()) || []).map(async (child) => {
                  await fn(child, generatedId);
                }),
              );

            Noco.appHooksService.emit(AppEvents.FILTER_CREATE, {
              filter: { ...filter, id: undefined } as FilterType,
              column: await Column.get(context, {
                colId: filter.fk_column_id,
              }),
              view: view as ViewType,
              req,
              context,
            });
          };

          await fn(filter);
        }

        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.SORT,
          sortInsertObjs,
        );

        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.FILTER_EXP,
          duplicateRowColorConditions.filters.concat(filterInsertObjs),
          true,
        );

        await ncMeta.bulkMetaInsert(
          context.workspace_id,
          context.base_id,
          MetaTable.ROW_COLOR_CONDITIONS,
          duplicateRowColorConditions.rowColorConditions,
          true,
        );

        // populate view columns
        await View.bulkColumnInsertToViews(
          context,
          { viewColumns, copyFromView },
          insertedView,
        );
      } else {
        // populate view columns
        await View.bulkColumnInsertToViews(
          context,
          { columns: (await model.getColumns(ncMeta)) as any[] },
          insertedView,
        );
      }

      // Associate bulk-inserted list view columns with the correct level
      if (view.type === ViewTypes.LIST) {
        if (copyFromView && levelIdMap.size > 0) {
          // Remap fk_level_id from source to new level IDs
          for (const [oldLevelId, newLevelId] of levelIdMap) {
            await ncMeta.metaUpdate(
              context.workspace_id,
              context.base_id,
              MetaTable.LIST_VIEW_COLUMNS,
              { fk_level_id: newLevelId },
              { fk_view_id: view_id, fk_level_id: oldLevelId },
            );
          }
          // Columns without fk_level_id (shouldn't happen, but safety net)
          if (defaultLevelId) {
            await ncMeta.metaUpdate(
              context.workspace_id,
              context.base_id,
              MetaTable.LIST_VIEW_COLUMNS,
              { fk_level_id: defaultLevelId },
              { fk_view_id: view_id, fk_level_id: null },
            );
          }
        } else if (defaultLevelId) {
          // New view (not a copy): assign all columns to the default level
          await ncMeta.metaUpdate(
            context.workspace_id,
            context.base_id,
            MetaTable.LIST_VIEW_COLUMNS,
            { fk_level_id: defaultLevelId },
            { fk_view_id: view_id },
          );
        }
      }

      if (copyFromView) {
        Noco.appHooksService.emit(AppEvents.VIEW_DUPLICATE_COMPLETE, {
          sourceView: copyFromView,
          destView: view as ViewType,
          req,
          context,
        });
      }
      await invalidateBaseSchema(context, ncMeta).catch(() => {
        logger.error('Failed to invalidate the base schema cache');
      });

      return insertedView;
    } catch (e) {
      if (copyFromView) {
        Noco.appHooksService.emit(AppEvents.VIEW_DUPLICATE_FAIL, {
          sourceView: copyFromView,
          destView: view as ViewType,
          error: e,
          req,
          context,
        });
        if (e instanceof NcError || e instanceof NcBaseError) throw e;
        logger.error('Failed to Duplicate View', e);
        NcError.get(context).internalServerError('Failed to Duplicate View');
      }
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      logger.error('Failed to create View', e);
      NcError.get(context).internalServerError('Failed to create View');
    }
  }

  public static extractViewColumnsTableName(view: View) {
    let table;
    switch (view.type) {
      case ViewTypes.GRID:
        table = MetaTable.GRID_VIEW_COLUMNS;
        break;
      case ViewTypes.GALLERY:
        table = MetaTable.GALLERY_VIEW_COLUMNS;
        break;
      case ViewTypes.KANBAN:
        table = MetaTable.KANBAN_VIEW_COLUMNS;
        break;
      case ViewTypes.FORM:
        table = MetaTable.FORM_VIEW_COLUMNS;
        break;
      case ViewTypes.MAP:
        table = MetaTable.MAP_VIEW_COLUMNS;
        break;
      case ViewTypes.LIST:
        table = MetaTable.LIST_VIEW_COLUMNS;
        break;
      case ViewTypes.CALENDAR:
        table = MetaTable.CALENDAR_VIEW_COLUMNS;
        break;
      case ViewTypes.TIMELINE:
        table = MetaTable.TIMELINE_VIEW_COLUMNS;
        break;
      case ViewTypes.GANTT:
        table = MetaTable.GANTT_VIEW_COLUMNS;
        break;
    }
    return table;
  }

  protected static extractViewTableName(view: View) {
    let table;
    switch (view.type) {
      case ViewTypes.GRID:
        table = MetaTable.GRID_VIEW;
        break;
      case ViewTypes.GALLERY:
        table = MetaTable.GALLERY_VIEW;
        break;
      case ViewTypes.KANBAN:
        table = MetaTable.KANBAN_VIEW;
        break;
      case ViewTypes.FORM:
        table = MetaTable.FORM_VIEW;
        break;
      case ViewTypes.MAP:
        table = MetaTable.MAP_VIEW;
        break;
      case ViewTypes.LIST:
        table = MetaTable.LIST_VIEW;
        break;
      case ViewTypes.CALENDAR:
        table = MetaTable.CALENDAR_VIEW;
        break;
      case ViewTypes.TIMELINE:
        table = MetaTable.TIMELINE_VIEW;
        break;
      case ViewTypes.GANTT:
        table = MetaTable.GANTT_VIEW;
        break;
    }
    return table;
  }

  protected static extractViewColumnsTableNameScope(view: View) {
    let scope;
    switch (view.type) {
      case ViewTypes.GRID:
        scope = CacheScope.GRID_VIEW_COLUMN;
        break;
      case ViewTypes.GALLERY:
        scope = CacheScope.GALLERY_VIEW_COLUMN;
        break;
      case ViewTypes.MAP:
        scope = CacheScope.MAP_VIEW_COLUMN;
        break;
      case ViewTypes.LIST:
        scope = CacheScope.LIST_VIEW_COLUMN;
        break;
      case ViewTypes.KANBAN:
        scope = CacheScope.KANBAN_VIEW_COLUMN;
        break;
      case ViewTypes.FORM:
        scope = CacheScope.FORM_VIEW_COLUMN;
        break;
      case ViewTypes.CALENDAR:
        scope = CacheScope.CALENDAR_VIEW_COLUMN;
        break;
      case ViewTypes.TIMELINE:
        scope = CacheScope.TIMELINE_VIEW_COLUMN;
        break;
      case ViewTypes.GANTT:
        scope = CacheScope.GANTT_VIEW_COLUMN;
        break;
    }
    return scope;
  }

  private static extractViewTableNameScope(view: View) {
    let scope;
    switch (view.type) {
      case ViewTypes.GRID:
        scope = CacheScope.GRID_VIEW;
        break;
      case ViewTypes.GALLERY:
        scope = CacheScope.GALLERY_VIEW;
        break;
      case ViewTypes.MAP:
        scope = CacheScope.MAP_VIEW;
        break;
      case ViewTypes.LIST:
        scope = CacheScope.LIST_VIEW;
        break;
      case ViewTypes.KANBAN:
        scope = CacheScope.KANBAN_VIEW;
        break;
      case ViewTypes.FORM:
        scope = CacheScope.FORM_VIEW;
        break;
      case ViewTypes.CALENDAR:
        scope = CacheScope.CALENDAR_VIEW;
        break;
      case ViewTypes.TIMELINE:
        scope = CacheScope.TIMELINE_VIEW;
        break;
      case ViewTypes.GANTT:
        scope = CacheScope.GANTT_VIEW;
        break;
    }
    return scope;
  }

  async getModel(ncMeta = Noco.ncMeta): Promise<Model> {
    const context = this.context;
    return (this.model = await Model.getByIdOrName(
      context,
      { id: this.fk_model_id },
      ncMeta,
    ));
  }

  async getModelWithInfo(ncMeta = Noco.ncMeta): Promise<Model> {
    const context = this.context;
    return (this.model = await Model.getWithInfo(
      context,
      { id: this.fk_model_id },
      ncMeta,
    ));
  }

  async getView<T>(ncMeta = Noco.ncMeta): Promise<T> {
    const context = this.context;
    switch (this.type) {
      case ViewTypes.GRID:
        this.view = await GridView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.KANBAN:
        this.view = await KanbanView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.GALLERY:
        this.view = await GalleryView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.MAP:
        this.view = await MapView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.LIST:
        this.view = await ListView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.FORM:
        this.view = await FormView.getWithInfo(context, this.id, ncMeta);
        break;
      case ViewTypes.CALENDAR:
        this.view = await CalendarView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.TIMELINE:
        this.view = await TimelineView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.GANTT:
        this.view = await GanttView.get(context, this.id, ncMeta);
        break;
    }
    return <T>this.view;
  }

  async getViewWithInfo(
    ncMeta = Noco.ncMeta,
  ): Promise<FormView | GridView | KanbanView | GalleryView> {
    const context = this.context;
    switch (this.type) {
      case ViewTypes.GRID:
        this.view = await GridView.getWithInfo(context, this.id, ncMeta);
        break;
      case ViewTypes.KANBAN:
        this.view = await KanbanView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.GALLERY:
        this.view = await GalleryView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.MAP:
        this.view = await MapView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.LIST:
        this.view = await ListView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.FORM:
        this.view = await FormView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.CALENDAR:
        this.view = await CalendarView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.TIMELINE:
        this.view = await TimelineView.get(context, this.id, ncMeta);
        break;
      case ViewTypes.GANTT:
        this.view = await GanttView.get(context, this.id, ncMeta);
        break;
    }
    return this.view;
  }

  public async getFilters(ncMeta = Noco.ncMeta) {
    const context = this.context;
    return (this.filter = (await Filter.getFilterObject(
      context,
      {
        viewId: this.id,
      },
      ncMeta,
    )) as any);
  }

  public async getSorts(ncMeta = Noco.ncMeta) {
    const context = this.context;
    return (this.sorts = await Sort.list(context, { viewId: this.id }, ncMeta));
  }

  async getColumns(ncMeta = Noco.ncMeta) {
    const context = this.context;
    return (this.columns = await View.getColumns(context, this.id, ncMeta));
  }

  async delete(ncMeta = Noco.ncMeta) {
    const context = this.context;
    await View.delete(context, this.id, ncMeta);
  }

  static async updateIfColumnUsedAsExpandedMode(
    _context: NcContext,
    _columnId: string,
    _modelId: string,
    _ncMeta = Noco.ncMeta,
  ) {
    return;
  }
}

export interface ViewMetaRowColoring {
  rowColoringInfo: {
    fk_column_id: string;
    is_set_as_background: boolean;
  };
}
