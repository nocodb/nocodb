import { Readable } from 'stream';
import papaparse from 'papaparse';
import debug from 'debug';
import {
  AppEvents,
  isAIPromptCol,
  isLinksOrLTAR,
  isVirtualCol,
  NOCO_SERVICE_USERS,
  parseProp,
  RelationTypes,
  ServiceUserType,
  UITypes,
} from 'nocodb-sdk';
import { Injectable, Logger, NotImplementedException } from '@nestjs/common';
import { Job } from 'bull';
import type { NcContext, NcRequest } from '~/interface/config';
import type {
  DuplicateBaseJobData,
  DuplicateColumnJobData,
  DuplicateModelJobData,
} from '~/interface/Jobs';
import type { NocoHrTime } from '~/modules/jobs/helpers';
import { ColumnWebhookManagerBuilder } from '~/utils/column-webhook-manager';
import { Base, Column, Model, Source } from '~/models';
import { BasesService } from '~/services/bases.service';
import {
  DroppedAttachments,
  findWithIdentifier,
  generateUniqueName,
  holdCopiedSmartTextImages,
  type SkippedViews,
  sourceAttachmentHolder,
} from '~/helpers/exportImportHelpers';
import { BulkDataAliasService } from '~/services/bulk-data-alias.service';
import { ColumnsService } from '~/services/columns.service';
import { JobTypes } from '~/interface/Jobs';
import { elapsedTime, initTime } from '~/modules/jobs/helpers';
import { ExportService } from '~/modules/jobs/jobs/export-import/export.service';
import {
  IMPORT_BATCH_SIZE,
  ImportService,
} from '~/modules/jobs/jobs/export-import/import.service';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { TablesService } from '~/services/tables.service';
import { TelemetryService } from '~/services/telemetry.service';
import { DuplicateModelUtils } from '~/utils/duplicate-model.utils';
import { hasTableVisibilityAccess } from '~/helpers/tableHelpers';
import { Untraced } from '~/decorators/trace-command.decorator';
import { NcError } from '~/helpers/catchError';
import { runWithSearchIndexDeferred } from '~/db/search/searchIndexScope';
import { rebuildSearchIndexFields } from '~/db/search/searchIndexSync';

@Injectable()
export class DuplicateProcessor {
  protected readonly debugLog = debug('nc:jobs:duplicate');
  protected readonly logger = new Logger(DuplicateProcessor.name);

  constructor(
    protected readonly exportService: ExportService,
    protected readonly importService: ImportService,
    protected readonly projectsService: BasesService,
    protected readonly bulkDataService: BulkDataAliasService,
    protected readonly columnsService: ColumnsService,
    protected readonly appHooksService: AppHooksService,
    protected readonly tablesService: TablesService,
    protected readonly telemetryService: TelemetryService,
  ) {}

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  protected async handleDuplicateDifferentWs(params: {
    sourceBase: Base; // Base to duplicate
    targetBase: Base; // Base to duplicate to
    dataSource: Source; // Data source to duplicate from
    req: NcRequest;
    context: NcContext; // Context of the base to duplicate
    targetContext?: NcContext; // Context of the base to duplicate to
    options: {
      excludeData?: boolean;
      excludeHooks?: boolean;
      excludeViews?: boolean;
      excludeComments?: boolean;
      excludeDashboards?: boolean;
      excludeInterfaces?: boolean;
      excludeWorkflows?: boolean;
    };
  }) {
    throw new NotImplementedException();
  }

  // Runs before anything dereferences the bases: a base fetched with the wrong
  // context or deleted mid-job arrives here as undefined.
  protected assertDuplicateBases({
    sourceBase,
    targetBase,
  }: {
    sourceBase?: Base;
    targetBase?: Base;
  }) {
    if (!sourceBase) NcError.notFound('Source base not found');
    if (!targetBase) NcError.notFound('Target base not found');
  }

  @Untraced()
  async duplicateBaseJob({
    sourceBase,
    targetBase,
    dataSource,
    req,
    context,
    options,
    operation,
    targetContext: _targetContext,
    droppedAttachments = new DroppedAttachments(),
    skippedViews,
  }: {
    sourceBase: Base; // Base to duplicate
    targetBase: Base; // Base to duplicate to
    dataSource: Source; // Data source to duplicate from
    req: NcRequest;
    context: NcContext; // Context of the base to duplicate
    targetContext?: NcContext; // Context of the base to duplicate to
    options: {
      excludeData?: boolean;
      excludeHooks?: boolean;
      excludeViews?: boolean;
      excludeComments?: boolean;
      excludeUsers?: boolean;
      excludeScripts?: boolean;
      excludeDashboards?: boolean;
      excludeInterfaces?: boolean;
      excludeWorkflows?: boolean;
      excludeDocuments?: boolean;
      excludePermissions?: boolean;
    };
    operation: JobTypes;
    // Files an external source's rows name that its base doesn't hold are left out and counted here.
    droppedAttachments?: DroppedAttachments;
    skippedViews?: SkippedViews;
  }) {
    this.assertDuplicateBases({ sourceBase, targetBase });

    const hrTime = initTime();

    const targetContext = _targetContext ?? {
      workspace_id: targetBase.fk_workspace_id,
      base_id: targetBase.id,
    };

    try {
      if (
        [JobTypes.DuplicateBase, JobTypes.RestoreSnapshot].includes(
          operation,
        ) &&
        targetContext.workspace_id !== sourceBase.fk_workspace_id
      ) {
        await this.handleDuplicateDifferentWs({
          sourceBase,
          targetBase,
          dataSource,
          req,
          context,
          targetContext,
          options,
        });
      }

      if (!dataSource) NcError.notFound('Source not found');

      const user = (req as any).user;

      const filteredModels = (await dataSource.getModels()).filter(
        (m) => m.source_id === dataSource.id && !m.mm && m.type === 'table',
      );

      const models: Model[] = [];
      for (const model of filteredModels) {
        if (await hasTableVisibilityAccess(context, model.id, user)) {
          models.push(model);
        }
      }

      const { serializedModels: exportedModels, idMap: exportModelMap } =
        await this.exportService.serializeModels(context, {
          modelIds: models.map((m) => m.id),
          ...options,
        });

      elapsedTime(
        hrTime,
        `serialize models schema for ${dataSource.base_id}::${dataSource.id}`,
        operation,
      );

      let exportedScripts = null;
      if (!options?.excludeScripts) {
        exportedScripts = await this.exportService.serializeScripts(context);

        elapsedTime(
          hrTime,
          `serialize scripts schema for ${dataSource.base_id}`,
          operation,
        );
      }

      let exportedWorkflows = null;

      if (!options.excludeWorkflows) {
        exportedWorkflows = await this.exportService.serializeWorkflows(
          context,
          {
            idMap: exportModelMap,
          },
          req,
        );

        elapsedTime(
          hrTime,
          `serialize workflows schema for ${dataSource.base_id}`,
          operation,
        );
      }

      let exportedDocuments = null;

      if (!options?.excludeDocuments) {
        exportedDocuments = await this.exportService.serializeDocuments(
          context,
        );

        elapsedTime(
          hrTime,
          `serialize documents for ${dataSource.base_id}`,
          operation,
        );
      }

      let exportedDashboards = null;

      if (!options.excludeDashboards) {
        exportedDashboards = await this.exportService.serializeDashboards(
          context,
          {
            idMap: exportModelMap,
          },
          req,
        );

        elapsedTime(
          hrTime,
          `serialize dashboards schema for ${dataSource.base_id}`,
          operation,
        );
      }

      // Interfaces are serialized last: their page configs reference models,
      // columns and views, so every alias must already be in the map.
      const exportedInterfaces = options.excludeInterfaces
        ? []
        : await this.exportService.serializeInterfaces(context, {
            idMap: exportModelMap,
            req,
            excludePermissions: options.excludePermissions,
          });

      elapsedTime(
        hrTime,
        `serialize interfaces schema for ${dataSource.base_id}`,
        operation,
      );

      if (!exportedModels) {
        throw new Error(`Export failed for source '${dataSource.id}'`);
      }

      await targetBase.getSources();

      const targetBaseSource = targetBase.sources[0];

      let idMap = await this.importService.importModels(targetContext, {
        user,
        baseId: targetBase.id,
        sourceId: targetBaseSource.id,
        data: exportedModels,
        req: req,
        isDuplicateOperation: true,
        attachmentHolder: null,
        skippedViews,
      });

      if (exportedScripts) {
        await this.importService.importScripts(targetContext, {
          user,
          baseId: targetBase.id,
          data: exportedScripts,
          req: req,
          idMap,
        });
      }

      if (exportedDocuments?.length) {
        await this.importService.importDocuments(targetContext, {
          user,
          baseId: targetBase.id,
          data: exportedDocuments,
          req: req,
          sourceContext: context,
        });
      }

      if (exportedDashboards?.length) {
        idMap = await this.importService.importDashboards(targetContext, {
          user,
          baseId: targetBase.id,
          data: exportedDashboards,
          req,
          idMap,
        });
      }

      if (exportedWorkflows?.length) {
        idMap = await this.importService.importWorkflows(targetContext, {
          user,
          baseId: targetBase.id,
          data: exportedWorkflows,
          req,
          idMap,
          sourceBaseId: sourceBase.id,
          snapshot: operation === JobTypes.CreateSnapshot,
        });
      }

      if (exportedInterfaces?.length) {
        idMap = await this.importService.importInterfaces(targetContext, {
          user,
          data: exportedInterfaces,
          req,
          idMap,
          attachmentHolder: null,
        });
      }

      elapsedTime(hrTime, `import models schema`, operation);

      if (!idMap) {
        throw new Error(`Import failed for source '${dataSource.id}'`);
      }

      if (!options?.excludeData) {
        await this.importModelsData(targetContext, context, {
          idMap,
          sourceProject: sourceBase,
          sourceModels: models,
          destProject: targetBase,
          destBase: targetBaseSource,
          options,
          hrTime,
          req,
          droppedAttachments,
          // Restore round-trips the original times, so the snapshot keeps them too.
          keepSystemTimestamps: [
            JobTypes.CreateSnapshot,
            JobTypes.RestoreSnapshot,
          ].includes(operation),
        });
      }

      await this.projectsService.baseUpdate(targetContext, {
        baseId: targetBase.id,
        base: {
          status: null,
        },
        user: req.user,
        req,
      });
      this.appHooksService.emit(AppEvents.BASE_DUPLICATE_COMPLETE, {
        sourceBase,
        destBase: targetBase,
        user: req.user,
        req,
        context: targetContext,
      });
    } catch (err) {
      if (targetBase?.id) {
        await this.projectsService.baseSoftDelete(targetContext, {
          baseId: targetBase.id,
          user: req.user,
          req,
        });
      }

      this.appHooksService.emit(AppEvents.BASE_DUPLICATE_FAIL, {
        sourceBase,
        destBase: targetBase,
        user: req.user,
        req,
        context: targetContext,
        error: err.message,
      });

      await this.telemetryService.sendSystemEvent({
        event_type: 'priority_error',
        error_trigger: 'duplicateBase',
        error_type: err?.name,
        message: err?.message,
        error_details: err?.stack,
        affected_resources: [
          req?.user?.email,
          req?.user?.id,
          context.base_id,
          context.workspace_id,
        ],
      });

      throw err;
    }
  }

  async duplicateBase(job: Job<DuplicateBaseJobData>) {
    this.debugLog(`job started for ${job.id} (${JobTypes.DuplicateBase})`);

    const { context, sourceId, dupWorkspaceId, dupProjectId, req, options } =
      job.data;

    const baseId = context.base_id;

    // Workspace-template seeding runs under a placeholder user (id '1') that
    // has no real identity/email. Attribute the duplication's audits to the
    // system service user instead of leaving them with a NULL actor.
    if (req.user?.id === '1') {
      req.user = {
        ...NOCO_SERVICE_USERS[ServiceUserType.SYSTEM_USER],
      } as typeof req.user;
    }

    const excludeData = options?.excludeData || false;
    const excludeHooks = options?.excludeHooks || false;
    const excludeViews = options?.excludeViews || false;
    const excludeComments = options?.excludeComments || excludeData || false;
    const excludeUsers = options?.excludeUsers || false;
    const excludeScripts = options?.excludeScripts || false;
    const excludeDashboards = options?.excludeDashboards || false;
    const excludeInterfaces = options?.excludeInterfaces || false;
    const excludeWorkflows = options?.excludeWorkflows || false;

    const base = await Base.get(context, baseId);
    const dupProject = await Base.get(
      {
        workspace_id: dupWorkspaceId,
        base_id: dupProjectId,
      },
      dupProjectId,
    );
    const source = await Source.get(context, sourceId);
    const droppedAttachments = new DroppedAttachments();
    const skippedViews: SkippedViews = { personal: 0 };

    await this.duplicateBaseJob({
      sourceBase: base,
      targetBase: dupProject,
      dataSource: source,
      req,
      context,
      // Spread original options first so EE-only flags (excludeDocuments,
      // excludePersonalViews, excludePermissions, excludeRls, etc.) reach the
      // processor. Normalized CE flags override after.
      options: {
        ...(options ?? {}),
        excludeData,
        excludeHooks,
        excludeViews,
        excludeComments,
        excludeUsers,
        excludeScripts,
        excludeDashboards,
        excludeInterfaces,
        excludeWorkflows,
      },
      operation: JobTypes.DuplicateBase,
      droppedAttachments,
      skippedViews,
    });

    return {
      id: dupProject.id,
      droppedAttachments: droppedAttachments.count || undefined,
      skippedPersonalViews: skippedViews.personal || undefined,
    };
  }

  @Untraced()
  async duplicateModel(job: Job<DuplicateModelJobData>) {
    this.debugLog(`job started for ${job.id} (${JobTypes.DuplicateModel})`);

    const hrTime = initTime();
    const droppedAttachments = new DroppedAttachments();
    const skippedViews: SkippedViews = { personal: 0 };

    const {
      context,
      sourceId,
      targetSourceId: _targetSourceId,
      modelId,
      title,
      req,
      options,
    } = job.data;
    const { context: targetContext, isDifferent: _isTargetContextDifferent } =
      await DuplicateModelUtils._.getTargetContext(context, options);

    const baseId = context.base_id;

    const excludeData = options?.excludeData || false;
    const excludeHooks = options?.excludeHooks || false;
    const excludeViews = options?.excludeViews || false;
    const excludeComments = options?.excludeComments || excludeData || false;

    const base = await Base.get(context, baseId);
    const source = await Source.get(context, sourceId);

    const user = (req as any).user;

    const models = (await source.getModels()).filter(
      (m) => !m.mm && m.type === 'table',
    );

    const sourceModel = models.find((m) => m.id === modelId);
    const createdModels: string[] = [];

    // TODO: replace this with the one that's generated by table webhook manager
    // currently this one is to prevent webhook to trigger when duplicate mode
    // The modelId here should be of the target model, We are keeping it like this, as the event is not emitted here.
    const columnWebhookManager = (
      await new ColumnWebhookManagerBuilder(targetContext).withModelId(modelId)
    ).forCreate();
    try {
      await sourceModel.getColumns();

      const relatedModelIds = sourceModel.columns
        .filter((col) => isLinksOrLTAR(col))
        .map((col) => col.colOptions.fk_related_model_id)
        .filter((id) => id)
        .concat(
          // concat with mm models where it's custom
          sourceModel.columns
            .filter(
              (col) =>
                isLinksOrLTAR(col) &&
                col.colOptions.type === 'mm' &&
                parseProp(col.meta).custom,
            )
            .map((col) => col.colOptions.fk_mm_model_id)
            .filter((id) => id),
        );

      const relatedModels = models.filter((m) =>
        relatedModelIds.includes(m.id),
      );

      const exportedModel = (
        await this.exportService.serializeModels(context, {
          modelIds: [modelId],
          excludeViews,
          excludeHooks,
          excludeData,
          excludeComments,
        })
      ).serializedModels[0];

      elapsedTime(
        hrTime,
        `serialize model schema for ${modelId}`,
        'duplicateModel',
      );

      if (!exportedModel) {
        throw new Error(`Export failed for source '${source.id}'`);
      }

      exportedModel.model.title = title;
      exportedModel.model.table_name = title.toLowerCase().replace(/ /g, '_');

      const idMap = await this.importService.importModels(context, {
        baseId,
        targetContext,
        sourceId,
        data: [exportedModel],
        user,
        req,
        attachmentHolder: null,
        skippedViews,
        externalModels: relatedModels,
        columnWebhookManager,
        isDuplicateOperation: true,
      });

      elapsedTime(hrTime, 'import model schema', 'duplicateModel');

      if (!idMap) {
        throw new Error(`Import failed for model '${modelId}'`);
      }

      createdModels.push(findWithIdentifier(idMap, sourceModel.id));

      if (!excludeData) {
        const fields: Record<string, string[]> = {};

        for (const md of relatedModels) {
          const bts = md.columns
            .filter(
              (c) =>
                isLinksOrLTAR(c) &&
                (c.colOptions.type === RelationTypes.BELONGS_TO ||
                  (c.colOptions.type === RelationTypes.ONE_TO_ONE &&
                    c.meta?.bt)) &&
                c.colOptions.fk_related_model_id === sourceModel.id,
            )
            .map((c) => c.id);

          if (bts.length > 0) {
            fields[md.id] = fields[md.id] ? fields[md.id] : [md.primaryKey.id];
            fields[md.id].push(...bts);
          }
        }

        await this.importModelsData(targetContext, context, {
          idMap,
          sourceProject: base,
          sourceModels: [sourceModel],
          destProject: await Base.get(targetContext, targetContext.base_id),
          destBase: source,
          hrTime,
          modelFieldIds: fields,
          externalModels: relatedModels,
          req,
          droppedAttachments,
        });

        elapsedTime(hrTime, 'import model data', 'duplicateModel');
      }

      this.debugLog(`job completed for ${job.id} (${JobTypes.DuplicateModel})`);

      const res = {
        id: findWithIdentifier(idMap, sourceModel.id),
        droppedAttachments: droppedAttachments.count || undefined,
        skippedPersonalViews: skippedViews.personal || undefined,
      };

      this.appHooksService.emit(AppEvents.TABLE_DUPLICATE_COMPLETE, {
        sourceTable: sourceModel,
        destTable: await Model.get(context, res.id),
        user: req.user,
        req,
        context,
      });

      return res;
    } catch (e) {
      this.appHooksService.emit(AppEvents.TABLE_DUPLICATE_FAIL, {
        sourceTable: sourceModel,
        user: req.user,
        req,
        context,
        error: e.message,
      });

      if (createdModels.length > 0) {
        for (const modelId of createdModels) {
          // rollback: no trash entry or link placeholders for the copy
          try {
            await this.tablesService.tableDelete(context, {
              tableId: modelId,
              forceDeleteRelations: true,
              skipLinkPlaceholder: true,
              skipTrash: true,
              req,
            });
          } catch (cleanupErr) {
            this.logger.error(
              `Failed to remove table ${modelId} during rollback: ${cleanupErr.message}`,
              cleanupErr.stack,
            );
          }
        }
      }

      await this.telemetryService.sendSystemEvent({
        event_type: 'priority_error',
        error_trigger: 'duplicateModel',
        error_type: e?.name,
        message: e?.message,
        error_details: e?.stack,
        affected_resources: [
          req?.user?.email,
          req?.user?.id,
          context.base_id,
          context.workspace_id,
        ],
      });

      throw e;
    }
  }

  @Untraced()
  async duplicateColumn(job: Job<DuplicateColumnJobData>) {
    this.debugLog(`job started for ${job.id} (${JobTypes.DuplicateColumn})`);
    const hrTime = initTime();
    const droppedAttachments = new DroppedAttachments();

    const { context, sourceId, columnId, extra, req, options } = job.data;

    const baseId = context.base_id;

    const excludeData = options?.excludeData || false;

    const base = await Base.get(context, baseId);

    const sourceColumn = await Column.get(context, {
      source_id: sourceId,
      colId: columnId,
    });

    const user = (req as any).user;

    const source = await Source.get(context, sourceColumn.source_id);

    const models = (await source.getModels()).filter(
      (m) => !m.mm && m.type === 'table',
    );

    const sourceModel = models.find((m) => m.id === sourceColumn.fk_model_id);

    const columns = await sourceModel.getColumns();

    const title = generateUniqueName(
      `${sourceColumn.title} copy`,
      columns.map((p) => p.title),
    );

    const relatedModelIds = [sourceColumn]
      .filter((col) => isLinksOrLTAR(col))
      .map((col) => col.colOptions.fk_related_model_id)
      .filter((id) => id);

    const relatedModels = models.filter((m) => relatedModelIds.includes(m.id));

    const exportedModel = (
      await this.exportService.serializeModels(context, {
        modelIds: [sourceModel.id, ...relatedModelIds],
        excludeData,
        excludeHooks: true,
        excludeViews: true,
        excludeRowColorConditions: true,
      })
    ).serializedModels[0];

    elapsedTime(
      hrTime,
      `serialize model schema for ${sourceModel.id}`,
      'duplicateColumn',
    );

    if (!exportedModel) {
      throw new Error(`Export failed for model '${sourceModel.id}'`);
    }

    const replacedColumn = exportedModel.model.columns.find((c) =>
      c.id.includes(columnId),
    );

    // Not serialized, e.g. a link to another base.
    if (!replacedColumn) {
      throw new Error(`Column '${columnId}' cannot be duplicated`);
    }

    const columnWebhookManager = (
      await new ColumnWebhookManagerBuilder(context).withModelId(
        sourceColumn.fk_model_id,
      )
    ).forCreate();
    // The copy's writes are left untracked: only the new fields need
    // indexing, built once the copy is done.
    const columnIdsBefore = new Map<string, Set<string>>();
    for (const model of [sourceModel, ...relatedModels]) {
      columnIdsBefore.set(
        model.id,
        new Set((await model.getColumns()).map((c) => c.id)),
      );
    }
    const searchDeferred = <T>(fn: () => Promise<T>) =>
      runWithSearchIndexDeferred([...columnIdsBefore.keys()], fn);

    let idMap: Map<string, string>;
    try {
      // save old default value
      const oldCdf = replacedColumn.cdf;
      const oldRequired = replacedColumn.rqd;
      const isUUIDColumn = replacedColumn.uidt === UITypes.UUID;

      replacedColumn.title = title;
      replacedColumn.column_name = title.toLowerCase().replace(/ /g, '_');

      // remove default value to avoid filling existing empty rows
      // Exception: UUID columns need their cdf (gen_random_uuid()) to function
      if (!isUUIDColumn) {
        replacedColumn.cdf = null;
      }

      // remove required to avoid filling existing empty rows
      if (oldRequired) {
        replacedColumn.rqd = false;
      }

      Object.assign(replacedColumn, extra);

      idMap = await searchDeferred(() =>
        this.importService.importModels(context, {
          baseId,
          sourceId: source.id,
          data: [exportedModel],
          user,
          req,
          attachmentHolder: null,
          externalModels: relatedModels,
          existingModel: sourceModel,
          importColumnIds: [columnId],
          columnWebhookManager,
        }),
      );

      elapsedTime(hrTime, 'import model schema', 'duplicateColumn');

      if (!idMap) {
        throw new Error(`Import failed for model '${sourceModel.id}'`);
      }

      if (
        !excludeData &&
        // ignore data if replaced column is derivative types or auto-generated types like UUID
        ![
          UITypes.Button,
          UITypes.Formula,
          UITypes.Barcode,
          UITypes.QrCode,
          UITypes.Rollup,
          UITypes.Lookup,
          UITypes.UUID,
        ].includes(replacedColumn.uidt)
      ) {
        const fields: Record<string, string[]> = {};

        fields[sourceModel.id] = [sourceModel.primaryKey.id];
        fields[sourceModel.id].push(columnId);

        for (const md of relatedModels) {
          const bts = md.columns
            .filter(
              (c) =>
                isLinksOrLTAR(c) &&
                (c.colOptions.type === RelationTypes.BELONGS_TO ||
                  (c.colOptions.type === RelationTypes.ONE_TO_ONE &&
                    c.meta?.bt)) &&
                c.colOptions.fk_related_model_id === sourceModel.id,
            )
            .map((c) => c.id);

          if (bts.length > 0) {
            fields[md.id] = fields[md.id] ? fields[md.id] : [md.primaryKey.id];
            fields[md.id].push(...bts);
          }
        }
        await searchDeferred(() =>
          this.importModelsData(context, context, {
            idMap,
            sourceProject: base,
            sourceModels: [],
            destProject: base,
            destBase: source,
            hrTime,
            modelFieldIds: fields,
            externalModels: [
              sourceModel,
              ...relatedModels.filter((m) => m.id !== sourceModel.id),
            ],
            req,
            droppedAttachments,
          }),
        );

        elapsedTime(hrTime, 'import model data', 'duplicateColumn');
      }

      const destColumn = await Column.get(context, {
        source_id: base.id,
        colId: findWithIdentifier(idMap, sourceColumn.id),
      });

      // update cdf and rqd
      // Skip for UUID columns since their cdf was preserved during import
      if (
        !isVirtualCol(destColumn) &&
        !isAIPromptCol(destColumn) &&
        destColumn.uidt !== UITypes.UUID
      ) {
        await searchDeferred(() =>
          this.columnsService.columnUpdate(context, {
            columnId: findWithIdentifier(idMap, sourceColumn.id),
            column: {
              ...destColumn,
              cdf: oldCdf,
              ...(oldRequired ? { rqd: oldRequired } : {}),
            },
            user: req.user,
            req,
            columnWebhookManager,
          }),
        );
      }

      for (const [modelId, before] of columnIdsBefore) {
        const model = await Model.get(context, modelId);
        const added = (await model?.getColumns())
          ?.map((c) => c.id)
          .filter((id) => !before.has(id));
        await rebuildSearchIndexFields(context, modelId, added ?? []);
      }

      this.debugLog(
        `job completed for ${job.id} (${JobTypes.DuplicateColumn})`,
      );

      const res = {
        id: findWithIdentifier(idMap, sourceColumn.id),
        droppedAttachments: droppedAttachments.count || undefined,
      };
      this.appHooksService.emit(AppEvents.COLUMN_DUPLICATE_COMPLETE, {
        table: sourceModel,
        sourceColumn,
        destColumn: await Column.get(context, {
          colId: res.id,
        }),
        user: req.user,
        req,
        context,
      });

      await columnWebhookManager.emit();
      return res;
    } catch (e) {
      this.appHooksService.emit(AppEvents.COLUMN_DUPLICATE_FAIL, {
        table: sourceModel,
        sourceColumn,
        user: req.user,
        req,
        context,
        error: e.message,
      });

      // drop the half-filled column created by this job; reuse the
      // never-emitted create manager so no field-deleted webhook fires
      const newColumnId = idMap && findWithIdentifier(idMap, sourceColumn.id);
      if (newColumnId) {
        try {
          await this.columnsService.columnDelete(context, {
            columnId: newColumnId,
            req,
            skipTrash: true,
            columnWebhookManager,
          });
        } catch (cleanupErr) {
          this.logger.error(
            `Failed to remove duplicated column ${newColumnId}: ${cleanupErr.message}`,
            cleanupErr.stack,
          );
        }
      }
      throw e;
    }
  }

  async importModelsDataWithSameId(
    targetContext: NcContext,
    sourceContext: NcContext,
    param: {
      sourceProject: Base;
      sourceModels: Model[];
      destProject: Base;
      destBase: Source;
      hrTime: NocoHrTime;
      options?: {
        excludeData?: boolean;
        excludeViews?: boolean;
        excludeHooks?: boolean;
        excludeComments?: boolean;
        excludeUsers?: boolean;
        crossBaseLinkMmModelIds?: string[];
      };
      /**
       * Junctions already imported, carried in and out so a caller invoking this
       * per source base does not write a shared junction twice — the composite
       * primary key makes the second write fatal.
       */
      handledLinks?: string[];
      req: any;
      droppedAttachments: DroppedAttachments;
      // Snapshots keep the rows' original system created/modified times.
      keepSystemTimestamps?: boolean;
    },
  ) {
    const {
      sourceProject,
      sourceModels,
      destProject,
      destBase,
      hrTime,
      options,
      req,
    } = param;

    let handledLinks = param.handledLinks ?? [];
    let error = null;

    // For same-ID duplication, we need to handle the :: notation properly
    // CSV headers use format: ${base_id}::${source_id}::${model_id}::${column_id}
    // We need to map these hierarchical IDs to the target column IDs (which are the same)
    const identityIdMap = new Map<string, string>();

    // Get the source from the source project to build correct hierarchical IDs
    const sourceBase = await sourceProject.getSources();
    const sourceSource = sourceBase?.[0];

    if (!sourceSource) {
      throw new Error('Source not found in source project');
    }

    // Build identity map for all models and columns with hierarchical notation
    for (const sourceModel of sourceModels) {
      await sourceModel.getColumns();

      // Map model ID with hierarchical notation
      const sourceModelHierarchicalId = `${sourceProject.id}::${sourceSource.id}::${sourceModel.id}`;
      identityIdMap.set(sourceModelHierarchicalId, sourceModel.id);
      identityIdMap.set(sourceModel.id, sourceModel.id);

      for (const col of sourceModel.columns) {
        // Map column ID with hierarchical notation from source to target
        const sourceColHierarchicalId = `${sourceProject.id}::${sourceSource.id}::${sourceModel.id}::${col.id}`;
        identityIdMap.set(sourceColHierarchicalId, col.id);
        identityIdMap.set(col.id, col.id);
      }
    }

    // Import data for each source model
    for (const sourceModel of sourceModels) {
      if (error) break;

      const dataStream = new Readable({
        read() {},
      });

      const linkStream = new Readable({
        read() {},
      });

      this.exportService
        .streamModelDataAsCsv(sourceContext, {
          dataStream,
          linkStream,
          baseId: sourceProject.id,
          modelId: sourceModel.id,
          handledMmList: handledLinks,
          excludeUsers: options?.excludeUsers,
          crossBaseLinkMmModelIds: options?.crossBaseLinkMmModelIds,
          includeSystemTimestamps: param.keepSystemTimestamps,
        })
        .catch((e) => {
          this.debugLog(e);
          dataStream.push(null);
          linkStream.push(null);
          error = e;
        });

      // For same-ID duplication, the target model has the same ID as source model
      const model = await Model.get(targetContext, sourceModel.id);

      await this.importService.importDataFromCsvStream(targetContext, {
        idMap: identityIdMap,
        dataStream,
        destProject,
        destBase,
        destModel: model,
        req,
        attachmentHolder: await sourceAttachmentHolder(
          sourceContext,
          sourceModel,
          param.droppedAttachments,
        ),
        keepSystemTimestamps: param.keepSystemTimestamps,
      });
      await holdCopiedSmartTextImages(targetContext, {
        sourceModel,
        targetModel: model,
        userId: req?.user?.id,
      });

      handledLinks = await this.importService.importLinkFromCsvStream(
        targetContext,
        {
          idMap: identityIdMap,
          linkStream,
          destProject,
          destBase,
          handledLinks,
        },
      );

      elapsedTime(
        hrTime,
        `import data and links for ${model.title}`,
        'importModelsDataWithSameId',
      );
    }

    if (error) throw error;

    return handledLinks;
  }

  async importModelsData(
    targetContext: NcContext,
    sourceContext: NcContext,
    param: {
      idMap: Map<string, string>;
      sourceProject: Base;
      sourceModels: Model[];
      destProject: Base;
      destBase: Source;
      hrTime: NocoHrTime;
      modelFieldIds?: Record<string, string[]>;
      externalModels?: Model[];
      options?: {
        excludeData?: boolean;
        excludeViews?: boolean;
        excludeHooks?: boolean;
        excludeComments?: boolean;
        excludeUsers?: boolean;
      };
      req: any;
      droppedAttachments: DroppedAttachments;
      // Snapshots keep the rows' original system created/modified times.
      keepSystemTimestamps?: boolean;
    },
  ) {
    const {
      idMap,
      sourceProject,
      sourceModels,
      destProject,
      destBase,
      hrTime,
      modelFieldIds,
      externalModels,
      options,
      req,
    } = param;

    // TODO: [duplicate column optimization] - maybe can only get data related with duplicated column id

    let handledLinks = [];

    let error = null;

    for (const sourceModel of sourceModels) {
      if (error) break;

      const dataStream = new Readable({
        read() {},
      });

      const linkStream = new Readable({
        read() {},
      });

      this.exportService
        .streamModelDataAsCsv(sourceContext, {
          dataStream,
          linkStream,
          baseId: sourceProject.id,
          modelId: sourceModel.id,
          handledMmList: handledLinks,
          excludeUsers: options?.excludeUsers,
          includeSystemTimestamps: param.keepSystemTimestamps,
        })
        .catch((e) => {
          this.debugLog(e);
          dataStream.push(null);
          linkStream.push(null);
          error = e;
        });

      const model = await Model.get(
        targetContext,
        findWithIdentifier(idMap, sourceModel.id),
      );

      await this.importService.importDataFromCsvStream(targetContext, {
        idMap,
        dataStream,
        destProject,
        destBase,
        destModel: model,
        req,
        attachmentHolder: await sourceAttachmentHolder(
          sourceContext,
          sourceModel,
          param.droppedAttachments,
        ),
        keepSystemTimestamps: param.keepSystemTimestamps,
      });
      await holdCopiedSmartTextImages(targetContext, {
        sourceModel,
        targetModel: model,
        userId: req?.user?.id,
      });

      handledLinks = await this.importService.importLinkFromCsvStream(
        targetContext,
        {
          idMap,
          linkStream,
          destProject,
          destBase,
          handledLinks,
        },
      );

      elapsedTime(
        hrTime,
        `import data and links for ${model.title}`,
        'importModelsData',
      );
    }

    if (error) throw error;

    // update external models (has bt to this model)
    if (externalModels) {
      for (const sourceModel of externalModels) {
        const fields = modelFieldIds?.[sourceModel.id];

        if (!fields) continue;

        const dataStream = new Readable({
          read() {},
        });

        const linkStream = new Readable({
          read() {},
        });

        let error = null;

        this.exportService
          .streamModelDataAsCsv(
            { ...sourceContext, base_id: sourceModel.base_id },
            {
              dataStream,
              linkStream,
              baseId: sourceProject.id,
              modelId: sourceModel.id,
              handledMmList: handledLinks,
              _fieldIds: fields,
            },
          )
          .catch((e) => {
            this.debugLog(e);
            dataStream.push(null);
            linkStream.push(null);
            error = e;
          });

        const headers: string[] = [];
        let chunk = [];

        const model = await Model.get(targetContext, sourceModel.id);

        await new Promise((resolve) => {
          papaparse.parse(dataStream, {
            newline: '\r\n',
            step: async (results, parser) => {
              if (!headers.length) {
                parser.pause();
                for (const header of results.data as any) {
                  const id = idMap.get(header);
                  if (id) {
                    const col = await Column.get(targetContext, {
                      source_id: destBase.id,
                      colId: id,
                    });
                    if (col) {
                      if (
                        col.colOptions?.type === RelationTypes.BELONGS_TO ||
                        (col.colOptions?.type === RelationTypes.ONE_TO_ONE &&
                          col.meta?.bt)
                      ) {
                        const childCol = await Column.get(targetContext, {
                          source_id: destBase.id,
                          colId: col.colOptions.fk_child_column_id,
                        });
                        if (childCol) {
                          headers.push(childCol.column_name);
                        } else {
                          headers.push(null);
                          this.debugLog(`child column not found (${id})`);
                        }
                      } else {
                        headers.push(col.column_name);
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
                parser.resume();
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
                  chunk.push(row);
                  if (chunk.length >= IMPORT_BATCH_SIZE) {
                    parser.pause();
                    try {
                      // remove empty rows (only pk is present)
                      chunk = chunk.filter((r) => Object.keys(r).length > 1);
                      if (!error && chunk.length > 0) {
                        await this.bulkDataService.bulkDataUpdate(
                          targetContext,
                          {
                            baseName: destProject.id,
                            tableName: model.id,
                            body: chunk,
                            cookie: req,
                            raw: true,
                            skipPermissionCheck: true,
                            skipPayloadLimit: true,
                          },
                        );
                      }
                    } catch (e) {
                      this.logger.error(
                        `Data back-fill failed for ${model.id}: ${e.message}`,
                        e.stack,
                      );
                      error = error ?? e;
                    }
                    chunk = [];
                    parser.resume();
                  }
                }
              }
            },
            complete: async () => {
              if (!error && chunk.length > 0) {
                try {
                  // remove empty rows (only pk is present)
                  chunk = chunk.filter((r) => Object.keys(r).length > 1);
                  if (chunk.length > 0) {
                    await this.bulkDataService.bulkDataUpdate(targetContext, {
                      baseName: destProject.id,
                      tableName: model.id,
                      body: chunk,
                      cookie: req,
                      raw: true,
                      skipPermissionCheck: true,
                      skipPayloadLimit: true,
                    });
                  }
                } catch (e) {
                  this.logger.error(
                    `Data back-fill failed for ${model.id}: ${e.message}`,
                    e.stack,
                  );
                  error = error ?? e;
                }
                chunk = [];
              }
              resolve(null);
            },
          });
        });

        if (error) throw error;

        handledLinks = await this.importService.importLinkFromCsvStream(
          targetContext,
          {
            idMap,
            linkStream,
            destProject,
            destBase,
            handledLinks,
          },
        );

        elapsedTime(
          hrTime,
          `map existing links to ${model.title}`,
          'importModelsData',
        );
      }
    }
  }
}
