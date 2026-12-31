import { IntegrationWrapper } from '../integration';
import { NocoSDK } from '../sdk';
import type { NocoDBContext } from '../nocodb';
import {
  WorkflowNodeDefinition,
  WorkflowNodeCategory,
  WorkflowNodeCategoryType,
  VariableDefinition,
  TriggerActivationType,
  TriggerTestMode,
  LoopContext,
} from 'nocodb-sdk';

export interface WorkflowNodeLog {
  level: 'info' | 'warn' | 'error';
  message: string;
  ts?: number;
  data?: any;
}

export interface WorkflowNodeRunContext<TConfig = any> {
  workspaceId: string;
  baseId: string;
  testMode?: boolean;
  user?: {
    id: string;
    email?: string;
    display_name?: string;
  };
  inputs: {
    config: TConfig;
    title?: string;
  };
  /**
   * Config paths (dot-notation, e.g. `config.body`) whose stored template was rich text, so
   * their interpolated values were HTML-escaped. Decided once on the template: a node must not
   * re-derive it from the interpolated result, or a record value can flip the mode.
   */
  htmlInputPaths?: string[];
  /**
   * Aborted when the user cancels the run. Long-running nodes should stop
   * their work (requests, sandboxes) and return.
   */
  signal?: AbortSignal;
  /**
   * The same for one step of one run (execution, node, loop position) across
   * retries and resumes; unset when a step is tested on its own. Record writes
   * use it as their idempotency key, so a replayed step doesn't write twice.
   */
  stepKey?: string;
  /**
   * Load an integration by ID (AI, Auth, or any other integration type).
   * Returns an Integration wrapper containing the integration.
   *
   * @param integrationId - The ID of the integration to load
   * @returns Promise resolving to Integration wrapper
   *
   * @example
   * ```typescript
   * // Loading an Auth integration
   * const auth = await ctx.getIntegration(config.authIntegrationId);
   * const data = await auth.use(async (client) => {
   *   return client.api.getData();
   * });
   *
   * // Loading an AI integration with type
   * const ai = await ctx.getIntegration<AiIntegration>(config.aiIntegrationId);
   * const result = await integration.generateText({ prompt: 'Hello' });
   * ```
   */
  getIntegration?: <T = any>(integrationId: string) => Promise<T>;
}

/**
 * Context provided when activating external webhook triggers
 */
export interface WorkflowActivationContext {
  /** The webhook URL that external services should call */
  webhookUrl: string;
  /** Workflow ID */
  workflowId: string;
  /** Trigger node ID in the workflow */
  nodeId: string;
}

/**
 * State returned from onActivateHook that will be passed to onDeactivateHook
 * Store any data needed for cleanup (e.g., external webhook IDs, secrets)
 */
export type WorkflowActivationState = Record<string, any>;

/** A request received on a trigger's webhook URL. */
export interface WebhookDelivery {
  headers: Record<string, string | string[] | undefined>;
  /** The body exactly as received, for signature checks. */
  rawBody?: Buffer;
}

/**
 * Context provided to poll() method for polling-based triggers
 */
export interface PollingContext {
  /** Workflow ID */
  workflowId: string;
  /** Trigger node ID in the workflow */
  nodeId: string;
  /** Previous cursor/state from last successful poll (null on first poll) */
  previousCursor: Record<string, any> | null;
  /** When this poll was scheduled (ISO string) */
  scheduledTime: string;
}

/**
 * Result from poll() method containing detected items and updated cursor
 */
export interface PollingResult {
  /** New items detected since last poll */
  items: any[];
  /** Updated cursor/state for next poll (e.g., lastId, timestamp, etag) */
  cursor: Record<string, any>;
  /** Optional: Override default batch behavior for this poll ('single' = one workflow per item, 'batch' = all items in single workflow) */
  batchMode?: 'single' | 'batch';
}

export interface WorkflowNodeResult {
  outputs: Record<string, unknown>;

  metrics?: Record<string, number>;

  logs?: WorkflowNodeLog[];

  status?: 'success' | 'pending' | 'skipped' | 'error' | 'running';

  error?: {
    message: string;
    code?: string;
    data?: any;
    /** Temporary failure (timeout, rate limit, 5xx): a retry may succeed. */
    retryable?: boolean;
    /** Server-requested wait before retrying, e.g. from Retry-After. */
    retryAfterMs?: number;
    /** The step never started (a shared resource was full): the engine waits and runs it again, whatever its retry policy. */
    deferred?: boolean;
  };

  loopContext?: LoopContext;
}

export interface WorkflowNodeValidationResult {
  valid: boolean;
  errors?: { path?: string; message: string }[];
  warnings?: { path?: string; message: string }[];
}

export interface WorkflowNodeConfig {
  _nocodb: NocoDBContext;
}

/**
 * One capability invoke, as a node asks for it. The two halves stay separated
 * all the way to the provider: `authored` is bound when the node is authored,
 * `input` is what varies per run.
 */
export interface CapabilityDispatchRequest {
  /** The auth integration the capability runs against. */
  integrationId: string;
  /** Fully qualified `<provider>.<capability id>`. */
  action: string;
  authored?: Record<string, unknown>;
  input?: Record<string, unknown>;
  /** Aborted when the run is cancelled; forwarded to the provider call. */
  signal?: AbortSignal;
}

export type CapabilityDispatcher = (
  request: CapabilityDispatchRequest,
) => Promise<unknown>;

export {
  WorkflowNodeCategory,
  WorkflowNodeCategoryType,
  WorkflowNodeDefinition,
  TriggerActivationType,
  TriggerTestMode,
};

export abstract class WorkflowNodeIntegration<
  TConfig extends WorkflowNodeConfig = WorkflowNodeConfig,
> extends IntegrationWrapper<TConfig> {
  protected get nocodb(): NocoDBContext {
    return this._config._nocodb;
  }

  /**
   * Stored integration loader function from execution context.
   * Set by the workflow executor before node execution.
   * @internal
   */
  protected _integrationLoader?: <T = any>(integrationId: string) => Promise<T>;

  /**
   * Set the integration loader function for this node instance.
   * Called by the workflow executor before node execution.
   * @internal
   */
  public setIntegrationLoader(
    loader: <T = any>(integrationId: string) => Promise<T>,
  ) {
    this._integrationLoader = loader;
  }

  /**
   * Load an integration by ID (AI, Auth, or any other integration type).
   * Use this in run(), fetchOptions(), or other methods that need to access integrations.
   *
   * @param integrationId - The ID of the integration to load
   * @returns Promise resolving to AuthIntegration wrapper containing the integration
   * @throws Error if integration loader is not available
   *
   * @example
   * ```typescript
   * // Loading an Auth integration
   * async run(ctx: WorkflowNodeRunContext) {
   *   const auth = await this.getIntegration(this.config.authIntegrationId);
   *   const data = await auth.use(async (client) => {
   *     return client.api.getData();
   *   });
   * }
   *
   * // Loading an AI integration with type
   * async run(ctx: WorkflowNodeRunContext) {
   *   const ai = await this.getIntegration<AiIntegration>(this.config.aiIntegrationId);
   *   const result = await ai.generateText({ prompt: 'Hello' });
   * }
   * ```
   */
  protected async getIntegration<T = any>(integrationId: string): Promise<T> {
    if (!this._integrationLoader) {
      throw new Error(
        'Integration loader not available. This node must be executed within a workflow context.',
      );
    }
    return this._integrationLoader<T>(integrationId);
  }

  /**
   * Stored capability dispatcher from execution context.
   * Set by the workflow executor before node execution.
   * @internal
   */
  protected _capabilityDispatcher?: CapabilityDispatcher;

  /**
   * Set the capability dispatcher for this node instance.
   * Called by the workflow executor before node execution.
   * @internal
   */
  public setCapabilityDispatcher(dispatcher: CapabilityDispatcher) {
    this._capabilityDispatcher = dispatcher;
  }

  /**
   * Run one capability of an actions integration. The host owns resolution,
   * credentials and the plan gate; a node states which capability with which
   * values and nothing else, so capability execution keeps one set of semantics
   * whether an app action or a workflow node asked for it.
   *
   * @throws Error if the dispatcher is not available
   */
  protected async dispatchCapability(
    request: CapabilityDispatchRequest,
  ): Promise<unknown> {
    if (!this._capabilityDispatcher) {
      throw new Error(
        'Capability dispatcher not available. This node must be executed within a workflow context.',
      );
    }
    return this._capabilityDispatcher(request);
  }

  public abstract definition(): Promise<WorkflowNodeDefinition>;

  public async validate(
    _config: TConfig,
  ): Promise<WorkflowNodeValidationResult> {
    return { valid: true };
  }

  public abstract run(ctx: WorkflowNodeRunContext): Promise<WorkflowNodeResult>;

  /**
   * Prove the node would work without doing what it does.
   *
   * Only the Validate path calls this, never a real run. A probe may talk to
   * the provider, but only in ways that change nothing: resolve the chat,
   * resolve the table, GET the endpoint. Return `status: 'error'` with the
   * same message a failing run would give.
   *
   * Leave it out and Validate falls back to the node's declared output
   * variables, which is enough to author the next step against.
   */
  public async probe?(ctx: WorkflowNodeRunContext): Promise<WorkflowNodeResult>;

  /**
   * There is nothing to check short of running it — a script, a request whose
   * whole meaning is its side effect. Validate refuses and says so.
   */
  public declare readonly requiresRun?: boolean;

  public async fetchOptions(
    _key: string,
    _searchQuery?: string,
  ): Promise<unknown> {
    return [];
  }

  /**
   * Generate input variables from node configuration
   * Called when config changes (e.g., table selected)
   * Optional - implement if node has configurable inputs
   *
   * @param context - Variable generator context with database access and node graph
   * @param runtimeInputs - Optional runtime data with interpolated config and actual outputs
   */
  public async generateInputVariables?(
    context: NocoSDK.VariableGeneratorContext,
    runtimeInputs?: any,
  ): Promise<VariableDefinition[]>;

  /**
   * Generate output variables from node definition
   * Called after node definition or test execution
   * Optional - implement if node produces structured output
   *
   * @param context - Variable generator context with database access and node graph
   * @param runtimeInputs - Optional runtime data with interpolated config and actual outputs
   */
  public async generateOutputVariables?(
    context: NocoSDK.VariableGeneratorContext,
    runtimeInputs?: any,
  ): Promise<VariableDefinition[]>;

  /**
   * Called when workflow is published/enabled
   * Use for: registering webhooks, establishing connections, subscribing to events
   *
   * @param context - Activation context with webhook URL and workflow info
   * @returns State object that will be passed to onDeactivateHook for cleanup
   *
   * @example GitHub webhook
   * ```typescript
   * async onActivateHook(context: WorkflowActivationContext) {
   *   const auth = await this.getIntegration<AuthIntegration>(this.config.authIntegrationId);
   *   const webhook = await auth.use(async (client) => {
   *     return client.repos.createWebhook({
   *       owner: this.config.owner,
   *       repo: this.config.repo,
   *       config: { url: context.webhookUrl, content_type: 'json' },
   *       events: this.config.events,
   *     });
   *   });
   *   return { webhookId: webhook.data.id, createdAt: Date.now() };
   * }
   * ```
   */
  public async onActivateHook?(
    context: WorkflowActivationContext,
  ): Promise<WorkflowActivationState | void>;

  /**
   * Called for each delivery to a webhook trigger, before the workflow runs.
   * Return false to drop a delivery that did not come from the provider.
   */
  public async verifyWebhookDelivery?(
    delivery: WebhookDelivery,
    state?: WorkflowActivationState,
  ): Promise<boolean>;

  /**
   * Called when workflow is unpublished/disabled
   * Use for: cleanup, unregistering webhooks, closing connections
   *
   * @param context - Same context from activation
   * @param state - The state object returned from onActivateHook()
   *
   * @example GitHub webhook cleanup
   * ```typescript
   * async onDeactivateHook(context: WorkflowActivationContext, state?: WorkflowActivationState) {
   *   if (!state?.webhookId) return;
   *   const auth = await this.getIntegration<AuthIntegration>(this.config.authIntegrationId);
   *   await auth.use(async (client) => {
   *     await client.repos.deleteWebhook({
   *       owner: this.config.owner,
   *       repo: this.config.repo,
   *       hook_id: state.webhookId,
   *     });
   *   });
   * }
   * ```
   */
  public async onDeactivateHook?(
    context: WorkflowActivationContext,
    state?: WorkflowActivationState,
  ): Promise<void>;

  public async heartbeat?(
    context: WorkflowActivationContext,
    state?: WorkflowActivationState,
  ): Promise<WorkflowActivationState>;

  /**
   * Called on schedule for polling-based triggers to check for new items.
   * Must return detected items and updated cursor state.
   *
   * @param context - Polling context with previous cursor state
   * @returns Items to trigger workflows and updated cursor
   *
   * @example RSS Feed Polling
   * ```typescript
   * async poll(context: PollingContext): Promise<PollingResult> {
   *   const feed = await this.fetchRssFeed(this.config.feedUrl);
   *   const lastSeenGuid = context.previousCursor?.lastGuid;
   *
   *   const newItems = feed.items.filter(item =>
   *     !lastSeenGuid || item.guid > lastSeenGuid
   *   );
   *
   *   return {
   *     items: newItems,
   *     cursor: { lastGuid: feed.items[0]?.guid },
   *   };
   * }
   * ```
   */
  public async poll?(context: PollingContext): Promise<PollingResult>;
}
