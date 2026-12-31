import { Injectable } from '@nestjs/common';
import type { NcApiVersion, NcRequest } from 'nocodb-sdk';
import type { PathParams } from '~/helpers/dataHelpers';
import type { BaseModelSqlv2 } from '~/db/BaseModelSqlv2';
import { NcContext } from '~/interface/config';
import {
  getViewAndModelByAliasOrId,
  validateV1V2DataPayloadLimit,
} from '~/helpers/dataHelpers';
import { parseFilterArrJson } from '~/helpers/filterArrJsonHelper';
import { NcError } from '~/helpers/catchError';
import NcConnectionMgrv2 from '~/utils/common/NcConnectionMgrv2';
import { Model, Source } from '~/models';
import { TraceCommand } from '~/decorators/trace-command.decorator';
import { OperationName } from '~/command-registry/op-names';

type BulkOperation =
  | 'bulkInsert'
  | 'bulkUpdate'
  | 'bulkUpdateAll'
  | 'bulkDelete'
  | 'bulkUpsert'
  | 'bulkDeleteAll';

@Injectable()
export class BulkDataAliasService {
  async getModelViewBase(context: NcContext, param: PathParams) {
    const { model, view } = await getViewAndModelByAliasOrId(context, param);

    const source = await Source.get(context, model.source_id);
    return { model, view, source };
  }

  async executeBulkOperation<T extends BulkOperation>(
    context: NcContext,
    param: PathParams & {
      operation: T;
      options: Parameters<(typeof BaseModelSqlv2.prototype)[T]>;
    },
  ) {
    const { model, view, source } = await this.getModelViewBase(context, param);
    // Every bulk operation writes; re-check the resolved source for callers
    // that don't pass the REST source-restriction middleware (MCP, scripts).
    if (source.is_data_readonly)
      NcError.get(context).sourceDataReadOnly(source.alias);
    const baseModel = await Model.getBaseModelSQL(context, {
      id: model.id,
      viewId: view?.id,
      dbDriver: await NcConnectionMgrv2.get(source),
    });
    return await baseModel[param.operation].apply(null, param.options);
  }

  @TraceCommand(OperationName.recordBulkInsert)
  async bulkDataInsert(
    context: NcContext,
    param: PathParams & {
      body: any;
      cookie: NcRequest;
      chunkSize?: number;
      foreign_key_checks?: boolean;
      skip_hooks?: boolean;
      raw?: boolean;
      allowSystemColumn?: boolean;
      undo?: boolean;
      skipPermissionCheck?: boolean;
      skipAttachmentOwnershipCheck?: boolean;
      keepSystemTimestamps?: boolean;
      keepSystemUsers?: boolean;
      // Internal jobs batch on their own; the cap guards client requests.
      skipPayloadLimit?: boolean;
      onInsertedPks?: (pks: (string | number)[]) => void;
    },
  ) {
    if (!param.skipPayloadLimit) validateV1V2DataPayloadLimit(context, param);

    return await this.executeBulkOperation(context, {
      ...param,
      operation: 'bulkInsert',
      options: [
        param.body,
        {
          cookie: param.cookie,
          foreign_key_checks: param.foreign_key_checks,
          skip_hooks: param.skip_hooks,
          raw: param.raw,
          allowSystemColumn: param.allowSystemColumn,
          undo: param.undo,
          skipPermissionCheck: param.skipPermissionCheck,
          skipAttachmentOwnershipCheck: param.skipAttachmentOwnershipCheck,
          keepSystemTimestamps: param.keepSystemTimestamps,
          keepSystemUsers: param.keepSystemUsers,
          onInsertedPks: param.onInsertedPks,
        },
      ],
    });
  }

  @TraceCommand(OperationName.recordBulkUpdate)
  async bulkDataUpdate(
    context: NcContext,
    param: PathParams & {
      body: any;
      cookie: NcRequest;
      raw?: boolean;
      allowSystemColumn?: boolean;
      apiVersion?: NcApiVersion;
      skipPermissionCheck?: boolean;
      // Internal jobs batch on their own; the cap guards client requests.
      skipPayloadLimit?: boolean;
    },
  ) {
    if (!param.skipPayloadLimit) validateV1V2DataPayloadLimit(context, param);

    return await this.executeBulkOperation(context, {
      ...param,
      operation: 'bulkUpdate',
      options: [
        param.body,
        {
          cookie: param.cookie,
          raw: param.raw,
          allowSystemColumn: param.allowSystemColumn,
          apiVersion: param.apiVersion,
          typecast: (param.cookie?.query?.typecast ?? '') === 'true',
          skipPermissionCheck: param.skipPermissionCheck,
        },
      ],
    });
  }

  // `internalFlags` marks a system sweep (sync), which is not the user's to undo.
  @TraceCommand((_ctx, param) =>
    param?.internalFlags ? null : OperationName.recordBulkUpdateAll,
  )
  async bulkDataUpdateAll(
    context: NcContext,
    param: PathParams & {
      body: any;
      cookie: NcRequest;
      query: any;
      internalFlags?: {
        skipHooks?: boolean;
        allowSystemColumn?: boolean;
      };
    },
  ) {
    // filterArrJson scopes the update like list/count do; a malformed value fails closed.
    const filterArr = parseFilterArrJson(
      context,
      param.query?.filterArrJson,
      'bulk update',
    );
    return await this.executeBulkOperation(context, {
      ...param,
      operation: 'bulkUpdateAll',
      options: [
        { ...param.query, ...(filterArr ? { filterArr } : {}) },
        param.body,
        {
          cookie: param.cookie,
          skip_hooks: param.internalFlags?.skipHooks,
          allowSystemColumn: param.internalFlags?.allowSystemColumn,
        },
      ],
    });
  }

  @TraceCommand(OperationName.recordBulkDelete)
  async bulkDataDelete(
    context: NcContext,
    param: PathParams & {
      body: any;
      cookie: NcRequest;
      internalFlags?: {
        allowSystemColumn?: boolean;
      };
    },
  ) {
    validateV1V2DataPayloadLimit(context, param);

    return await this.executeBulkOperation(context, {
      ...param,
      operation: 'bulkDelete',
      options: [
        param.body,
        {
          cookie: param.cookie,
          allowSystemColumn: param.internalFlags?.allowSystemColumn,
        },
      ],
    });
  }

  // todo: Integrate with filterArrJson bulkDataDeleteAll
  async bulkDataDeleteAll(
    context: NcContext,
    param: PathParams & {
      query: any;
      req: NcRequest;
      internalFlags?: {
        skipHooks?: boolean;
      };
    },
  ) {
    return await this.executeBulkOperation(context, {
      ...param,
      operation: 'bulkDeleteAll',
      options: [
        param.query,
        {
          cookie: param.req,
          skip_hooks: param.internalFlags?.skipHooks,
          // `internalFlags` marks a system sweep (sync cleanup, trash purge).
          // Those carry the triggering user's req but aren't their delete, so
          // the record-delete permission applies to the two UI paths only.
          skipPermissionCheck: !!param.internalFlags?.skipHooks,
        },
      ],
    });
  }

  @TraceCommand(OperationName.recordBulkUpsert)
  async bulkDataUpsert(
    context: NcContext,
    param: PathParams & {
      body: any;
      cookie: NcRequest;
      undo: boolean;
    },
  ) {
    validateV1V2DataPayloadLimit(context, param);

    return await this.executeBulkOperation(context, {
      ...param,
      operation: 'bulkUpsert',
      options: [
        param.body,
        {
          cookie: param.cookie,
          undo: param.undo,
          typecast: (param.cookie?.query?.typecast ?? '') === 'true',
        },
      ],
    });
  }
}
