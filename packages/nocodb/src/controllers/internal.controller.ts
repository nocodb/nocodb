import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Logger,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import {
  INTERNAL_BATCH_MAX_SIZE,
  NcContext,
  NcRequest,
  SourceRestriction,
} from 'nocodb-sdk';
import {
  editorPersonalViewOnlyPermissions,
  markPersonalViewIfNeeded,
  personalViewOwnerAllowedPermissions,
  resolveRequestTable,
  TABLE_ADDRESSING_KEYS,
  tableVisibilityCache,
  VIEW_KEY,
} from 'src/middlewares/extract-ids/extract-ids.helpers';
import type { InternalApiModule } from '~/utils/internal-type';
import { QueryGuardInterceptor } from '~/interceptors/query-guard/query-guard.interceptor';
import { sourceRestrictions } from '~/utils/acl';
import { OPERATION_SCOPES } from '~/controllers/internal/operationScopes';
import { INTERNAL_API_MODULE_PROVIDER_KEY } from '~/utils/internal-type';
import { TenantContext } from '~/decorators/tenant-context.decorator';
import { GlobalGuard } from '~/guards/global/global.guard';
import { MetaApiLimiterGuard } from '~/guards/meta-api-limiter.guard';
import { NcError } from '~/helpers/catchError';
import { mapExceptionToResponse } from '~/filters/global-exception/exception-mapper';
import { AclMiddleware } from '~/middlewares/extract-ids/extract-ids.middleware';
import {
  InternalGETResponseType,
  InternalPOSTResponseType,
} from '~/utils/internal-type';
import {
  Filter,
  FormViewColumn,
  GridViewColumn,
  ListViewColumn,
  Sort,
  TimelineViewColumn,
  View,
} from '~/models';
import RowColorCondition from '~/models/RowColorCondition';
import { RootScopes } from '~/utils/globals';
import { ncTrace, traceName } from '~/helpers/ncTrace';

// Operations that must never run inside the batch envelope. A batch sub-op
// inherits the envelope request's already-resolved entity context (source /
// base) through the prototype chain, so a source-restricted *write* could be
// authorized against the outer request's source while targeting a different,
// restricted one. We block exactly the source-restricted (data/schema-readonly)
// operations — the authoritative mutation set from `sourceRestrictions`. This
// closes the bypass without constraining reads: the frontend legitimately
// batches read-only ops both from `BATCHABLE_INTERNAL_OPERATIONS` and via the
// per-call `_batch: true` escape hatch (e.g. `refTableGet`), and enumerating
// every current/future batchable read on the server would be brittle and has
// broken the UI before. Reads carry no source-restriction, so allowing them is
// safe; the write vector is what this — plus per-sub-op `ncSourceId` isolation
// and the data-service read-only guard — shuts down.
const BATCH_BLOCKED_OPERATIONS: ReadonlySet<string> = new Set<string>([
  ...Object.keys(sourceRestrictions[SourceRestriction.DATA_READONLY]),
  ...Object.keys(sourceRestrictions[SourceRestriction.SCHEMA_READONLY]),
  // Search limits come from QueryGuardInterceptor, which a batch sub-op never passes.
  'baseRecordSearch',
]);

/**
 * Ops that address their table only through the body: body key → the
 * `resolveRequestTable` key it is resolved as. The extract-ids middleware reads
 * params and query only, so without this the table visibility gate never sees
 * these tables.
 */
export const BODY_TABLE_ID_KEYS: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = {
  buttonRun: { columnId: 'columnId' },
  commentRow: { fk_model_id: 'fk_model_id' },
};

// `?operation[]=x` parses to an array, which slips past Set lookups but is
// coerced back to 'x' by object keys. Own keys only, so `__proto__` or
// `toString` never reach a lookup.
export function assertOperationName(
  operation: unknown,
): asserts operation is string {
  if (typeof operation !== 'string' || !operation) {
    NcError.get().badRequest('`operation` must be a string');
  } else if (!Object.hasOwn(OPERATION_SCOPES, operation)) {
    NcError.notFound(`Unknown internal operation "${operation}"`);
  }
}

@Controller()
@UseInterceptors(QueryGuardInterceptor)
@UseGuards(MetaApiLimiterGuard, GlobalGuard)
export class InternalController {
  constructor(
    protected readonly aclMiddleware: AclMiddleware,
    @Inject(INTERNAL_API_MODULE_PROVIDER_KEY)
    protected readonly internalApiModules: InternalApiModule<any>[],
  ) {
    if (!this.internalApiModuleMap) {
      this.internalApiModuleMap = {};
    }
    // Enforce one HTTP method per operation name. `runBatchedOp` falls back
    // from POST → GET when looking up the dispatcher, so an operation
    // accidentally registered under both methods would resolve to the POST
    // module in batched mode and the GET module in non-batched mode —
    // silently splitting one logical operation into two code paths.
    // Failing loud at startup is cheaper than chasing that drift later.
    const opToMethod = new Map<string, string>();
    for (const each of internalApiModules) {
      this.internalApiModuleMap[each.httpMethod] =
        this.internalApiModuleMap[each.httpMethod] ?? {};
      for (const operation of each.operations) {
        const prevMethod = opToMethod.get(operation);
        if (prevMethod && prevMethod !== each.httpMethod) {
          throw new Error(
            `Internal operation "${operation}" is registered for both ` +
              `${prevMethod} and ${each.httpMethod}. Each operation must ` +
              `be bound to exactly one HTTP method so batched and ` +
              `non-batched dispatch resolve to the same handler.`,
          );
        }
        opToMethod.set(operation, each.httpMethod);
        this.internalApiModuleMap[each.httpMethod][operation] = each;
      }
      // Aggregate each module's self-declared public-base-blocked operations.
      for (const operation of each.publicBaseBlockedOperations ?? []) {
        this.publicBaseBlockedOperations.add(operation);
      }
      for (const operation of each.apiTokenBlockedOperations ?? []) {
        this.apiTokenBlockedOperations.add(operation);
      }
    }
  }

  protected internalApiModuleMap: Record<
    string,
    Record<string, InternalApiModule<any>>
  > = {};

  /**
   * Operations that must be denied to public shared-base sessions, aggregated
   * from each module's `publicBaseBlockedOperations`. Consulted in `checkAcl`
   * to set `blockPublicBaseAccess` on the ACL gate — see `InternalApiModule`.
   */
  protected publicBaseBlockedOperations = new Set<
    keyof typeof OPERATION_SCOPES
  >();

  /** Operations refused to API-token auth, from `apiTokenBlockedOperations`. */
  protected apiTokenBlockedOperations = new Set<
    keyof typeof OPERATION_SCOPES
  >();

  protected async checkAcl(
    operation: keyof typeof OPERATION_SCOPES,
    req: NcRequest,
    scope?: string,
  ) {
    assertOperationName(operation);
    return ncTrace.span('acl.op', null, () =>
      this.checkOpAcl(operation, req, scope),
    );
  }

  private async checkOpAcl(
    operation: keyof typeof OPERATION_SCOPES,
    req: NcRequest,
    scope?: string,
  ) {
    // For filter/sort/view operations, extract view to check personal view ownership
    const filterSortOperations = [
      'filterList',
      'filterChildrenList',
      'filterCreate',
      'filterUpdate',
      'filterDelete',
      'sortList',
      'sortCreate',
      'sortUpdate',
      'sortDelete',
      'viewUpdate',
      'viewColumnUpdate',
      'viewColumnCreate',
      'hideAllColumns',
      'showAllColumns',
      'gridViewUpdate',
      'gridColumnUpdate',
      'galleryViewUpdate',
      'kanbanViewUpdate',
      'mapViewUpdate',
      'calendarViewUpdate',
      'timelineViewUpdate',
      'timelineColumnUpdate',
      'listColumnUpdate',
      'formColumnUpdate',
      'viewRowColorConditionAdd',
      'viewRowColorConditionUpdate',
      'viewRowColorConditionDelete',
      'viewRowColorSelectAdd',
      'viewRowColorInfoDelete',
      'rowColorConditionsFilterCreate',
    ];

    if (
      filterSortOperations.includes(operation as string) ||
      editorPersonalViewOnlyPermissions.includes(operation as string) ||
      personalViewOwnerAllowedPermissions.includes(operation as string)
    ) {
      // Prefer request context over bypass to avoid stale cache reads
      const context = req.context ?? {
        workspace_id: RootScopes.BYPASS,
        base_id: RootScopes.BYPASS,
      };

      // Views of every child id the request carries, plus viewId in query
      // (or body for create operations such as filterCreate / sortCreate).
      const views = new Map<string, View>();
      // A child row that exists without a view (webhook, link, button or
      // widget filter, lookup sort) belongs to some other owner.
      let hasViewlessChild = false;
      const addView = async (viewId?: string | null) => {
        if (!viewId || views.has(viewId)) return;
        const found = await View.get(context, viewId);
        if (found) views.set(found.id, found);
      };
      const addChildView = async (
        child: { fk_view_id?: string } | null | undefined,
      ) => {
        if (!child) return;
        if (child.fk_view_id) await addView(child.fk_view_id);
        else hasViewlessChild = true;
      };
      const addRowColorConditionView = async (conditionId: string) => {
        const condition = await RowColorCondition.getById(context, conditionId);
        await addChildView(condition);
      };

      const filterIds = [
        req.query.filterId,
        ...(Array.isArray(req.body?.filters)
          ? req.body.filters.map((f) => f?.filterId)
          : []),
      ].filter(Boolean) as string[];
      for (const filterId of filterIds) {
        const filter = await Filter.get(context, filterId);
        if (filter?.fk_row_color_condition_id && !filter.fk_view_id) {
          await addRowColorConditionView(filter.fk_row_color_condition_id);
        } else {
          await addChildView(filter);
        }
      }
      if (req.query.sortId) {
        const sort = await Sort.get(context, req.query.sortId as string);
        await addChildView(sort);
      }
      if (req.query.gridViewColumnId) {
        const gridCol = await GridViewColumn.get(
          context,
          req.query.gridViewColumnId as string,
        );
        await addChildView(gridCol);
      }
      if (req.query.timelineViewColumnId) {
        const timelineCol = await TimelineViewColumn.get(
          context,
          req.query.timelineViewColumnId as string,
        );
        await addChildView(timelineCol);
      }
      if (req.query.listViewColumnId) {
        const listCol = await ListViewColumn.get(
          context,
          req.query.listViewColumnId as string,
        );
        await addChildView(listCol);
      }
      if (req.query.formColumnId) {
        // formColumnUpdate handler reads `req.query.formColumnId` (note:
        // not the more generic `formViewColumnId` the outer extract-ids
        // middleware recognises). Handle it here so VIEW_KEY is set
        // before the editor-personal gate runs.
        const formCol = await FormViewColumn.get(
          context,
          req.query.formColumnId as string,
        );
        await addChildView(formCol);
      }
      if (req.query.rowColorConditionId) {
        await addRowColorConditionView(req.query.rowColorConditionId as string);
      }
      await addView((req.query.viewId || req.body?.fk_view_id) as string);

      // Reject ids that resolve to different views (or a view and a viewless
      // child), or the ACL would check the wrong view.
      if (views.size > 1 || (hasViewlessChild && views.size > 0)) {
        NcError.get(context).badRequest('Item does not belong to this view');
      }

      const view = views.values().next().value ?? null;

      // Set view in request for personal view ownership check in ACL
      // middleware. markPersonalViewIfNeeded covers both Personal and
      // Locked lock_types — the editor + locked-view gate relies on
      // VIEW_KEY being set for locked views too.
      if (view) {
        req[VIEW_KEY] = undefined;
        markPersonalViewIfNeeded(req, view);
      }
    }

    await this.scopeReqToBodyTable(operation, req);

    await this.aclMiddleware.aclFn(
      operation,
      {
        scope,
        blockPublicBaseAccess: this.publicBaseBlockedOperations.has(operation),
        blockApiTokenAccess: this.apiTokenBlockedOperations.has(operation),
      },
      null,
      req,
    );
  }

  protected bodyTableIdKeys(
    operation: string,
  ): Readonly<Record<string, string>> | undefined {
    return BODY_TABLE_ID_KEYS[operation];
  }

  /** Points the table visibility gate at the table a body-addressed op targets. */
  protected async scopeReqToBodyTable(operation: string, req: NcRequest) {
    const keys = this.bodyTableIdKeys(operation);
    if (!keys || !req.ncBaseId || !req.context) return;

    const body = req.body ?? {};
    const ids: Record<string, unknown> = {};
    for (const [bodyKey, key] of Object.entries(keys)) {
      const id = body[bodyKey];
      if (id === undefined || id === null) continue;
      if (typeof id !== 'string') {
        // the AI preview sends its unsaved field as an object
        if (bodyKey === 'column' && !Array.isArray(id)) continue;
        NcError.get(req.context).invalidRequestBody(
          `'${bodyKey}' must be a single id`,
        );
      }
      // Two body keys may share a resolver key; both must be checked.
      ids[key] = [ids[key] ?? [], id].flat();
    }

    req.context.ncTableId = await resolveRequestTable(
      req.context,
      req.context.ncTableId,
      ids,
    );
  }

  @Get(['/api/v2/internal/:workspaceId/:baseId'])
  protected async internalAPI(
    @TenantContext() context: NcContext,
    @Param('workspaceId') workspaceId: string,
    @Param('baseId') baseId: string,
    @Query('operation') operation: keyof typeof OPERATION_SCOPES,
    @Req() req: NcRequest,
  ): InternalGETResponseType {
    assertOperationName(operation);
    await this.checkAcl(operation, req, OPERATION_SCOPES[operation]);
    const module = this.internalApiModuleMap['GET'][operation];

    if (module) {
      return module.handle(context, {
        workspaceId,
        baseId,
        operation,
        req,
      });
    }
    return NcError.notFound('Operation');
  }

  @Post(['/api/v2/internal/:workspaceId/:baseId'])
  // return 200 instead 201 for more generic operations
  @HttpCode(200)
  protected async internalAPIPost(
    @TenantContext() context: NcContext,
    @Param('workspaceId') workspaceId: string,
    @Param('baseId') baseId: string,
    @Query('operation') operation: keyof typeof OPERATION_SCOPES,
    @Body() payload: any,
    @Req() req: NcRequest,
  ): InternalPOSTResponseType {
    assertOperationName(operation);
    // batch carries sub-ops with their own scopes — base, workspace,
    // org — including workspace-scope routes with the `baseId='nc'`
    // sentinel. Enforcing a single fixed scope on the envelope itself
    // rejects valid mixed-scope batches, so short-circuit before
    // checkAcl. The per-sub-op `checkAcl` call inside handleBatch is the
    // real authorization gate; authentication is already enforced by
    // GlobalGuard above this controller.
    if (operation === 'batch') {
      return this.handleBatch(
        context,
        workspaceId,
        baseId,
        payload,
        req,
      ) as InternalPOSTResponseType;
    }

    await this.checkAcl(operation, req, OPERATION_SCOPES[operation]);

    const module = this.internalApiModuleMap['POST'][operation];

    if (module) {
      return module.handle(context, {
        workspaceId,
        baseId,
        operation,
        req,
        payload,
      });
    }
    return NcError.notFound('Operation');
  }

  /**
   * Generic batch envelope — runs many internal-API operations as a single
   * HTTP request. The envelope itself passes one outer ACL check (the
   * `batch` permission, granted to every base member). Each sub-op then
   * re-enters `checkAcl` with its own operation name so authorization is
   * enforced on a per-op basis. Sub-ops run concurrently via
   * `Promise.allSettled`, so one failure doesn't poison the rest of the
   * batch — failed entries surface as `{ status, error }` in the response.
   *
   * Response is an array in the same order as the input `operations`
   * array. Position-indexed mapping is simpler on both sides (no id
   * generation, smaller payload) and matches how the frontend batcher
   * tracks pending promises.
   */
  protected async handleBatch(
    context: NcContext,
    workspaceId: string,
    baseId: string,
    payload: { operations?: BatchSubOp[] } | null | undefined,
    req: NcRequest,
  ): Promise<{ results: BatchSubOpResult[] }> {
    const ops = payload?.operations;
    if (!Array.isArray(ops) || ops.length === 0) {
      NcError.badRequest('`operations` array is required');
    }
    if (ops.length > INTERNAL_BATCH_MAX_SIZE) {
      NcError.badRequest(
        `Batch too large (max ${INTERNAL_BATCH_MAX_SIZE} operations)`,
      );
    }

    for (const op of ops) {
      if (!op || typeof op !== 'object') {
        NcError.badRequest('Each batched operation must be an object');
      }
      if (!op.operation || typeof op.operation !== 'string') {
        NcError.badRequest(
          'Each batched operation must have a string `operation`',
        );
      }
      // No recursive batching — keeps the failure model and timing simple.
      if (op.operation === 'batch') {
        NcError.badRequest('Nested batch is not allowed');
      }
      // Source-restricted (data/schema read-only) write operations must not run
      // inside a batch — see BATCH_BLOCKED_OPERATIONS. The sub-request inherits
      // the envelope's resolved source through the prototype chain, so such a
      // write could otherwise be authorized against the outer request's source
      // while targeting a different, restricted one.
      if (BATCH_BLOCKED_OPERATIONS.has(op.operation)) {
        NcError.badRequest(
          `Operation "${op.operation}" is not allowed in a batch`,
        );
      }
    }

    // Created before the fan-out so the sub-requests share the verdicts.
    tableVisibilityCache(req);

    const settled = await Promise.allSettled(
      ops.map((op) =>
        ncTrace.span(
          `op ${traceName(op.operation) ?? 'invalid'}`,
          { 'nc.op': traceName(op.operation), 'nc.batched': true },
          () => this.runBatchedOp(context, workspaceId, baseId, op, req),
        ),
      ),
    );

    // Route each sub-op rejection through the same mapper the global
    // exception filter uses. V1 errors (Forbidden, NotFound, BadRequestV2,
    // Unauthorized, UnprocessableEntity) don't carry a numeric `code` so a
    // naive `err.code ?? 500` collapses them all to 500 — which silently
    // breaks status-aware branches on the frontend (e.g. `e.response.status
    // === 403` upgrade prompts) for any batched call. Delegating to the
    // shared mapper keeps the envelope's per-sub-op statuses identical to
    // what the same op would return through the non-batched HTTP path.
    const apiVersion = (req as any).ncApiVersion;
    const results: BatchSubOpResult[] = settled.map((r) => {
      if (r.status === 'fulfilled') {
        return { status: 200, data: r.value ?? null };
      }
      const err = r.reason;
      const mapped = mapExceptionToResponse(err, apiVersion);

      // Unhandled (default-500) sub-op errors must follow the same
      // observability path as the non-batched route — otherwise the
      // highest-frequency fan-out reads (filterList, viewColumnList,
      // columnsHash, widgetDataGet, dataAggregate…) lose Sentry capture +
      // structured logs the moment they start flowing through the batch
      // envelope. Mirror `GlobalExceptionFilter`'s side effects.
      if (mapped.unhandled) {
        this.reportSubOpException(err, req);
      }

      const body = mapped.body ?? {};
      const message =
        body.message ?? body.msg ?? err?.message ?? 'Internal error';
      const errorCode = typeof body.error === 'string' ? body.error : undefined;
      return {
        status: mapped.status,
        error: {
          message,
          ...(errorCode ? { error: errorCode } : {}),
        },
      };
    });

    return { results };
  }

  /**
   * Side-effect hook for unhandled (default-500) sub-op rejections inside
   * the batch envelope. Mirrors `GlobalExceptionFilter`'s
   * `captureException` + `logError` so monitoring stays at parity with
   * the non-batched route. Override in EE to add workspace/user context
   * and paid-workspace telemetry, matching the EE filter.
   */
  protected reportSubOpException(exception: any, _req: NcRequest) {
    Sentry.captureException(exception);
    this.logger.error(exception?.message, exception?.stack);
  }

  protected logger = new Logger(InternalController.name);

  /**
   * Run a single sub-op as if it were an independent request. We don't
   * mutate the incoming `req` — sub-ops execute concurrently, so each one
   * gets a thin clone with the sub-op's `query`/`body` merged in. The
   * original `req`'s prototype, headers, user, etc. flow through unchanged.
   *
   * IMPORTANT — concurrency contract for batchable operations:
   *
   *   Sub-ops run via `Promise.allSettled`, so anything _not_ defensively
   *   copied below is observed concurrently across siblings. We make
   *   shallow copies of `context` and `req` here, which means:
   *
   *     • Re-assigning `subContext.foo = ...` / `subReq.foo = ...` is
   *       safe (only the local copy is affected).
   *     • Mutating nested shared state — `subContext.user.x = ...`,
   *       `subReq.headers[k] = ...`, `subReq.context.x = ...` — still
   *       leaks across siblings.
   *
   *   The batchable allowlist is read-only by contract (see
   *   `BATCHABLE_INTERNAL_OPERATIONS` in nocodb-sdk). Handlers that need
   *   to write to `context` / `req` MUST NOT be added to that list.
   */
  protected async runBatchedOp(
    context: NcContext,
    workspaceId: string,
    baseId: string,
    subOp: BatchSubOp,
    req: NcRequest,
  ): Promise<any> {
    const operation = subOp.operation as keyof typeof OPERATION_SCOPES;
    const scope = OPERATION_SCOPES[operation];
    if (!scope) {
      NcError.notFound(`Unknown internal operation "${operation}"`);
    }

    // Per-sub-op defensive copies. Shallow is enough for the current
    // read-only allowlist — see the concurrency contract above.
    const subContext: NcContext = { ...context };
    // Object.create keeps the Express request prototype + own props intact;
    // we shadow `query` / `body` for the sub-op and rely on the prototype
    // chain for everything else (user, headers, route, etc.).
    const subReq: NcRequest = Object.create(req);
    subReq.query = buildSubOpQuery(req, subOp, operation);
    subReq.body = subOp.payload ?? {};

    // Do NOT let the sub-op inherit the envelope request's resolved source
    // through the prototype chain. `ncSourceId` was extracted once, from the
    // outer request's tableId, and the source-level ACL (read-only / schema
    // restrictions) is keyed on it — inheriting it would authorize a sub-op
    // against a different source than the one it actually targets. Clear it as
    // an own property so the ACL cannot silently trust the wrong source.
    subReq.ncSourceId = undefined;
    // Same for the envelope's view: `checkAcl` resolves the sub-op's own.
    subReq[VIEW_KEY] = undefined;

    const module =
      this.internalApiModuleMap['POST']?.[operation] ??
      this.internalApiModuleMap['GET']?.[operation];

    if (!module) {
      NcError.notFound(`Operation "${operation}" not registered`);
    }

    // The envelope is a POST; the ACL must see the sub-op's own method, or
    // every batched read is judged as a write.
    subReq.method = module.httpMethod;

    await this.scopeSubReqToTable(subReq, subContext, subOp);

    // Per-sub-op authorization. `this.checkAcl` is overridable in EE so
    // license checks etc. layer on automatically through prototype dispatch.
    await this.checkAcl(operation, subReq, scope);

    return module.handle(subContext, {
      workspaceId,
      baseId,
      operation,
      payload: subOp.payload,
      req: subReq,
    });
  }

  /**
   * Point the per-role table visibility gate at the table the sub-op's own ids
   * address — never the envelope's. `subContext` becomes the sub-request's
   * context too, so what the ACL writes onto it reaches the handler.
   */
  protected async scopeSubReqToTable(
    subReq: NcRequest,
    subContext: NcContext,
    subOp: BatchSubOp,
  ) {
    subContext.ncTableId = subReq.ncBaseId
      ? await resolveSubOpTableId(subContext, subOp.query ?? {})
      : undefined;
    subReq.context = subContext;
  }
}

/** The envelope's query minus its table ids, overlaid with the sub-op's. */
export function buildSubOpQuery(
  req: NcRequest,
  subOp: BatchSubOp,
  operation: string,
): Record<string, any> {
  const envelopeQuery: Record<string, any> = { ...(req.query ?? {}) };
  // A sub-op takes its table ids from its own query only, so the handler and
  // the visibility gate always see the same target.
  for (const key of TABLE_ADDRESSING_KEYS) delete envelopeQuery[key];
  return { ...envelopeQuery, ...(subOp.query ?? {}), operation };
}

/**
 * The table a batched sub-op addresses, resolved from its own query ids the
 * same way the extract-ids middleware resolves a direct request's.
 */
function resolveSubOpTableId(
  context: NcContext,
  query: Record<string, any>,
): Promise<string | undefined> {
  return resolveRequestTable(context, undefined, query);
}

export interface BatchSubOp {
  operation: string;
  query?: Record<string, any>;
  payload?: any;
}

interface BatchSubOpResult {
  status: number;
  data?: any;
  error?: { message: string; error?: string };
}
