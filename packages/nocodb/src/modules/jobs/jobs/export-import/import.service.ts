import { Injectable, Logger } from '@nestjs/common';
import debug from 'debug';
import {
  isAIPromptCol,
  isCreatedOrLastModifiedByCol,
  isLinksOrLTAR,
  isLinkV2,
  isRollupFormula,
  isSmartText,
  isVirtualCol,
  KANBAN_SUMMARY_COUNT,
  kanbanSummaryToView,
  NcApiVersion,
  parseProp,
  RelationTypes,
  SqlUiFactory,
  UITypes,
  ViewLockType,
  ViewTypes,
} from 'nocodb-sdk';
import hash from 'object-hash';
import papaparse from 'papaparse';
import PQueue from 'p-queue';
import { elapsedTime, initTime } from '../../helpers';
import type { ColumnWebhookManager } from '~/utils/column-webhook-manager';
import type { UserType, ViewCreateReqType } from 'nocodb-sdk';
import type { Readable } from 'stream';
import type { NcContext, NcRequest } from '~/interface/config';
import type { CalendarView, LinksColumn, MapView, User } from '~/models';
import type {
  AttachmentHolder,
  SkippedViews,
} from '~/helpers/exportImportHelpers';
import { MetaTable } from '~/utils/globals';
import { getCustomLinkParam } from '~/helpers/linkHelpers';
import { validateImportSchema } from '~/utils/modelUtils';
import { RowColorViewHelpers } from '~/helpers/rowColorViewHelpers';
import { sanitizeColumnName } from '~/helpers';
import {
  COMMENT_MAX_LENGTH,
  sanitizeCommentBody,
} from '~/helpers/sanitizeCommentBody';
import { NcBaseError, NcBaseErrorv2, NcError } from '~/helpers/catchError';
import { repairCopiedViewTitles } from '~/helpers/viewTitleHelpers';
import { pgRegclassText } from '~/helpers/sqlSanitize';
import {
  copyFormImages,
  dropUnheldAttachments,
  findWithIdentifier,
  generateUniqueName,
  getEntityIdentifier,
  getParentIdentifier,
  keepHeldAttachments,
  rehostSmartTextImages,
  reverseGet,
  withoutId,
  withoutNull,
} from '~/helpers/exportImportHelpers';
import {
  Base,
  Column,
  Comment,
  FileReference,
  Hook,
  LinkToAnotherRecordColumn,
  LmtTrackedField,
  Model,
  Source,
  View,
} from '~/models';
import { BulkDataAliasService } from '~/services/bulk-data-alias.service';
import { CalendarsService } from '~/services/calendars.service';
import { ColumnsService } from '~/services/columns.service';
import { FiltersService } from '~/services/filters.service';
import { FormColumnsService } from '~/services/form-columns.service';
import { FormsService } from '~/services/forms.service';
import { GalleriesService } from '~/services/galleries.service';
import { GridColumnsService } from '~/services/grid-columns.service';
import { GridsService } from '~/services/grids.service';
import { HooksService } from '~/services/hooks.service';
import { KanbansService } from '~/services/kanbans.service';
import { MapsService } from '~/services/maps.service';
import { SortsService } from '~/services/sorts.service';
import { TablesService } from '~/services/tables.service';
import { ViewColumnsService } from '~/services/view-columns.service';
import { ViewsService } from '~/services/views.service';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import NcPluginMgrv2 from '~/helpers/NcPluginMgrv2';
import Noco from '~/Noco';
import { extractProps } from '~/helpers/extractProps';

export const IMPORT_BATCH_SIZE = 1000;

@Injectable()
export class ImportService {
  protected readonly debugLog = debug('nc:jobs:import');
  protected readonly logger = new Logger(ImportService.name);

  constructor(
    protected tablesService: TablesService,
    protected columnsService: ColumnsService,
    protected filtersService: FiltersService,
    protected sortsService: SortsService,
    protected viewColumnsService: ViewColumnsService,
    protected gridColumnsService: GridColumnsService,
    protected formColumnsService: FormColumnsService,
    protected gridsService: GridsService,
    protected formsService: FormsService,
    protected galleriesService: GalleriesService,
    protected calendarsService: CalendarsService,
    protected kanbansService: KanbansService,
    protected bulkDataService: BulkDataAliasService,
    protected hooksService: HooksService,
    protected viewsService: ViewsService,
    protected mapsService: MapsService,
  ) {}

  async importUsers(
    context: NcContext,
    _payload: {
      users: {
        email: string;
        display_name?: string;
      }[];
      req: NcRequest;
    },
  ) {
    NcError.get(context).notImplemented('Import users not implemented');
  }

  async importScripts(
    _context: NcContext,
    _param: {
      user: User;
      baseId: string;
      data: Array<any>;
      req: NcRequest;
      idMap?: Map<string, string>;
    },
  ) {
    // Not Implemented
  }

  async importDocuments(
    _context: NcContext,
    _param: {
      user: User;
      baseId: string;
      data: Array<any>;
      req: NcRequest;
      // filled with source doc id -> new doc id
      idMap?: Map<string, string>;
      // set when copying from a base on this instance, to copy the docs' file refs
      sourceContext?: NcContext;
    },
  ) {
    // Not Implemented in CE
  }

  async importDashboards(
    _context: NcContext,
    _param: {
      user: User;
      baseId: string;
      data: Array<any>;
      req: NcRequest;
      idMap: Map<string, string>;
    },
  ) {
    return _param.idMap;
    //  create dashboards
  }

  async importInterfaces(
    _context: NcContext,
    _param: {
      user: User;
      data: Array<any>;
      req: NcRequest;
      idMap: Map<string, string>;
      attachmentHolder: AttachmentHolder | null;
    },
  ) {
    return _param.idMap;
    //  create interfaces
  }

  async importWorkflows(
    _context: NcContext,
    _param: {
      user: User;
      baseId: string;
      data: Array<any>;
      req: NcRequest;
      idMap: Map<string, string>;
      /** Same-instance copy source; its uploaded workflow files are shared with the copy */
      sourceBaseId?: string;
      /** Snapshot creation: workflows are kept as is. */
      snapshot?: boolean;
    },
  ) {
    return _param.idMap;
    //  create workflows
  }

  async importPermissions(
    _context: NcContext,
    _param: {
      permissions: any[];
      getIdOrExternalId: (id: string) => string | undefined;
      req: NcRequest;
    },
  ) {
    //  create permissions
  }

  async importModels(
    context: NcContext,
    param: {
      user: User;
      baseId: string;
      sourceId: string;
      targetContext?: NcContext;
      data:
        | {
            models: {
              model: any;
              views: any[];
              hooks?: any[];
              comments?: any[];
              rowColorConditions?: {
                filters?: any[];
                rowColorConditions?: any[];
              };
            }[];
          }
        | {
            model: any;
            views: any[];
            hooks?: any[];
            comments?: any[];
            permissions?: any[];
            rowColorConditions?: {
              filters?: any[];
              rowColorConditions?: any[];
            };
          }[];
      req: NcRequest;
      externalModels?: Model[];
      existingModel?: Model;
      importColumnIds?: string[];
      columnWebhookManager?: ColumnWebhookManager;
      isDuplicateOperation?: boolean;
      // Set when the payload isn't read from a base on this server; null trusts it.
      attachmentHolder: AttachmentHolder | null;
      // Views the target could not take are left out and counted here.
      skippedViews?: SkippedViews;
      // Set when the webhooks come from another instance: each is checked like
      // one saved here, and a refused one is reported, not created.
      onHookRefused?: (title: string, reason: string) => void;
    },
  ) {
    const targetContext = param.targetContext ?? context;
    const hrTime = initTime();

    const ncMeta = Noco.ncMeta;

    // structured id to db id
    const idMap = new Map<string, string>();
    const externalIdMap = new Map<string, string>();

    const getIdOrExternalId = (k: string) => {
      return idMap.get(k) || externalIdMap.get(k);
    };

    const base = await Base.get(context, param.baseId);

    if (!base) return NcError.baseNotFound(param.baseId);

    const source = await Source.get(context, param.sourceId);

    if (!source) return NcError.sourceNotFound(param.sourceId);
    const sqlUi = SqlUiFactory.create(await source.getConnectionConfig());

    const tableReferences = new Map<string, Model>();
    const linkMap = new Map<string, string>();

    param.data = await validateImportSchema(
      context,
      Array.isArray(param.data) ? param.data : param.data.models,
    );

    // allow existing model to be linked
    if (param.existingModel)
      param.externalModels = [param.existingModel, ...param.externalModels];

    // allow existing models to be linked
    if (param.externalModels) {
      for (const model of param.externalModels) {
        if (model.base_id !== param.baseId) continue;
        externalIdMap.set(
          `${model.base_id}::${model.source_id}::${model.id}`,
          model.id,
        );

        await model.getColumns();
        await model.getViews();

        const primaryKey = model.primaryKey;
        if (primaryKey) {
          idMap.set(
            `${model.base_id}::${model.source_id}::${model.id}::${primaryKey.id}`,
            primaryKey.id,
          );
        }

        for (const col of model.columns) {
          externalIdMap.set(
            `${model.base_id}::${model.source_id}::${model.id}::${col.id}`,
            col.id,
          );
        }

        for (const view of model.views) {
          externalIdMap.set(
            `${model.base_id}::${model.source_id}::${model.id}::${view.id}`,
            view.id,
          );
        }

        const hooks = await Hook.list(context, {
          fk_model_id: model.id,
        });

        for (const hook of hooks) {
          externalIdMap.set(
            `${model.base_id}::${model.source_id}::${model.id}::${hook.id}`,
            hook.id,
          );
        }
      }
    }

    elapsedTime(hrTime, 'generate id map for external models', 'importModels');

    // create tables with static columns
    for (const data of param.data) {
      const modelData = data.model;

      const isSystemTimestamp = (col: Column) =>
        col.system &&
        [UITypes.CreatedTime, UITypes.LastModifiedTime].includes(col.uidt);
      // we exclude all virtual column except system CreatedTime and LastModifiedTime
      // we also include cols marked as pk even if considered virtual
      const eitherSystemTimestampOrNotVirtual = (col: Column) =>
        isSystemTimestamp(col) || !isVirtualCol(col) || col.pk;

      const reducedColumnSet = modelData.columns.filter(
        (a) =>
          eitherSystemTimestampOrNotVirtual(a) &&
          a.uidt !== UITypes.ForeignKey &&
          !isAIPromptCol(a) &&
          (param.importColumnIds
            ? param.importColumnIds.includes(getEntityIdentifier(a.id))
            : true),
      );

      // create table with static columns
      const table =
        param.existingModel ||
        (await this.tablesService.tableCreate(targetContext, {
          baseId: targetContext.base_id,
          sourceId:
            targetContext.base_id !== context.base_id ? undefined : source.id,
          user: param.user,
          table: withoutId({
            ...modelData,
            columns: reducedColumnSet.map((a) => withoutId(a)),
          }),
          req: param.req,
          isDuplicateOperation: param.isDuplicateOperation,
          trimTableName: true,
        }));

      idMap.set(modelData.id, table.id);
      if (param.existingModel) {
        // if we have existingModel param, it means duplicate column
        if (reducedColumnSet.length) {
          for (const col of reducedColumnSet) {
            col.dt = col.dt ?? sqlUi.getDataTypeForUiType(col).dt;
            const freshModelData = (await this.columnsService.columnAdd(
              context,
              {
                tableId: getIdOrExternalId(getParentIdentifier(col.id)),
                column: withoutId({
                  ...col,
                }) as any,
                req: param.req,
                user: param.user,
                columnWebhookManager: param.columnWebhookManager,
              },
            )) as Model;

            for (const nColumn of freshModelData.columns) {
              if (nColumn.title === col.title) {
                idMap.set(col.id, nColumn.id);
                break;
              }
            }
          }
        }
      } else {
        // map column id's with new created column id's
        for (const col of table.columns) {
          col.dt = col.dt ?? sqlUi.getDataTypeForUiType(col).dt;
          const colRef = modelData.columns.find(
            (a) =>
              a.column_name &&
              sanitizeColumnName(a.column_name, source.type) ===
                col.column_name,
          );

          // if column is not found, it means not present in the import data and should be skipped
          if (colRef) {
            idMap.set(colRef.id, col.id);
          }

          // Auto-increment (serial) sequences are realigned after the data is
          // imported — see resetPgAutoIncrementSequences() — so the reset works
          // for every source type, not only pg -> pg. (The old pgSerialLastVal
          // path only fired when the origin was pg, leaving SQLite/MySQL -> pg
          // migrations with stale sequences and duplicate-id inserts.)
        }
      }

      tableReferences.set(modelData.id, table);
    }

    // create hooks
    const pendingHookFields: { hook: Hook; fieldIds: string[] }[] = [];
    for (const data of param.data) {
      if (param.existingModel) break;
      if (!data?.hooks) break;
      const modelData = data.model;
      const hookData = data.hooks;

      const table = tableReferences.get(modelData.id);

      for (const hook of hookData) {
        const { filters, only_fields: onlyFields, ...rest } = hook;

        const hookData = withoutId({
          ...rest,
        });
        if (onlyFields) {
          hookData.trigger_field = true;
          hookData.trigger_fields = onlyFields
            .map((id: string) => getIdOrExternalId(id))
            .filter(Boolean);
        }

        let hk: Hook;
        try {
          hk = await this.hooksService.hookCreate(
            targetContext,
            {
              tableId: table.id,
              hook: {
                ...hookData,
              } as any,
              req: param.req,
            },
            {
              isTableDuplicate: true,
              isFromElsewhere: !!param.onHookRefused,
            },
          );
        } catch (e) {
          if (!param.onHookRefused || !(e instanceof NcBaseError)) throw e;
          this.logger.error(e.message, e.stack);
          param.onHookRefused(hook.title, e.message);
        }

        if (!hk) continue;

        idMap.set(hook.id, hk.id);

        // Link and lookup fields are created later in this import.
        if (
          onlyFields &&
          (!hookData.trigger_fields.length ||
            hookData.trigger_fields.length !== onlyFields.length)
        ) {
          pendingHookFields.push({
            hook: hk,
            fieldIds: onlyFields,
          });
        }
      }
    }

    // create comments
    const pendingCommentColumns: { commentId: string; columnId: string }[] = [];
    for (const data of param.data) {
      if (param.existingModel) break;
      if (!data?.comments) break;
      const modelData = data.model;
      const commentsData = data.comments;

      const table = tableReferences.get(modelData.id);

      for (const commentD of commentsData) {
        let attachments = commentD.attachments;
        if (param.attachmentHolder && attachments) {
          const list = parseProp(attachments);
          const files = Array.isArray(list) ? list : [];
          attachments = await keepHeldAttachments(
            files,
            param.attachmentHolder,
          );
          param.attachmentHolder.dropped.add(
            'comment file',
            files.length - attachments.length,
            table.title,
          );
        }

        const comment = await Comment.insert(
          targetContext,
          withoutId({
            ...commentD,
            attachments,
            // Truncate rather than reject so one old long comment can't fail the import.
            comment: sanitizeCommentBody(
              String(commentD.comment ?? '').slice(0, COMMENT_MAX_LENGTH),
            ),
            fk_model_id: table.id,
            parent_comment_id: idMap.get(commentD.parent_comment_id),
            fk_column_id: idMap.get(commentD.fk_column_id) ?? null,
          }),
        );

        idMap.set(commentD.id, comment.id);

        // Link and lookup fields are created later in this import.
        if (commentD.fk_column_id && !comment.fk_column_id) {
          pendingCommentColumns.push({
            commentId: comment.id,
            columnId: commentD.fk_column_id,
          });
        }
      }
    }

    elapsedTime(hrTime, 'create tables with static columns', 'importModels');

    const referencedColumnSet = [];

    const ltarFilterCreateCbks: (() => Promise<any>)[] = [];

    // create LTAR columns
    for (const data of param.data) {
      const modelData = data.model;
      const table = tableReferences.get(modelData.id);

      const linkedColumnSet = modelData.columns.filter(
        (a) =>
          isLinksOrLTAR(a) &&
          !new LinkToAnotherRecordColumn(a.colOptions).isCrossBaseLink() &&
          !a.system &&
          (param.importColumnIds
            ? param.importColumnIds.includes(getEntityIdentifier(a.id))
            : true),
      );

      for (const col of linkedColumnSet) {
        col.dt = col.dt ?? sqlUi.getDataTypeForUiType(col).dt;
        if (col.colOptions) {
          if (
            isLinksOrLTAR(col) &&
            (new LinkToAnotherRecordColumn(col.colOptions).isCrossBaseLink() ||
              col?.meta?.custom)
          ) {
            continue;
          }

          const colOptions = col.colOptions as LinksColumn;
          if (idMap.has(colOptions.fk_related_model_id)) {
            if (
              colOptions.type === RelationTypes.MANY_TO_MANY ||
              isLinkV2(col)
            ) {
              if (!linkMap.has(colOptions.fk_mm_model_id)) {
                // delete col.column_name as it is not required and will cause ajv error (null for LTAR)
                delete col.column_name;

                const freshModelData = (await this.columnsService.columnAdd(
                  targetContext,
                  {
                    tableId: table.id,
                    column: withoutId({
                      ...col,
                      ...{
                        parentId: getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_child_column_id),
                        ),
                        childId: getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_parent_column_id),
                        ),
                        type: colOptions.type,
                        virtual: colOptions.virtual,
                        ur: colOptions.ur,
                        dr: colOptions.dr,
                        childViewId:
                          colOptions.fk_target_view_id &&
                          getIdOrExternalId(colOptions.fk_target_view_id),
                        fk_display_value_column_id:
                          colOptions.fk_display_value_column_id &&
                          getIdOrExternalId(
                            colOptions.fk_display_value_column_id,
                          ),
                      },
                    }),
                    req: param.req,
                    user: param.user,
                    columnWebhookManager: param.columnWebhookManager,
                  },
                )) as Model;

                for (const nColumn of freshModelData.columns) {
                  if (nColumn.title === col.title) {
                    idMap.set(col.id, nColumn.id);
                    linkMap.set(
                      colOptions.fk_mm_model_id,
                      nColumn.colOptions.fk_mm_model_id,
                    );
                    break;
                  }
                }

                const childModel: Model =
                  getParentIdentifier(colOptions.fk_parent_column_id) ===
                  modelData.id
                    ? freshModelData
                    : await Model.get(
                        context,
                        getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_parent_column_id),
                        ),
                      );

                if (
                  getParentIdentifier(colOptions.fk_parent_column_id) !==
                  modelData.id
                )
                  await childModel.getColumns();

                const childColumn = param.data
                  .find(
                    (a) =>
                      a.model.id ===
                      getParentIdentifier(colOptions.fk_parent_column_id),
                  )
                  .model.columns.find(
                    (a) =>
                      a.colOptions?.fk_mm_model_id ===
                        colOptions.fk_mm_model_id && a.id !== col.id,
                  );

                for (const nColumn of childModel.columns) {
                  if (
                    nColumn?.colOptions?.fk_mm_model_id ===
                      linkMap.get(colOptions.fk_mm_model_id) &&
                    nColumn.id !== getIdOrExternalId(col.id)
                  ) {
                    idMap.set(childColumn.id, nColumn.id);

                    if (nColumn.title !== childColumn.title) {
                      const titleExists = childModel.columns.find(
                        (a) => a.title === childColumn.title,
                      );
                      if (titleExists) {
                        childColumn.title = generateUniqueName(
                          `${childColumn.title} copy`,
                          childModel.columns.map((a) => a.title),
                        );
                      }

                      await this.columnsService.columnUpdate(context, {
                        columnId: nColumn.id,
                        column: {
                          ...nColumn,
                          column_name: childColumn.title,
                          title: childColumn.title,
                        },
                        user: param.user,
                        req: param.req,
                        columnWebhookManager: param.columnWebhookManager,
                      });
                    }
                    break;
                  }
                }
              }
            } else if (
              colOptions.type === RelationTypes.HAS_MANY ||
              (colOptions.type === RelationTypes.ONE_TO_ONE && !col.meta?.bt)
            ) {
              // delete col.column_name as it is not required and will cause ajv error (null for LTAR)
              delete col.column_name;

              const freshModelData = (await this.columnsService.columnAdd(
                targetContext,
                {
                  tableId: table.id,
                  column: withoutId({
                    ...col,
                    ...{
                      parentId: getIdOrExternalId(
                        getParentIdentifier(colOptions.fk_parent_column_id),
                      ),
                      childId: getIdOrExternalId(
                        getParentIdentifier(colOptions.fk_child_column_id),
                      ),
                      type: colOptions.type,
                      virtual: colOptions.virtual,
                      ur: colOptions.ur,
                      dr: colOptions.dr,
                      childViewId:
                        colOptions.fk_target_view_id &&
                        getIdOrExternalId(colOptions.fk_target_view_id),
                      fk_display_value_column_id:
                        colOptions.fk_display_value_column_id &&
                        getIdOrExternalId(
                          colOptions.fk_display_value_column_id,
                        ),
                    },
                  }),
                  req: param.req,
                  user: param.user,
                  columnWebhookManager: param.columnWebhookManager,
                },
              )) as Model;

              for (const nColumn of freshModelData.columns) {
                if (nColumn.title === col.title) {
                  idMap.set(col.id, nColumn.id);
                  idMap.set(
                    colOptions.fk_parent_column_id,
                    nColumn.colOptions.fk_parent_column_id,
                  );
                  idMap.set(
                    colOptions.fk_child_column_id,
                    nColumn.colOptions.fk_child_column_id,
                  );
                  break;
                }
              }

              const childModel: Model =
                colOptions.fk_related_model_id === modelData.id
                  ? freshModelData
                  : await Model.get(
                      context,
                      getIdOrExternalId(colOptions.fk_related_model_id),
                    );

              if (colOptions.fk_related_model_id !== modelData.id)
                await childModel.getColumns();

              const childColumn = param.data
                .find((a) => a.model.id === colOptions.fk_related_model_id)
                .model.columns.find(
                  (a) =>
                    a.colOptions?.fk_parent_column_id ===
                      colOptions.fk_parent_column_id &&
                    a.colOptions?.fk_child_column_id ===
                      colOptions.fk_child_column_id &&
                    a.id !== col.id,
                );

              for (const nColumn of childModel.columns) {
                if (
                  nColumn.id !== getIdOrExternalId(col.id) &&
                  nColumn.colOptions?.fk_parent_column_id ===
                    getIdOrExternalId(colOptions.fk_parent_column_id) &&
                  nColumn.colOptions?.fk_child_column_id ===
                    getIdOrExternalId(colOptions.fk_child_column_id)
                ) {
                  idMap.set(childColumn.id, nColumn.id);

                  // Rename child column (link column)
                  if (nColumn.title !== childColumn.title) {
                    const titleExists = childModel.columns.find(
                      (a) => a.title === childColumn.title,
                    );
                    if (titleExists) {
                      childColumn.title = generateUniqueName(
                        `${childColumn.title} copy`,
                        childModel.columns
                          .filter((a) => a.id !== nColumn.id)
                          .map((a) => a.title),
                      );
                    }

                    await this.columnsService.columnUpdate(targetContext, {
                      columnId: nColumn.id,
                      column: {
                        ...nColumn,
                        column_name: childColumn.title,
                        title: childColumn.title,
                      },
                      user: param.user,
                      req: param.req,
                      columnWebhookManager: param.columnWebhookManager,
                    });
                  }
                }

                // Rename fk child column
                if (
                  nColumn.id ===
                  getIdOrExternalId(colOptions.fk_child_column_id)
                ) {
                  const relatedCol = param.data
                    .find((a) => a.model.id === colOptions.fk_related_model_id)
                    ?.model.columns.find(
                      (a) => a.id === colOptions.fk_child_column_id,
                    );

                  if (relatedCol) {
                    if (nColumn.title !== relatedCol?.title) {
                      const titleExists = childModel.columns.find(
                        (a) => a.title === relatedCol.title,
                      );
                      if (titleExists) {
                        relatedCol.title = generateUniqueName(
                          `${relatedCol.title} copy`,
                          childModel.columns
                            .filter((a) => a.id !== nColumn.id)
                            .map((a) => a.title),
                        );
                      }

                      await this.columnsService.columnUpdate(targetContext, {
                        columnId: nColumn.id,
                        column: {
                          ...nColumn,
                          column_name: relatedCol.column_name,
                          title: relatedCol.title,
                        },
                        user: param.user,
                        req: param.req,
                        columnWebhookManager: param.columnWebhookManager,
                      });
                    }
                  }
                }
              }
            }
          } else if (externalIdMap.has(colOptions.fk_related_model_id)) {
            if (
              colOptions.type === RelationTypes.MANY_TO_MANY ||
              isLinkV2(col)
            ) {
              if (!linkMap.has(colOptions.fk_mm_model_id)) {
                // delete col.column_name as it is not required and will cause ajv error (null for LTAR)
                delete col.column_name;

                const freshModelData = (await this.columnsService.columnAdd(
                  targetContext,
                  {
                    tableId: table.id,
                    column: withoutId({
                      ...col,
                      ...{
                        parentId: getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_child_column_id),
                        ),
                        childId: getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_parent_column_id),
                        ),
                        type: colOptions.type,
                        virtual: colOptions.virtual,
                        ur: colOptions.ur,
                        dr: colOptions.dr,
                        childViewId:
                          colOptions.fk_target_view_id &&
                          getIdOrExternalId(colOptions.fk_target_view_id),
                        fk_display_value_column_id:
                          colOptions.fk_display_value_column_id &&
                          getIdOrExternalId(
                            colOptions.fk_display_value_column_id,
                          ),
                      },
                      ...(parseProp(col.meta).custom
                        ? {
                            custom: await getCustomLinkParam(
                              targetContext,
                              {
                                col: withoutId(col),
                                colOptions,
                                mapId: getIdOrExternalId,
                              },
                              ncMeta,
                            ),
                            is_custom_link: true,
                          }
                        : {}),
                    }) as any,
                    req: param.req,
                    user: param.user,
                    columnWebhookManager: param.columnWebhookManager,
                  },
                )) as Model;

                for (const nColumn of freshModelData.columns) {
                  if (nColumn.title === col.title) {
                    idMap.set(col.id, nColumn.id);
                    linkMap.set(
                      colOptions.fk_mm_model_id,
                      nColumn.colOptions.fk_mm_model_id,
                    );
                    break;
                  }
                }

                const childModel: Model =
                  getParentIdentifier(colOptions.fk_parent_column_id) ===
                  modelData.id
                    ? freshModelData
                    : await Model.get(
                        context,
                        getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_parent_column_id),
                        ),
                      );

                if (
                  getParentIdentifier(colOptions.fk_parent_column_id) !==
                  modelData.id
                )
                  await childModel.getColumns();

                const childColumn = (
                  param.data.find(
                    (a) =>
                      a.model.id ===
                      getParentIdentifier(colOptions.fk_parent_column_id),
                  )?.model ||
                  param.externalModels.find(
                    (a) =>
                      a.id ===
                      getEntityIdentifier(
                        getParentIdentifier(colOptions.fk_parent_column_id),
                      ),
                  )
                ).columns.find(
                  (a) =>
                    (a.colOptions?.fk_mm_model_id ===
                      colOptions.fk_mm_model_id &&
                      a.id !== col.id) ||
                    (a.colOptions?.fk_mm_model_id ===
                      getEntityIdentifier(colOptions.fk_mm_model_id) &&
                      a.id !== getEntityIdentifier(col.id)),
                );

                for (const nColumn of childModel.columns) {
                  if (
                    nColumn?.colOptions?.fk_mm_model_id ===
                      linkMap.get(colOptions.fk_mm_model_id) &&
                    nColumn.id !== getIdOrExternalId(col.id)
                  ) {
                    if (childColumn.id.includes('::')) {
                      idMap.set(childColumn.id, nColumn.id);
                    } else {
                      idMap.set(
                        `${childColumn.base_id}::${childColumn.source_id}::${childColumn.fk_model_id}::${childColumn.id}`,
                        nColumn.id,
                      );
                    }

                    if (nColumn.title !== childColumn.title) {
                      const titleExists = childModel.columns.find(
                        (a) => a.title === childColumn.title,
                      );
                      if (titleExists) {
                        childColumn.title = generateUniqueName(
                          `${childColumn.title} copy`,
                          childModel.columns.map((a) => a.title),
                        );
                      }

                      await this.columnsService.columnUpdate(targetContext, {
                        columnId: nColumn.id,
                        column: {
                          ...nColumn,
                          column_name: childColumn.title,
                          title: childColumn.title,
                        },
                        user: param.user,
                        req: param.req,
                        columnWebhookManager: param.columnWebhookManager,
                      });
                    }
                    break;
                  }
                }
              }
            } else if (
              colOptions.type === RelationTypes.HAS_MANY ||
              (colOptions.type === RelationTypes.ONE_TO_ONE && !col.meta?.bt)
            ) {
              if (
                !linkMap.has(
                  `${colOptions.fk_parent_column_id}::${colOptions.fk_child_column_id}`,
                )
              ) {
                // delete col.column_name as it is not required and will cause ajv error (null for LTAR)
                delete col.column_name;

                const freshModelData = (await this.columnsService.columnAdd(
                  targetContext,
                  {
                    tableId: table.id,
                    column: withoutId({
                      ...col,
                      ...{
                        parentId: getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_parent_column_id),
                        ),
                        childId: getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_child_column_id),
                        ),
                        type: colOptions.type,
                        virtual: colOptions.virtual,
                        ur: colOptions.ur,
                        dr: colOptions.dr,
                        childViewId:
                          colOptions.fk_target_view_id &&
                          getIdOrExternalId(colOptions.fk_target_view_id),
                        fk_display_value_column_id:
                          colOptions.fk_display_value_column_id &&
                          getIdOrExternalId(
                            colOptions.fk_display_value_column_id,
                          ),
                      },
                      ...(parseProp(col.meta).custom
                        ? {
                            custom: await getCustomLinkParam(
                              targetContext,
                              {
                                col: withoutId(col),
                                colOptions,
                                mapId: getIdOrExternalId,
                              },
                              ncMeta,
                            ),
                            is_custom_link: true,
                          }
                        : {}),
                    }) as any,
                    req: param.req,
                    user: param.user,
                    apiVersion: NcApiVersion.V2,
                    columnWebhookManager: param.columnWebhookManager,
                  },
                )) as Model;

                linkMap.set(
                  `${colOptions.fk_parent_column_id}::${colOptions.fk_child_column_id}`,
                  `${colOptions.fk_parent_column_id}::${colOptions.fk_child_column_id}`,
                );

                for (const nColumn of freshModelData.columns) {
                  if (nColumn.title === col.title) {
                    idMap.set(col.id, nColumn.id);
                    idMap.set(
                      colOptions.fk_parent_column_id,
                      nColumn.colOptions.fk_parent_column_id,
                    );
                    idMap.set(
                      colOptions.fk_child_column_id,
                      nColumn.colOptions.fk_child_column_id,
                    );
                    break;
                  }
                }

                const childModel: Model =
                  colOptions.fk_related_model_id === modelData.id
                    ? freshModelData
                    : await Model.get(
                        context,
                        getIdOrExternalId(colOptions.fk_related_model_id),
                      );

                if (colOptions.fk_related_model_id !== modelData.id)
                  await childModel.getColumns();

                const childColumn = (
                  param.data.find(
                    (a) => a.model.id === colOptions.fk_related_model_id,
                  )?.model ||
                  param.externalModels.find(
                    (a) =>
                      a.id ===
                      getEntityIdentifier(colOptions.fk_related_model_id),
                  )
                ).columns.find(
                  (a) =>
                    (a.colOptions?.fk_parent_column_id ===
                      colOptions.fk_parent_column_id &&
                      a.colOptions?.fk_child_column_id ===
                        colOptions.fk_child_column_id &&
                      a.id !== col.id) ||
                    (a.colOptions?.fk_parent_column_id ===
                      getEntityIdentifier(colOptions.fk_parent_column_id) &&
                      a.colOptions?.fk_child_column_id ===
                        getEntityIdentifier(colOptions.fk_child_column_id) &&
                      a.id !== getEntityIdentifier(col.id)),
                );

                for (const nColumn of childModel.columns) {
                  if (
                    nColumn.id !== getIdOrExternalId(col.id) &&
                    nColumn.colOptions?.fk_parent_column_id ===
                      getIdOrExternalId(colOptions.fk_parent_column_id) &&
                    nColumn.colOptions?.fk_child_column_id ===
                      getIdOrExternalId(colOptions.fk_child_column_id)
                  ) {
                    if (childColumn.id.includes('::')) {
                      idMap.set(childColumn.id, nColumn.id);
                    } else {
                      idMap.set(
                        `${childColumn.base_id}::${childColumn.source_id}::${childColumn.fk_model_id}::${childColumn.id}`,
                        nColumn.id,
                      );
                    }

                    // Rename child column (link column)
                    if (nColumn.title !== childColumn.title) {
                      const titleExists = childModel.columns.find(
                        (a) => a.title === childColumn.title,
                      );
                      if (titleExists) {
                        childColumn.title = generateUniqueName(
                          `${childColumn.title} copy`,
                          childModel.columns
                            .filter((a) => a.id !== nColumn.id)
                            .map((a) => a.title),
                        );
                      }

                      await this.columnsService.columnUpdate(targetContext, {
                        columnId: nColumn.id,
                        column: {
                          ...nColumn,
                          column_name: childColumn.title,
                          title: childColumn.title,
                        },
                        user: param.user,
                        req: param.req,
                        columnWebhookManager: param.columnWebhookManager,
                      });
                    }

                    // Rename fk child column
                    if (
                      nColumn.id ===
                      getIdOrExternalId(colOptions.fk_child_column_id)
                    ) {
                      const relatedCol = param.data
                        .find(
                          (a) => a.model.id === colOptions.fk_related_model_id,
                        )
                        ?.model.columns.find(
                          (a) => a.id === colOptions.fk_child_column_id,
                        );

                      if (relatedCol) {
                        if (nColumn.title !== relatedCol?.title) {
                          const titleExists = childModel.columns.find(
                            (a) => a.title === relatedCol.title,
                          );
                          if (titleExists) {
                            relatedCol.title = generateUniqueName(
                              `${relatedCol.title} copy`,
                              childModel.columns
                                .filter((a) => a.id !== nColumn.id)
                                .map((a) => a.title),
                            );
                          }

                          await this.columnsService.columnUpdate(
                            targetContext,
                            {
                              columnId: nColumn.id,
                              column: {
                                ...nColumn,
                                column_name: relatedCol.column_name,
                                title: relatedCol.title,
                              },
                              user: param.user,
                              req: param.req,
                              columnWebhookManager: param.columnWebhookManager,
                            },
                          );
                        }
                      }
                    }
                  }
                }
              }
            } else if (
              colOptions.type === RelationTypes.BELONGS_TO ||
              (colOptions.type === RelationTypes.ONE_TO_ONE && col.meta?.bt)
            ) {
              if (
                !linkMap.has(
                  `${colOptions.fk_parent_column_id}::${colOptions.fk_child_column_id}`,
                )
              ) {
                // delete col.column_name as it is not required and will cause ajv error (null for LTAR)
                delete col.column_name;

                const freshModelData = (await this.columnsService.columnAdd(
                  targetContext,
                  {
                    tableId: table.id,
                    column: withoutId({
                      ...col,
                      ...{
                        parentId: getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_parent_column_id),
                        ),
                        childId: getIdOrExternalId(
                          getParentIdentifier(colOptions.fk_child_column_id),
                        ),
                        type: colOptions.type,
                        virtual: colOptions.virtual,
                        ur: colOptions.ur,
                        dr: colOptions.dr,
                        childViewId:
                          colOptions.fk_target_view_id &&
                          getIdOrExternalId(colOptions.fk_target_view_id),
                        fk_display_value_column_id:
                          colOptions.fk_display_value_column_id &&
                          getIdOrExternalId(
                            colOptions.fk_display_value_column_id,
                          ),
                      },
                      ...(parseProp(col.meta).custom
                        ? {
                            custom: await getCustomLinkParam(
                              targetContext,
                              {
                                col: withoutId(col),
                                colOptions,
                                mapId: getIdOrExternalId,
                              },
                              ncMeta,
                            ),
                            is_custom_link: true,
                          }
                        : {}),
                    }) as any,
                    req: param.req,
                    user: param.user,
                    columnWebhookManager: param.columnWebhookManager,
                  },
                )) as Model;

                linkMap.set(
                  `${colOptions.fk_parent_column_id}::${colOptions.fk_child_column_id}`,
                  `${colOptions.fk_parent_column_id}::${colOptions.fk_child_column_id}`,
                );

                for (const nColumn of freshModelData.columns) {
                  if (nColumn.title === col.title) {
                    idMap.set(col.id, nColumn.id);
                    idMap.set(
                      colOptions.fk_parent_column_id,
                      nColumn.colOptions.fk_parent_column_id,
                    );
                    idMap.set(
                      colOptions.fk_child_column_id,
                      nColumn.colOptions.fk_child_column_id,
                    );
                    break;
                  }
                }

                const childModel: Model =
                  colOptions.fk_related_model_id === modelData.id
                    ? freshModelData
                    : await Model.get(
                        context,
                        getIdOrExternalId(colOptions.fk_related_model_id),
                      );

                if (colOptions.fk_related_model_id !== modelData.id)
                  await childModel.getColumns();

                const childColumn = (
                  param.data.find(
                    (a) => a.model.id === colOptions.fk_related_model_id,
                  )?.model ||
                  param.externalModels.find(
                    (a) =>
                      a.id ===
                      getEntityIdentifier(colOptions.fk_related_model_id),
                  )
                ).columns.find(
                  (a) =>
                    (a.colOptions?.fk_parent_column_id ===
                      colOptions.fk_parent_column_id &&
                      a.colOptions?.fk_child_column_id ===
                        colOptions.fk_child_column_id &&
                      a.id !== col.id) ||
                    (a.colOptions?.fk_parent_column_id ===
                      getEntityIdentifier(colOptions.fk_parent_column_id) &&
                      a.colOptions?.fk_child_column_id ===
                        getEntityIdentifier(colOptions.fk_child_column_id) &&
                      a.id !== getEntityIdentifier(col.id)),
                );

                for (const nColumn of childModel.columns) {
                  if (
                    nColumn.id !== getIdOrExternalId(col.id) &&
                    nColumn.colOptions?.fk_parent_column_id ===
                      getIdOrExternalId(colOptions.fk_parent_column_id) &&
                    nColumn.colOptions?.fk_child_column_id ===
                      getIdOrExternalId(colOptions.fk_child_column_id)
                  ) {
                    if (childColumn.id.includes('::')) {
                      idMap.set(childColumn.id, nColumn.id);
                    } else {
                      idMap.set(
                        `${childColumn.base_id}::${childColumn.source_id}::${childColumn.fk_model_id}::${childColumn.id}`,
                        nColumn.id,
                      );
                    }

                    // Rename child column (link column)
                    if (nColumn.title !== childColumn.title) {
                      const titleExists = childModel.columns.find(
                        (a) => a.title === childColumn.title,
                      );
                      if (titleExists) {
                        childColumn.title = generateUniqueName(
                          `${childColumn.title} copy`,
                          childModel.columns
                            .filter((a) => a.id !== nColumn.id)
                            .map((a) => a.title),
                        );
                      }

                      await this.columnsService.columnUpdate(targetContext, {
                        columnId: nColumn.id,
                        column: {
                          ...nColumn,
                          column_name: childColumn.title,
                          title: childColumn.title,
                        },
                        user: param.user,
                        req: param.req,
                        columnWebhookManager: param.columnWebhookManager,
                      });
                    }
                  }

                  // Rename fk child column
                  if (
                    nColumn.id ===
                    getIdOrExternalId(colOptions.fk_child_column_id)
                  ) {
                    const relatedCol = param.data
                      .find(
                        (a) => a.model.id === colOptions.fk_related_model_id,
                      )
                      ?.model.columns.find(
                        (a) => a.id === colOptions.fk_child_column_id,
                      );

                    if (relatedCol) {
                      if (nColumn.title !== relatedCol?.title) {
                        const titleExists = childModel.columns.find(
                          (a) => a.title === relatedCol.title,
                        );
                        if (titleExists) {
                          relatedCol.title = generateUniqueName(
                            `${relatedCol.title} copy`,
                            childModel.columns
                              .filter((a) => a.id !== nColumn.id)
                              .map((a) => a.title),
                          );
                        }

                        await this.columnsService.columnUpdate(targetContext, {
                          columnId: nColumn.id,
                          column: {
                            ...nColumn,
                            column_name: relatedCol.column_name,
                            title: relatedCol.title,
                          },
                          user: param.user,
                          req: param.req,
                          columnWebhookManager: param.columnWebhookManager,
                        });
                      }
                    }
                  }
                }
              }
            }
          }

          // filter creation for LTAR columns
          if (colOptions.filter?.children?.length) {
            ltarFilterCreateCbks.push(async () => {
              // create filters
              const filters = colOptions.filter?.children;

              // Track filters that fail to create so descendants can be
              // skipped too — otherwise a child whose fk_parent_id maps
              // to undefined would be persisted at root level, leaving
              // orphan filters that are hard to clean up later.
              const failedFilterIds = new Set<string>();

              for (const fl of filters) {
                if (fl.fk_parent_id && failedFilterIds.has(fl.fk_parent_id)) {
                  failedFilterIds.add(fl.id);
                  this.logger.warn(
                    `Skipping link filter ${fl.id} on column ${col.id} — parent ${fl.fk_parent_id} failed earlier in this import`,
                  );
                  continue;
                }

                // A single broken link filter (e.g. column lookup resolves
                // to undefined when the source export references something
                // outside the duplicated scope) shouldn't abort the entire
                // base duplication — log and skip.
                try {
                  const fg = await this.filtersService.linkFilterCreate(
                    targetContext,
                    {
                      columnId: getIdOrExternalId(col.id),
                      filter: withoutId({
                        ...fl,
                        fk_value_col_id: getIdOrExternalId(fl.fk_value_col_id),
                        fk_link_col_id: getIdOrExternalId(fl.fk_link_col_id),
                        fk_column_id: getIdOrExternalId(fl.fk_column_id),
                        fk_parent_id: getIdOrExternalId(fl.fk_parent_id),
                      }),
                      user: param.user,
                      req: param.req,
                    },
                  );
                  if (fg) {
                    idMap.set(fl.id, fg.id);
                  }
                } catch (e) {
                  failedFilterIds.add(fl.id);
                  this.logger.warn(
                    `Skipping link filter ${fl.id} on column ${col.id} during import: ${e?.message}`,
                    e?.stack,
                  );
                }
              }
            });
          }
        }
      }

      referencedColumnSet.push(
        ...modelData.columns.filter(
          (a) =>
            (a.uidt === UITypes.Lookup ||
              a.uidt === UITypes.Rollup ||
              a.uidt === UITypes.Formula ||
              a.uidt === UITypes.Button ||
              a.uidt === UITypes.QrCode ||
              a.uidt === UITypes.CreatedTime ||
              a.uidt === UITypes.LastModifiedTime ||
              a.uidt === UITypes.CreatedBy ||
              a.uidt === UITypes.LastModifiedBy ||
              a.uidt === UITypes.Barcode ||
              isAIPromptCol(a)) &&
            (param.importColumnIds
              ? param.importColumnIds.includes(getEntityIdentifier(a.id))
              : true),
        ),
      );
    }

    elapsedTime(hrTime, 'create LTAR columns', 'importModels');

    // A table whose display value is a link gets it back only now. A V1 belongs-to is created
    // as the pair of its has-many, so its `pv` never reaches `columnAdd`, and the copy would
    // otherwise keep the scalar display value `tableCreate` picked. A display value is a
    // preference, so a link that no longer qualifies here must not fail the whole job.
    for (const data of param.data) {
      // A column duplicate imports one column into a live table, but `data.model.columns`
      // still lists every column — the display value never moved, so leave it alone rather
      // than re-applying it and emitting its hooks, audit rows and broadcasts again.
      if (param.existingModel) break;

      const pvColumn = data.model.columns?.find(
        (c) => c.pv && isLinksOrLTAR(c),
      );
      if (!pvColumn) continue;

      // only a column this import created — `getIdOrExternalId` would fall back to the
      // live column through `externalIdMap`
      const columnId = idMap.get(pvColumn.id);
      if (!columnId) continue;

      try {
        await this.columnsService.columnSetAsPrimary(targetContext, {
          columnId,
          req: param.req,
        });
      } catch (e) {
        this.debugLog(
          `failed to restore link display value for ${data.model.title}: ${e?.message}`,
        );
      }
    }

    const referencedColumnsById = new Map(
      referencedColumnSet.map((col) => [col.id, col]),
    );
    const relatedColumnIdsOf = (col) => {
      const relatedColIds = [];
      if (col.colOptions?.fk_lookup_column_id) {
        relatedColIds.push(col.colOptions.fk_lookup_column_id);
      }
      if (col.colOptions?.fk_rollup_column_id) {
        relatedColIds.push(col.colOptions.fk_rollup_column_id);
      }
      if (col.colOptions?.formula) {
        const colIds = col.colOptions?.formula.match(/(?<=\{\{).*?(?=\}\})/gm);
        if (colIds && colIds.length > 0) {
          relatedColIds.push(
            ...col.colOptions.formula.match(/(?<=\{\{).*?(?=\}\})/gm),
          );
        }
      }
      if (col.colOptions?.fk_qr_value_column_id) {
        relatedColIds.push(col.colOptions.fk_qr_value_column_id);
      }
      if (col.colOptions?.fk_barcode_value_column_id) {
        relatedColIds.push(col.colOptions.fk_barcode_value_column_id);
      }
      return relatedColIds;
    };

    // dependencies first, so no column is created before one it reads
    const sortedReferencedColumnSet = [];
    const visitedColumnIds = new Set<string>();
    const visitReferencedColumn = (col) => {
      // a cycle keeps the order it was found in
      if (visitedColumnIds.has(col.id)) return;
      visitedColumnIds.add(col.id);
      for (const id of relatedColumnIdsOf(col)) {
        const dependency = referencedColumnsById.get(id);
        if (dependency) visitReferencedColumn(dependency);
      }
      sortedReferencedColumnSet.push(col);
    };
    for (const col of referencedColumnSet) visitReferencedColumn(col);
    // create referenced columns
    // sort the column sets to create the system columns first
    for (const col of sortedReferencedColumnSet) {
      col.dt = col.dt ?? sqlUi.getDataTypeForUiType(col).dt;
      const { colOptions, ...flatCol } = col;
      if (col.uidt === UITypes.Lookup) {
        // Skip if relation column or lookup column can't be mapped (e.g., cross-base lookups)
        // but preserve error columns even if references can't be mapped
        if (
          !getIdOrExternalId(colOptions.fk_relation_column_id) ||
          !getIdOrExternalId(colOptions.fk_lookup_column_id)
        ) {
          if (colOptions.error) {
            // NOTE: bypasses `columnsService.columnAdd` (and its `@TraceCommand`)
            // intentionally — `columnAdd` validates references and would throw
            // for an unmapped Lookup. Error-state columns are a degraded
            // outcome of cross-base imports where the lookup target couldn't be
            // resolved; sandbox-replay won't reproduce them, but the original
            // column is already broken so this is acceptable.
            const tableId = getIdOrExternalId(getParentIdentifier(col.id));
            const insertedColumn = await Column.insert(targetContext, {
              ...withoutId(flatCol),
              fk_model_id: tableId,
              fk_relation_column_id: getIdOrExternalId(
                colOptions.fk_relation_column_id,
              ),
              fk_lookup_column_id: getIdOrExternalId(
                colOptions.fk_lookup_column_id,
              ),
              error: colOptions.error,
            });

            if (insertedColumn) {
              idMap.set(col.id, insertedColumn.id);
            }
          } else {
            this.logger.warn(
              `Skipping lookup ${col.id} during import: its link or target field was not imported`,
            );
          }
          continue;
        }
        const freshModelData = (await this.columnsService.columnAdd(
          targetContext,
          {
            tableId: getIdOrExternalId(getParentIdentifier(col.id)),
            column: withoutId({
              ...flatCol,
              ...{
                fk_lookup_column_id: getIdOrExternalId(
                  colOptions.fk_lookup_column_id,
                ),
                fk_relation_column_id: getIdOrExternalId(
                  colOptions.fk_relation_column_id,
                ),
              },
            }) as any,
            req: param.req,
            user: param.user,
            columnWebhookManager: param.columnWebhookManager,
          },
        )) as Model;

        for (const nColumn of freshModelData.columns) {
          if (nColumn.title === col.title) {
            idMap.set(col.id, nColumn.id);
            break;
          }
        }
      } else if (col.uidt === UITypes.Rollup) {
        // See Lookup branch above — same rationale applies here.
        const insertErrored = async (error: string) => {
          const insertedColumn = await Column.insert(targetContext, {
            ...withoutId(flatCol),
            fk_model_id: getIdOrExternalId(getParentIdentifier(col.id)),
            fk_relation_column_id: getIdOrExternalId(
              colOptions.fk_relation_column_id,
            ),
            fk_rollup_column_id: getIdOrExternalId(
              colOptions.fk_rollup_column_id,
            ),
            rollup_function: colOptions.rollup_function,
            rollup_formula: colOptions.rollup_formula,
            parsed_tree: colOptions.parsed_tree,
            error,
          });
          if (insertedColumn) {
            idMap.set(col.id, insertedColumn.id);
          }
        };

        // Skip if relation column or rollup column can't be mapped (e.g., cross-base rollups)
        // but preserve error columns even if references can't be mapped
        if (
          !getIdOrExternalId(colOptions.fk_relation_column_id) ||
          !getIdOrExternalId(colOptions.fk_rollup_column_id)
        ) {
          // a data error isn't a broken definition: stored as one it would
          // never clear, so such a rollup is skipped like a healthy one
          if (colOptions.error && !colOptions.data_error) {
            await insertErrored(colOptions.error);
          } else {
            this.logger.warn(
              `Skipping rollup ${col.id} during import: its link or target field was not imported`,
            );
          }
          continue;
        }
        let freshModelData: Model | Column;
        try {
          freshModelData = await this.columnsService.columnAdd(context, {
            tableId: getIdOrExternalId(getParentIdentifier(col.id)),
            column: {
              ...withoutId(flatCol),
              fk_rollup_column_id: getIdOrExternalId(
                colOptions.fk_rollup_column_id,
              ),
              fk_relation_column_id: getIdOrExternalId(
                colOptions.fk_relation_column_id,
              ),
              rollup_function: colOptions.rollup_function,
              // stored as null on non-formula rollups; ColumnReq wants a string
              rollup_formula: colOptions.rollup_formula ?? undefined,
            },
            req: param.req,
            user: param.user,
            columnWebhookManager: param.columnWebhookManager,
          });
        } catch (e) {
          // an errored formula rollup that still fails keeps its error;
          // one that now validates (e.g. a data error) comes back clean
          if (
            !colOptions.error ||
            !isRollupFormula(colOptions) ||
            !(e instanceof NcBaseErrorv2 || e instanceof NcBaseError)
          ) {
            throw e;
          }
          await insertErrored(e.message);
          continue;
        }

        // the table, unless columnAdd handed back the column itself
        if (!('columns' in freshModelData)) continue;
        for (const nColumn of freshModelData.columns) {
          if (nColumn.title === col.title) {
            idMap.set(col.id, nColumn.id);
            break;
          }
        }
      } else if (col.uidt === UITypes.Formula) {
        const freshModelData = (await this.columnsService.columnAdd(
          targetContext,
          {
            tableId: getIdOrExternalId(getParentIdentifier(col.id)),
            column: withoutId({
              ...flatCol,
              ...{
                formula: colOptions.formula,
                parsed_tree: colOptions.parsed_tree,
                formula_raw: colOptions.formula_raw,
              },
            }) as any,
            req: param.req,
            user: param.user,
            suppressFormulaError: true,
            columnWebhookManager: param.columnWebhookManager,
          },
        )) as Model;

        for (const nColumn of freshModelData.columns) {
          if (nColumn.title === col.title) {
            idMap.set(col.id, nColumn.id);
            break;
          }
        }
      } else if (col.uidt === UITypes.Button) {
        if (base.fk_workspace_id !== colOptions.fk_workspace_id) {
          colOptions.fk_workspace_id = null;
          colOptions.fk_integration_id = null;
          colOptions.model = null;
        }

        const freshModelData = (await this.columnsService.columnAdd(
          targetContext,
          {
            tableId: getIdOrExternalId(getParentIdentifier(col.id)),
            column: withoutId({
              ...flatCol,
              ...{
                formula: colOptions?.formula,
                parsed_tree: colOptions?.parsed_tree,
                formula_raw: colOptions?.formula_raw,
                label: colOptions?.label,
                color: colOptions?.color,
                theme: colOptions?.theme,
                icon: colOptions?.icon,
                type: colOptions?.type,
                fk_webhook_id: getIdOrExternalId(colOptions?.fk_webhook_id),
                output_column_ids: (
                  colOptions?.output_column_ids?.split(',') || []
                )
                  .map((a) => getIdOrExternalId(a))
                  .join(','),
                fk_integration_id: colOptions?.fk_integration_id,
                model: colOptions?.model,
              },
            }) as any,
            req: param.req,
            user: param.user,
            suppressFormulaError: true,
            keepIntegrationBinding: true,
            columnWebhookManager: param.columnWebhookManager,
          },
        )) as Model;

        for (const nColumn of freshModelData.columns) {
          if (nColumn.title === col.title) {
            idMap.set(col.id, nColumn.id);
            break;
          }
        }
      } else if (isAIPromptCol(col)) {
        if (base.fk_workspace_id !== colOptions.fk_workspace_id) {
          colOptions.fk_workspace_id = null;
          colOptions.fk_integration_id = null;
          colOptions.model = null;
        }

        const freshModelData = (await this.columnsService.columnAdd(
          targetContext,
          {
            tableId: getIdOrExternalId(getParentIdentifier(col.id)),
            column: withoutId({
              ...flatCol,
              ...{
                fk_integration_id: colOptions.fk_integration_id,
                model: colOptions.model,
                prompt_raw: colOptions.prompt_raw,
              },
            }) as any,
            req: param.req,
            user: param.user,
            keepIntegrationBinding: true,
            columnWebhookManager: param.columnWebhookManager,
          },
        )) as Model;

        for (const nColumn of freshModelData.columns) {
          if (nColumn.title === col.title) {
            idMap.set(col.id, nColumn.id);
            break;
          }
        }
      } else if (
        col.uidt === UITypes.CreatedTime ||
        col.uidt === UITypes.LastModifiedTime ||
        col.uidt === UITypes.CreatedBy ||
        col.uidt === UITypes.LastModifiedBy
      ) {
        if (col.system) {
          // A *system* LMT/LMB column can also track specific fields, and the
          // duplicate carries its `meta` across — but the target column already
          // exists, so none of the columnAdd path below runs and the junction
          // rows never get written. Without this the copy sits in 'specific'
          // mode with an empty set and reads NULL on every row while the source
          // shows timestamps. Persist the remapped set onto the mapped column.
          const targetColId = getIdOrExternalId(col.id);
          if (
            targetColId &&
            parseProp(flatCol.meta)?.fields_mode === 'specific'
          ) {
            const trackedIds = ((col as any).tracked_field_ids || [])
              .map((a: string) => getIdOrExternalId(a))
              .filter(Boolean);
            if (trackedIds.length) {
              await LmtTrackedField.set(targetContext, targetColId, trackedIds);
            } else {
              this.logger.warn(
                `system LMT/LMB column "${flatCol.title}" imported with an empty tracked set: none of its tracked fields were included in the import`,
              );
            }
          }
          continue;
        }

        // remap the tracked field ids of a field-tracking LMT/LMB column
        // (exported top-level, persisted as junction rows by columnAdd);
        // ids that don't resolve in the target (e.g. partial column import)
        // are dropped
        const importMeta = flatCol.meta;
        let importTrackedFieldIds: string[] | undefined;
        if (parseProp(importMeta)?.fields_mode === 'specific') {
          importTrackedFieldIds = ((col as any).tracked_field_ids || [])
            .map((a: string) => getIdOrExternalId(a))
            .filter(Boolean);
          if (!importTrackedFieldIds.length) {
            // None of the tracked columns made it into this import. Stay in
            // 'specific' mode with an empty set so the column keeps reading
            // NULL, matching the source: degrading to 'all' would make the
            // copy surface the row's updated_at, i.e. edits to fields it was
            // never meant to track.
            this.logger.warn(
              `LMT/LMB column "${flatCol.title}" imported with an empty tracked set: none of its tracked fields were included in the import`,
            );
          }
        }

        const freshModelData = (await this.columnsService.columnAdd(
          targetContext,
          {
            // a fully-unresolved tracked set must not become an all-fields column
            allowEmptyLmtTrackedSet: true,
            tableId: getIdOrExternalId(getParentIdentifier(col.id)),
            column: withoutId({
              ...flatCol,
              meta: importMeta,
              ...(importTrackedFieldIds && {
                tracked_field_ids: importTrackedFieldIds,
              }),
              // provide column_name to avoid ajv error
              // it will be ignored by the service
              column_name: 'system',
              system: false,
            }) as any,
            req: param.req,
            user: param.user,
            columnWebhookManager: param.columnWebhookManager,
          },
        )) as Model;

        for (const nColumn of freshModelData.columns) {
          if (nColumn.title === col.title) {
            idMap.set(col.id, nColumn.id);
            break;
          }
        }
      } else if (col.uidt === UITypes.QrCode) {
        const freshModelData = (await this.columnsService.columnAdd(
          targetContext,
          {
            tableId: getIdOrExternalId(getParentIdentifier(col.id)),
            column: withoutId({
              ...flatCol,
              ...{
                fk_qr_value_column_id: getIdOrExternalId(
                  colOptions.fk_qr_value_column_id,
                ),
                error: colOptions.error,
              },
            }) as any,
            req: param.req,
            user: param.user,
            columnWebhookManager: param.columnWebhookManager,
          },
        )) as Model;

        for (const nColumn of freshModelData.columns) {
          if (nColumn.title === col.title) {
            idMap.set(col.id, nColumn.id);
            break;
          }
        }
      } else if (col.uidt === UITypes.Barcode) {
        flatCol.validate = null;
        const freshModelData = (await this.columnsService.columnAdd(
          targetContext,
          {
            tableId: getIdOrExternalId(getParentIdentifier(col.id)),
            column: withoutId({
              ...flatCol,
              ...{
                fk_barcode_value_column_id: getIdOrExternalId(
                  colOptions.fk_barcode_value_column_id,
                ),
                error: colOptions.error,
              },
            }) as any,
            req: param.req,
            user: param.user,
            columnWebhookManager: param.columnWebhookManager,
          },
        )) as Model;

        for (const nColumn of freshModelData.columns) {
          if (nColumn.title === col.title) {
            idMap.set(col.id, nColumn.id);
            break;
          }
        }
      }
    }

    elapsedTime(hrTime, 'create referenced columns', 'importModels');

    // create views
    // A task rejection is NOT surfaced by onIdle(), so an unguarded throw in
    // here escapes as an unhandledRejection and takes the process down
    // instead of failing the job. Capture the first error, stop queueing,
    // and rethrow once the queue drains (mirrors NcConcurrent).
    const vieProcessQueue = new PQueue({ concurrency: 3 });
    let viewProcessError: unknown;
    for (const data of param.data) {
      if (param.existingModel) break;

      const modelData = data.model;
      const viewsData = data.views;

      const table = tableReferences.get(modelData.id);

      // get default view
      await table.getViews();
      repairCopiedViewTitles(viewsData);
      for (const view of viewsData) {
        const viewTask = vieProcessQueue.add(async () => {
          const viewData = withoutId({
            ...view,
            meta: RowColorViewHelpers.withContext(targetContext).mapMetaColumn({
              meta: view.meta,
              idMap: {
                get: getIdOrExternalId,
              } as any,
            }),
          });
          if (viewData.type === ViewTypes.FORM && viewData.view) {
            viewData.view = await copyFormImages(targetContext, viewData.view, {
              holder: param.attachmentHolder,
              userId: param.user?.id,
            });
          }

          const vw = await this.createView(
            targetContext,
            idMap,
            table,
            viewData,
            table.views,
            param.user,
            param.req,
          );
          if (!vw) {
            if (param.skippedViews && view.lock_type === ViewLockType.Personal)
              param.skippedViews.personal++;
            return;
          }

          idMap.set(view.id, vw.id);

          // create filters
          const filters = view.filter.children;

          for (const fl of filters) {
            const fg = await this.filtersService.filterCreate(targetContext, {
              viewId: vw.id,
              filter: withoutId({
                ...fl,
                fk_parent_column_id: getIdOrExternalId(fl.fk_parent_column_id),
                fk_column_id: getIdOrExternalId(fl.fk_column_id),
                fk_parent_id: getIdOrExternalId(fl.fk_parent_id),
              }),
              user: param.user,
              req: param.req,
            });

            idMap.set(fl.id, fg.id);
          }

          // create sorts
          for (const sr of view.sorts) {
            await this.sortsService.sortCreate(targetContext, {
              viewId: vw.id,
              sort: withoutId({
                ...sr,
                fk_column_id: getIdOrExternalId(sr.fk_column_id),
              }),
              req: param.req,
            });
          }

          // update view columns
          const vwColumns = await this.viewColumnsService.columnList(
            targetContext,
            {
              viewId: vw.id,
            },
          );

          const vwColumnPayloads: Map<string, any> = new Map();

          for (const cl of vwColumns) {
            const fcl = view.columns.find(
              (a) => a.fk_column_id === reverseGet(idMap, cl.fk_column_id),
            );
            if (!fcl) continue;
            // Calendar, Timeline and Gantt all expose per-column
            // bold/italic/underline toggles via the Fields menu. Carry
            // those across on duplicate so the new view inherits the
            // source's formatting.
            const calendarColProperties =
              vw.type === ViewTypes.CALENDAR ||
              vw.type === ViewTypes.TIMELINE ||
              vw.type === ViewTypes.GANTT
                ? {
                    bold: fcl.bold,
                    italic: fcl.italic,
                    underline: fcl.underline,
                  }
                : {};

            vwColumnPayloads.set(cl.fk_column_id, {
              id: cl.fk_column_id,
              show: fcl.show,
              order: fcl.order,
              ...calendarColProperties,
            });
          }

          switch (vw.type) {
            case ViewTypes.GRID:
            case ViewTypes.TIMELINE:
            case ViewTypes.GANTT:
            case ViewTypes.GALLERY:
              for (const cl of vwColumns) {
                const fcl = view.columns.find(
                  (a) => a.fk_column_id === reverseGet(idMap, cl.fk_column_id),
                );
                if (!fcl) continue;
                const { fk_column_id, ...rest } = fcl;
                vwColumnPayloads.set(cl.fk_column_id, {
                  ...vwColumnPayloads.get(cl.fk_column_id),
                  ...withoutNull(rest),
                });
              }
              break;
            case ViewTypes.FORM:
              for (const cl of vwColumns) {
                const fcl = view.columns.find(
                  (a) => a.fk_column_id === reverseGet(idMap, cl.fk_column_id),
                );
                if (!fcl) continue;
                const { fk_column_id, ...rest } = fcl;
                vwColumnPayloads.set(cl.fk_column_id, {
                  ...vwColumnPayloads.get(cl.fk_column_id),
                  ...withoutNull(rest),
                });
              }
              break;
            case ViewTypes.KANBAN:
            case ViewTypes.CALENDAR:
              break;
          }

          await this.viewColumnsService.columnsUpdate(targetContext, {
            viewId: vw.id,
            columns: Array.from(vwColumnPayloads.values()),
            req: param.req,
          });

          // fix view order (view insert will always put it at the end)
          if (view.order !== vw.order) {
            await this.viewsService.viewUpdate(targetContext, {
              viewId: vw.id,
              view: {
                order: view.order,
              },
              req: param.req,
            });
          }

          elapsedTime(
            hrTime,
            'view created for view: ' + vw.id,
            'importModels',
          );
        });

        viewTask.catch((e) => {
          viewProcessError ??= e;
          vieProcessQueue.clear();
        });
      }
    }
    await vieProcessQueue.onIdle();
    if (viewProcessError) throw viewProcessError;

    // create row color info. These rows skip the models' guards and the
    // payload can come from a request body, so a condition must belong to a
    // view created here, and a filter to one of those conditions (its parent
    // too) with no other owner, e.g. an RLS policy.
    for (const data of param.data) {
      if (param.existingModel) break;
      const viewIds = new Set(
        (data.views ?? []).map((v) => idMap.get(v.id)).filter(Boolean),
      );
      const conditions = (data.rowColorConditions?.rowColorConditions ?? [])
        .map((rc) => ({
          ...rc,
          fk_view_id: getIdOrExternalId(rc.fk_view_id),
        }))
        .filter((rc) => viewIds.has(rc.fk_view_id));
      if (conditions.length > 0) {
        await ncMeta.bulkMetaInsert(
          targetContext.workspace_id,
          targetContext.base_id,
          MetaTable.ROW_COLOR_CONDITIONS,
          conditions,
        );
      }

      const conditionIds = new Set(
        conditions.map((rc) => rc.id).filter(Boolean),
      );
      const candidates = (data.rowColorConditions?.filters ?? []).filter(
        (flt) => flt?.id && conditionIds.has(flt.fk_row_color_condition_id),
      );
      const accepted = new Map<string, any>();
      for (let grew = true; grew; ) {
        grew = false;
        for (const flt of candidates) {
          if (accepted.has(flt.id)) continue;
          if (
            flt.fk_parent_id &&
            accepted.get(flt.fk_parent_id)?.fk_row_color_condition_id !==
              flt.fk_row_color_condition_id
          ) {
            continue;
          }
          accepted.set(flt.id, flt);
          grew = true;
        }
      }
      if (accepted.size > 0) {
        await ncMeta.bulkMetaInsert(
          targetContext.workspace_id,
          targetContext.base_id,
          MetaTable.FILTER_EXP,
          [...accepted.values()].map((flt) => ({
            ...extractProps(flt, [
              'id',
              'fk_row_color_condition_id',
              'fk_parent_id',
              'fk_value_col_id',
              'comparison_op',
              'comparison_sub_op',
              'value',
              'is_group',
              'logical_op',
              'source_id',
              'order',
              'meta',
              'enabled',
            ]),
            fk_column_id: getIdOrExternalId(flt.fk_column_id),
          })),
        );
      }
    }

    elapsedTime(hrTime, 'create views', 'importModels');

    // create hook filters for hooks
    for (const data of param.data) {
      if (param.existingModel) break;
      if (!data?.hooks) break;
      const hookData = data.hooks;

      for (const hook of hookData) {
        const { filters } = hook;
        // Refused above.
        if (!getIdOrExternalId(hook.id)) continue;

        // create filters
        for (const fl of filters) {
          const fg = await this.filtersService.hookFilterCreate(targetContext, {
            hookId: getIdOrExternalId(hook.id),
            filter: withoutId({
              ...fl,
              fk_column_id: getIdOrExternalId(fl.fk_column_id),
              fk_parent_id: getIdOrExternalId(fl.fk_parent_id),
            }),
            user: param.user,
            req: param.req,
          });

          idMap.set(fl.id, fg.id);
        }
      }
    }

    elapsedTime(hrTime, 'create hooks', 'importModels');

    // create permissions
    for (const data of param.data) {
      if (param.existingModel) break;
      if (!data?.permissions) break;
      await this.importPermissions(targetContext, {
        permissions: data.permissions,
        getIdOrExternalId,
        req: param.req,
      });
    }

    // create link filter, triggers at the end since it requires all columns to be created
    for (const ltarFilterCreateCbk of ltarFilterCreateCbks) {
      await ltarFilterCreateCbk();
    }

    elapsedTime(hrTime, 'create link filters', 'importModels');

    for (const { hook, fieldIds } of pendingHookFields) {
      const trigger_fields = fieldIds
        .map((id) => getIdOrExternalId(id))
        .filter(Boolean);
      await Hook.update(targetContext, hook.id, {
        version: hook.version,
        operation: hook.operation,
        trigger_fields,
        // Without its fields it would no longer fire for what it was set to.
        ...(trigger_fields.length ? {} : { active: false }),
      });
    }

    for (const { commentId, columnId } of pendingCommentColumns) {
      const newColumnId = idMap.get(columnId);
      if (newColumnId) {
        await Comment.setColumn(targetContext, commentId, newColumnId);
      }
    }

    return idMap;
  }

  async createView(
    context: NcContext,
    idMap: Map<string, string>,
    md: Model,
    vw: Partial<View>,
    views: View[],
    user: UserType,
    req: NcRequest,
  ): Promise<View> {
    if ((vw as any)?.is_default) {
      const view = views?.[0];
      if (view) {
        // update meta and coloring mode to default view
        await View.update(
          context,
          view.id,
          extractProps(vw, [
            'title',
            'show_system_fields',
            'meta',
            'expanded_record_mode',
            'row_coloring_mode',
            'attachment_mode_column_id',
          ]),
        );
        const gridData = withoutNull(vw.view);
        if (gridData) {
          await this.gridsService.gridViewUpdate(context, {
            viewId: view.id,
            grid: gridData,
            req,
          });
        }
      }
      return view;
    }

    switch (vw.type) {
      case ViewTypes.GRID: {
        const gview = await this.gridsService.gridViewCreate(context, {
          tableId: md.id,
          grid: vw as ViewCreateReqType,
          ownedBy: vw.owned_by,
          req,
        });
        const gridData = withoutNull(vw.view);
        if (gridData) {
          await this.gridsService.gridViewUpdate(context, {
            viewId: gview.id,
            grid: gridData,
            req,
          });
        }
        return gview;
      }
      case ViewTypes.FORM: {
        const fview = await this.formsService.formViewCreate(context, {
          tableId: md.id,
          body: vw as ViewCreateReqType,
          user,
          ownedBy: vw.owned_by,
          req,
        });
        const formData = withoutNull(vw.view);
        if (formData) {
          await this.formsService.formViewUpdate(context, {
            formViewId: fview.id,
            form: formData,
            req,
          });
        }
        return fview;
      }
      case ViewTypes.CALENDAR: {
        // `vw.view` is absent for calendar views orphaned by the old insert
        // path (view row with no CALENDAR_VIEW row), so both the sub-object
        // and the range are optional here.
        const calendarRange = (
          (vw.view as CalendarView)?.calendar_range ?? []
        ).map((a) => ({
          fk_from_column_id: idMap.get(a.fk_from_column_id),
          fk_to_column_id: idMap.get((a as any).fk_to_column_id),
          label: a.label,
        }));

        return await this.calendarsService.calendarViewCreate(context, {
          tableId: md.id,
          ownedBy: vw.owned_by,
          calendar: {
            ...vw,
            calendar_range: calendarRange,
          } as ViewCreateReqType,
          user,
          req,
        });
      }
      case ViewTypes.GALLERY: {
        const glview = await this.galleriesService.galleryViewCreate(context, {
          tableId: md.id,
          ownedBy: vw.owned_by,
          gallery: vw as ViewCreateReqType,
          user,
          req,
        });
        const galleryData = withoutNull(vw.view);
        if (galleryData) {
          for (const [k, v] of Object.entries(galleryData)) {
            switch (k) {
              case 'fk_cover_image_col_id':
                galleryData[k] = idMap.get(v as string) ?? null;
                break;
            }
          }
          await this.galleriesService.galleryViewUpdate(context, {
            galleryViewId: glview.id,
            gallery: galleryData,
            req,
          });
        }
        return glview;
      }
      case ViewTypes.KANBAN: {
        const kview = await this.kanbansService.kanbanViewCreate(context, {
          tableId: md.id,
          ownedBy: vw.owned_by,
          kanban: vw as ViewCreateReqType,
          user,
          req,
        });
        const kanbanData = withoutNull(vw.view);
        if (kanbanData) {
          const grpCol = await Column.get(context, {
            source_id: md.source_id,
            colId: idMap.get(kanbanData['fk_grp_col_id']),
          });
          for (const [k, v] of Object.entries(kanbanData)) {
            switch (k) {
              case 'fk_grp_col_id':
              case 'fk_cover_image_col_id':
              case 'fk_summary_col_id':
                kanbanData[k] = idMap.get(v as string) ?? null;
                break;
              case 'meta': {
                const meta = {};
                for (const [mk, mv] of Object.entries(v as any)) {
                  // copy non-array meta as it is
                  if (!Array.isArray(mv)) {
                    meta[mk] = mv;
                    continue;
                  }

                  const tempVal = [];
                  for (const vl of mv as any) {
                    if (vl.fk_column_id) {
                      // check if the option is still exists on field option
                      // currently any modification on field option
                      // is not reflected yet to kanban view
                      const metaValueOption = grpCol.colOptions?.options?.find(
                        (el) => el.title === vl.title,
                      );
                      if (!metaValueOption) {
                        continue;
                      }
                      const id = metaValueOption.id;
                      tempVal.push({
                        ...vl,
                        fk_column_id: idMap.get(vl.fk_column_id),
                        id,
                      });
                    } else {
                      delete vl.fk_column_id;
                      tempVal.push({
                        ...vl,
                        id: 'uncategorized',
                      });
                    }
                  }
                  // TODO (optional): check grpCol.colOptions.options not exists in tempVal
                  // and generate that

                  meta[idMap.get(mk)] = tempVal;
                }
                kanbanData[k] = meta;
                break;
              }
            }
          }
          // A summary over a field that didn't come across is dropped, not fatal.
          if (
            kanbanData['summary_fn'] &&
            kanbanData['summary_fn'] !== KANBAN_SUMMARY_COUNT &&
            !kanbanData['fk_summary_col_id']
          ) {
            Object.assign(kanbanData, kanbanSummaryToView(null));
          }
          // A board stacked by a field it can't use (e.g. a junction link on a non-Postgres
          // source) comes across without a stacking field rather than failing the job.
          if (
            await this.kanbansService.getStackFieldError(
              context,
              md,
              kanbanData['fk_grp_col_id'],
            )
          ) {
            kanbanData['fk_grp_col_id'] = null;
          }
          await this.kanbansService.kanbanViewUpdate(context, {
            kanbanViewId: kview.id,
            kanban: kanbanData,
            req,
          });
        }
        return kview;
      }
      case ViewTypes.MAP: {
        const mview = await this.mapsService.mapViewCreate(context, {
          tableId: md.id,
          ownedBy: vw.owned_by,
          map: vw as ViewCreateReqType,
          user,
          req,
        });
        const geoColId = idMap.get(
          (vw.view as Partial<MapView>)?.fk_geo_data_col_id,
        );
        if (geoColId) {
          await this.mapsService.mapViewUpdate(context, {
            mapViewId: mview.id,
            map: { fk_geo_data_col_id: geoColId },
            req,
          });
        }
        return mview;
      }
    }

    return null;
  }

  /**
   * Realign a Postgres target's auto-increment (serial) sequences with the
   * imported data.
   *
   * The importer inserts rows with their original ids (to keep relationships
   * intact). Postgres only advances a serial's sequence when *it* generates the
   * value — an explicit id does not bump it — so after an import the sequence
   * is left at its old position and the next user insert reuses a low id and
   * fails with a duplicate-key error (the "id increment" issue reported on
   * SQLite/MySQL -> Postgres migrations). Set each auto-increment column's
   * sequence to `MAX(id)` so the next generated id is `MAX(id) + 1`.
   *
   * Works for any source. No-op for non-pg targets, non-ai columns, and empty
   * tables. Best-effort: a failure on one column is logged, not fatal.
   */
  private async resetPgAutoIncrementSequences(
    context: NcContext,
    model: Model,
    source: Source,
  ) {
    if (source.type !== 'pg') return;

    await model.getColumns();
    const aiColumns = model.columns.filter((c) => c.ai);
    if (!aiColumns.length) return;

    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: null,
      dbDriver: await NcConnectionMgrv2.get(source),
    });
    const sqlClient = await NcConnectionMgrv2.getSqlClient(source);
    const tnPath = baseModel.getTnPath(model.table_name);

    for (const col of aiColumns) {
      try {
        const maxRes = await sqlClient.raw(`SELECT MAX(??) AS max FROM ??;`, [
          col.column_name,
          tnPath,
        ]);
        const maxId = maxRes?.rows?.[0]?.max;

        // empty table -> leave the sequence at its default (next id = 1)
        if (maxId === null || maxId === undefined) continue;

        await sqlClient.raw(`SELECT setval(pg_get_serial_sequence(?, ?), ?);`, [
          pgRegclassText(tnPath),
          col.column_name,
          maxId,
        ]);
      } catch (e) {
        this.logger.warn(
          `Failed to reset pg sequence for ${model.table_name}.${col.column_name}: ${e.message}`,
        );
      }
    }
  }

  importDataFromCsvStream(
    context: NcContext,
    param: {
      idMap: Map<string, string>;
      dataStream: Readable;
      destProject: Base;
      destBase: Source;
      destModel: Model;
      req: any;
      skipDuplicates?: boolean;
      // Rows skip the write-time check, so each attachment must already be held here; null trusts them.
      attachmentHolder: AttachmentHolder | null;
      // cross-domain import: re-host each attachment cell's files into the
      // destination storage. Returns the rewritten attachment array. When
      // omitted (same-domain / migrate), attachment cells are written verbatim.
      rehostAttachment?: (items: any[]) => Promise<any[]>;
      // Keep the rows' system CreatedTime/LastModifiedTime (snapshots, migrate).
      keepSystemTimestamps?: boolean;
      // Keep system CreatedBy/LastModifiedBy: email -> id of the users they may
      // name here. Anyone else becomes null (migrate only).
      systemUserIds?: Map<string, string>;
      // Hold the source stream back while a batch is written, so what is still
      // unread stays countable in it.
      pauseSource?: boolean;
    },
  ): Promise<void> {
    const {
      idMap,
      dataStream,
      destBase,
      destProject,
      destModel,
      req,
      skipDuplicates = false,
      rehostAttachment,
    } = param;

    const dataHashSet: Set<string> = new Set();
    const headers: string[] = [];
    const systemUserCols = new Set<string>();
    // destination column_names that are Attachment type (for re-hosting)
    const attachmentCols = new Set<string>();
    // SmartText column_name → column, for re-hosting the images in its markdown
    const smartTextCols = new Map<string, Column>();
    // re-hosted SmartText image paths per column id, held once the rows land
    const rehostedImagePaths = new Map<string, Set<string>>();
    let chunk = [];

    let attachmentColumns: string[] | undefined;
    const dropAttachments = async (rows: Record<string, unknown>[]) => {
      if (!param.attachmentHolder) return;
      if (!attachmentColumns) {
        const checkedIds = param.attachmentHolder.columnIds?.map((id) =>
          findWithIdentifier(idMap, id),
        );
        attachmentColumns = (await destModel.getColumns())
          .filter(
            (column) =>
              column.uidt === UITypes.Attachment &&
              (!checkedIds || checkedIds.includes(column.id)),
          )
          .map((column) => column.column_name);
      }
      const dropped = await dropUnheldAttachments(
        rows,
        attachmentColumns,
        param.attachmentHolder,
      );
      if (dropped) {
        this.logger.warn(
          `Dropped ${dropped} attachment(s) not held by base ${param.attachmentHolder.baseId} importing ${destModel.id}`,
        );
        param.attachmentHolder.dropped.add(
          'attachment',
          dropped,
          destModel.title,
        );
      }
    };

    // Re-host attachment files for a chunk before insert (cross-domain only).
    const rehostChunkAttachments = async (rows: any[]) => {
      if (!rehostAttachment) return;
      for (const [colName, column] of smartTextCols) {
        for (const row of rows) {
          if (typeof row[colName] !== 'string') continue;
          const { markdown, paths } = await rehostSmartTextImages(
            row[colName],
            rehostAttachment,
          );
          row[colName] = markdown;
          if (!paths.length) continue;
          if (!rehostedImagePaths.has(column.id)) {
            rehostedImagePaths.set(column.id, new Set());
          }
          paths.forEach((path) => rehostedImagePaths.get(column.id).add(path));
        }
      }
      if (!attachmentCols.size) return;
      const queue = new PQueue({ concurrency: 8 });
      const tasks: Promise<void>[] = [];
      for (const row of rows) {
        for (const colName of attachmentCols) {
          const val = row[colName];
          if (!val) continue;
          let items: any[];
          try {
            items = typeof val === 'string' ? JSON.parse(val) : val;
          } catch {
            continue;
          }
          if (!Array.isArray(items) || !items.length) continue;
          tasks.push(
            queue.add(async () => {
              row[colName] = JSON.stringify(await rehostAttachment(items));
            }),
          );
        }
      }
      await Promise.all(tasks);
    };

    // Pausing the parser alone leaves its input flowing into its own queue.
    const pause = (parser: papaparse.Parser) => {
      parser.pause();
      if (param.pauseSource) dataStream.pause();
    };
    // The source first: resuming the parser can pause both again.
    const resume = (parser: papaparse.Parser) => {
      if (param.pauseSource) dataStream.resume();
      parser.resume();
    };

    return new Promise((resolve, reject) => {
      papaparse.parse(dataStream, {
        newline: '\r\n',
        // A source stream destroyed mid-table must settle this, not hang it.
        error: (e) => reject(e),
        step: async (results, parser) => {
          if (!headers.length) {
            pause(parser);
            for (const header of results.data as any) {
              const id = idMap.get(header);
              if (id) {
                const col = await Column.get(context, {
                  source_id: destBase.id,
                  colId: id,
                });
                if (col) {
                  if (
                    col.colOptions?.type === RelationTypes.BELONGS_TO ||
                    (col.colOptions?.type === RelationTypes.ONE_TO_ONE &&
                      col.meta?.bt)
                  ) {
                    const childCol = await Column.get(context, {
                      source_id: destBase.id,
                      colId: col.colOptions.fk_child_column_id,
                    });
                    if (childCol) {
                      headers.push(childCol.column_name);
                    } else {
                      headers.push(null);
                      this.debugLog(
                        `child column not found (${col.colOptions.fk_child_column_id})`,
                      );
                    }
                  } else {
                    headers.push(col.column_name);
                    if (
                      param.systemUserIds &&
                      col.system &&
                      isCreatedOrLastModifiedByCol(col)
                    ) {
                      systemUserCols.add(col.column_name);
                    }
                    if (col.uidt === UITypes.Attachment) {
                      attachmentCols.add(col.column_name);
                    } else if (isSmartText(col)) {
                      smartTextCols.set(col.column_name, col);
                    }
                  }
                } else {
                  headers.push(null);
                  this.debugLog(`column not found (${id})`);
                }
              } else {
                headers.push(null);
                this.debugLog(`id not found (${header})`);
              }
            }
            resume(parser);
          } else {
            if (results.errors.length === 0) {
              const row = {};
              for (let i = 0; i < headers.length; i++) {
                if (headers[i]) {
                  if (results.data[i] !== '') {
                    if (results.data[i] === '__nc_empty_string__') {
                      row[headers[i]] = '';
                    } else {
                      row[headers[i]] = results.data[i];
                    }
                  }
                }
              }

              for (const name of systemUserCols) {
                row[name] =
                  param.systemUserIds.get(
                    String(row[name] ?? '').toLowerCase(),
                  ) ?? null;
              }

              if (skipDuplicates) {
                // check if the row already exists
                const rowHash = hash(row);
                if (!dataHashSet.has(rowHash)) {
                  dataHashSet.add(rowHash);
                  chunk.push(row);
                }
              } else {
                chunk.push(row);
              }

              if (chunk.length >= IMPORT_BATCH_SIZE) {
                pause(parser);
                try {
                  await rehostChunkAttachments(chunk);
                  await dropAttachments(chunk);
                  await this.bulkDataService.bulkDataInsert(context, {
                    baseName: destProject.id,
                    tableName: destModel.id,
                    body: chunk,
                    cookie: req,
                    chunkSize: chunk.length + 1,
                    foreign_key_checks: !!destBase.isMeta(),
                    raw: true,
                    // Row copy, not a user write — no webhooks, workflows or audit.
                    skip_hooks: true,
                    // this is to avoid skipping autoincrement column
                    undo: true,
                    // import/duplication copies rows verbatim — not user field
                    // edits — so bypass per-field edit-permission enforcement
                    skipPermissionCheck: true,
                    // attachments are carried over from the source base, so
                    // they belong to neither the destination base nor (in
                    // general) the acting user — the ownership check can never
                    // pass here; dropAttachments checks them against the holder
                    skipAttachmentOwnershipCheck: true,
                    keepSystemTimestamps: param.keepSystemTimestamps,
                    keepSystemUsers: !!param.systemUserIds,
                    skipPayloadLimit: true,
                  });
                } catch (e) {
                  // stop the stream
                  parser.abort();
                  reject(e);
                  return;
                }
                chunk = [];
                resume(parser);
              }
            }
          }
        },
        complete: async () => {
          if (chunk.length > 0) {
            try {
              await rehostChunkAttachments(chunk);
              await dropAttachments(chunk);
              await this.bulkDataService.bulkDataInsert(context, {
                baseName: destProject.id,
                tableName: destModel.id,
                body: chunk,
                cookie: req,
                chunkSize: chunk.length + 1,
                foreign_key_checks: !!destBase.isMeta(),
                raw: true,
                // Row copy, not a user write — no webhooks, workflows or audit.
                skip_hooks: true,
                // this is to avoid skipping autoincrement column
                undo: true,
                // import/duplication copies rows verbatim — not user field
                // edits — so bypass per-field edit-permission enforcement
                skipPermissionCheck: true,
                // see the chunked insert above
                skipAttachmentOwnershipCheck: true,
                keepSystemTimestamps: param.keepSystemTimestamps,
                keepSystemUsers: !!param.systemUserIds,
                skipPayloadLimit: true,
              });
            } catch (e) {
              // stop the stream
              reject(e);
              return;
            }
            chunk = [];
          }

          // The rows skipped the write that holds SmartText images, so the
          // re-hosted ones are held for their column here.
          try {
            const storage = rehostedImagePaths.size
              ? (await NcPluginMgrv2.storageAdapter()).name
              : undefined;
            for (const [columnId, paths] of rehostedImagePaths) {
              await FileReference.bulkInsert(
                context,
                [...paths].map((fileUrl) => ({
                  storage,
                  file_url: fileUrl,
                  file_size: 0,
                  fk_user_id: req?.user?.id ?? 'anonymous',
                  source_id: destBase.id,
                  fk_model_id: destModel.id,
                  fk_column_id: columnId,
                  is_external: !destBase.isMeta(),
                })),
              );
            }
          } catch (e) {
            reject(e);
            return;
          }

          // Rows were imported with their original ids, which does NOT advance
          // a pg serial sequence — realign it with the data just written so the
          // next user insert gets MAX(id)+1 instead of colliding on a low id.
          // Best-effort; never fail the import over a sequence reset.
          try {
            await this.resetPgAutoIncrementSequences(
              context,
              destModel,
              destBase,
            );
          } catch (e) {
            this.debugLog(e);
          }

          resolve(null);
        },
      });
    });
  }

  // import links and return handled links
  async importLinkFromCsvStream(
    context: NcContext,
    param: {
      idMap: Map<string, string>;
      linkStream: Readable;
      destProject: Base;
      destBase: Source;
      handledLinks: string[];
      pauseSource?: boolean;
    },
  ): Promise<string[]> {
    const { idMap, linkStream, destBase, destProject, handledLinks } = param;

    const lChunks: Record<string, any[]> = {}; // fk_mm_model_id: { rowId, childId }[]

    const insertChunks = async () => {
      for (const [k, v] of Object.entries(lChunks)) {
        try {
          if (v.length === 0) continue;
          await this.bulkDataService.bulkDataInsert(context, {
            baseName: destProject.id,
            tableName: k,
            body: v,
            cookie: null,
            chunkSize: IMPORT_BATCH_SIZE,
            foreign_key_checks: !!destBase.isMeta(),
            raw: true,
            // Junction row copy, not a user write — no webhooks or audit.
            skip_hooks: true,
            // this is to avoid skipping autoincrement column
            undo: true,
            // Junction rows are an internal link copy, not user edits. The null
            // cookie already makes beforeBulkInsert's permission check inert, but
            // declare the bypass explicitly (matching the data copy above) so the
            // guarantee survives if a real cookie is ever threaded here.
            skipPermissionCheck: true,
            skipPayloadLimit: true,
          });
          lChunks[k] = [];
        } catch (e) {
          this.logger.error(e);
          throw e;
        }
      }
    };

    let headersFound = false;

    let childIndex = -1;
    let parentIndex = -1;
    let columnIndex = -1;
    let headerLength = 0;

    const mmColumns: Record<string, Column> = {};
    const mmParentChild: any = {};

    // Pausing the parser alone leaves its input flowing into its own queue.
    const pause = (parser: papaparse.Parser) => {
      parser.pause();
      if (param.pauseSource) linkStream.pause();
    };
    // The source first: resuming the parser can pause both again.
    const resume = (parser: papaparse.Parser) => {
      if (param.pauseSource) linkStream.resume();
      parser.resume();
    };

    return new Promise((resolve, reject) => {
      papaparse.parse<string[]>(linkStream, {
        error: (e) => reject(e),
        newline: '\r\n',
        step: async (results, parser) => {
          if (!headersFound) {
            for (const [i, header] of Object.entries(results.data)) {
              if (header === 'child') {
                childIndex = parseInt(i);
              } else if (header === 'parent') {
                parentIndex = parseInt(i);
              } else if (header === 'column') {
                columnIndex = parseInt(i);
              }
            }
            headerLength = results.data.length;
            headersFound = true;
          } else {
            if (results.errors.length === 0) {
              // Older exporters gave each junction its own row width under one
              // header, always ending in column, child, parent: index from the end.
              const shift = results.data.length - headerLength;
              const child = results.data[childIndex + shift];
              const parent = results.data[parentIndex + shift];
              const columnId = results.data[columnIndex + shift];
              if (child && parent && columnId) {
                if (mmColumns[columnId]) {
                  // push to chunk
                  const mmModelId =
                    mmColumns[columnId].colOptions.fk_mm_model_id;
                  const mm = mmParentChild[mmModelId];
                  lChunks[mmModelId].push({
                    [mm.parent]: parent,
                    [mm.child]: child,
                  });

                  if (lChunks[mmModelId].length >= IMPORT_BATCH_SIZE) {
                    pause(parser);
                    try {
                      await insertChunks();
                    } catch (e) {
                      parser.abort();
                      reject(e);
                      return;
                    }
                    resume(parser);
                  }
                } else {
                  // get column for the first time
                  pause(parser);

                  try {
                    await insertChunks();
                  } catch (e) {
                    parser.abort();
                    reject(e);
                    return;
                  }

                  const col = await Column.get(context, {
                    source_id: destBase.id,
                    colId: findWithIdentifier(idMap, columnId),
                  });

                  if (col) {
                    const colOptions =
                      await col.getColOptions<LinkToAnotherRecordColumn>();

                    const vChildCol = await colOptions.getMMChildColumn();
                    const vParentCol = await colOptions.getMMParentColumn();

                    mmParentChild[col.colOptions.fk_mm_model_id] = {
                      parent: vParentCol.column_name,
                      child: vChildCol.column_name,
                    };

                    mmColumns[columnId] = col;

                    handledLinks.push(col.colOptions.fk_mm_model_id);

                    const mmModelId = col.colOptions.fk_mm_model_id;

                    // create chunk
                    lChunks[mmModelId] = [];

                    // push to chunk
                    const mm = mmParentChild[mmModelId];
                    lChunks[mmModelId].push({
                      [mm.parent]: parent,
                      [mm.child]: child,
                    });
                  } else {
                    this.debugLog(`column not found (${columnId})`);
                  }

                  resume(parser);
                }
              }
            }
          }
        },
        complete: async () => {
          try {
            await insertChunks();
          } catch (e) {
            reject(e);
            return;
          }
          resolve(handledLinks);
        },
      });
    });
  }
}
