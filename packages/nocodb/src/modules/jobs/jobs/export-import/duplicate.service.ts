import { Inject, Injectable } from '@nestjs/common';
import {
  AppEvents,
  isCrossBaseLink,
  isLinksOrLTAR,
  type NcContext,
  type NcRequest,
  ProjectStatus,
  readonlyMetaAllowedTypes,
} from 'nocodb-sdk';
import { Base, Column, Model, Source } from '~/models';
import { DuplicateModelUtils } from '~/utils/duplicate-model.utils';
import Noco from '~/Noco';
import { MetaTable } from '~/utils/globals';
import { generateUniqueName } from '~/helpers/exportImportHelpers';
import { JobTypes } from '~/interface/Jobs';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { BasesService } from '~/services/bases.service';
import { IJobsService } from '~/modules/jobs/jobs-service.interface';
import { NcError } from '~/helpers/ncError';

@Injectable()
export class DuplicateService {
  constructor(
    @Inject('JobsService') protected readonly jobsService: IJobsService,
    protected readonly basesService: BasesService,
    protected readonly appHooksService: AppHooksService,
  ) {}

  async duplicateBase({
    context,
    req,
    baseId,
    sourceId,
    body,
  }: {
    context: NcContext;
    req: NcRequest;
    baseId: string;
    sourceId?: string;
    body?: {
      options?: {
        excludeData?: boolean;
        excludeViews?: boolean;
        excludeHooks?: boolean;
        excludeScripts?: boolean;
        excludeDashboards?: boolean;
        excludeInterfaces?: boolean;
        excludeWorkflows?: boolean;
        excludeDocuments?: boolean;
      };
      // override duplicated base
      base?: any;
    };
  }) {
    const base = await Base.get(context, baseId);

    if (!base) {
      NcError.get(context).baseNotFound(baseId);
    }

    if (base.is_lane_instance) {
      NcError.get(context).badRequest(
        'Environment instances cannot be duplicated. Duplicate the production base instead.',
      );
    }

    const source = sourceId
      ? await Source.get(context, sourceId)
      : (await base.getSources())[0];

    if (!source) {
      if (sourceId) {
        NcError.get(context).sourceNotFound(sourceId);
      }
      NcError.get(context).noSourcesFound();
    }

    if (
      body.base?.fk_workspace_id &&
      body.base?.fk_workspace_id !== '' &&
      (base.fk_workspace_id || body.base?.fk_workspace_id) &&
      base.fk_workspace_id !== body.base?.fk_workspace_id
    ) {
      await this.handleDifferentWs({
        context,
        req,
        sourceBase: base,
        targetBase: body.base,
      });
    }
    const targetWorkspaceId =
      body.base?.fk_workspace_id ?? context.workspace_id;

    await this.checkDuplicateLimits({
      sourceBase: base,
      targetWorkspaceId,
      options: body.options,
    });

    const bases = await Base.list(targetWorkspaceId);

    const targetBaseTitle = body.base?.title ?? base.title;
    const uniqueTitle = generateUniqueName(
      `${targetBaseTitle} copy`,
      bases.map((p) => p.title),
    );

    const parentAuditId = await Noco.ncAudit.genNanoid(MetaTable.AUDIT);

    req.ncParentAuditId = parentAuditId;

    const dupProject = await this.basesService.baseCreate({
      base: {
        title: uniqueTitle,
        status: ProjectStatus.JOB,
        ...(body.base || {}),
        fk_workspace_id: targetWorkspaceId,
      },
      user: {
        id: req.user.id,
        email: req.user.email,
        display_name: req.user.display_name,
      },
      req,
    });

    this.appHooksService.emit(AppEvents.BASE_DUPLICATE_START, {
      sourceBase: base,
      destBase: dupProject,
      user: req.user,
      req,
      context,
      id: parentAuditId,
      options: body?.options,
    });

    req.ncParentAuditId = parentAuditId;

    const job = await this.jobsService.add(JobTypes.DuplicateBase, {
      context,
      user: req.user,
      baseId: base.id,
      sourceId: source.id,
      dupProjectId: dupProject.id,
      dupWorkspaceId: dupProject.fk_workspace_id,
      options: body.options || {},
      req,
    });

    return { id: job.id, base_id: dupProject.id };
  }

  async duplicateModel({
    context,
    req,
    baseId,
    modelId,
    body,
  }: {
    context: NcContext;
    req: NcRequest;
    baseId: string;
    modelId?: string;
    body?: {
      title?: string;
      options?: {
        excludeData?: boolean;
        excludeViews?: boolean;
        excludeHooks?: boolean;
        targetWorkspaceId?: string;
        targetBaseId?: string;
      };
    };
  }) {
    const { sourceBase, sourceModel, sourceSource, targetSource, uniqueTitle } =
      await DuplicateModelUtils._.getDuplicateModelTaskInfo({
        baseId,
        body,
        context,
        modelId,
      });

    const parentAuditId = await Noco.ncAudit.genNanoid(MetaTable.AUDIT);
    this.appHooksService.emit(AppEvents.TABLE_DUPLICATE_START, {
      sourceTable: sourceModel,
      user: req.user,
      req,
      context,
      id: parentAuditId,
      title: body?.title,
      options: body?.options,
    });

    req.ncParentAuditId = parentAuditId;

    const job = await this.jobsService.add(JobTypes.DuplicateModel, {
      context,
      user: req.user,
      baseId: sourceBase.id,
      sourceId: sourceSource.id,
      targetSourceId: targetSource.id,
      modelId: sourceModel.id,
      title: uniqueTitle,
      options: body?.options ?? {},
      req,
    });

    return { id: job.id };
  }

  async duplicateColumn({
    context,
    req,
    baseId,
    columnId,
    body,
  }: {
    context: NcContext;
    req: NcRequest;
    baseId: string;
    columnId?: string;
    body?: {
      options?: { excludeData?: boolean };
      extra?: any;
    };
  }) {
    const base = await Base.get(context, baseId);

    if (!base) {
      NcError.get(context).baseNotFound(baseId);
    }

    const column = await Column.get(context, {
      source_id: base.id,
      colId: columnId,
    });

    if (!column) {
      NcError.get(context).fieldNotFound(columnId);
    }

    // The column duplicate job never recreates a link to another base.
    if (isLinksOrLTAR(column)) {
      await column.getColOptions();
      if (isCrossBaseLink(column)) {
        NcError.get(context).badRequest(
          'A link to a table in another base cannot be duplicated.',
        );
      }
    }

    const model = await Model.get(context, column.fk_model_id);

    if (!model) {
      NcError.get(context).tableNotFound(column?.fk_model_id);
    }

    const parentAuditId = await Noco.ncAudit.genNanoid(MetaTable.AUDIT);
    this.appHooksService.emit(AppEvents.COLUMN_DUPLICATE_START, {
      table: model,
      sourceColumn: column,
      user: req.user,
      req,
      context,
      id: parentAuditId,
      options: body?.options,
    });
    req.ncParentAuditId = parentAuditId;

    const source = await Source.get(context, model.source_id);

    // check if source is readonly and column type is not allowed
    if (!readonlyMetaAllowedTypes.includes(column.uidt)) {
      if (source.is_schema_readonly) {
        NcError.get(context).sourceMetaReadOnly(source.alias);
      }
      if (source.is_data_readonly) {
        NcError.get(context).sourceDataReadOnly(source.alias);
      }
    }

    req.ncParentAuditId = parentAuditId;
    req.ncBaseId = baseId;
    req.ncSourceId = source.id;

    const job = await this.jobsService.add(JobTypes.DuplicateColumn, {
      context,
      user: req.user,
      baseId: base.id,
      sourceId: column.source_id,
      modelId: model.id,
      columnId: column.id,
      options: body?.options ?? {},
      extra: body?.extra ?? {},
      req,
    });

    return { id: job.id };
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  protected async handleDifferentWs(params: {
    sourceBase: Base;
    targetBase: Base;
    context: NcContext;
    req: NcRequest;
  }) {
    NcError.notImplemented();
  }

  protected async checkDuplicateLimits(_params: {
    sourceBase: Base;
    targetWorkspaceId: string;
    options?: { excludeInterfaces?: boolean };
  }) {}
}
