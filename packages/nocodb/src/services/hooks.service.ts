import { Inject, Injectable } from '@nestjs/common';
import {
  AppEvents,
  EventType,
  MetaEventType,
  NcBaseError,
  OperationSource,
  WebhookEvents,
} from 'nocodb-sdk';
import View from '../models/View';
import type {
  FilterReqType,
  HookReqType,
  HookTestReqType,
  HookType,
} from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import type { MetaService } from '~/meta/meta.service';
import NocoSocket from '~/socket/NocoSocket';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { captureForTrace } from '~/decorators/trace-command.decorator';
import { validatePayload } from '~/helpers';
import { NcError } from '~/helpers/catchError';
import { claimObjectTitle } from '~/helpers/customObjects';
import {
  populateSampleCommentPayload,
  populateSamplePayload,
  populateSamplePayloadV2,
  populateSamplePayloadView,
} from '~/helpers/populateSamplePayload';
import { invokeWebhook, parseBody } from '~/helpers/webhookHelpers';
import { isInternalUrl } from '~/utils/ssrf';
import {
  reportInternalUrlLiteral,
  withoutSsrfSignals,
  withSsrfSignalsUnless,
} from '~/helpers/ssrfSignals';
import { isEE } from '~/utils';
import {
  BaseUser,
  BaseVariable,
  ButtonColumn,
  Filter,
  Hook,
  HookLog,
  Model,
} from '~/models';
import { DatasService } from '~/services/datas.service';
import { JobTypes } from '~/interface/Jobs';
import { IJobsService } from '~/modules/jobs/jobs-service.interface';
import { MetaDependencyEventHandler } from '~/services/meta-dependency/event-handler.service';
import { isReplay } from '~/helpers/replayScope';
import { withFilterOwner } from '~/helpers/filterOwnerHelpers';
import { withScopedMetaCache } from '~/helpers/scopedMetaCache';
import Noco from '~/Noco';
import { MetaTable } from '~/utils/globals';

const SUPPORTED_HOOK_VERSION = ['v3'];
/** Longer than `last_active_at` can lag behind. */
const LAST_ACTIVE_LAG_MS = 10 * 60 * 1000;

function parseHttpUrl(target: string): URL | null {
  try {
    const url = new URL(target.trim());
    return ['http:', 'https:'].includes(url.protocol) && url.hostname
      ? url
      : null;
  } catch {
    return null;
  }
}

// Scheme + host part of a url template, e.g. `{{ vars.API_BASE }}` in `{{ vars.API_BASE }}/orders`.
function urlTemplateOrigin(target: string): string {
  return target.trim().match(/^(?:[^/?#]*\/\/)?[^/?#]*/)?.[0] ?? '';
}

@Injectable()
export class HooksService {
  constructor(
    protected readonly appHooksService: AppHooksService,
    protected readonly dataService: DatasService,
    @Inject('JobsService') protected readonly jobsService: IJobsService,
    protected readonly metaDependencyEventHandler: MetaDependencyEventHandler,
  ) {}

  // Comment-source webhooks are an EE-only trigger (the firing handler lives in
  // the EE layer). Reject creating/updating one on a CE backend so a hook that
  // can never fire isn't silently persisted.
  validateCommentEvent(context: NcContext, hook: HookReqType) {
    if (hook?.event === WebhookEvents.COMMENT && !isEE) {
      NcError.get(context).badRequest(
        'Comment webhooks are only available in NocoDB Enterprise',
      );
    }
  }

  private parseNotification(
    notificationJsonOrObject: string | Record<string, any>,
  ): { type?: string; payload?: { path?: unknown } } {
    try {
      return (
        (typeof notificationJsonOrObject === 'string'
          ? JSON.parse(notificationJsonOrObject)
          : notificationJsonOrObject) ?? {}
      );
    } catch {
      return {};
    }
  }

  /**
   * `skipTargetCheck` skips the SSRF check: copies of stored hooks
   * (duplicate/import/replay) and updates that keep the url. Sends are still
   * blocked by the filtering agent. `tableId`, `userId`: a url one of its hooks
   * already has isn't held against a colleague who tests or copies that hook.
   */
  async validateHookPayload(
    context: NcContext,
    notificationJsonOrObject: string | Record<string, any>,
    {
      skipTargetCheck = false,
      tableId,
      userId,
    }: { skipTargetCheck?: boolean; tableId?: string; userId?: string } = {},
  ) {
    const notification = this.parseNotification(notificationJsonOrObject);

    if (
      notification.type !== 'URL' &&
      notification.type !== 'Script' &&
      process.env.NC_CLOUD === 'true'
    ) {
      NcError.get(context).badRequest(
        'Only URL and Script notifications are supported. To send an email on record events, use a workflow with a send-email node',
      );
    }

    if (skipTargetCheck || notification.type !== 'URL') return;

    const path = notification.payload?.path;
    const target = typeof path === 'string' ? path.trim() : '';
    if (!target) {
      NcError.get(context).badRequest('Invalid URL');
    }

    await withSsrfSignalsUnless(
      () => this.isSavedByAnother(context, tableId, path, userId),
      () => this.validateHookTarget(context, target),
    );
  }

  private async validateHookTarget(context: NcContext, target: string) {
    // Base variables render now; row data (`{{ data.x }}`) only exists at send time.
    const vars = context.base_id
      ? await BaseVariable.listAsMap(context, context.base_id)
      : {};
    const rendered = parseBody(target, {}, vars).replace(
      /\{\{[\s\S]*?\}\}/g,
      'x',
    );
    const url = parseHttpUrl(rendered);

    const hostFromVariable = urlTemplateOrigin(target).includes('{{');

    // A scheme/host from a variable that is not set here (e.g. another
    // environment) is checked when the hook sends.
    if (!url && !hostFromVariable) {
      // e.g. gopher://169.254.169.254
      reportInternalUrlLiteral(rendered);
      NcError.get(context).badRequest(`Invalid URL: ${target}`);
    }

    const isInternal = () => isInternalUrl(url.href, OperationSource.HOOKS);
    if (
      url &&
      (await (hostFromVariable ? withoutSsrfSignals(isInternal) : isInternal()))
    ) {
      NcError.get(context).badRequest(
        'URL not allowed: private/link-local address',
      );
    }

    // Catches metadata hostnames, which don't resolve from here.
    if (url && !hostFromVariable) reportInternalUrlLiteral(url.href);
  }

  /**
   * Hooks don't record who made them, so one is only surely the user's own when
   * nobody else in the base used the app since: inviting somebody isn't enough.
   */
  private async isSavedByAnother(
    context: NcContext,
    tableId: string | undefined,
    path: unknown,
    userId: string | undefined,
  ): Promise<boolean> {
    if (!tableId) return false;
    const hooks = await Hook.list(context, { fk_model_id: tableId });
    const savedAt = hooks
      .filter(
        (hook) =>
          this.parseNotification(hook.notification).payload?.path === path,
      )
      .map((hook) => new Date(hook.created_at).getTime());
    if (!savedAt.length) return false;
    const users = await BaseUser.getUsersList(context, {
      base_id: context.base_id,
      include_team_users: true,
    });
    const lastActive = await Noco.ncMeta
      .knexConnection(MetaTable.USERS)
      .whereIn(
        'id',
        users.map((user) => user.id).filter((id) => id !== userId),
      )
      .whereNotNull('last_active_at')
      .pluck('last_active_at');
    return lastActive.some(
      (at) =>
        new Date(at).getTime() >= Math.min(...savedAt) - LAST_ACTIVE_LAG_MS,
    );
  }

  async hookList(context: NcContext, param: { tableId: string }) {
    return await Hook.list(context, { fk_model_id: param.tableId });
  }

  async hookLogList(context: NcContext, param: { query: any; hookId: string }) {
    return await HookLog.list(
      context,
      { fk_hook_id: param.hookId },
      param.query,
    );
  }

  async hookCreate(
    context: NcContext,
    param: {
      tableId: string;
      hook: HookReqType;
      req: NcRequest;
    },
    option?: {
      isTableDuplicate?: boolean;
      // A copy, but of a hook this instance never checked.
      isFromElsewhere?: boolean;
    },
  ) {
    if (context.schema_locked) {
      NcError.get(context).schemaLocked();
    }

    // if isTableDuplicate, we let v2 to be created
    if (
      !option?.isTableDuplicate &&
      !SUPPORTED_HOOK_VERSION.includes((param.hook as any).version)
    ) {
      NcError.get(context).badRequest(
        'hook version is deprecated / not supported anymore',
      );
    }

    if (!param.hook?.trigger_field) {
      param.hook.trigger_field = false;
    }

    // A webhook the install's owner hangs off one of the publisher's tables is
    // theirs, and says so in its title.
    const hookModel = await Model.get(context, param.tableId);
    param.hook.title = await claimObjectTitle(
      context,
      'webhook',
      param.hook.title,
      { baseId: hookModel?.base_id, insideTable: hookModel?.table_name },
    );

    const isTrustedCopy = option?.isTableDuplicate && !option.isFromElsewhere;
    if (!isTrustedCopy) {
      const { operation } = param.hook as { operation?: unknown };
      validatePayload('swagger.json#/components/schemas/HookReq', {
        ...param.hook,
        // v1 and v2 webhooks store a single one.
        ...(option?.isFromElsewhere && typeof operation === 'string'
          ? { operation: [operation.replace(/^bulk/, '').toLowerCase()] }
          : {}),
      });
    }
    this.validateCommentEvent(context, param.hook);
    await this.validateHookPayload(context, param.hook.notification, {
      skipTargetCheck: isTrustedCopy || isReplay(),
      tableId: param.tableId,
      userId: param.req?.user?.id,
    });

    // if version is not in SUPPORTED_HOOK_VERSION, that means it's a duplicate table activity
    // then we use v2 insert
    // otherwise v3 insert
    const hook = !SUPPORTED_HOOK_VERSION.includes((param.hook as any).version)
      ? await Hook.insertV2(context, {
          ...param.hook,
          fk_model_id: param.tableId,
        } as any)
      : await Hook.insert(context, {
          ...param.hook,
          fk_model_id: param.tableId,
        } as any);

    const bundledFilters = (param.hook as any)?.filters as
      | FilterReqType[]
      | undefined;
    if (bundledFilters?.length) {
      for (const filter of bundledFilters) {
        await Filter.insert(
          context,
          withFilterOwner(filter, { fk_hook_id: hook.id }),
        );
      }

      // Snapshot the inserted tree so `HookCreateContract.extraCommandMeta`
      // can surface it as `meta.extra.filters` for downstream changelog
      // ops. Skipped during replay — `recordCommand` early-exits when
      // `isReplay()` is true, so this would just be wasted I/O.
      if (!isReplay()) {
        const roots = await Filter.rootFilterListByHook(context, {
          hookId: hook.id,
        });
        const walk = async (f: Filter): Promise<Record<string, unknown>> => {
          const children = f.is_group ? (await f.getChildren()) ?? [] : [];
          const childNodes = await Promise.all(
            children.map((c) => walk(c as Filter)),
          );
          return {
            ...(f as unknown as Record<string, unknown>),
            ...(childNodes.length ? { children: childNodes } : {}),
          };
        };
        captureForTrace(
          'filters',
          await Promise.all(roots.map((r) => walk(r as Filter))),
        );
      }
    }

    this.appHooksService.emit(AppEvents.WEBHOOK_CREATE, {
      hook,
      req: param.req,
      context,
      tableId: hook.fk_model_id,
    });

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'hook_create',
          payload: hook,
        },
      },
      context.socket_id,
    );

    return hook;
  }

  async hookDelete(
    context: NcContext,
    param: { hookId: string; req: NcRequest; skipTrash?: boolean },
    ncMeta?: MetaService,
  ) {
    if (context.schema_locked) {
      NcError.get(context).schemaLocked();
    }

    const hook = await Hook.get(context, param.hookId, false, ncMeta);

    if (!hook) {
      NcError.get(context).hookNotFound(param.hookId);
    }

    await Hook.delete(context, param.hookId, ncMeta);

    // Button-column FK cleanup + single-query cache clear are handled by
    // `HookDeleteButtonRefDependencyHandler` via the `HOOK_DELETED` meta event.
    await this.metaDependencyEventHandler.handleEvent(
      context,
      {
        eventType: MetaEventType.HOOK_DELETED,
        oldEntity: hook,
      },
      ncMeta,
    );

    this.appHooksService.emit(AppEvents.WEBHOOK_DELETE, {
      hook,
      req: param.req,
      context,
      tableId: hook.fk_model_id,
    });

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'hook_delete',
          payload: { id: hook.id, fk_model_id: hook.fk_model_id },
        },
      },
      context.socket_id,
    );

    return true;
  }

  async hookUpdate(
    context: NcContext,
    param: {
      hookId: string;
      hook: HookReqType;
      req: NcRequest;
    },
  ) {
    if (!SUPPORTED_HOOK_VERSION.includes((param.hook as any).version)) {
      NcError.get(context).badRequest(
        'hook version is deprecated / not supported anymore',
      );
    }

    if (!param.hook?.trigger_field) {
      param.hook.trigger_field = false;
    }

    validatePayload('swagger.json#/components/schemas/HookReq', param.hook);

    const hook = await Hook.get(context, param.hookId);

    if (!hook) {
      NcError.get(context).hookNotFound(param.hookId);
    }

    this.validateCommentEvent(context, param.hook);
    await this.validateHookPayload(context, param.hook.notification, {
      skipTargetCheck:
        isReplay() ||
        this.parseNotification(param.hook.notification).payload?.path ===
          this.parseNotification(hook.notification).payload?.path,
    });

    // If the webhook is being changed to manual trigger, set it to active
    if (param.hook.event === 'manual') {
      param.hook.active = true;
    }

    if (
      (hook.active && !param.hook.active) ||
      hook.event !== param.hook.event
    ) {
      const buttonCols = await Hook.hookUsages(context, param.hookId);
      if (buttonCols.length) {
        for (const button of buttonCols) {
          await ButtonColumn.update(context, button.fk_column_id, {
            fk_webhook_id: null,
          });
        }
      }
      await View.clearSingleQueryCache(context, hook.fk_model_id);
    }

    const res = await Hook.update(context, param.hookId, param.hook);

    const bundledFilters = (param.hook as any)?.filters as
      | FilterReqType[]
      | undefined;
    if (bundledFilters !== undefined) {
      const existing = await Filter.rootFilterListByHook(context, {
        hookId: param.hookId,
      });
      for (const f of existing) {
        await Filter.delete(context, f.id);
      }
      // Insert new tree. `Filter.insert` recurses through `children` and
      // propagates `fk_hook_id`. Pre-set ids are honored only under
      // `is_replay` (so undo→redo round-trips).
      for (const filter of bundledFilters) {
        await Filter.insert(
          context,
          withFilterOwner(filter, { fk_hook_id: param.hookId }),
        );
      }
    }

    this.appHooksService.emit(AppEvents.WEBHOOK_UPDATE, {
      hook: {
        ...hook,
        ...param.hook,
      },
      oldHook: hook,
      tableId: hook.fk_model_id,
      req: param.req,
      context,
    });

    const updatedHook = await Hook.get(context, param.hookId);

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'hook_update',
          payload: {
            ...updatedHook,
            had_filters_replaced: bundledFilters !== undefined,
          },
        },
      },
      context.socket_id,
    );

    return res;
  }

  async hookRestore(
    _context: NcContext,
    _param: { hookId: string; req: NcRequest },
    _ncMeta?: MetaService,
  ) {
    return false;
  }

  async hookTrigger(
    context: NcContext,
    param: {
      req: NcRequest;
      hookId: string;
      rowId: string;
    },
  ) {
    const hook = await Hook.get(context, param.hookId);

    if (!hook || hook.event !== 'manual') {
      NcError.get(context).badRequest('Hook not found');
    }

    const row = await this.dataService.dataRead(context, {
      rowId: param.rowId,
      query: {},
      baseName: hook.base_id,
      tableName: hook.fk_model_id,
    });

    if (!row) {
      NcError.get(context).badRequest('Row not found');
    }

    const model = await Model.get(context, hook.fk_model_id);

    try {
      await this.jobsService.add(JobTypes.HandleWebhook, {
        hookId: hook.id,
        modelId: model.id,
        viewId: null,
        prevData: null,
        newData: row,
        user: param.req.user,
        context,
        hookName: 'manual.trigger',
        ncSiteUrl: param.req.ncSiteUrl,
      });
    } catch (e) {
      NcError.get(context).webhookError(
        e?.message || 'Failed to trigger webhook',
      );
    }

    return true;
  }

  async hookTest(
    context: NcContext,
    param: {
      tableId: string;
      hookTest: HookTestReqType;
      req: NcRequest;
    },
  ) {
    validatePayload(
      'swagger.json#/components/schemas/HookTestReq',
      param.hookTest,
    );

    await this.validateHookPayload(context, param.hookTest.hook?.notification, {
      tableId: param.tableId,
      userId: param.req?.user?.id,
    });

    const model = await Model.getByIdOrName(context, { id: param.tableId });

    const {
      hook,
      payload: { data, user },
    } = param.hookTest;

    let view = null;

    if ((hook?.notification as any)?.trigger_form_id) {
      view = await View.get(
        context,
        (hook.notification as any).trigger_form_id,
      );
    }

    // Comment webhooks carry the comment envelope directly as `newData`
    // (constructCommentWebHookData wraps it) — there are no record `rows`.
    const isCommentHook = (hook?.event as any) === WebhookEvents.COMMENT;
    try {
      await invokeWebhook(context, {
        hook: new Hook(hook),
        model: model,
        view: view,
        prevData: isCommentHook ? null : data?.previous_rows ?? null,
        newData: isCommentHook ? data : data.rows,
        user: user,
        testFilters: (hook as any)?.filters,
        throwErrorOnFailure: true,
        testHook: true,
        hookName: hook.event + '.' + hook.operation[0],
        ncSiteUrl: param.req.ncSiteUrl,
        addJob: this.jobsService.add.bind(this.jobsService),
      });
    } catch (e) {
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      NcError.get(context).webhookError(
        e?.message || 'Failed to trigger webhook',
      );
    } finally {
      this.appHooksService.emit(AppEvents.WEBHOOK_TEST, {
        hook,
        req: param.req,
        context,
        tableId: hook.fk_model_id,
      });
    }

    return true;
  }

  async hookSamplePayload(
    context: NcContext,
    param: {
      tableId: string;
      event: string;
      operation: string;
      version: string;
      includeUser?: boolean;
      user?: any;
    },
  ) {
    // Read-only, and each link reloads its related table: one cache per call.
    context = withScopedMetaCache(context);
    const model = await Model.getByIdOrName(context, { id: param.tableId });

    if (param.version === 'v1') {
      return await populateSamplePayload(
        context,
        model,
        false,
        param.operation,
      );
    }
    if (param.event === WebhookEvents.VIEW) {
      return await populateSamplePayloadView(context, {
        viewOrModel: model,
        operation: param.operation,
        includeUser: param.includeUser,
        user: param.user,
        version: param.version,
      });
    }
    if (param.event === WebhookEvents.COMMENT) {
      return await populateSampleCommentPayload(
        context,
        model,
        param.operation,
        param.version,
        param.includeUser,
        param.user,
      );
    }

    return await populateSamplePayloadV2(
      context,
      model,
      param.operation,
      'records',
      param.includeUser,
      param.user,
    );
  }

  async tableSampleData(
    context: NcContext,
    param: {
      tableId: string;
      event: HookType['event'][number];
      operation: HookType['operation'][number];
      version: any; // HookType['version'];
      includeUser?: boolean;
    },
  ) {
    // Read-only, and each link reloads its related table: one cache per call.
    context = withScopedMetaCache(context);
    const model = await Model.getByIdOrName(context, { id: param.tableId });

    if (param.version === 'v1') {
      return await populateSamplePayload(
        context,
        model,
        false,
        param.operation,
      );
    }
    if (param.event === WebhookEvents.VIEW) {
      return await populateSamplePayloadView(context, {
        viewOrModel: model,
        operation: param.operation,
        includeUser: param.includeUser,
        user: undefined,
        version: param.version,
      });
    }
    if (param.event === WebhookEvents.COMMENT) {
      return await populateSampleCommentPayload(
        context,
        model,
        param.operation as string,
        param.version,
        param.includeUser,
        undefined,
      );
    }

    return await populateSamplePayloadV2(
      context,
      model,
      param.operation,
      undefined,
      param.includeUser,
      undefined,
      param.version,
    );
  }

  async hookLogCount(context: NcContext, param: { hookId: string }) {
    return await HookLog.count(context, { hookId: param.hookId });
  }
}
