import {
  type BoolType,
  type HookReqType,
  type HookType,
  PlanLimitTypes,
} from 'nocodb-sdk';
import {
  compareOperationCode,
  operationArrToCode,
  operationCodeToArr,
} from 'src/helpers/webhookHelpers';
import type { NcContext } from '~/interface/config';
import Model from '~/models/Model';
import Filter from '~/models/Filter';
import HookFilter from '~/models/HookFilter';
import {
  CacheDelDirection,
  CacheGetType,
  CacheScope,
  MetaTable,
} from '~/utils/globals';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import { extractProps } from '~/helpers/extractProps';
import { NcError } from '~/helpers/catchError';
import { isReplay } from '~/helpers/replayScope';
import {
  getModelContext,
  setModelContext,
  throwMissingContext,
} from '~/helpers/modelContext';

export default class Hook implements HookType {
  id?: string;
  fk_model_id?: string;
  title?: string;
  description?: string;
  env?: string;
  type?: string;
  event?: HookType['event'];
  operation?: HookType['operation'];
  async?: BoolType;
  payload?: string;
  url?: string;
  headers?: string;
  condition?: BoolType;
  notification?: string | Record<string, any>;
  retries?: number;
  retry_interval?: number;
  timeout?: number;
  active?: BoolType;

  fk_workspace_id?: string;
  base_id?: string;
  source_id?: string;
  version?: 'v1' | 'v2' | 'v3';
  trigger_field?: boolean;
  trigger_fields?: string[];
  comment_config?: HookType['comment_config'];
  deleted?: BoolType;
  created_at?: string;

  constructor(
    hook: Partial<Hook | HookReqType> & {
      version?: string;
      operation?: string | string[];
      comment_config?: HookType['comment_config'] | string;
    },
  ) {
    Object.assign(this, hook);
    if (hook.version === 'v3' && typeof hook.operation === 'string') {
      this.operation = operationCodeToArr(hook.operation);
    }
    // `comment_config` is persisted as serialized JSON (like `notification`);
    // expose it as a parsed object to consumers.
    if (typeof hook.comment_config === 'string') {
      try {
        this.comment_config = JSON.parse(hook.comment_config);
      } catch {
        this.comment_config = null;
      }
    }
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
    throwMissingContext('Hook');
  }

  public static async get(
    context: NcContext,
    hookId: string,
    includeDeleted = false,
    ncMeta = Noco.ncMeta,
  ) {
    let hook =
      hookId &&
      (await NocoCache.get(
        context,
        `${CacheScope.HOOK}:${hookId}`,
        CacheGetType.TYPE_OBJECT,
      ));
    if (!hook) {
      hook = await ncMeta.metaGet2(
        context.workspace_id,
        context.base_id,
        MetaTable.HOOKS,
        hookId,
      );
      if (hookId && hook) {
        const hookTriggerFields = await ncMeta.metaList2(
          hook.fk_workspace_id,
          hook.base_id,
          MetaTable.HOOK_TRIGGER_FIELDS,
          { condition: { fk_hook_id: hookId } },
        );
        hook.trigger_fields = hookTriggerFields.map(
          (field) => field.fk_column_id,
        );
      }
      await NocoCache.set(context, `${CacheScope.HOOK}:${hookId}`, hook);
    }
    if (hook?.deleted && !includeDeleted) return null;
    const instance = hook && new Hook(hook);
    if (instance) setModelContext(instance, context);
    return instance;
  }

  public async getFilters(ncMeta = Noco.ncMeta) {
    return await Filter.rootFilterListByHook(
      this.context,
      { hookId: this.id },
      ncMeta,
    );
  }

  static async list(
    context: NcContext,
    param: {
      fk_model_id: string;
      event?: HookType['event'];
      operation?: HookType['operation'][0];
      affectedColumns?: string[];
      includeDeleted?: boolean;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const cachedList = await NocoCache.getList(context, CacheScope.HOOK, [
      param.fk_model_id,
    ]);
    let { list: hooks } = cachedList;
    const { isNoneList } = cachedList;
    if (!isNoneList && !hooks.length) {
      hooks = await ncMeta.metaList2(
        context.workspace_id,
        context.base_id,
        MetaTable.HOOKS,
        {
          condition: {
            fk_model_id: param.fk_model_id,
            // ...(param.event ? { event: param.event?.toLowerCase?.() } : {}),
            // ...(param.operation
            //   ? { operation: param.operation?.toLowerCase?.() }
            //   : {})
          },
          orderBy: {
            created_at: 'asc',
          },
        },
      );
      if (hooks && hooks.length > 0) {
        const hookTriggerFields = await ncMeta.metaList2(
          context.workspace_id,
          context.base_id,
          MetaTable.HOOK_TRIGGER_FIELDS,
          {
            xcCondition: { fk_hook_id: { in: hooks.map((k) => k.id) } },
          },
        );
        for (const hook of hooks) {
          if (hook.version === 'v3' && hook.trigger_field) {
            const triggerFields = hookTriggerFields
              .filter((k) => k.fk_hook_id === hook.id)
              .map((k) => k.fk_column_id);
            hook.trigger_fields = triggerFields;
          }
        }
      }
      await NocoCache.setList(
        context,
        CacheScope.HOOK,
        [param.fk_model_id],
        hooks,
      );
    }
    if (!param.includeDeleted) {
      hooks = hooks.filter((h) => !h.deleted);
    }
    // filter event & operation
    if (param.event) {
      hooks = hooks.filter(
        (h) => h.event?.toLowerCase() === param.event?.toLowerCase(),
      );
    }
    if (param.operation) {
      hooks = hooks.filter((h) =>
        h.version === 'v3'
          ? compareOperationCode({
              code: h.operation,
              operation: (param.operation as unknown as string)
                .replace('bulk', '')
                .toLowerCase(),
            })
          : h.operation?.toLowerCase() ===
            (param.operation as unknown as string)?.toLowerCase(),
      );
      hooks = Hook.filterByAffectedColumns(
        hooks,
        param.operation,
        param.affectedColumns,
      );
    }
    return hooks?.map((h) => setModelContext(new Hook(h), context));
  }

  /** On an update, drop the trigger-field hooks whose fields the write didn't change. */
  static filterByAffectedColumns<
    T extends { trigger_field?: boolean; trigger_fields?: string[] },
  >(
    hooks: T[],
    operation: HookType['operation'][0] | undefined,
    affectedColumns: string[] | undefined,
  ): T[] {
    if (operation !== 'update' && (operation as any) !== 'bulkUpdate') {
      return hooks;
    }
    return hooks.filter(
      (hook) =>
        !hook.trigger_field ||
        // `undefined` = diff unknown; `[]` = nothing changed, so skip.
        affectedColumns === undefined ||
        hook.trigger_fields?.some((field) => affectedColumns.includes(field)),
    );
  }

  public static async insert(
    context: NcContext,
    hook: Partial<Hook>,
    ncMeta = Noco.ncMeta,
  ) {
    const insertObj: Partial<Hook> & { operation?: string | string[] } =
      extractProps(hook, [
        'fk_model_id',
        'title',
        'description',
        'env',
        'type',
        'event',
        'operation',
        'async',
        'url',
        'headers',
        'condition',
        'notification',
        'retries',
        'retry_interval',
        'timeout',
        'active',
        'base_id',
        'source_id',
        'trigger_field',
        'comment_config',
      ]);

    if (insertObj.notification && typeof insertObj.notification === 'object') {
      insertObj.notification = JSON.stringify(insertObj.notification);
    }

    if (
      insertObj.comment_config &&
      typeof insertObj.comment_config === 'object'
    ) {
      insertObj.comment_config = JSON.stringify(
        insertObj.comment_config,
      ) as any;
    }

    // Replay-only: preserve sandbox entity ID for idempotent merge
    if (isReplay() && hook.id) {
      insertObj.id = hook.id;
    }

    const model = await Model.getByIdOrName(
      context,
      { id: hook.fk_model_id },
      ncMeta,
    );

    if (!insertObj.source_id) {
      insertObj.source_id = model.source_id;
    }

    // new hook will set as version 3
    insertObj.version = 'v3';
    insertObj.operation = operationArrToCode(insertObj.operation) as any;

    const { id } = await ncMeta.metaInsert2(
      context.workspace_id,
      context.base_id,
      MetaTable.HOOKS,
      insertObj,
    );
    if (hook.trigger_fields && hook.trigger_fields.length > 0) {
      await ncMeta.bulkMetaInsert(
        context.workspace_id,
        context.base_id,
        MetaTable.HOOK_TRIGGER_FIELDS,
        hook.trigger_fields.map((colId) => {
          return {
            fk_hook_id: id,
            fk_column_id: colId,
          };
        }),
        true,
      );
    }

    await NocoCache.incrHashField(
      'root',
      `${CacheScope.RESOURCE_STATS}:workspace:${context.workspace_id}`,
      PlanLimitTypes.LIMIT_WEBHOOK_PER_WORKSPACE,
      1,
    );

    return this.get(context, id, false, ncMeta).then(async (hook) => {
      await NocoCache.appendToList(
        context,
        CacheScope.HOOK,
        [hook.fk_model_id],
        `${CacheScope.HOOK}:${id}`,
      );
      return hook;
    });
  }

  // temporary
  // TODO: remove after v2 has been sunsetted
  public static async insertV2(
    context: NcContext,
    hook: Partial<Hook>,
    ncMeta = Noco.ncMeta,
  ) {
    const insertObj: Partial<Hook> & { operation?: string | string[] } =
      extractProps(hook, [
        'fk_model_id',
        'title',
        'description',
        'env',
        'type',
        'event',
        'operation',
        'async',
        'url',
        'headers',
        'condition',
        'notification',
        'retries',
        'retry_interval',
        'timeout',
        'active',
        'base_id',
        'version',
        'source_id',
        'trigger_field',
        'comment_config',
      ]);

    if (insertObj.notification && typeof insertObj.notification === 'object') {
      insertObj.notification = JSON.stringify(insertObj.notification);
    }

    if (
      insertObj.comment_config &&
      typeof insertObj.comment_config === 'object'
    ) {
      insertObj.comment_config = JSON.stringify(
        insertObj.comment_config,
      ) as any;
    }

    // Replay-only: preserve sandbox entity ID for idempotent merge
    if (isReplay() && hook.id) {
      insertObj.id = hook.id;
    }

    const model = await Model.getByIdOrName(
      context,
      { id: hook.fk_model_id },
      ncMeta,
    );

    if (!insertObj.source_id) {
      insertObj.source_id = model.source_id;
    }

    const { id } = await ncMeta.metaInsert2(
      context.workspace_id,
      context.base_id,
      MetaTable.HOOKS,
      insertObj,
    );
    if (hook.trigger_fields && hook.trigger_fields.length > 0) {
      await ncMeta.bulkMetaInsert(
        context.workspace_id,
        context.base_id,
        MetaTable.HOOK_TRIGGER_FIELDS,
        hook.trigger_fields.map((colId) => {
          return {
            fk_hook_id: id,
            fk_column_id: colId,
          };
        }),
        true,
      );
    }

    await NocoCache.incrHashField(
      'root',
      `${CacheScope.RESOURCE_STATS}:workspace:${context.workspace_id}`,
      PlanLimitTypes.LIMIT_WEBHOOK_PER_WORKSPACE,
      1,
    );

    return this.get(context, id, false, ncMeta).then(async (hook) => {
      await NocoCache.appendToList(
        context,
        CacheScope.HOOK,
        [hook.fk_model_id],
        `${CacheScope.HOOK}:${id}`,
      );
      return hook;
    });
  }

  public static async update(
    context: NcContext,
    hookId: string,
    hook: Partial<Hook>,
    ncMeta = Noco.ncMeta,
  ) {
    const updateObj: HookType & { operation?: HookType['operation'] | string } =
      extractProps(hook, [
        'title',
        'description',
        'env',
        'type',
        'event',
        'operation',
        'async',
        'payload',
        'url',
        'headers',
        'condition',
        'notification',
        'retries',
        'retry_interval',
        'timeout',
        'active',
        'version',
        'trigger_field',
        'comment_config',
      ]);

    if (
      updateObj.version &&
      updateObj.operation &&
      updateObj.version === 'v1' &&
      ['bulkInsert', 'bulkUpdate', 'bulkDelete'].includes(
        updateObj.operation as any,
      )
    ) {
      NcError.badRequest(`${updateObj.operation} not supported in v1 hook`);
    }

    if (updateObj.notification && typeof updateObj.notification === 'object') {
      updateObj.notification = JSON.stringify(updateObj.notification);
    }

    if (
      updateObj.comment_config &&
      typeof updateObj.comment_config === 'object'
    ) {
      (updateObj as any).comment_config = JSON.stringify(
        updateObj.comment_config,
      );
    }

    // [DEPRECATED]: should not need to check for v3
    if (updateObj.version === 'v3') {
      (updateObj as any).operation = operationArrToCode(
        updateObj.operation as HookType['operation'],
      );
    }

    // set meta
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.HOOKS,
      updateObj,
      hookId,
    );
    // [DEPRECATED]: should not need to check for v3
    if (updateObj.version === 'v3') {
      await ncMeta.metaDelete(
        context.workspace_id,
        context.base_id,
        MetaTable.HOOK_TRIGGER_FIELDS,
        {
          fk_hook_id: hookId,
        },
      );

      await ncMeta.bulkMetaInsert(
        context.workspace_id,
        context.base_id,
        MetaTable.HOOK_TRIGGER_FIELDS,
        (hook.trigger_fields || []).map((colId) => {
          return {
            fk_hook_id: hookId,
            fk_column_id: colId,
          };
        }),
        true,
      );
      updateObj.trigger_fields = hook.trigger_fields;
    }

    await NocoCache.update(context, `${CacheScope.HOOK}:${hookId}`, updateObj);

    return this.get(context, hookId, false, ncMeta);
  }

  static async softDelete(
    context: NcContext,
    hookId: string,
    deleted: boolean,
    ncMeta = Noco.ncMeta,
  ) {
    await ncMeta.metaUpdate(
      context.workspace_id,
      context.base_id,
      MetaTable.HOOKS,
      { deleted },
      hookId,
    );
    await NocoCache.update(context, `${CacheScope.HOOK}:${hookId}`, {
      deleted,
    });

    // Adjust workspace resource stats cache: -1 on trash, +1 on restore.
    await NocoCache.incrHashField(
      'root',
      `${CacheScope.RESOURCE_STATS}:workspace:${context.workspace_id}`,
      PlanLimitTypes.LIMIT_WEBHOOK_PER_WORKSPACE,
      deleted ? -1 : 1,
    );
  }

  static async delete(context: NcContext, hookId: any, ncMeta = Noco.ncMeta) {
    // Delete Hook Filters
    const filterList = await ncMeta.metaList2(
      context.workspace_id,
      context.base_id,
      MetaTable.FILTER_EXP,
      {
        condition: { fk_hook_id: hookId },
      },
    );
    for (const filter of filterList) {
      await NocoCache.deepDel(
        context,
        `${CacheScope.FILTER_EXP}:${filter.id}`,
        CacheDelDirection.CHILD_TO_PARENT,
      );
      await HookFilter.delete(context, filter.id, ncMeta);
    }
    // Delete Hook
    await NocoCache.deepDel(
      context,
      `${CacheScope.HOOK}:${hookId}`,
      CacheDelDirection.CHILD_TO_PARENT,
    );

    await NocoCache.incrHashField(
      'root',
      `${CacheScope.RESOURCE_STATS}:workspace:${context.workspace_id}`,
      PlanLimitTypes.LIMIT_WEBHOOK_PER_WORKSPACE,
      -1,
    );

    await ncMeta.metaDelete(
      context.workspace_id,
      context.base_id,
      MetaTable.HOOK_TRIGGER_FIELDS,
      {
        fk_hook_id: hookId,
      },
    );

    return await ncMeta.metaDelete(
      context.workspace_id,
      context.base_id,
      MetaTable.HOOKS,
      hookId,
    );
  }

  static async hookUsages(
    context: NcContext,
    hookId: string,
    ncMeta = Noco.ncMeta,
  ) {
    return await ncMeta.metaList2(
      context.workspace_id,
      context.base_id,
      MetaTable.COL_BUTTON,
      {
        condition: { fk_webhook_id: hookId },
      },
    );
  }

  static async deleteTriggersByColumnId(
    context: NcContext,
    columnId: string,
    ncMeta = Noco.ncMeta,
  ) {
    await ncMeta.metaDelete(
      context.workspace_id,
      context.base_id,
      MetaTable.HOOK_TRIGGER_FIELDS,
      {
        fk_column_id: columnId,
      },
    );
  }
}
