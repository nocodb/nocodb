import { Readable, Writable } from 'stream';
import { Injectable } from '@nestjs/common';
import debug from 'debug';
import PQueue from 'p-queue';
import {
  getFirstNonPersonalView,
  isAllowedLmtTrackedField,
  isCreatedOrLastModifiedByCol,
  isCreatedOrLastModifiedTimeCol,
  isCrossBaseLink,
  isLinksOrLTAR,
  isMMOrMMLike,
  isSmartText,
  isSystemColumn,
  isVirtualCol,
  LongTextAiMetaProp,
  NcApiVersion,
  PermissionEntity,
  RelationTypes,
  remapDateAxisSummaryIds,
  UITypes,
  ViewTypes,
  type WidgetType,
} from 'nocodb-sdk';
import { unparse } from 'papaparse';
import ExcelJS from 'exceljs';
import { elapsedTime, initTime } from '../../helpers';
import type { LookupType, NcRequest, RollupType } from 'nocodb-sdk';
import type { BaseModelSqlv2 } from '~/db/BaseModelSqlv2';
import type { NcContext } from '~/interface/config';
import type { Column, LinkToAnotherRecordColumn } from '~/models';
import type { FileTransfer } from '~/helpers/exportImportHelpers';
import type RowColorCondition from '~/models/RowColorCondition';
import type { GetRowColorConditionsResult } from '~/helpers/rowColorViewHelpers';
import type { ExcelNumberFormat } from '~/modules/jobs/jobs/export-import/excel-number-format';
import { NcError } from '~/helpers/catchError';
import { flattenDisplayValue } from '~/helpers/flattenDisplayValue';
import { DriverClient } from '~/utils/nc-config';
import {
  escapeFormulaeInRows,
  escapeFormulaHeader,
} from '~/helpers/csvFormulaEscape';
import {
  getViewAndModelByAliasOrId,
  serializeCellValue,
} from '~/helpers/dataHelpers';
import {
  clearPrefix,
  generateBaseIdMap,
  getEntityIdentifier,
  signAttachmentsForTransfer,
  signSmartTextImagesForTransfer,
} from '~/helpers/exportImportHelpers';
import { defaultLimitConfig } from '~/helpers/extractLimitAndOffset';
import NcPluginMgrv2 from '~/helpers/NcPluginMgrv2';
import { RowColorViewHelpers } from '~/helpers/rowColorViewHelpers';
import {
  Base,
  BaseUser,
  Comment,
  Dashboard,
  Filter,
  Hook,
  LmtTrackedField,
  Model,
  Permission,
  Script,
  Source,
  View,
} from '~/models';
import CalendarRange from '~/models/CalendarRange';
import {
  buildVEvent,
  ICS_CALENDAR_FOOTER,
  ICS_NEWLINE,
  icsCalendarHeader,
} from '~/helpers/icsHelpers';
import { DatasService } from '~/services/datas.service';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { parseMetaProp } from '~/utils/modelUtils';
import { getWidgetHandler } from '~/db/widgets';
import { getCompositePkValue, getQueriedColumns } from '~/helpers/dbHelpers';
import { getFilterIdsToDrop } from '~/helpers/droppedColumnFilters';
import {
  excelColumnFormat,
  excelNumberValue,
} from '~/modules/jobs/jobs/export-import/excel-number-format';

// `{{id}}` or a `{{link}}.{{link}}.{{field}}` path
const FORMULA_REF_CHAIN = /\{\{[^{}]*?\}\}(?:\s*\.\s*\{\{[^{}]*?\}\})*/g;

@Injectable()
export class ExportService {
  protected readonly debugLog = debug('nc:jobs:import');

  constructor(protected datasService: DatasService) {}

  async getDataList(context: NcContext, param: any) {
    return this.datasService.dataList(context, param);
  }

  async serializeScripts(context: NcContext) {
    const serializedScripts = [];

    const scripts = await Script.list(context, context.base_id);

    for (const script of scripts) {
      serializedScripts.push({
        // Source id: import maps it to the copy so interface Run-script buttons follow.
        id: script.id,
        title: script.title,
        script: script.script,
        description: script.description,
        meta: script.meta,
      });
    }

    return serializedScripts;
  }

  async serializeDocuments(_context: NcContext) {
    return [];
  }

  async serializeWorkflows(_context: NcContext, _param: any, _req: NcRequest) {
    return [];
  }

  async serializeInterfaces(
    _context: NcContext,
    _param: {
      idMap: Map<string, string>;
      req: NcRequest;
      excludePermissions?: boolean;
      includeSubjectEmails?: boolean;
    },
  ) {
    return [];
  }

  async serializeDashboards(context: NcContext, param: any, req: NcRequest) {
    const { idMap } = param;
    const serializedDashboards = [];

    const dashboards = await Dashboard.list(context, context.base_id);

    for (const dashboard of dashboards) {
      idMap.set(dashboard.id, `${dashboard.base_id}::${dashboard.id}`);

      await dashboard.getWidgets(context);

      const serializedWidgets = [];

      for (const widget of dashboard.widgets) {
        const handler = await getWidgetHandler(context, {
          widget: widget as WidgetType,
          req,
        });

        const serializedWidget = await handler.serializeOrDeserializeWidget(
          context,
          widget as any,
          idMap,
        );

        const filters = await Filter.getFilterObject(context, {
          widgetId: widget.id,
        });

        const exportedFilters = [];

        if (filters?.children?.length) {
          for (const fl of filters.children) {
            const tempFl = {
              id: `${idMap.get(widget.id)}::${fl.id}`,
              fk_column_id: idMap.get(fl.fk_column_id),
              fk_parent_id: `${idMap.get(widget.id)}::${fl.fk_parent_id}`,
              is_group: fl.is_group,
              logical_op: fl.logical_op,
              comparison_op: fl.comparison_op,
              comparison_sub_op: fl.comparison_sub_op,
              value: fl.value,
            };

            if (tempFl.is_group) {
              delete tempFl.comparison_op;
              delete tempFl.comparison_sub_op;
              delete tempFl.value;
            }
            exportedFilters.push(tempFl);
          }
        }

        serializedWidgets.push({
          ...serializedWidget,
          filters: exportedFilters,
        });
      }

      serializedDashboards.push({
        id: idMap.get(dashboard.id),
        title: dashboard.title,
        description: dashboard.description,
        order: dashboard.order,
        meta: dashboard.meta,
        widgets: serializedWidgets,
      });
    }

    return serializedDashboards;
  }

  async serializeModels(
    context: NcContext,
    param: {
      modelIds: string[];
      excludeViews?: boolean;
      // views to leave out, e.g. those disabled for a shared base's role
      excludeViewIds?: string[];
      // columns left out, from `columnsDroppedWithModels`
      excludeColumnIds?: Set<string>;
      excludeHooks?: boolean;
      excludeRowColorConditions?: boolean;
      excludeData?: boolean;
      excludeComments?: boolean;
      excludePermissions?: boolean;
      /**
       * Carry the email of every user a permission is granted to. Only the
       * cross-instance migration needs it — everything else lands back on the
       * instance the ids came from — and `exportBase` writes this payload to a
       * file, so it stays off by default rather than putting emails in an
       * artifact that never carried them.
       */
      includeSubjectEmails?: boolean;
      /** Carry each comment's files; the caller signs them for the target. */
      includeCommentAttachments?: boolean;
      compatibilityMode?: boolean;
    },
  ) {
    const { modelIds } = param;

    const excludeData = param?.excludeData || false;
    const excludeViews = param?.excludeViews || false;
    const excludeHooks = param?.excludeHooks || false;
    const excludeRowColorConditions = param?.excludeRowColorConditions || false;
    const excludeComments = param?.excludeComments || excludeData;
    const excludePermissions = param?.excludePermissions || false;
    const includeSubjectEmails = param?.includeSubjectEmails || false;

    const compatibilityMode = param?.compatibilityMode || false;

    const serializedModels = [];

    // db id to structured id
    const idMap = new Map<string, string>();

    const bases: Base[] = [];
    const sources: Source[] = [];
    const modelsMap = new Map<string, Model[]>();
    // link column id → columns of its linked table, for `{Link}.{Field}` paths
    const linkedColumnsMap = new Map<string, Column[]>();

    // Permission subjects address users by id, which means nothing on another
    // instance. Email is the only handle that survives the hop, so carry it
    // alongside the id — the importer prefers the id and falls back to email.
    // Opt-in; see `includeSubjectEmails`.
    const baseUserEmails = new Map<string, Map<string, string>>();

    const getUserEmails = async (baseId: string) => {
      if (!baseUserEmails.has(baseId)) {
        const users = await BaseUser.getUsersList(context, { base_id: baseId });

        baseUserEmails.set(
          baseId,
          new Map(users.map((user) => [user.id, user.email])),
        );
      }

      return baseUserEmails.get(baseId);
    };

    for (const modelId of modelIds) {
      const model = await Model.get(context, modelId);

      if (!model) return NcError.tableNotFound(modelId);

      const fndProject = bases.find((p) => p.id === model.base_id);
      const base = fndProject || (await Base.get(context, model.base_id));

      const fndBase = sources.find((b) => b.id === model.source_id);
      const source = fndBase || (await Source.get(context, model.source_id));

      if (!fndProject) bases.push(base);
      if (!fndBase) sources.push(source);

      if (!modelsMap.has(source.id)) {
        const sourceModels = await generateBaseIdMap(context, source, idMap);
        modelsMap.set(source.id, sourceModels);
        await this.mapLinkedColumns(sourceModels, linkedColumnsMap);
      }

      await model.getColumns();

      const allColumns = model.columns;
      model.columns = this.filterOutCrossBaseColumns(model);
      // Filters/sorts on these are dropped: the copy has no such column.
      const droppedColumnIds = new Set(
        allColumns.filter((c) => !model.columns.includes(c)).map((c) => c.id),
      );

      if (param.excludeColumnIds?.size) {
        model.columns = model.columns.filter(
          (column) => !param.excludeColumnIds.has(column.id),
        );
      }

      await model.getViews();

      if (param.excludeViewIds?.length) {
        model.views = model.views.filter(
          (view) => !param.excludeViewIds.includes(view.id),
        );
      }

      // if views are excluded, filter all views except default
      const firstView = getFirstNonPersonalView(model.views, {
        includeViewType: ViewTypes.GRID,
      });

      if (excludeViews) {
        if (firstView) {
          (firstView as any).is_default = true;
        }

        model.views = firstView ? [firstView as View] : [];
      } else {
        model.views = model.views.map((view) => {
          if (view.id === firstView?.id) {
            (view as any).is_default = true;
          }
          return view;
        });
      }

      for (const column of model.columns) {
        await column.getColOptions();

        if (column.colOptions) {
          for (const [k, v] of Object.entries(column.colOptions)) {
            switch (k) {
              // per-link order columns on the junction — remap like the other
              // junction refs so duplicate/snapshot don't dangle at source ids
              case 'fk_mm_child_order_column_id':
              case 'fk_mm_parent_order_column_id':
              case 'fk_mm_child_column_id':
              case 'fk_mm_parent_column_id':
              case 'fk_mm_model_id':
              case 'fk_parent_column_id':
              case 'fk_child_column_id':
              case 'fk_related_model_id':
              case 'fk_relation_column_id':
              case 'fk_lookup_column_id':
              case 'fk_rollup_column_id':
              case 'fk_qr_value_column_id':
              case 'fk_barcode_value_column_id':
              case 'fk_model_id':
              case 'fk_display_value_column_id':
                column.colOptions[k] = idMap.get(v as string);
                break;
              // Preserve the values on export
              // We will keep these only within same workspace as integration is only available within same workspace
              case 'fk_workspace_id':
              case 'fk_integrations_id':
              case 'model':
                column.colOptions[k] = v;
                break;
              case 'output_column_ids':
                column.colOptions[k] = ((v as string)?.split(',') || [])
                  .map((id) => idMap.get(id))
                  .join(',');
                break;
              case 'fk_target_view_id':
                if (v) {
                  const view = await View.get(context, v as string);
                  idMap.set(
                    view.id,
                    `${source.base_id}::${source.id}::${getEntityIdentifier(
                      view.fk_model_id,
                    )}::${view.id}`,
                  );
                  column.colOptions[k] = idMap.get(v as string);
                }
                break;
              case 'options':
                for (const o of column.colOptions['options']) {
                  delete o.id;
                  delete o.fk_column_id;
                }
                break;
              case 'formula':
                if (column.uidt === UITypes.Button) break;

                // rewrite formula_raw with aliases, following `{Link}.{Field}` hops
                column.colOptions['formula_raw'] = column.colOptions[
                  k
                ]?.replace(FORMULA_REF_CHAIN, (chain) => {
                  let hopColumns: Column[] | undefined = model.columns;
                  return chain.replace(/\{\{(.*?)\}\}/g, (_, id) => {
                    const col = hopColumns?.find((c) => c.id === id);
                    hopColumns = col && linkedColumnsMap.get(col.id);
                    return `{${col?.title}}`;
                  });
                });

                column.colOptions[k] = column.colOptions[k]?.replace(
                  /(?<=\{\{).*?(?=\}\})/gm,
                  (match) => idMap.get(match),
                );
                break;
              case 'fk_webhook_id':
                column.colOptions[k] = idMap.get(v as string);
                break;
              case 'fk_script_id':
                column.colOptions[k] = idMap.get(v as string);
                break;
              case 'id':
              case 'created_at':
              case 'updated_at':
              case 'fk_column_id':
                delete column.colOptions[k];
                break;
            }
          }
        }

        // pg default value fix
        if (source.type === 'pg') {
          if (column.cdf) {
            const cdf = column.cdf.toString();
            // check if column.cdf has unmatched single quotes
            const matches = cdf.match(/'/g);
            if (matches && matches.length % 2 !== 0) {
              // if so remove after last single quote
              const lastQuoteIndex = cdf.lastIndexOf("'");
              column.cdf = cdf.substring(0, lastQuoteIndex);
            }
          }
        }

        // Link column filters
        if (isLinksOrLTAR(column)) {
          const colOptions = column.colOptions as LinkToAnotherRecordColumn;

          // A link column can outlive its `nc_col_relations` row: a deleted
          // link has been seen leaving its `_nc_m2m_*` junction column behind
          // with no colOptions. There is no filter to read off it, and a
          // junction carries no user-facing filter anyway — so skip instead of
          // dereferencing. Unguarded, this failed the whole export with
          // "Cannot set properties of null (setting 'filter')", taking
          // snapshots and base duplication down with it. nocohub#10842
          if (!colOptions) {
            continue;
          }

          // if cross base link skip
          if (
            colOptions.fk_related_base_id &&
            colOptions.fk_related_base_id !== colOptions.base_id
          ) {
            continue;
          }
          // skip custom link columns
          if (column?.meta?.custom) {
            continue;
          }

          colOptions.filter = (await Filter.getFilterObject(context, {
            linkColId: column.id,
          })) as any;
          if (colOptions.filter?.children?.length) {
            const export_filters = [];
            for (const fl of colOptions.filter.children) {
              const tempFl = {
                id: `${idMap.get(column.id)}::${fl.id}`,
                fk_column_id: idMap.get(fl.fk_column_id),
                fk_parent_id: `${idMap.get(column.id)}::${fl.fk_parent_id}`,
                fk_link_col_id: idMap.get(column.id),
                fk_value_col_id: fl.fk_value_col_id
                  ? idMap.get(fl.fk_value_col_id)
                  : null,
                is_group: fl.is_group,
                logical_op: fl.logical_op,
                comparison_op: fl.comparison_op,
                comparison_sub_op: fl.comparison_sub_op,
                value: fl.value,
              };
              if (tempFl.is_group) {
                delete tempFl.comparison_op;
                delete tempFl.comparison_sub_op;
                delete tempFl.value;
              }
              export_filters.push(tempFl);
            }
            colOptions.filter.children = export_filters;
          }
        }
      }

      for (const view of model.views) {
        idMap.set(view.id, `${idMap.get(model.id)}::${view.id}`);
        await view.getColumns();
        await view.getFilters();
        await view.getSorts();
        if (view.filter) {
          const export_filters = [];
          const dropFilterIds = getFilterIdsToDrop(
            view.filter.children,
            droppedColumnIds,
          );
          for (const fl of view.filter.children) {
            if (dropFilterIds.has(fl.id)) continue;
            const tempFl = {
              id: `${idMap.get(view.id)}::${fl.id}`,
              fk_parent_column_id: fl.fk_parent_column_id
                ? idMap.get(fl.fk_parent_column_id)
                : null,
              fk_column_id: idMap.get(fl.fk_column_id),
              fk_parent_id: `${idMap.get(view.id)}::${fl.fk_parent_id}`,
              is_group: fl.is_group,
              logical_op: fl.logical_op,
              comparison_op: fl.comparison_op,
              comparison_sub_op: fl.comparison_sub_op,
              value: fl.value,
              meta: fl.meta,
            };
            if (tempFl.is_group) {
              delete tempFl.comparison_op;
              delete tempFl.comparison_sub_op;
              delete tempFl.value;
            }
            export_filters.push(tempFl);
          }
          view.filter.children = export_filters;
        }

        if (view.sorts) {
          const export_sorts = [];
          for (const sr of view.sorts) {
            if (droppedColumnIds.has(sr.fk_column_id)) continue;
            const tempSr = {
              fk_column_id: idMap.get(sr.fk_column_id),
              direction: sr.direction,
              enabled: sr.enabled,
            };
            export_sorts.push(tempSr);
          }
          view.sorts = export_sorts;
        }

        if (view.view) {
          for (const [k, v] of Object.entries(view.view)) {
            switch (k) {
              case 'fk_column_id':
              case 'fk_cover_image_col_id':
              case 'fk_grp_col_id':
              case 'fk_prefix_column_id':
              case 'fk_summary_col_id':
              case 'fk_geo_data_col_id':
                view.view[k] = idMap.get(v as string);
                break;
              case 'levels':
                if (view.type === ViewTypes.LIST) {
                  view.view[k] = (v as any[]).map((level) => ({
                    level: level.level,
                    fk_model_id:
                      idMap.get(level.fk_model_id) ?? level.fk_model_id,
                    fk_link_column_id: level.fk_link_column_id
                      ? idMap.get(level.fk_link_column_id) ??
                        level.fk_link_column_id
                      : null,
                    fk_self_link_column_id: level.fk_self_link_column_id
                      ? idMap.get(level.fk_self_link_column_id) ??
                        level.fk_self_link_column_id
                      : null,
                    enable_nested_records: level.enable_nested_records,
                    wrap_headers: level.wrap_headers,
                    meta: level.meta,
                  }));
                }
                break;
              case 'meta':
                if (view.type === ViewTypes.KANBAN) {
                  const meta = parseMetaProp(view.view) as Record<string, any>;
                  for (const [k, v] of Object.entries(meta)) {
                    // keep non-array meta as it is
                    if (!Array.isArray(v)) continue;

                    const colId = idMap.get(k as string);
                    for (const op of v) {
                      op.fk_column_id = idMap.get(op.fk_column_id);
                      delete op.id;
                    }
                    meta[colId] = v;
                    delete meta[k];
                  }
                  view.view.meta = meta;
                } else if (view.type === ViewTypes.TIMELINE) {
                  // Summarize / utilization point at fields (and, for time
                  // off, another table) — carry them as external ids.
                  const meta = parseMetaProp(view.view) as Record<string, any>;
                  if (meta?.summary) {
                    const summary = remapDateAxisSummaryIds(
                      meta.summary,
                      (id) => idMap.get(id),
                    );
                    if (summary) meta.summary = summary;
                    else delete meta.summary;
                  }
                  view.view.meta = meta;
                }
                break;
              case 'calendar_range':
                if (view.type === ViewTypes.CALENDAR) {
                  const range = view.view[k] as any[];
                  view.view[k] = (range ?? []).map(
                    (r: {
                      fk_to_column_id?: string;
                      fk_from_column_id: string;
                      label?: string;
                    }) => {
                      return {
                        fk_to_column_id: idMap.get(r.fk_to_column_id),
                        fk_from_column_id: idMap.get(r.fk_from_column_id),
                        label: r.label,
                      };
                    },
                  );
                }
                break;
              case 'timeline_range':
                // Timeline range arrays are loaded onto view.view by
                // TimelineView.get. Remap column refs to external ids so the
                // importer's idMap lookup resolves to the target table's
                // columns (mirrors calendar_range above).
                if (view.type === ViewTypes.TIMELINE) {
                  const range = view.view[k] as any[];
                  view.view[k] = (range ?? []).map(
                    (r: {
                      fk_from_column_id?: string;
                      fk_to_column_id?: string;
                    }) => ({
                      fk_from_column_id: idMap.get(r.fk_from_column_id),
                      fk_to_column_id: r.fk_to_column_id
                        ? idMap.get(r.fk_to_column_id)
                        : null,
                    }),
                  );
                }
                break;
              case 'date_dependency':
                // Per-view DateDependency rule eager-loaded onto view.view by
                // GanttView.get. Remap every field id ref so the importer
                // can reconstruct the rule against the new table's columns.
                if (view.type === ViewTypes.GANTT) {
                  const dep = view.view[k] as any;
                  if (dep) {
                    view.view[k] = {
                      is_active: dep.is_active,
                      fk_start_date_field_id: dep.fk_start_date_field_id
                        ? idMap.get(dep.fk_start_date_field_id)
                        : null,
                      fk_end_date_field_id: dep.fk_end_date_field_id
                        ? idMap.get(dep.fk_end_date_field_id)
                        : null,
                      fk_duration_field_id: dep.fk_duration_field_id
                        ? idMap.get(dep.fk_duration_field_id)
                        : null,
                      fk_dependency_linkrow_field_id:
                        dep.fk_dependency_linkrow_field_id
                          ? idMap.get(dep.fk_dependency_linkrow_field_id)
                          : null,
                      dependency_linkrow_role: dep.dependency_linkrow_role,
                      dependency_connection_type:
                        dep.dependency_connection_type,
                      dependency_buffer_type: dep.dependency_buffer_type,
                      dependency_buffer_days: dep.dependency_buffer_days,
                      include_weekends: dep.include_weekends,
                    };
                  }
                }
                break;

              case 'created_at':
              case 'updated_at':
              case 'fk_view_id':
              case 'base_id':
              case 'source_id':
              case 'uuid':
                delete view.view[k];
                break;
            }
          }
        }
      }

      let serializedRowColorConditions: {
        result: GetRowColorConditionsResult;
        filters: Filter[];
        rowColorConditions: RowColorCondition[];
      } = {
        result: [],
        filters: [],
        rowColorConditions: [],
      };
      if (!excludeRowColorConditions) {
        serializedRowColorConditions = await RowColorViewHelpers.withContext(
          context,
        ).getDuplicateRowColorConditions({
          views: model.views,
          idMap,
          mapColumnId: true,
          droppedColumnIds,
        });
      }

      const serializedHooks = [];

      if (!excludeHooks) {
        const hooks = await Hook.list(context, { fk_model_id: model.id });

        for (const hook of hooks) {
          idMap.set(hook.id, `${idMap.get(hook.fk_model_id)}::${hook.id}`);

          const hookFilters = await Filter.getFilterObject(context, {
            hookId: hook.id,
          });
          const export_filters = [];
          const dropFilterIds = getFilterIdsToDrop(
            hookFilters?.children ?? [],
            droppedColumnIds,
          );

          if (hookFilters?.children?.length) {
            for (const fl of hookFilters.children) {
              if (dropFilterIds.has(fl.id)) continue;
              const tempFl = {
                id: `${idMap.get(hook.id)}::${fl.id}`,
                fk_column_id: idMap.get(fl.fk_column_id),
                fk_parent_id: `${idMap.get(hook.id)}::${fl.fk_parent_id}`,
                is_group: fl.is_group,
                logical_op: fl.logical_op,
                comparison_op: fl.comparison_op,
                comparison_sub_op: fl.comparison_sub_op,
                value: fl.value,
              };
              if (tempFl.is_group) {
                delete tempFl.comparison_op;
                delete tempFl.comparison_sub_op;
                delete tempFl.value;
              }
              export_filters.push(tempFl);
            }
          }

          serializedHooks.push({
            id: idMap.get(hook.id),
            title: hook.title,
            // Fewer filters would fire it on more rows; leave it for the user to re-enable.
            active: dropFilterIds.size ? false : hook.active,
            condition: hook.condition,
            event: hook.event,
            operation: hook.operation,
            notification: hook.notification,
            version: hook.version,
            // Not `trigger_fields`: an older target would store these ids unmapped.
            only_fields: hook.trigger_field
              ? (hook.trigger_fields ?? [])
                  .map((id) => idMap.get(id))
                  .filter(Boolean)
              : undefined,
            filters: export_filters,
          });
        }
      }

      const serializedComments = [];

      if (!excludeComments) {
        const READ_BATCH_SIZE = 100;
        const comments: Comment[] = [];
        let offset = 0;

        // eslint-disable-next-line no-constant-condition
        while (true) {
          const batchComments = await Comment.listByModel(context, model.id, {
            limit: READ_BATCH_SIZE + 1,
            offset,
          });

          comments.push(...batchComments.slice(0, READ_BATCH_SIZE));

          if (batchComments.length <= READ_BATCH_SIZE) break;
          offset += READ_BATCH_SIZE;
        }

        for (const comment of comments) {
          idMap.set(comment.id, `${idMap.get(model.id)}::${comment.id}`);

          serializedComments.push({
            id: idMap.get(comment.id),
            fk_model_id: idMap.get(comment.fk_model_id),
            row_id: comment.row_id,
            comment: comment.comment,
            ...(param.includeCommentAttachments && comment.attachments?.length
              ? { attachments: comment.attachments }
              : {}),
            parent_comment_id: comment.parent_comment_id
              ? idMap.get(comment.parent_comment_id)
              : null,
            fk_column_id: comment.fk_column_id
              ? idMap.get(comment.fk_column_id) ?? null
              : null,
            created_by: comment.created_by,
            resolved_by: comment.resolved_by,
            created_by_email: comment.created_by_email,
            resolved_by_email: comment.resolved_by_email,
          });
        }
      }

      const viewOwnerEmails = includeSubjectEmails
        ? await getUserEmails(model.base_id)
        : null;

      const serializedPermissions = [];

      if (!excludePermissions) {
        const basePermissions = await Permission.list(context, model.base_id);

        const userEmails = includeSubjectEmails
          ? await getUserEmails(model.base_id)
          : null;

        const fieldIds = model.columns.map((c) => c.id);

        const modelPermissions = basePermissions.filter(
          (p) =>
            (p.entity === PermissionEntity.TABLE && p.entity_id === model.id) ||
            (p.entity === PermissionEntity.FIELD &&
              fieldIds.includes(p.entity_id)),
        );

        for (const permission of modelPermissions) {
          idMap.set(
            permission.id,
            `${idMap.get(permission.entity_id)}::${permission.id}`,
          );

          serializedPermissions.push({
            id: idMap.get(permission.id),
            entity: permission.entity,
            entity_id: idMap.get(permission.entity_id),
            permission: permission.permission,
            enforce_for_form: permission.enforce_for_form,
            enforce_for_automation: permission.enforce_for_automation,
            granted_type: permission.granted_type,
            granted_role: permission.granted_role,
            subjects: permission.subjects?.map((subject) =>
              subject.type === 'user' && userEmails?.has(subject.id)
                ? { ...subject, email: userEmails.get(subject.id) }
                : subject,
            ),
          });
        }
      }

      // tracked-field sets of field-tracking LMT/LMB columns live in
      // junction rows — hydrate so they serialize with the column
      await LmtTrackedField.hydrateColumns(context, model.columns);

      serializedModels.push({
        model: {
          id: idMap.get(model.id),
          prefix: base.prefix,
          title: model.title,
          table_name: clearPrefix(model.table_name, base.prefix),
          description: model.description,
          meta: model.meta,
          columns: model.columns.map((column) => {
            // Exclude constraints field from export (internal field)
            const { constraints, ...columnData } = column as any;
            return {
              description: columnData.description,
              id: idMap.get(columnData.id),
              ai: columnData.ai,
              column_name: columnData.column_name,
              meta: columnData.meta,
              ...(columnData.tracked_field_ids?.length && {
                // export-format ids, like every other cross-column
                // reference — the import remaps them via getIdOrExternalId.
                // Ids whose column is no longer trackable (converted to a
                // derived type) are dropped rather than carried over: the
                // source already ignores them on read, and columnAdd would
                // reject them, failing the whole duplicate job.
                tracked_field_ids: columnData.tracked_field_ids
                  .filter((trackedId: string) => {
                    const tracked = model.columns.find(
                      (c) => c.id === trackedId,
                    );
                    return tracked && isAllowedLmtTrackedField(tracked);
                  })
                  .map((trackedId: string) => idMap.get(trackedId))
                  .filter(Boolean),
              }),
              pk: columnData.pk,
              pv: columnData.pv,
              order: columnData.order,
              rqd: columnData.rqd,
              system: columnData.system,
              uidt: columnData.uidt,
              title: columnData.title,
              un: columnData.un,
              unique: columnData.unique,
              colOptions: columnData.colOptions,
              ...(!compatibilityMode && {
                cc: columnData.cc,
                dt: columnData.dt,
                dtxp: columnData.dtxp,
                dtxs: columnData.dtxs,
                cdf: columnData.cdf,
              }),
            };
          }),
        },
        views: model.views.map((view) => ({
          description: view.description,
          id: idMap.get(view.id),
          type: view.type,
          meta: RowColorViewHelpers.withContext(context).mapMetaColumn({
            meta: view.meta,
            idMap,
          }),
          is_default: (view as any).is_default,
          order: view.order,
          title: view.title,
          show: view.show,
          show_system_fields: view.show_system_fields,
          filter: view.filter,
          sorts: view.sorts,
          lock_type: view.lock_type,
          owned_by: view.owned_by,
          // the owner's id means nothing on another instance
          ...(viewOwnerEmails && {
            owner_email: viewOwnerEmails.get(view.owned_by) ?? null,
          }),
          row_coloring_mode: view.row_coloring_mode,
          columns: view.columns.map((column) => {
            const {
              id,
              fk_view_id,
              fk_column_id,
              base_id,
              source_id,
              created_at,
              updated_at,
              uuid,
              ...rest
            } = column as any;
            return {
              fk_column_id: idMap.get(fk_column_id),
              ...rest,
            };
          }),
          view: view.view,
        })),
        rowColorConditions: {
          filters: serializedRowColorConditions.filters,
          rowColorConditions: serializedRowColorConditions.rowColorConditions,
        },
        hooks: serializedHooks,
        comments: serializedComments,
        permissions: serializedPermissions,
        idMap,
      });
    }
    return {
      serializedModels,
      idMap,
    };
  }

  async serializeUsers(context: NcContext, param: { baseId: string }) {
    const { baseId } = param;

    const base = await Base.get(context, baseId);

    if (!base) return NcError.baseNotFound(baseId);

    const users = await BaseUser.getUsersList(context, { base_id: base.id });

    const serializedUsers = users.map((user) => ({
      email: user.email,
      display_name: user.display_name,
      base_role: user.roles,
      workspace_role: (user as any).workspace_roles,
      base_team_role: (user as any).base_team_roles,
      workspace_team_role: (user as any).workspace_team_roles,
    }));

    return serializedUsers;
  }

  async streamModelDataAsCsv(
    context: NcContext,
    param: {
      dataStream: Readable;
      linkStream: Readable;
      baseId: string;
      modelId: string;
      viewId?: string;
      handledMmList?: string[];
      /**
       * Column projection for the export, in the caller's own order. This is
       * a SERVER-COMPOSED list — it must never be forwarded straight from a
       * request payload, since it bypasses the ref view's column visibility.
       * Current callers both derive it internally:
       *  - `DuplicateProcessor` — columns of the model being duplicated.
       *  - `InterfaceDataExportProcessor` — `scope.exportColumnIds`, resolved
       *    by `InterfaceDatasService.tableDataExport` from the stored viz
       *    config (`viz.visible_field_ids`) after grant/env resolution; the
       *    client only supplies `pageId`/`vizId`/`env`.
       * Ids are additionally intersected with `model.columns` below, so an
       * id from another model resolves to nothing rather than leaking.
       */
      _fieldIds?: string[];
      ncSiteUrl?: string;
      // how files reach another instance; unset keeps the stored value verbatim
      fileTransfer?: FileTransfer;
      delimiter?: string;
      excludeUsers?: boolean;
      includeCrossBaseColumns?: boolean;
      /**
       * Junctions to stream even though the link is cross-base. Empty by
       * default — such rows reference a table outside the export. Consolidation
       * passes the junctions whose endpoints both landed in its target.
       */
      crossBaseLinkMmModelIds?: string[];
      filterArrJson?: any;
      where?: string;
      sortArrJson?: any;
      locale?: string;
      customConditions?: Filter[];
      // MCP's exportCsv asks for stored numerics; every other caller rounds.
      rawNumeric?: boolean;
      // awaited before each page so a slow reader holds the producer back
      waitForReader?: () => Promise<void>;
      // Also export system CreatedTime/LastModifiedTime (snapshots, migrate).
      includeSystemTimestamps?: boolean;
      // Also export system CreatedBy/LastModifiedBy, as emails (migrate only).
      includeSystemUsers?: boolean;
    },
  ) {
    context = { ...context, cache: true };

    const { dataStream, linkStream, handledMmList } = param;

    const dataExportMode = !linkStream;

    const { model, view } = await getViewAndModelByAliasOrId(context, {
      baseName: param.baseId,
      tableName: param.modelId,
      viewName: param.viewId,
    });

    const source = await Source.get(context, model.source_id);
    const jsonParsedOnRead = [
      DriverClient.PG,
      DriverClient.MYSQL,
      DriverClient.MYSQL_LEGACY,
    ].includes(source.type);

    await model.getColumns();

    if (!param.includeCrossBaseColumns) {
      model.columns = this.filterOutCrossBaseColumns(model, {
        keepLinks: true,
      });
    } else {
      model.columns = [...model.columns];
    }

    const btMap = new Map<string, string>();

    if (!dataExportMode) {
      for (const column of model.columns.filter(
        (col) =>
          col.uidt === UITypes.LinkToAnotherRecord &&
          (col.colOptions?.type === RelationTypes.BELONGS_TO ||
            (col.colOptions?.type === RelationTypes.ONE_TO_ONE &&
              col.meta?.bt)),
      )) {
        await column.getColOptions();
        const fkCol = model.columns.find(
          (c) => c.id === column.colOptions?.fk_child_column_id,
        );
        if (fkCol) {
          // replace bt column with fk column if it is in _fieldIds
          if (param._fieldIds && param._fieldIds.includes(column.id)) {
            param._fieldIds.push(fkCol.id);
            const btIndex = param._fieldIds.indexOf(column.id);
            param._fieldIds.splice(btIndex, 1);
          }

          btMap.set(
            fkCol.id,
            `${column.base_id}::${column.source_id}::${column.fk_model_id}::${column.id}`,
          );
        }
      }
    }

    // An import stream reads stored values only: virtual fields are rebuilt on
    // the other side, and link rows travel on the link stream.
    let fields = param._fieldIds
      ? model.columns
          .filter((c) => param._fieldIds?.includes(c.id))
          .filter(
            (c) => dataExportMode || (!isLinksOrLTAR(c) && !isVirtualCol(c)),
          )
          .map((c) => c.title)
      : model.columns
          .filter((c) => !isLinksOrLTAR(c) && !isVirtualCol(c))
          .map((c) => c.title);

    if (param.includeSystemTimestamps && !param._fieldIds && !dataExportMode) {
      fields.push(
        ...model.columns
          .filter((c) => c.system && isCreatedOrLastModifiedTimeCol(c))
          .map((c) => c.title),
      );
    }

    const refView =
      view ?? (await View.getFirstCollaborativeView(context, model.id));

    if (!refView) {
      this.debugLog(
        `no collaborative view found for model ${model.id} — skipping data export`,
      );
      dataStream.push(null);
      linkStream?.push(null);
      return;
    }

    const viewCols = await refView.getColumns();
    if (dataExportMode) {
      if (param._fieldIds?.length) {
        // Caller-curated export columns (interface-page exports) — keep the
        // caller's order instead of the ref view's column visibility/order.
        fields = param._fieldIds
          .map((id) => model.columns.find((c) => c.id === id)?.title)
          .filter(Boolean);
      } else {
        const hideSystemFields = refView.show_system_fields
          ? // at minimum filter mm fields used in Links field
            model.columns
              .filter(
                (c) =>
                  isSystemColumn(c) &&
                  c.uidt === UITypes.LinkToAnotherRecord &&
                  c.colOptions?.fk_related_model_id !== model.id,
              )
              .map((c) => c.id)
          : model.columns.filter((c) => isSystemColumn(c)).map((c) => c.id);

        fields = viewCols
          .sort((a, b) => a.order - b.order)
          .filter((c) => c.show && !hideSystemFields.includes(c.fk_column_id))
          .map(
            (vc) => model.columns.find((c) => c.id === vc.fk_column_id)?.title,
          )
          // to filter out undefined values(cross base link)
          .filter(Boolean);
      }
    }

    const crossBaseMmAllowList = new Set(param.crossBaseLinkMmModelIds ?? []);
    const isExportableMm = (col: Column) =>
      isMMOrMMLike(col) &&
      (!isCrossBaseLink(col) ||
        crossBaseMmAllowList.has(col.colOptions?.fk_mm_model_id));

    const mmColumns = param._fieldIds
      ? model.columns
          .filter((c) => param._fieldIds?.includes(c.id))
          .filter(isExportableMm)
      : model.columns.filter(isExportableMm);

    const hasLink = !dataExportMode && mmColumns.length > 0;

    dataStream.setEncoding('utf8');

    const formatData = async (data: any) => {
      // A page's files are sent side by side, after its rows are laid out.
      const files: (() => Promise<void>)[] = [];
      const transfer = (row: any, colId: string, run: () => Promise<any>) => {
        row[colId] = null;
        files.push(async () => {
          try {
            row[colId] = await run();
          } catch (e) {
            this.debugLog(e);
          }
        });
      };

      for (const row of data) {
        for (const [k, v] of Object.entries(row)) {
          const col = model.columns.find((c) => c.title === k);
          if (col) {
            const colId = `${col.base_id}::${col.source_id}::${col.fk_model_id}::${col.id}`;
            let skip = false;
            switch (col.uidt) {
              case UITypes.ForeignKey:
                {
                  if (btMap.has(col.id)) {
                    row[btMap.get(col.id)] = v;
                    delete row[k];
                  }
                }
                break;
              case UITypes.Attachment:
                if (param.fileTransfer) {
                  if (!v) {
                    row[colId] = null;
                    break;
                  }
                  transfer(row, colId, async () => {
                    const items = typeof v === 'string' ? JSON.parse(v) : v;
                    return JSON.stringify(
                      Array.isArray(items) && items.length
                        ? await signAttachmentsForTransfer(
                            context,
                            items,
                            param.fileTransfer,
                          )
                        : items,
                    );
                  });
                  break;
                }
                // Default (same-domain / migrate): keep the stored value verbatim.
                try {
                  if (typeof v === 'string') {
                    try {
                      JSON.parse(v);
                      // use v if valid JSON
                      row[colId] = v;
                    } catch (ex) {
                      row[colId] = null;
                    }
                  } else {
                    row[colId] = JSON.stringify(v);
                  }
                } catch (e) {
                  row[colId] = v;
                }
                break;
              case UITypes.LongText:
                if (col.meta?.[LongTextAiMetaProp] && v) {
                  try {
                    row[colId] = JSON.stringify(v);
                  } catch (e) {
                    row[colId] = v;
                  }
                } else if (v && param.fileTransfer && isSmartText(col)) {
                  transfer(row, colId, () =>
                    signSmartTextImagesForTransfer(
                      context,
                      v as string,
                      param.fileTransfer,
                    ),
                  );
                } else {
                  row[colId] = v;
                }
                break;
              case UITypes.User:
              case UITypes.CreatedBy:
              case UITypes.LastModifiedBy:
                // skip populating if excludeUsers is true
                if (param.excludeUsers === true) {
                  row[colId] = null;
                  break;
                }

                if (v) {
                  const userEmails = [];
                  const userRecord = Array.isArray(v) ? v : [v];
                  for (const user of userRecord) {
                    // non-members come back without an email; keep the id
                    userEmails.push(user?.email ?? user?.id);
                  }
                  row[colId] = userEmails.join(',');
                } else {
                  row[colId] = v;
                }
                break;
              case UITypes.Formula:
              case UITypes.Lookup:
              case UITypes.Button:
              case UITypes.Rollup:
              case UITypes.Barcode:
              case UITypes.QrCode:
                // skip these types
                skip = true;
                break;
              case UITypes.JSON:
                // JSON.stringify(null) is the text "null", which imports as a JSON null, not SQL NULL
                if (v === null || v === undefined) {
                  row[colId] = null;
                  break;
                }
                // pg/mysql drivers parse JSON on read; the others hand back the stored JSON text
                if (typeof v === 'string' && !jsonParsedOnRead) {
                  row[colId] = v;
                  break;
                }
                try {
                  row[colId] = JSON.stringify(v);
                } catch (e) {
                  // avoid exporting invalid JSON
                  row[colId] = null;
                }
                break;
              default:
                row[colId] = v;
                break;
            }
            delete row[k];

            if (!skip) {
              // if the value is explicitly empty string preserve it
              if (v === '') {
                row[colId] = '__nc_empty_string__';
              }
            }
          }
        }
      }
      if (files.length) {
        await new PQueue({ concurrency: 8 }).addAll(files);
      }
      return { data };
    };

    const fieldIdOrder = param._fieldIds?.length
      ? new Map(param._fieldIds.map((id, index) => [id, index]))
      : null;

    const formatAndSerialize = (data: any) =>
      this.serializeAndOrderRows(data, {
        columns: model.columns,
        serialize: (value, column) =>
          serializeCellValue(context, {
            value,
            column,
            siteUrl: param.ncSiteUrl,
            locale: param.locale,
            rawNumeric: param.rawNumeric,
          }),
        viewOrder: (col) =>
          fieldIdOrder
            ? fieldIdOrder.get(col.id)
            : viewCols.find((vCol) => vCol.fk_column_id === col.id)?.order,
      });

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
    });

    const addToRows =
      param.includeSystemUsers && !param._fieldIds && !dataExportMode
        ? await this.systemUserReader(context, baseModel, model)
        : undefined;

    const limit = 200;
    const offset = 0;

    try {
      await this.recursiveRead(
        context,
        dataExportMode ? formatAndSerialize : formatData,
        baseModel,
        dataStream,
        model,
        view,
        offset,
        limit,
        fields,
        true,
        param.delimiter,
        dataExportMode,
        {
          filterArrJson: param.filterArrJson,
          where: param.where,
          sortArrJson: param.sortArrJson,
          customConditions: param.customConditions,
          waitForReader: param.waitForReader,
          addToRows,
        },
      );
    } catch (e) {
      this.debugLog(e);
      throw e;
    }

    if (hasLink) {
      linkStream.setEncoding('utf8');

      let streamedHeaders = false;

      for (const mm of mmColumns) {
        if (handledMmList.includes(mm.colOptions?.fk_mm_model_id)) continue;

        // A cross-base junction lives in whichever base owns it, not
        // necessarily the one holding the link column being read.
        const mmColOptions = mm.colOptions as LinkToAnotherRecordColumn;
        const mmContext =
          mmColOptions.fk_mm_base_id &&
          mmColOptions.fk_mm_base_id !== context.base_id
            ? mmColOptions.getRelContext().mmContext
            : context;

        const mmModel = await Model.get(
          mmContext,
          mm.colOptions?.fk_mm_model_id,
        );

        await mmModel.getColumns();

        mmModel.columns = this.filterOutCrossBaseColumns(mmModel);

        const childColumn = mmModel.columns.find(
          (col) => col.id === mm.colOptions?.fk_mm_child_column_id,
        );

        const parentColumn = mmModel.columns.find(
          (col) => col.id === mm.colOptions?.fk_mm_parent_column_id,
        );

        const childColumnTitle = childColumn.title;
        const parentColumnTitle = parentColumn.title;

        // One CSV header serves every junction of the model: rows keep one shape.
        const mmFields = [childColumnTitle, parentColumnTitle];

        const mmFormatData = (data: any) => {
          return {
            data: data.map((d) => ({
              column: mm.id,
              child: d[childColumnTitle],
              parent: d[parentColumnTitle],
            })),
          };
        };

        const mmLimit = 200;
        const mmOffset = 0;

        const mmBase =
          mmModel.source_id === source.id
            ? source
            : await Source.get(mmContext, mmModel.source_id);

        const mmBaseModel = await Model.getBaseModelSQL(mmContext, {
          id: mmModel.id,
          dbDriver: await NcConnectionMgrv2.get(mmBase),
        });

        try {
          const wrote = await this.recursiveLinkRead(
            mmContext,
            mmFormatData,
            mmBaseModel,
            linkStream,
            mmModel,
            undefined,
            mmOffset,
            mmLimit,
            mmFields,
            !streamedHeaders,
            param.waitForReader,
          );

          // avoid writing headers for same model multiple times
          if (wrote) streamedHeaders = true;
        } catch (e) {
          this.debugLog(e);
          throw e;
        }

        handledMmList.push(mm.colOptions?.fk_mm_model_id);
      }

      linkStream.push(null);
    } else {
      if (linkStream) linkStream.push(null);
    }
  }

  async streamModelDataAsJson(
    context: NcContext,
    param: {
      dataStream: Readable;
      baseId: string;
      modelId: string;
      viewId?: string;
      handledMmList?: string[];
      _fieldIds?: string[];
      ncSiteUrl?: string;
      excludeUsers?: boolean;
      includeCrossBaseColumns?: boolean;
      filterArrJson?: any;
      where?: string;
      sortArrJson?: any;
      locale?: string;
    },
  ) {
    context = { ...context, cache: true };

    const { dataStream } = param;

    const { model, view } = await getViewAndModelByAliasOrId(context, {
      baseName: param.baseId,
      tableName: param.modelId,
      viewName: param.viewId,
    });

    const source = await Source.get(context, model.source_id);

    await model.getColumns();

    if (!param.includeCrossBaseColumns) {
      model.columns = this.filterOutCrossBaseColumns(model);
    } else {
      model.columns = [...model.columns];
    }

    let fields = param._fieldIds
      ? model.columns
          .filter((c) => param._fieldIds?.includes(c.id))
          .map((c) => c.title)
      : model.columns
          .filter((c) => !isLinksOrLTAR(c) && !isVirtualCol(c))
          .map((c) => c.title);

    const refView =
      view ?? (await View.getFirstCollaborativeView(context, model.id));

    const viewCols = await refView.getColumns();

    const hideSystemFields = view.show_system_fields
      ? // at minimum filter mm fields used in Links field
        model.columns
          .filter(
            (c) =>
              isSystemColumn(c) &&
              c.uidt === UITypes.LinkToAnotherRecord &&
              c.colOptions?.fk_related_model_id !== model.id,
          )
          .map((c) => c.id)
      : model.columns.filter((c) => isSystemColumn(c)).map((c) => c.id);

    fields = viewCols
      .sort((a, b) => a.order - b.order)
      .filter((c) => c.show && !hideSystemFields.includes(c.fk_column_id))
      .map((vc) => model.columns.find((c) => c.id === vc.fk_column_id)?.title)
      // to filter out undefined values(cross base link)
      .filter(Boolean);

    dataStream.setEncoding('utf8');

    const formatAndSerializeForJson = (data: any) =>
      this.serializeAndOrderRows(data, {
        columns: model.columns,
        serialize: (value, column) =>
          serializeCellValue(context, {
            value,
            column,
            siteUrl: param.ncSiteUrl,
            locale: param.locale,
          }),
        viewOrder: (col) =>
          viewCols.find((vCol) => vCol.fk_column_id === col.id)?.order,
      });

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
    });

    const limit = 200;
    const offset = 0;

    try {
      await this.recursiveReadForJson(
        context,
        formatAndSerializeForJson,
        baseModel,
        dataStream,
        model,
        view,
        offset,
        limit,
        fields,
        true,
        {
          filterArrJson: param.filterArrJson,
          where: param.where,
          sortArrJson: param.sortArrJson,
        },
      );
    } catch (e) {
      this.debugLog(e);
      throw e;
    }
  }

  async streamModelDataAsIcs(
    context: NcContext,
    param: {
      dataStream: Readable;
      baseId: string;
      modelId: string;
      viewId?: string;
      ncSiteUrl?: string;
      filterArrJson?: any;
      where?: string;
      sortArrJson?: any;
      locale?: string;
      restrictToViewVisibleColumns?: boolean;
    },
  ) {
    context = { ...context, cache: true };

    const { dataStream } = param;

    const { model, view } = await getViewAndModelByAliasOrId(context, {
      baseName: param.baseId,
      tableName: param.modelId,
      viewName: param.viewId,
    });

    if (!view || view.type !== ViewTypes.CALENDAR) {
      NcError.get(context).badRequest(
        'ICS export is only supported for calendar views',
      );
    }

    const calendarRange = await CalendarRange.read(context, view.id);

    const range = calendarRange?.ranges?.[0];

    if (!range?.fk_from_column_id) {
      NcError.get(context).badRequest(
        'Calendar view has no date field configured for export',
      );
    }

    const source = await Source.get(context, model.source_id);

    await model.getColumns();

    model.columns = this.filterOutCrossBaseColumns(model);

    const fromColumn = model.columns.find(
      (c) => c.id === range.fk_from_column_id,
    );
    // fk_to_column_id is an EE-only field on the calendar range
    const toColumnId = (range as { fk_to_column_id?: string }).fk_to_column_id;
    const toColumn = toColumnId
      ? model.columns.find((c) => c.id === toColumnId)
      : undefined;

    if (!fromColumn) {
      NcError.get(context).badRequest(
        'Calendar view date field is no longer available',
      );
    }

    const dateOnlyTypes: string[] = [UITypes.Date];
    const fromIsDateOnly = dateOnlyTypes.includes(fromColumn.uidt);

    let displayColumn =
      model.columns.find((c) => c.pv) ?? model.columns.find((c) => c.pk);

    // Anonymous (public) export path only: narrow the description to the columns
    // the shared view actually shows, so a view-hidden column's values can't be
    // read out of the ICS feed. Stays null for authenticated exports.
    let visibleColumnIds: Set<string> | null = null;
    if (param.restrictToViewVisibleColumns) {
      const viewColumns = await View.getColumns(context, view.id);
      visibleColumnIds = new Set(
        viewColumns.filter((vc) => vc.show).map((vc) => vc.fk_column_id),
      );
      // The shared calendar shows no title for a hidden display value.
      if (displayColumn && !visibleColumnIds.has(displayColumn.id)) {
        displayColumn = undefined;
      }
    }

    // Non-system, non-virtual data columns (in field order) used to build the
    // event description so the exported event keeps the row's context. The
    // range fields and the display value are excluded — they map to dedicated
    // ICS properties. Calendar views usually hide every non-date field, so for
    // authenticated exports the description is built from the model columns
    // (fetched via getHiddenColumns) rather than the view's visible ones; the
    // public path above narrows it back down.
    const descriptionColumns = model.columns.filter(
      (c) =>
        !isSystemColumn(c) &&
        !isLinksOrLTAR(c) &&
        !isVirtualCol(c) &&
        c.id !== fromColumn.id &&
        (!toColumn || c.id !== toColumn.id) &&
        (!displayColumn || c.id !== displayColumn.id) &&
        (!visibleColumnIds || visibleColumnIds.has(c.id)),
    );

    dataStream.setEncoding('utf8');

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view.id,
      dbDriver: await NcConnectionMgrv2.get(source),
    });

    const dtstamp = new Date().toISOString();

    const serializeForDescription = async (value: any, column: Column) => {
      return serializeCellValue(context, {
        value,
        column,
        siteUrl: param.ncSiteUrl,
        locale: param.locale,
      });
    };

    dataStream.push(icsCalendarHeader(`${model.title} (${view.title})`));

    const limit = 200;
    let offset = 0;

    try {
      for (;;) {
        const result = await this.datasService.dataList(context, {
          model,
          view,
          query: {
            limit,
            offset,
            excludeCount: true,
            filterArrJson: param.filterArrJson,
            where: param.where,
            sortArrJson: param.sortArrJson,
          },
          baseModel,
          // Calendar views hide all non-date fields; include them so the event
          // title and details are exported, while still honouring view filters.
          getHiddenColumns: true,
          ignoreViewFilterAndSort: false,
          limitOverride: limit,
          skipSortBasedOnOrderCol: true,
        });

        for (let i = 0; i < result.list.length; i++) {
          const row = result.list[i];
          const startValue = row[fromColumn.title];

          // Skip records without a start date — they can't be a calendar event.
          if (
            startValue === null ||
            startValue === undefined ||
            startValue === ''
          ) {
            continue;
          }

          // a link display value is a nested record: use its leaf text
          const summary = !displayColumn
            ? undefined
            : isLinksOrLTAR(displayColumn)
            ? (await flattenDisplayValue(row, displayColumn)) ?? undefined
            : await serializeForDescription(
                row[displayColumn.title],
                displayColumn,
              );

          const descriptionParts: string[] = [];
          for (const col of descriptionColumns) {
            const serialized = await serializeForDescription(
              row[col.title],
              col,
            );
            if (
              serialized !== null &&
              serialized !== undefined &&
              serialized !== ''
            ) {
              descriptionParts.push(`${col.title}: ${serialized}`);
            }
          }

          // RFC 5545 requires UID to be globally unique. Use the primary key
          // (all columns of a composite one) when present (guarding against an
          // empty value, which `&&`/`??` would otherwise let through), else
          // fall back to the page offset + row index.
          const pkValue = getCompositePkValue(model.primaryKeys, row);
          const hasRealPk =
            pkValue !== null && pkValue !== undefined && pkValue !== '';
          const recordId = hasRealPk ? pkValue : `${offset}-${i}`;

          // Deep link back to the record, mirroring the dashboard's
          // copy-record-URL route: {site}/{workspace}/{base}/{table}/{view}?rowId.
          // Only emitted when we have a site URL and a real primary key (the
          // fallback id wouldn't resolve to a record).
          const recordUrl =
            param.ncSiteUrl && hasRealPk
              ? `${param.ncSiteUrl}/${context.workspace_id}/${model.base_id}/${
                  model.id
                }/${view.id}?rowId=${encodeURIComponent(String(pkValue))}`
              : undefined;

          const vEvent = buildVEvent({
            uid: `${recordId}@${view.id}.nocodb`,
            dtstamp,
            summary,
            description: descriptionParts.join('\n') || undefined,
            start: startValue,
            end: toColumn ? row[toColumn.title] : undefined,
            startIsDateOnly: fromIsDateOnly,
            url: recordUrl,
          });

          if (vEvent) {
            dataStream.push(vEvent + ICS_NEWLINE);
          }
        }

        if (result.list.length < limit) {
          break;
        }

        offset += limit;
      }

      dataStream.push(ICS_CALENDAR_FOOTER);
      dataStream.push(null);
    } catch (e) {
      this.debugLog(e);
      dataStream.push(null);
      throw e;
    }
  }

  async streamModelDataAsExcel(
    context: NcContext,
    param: {
      dataStream: Readable;
      baseId: string;
      modelId: string;
      viewId?: string;
      ncSiteUrl?: string;
      includeCrossBaseColumns?: boolean;
      filterArrJson?: any;
      where?: string;
      sortArrJson?: any;
      locale?: string;
      // Stop after this many data rows. Unset exports the whole view.
      maxRows?: number;
    },
  ): Promise<{ rows: number; truncated: boolean }> {
    context = { ...context, cache: true };

    const { dataStream } = param;

    const { model, view } = await getViewAndModelByAliasOrId(context, {
      baseName: param.baseId,
      tableName: param.modelId,
      viewName: param.viewId,
    });

    const source = await Source.get(context, model.source_id);

    await model.getColumns();

    if (!param.includeCrossBaseColumns) {
      model.columns = this.filterOutCrossBaseColumns(model);
    } else {
      model.columns = [...model.columns];
    }

    const refView =
      view ?? (await View.getFirstCollaborativeView(context, model.id));

    const viewCols = await refView.getColumns();

    const hideSystemFields = view.show_system_fields
      ? model.columns
          .filter(
            (c) =>
              isSystemColumn(c) &&
              c.uidt === UITypes.LinkToAnotherRecord &&
              c.colOptions?.fk_related_model_id !== model.id,
          )
          .map((c) => c.id)
      : model.columns.filter((c) => isSystemColumn(c)).map((c) => c.id);

    const fields = viewCols
      .sort((a, b) => a.order - b.order)
      .filter((c) => c.show && !hideSystemFields.includes(c.fk_column_id))
      .map((vc) => model.columns.find((c) => c.id === vc.fk_column_id)?.title)
      .filter(Boolean);

    // Resolved once, before any row is serialized. Only these columns get the
    // stored value (rawNumeric) and a numeric cell; everything else, a
    // multi-record lookup included, keeps its formatted text.
    const numericFormats = new Map<string, ExcelNumberFormat>();
    for (const col of model.columns) {
      if (!fields.includes(col.title)) continue;

      const format = await excelColumnFormat(col);
      if (format) numericFormats.set(col.title, format);
    }

    const formatAndSerialize = (data: any) =>
      this.serializeAndOrderRows(data, {
        columns: model.columns,
        serialize: (value, column) =>
          serializeCellValue(context, {
            value,
            column,
            siteUrl: param.ncSiteUrl,
            locale: param.locale,
            rawNumeric: numericFormats.has(column.title),
          }),
        viewOrder: (col) =>
          viewCols.find((vCol) => vCol.fk_column_id === col.id)?.order,
      });

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
    });

    const limit = 200;

    // Streamed, not accumulated. The previous implementation collected every
    // row into one `allRows` array, then built a worksheet and serialised a
    // Buffer from it — three copies of the dataset alive at once and all
    // reachable, which is what exhausted the JS heap (~2.5 KB per row at 20
    // columns, so a few hundred thousand rows is enough). Peak memory here is
    // one page.
    //
    // SheetJS cannot do this: 0.20.3 streams only to_json/to_html/to_csv/
    // to_xlml, never xlsx. ExcelJS (already a dependency, already used for
    // streaming Excel *import*) writes rows out as they are committed.
    //
    // Formula-injection note: the CSV path escapes leading =/+/-/@, this one
    // deliberately does not — verified that ExcelJS types these text values as
    // strings, exactly like the `json_to_sheet` behaviour that made
    // GHSA-4hcr-28g4-m9pm N/A here. Escaping would only corrupt values like
    // "-", "+1-555-…" and "@handle".
    const sink = new Writable({
      // `dataStream` is a Readable the caller is already draining
      // (`fileCreateByStream` is attached before this runs, and the export
      // processor skips `setEncoding` for excel so the binary survives).
      // Backpressure is not plumbed back through it: if the uploader lags, the
      // Readable buffers. That bound is the *compressed workbook*, not the
      // dataset, so it is orders of magnitude below what this replaces.
      write(chunk, _enc, cb) {
        dataStream.push(chunk);
        cb();
      },
      final(cb) {
        dataStream.push(null);
        cb();
      },
    });

    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: sink,
      // A shared-string table retains every distinct cell value for the whole
      // write — the same unbounded growth this change removes.
      useSharedStrings: false,
      // Needed to carry per-column number formats. Bounded, unlike the string
      // table: the styles index dedupes by format code, so it grows with the
      // number of distinct formats (i.e. columns), not with row count.
      useStyles: true,
    });
    const worksheet = workbook.addWorksheet('Data');

    let rows = 0;
    let truncated = false;

    try {
      let headers: string[] | null = null;
      let offset = 0;

      const readPage = (pageOffset: number, pageLimit: number) =>
        this.datasService.dataList(context, {
          model,
          view,
          query: {
            limit: pageLimit,
            offset: pageOffset,
            excludeCount: true,
            fields,
            nested: this.buildNestedLinkLimitQuery(model),
            filterArrJson: param.filterArrJson,
            where: param.where,
            sortArrJson: param.sortArrJson,
          },
          baseModel,
          ignoreViewFilterAndSort: false,
          limitOverride: pageLimit,
          skipSortBasedOnOrderCol: true,
        });

      for (;;) {
        const pageLimit = param.maxRows
          ? Math.min(limit, param.maxRows - rows)
          : limit;

        const result = await readPage(offset, pageLimit);

        const { data } = await formatAndSerialize(result.list);

        if (!headers) {
          // First batch fixes the column order, as `json_to_sheet({ header })`
          // did; an empty export still gets the view's fields as a header row.
          headers = data.length ? Object.keys(data[0]) : fields;

          // Must happen before the first row exists: a column style only reaches
          // cells built after it is set, and committed rows are already gone.
          headers.forEach((title, index) => {
            const format = numericFormats.get(title);

            if (!format) return;

            const column = worksheet.getColumn(index + 1);
            column.numFmt = format.numFmt;
            column.width = format.width;
          });

          worksheet.addRow(headers).commit();
        }

        for (const row of data) {
          worksheet
            .addRow(
              headers.map((h) =>
                numericFormats.has(h) ? excelNumberValue(row[h]) : row[h],
              ),
            )
            .commit();
        }

        rows += data.length;

        if (result.list.length < pageLimit) break;

        offset += pageLimit;

        if (param.maxRows && rows >= param.maxRows) {
          truncated = (await readPage(offset, 1)).list.length > 0;
          break;
        }
      }

      await worksheet.commit();
      await workbook.commit();
    } catch (e) {
      this.debugLog(e);
      throw e;
    }

    return { rows, truncated };
  }

  async recursiveReadForJson(
    context: NcContext,
    formatter: (data: any) => Promise<{ data: any }>,
    baseModel: BaseModelSqlv2,
    stream: Readable,
    model: Model,
    view: View,
    offset: number,
    limit: number,
    fields: string[],
    isFirst = false,
    param?: {
      filterArrJson: any;
      where?: string;
      sortArrJson: any;
    },
  ): Promise<void> {
    const result = await this.datasService.dataList(context, {
      model,
      view,
      query: {
        limit,
        offset,
        excludeCount: true,
        fields,
        nested: this.buildNestedLinkLimitQuery(model),
        filterArrJson: param?.filterArrJson,
        where: param?.where,
        sortArrJson: param?.sortArrJson,
      },
      baseModel,
      ignoreViewFilterAndSort: false,
      limitOverride: limit,
      skipSortBasedOnOrderCol: true,
    });

    if (result.list.length === 0 && offset === 0) {
      // Empty result, just return empty array
      stream.push('[]');
      stream.push(null);
      return;
    }

    const { data } = await formatter(result.list);

    if (isFirst) {
      // Start JSON array
      stream.push('[\n');
    }

    if (data.length > 0) {
      // Add comma if not the first batch
      if (offset > 0) {
        stream.push(',\n');
      }

      // Write JSON objects
      const jsonRows = data.map((row) => JSON.stringify(row)).join(',\n');
      stream.push(jsonRows);
    }

    if (result.list.length < limit) {
      // Close JSON array
      stream.push('\n]');
      stream.push(null);
    } else {
      await this.recursiveReadForJson(
        context,
        formatter,
        baseModel,
        stream,
        model,
        view,
        offset + limit,
        limit,
        fields,
        false,
        param,
      );
    }
  }

  private async mapLinkedColumns(
    models: Model[],
    linkedColumnsMap: Map<string, Column[]>,
  ) {
    const columnsByModel = new Map(models.map((m) => [m.id, m.columns]));
    for (const md of models) {
      for (const column of md.columns) {
        if (!isLinksOrLTAR(column)) continue;
        const relation =
          await column.getColOptions<LinkToAnotherRecordColumn>();
        const linkedColumns = columnsByModel.get(relation?.fk_related_model_id);
        if (linkedColumns) linkedColumnsMap.set(column.id, linkedColumns);
      }
    }
  }

  // Drops cross-base links and the Lookups/Rollups through them. `keepLinks`
  // keeps the links themselves: data streams map FK values through them.
  private filterOutCrossBaseColumns(
    model: Model,
    { keepLinks = false }: { keepLinks?: boolean } = {},
  ) {
    const crossbaseLinkIds = new Set(
      model.columns.filter((c) => isCrossBaseLink(c)).map((c) => c.id),
    );
    return model.columns.filter((c) => {
      if (crossbaseLinkIds.has(c.id)) return keepLinks;
      if (([UITypes.Lookup, UITypes.Rollup] as string[]).includes(c.uidt)) {
        return !crossbaseLinkIds.has(
          (c.colOptions as LookupType | RollupType).fk_relation_column_id,
        );
      }
      return true;
    });
  }

  /**
   * Columns that go with the tables in `modelIds`, across the whole base:
   * their own columns, links into them (with a belongs-to's foreign key and
   * the junction's system links), and every lookup or rollup through or onto
   * a dropped column. `models` must have their columns loaded.
   */
  columnsDroppedWithModels(models: Model[], modelIds: Set<string>) {
    const dropped = new Set<string>();
    const junctions = new Set<string>();
    const columns = models.flatMap((model) => model.columns ?? []);

    for (const model of models) {
      if (!modelIds.has(model.id)) continue;
      for (const column of model.columns ?? []) dropped.add(column.id);
    }

    for (const column of columns) {
      if (!isLinksOrLTAR(column)) continue;
      const options = column.colOptions as LinkToAnotherRecordColumn;
      if (
        modelIds.has(options?.fk_related_model_id) ||
        (options?.fk_mm_model_id && modelIds.has(options.fk_mm_model_id))
      ) {
        dropped.add(column.id);
        if (options.fk_mm_model_id) junctions.add(options.fk_mm_model_id);
        if (options.type === 'bt' && options.fk_child_column_id) {
          dropped.add(options.fk_child_column_id);
        }
      }
    }

    for (const column of columns) {
      if (
        isLinksOrLTAR(column) &&
        junctions.has(
          (column.colOptions as LinkToAnotherRecordColumn)?.fk_related_model_id,
        )
      ) {
        dropped.add(column.id);
      }
    }

    let grew = true;
    while (grew) {
      grew = false;
      for (const column of columns) {
        if (dropped.has(column.id)) continue;
        let targetId: string | undefined;
        if (column.uidt === UITypes.Lookup) {
          targetId = (column.colOptions as LookupType)?.fk_lookup_column_id;
        } else if (column.uidt === UITypes.Rollup) {
          targetId = (column.colOptions as RollupType)?.fk_rollup_column_id;
        } else {
          continue;
        }
        const relationId = (column.colOptions as LookupType | RollupType)
          ?.fk_relation_column_id;
        if (dropped.has(relationId) || dropped.has(targetId)) {
          dropped.add(column.id);
          grew = true;
        }
      }
    }

    return dropped;
  }

  // Serializes cells in place and returns the rows keyed in view column order.
  private async serializeAndOrderRows(
    rows: any[],
    {
      columns,
      serialize,
      viewOrder,
    }: {
      columns: Column[];
      serialize: (value: unknown, column: Column) => Promise<unknown>;
      viewOrder: (column: Column) => number | undefined;
    },
  ) {
    const included = new Map<string, { title: string; order: number }>();

    for (const row of rows) {
      for (const [key, value] of Object.entries(row)) {
        const column = columns.find((c) => c.title === key);
        if (!column) continue;

        row[key] = await serialize(value, column);

        if (!included.has(key)) {
          included.set(key, {
            title: column.title,
            order: viewOrder(column) ?? included.size + 1,
          });
        }
      }
    }

    const titles = [...included.values()]
      .sort((a, b) => a.order - b.order)
      .map((c) => c.title);

    return {
      data: rows.map((row) =>
        Object.fromEntries(titles.map((title) => [title, row[title]])),
      ),
    };
  }

  // Serialize export rows to CSV. For user-facing exports that emit the header row, the
  // column titles are escaped too (CWE-1236) — the title is as user-controlled as the
  // cells. PapaParse derives the header from the object keys, so escaping the keys would
  // break value lookup; instead we pass the explicit { fields, data } form, decoupling the
  // (escaped) header from positional values. Cell values are already escaped upstream via
  // escapeFormulaeInRows. When not escaping the header, behaviour is byte-for-byte the
  // original unparse(rows, { header, delimiter }).
  private unparseExportRows(
    rows: any[],
    opts: { header: boolean; delimiter?: string; escapeHeader: boolean },
  ): string {
    if (opts.escapeHeader && opts.header) {
      return unparse(
        {
          fields: escapeFormulaHeader(Object.keys(rows[0] ?? {})),
          data: rows.map((row) => Object.values(row)),
        },
        { delimiter: opts.delimiter },
      );
    }
    return unparse(rows, { header: opts.header, delimiter: opts.delimiter });
  }

  // Linked (LTAR/Links) cells must export every linked record, not just the
  // default nested page of 25 records (issue #9347). Build a per-relation-column
  // nested query that raises the limit to the system maximum; getListArgs clamps
  // it to defaultLimitConfig.limitMax, matching the V3 API's nested-record
  // ceiling. Applied to both the optimized (single-query) and nocoExecute read
  // paths since both derive the nested LTAR limit from `query.nested[col].limit`.
  private buildNestedLinkLimitQuery(
    model: Model,
  ): Record<string, { limit: number }> {
    const nested: Record<string, { limit: number }> = {};
    for (const column of model.columns) {
      if (isLinksOrLTAR(column)) {
        nested[column.title] = { limit: defaultLimitConfig.limitMax };
      }
    }
    return nested;
  }

  /**
   * Adds the system CreatedBy/LastModifiedBy cells to a page of rows, which
   * reads always leave out. A table without a primary key goes without.
   */
  private async systemUserReader(
    context: NcContext,
    baseModel: BaseModelSqlv2,
    model: Model,
  ) {
    const userColumns = model.columns.filter(
      (c) => c.system && isCreatedOrLastModifiedByCol(c),
    );
    const pks = model.primaryKeys;
    if (!userColumns.length || !pks.length) return undefined;

    const emails = new Map(
      (await BaseUser.getUsersList(context, { base_id: model.base_id })).map(
        (user) => [user.id, user.email],
      ),
    );

    return async (rows: Record<string, any>[]) => {
      if (!rows.length) return;

      const qb = baseModel
        .dbDriver(baseModel.tnPath)
        .select([...pks, ...userColumns].map((c) => c.column_name));
      if (pks.length === 1) {
        qb.whereIn(
          pks[0].column_name,
          rows.map((row) => row[pks[0].title]),
        );
      } else {
        for (const row of rows) {
          qb.orWhere(
            Object.fromEntries(pks.map((c) => [c.column_name, row[c.title]])),
          );
        }
      }

      const stored = new Map<string, Record<string, string>>();
      for (const row of await baseModel.execAndParse(qb, null, { raw: true })) {
        stored.set(
          JSON.stringify(pks.map((c) => `${row[c.column_name]}`)),
          row,
        );
      }

      for (const row of rows) {
        const match = stored.get(
          JSON.stringify(pks.map((c) => `${row[c.title]}`)),
        );
        for (const { title, column_name } of userColumns) {
          const id = match?.[column_name];
          row[title] = id ? { id, email: emails.get(id) } : null;
        }
      }
    };
  }

  async recursiveRead(
    context: NcContext,
    formatter: (data: any) => { data: any } | Promise<{ data: any }>,
    baseModel: BaseModelSqlv2,
    stream: Readable,
    model: Model,
    view: View,
    offset: number,
    limit: number,
    fields: string[],
    header = false,
    delimiter = ',',
    dataExportMode = false,
    param?: {
      filterArrJson: any;
      where?: string;
      sortArrJson: any;
      customConditions?: Filter[];
      waitForReader?: () => Promise<void>;
      addToRows?: (rows: Record<string, any>[]) => Promise<void>;
    },
  ): Promise<void> {
    await param?.waitForReader?.();

    // A consumer that stops early (a capped export) destroys the stream, but
    // `push()` after destroy just returns false — so without this the recursion
    // keeps paging the whole table and discarding every result.
    if (stream.destroyed) return;

    return new Promise<void>((resolve, reject) => {
      this.datasService
        .dataList(context, {
          model,
          view,
          query: {
            limit,
            offset,
            excludeCount: true,
            fields,
            nested: this.buildNestedLinkLimitQuery(model),
            filterArrJson: param?.filterArrJson,
            where: param?.where,
            sortArrJson: param?.sortArrJson,
          },
          baseModel,
          ignoreViewFilterAndSort: !dataExportMode,
          limitOverride: limit,
          skipSortBasedOnOrderCol: true,
          customConditions: param?.customConditions,
        })
        .then(async (result) => {
          await param?.addToRows?.(result.list);
          return result;
        })
        .then((result) => {
          if (result.list.length === 0 && offset === 0) {
            return getQueriedColumns(context, {
              model,
              view,
              fieldsSet: new Set(fields),
            }).then((columns) => {
              const titles = columns.map((col) => col.title);
              stream.push(
                unparse(
                  [dataExportMode ? escapeFormulaHeader(titles) : titles],
                  { header: true },
                ),
              );
              stream.push(null);
              resolve();
            });
          }
          // the row count was an exact multiple of the page size
          if (result.list.length === 0) {
            stream.push(null);
            return resolve();
          }
          try {
            if (!header) {
              stream.push('\r\n');
            }

            // check if formatter is async
            const formatterPromise = formatter(result.list);
            if (formatterPromise instanceof Promise) {
              formatterPromise
                .then(({ data }) => {
                  if (dataExportMode) {
                    escapeFormulaeInRows(data, model.columns);
                  }
                  stream.push(
                    this.unparseExportRows(data, {
                      header,
                      delimiter,
                      escapeHeader: dataExportMode,
                    }),
                  );
                  if (result.list.length < limit) {
                    stream.push(null);
                    resolve();
                  } else {
                    this.recursiveRead(
                      context,
                      formatter,
                      baseModel,
                      stream,
                      model,
                      view,
                      offset + limit,
                      limit,
                      fields,
                      false,
                      delimiter,
                      dataExportMode,
                      param,
                    )
                      .then(resolve)
                      .catch(reject);
                  }
                })
                .catch(reject);
            } else {
              if (dataExportMode) {
                escapeFormulaeInRows(formatterPromise.data, model.columns);
              }
              stream.push(
                this.unparseExportRows(formatterPromise.data, {
                  header,
                  escapeHeader: dataExportMode,
                }),
              );
              if (result.list.length < limit) {
                stream.push(null);
                resolve();
              } else {
                this.recursiveRead(
                  context,
                  formatter,
                  baseModel,
                  stream,
                  model,
                  view,
                  offset + limit,
                  limit,
                  fields,
                  false,
                  delimiter,
                  dataExportMode,
                  param,
                )
                  .then(resolve)
                  .catch(reject);
              }
            }
          } catch (e) {
            reject(e);
          }
        })
        .catch(reject);
    });
  }

  async recursiveLinkRead(
    context: NcContext,
    formatter: (data: any) => { data: any },
    baseModel: BaseModelSqlv2,
    linkStream: Readable,
    model: Model,
    view: View,
    offset: number,
    limit: number,
    fields: string[],
    header = false,
    waitForReader?: () => Promise<void>,
  ): Promise<boolean> {
    await waitForReader?.();

    return new Promise((resolve, reject) => {
      this.datasService
        .getDataList(context, {
          model,
          view,
          query: { limit, offset, fields, excludeCount: true },
          baseModel,
          ignoreViewFilterAndSort: true,
          limitOverride: limit,
          apiVersion: NcApiVersion.V1,
          skipSortBasedOnOrderCol: true,
        })
        .then((result) => {
          try {
            const { data } = formatter(result.list);
            // `unparse([])` yields '' — no header row. Claiming a header the
            // stream never wrote would leave the next junction appending
            // headerless rows, whose first row papaparse then eats as a header.
            const wrote = !!data?.length;

            if (wrote) {
              if (!header) {
                linkStream.push('\r\n');
              }
              linkStream.push(unparse(data, { header }));
            }

            if (result.list.length < limit) {
              resolve(wrote);
            } else {
              this.recursiveLinkRead(
                context,
                formatter,
                baseModel,
                linkStream,
                model,
                view,
                offset + limit,
                limit,
                fields,
                // An empty page has not spent the header yet.
                header && !wrote,
                waitForReader,
              )
                .then((laterWrote) => resolve(wrote || laterWrote))
                .catch(reject);
            }
          } catch (e) {
            reject(e);
          }
        })
        .catch(reject);
    });
  }

  async exportBase(
    context: NcContext,
    param: { path: string; sourceId: string },
  ) {
    const hrTime = initTime();

    const source = await Source.get(context, param.sourceId);

    if (!source) NcError.sourceNotFound(param.sourceId);

    const base = await Base.get(context, source.base_id);

    const models = (await source.getModels()).filter(
      // TODO revert this when issue with cache is fixed
      (m) => m.source_id === source.id && !m.mm && m.type === 'table',
    );

    const { serializedModels: exportedModels } = await this.serializeModels(
      context,
      {
        modelIds: models.map((m) => m.id),
      },
    );

    elapsedTime(
      hrTime,
      `serialize models for ${source.base_id}::${source.id}`,
      'exportBase',
    );

    const exportData = {
      id: `${base.id}::${source.id}`,
      models: exportedModels,
    };

    const storageAdapter = await NcPluginMgrv2.storageAdapter();

    const destPath = `export/${base.id}/${source.id}/${param.path}`;

    try {
      const readableStream = new Readable({
        read() {},
      });

      readableStream.setEncoding('utf8');

      readableStream.push(JSON.stringify(exportData));

      readableStream.push(null);

      await (storageAdapter as any).fileCreateByStream(
        `${destPath}/schema.json`,
        readableStream,
      );

      const handledMmList: string[] = [];

      const combinedLinkStream = new Readable({
        read() {},
      });

      const uploadLinkPromise = (storageAdapter as any).fileCreateByStream(
        `${destPath}/data/links.csv`,
        combinedLinkStream,
      );

      for (const model of models) {
        const dataStream = new Readable({
          read() {},
        });

        const linkStream = new Readable({
          read() {},
        });

        const linkPromise = new Promise((resolve) => {
          linkStream.on('data', (chunk) => {
            combinedLinkStream.push(chunk);
          });

          linkStream.on('end', () => {
            combinedLinkStream.push('\r\n');
            resolve(null);
          });

          linkStream.on('error', (e) => {
            this.debugLog(e);
            resolve(null);
          });
        });

        const uploadPromise = (storageAdapter as any).fileCreateByStream(
          `${destPath}/data/${model.id}.csv`,
          dataStream,
        );

        let error = null;

        this.streamModelDataAsCsv(context, {
          dataStream,
          linkStream,
          baseId: base.id,
          modelId: model.id,
          handledMmList,
        }).catch((e) => {
          this.debugLog(e);
          dataStream.push(null);
          linkStream.push(null);
          error = e;
        });

        await Promise.all([uploadPromise, linkPromise]);

        if (error) throw error;
      }

      combinedLinkStream.push(null);

      await uploadLinkPromise;

      elapsedTime(
        hrTime,
        `export source ${source.base_id}::${source.id}`,
        'exportBase',
      );
    } catch (e) {
      NcError.get(context).badRequest(e);
    }

    return {
      path: destPath,
    };
  }
}
