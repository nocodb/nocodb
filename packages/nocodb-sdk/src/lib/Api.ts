/* eslint-disable */
/* tslint:disable */
/*
 * ---------------------------------------------------------------
 * ## THIS FILE WAS GENERATED VIA SWAGGER-TYPESCRIPT-API        ##
 * ##                                                           ##
 * ## AUTHOR: acacode                                           ##
 * ## SOURCE: https://github.com/acacode/swagger-typescript-api ##
 * ---------------------------------------------------------------
 */

/**
 * A page of an execution's steps.
 */
export interface WorkflowRunStepListV3Type {
  /** The steps on this page, in the order they started (by iteration inside a loop). A page shorter than `limit` is the last. */
  list: WorkflowRunStepV3Type[];
}

/**
 * One node running once. A node inside a loop has one step per item.
 */
export interface WorkflowRunStepV3Type {
  /** Unique identifier for this step of the run; for a step inside a loop, one per iteration */
  id: string;
  /** The node (draft step `id`) that ran */
  node_id: string;
  /** The node's title when it ran */
  title: string | null;
  /** The node's type */
  type: string | null;
  /** running; waiting (on a delay, a wait or another run); completed; error (see `error`); skipped (passed over without running). running and waiting are not final. */
  status: 'running' | 'waiting' | 'completed' | 'error' | 'skipped';
  /** What went in. Below Creator, credential values in its config are masked. */
  input: any;
  /** What came out */
  output: any;
  /** Why it failed; null unless `status` is error */
  error: string | null;
  /**
   * When it started
   * @format date-time
   */
  started_at: string | null;
  /**
   * When it ended; null while running or waiting
   * @format date-time
   */
  finished_at: string | null;
  /** `finished_at` minus `started_at`; null until it ends */
  duration_ms: number | null;
  /**
   * More than 1 when the node's retry setting ran it again
   * @min 1
   */
  attempts: number;
  /** Inside a loop: the loop's step */
  loop_step_id: string | null;
  /**
   * Inside a loop: the item, 0-based
   * @min 0
   */
  iteration: number | null;
  /** Loop steps only. Its steps are not in this list: page them with `loop_step_id` */
  iterations: {
    /** Items the loop goes over */
    total: number;
    /** Items it has reached */
    done: number;
    /** This loop step's own id: pass it as `loop_step_id` to list its iterations */
    loop_step_id: string;
  };
}

/**
 * One execution of a workflow. Every execution has every field; a field with no value is null.
 */
export interface WorkflowRunV3Type {
  /** Unique identifier for the execution: the `executionId` of the execution routes. */
  id: string;
  /** The workflow it ran. */
  workflow_id: string;
  /** `waiting`: on a delay, a wait step or another run; `resume_at` says until when, if known. `paused`: paused by a person; resume continues it. */
  status: WorkflowRunStatusV3Type;
  /** What started the run. Below Creator, credential values in `data` are masked. */
  trigger: {
    /** The trigger node's type, e.g. `core.trigger.webhook` */
    type: string | null;
    /** What the trigger produced, e.g. the record or the request */
    data: any;
  };
  /** Why the run failed or was skipped; null otherwise. */
  error: {
    /** What went wrong */
    message: string | null;
    /** The step that failed */
    step_id: string | null;
    /** The node of that step */
    node_id: string | null;
  };
  /** The step in flight, while `running` or `waiting` */
  current_step_id: string | null;
  /**
   * When the run was queued
   * @format date-time
   */
  created_at: string | null;
  /**
   * When it started running; null while queued
   * @format date-time
   */
  started_at: string | null;
  /**
   * When it reached a final status; null until then
   * @format date-time
   */
  finished_at: string | null;
  /**
   * When a waiting run continues
   * @format date-time
   */
  resume_at: string | null;
  /** `finished_at` minus `started_at`; null until finished */
  duration_ms: number | null;
  /** The user who started it, when a user did */
  triggered_by: string | null;
  /** The execution this one retried */
  retry_of_id: string | null;
  /** The execution that started this one through a Run workflow step */
  parent_execution_id: string | null;
}

/**
 * `waiting`: on a delay, a wait step or another run; `resume_at` says until when, if known. `paused`: paused by a person; resume continues it.
 */
export enum WorkflowRunStatusV3Type {
  Queued = 'queued',
  Running = 'running',
  Waiting = 'waiting',
  Paused = 'paused',
  Completed = 'completed',
  Error = 'error',
  Cancelled = 'cancelled',
  Skipped = 'skipped',
}

/**
 * A page of executions.
 */
export interface WorkflowExecutionListV3Type {
  /** The executions on this page, newest first. A page shorter than `limit` is the last. */
  list: WorkflowRunV3Type[];
}

/**
 * What a step can be.
 */
export interface WorkflowNodeTypeV3Type {
  /** The node type id: a step's `do`, e.g. `nocodb.update_record`. */
  type?: string;
  /** The name the editor shows. */
  title?: string;
  /** What it does. */
  description?: string | null;
  /** trigger: starts a workflow (only as the trigger). action: does something (writes a row, sends, calls). flow: shapes the path (If, Router, loop, delay). */
  category?: 'trigger' | 'action' | 'flow';
  /** Its output ports. `output` is where the path goes on; any other port is a key of the step's `paths`. */
  ports?: {
    /** The port id, e.g. `output`, `true`, `false`, `body`. */
    id?: string;
    /** The port's label in the editor. */
    label?: string | null;
    /** True for `output`, the port a path goes on through. */
    continues?: boolean;
  }[];
  /** Router: `{ config_key }`, one port per item of that setting. */
  dynamic_ports?: object | null;
  /** The keys of a step's `with`. */
  settings?: {
    /** The key in the step's `with`, snake_case, e.g. `model_id`. */
    key?: string;
    /** The setting's label in the editor. */
    label?: string | null;
    /** The canvas input kind. */
    input?: string;
    /** Whether the step needs it; an unset required setting leaves the step `needs_input`. */
    required?: boolean;
    /** What a name here stands for: table, view, column, integration, option… */
    lookup?: string | null;
    /** How to fill it in, e.g. the keys a condition or filter takes. */
    help?: string | null;
    /** A fixed list: the values the setting takes, by label or value. null where the choices come from the step's options endpoint, or there are none. */
    choices?: any[] | null;
  }[];
  /** A trigger's output paths; null where the type doesn't declare them. */
  outputs?: any[] | null;
  /** An example of a trigger's output: the shape of a test's sample.data. */
  sample_shape?: object | null;
  /** check, declared or run_only; triggers: sample, listen or event. */
  test?: string | null;
  /** Execute accepts it. Record triggers need data.record_id. */
  manual_run?: boolean;
  /** The plan this type needs when the workspace's plan doesn't include it (a step of it gets a PLAN_REQUIRED issue); null when it is usable. */
  required_plan?: string | null;
}

/**
 * Workflow execute request body
 */
export interface WorkflowExecuteReqV3Type {
  /** Becomes the run's trigger.data. A record trigger runs on the row in `record_id`. Ignored below Creator, where only a manual trigger runs. */
  data?: object;
}

/**
 * A workflow with its draft, as create and duplicate return it.
 */
export interface WorkflowWithDraftV3Type {
  /** The workflow. */
  workflow?: WorkflowObjectV3Type;
  /** A draft as a trigger and a path of steps; every step carries state. */
  draft?: WorkflowDraftPathV3Type;
}

/**
 * A draft as a trigger and a path of steps; every step carries state.
 */
export interface WorkflowDraftPathV3Type {
  /** The draft's current revision: send it as `if_revision` on the next write, test, discard or publish. */
  revision?: number;
  /** The workflow's title. */
  title?: string;
  /** The workflow's description; null when unset. */
  description?: string | null;
  /** The trigger as a `WorkflowDraftStep` with its `state`, without `paths`; null until one is set. */
  trigger?: null | WorkflowDraftStepV3Type;
  /** The main path after the trigger, top to bottom; each step with its `state`, branches nested in `paths`, joins as `{ go_to }`. */
  steps?: WorkflowDraftItemV3Type[];
  /** The draft as a whole: whether it can be published, and what to do next. */
  state?: {
    /** True when it can be published: it has a trigger and at least one step, every step is tested and fresh, and no draft-level issue is an error. */
    ready?: boolean;
    /** Whether the workflow has a published version. */
    published?: boolean;
    /** Whether the workflow is on. */
    enabled?: boolean;
    /** True when the draft differs from the published version, or it was never published. */
    has_unpublished_changes?: boolean;
    /** How many steps, trigger included, are in each status: `{ tested, needs_input, needs_test, stale, test_failed, needs_run, error }`. */
    counts?: object;
    /** What the trigger's test reads. */
    sample?: {
      /** example: built from the trigger's sample shape (WorkflowNodeType.sample_shape). newest_row: the newest row of the trigger's table. record: the row in `record_id`, set with a sample. given: `sample.data`. none: nothing to test on. */
      source?: 'newest_row' | 'record' | 'given' | 'example' | 'none';
      /** The row the trigger's test read, when it read one. */
      record_id?: string | number | null;
    };
    /** The one thing to do next, or null when there is nothing left (published and unchanged): `{ action, steps, setting, on, message }`. `action` is set_trigger, add_step, set (fill `setting` on `steps[0]`), fix (an error or failed test; `message` carries it), test (test `steps`; with mode run when `message` says so) or publish. `on` names a port `{ step, port }` when the place matters. */
    next?: object | null;
    /** Issues on no placed step: unreachable steps, ignored edges. Each also names its `step` (or null). */
    issues?: WorkflowDraftIssueV3Type[];
  };
}

/**
 * A workflow: its title, whether it is published and on, its draft revision and its last run. Its steps are in the draft (`WorkflowDraftPath`).
 */
export interface WorkflowObjectV3Type {
  /** Unique identifier for the workflow. */
  id?: string;
  /** The workflow's title. */
  title?: string;
  /** What the workflow does; null when unset. */
  description?: string | null;
  /** Whether it is on: its trigger fires and execute accepts runs. Only a published workflow can be on. */
  enabled?: boolean;
  /** Whether it has a published (live) version. */
  published?: boolean;
  /** The draft's revision, starting at 1 and rising with every save, test result and publish. Send it as `if_revision` on draft writes, tests, discard and publish. */
  revision?: number;
  /** True when the draft differs from the published version, or it was never published. */
  has_unpublished_changes?: boolean;
  /** The trigger's node type, e.g. `nocodb.trigger.after_insert`, read from the published version when there is one; null when there is no trigger. */
  trigger_type?: string | null;
  /**
   * When it was last published; null for workflows published before this was kept.
   * @format date-time
   */
  published_at?: string | null;
  /** The latest run, test and skipped runs left out. Below Creator, your own. */
  last_run?: {
    /** The execution id; read it with GET .../executions/{executionId}. */
    id?: string;
    /** `waiting`: on a delay, a wait step or another run; `resume_at` says until when, if known. `paused`: paused by a person; resume continues it. */
    status?: WorkflowRunStatusV3Type;
    /**
     * When the run was queued.
     * @format date-time
     */
    created_at?: string | null;
    /**
     * When it started running; null while queued.
     * @format date-time
     */
    started_at?: string | null;
  };
  /**
   * When the workflow was created.
   * @format date-time
   */
  created_at?: string | null;
  /**
   * When it last changed.
   * @format date-time
   */
  updated_at?: string | null;
  /** Id of the user who created it. */
  created_by?: string | null;
  /** Id of the user who last changed it. */
  updated_by?: string | null;
}

/**
 * How one step's test went.
 */
export interface WorkflowDraftTestResultV3Type {
  /** The step's name. */
  step?: string;
  /** passed; failed (see `error`); skipped (an earlier step it depends on failed or needs a run, so it wasn't tested); needs_run (a check can't judge it: test it with mode run). */
  status?: 'passed' | 'failed' | 'skipped' | 'needs_run';
  /** check: tested without side effects. run: really ran. null when skipped. */
  how?: 'check' | 'run' | null;
  /** What the step produced when it passed; null otherwise. Later steps read it through expressions. */
  output?: any;
  /** Why it failed or was skipped; null when it passed. */
  error?: string | null;
  /** STEP_NEEDS_RUN when a check can't tell without running it; null otherwise. */
  error_code?: string | null;
}

/**
 * One value a setting can take.
 */
export interface WorkflowDraftChoiceV3Type {
  /** What to put in the step's `with`: the name, or `Name (id)` when several share the name. */
  value?: string;
  /** The name to show. */
  label?: string;
  /** The id the name stands for, e.g. a table or field id; null for plain values such as operators. */
  id?: string | null;
  /** A hint about this choice, when there is one. */
  note?: string;
}

/**
 * The fields to change; omitted ones stay as they are. No other field is accepted.
 */
export interface WorkflowPatchReqV3Type {
  /** The new title. */
  title?: string;
  /** The new description; null clears it. */
  description?: string | null;
  /** true turns the workflow on (it must have been published, else 409 ERR_WORKFLOW_NOT_PUBLISHED); false turns it off, so its trigger stops firing and execute is refused. */
  enabled?: boolean;
}

/**
 * Optional settings for the copy. The body may be empty.
 */
export interface WorkflowDuplicateReqV3Type {
  /** The copy's title. Default: the source's title followed by " copy". */
  title?: string;
}

/**
 * A new workflow, with its first draft if `trigger` or `steps` is given.
 */
export interface WorkflowCreateDraftReqV3Type {
  /** The workflow's title. Required. */
  title: string;
  /** What the workflow does. Default null. */
  description?: string | null;
  /** The step that starts the workflow: a `WorkflowDraftStep` whose `do` is a trigger type (category trigger in GET .../workflow-node-types). Omitted or null: no trigger yet; set one later with PATCH .../draft `set_trigger`. */
  trigger?: null | WorkflowDraftStepV3Type;
  /** The main path after the trigger, top to bottom. Default empty. */
  steps?: WorkflowDraftItemV3Type[];
}

/**
 * A problem found in the draft. An `error` keeps the draft from being ready to publish; a `warning` doesn't.
 */
export interface WorkflowDraftIssueV3Type {
  /** Where in the step it is: a path in `with` (e.g. `conditions[0].comparison_op`), or `name`, `do`, `paths.<port>`; null for the step as a whole. */
  setting?: string | null;
  /** Path issue codes, plus OUTPUT_UNKNOWN, SAMPLE_UNAVAILABLE, SAMPLE_SHAPE_INVALID (sample.data doesn't fit the trigger's output), TEST_WARNING (the test passed with a warning) and CHOICES_UNAVAILABLE. Path and setting codes: STEP_AFTER_FORK, PORT_UNKNOWN, DUPLICATE_NAME, GO_TO_UNKNOWN, CYCLE, UNKNOWN_NODE_TYPE, TRIGGER_TYPE_INVALID, STEP_IS_TRIGGER, PLAN_REQUIRED (the node type needs a higher plan), REFERENCE_INVALID, REFERENCE_NOT_UPSTREAM (an expression names a step that doesn't run before this one), REFERENCE_OUT_OF_LOOP, UNREACHABLE_STEP, EDGE_IGNORED, NAME_NOT_FOUND (no table, field, view or integration has that name; see `choices`), NAME_AMBIGUOUS (several do; pick one from `choices`), SETTING_INVALID, NO_TRIGGER, MULTIPLE_TRIGGERS, TRIGGER_HAS_INCOMING, EXPRESSION_INVALID, EXPRESSION_STRING_ARITHMETIC, EXPRESSION_UNKNOWN_IDENTIFIER and EXPRESSION_NON_UPSTREAM_REF. */
  code?: string;
  /** error: must be fixed before publishing. warning: worth a look; doesn't block. */
  severity?: 'error' | 'warning';
  /** What is wrong, in plain words, usually with the fix. */
  message?: string;
  /** For name issues, the closest or matching values to use instead; empty otherwise. */
  choices?: WorkflowDraftChoiceV3Type[];
}

/**
 * Which steps to test, how, and on what.
 */
export interface WorkflowDraftTestReqV3Type {
  /** The draft `revision` as last read. Required. A stale one is refused with 409 ERR_WORKFLOW_REVISION_CONFLICT. */
  if_revision: number;
  /** Names of the steps to test (the trigger included, by its name). Untested steps before them are tested first. Omitted or empty: every step not yet tested, stale, failed or waiting on a run. */
  steps?: string[];
  /** check (default) validates without acting; run really runs. check: nothing is written, sent or called; a step that can't be judged that way comes back needs_run. run: each step really runs (writes rows, sends messages, calls APIs); use it for needs_run steps, at most 10 steps a minute per user (429 with Retry-After). */
  mode?: 'check' | 'run';
  /** What the trigger tests on, saved with the draft. A sample that differs from the saved one tests the trigger again, and with no `steps` named every step after it. Omitted: the saved sample, else the newest row for a record trigger. */
  sample?: {
    /** Record triggers: test on this row of the trigger's table instead of the newest. */
    record_id?: string | number;
    /** Laid over the trigger's test output; keys must be ones it outputs (WorkflowNodeType.sample_shape). A webhook takes { request: { body, headers, query, method } }. */
    data?: object;
  };
}

/**
 * Which draft to publish, and what to do with the workflow after.
 */
export interface WorkflowPublishReqV3Type {
  /** The draft `revision` to publish, as last read (after the last test). Required. If a save landed since, nothing is published (409 ERR_WORKFLOW_REVISION_CONFLICT); a repeat of a publish that landed answers 200. */
  if_revision: number;
  /** Default true: turn the workflow on after publishing, so its trigger fires. false leaves it off, turning off one that was on. */
  enable?: boolean;
  /** Required when runs are waiting: true cancels them, false lets them finish on the old version. Unset with waiting runs is refused (400 ERR_WORKFLOW_WAITING_EXECUTIONS, details.count). Ignored when no run is waiting. */
  cancel_pending_executions?: boolean;
}

/**
 * Names the draft revision an action applies to.
 */
export interface WorkflowRevisionReqV3Type {
  /** The draft `revision` as last read. Required. A stale one is refused with 409 ERR_WORKFLOW_REVISION_CONFLICT. */
  if_revision: number;
}

/**
 * Changes to apply to the draft, in order, all or nothing.
 */
export interface WorkflowDraftPatchReqV3Type {
  /** The draft `revision` these changes apply to, as last read. Required. A stale one is refused with 409 ERR_WORKFLOW_REVISION_CONFLICT and nothing is saved. */
  if_revision: number;
  /** 1 to 100 edits, applied in order; each sees the ones before it. If one is refused, none is saved. */
  changes: WorkflowDraftChangeV3Type[];
}

/**
 * One edit. `op` says which, and which other fields it reads: set_details { title?, description? }; set_trigger { trigger }; add { step (a step or a go_to), after? | before? | on?, rest_to? }; set { step (a name), do?, with?, paths?, retry? }; rename { step, to }; move { step, after? | before? | on?, rest_to? }; remove { step, keep_path? }; sample { record_id?, data? }. Fields an op doesn't read are ignored.
 */
export interface WorkflowDraftChangeV3Type {
  /** set_details: change title and description. set_trigger: set or replace the trigger. add: add a step or a go_to; with no place, it is appended to the main path. set: change a step's type, settings (merged into the old ones; null clears a key), whole port paths or retry. rename: rename a step; expressions and go_to that name it follow. move: move a step to another place. remove: remove a step. sample: choose the row (record_id) or data the trigger is tested with; the trigger and the steps after it test again. */
  op:
    | 'set_details'
    | 'set_trigger'
    | 'add'
    | 'set'
    | 'rename'
    | 'move'
    | 'remove'
    | 'sample';
  /** set_details: the new title. Omitted keeps it. */
  title?: string;
  /** set_details: the new description; null clears it. Omitted keeps it. */
  description?: string | null;
  /** A step, trigger included. Steps in a list run top to bottom. paths holds one list per port other than output; a list may end with { go_to }. A branching step (If, Router) ends its list: nothing follows it there, and its branches live in `paths`. A loop (core.flow.iterate) keeps its body in `paths.body`; the steps after it in the same list run once the loop is done. */
  trigger?: WorkflowDraftStepV3Type;
  /** add: the step (a `WorkflowDraftStep`) or `{ go_to }` to insert. set, rename, move, remove: the name of the step to act on. Required for those ops. */
  step?: string | WorkflowDraftItemV3Type;
  /** add, move: place right after the step with this name. Placing after an If or Router is refused (AFTER_FORK): use `on`. */
  after?: string;
  /** add, move: place right before the step with this name. */
  before?: string;
  /** add, move: place first on this port of a branching step, e.g. `{ "step": "Hot?", "port": "true" }`. */
  on?: {
    /** The branching step's name. */
    step: string;
    /** The port id: true/false for an If, a branch id or `fallback` for a Router, `body` for a loop. */
    port: string;
  };
  /** add, move: when the step placed mid-path is an If or Router, the port the steps after it move into. Required then; otherwise refused with reason REST_TO_REQUIRED. */
  rest_to?: string;
  /** set: a new node type id. A type whose ports differ from the old one's is refused (TYPE_PORTS_DIFFER), e.g. turning an If into an action. */
  do?: string;
  /** set: settings merged into the step's own; a key set to null is cleared. Keys as in `WorkflowDraftStep.with`. */
  with?: object;
  /** set: whole port paths, `{ port: [items] }`, each replacing that port's list. */
  paths?: object;
  /** set: the step's retry policy, as in `WorkflowDraftStep.retry`; null goes back to the node type's default. */
  retry?: object | null;
  /** rename: the new name. Must not be taken (NAME_TAKEN). */
  to?: string;
  /** remove: the port whose path takes the step's place, or 'none' to delete its paths. Required when its paths hold steps; otherwise refused with reason KEEP_PATH_REQUIRED. */
  keep_path?: string;
  /** sample: test a record trigger on this row of its table instead of the newest. */
  record_id?: string | number;
  /** sample: trigger output to test with, in the trigger's `sample_shape` (WorkflowNodeType.sample_shape); laid over its test output. A webhook takes `{ request: { body, headers, query, method } }`. */
  data?: object;
}

/**
 * The whole draft, replacing the stored one.
 */
export interface WorkflowDraftPutReqV3Type {
  /** The draft `revision` this replaces, as last read. Required. A stale one is refused with 409 ERR_WORKFLOW_REVISION_CONFLICT and nothing is saved. */
  if_revision: number;
  /** The workflow's title. Required. */
  title: string;
  /** What the workflow does. Omitted or null clears it. */
  description?: string | null;
  /** The step that starts the workflow: a `WorkflowDraftStep` whose `do` is a trigger type. Omitted or null leaves the draft without one; it can't be published until it has one. */
  trigger?: null | WorkflowDraftStepV3Type;
  /** The main path after the trigger, top to bottom. Required; may be empty. */
  steps: WorkflowDraftItemV3Type[];
}

/**
 * An item of a step list: a step, or a go_to that ends the list.
 */
export type WorkflowDraftItemV3Type =
  | WorkflowDraftGoToV3Type
  | WorkflowDraftStepV3Type;

/**
 * Ends a path by joining another step, so two branches can meet again. Always the last item of its list.
 */
export interface WorkflowDraftGoToV3Type {
  /** The name of an existing step to continue at. A go_to back up its own path (a cycle) is refused; use core.flow.iterate for loops. */
  go_to: string;
}

/**
 * A step, trigger included. Steps in a list run top to bottom. paths holds one list per port other than output; a list may end with { go_to }. A branching step (If, Router) ends its list: nothing follows it there, and its branches live in `paths`. A loop (core.flow.iterate) keeps its body in `paths.body`; the steps after it in the same list run once the loop is done.
 */
export interface WorkflowDraftStepV3Type {
  /** Node id; read-only, send it back to keep a renamed step's tests. */
  id?: string;
  /** A short name, unique in the workflow, in plain product terms ("Message the owner"). Changes, go_to and expressions (`{{ $('Message the owner').field }}`) address the step by it. Required. */
  name: string;
  /** Node type id (`WorkflowNodeType.type`), e.g. nocodb.trigger.after_insert, nocodb.update_record, core.flow.if. The trigger takes a trigger type; a step never does. */
  do: string;
  /** The node's settings, snake_case; lookups take names. Use only the keys the node type lists in `settings`; an unknown key is refused (SETTING_UNKNOWN). Tables, fields, views and integrations are given by name and resolved for you (listed in `state.resolved`). Strings may interpolate earlier steps' output: `{{ $('Step name').path.to.value }}`; a record trigger's field reads `{{ $('Trigger name').record.fields.Name }}`. Omitted means no settings. */
  with?: object;
  /** Branching and loop steps only: one list of steps per output port, keyed by port id from `WorkflowNodeType.ports`, e.g. `{ "true": [...], "false": [...] }` for an If, branch ids plus `fallback` for a Router, `body` for a loop. Each list is that branch; it may end with `{ "go_to": "Step name" }` to join another step. Omit for other steps. */
  paths?: Record<string, WorkflowDraftItemV3Type[]>;
  /** Retry the step when it fails: `{ retries, delay_seconds, backoff, max_delay_seconds, retry_on }`. `retries` is how many more tries (default 0), `delay_seconds` the wait before one (default 0), `backoff` `fixed` (default) or `exponential`, `max_delay_seconds` caps an exponential wait, `retry_on` `temporary` (default: timeouts, rate limits and server errors only) or `any`. Null or omitted: the node type's default, which retries retry-safe steps twice on temporary errors and others not at all; `retries: 0` turns retrying off. */
  retry?: object | null;
  /** Read-only; ignored on write. How the step stands: `status` (needs_input, error, needs_test, stale, test_failed, needs_run or tested), `missing` (required settings still unset, with choices), `issues` (`WorkflowDraftIssue` list), `resolved` (each name in `with` and the id it stands for), `outputs` (the expressions later steps can read, once tested), `info` (facts such as a webhook trigger's `url`, a schedule's `next_runs`, or who calls a called-by-workflow trigger) and `test` (the last test: status, how, stale, at, port, sample, output, error, error_code). */
  state?: object;
}

/**
 * Execution data for a single iterate/loop node across all its iterations
 */
export interface WorkflowLoopDataV3Type {
  /** ID of the iterate node */
  nodeId: string;
  /** Title of the iterate node */
  nodeTitle: string;
  /** Total number of iterations executed */
  totalIterations: number;
  /** Map of iteration index to iteration data. Each iteration contains its own nodeResults and optional nested childLoops. */
  iterations?: Record<
    string,
    {
      /** 0-based iteration index */
      iterationIndex?: number;
      /** Node execution results within this iteration */
      nodeResults?: WorkflowNodeExecutionResultV3Type[];
      /** Nested loop data for loops-within-loops */
      childLoops?: Record<string, WorkflowLoopDataV3Type>;
    }
  >;
}

/**
 * Result of executing a single workflow node
 */
export interface WorkflowNodeExecutionResultV3Type {
  /** ID of the node that was executed */
  nodeId: string;
  /** Title of the node at execution time */
  nodeTitle: string;
  /** Execution status of the node */
  status: 'pending' | 'running' | 'success' | 'error' | 'skipped';
  /** Interpolated input data passed to the node */
  input?: object;
  /** Output data produced by the node */
  output?: object;
  /** Error message if the node failed */
  error?: string;
  /** Execution start time (Unix timestamp in milliseconds) */
  startTime: number;
  /** Execution end time (Unix timestamp in milliseconds) */
  endTime?: number;
  /** Explicit next node title for routing (used by conditional nodes) */
  nextNode?: string;
  /** Execution log entries from the node */
  logs?: {
    /** Log level */
    level: 'info' | 'warn' | 'error';
    /** Log message */
    message: string;
    /** Timestamp of the log entry */
    ts?: number;
    /** Additional structured log data */
    data?: object;
  }[];
  /** Execution metrics (e.g. execution time, condition count) */
  metrics?: object;
  /** Input variable definitions at execution time */
  inputVariables?: WorkflowVariableDefinitionV3Type[];
  /** Output variable definitions at execution time */
  outputVariables?: WorkflowVariableDefinitionV3Type[];
  /** Loop context for iterate nodes — contains loop state, body port, and exit port */
  loopContext?: {
    /** Serializable loop state */
    state?: {
      /** Array of items being iterated */
      items?: any[];
      /** Current iteration index (0-based) */
      currentIndex?: number;
      /** Total number of items to iterate */
      totalItems?: number;
    };
    /** Port ID for the loop body (e.g. 'body') */
    bodyPort?: string;
    /** Port ID for the loop exit (e.g. 'output') */
    exitPort?: string;
  };
  /** Whether this test result is stale (node config changed since last test) */
  isStale?: boolean;
}

/**
 * Variable definition describing an input or output of a workflow node
 */
export interface WorkflowVariableDefinitionV3Type {
  /** Expression reference key (e.g. 'fields.Title', 'meta.id') */
  key: string;
  /** Human-readable display name */
  name: string;
  /** Data type of the variable */
  type:
    | 'string'
    | 'number'
    | 'integer'
    | 'boolean'
    | 'object'
    | 'array'
    | 'date'
    | 'datetime';
  /** Grouping category — 'meta' for system fields, 'fields' for user data, 'iteration' for loop variables */
  groupKey?: 'meta' | 'fields' | 'iteration';
  /** Whether this variable represents an array of values */
  isArray?: boolean;
  /** Additional metadata (entity references, icons, UI type hints) */
  extra?: {
    /** ID of the referenced entity (column, table, or view) */
    entity_id?: string;
    /** Type of the referenced entity */
    entity?: 'column' | 'table' | 'view';
    /** Icon identifier for display */
    icon?: string;
    /** UI data type hint */
    uiType?: string;
    /** Description of the variable */
    description?: string;
    /** Port ID this variable belongs to (for multi-port nodes like If/Iterate) */
    port?: string;
  };
  /** Nested variable definitions for object/array types */
  children?: WorkflowVariableDefinitionV3Type[];
}

/**
 * A page of workflows.
 */
export interface WorkflowListV3Type {
  /** The workflows on this page. A page shorter than `limit` is the last. */
  list: WorkflowObjectV3Type[];
}

/**
* One validation rule on a form field. The renderer matches on `type` with no fallback branch, so a type outside this enum is dropped silently — the enum is kept in sync with `nocodb-sdk`'s validation type unions (`src/lib/form.ts`).

Note `required` is NOT a validator type: use the sibling `required` boolean on the field config. Option limiting is not a validator either: use `is_limit_option`.

Custom validators are evaluated by the Enterprise form renderer only.
*/
export interface FormFieldValidatorV3Type {
  /**
   * Type of validation to apply. Applicable field types:
   * - text: `minLength`, `maxLength`, `startsWith`, `endsWith`, `includes`, `notIncludes`, `regex`
   * - Email / PhoneNumber / URL: `email`, `businessEmail`, `phoneNumber`, `url`
   * - numeric: `min`, `max`
   * - Date / DateTime: `minDate`, `maxDate`
   * - Time: `minTime`, `maxTime`
   * - Year: `minYear`, `maxYear`
   * - MultiSelect / User: `minSelected`, `maxSelected`
   * - Attachment: `fileTypes`, `fileSize`, `fileCount`
   */
  type:
    | 'minLength'
    | 'maxLength'
    | 'startsWith'
    | 'endsWith'
    | 'includes'
    | 'notIncludes'
    | 'regex'
    | 'email'
    | 'businessEmail'
    | 'phoneNumber'
    | 'url'
    | 'min'
    | 'max'
    | 'minDate'
    | 'maxDate'
    | 'minTime'
    | 'maxTime'
    | 'minYear'
    | 'maxYear'
    | 'minSelected'
    | 'maxSelected'
    | 'fileTypes'
    | 'fileSize'
    | 'fileCount';
  /**
   * Validator parameter. Number for `minLength`, `maxLength`, `min`, `max`, `minYear`, `maxYear`, `minSelected`, `maxSelected`, `fileCount`, `fileSize` (kilobytes, whatever `unit` says). String for `startsWith`, `endsWith`, `includes`, `notIncludes`, `minDate`, `maxDate`, `minTime`, `maxTime`. Array of MIME patterns (`image/*`, `application/pdf`) for `fileTypes`. Omitted for `email`, `businessEmail`, `phoneNumber`, `url`, which are presence toggles, and for `regex`, which reads `regex` instead.
   *
   * An empty string or explicit null disables the rule.
   */
  value?: string | number | any[] | null;
  /** Error message shown when the rule fails. Falls back to a generated message. */
  message?: string;
  /** Regular expression pattern. Required when `type` is `regex`, ignored otherwise. Evaluated by the form renderer in the browser only — the submit endpoint does not re-check it, because an author-supplied backtracking pattern would stall the server. */
  regex?: string;
  /** `fileSize` only — the unit the limit was authored in. `value` is stored in kilobytes either way; this only controls how the limit is displayed. */
  unit?: 'KB' | 'MB';
}

/**
 * Form-specific configuration for a field.
 */
export interface FormFieldConfigV3Type {
  /** Display label override for the field. */
  alias?: string;
  /** Help text shown below the field. */
  description?: string;
  /** Whether the field is required. */
  required?: boolean;
  /** Whether to show QR/barcode scanner input. */
  allow_scanner_input?: boolean;
  /** Whether to display as list layout. */
  is_list?: boolean;
  /** Whether to limit selectable options. */
  is_limit_option?: boolean;
  /** List of validators for the field. Evaluated by the Enterprise form renderer only; the community edition ignores them. */
  validators?: FormFieldValidatorV3Type[];
}

/**
 * An image attached to a form (banner or logo).
 */
export interface FormImageV3Type {
  /**
   * Publicly reachable image URL.
   * @format uri
   */
  url?: string;
  /** Storage path, for images already uploaded to this instance. */
  path?: string;
  /** Display title. */
  title?: string;
  /** MIME type of the image. */
  mimetype?: string;
  /** Size in bytes. */
  size?: number;
  /** Icon name shown in place of a thumbnail. */
  icon?: string;
  /** Read-only. Signed URL generated on read; ignored on write. */
  signedUrl?: string;
  /** Read-only. Signed path generated on read; ignored on write. */
  signedPath?: string;
}

/**
 * List of comments for a record.
 */
export interface CommentListResponseV3Type {
  list: CommentV3Type[];
}

/**
 * Request body for updating a comment.
 */
export interface CommentUpdateRequestV3Type {
  /**
   * Updated comment text.
   * @example Updated comment
   */
  comment: string;
}

/**
 * Request body for creating a comment.
 */
export interface CommentCreateRequestV3Type {
  /**
   * Comment text (supports markdown).
   * @example This is a comment
   */
  comment: string;
  /**
   * Field the comment is about. Omit to comment on the whole record.
   * @example cl_8iw2o4ejzvdyna
   */
  field_id?: string;
}

/**
 * A comment on a record.
 */
export interface CommentV3Type {
  /**
   * Unique comment ID.
   * @example cmt_abc123
   */
  id?: string;
  /**
   * Record ID this comment belongs to.
   * @example 1
   */
  record_id?: string;
  /**
   * Table ID this comment belongs to.
   * @example mrc5unwjdov67vr
   */
  table_id?: string;
  /**
   * Comment text (supports markdown).
   * @example This is a comment
   */
  comment?: string;
  /**
   * User ID of the comment creator.
   * @example usr_abc123
   */
  created_by?: string;
  /**
   * User ID who resolved this comment (null if not resolved).
   * @example null
   */
  resolved_by?: string | null;
  /**
   * Parent comment ID for threaded comments.
   * @example null
   */
  parent_comment_id?: string | null;
  /**
   * Field the comment is about (null when it is about the whole record).
   * @example null
   */
  field_id?: string | null;
  /**
   * Creation timestamp.
   * @format date-time
   * @example 2024-01-15T10:30:00.000Z
   */
  created_at?: string;
  /**
   * Last update timestamp.
   * @format date-time
   * @example 2024-01-15T10:30:00.000Z
   */
  updated_at?: string;
}

/**
 * List of documents.
 */
export interface DocumentListResponseV3Type {
  list: DocumentListItemV3Type[];
}

/**
 * Document summary returned in list responses. Excludes the `content` field.
 */
export interface DocumentListItemV3Type {
  id: string;
  base_id: string;
  title: string;
  meta?: object;
  order: number;
  parent_id: string | null;
  has_children: boolean;
  version: number;
  comment_count?: number;
  created_by?: string;
  updated_by?: string;
  /** @format date-time */
  created_at: string;
  /** @format date-time */
  updated_at: string;
}

/**
 * Full document response (includes content).
 */
export interface DocumentV3Type {
  /** Unique document identifier. */
  id: string;
  /** Base this document belongs to. */
  base_id: string;
  /** Document title. */
  title: string;
  /** Document body as a ProseMirror / TipTap JSON node tree. */
  content: object;
  /** Document metadata (icon, cover, lock, settings). */
  meta?: object;
  /** Sort order among siblings. */
  order: number;
  /** Parent document ID. null for root documents. */
  parent_id: string | null;
  /** Whether this document has child documents. */
  has_children: boolean;
  /** Optimistic concurrency version counter. */
  version: number;
  /** Number of comments on this document. */
  comment_count?: number;
  /** User ID of the document creator. */
  created_by?: string;
  /** User ID of the last editor. */
  updated_by?: string;
  /**
   * Creation timestamp.
   * @format date-time
   */
  created_at: string;
  /**
   * Last update timestamp.
   * @format date-time
   */
  updated_at: string;
}

/**
 * Request body for reordering or moving a document. At least one of order or parent_id must be provided.
 */
export interface DocumentReorderV3Type {
  /** New sort order value (float). Compute midpoint between neighbors for fractional ordering. */
  order?: number;
  /** New parent document ID. null to move to root. Omit to keep current parent. */
  parent_id?: string | null;
}

/**
 * Request body for updating a document.
 */
export interface DocumentUpdateV3Type {
  /** Updated title. */
  title?: string;
  /** Replacement document body, as a ProseMirror / TipTap JSON node tree. Markdown and HTML strings are not parsed. */
  content?: object;
  /** Updated metadata. */
  meta?: object;
  /** Current document version, for optimistic concurrency control. Always required by request validation. The server only compares it against the stored version when the body also carries `title` or `content`; a metadata-only update is last-write-wins and the value is ignored. */
  version: number;
}

/**
 * Request body for creating a document.
 */
export interface DocumentCreateV3Type {
  /** Title of the document. Defaults to 'Untitled' if omitted. */
  title?: string;
  /** Document body as a ProseMirror / TipTap JSON node tree. Markdown and HTML strings are not parsed. Defaults to an empty document when omitted. */
  content?: object;
  /** Arbitrary metadata (icon, cover image, settings, etc.). */
  meta?: object;
  /** Parent document ID. null or omitted for root-level documents. */
  parent_id?: string | null;
}

/**
 * One access scope on a fine-grained API token: the resource it reaches and what it may do there. A token may carry at most 100 scopes. The minting user must already have access to every base or workspace named, or the request is rejected with `400`.
 */
export interface ApiTokenScopeV3Type {
  /** Scope identifier. Returned on reads; ignored on writes. */
  id?: string;
  /**
   * What the scope names. `all` is account-wide: every resource the token's user can reach, present or future.
   * @example base
   */
  resource_type: 'base' | 'workspace' | 'all';
  /**
   * ID of the base or workspace the scope grants access to. Use `*` when `resource_type` is `all`.
   * @example p_abc123def456
   */
  resource_id: string;
  /** Permission level per resource category. A category that is omitted is treated as `none`. An unknown category key is rejected with `400`. */
  permissions?: ApiTokenPermissionsV3Type;
}

/**
 * Permission level per resource category. A category that is omitted is treated as `none`. An unknown category key is rejected with `400`.
 */
export interface ApiTokenPermissionsV3Type {
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  records?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  tables?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  fields?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  views?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  base?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  comments?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  webhooks?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  users?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  workflows?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  agents?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  scripts?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  integrations?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  environments?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  apps?: ApiTokenPermissionLevelV3Type;
  /** Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows. */
  workspaces?: ApiTokenPermissionLevelV3Type;
}

/**
 * Permission level for one resource category. `delete` is the top of the ladder and includes everything `write` allows.
 */
export enum ApiTokenPermissionLevelV3Type {
  None = 'none',
  Read = 'read',
  Write = 'write',
  Delete = 'delete',
}

export type ApiTokenWithTokenV3V3Type = ApiTokenV3V3Type & {
  /**
   * The actual API token value. Returned only on creation — it is stored hashed and cannot be retrieved again. Fine-grained tokens are prefixed `nc_pat_`.
   * @example nc_pat_wxAFzFO2wwOf9ozVRjragBJ7KPWMaW2OGpklGqHh
   */
  token: string;
};

export interface ApiTokenV3V3Type {
  /**
   * Token ID
   * @example 5
   */
  id: number;
  /**
   * Token title / description
   * @example Github Integration
   */
  title: string;
  /**
   * Token creation timestamp
   * @format date-time
   * @example 2025-12-30 15:17:24+00:00
   */
  created_at: string;
  /**
   * Token last update timestamp
   * @format date-time
   * @example 2025-12-30 15:17:24+00:00
   */
  updated_at: string;
  /** Access scopes attached to the token. Present on fine-grained tokens, which is every token minted through this API on Cloud and licensed self-hosted deployments. */
  scopes?: ApiTokenScopeV3Type[];
  /**
   * First 12 characters of the token value, kept for display. Fine-grained tokens only — the value itself is stored hashed and is never returned again after creation.
   * @example nc_pat_wxAFz
   */
  token_prefix?: string;
  /**
   * Expiry timestamp, or null for a token that never expires. Always null outside Cloud and licensed self-hosted deployments.
   * @format date-time
   * @example 2026-12-30 15:17:24+00:00
   */
  expiry?: string | null;
  /**
   * Whether the token is currently accepted. Fine-grained tokens only.
   * @example true
   */
  enabled?: boolean;
  /**
   * IPv4/IPv6 addresses and CIDR ranges the token is accepted from, in canonical form. Absent when the token is unrestricted.
   * @example ["203.0.113.4","10.0.0.0/8"]
   */
  ip_allowlist?: string[];
  /**
   * Present on create / update responses when the caller's own IP is outside the allowlist just set. The write still succeeds.
   * @example true
   */
  self_lockout_warning?: boolean;
  /**
   * The caller IP the server saw, returned with `self_lockout_warning`; IPv4-mapped IPv6 is given as plain IPv4. Behind a proxy it reflects `NC_TRUST_PROXY`: unset, it is the proxy's address.
   * @example 203.0.113.4
   */
  caller_ip?: string;
  /**
   * Present when `caller_ip` is a private or loopback address, as it is for every caller behind a proxy when `NC_TRUST_PROXY` is unset.
   * @example true
   */
  caller_ip_internal?: boolean;
  /**
   * When the token was last used. Absent until the token has been used; updated on a 5-second batched flush, so it lags slightly behind live use.
   * @format date-time
   * @example 2025-12-31 09:02:11+00:00
   */
  last_used_at?: string;
}

/**
 * Widget update request body
 */
export interface WidgetUpdateReqV3Type {
  /** Title of the widget. */
  title?: string;
  /** Description of the widget. */
  description?: string | null;
  /** Widget configuration. `anyOf`, not `oneOf`: the metric, text and iframe shapes constrain nothing, so they overlap every chart body by construction. */
  options?:
    | WidgetOptionsMetricV3Type
    | WidgetOptionsTextV3Type
    | WidgetOptionsIframeV3Type
    | WidgetOptionsPieChartV3Type
    | WidgetOptionsDonutChartV3Type
    | WidgetOptionsBarChartV3Type
    | WidgetOptionsLineChartV3Type
    | WidgetOptionsScatterV3Type
    | WidgetOptionsFunnelV3Type
    | (WidgetOptionsMetricV3Type &
        WidgetOptionsTextV3Type &
        WidgetOptionsIframeV3Type &
        WidgetOptionsPieChartV3Type &
        WidgetOptionsDonutChartV3Type &
        WidgetOptionsBarChartV3Type &
        WidgetOptionsLineChartV3Type &
        WidgetOptionsScatterV3Type &
        WidgetOptionsFunnelV3Type);
  /** Display order of the widget. */
  order?: number;
  /** Position and size of the widget on the dashboard grid. */
  position?: {
    /** Column position of the widget on the dashboard grid (0-indexed, left to right). e.g. 0 means the first column, 6 means starting at the 7th column. */
    x?: number;
    /** Row position of the widget on the dashboard grid (0-indexed, top to bottom). e.g. 0 means the first row, 4 means starting at the 5th row. */
    y?: number;
    /** Width of the widget in grid columns. e.g. 6 means the widget spans 6 columns (half of a 12-column grid). */
    w?: number;
    /** Height of the widget in grid rows. e.g. 4 means the widget spans 4 rows tall. */
    h?: number;
  };
  /** Unique identifier for the associated table. */
  table_id?: string | null;
  /** Unique identifier for the associated view. */
  view_id?: string | null;
}

/**
 * Widget create request body
 */
export interface WidgetCreateReqV3Type {
  /** Title of the widget. */
  title: string;
  /** Description of the widget. */
  description?: string | null;
  /** Type of the widget. `gauge`, `table` and `pivot` exist and are returned by read, but are not accepted here yet. */
  type: 'chart' | 'metric' | 'text' | 'iframe';
  /** Widget configuration. `anyOf`, not `oneOf`: the metric, text and iframe shapes constrain nothing, so they overlap every chart body by construction. */
  options?:
    | WidgetOptionsMetricV3Type
    | WidgetOptionsTextV3Type
    | WidgetOptionsIframeV3Type
    | WidgetOptionsPieChartV3Type
    | WidgetOptionsDonutChartV3Type
    | WidgetOptionsBarChartV3Type
    | WidgetOptionsLineChartV3Type
    | WidgetOptionsScatterV3Type
    | WidgetOptionsFunnelV3Type
    | (WidgetOptionsMetricV3Type &
        WidgetOptionsTextV3Type &
        WidgetOptionsIframeV3Type &
        WidgetOptionsPieChartV3Type &
        WidgetOptionsDonutChartV3Type &
        WidgetOptionsBarChartV3Type &
        WidgetOptionsLineChartV3Type &
        WidgetOptionsScatterV3Type &
        WidgetOptionsFunnelV3Type);
  /** Position and size of the widget on the dashboard grid. */
  position?: {
    /** Column position of the widget on the dashboard grid (0-indexed, left to right). e.g. 0 means the first column, 6 means starting at the 7th column. */
    x?: number;
    /** Row position of the widget on the dashboard grid (0-indexed, top to bottom). e.g. 0 means the first row, 4 means starting at the 5th row. */
    y?: number;
    /** Width of the widget in grid columns. e.g. 6 means the widget spans 6 columns (half of a 12-column grid). */
    w?: number;
    /** Height of the widget in grid rows. e.g. 4 means the widget spans 4 rows tall. */
    h?: number;
  };
  /** Unique identifier for the associated table. */
  table_id?: string | null;
  /** Unique identifier for the associated view. */
  view_id?: string | null;
}

/**
 * Dashboard update request body
 */
export interface DashboardUpdateReqV3Type {
  /** Title of the dashboard. */
  title?: string;
  /** Description of the dashboard. */
  description?: string | null;
}

/**
 * Dashboard create request body
 */
export interface DashboardCreateReqV3Type {
  /** Title of the dashboard. */
  title: string;
  /** Description of the dashboard. */
  description?: string | null;
}

export interface WidgetListV3Type {
  list: WidgetReadV3Type[];
}

export interface WidgetReadV3Type {
  /** Unique identifier for the widget. */
  id: string;
  /** Title of the widget. */
  title: string;
  /** Description of the widget. */
  description?: string | null;
  /** Unique identifier for the parent dashboard. */
  dashboard_id: string;
  /** Type of the widget. `gauge`, `table` and `pivot` widgets are returned here but cannot yet be created or updated through this API — create them in the dashboard editor. */
  type: 'chart' | 'metric' | 'gauge' | 'table' | 'pivot' | 'text' | 'iframe';
  /** Widget configuration. Structure depends on widget type. The branches below cover `metric`, `text`, `iframe` and `chart` with `chart_type` pie, donut, bar, line, scatter or funnel. A `gauge`, `table` or `pivot` widget, or a chart with `chart_type: treemap`, is returned with an options shape that is not modelled here yet and matches the open branch instead. */
  options?:
    | WidgetOptionsMetricV3Type
    | WidgetOptionsPieChartV3Type
    | WidgetOptionsDonutChartV3Type
    | WidgetOptionsBarChartV3Type
    | WidgetOptionsLineChartV3Type
    | WidgetOptionsScatterV3Type
    | WidgetOptionsFunnelV3Type
    | WidgetOptionsTextV3Type
    | WidgetOptionsIframeV3Type
    | object
    | (WidgetOptionsMetricV3Type &
        WidgetOptionsPieChartV3Type &
        WidgetOptionsDonutChartV3Type &
        WidgetOptionsBarChartV3Type &
        WidgetOptionsLineChartV3Type &
        WidgetOptionsScatterV3Type &
        WidgetOptionsFunnelV3Type &
        WidgetOptionsTextV3Type &
        WidgetOptionsIframeV3Type &
        object);
  /** Display order of the widget. */
  order?: number | null;
  /** Position and size of the widget on the dashboard grid. */
  position?: {
    /** Column position of the widget on the dashboard grid (0-indexed, left to right). e.g. 0 means the first column, 6 means starting at the 7th column. */
    x?: number;
    /** Row position of the widget on the dashboard grid (0-indexed, top to bottom). e.g. 0 means the first row, 4 means starting at the 5th row. */
    y?: number;
    /** Width of the widget in grid columns. e.g. 6 means the widget spans 6 columns (half of a 12-column grid). */
    w?: number;
    /** Height of the widget in grid rows. e.g. 4 means the widget spans 4 rows tall. */
    h?: number;
  };
  /** Unique identifier for the associated table. */
  table_id?: string | null;
  /** Unique identifier for the associated view. */
  view_id?: string | null;
  /** Whether the widget has a configuration error. */
  error?: boolean;
  /**
   * Timestamp when the widget was created.
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp when the widget was last updated.
   * @format date-time
   */
  updated_at: string;
}

/**
 * Options for an iframe widget (type=iframe).
 */
export interface WidgetOptionsIframeV3Type {
  /** URL to embed. */
  url?: string;
  /** Whether to allow fullscreen. */
  allow_fullscreen?: boolean;
}

/**
 * Options for a text widget (type=text). Formatting is nested inside appearance.
 */
export interface WidgetOptionsTextV3Type {
  /** Text content (plain text or markdown). */
  content?: string;
  /** Text rendering mode. */
  type?: 'markdown' | 'text';
  appearance?: {
    /** Text formatting options. */
    formatting?: {
      horizontal_align?: 'flex-start' | 'center' | 'flex-end';
      vertical_align?: 'flex-start' | 'center' | 'flex-end';
      bold?: boolean;
      italic?: boolean;
      underline?: boolean;
      strikethrough?: boolean;
    };
    /** Font settings (only for type=text). */
    font?: {
      family?: string;
      weight?: 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
      /** Font size in pixels. */
      size?: number;
      /** Line height multiplier. */
      line_height?: number;
    };
    /** Hex color (only for type=text). */
    color?: string;
  };
}

/**
 * Options for a funnel chart widget (type=chart, chart_type=funnel). One stage per option of a SingleSelect field, in the field's option order. In the widget data each stage carries `value` (0 for a stage with no records; null when its records have nothing to sum), `count`, `color` (the stage option's colour) and `conversion_from_previous` (a ratio, null for the first stage, for a `current` funnel, when either side is unknown, or when the previous value is 0 or less).
 */
export interface WidgetOptionsFunnelV3Type {
  chart_type: 'funnel';
  data_source?: 'table' | 'view' | 'filter';
  data?: {
    category?: {
      /** SingleSelect field whose options are the stages. Records with an empty stage are not counted. */
      field_id: string;
      /** Option titles left out of the funnel, e.g. "Lost". */
      excluded_stages?: string[];
    };
    value?: {
      type: 'count' | 'summary';
      /** Numeric field to sum. Required when type is 'summary'. */
      field_id?: string;
      /** Required when type is 'summary'. Only 'sum': conversion between stages needs an additive value. */
      aggregation?: 'sum';
    };
    /** Which records a stage counts. 'reached' (default): records at this stage or any later one. 'current': records whose stage field holds this stage now. */
    population?: 'current' | 'reached';
  };
  appearance?: {
    size?: 'small' | 'medium' | 'large';
    show_value_in_chart?: boolean;
    show_conversion_in_chart?: boolean;
    color_schema?:
      | 'default'
      | 'classic'
      | 'vibrant'
      | 'pastel'
      | 'earth'
      | 'monoBlue'
      | 'custom';
  };
}

/**
 * Options for a scatter plot widget (type=chart, chart_type=scatter). Same data structure as bar chart.
 */
export interface WidgetOptionsScatterV3Type {
  chart_type: 'scatter';
  data_source?: 'table' | 'view' | 'filter';
  data?: {
    x_axis?: {
      field_id: string;
      sort_by?: 'x_axis' | 'y_axis';
      order_by?: 'default' | 'asc' | 'desc';
      include_empty_records?: boolean;
      include_others?: boolean;
      category_limit?: number;
    };
    y_axis?: {
      start_at_zero?: boolean;
      fields?: {
        field_id: string;
        aggregation: string;
      }[];
      group_by?: string | null;
    };
  };
  appearance?: {
    size?: 'small' | 'medium' | 'large';
    show_count_in_legend?: boolean;
    show_value_in_chart?: boolean;
    legend_position?: 'top' | 'right' | 'bottom' | 'left' | 'none';
    color_schema?:
      | 'default'
      | 'classic'
      | 'vibrant'
      | 'pastel'
      | 'earth'
      | 'monoBlue'
      | 'custom';
  };
}

/**
 * Options for a line chart widget (type=chart, chart_type=line). Same data structure as bar chart with additional line-specific appearance options.
 */
export interface WidgetOptionsLineChartV3Type {
  chart_type: 'line';
  data_source?: 'table' | 'view' | 'filter';
  data?: {
    x_axis?: {
      field_id: string;
      sort_by?: 'x_axis' | 'y_axis';
      order_by?: 'default' | 'asc' | 'desc';
      include_empty_records?: boolean;
      include_others?: boolean;
      category_limit?: number;
    };
    y_axis?: {
      start_at_zero?: boolean;
      fields?: {
        field_id: string;
        aggregation: string;
      }[];
      group_by?: string | null;
    };
  };
  appearance?: {
    size?: 'small' | 'medium' | 'large';
    /** Smooth curve vs straight line segments. */
    smooth_lines?: boolean;
    /** Show dots at data points. */
    plot_data_points?: boolean;
    show_count_in_legend?: boolean;
    show_value_in_chart?: boolean;
    legend_position?: 'top' | 'right' | 'bottom' | 'left' | 'none';
    color_schema?:
      | 'default'
      | 'classic'
      | 'vibrant'
      | 'pastel'
      | 'earth'
      | 'monoBlue'
      | 'custom';
  };
}

/**
 * Options for a bar chart widget (type=chart, chart_type=bar).
 */
export interface WidgetOptionsBarChartV3Type {
  chart_type: 'bar';
  data_source?: 'table' | 'view' | 'filter';
  data?: {
    /** X-axis (category) configuration. */
    x_axis?: {
      /** X-axis grouping field. */
      field_id: string;
      /** Sort by x-axis labels or y-axis values. */
      sort_by?: 'x_axis' | 'y_axis';
      order_by?: 'default' | 'asc' | 'desc';
      include_empty_records?: boolean;
      include_others?: boolean;
      /** Max categories (10-50). */
      category_limit?: number;
    };
    /** Y-axis (value) configuration. */
    y_axis?: {
      start_at_zero?: boolean;
      /** Fields to aggregate on the y-axis. */
      fields?: {
        field_id: string;
        aggregation: string;
      }[];
      /** Optional secondary grouping field ID. */
      group_by?: string | null;
    };
  };
  appearance?: {
    size?: 'small' | 'medium' | 'large';
    show_count_in_legend?: boolean;
    show_value_in_chart?: boolean;
    legend_position?: 'top' | 'right' | 'bottom' | 'left' | 'none';
    color_schema?:
      | 'default'
      | 'classic'
      | 'vibrant'
      | 'pastel'
      | 'earth'
      | 'monoBlue'
      | 'custom';
  };
}

/**
 * Options for a donut chart widget (type=chart, chart_type=donut). Same structure as pie chart.
 */
export interface WidgetOptionsDonutChartV3Type {
  chart_type: 'donut';
  data_source?: 'table' | 'view' | 'filter';
  data?: {
    category?: {
      field_id: string;
      order_by?: 'default' | 'asc' | 'desc';
      category_limit?: number;
      include_empty_records?: boolean;
      include_others?: boolean;
    };
    value?: {
      type: 'count' | 'summary';
      field_id?: string;
      aggregation?: string;
    };
  };
  appearance?: {
    size?: 'small' | 'medium' | 'large';
    show_count_in_legend?: boolean;
    show_percentage_on_chart?: boolean;
    legend_position?: 'top' | 'right' | 'bottom' | 'left' | 'none';
    color_schema?:
      | 'default'
      | 'classic'
      | 'vibrant'
      | 'pastel'
      | 'earth'
      | 'monoBlue'
      | 'custom';
    custom_color_schema?: {
      color?: string;
      label?: string;
    }[];
  };
}

/**
 * Options for a pie chart widget (type=chart, chart_type=pie).
 */
export interface WidgetOptionsPieChartV3Type {
  chart_type: 'pie';
  data_source?: 'table' | 'view' | 'filter';
  data?: {
    category?: {
      /** Column to group by. */
      field_id: string;
      order_by?: 'default' | 'asc' | 'desc';
      /** Max categories (10-50). */
      category_limit?: number;
      include_empty_records?: boolean;
      /** Aggregate remaining into 'Others'. */
      include_others?: boolean;
    };
    value?: {
      type: 'count' | 'summary';
      /** Column to aggregate. Required when type is 'summary'. */
      field_id?: string;
      /** Aggregation function. Required when type is 'summary'. */
      aggregation?: string;
    };
  };
  appearance?: {
    size?: 'small' | 'medium' | 'large';
    show_count_in_legend?: boolean;
    show_percentage_on_chart?: boolean;
    legend_position?: 'top' | 'right' | 'bottom' | 'left' | 'none';
    color_schema?:
      | 'default'
      | 'classic'
      | 'vibrant'
      | 'pastel'
      | 'earth'
      | 'monoBlue'
      | 'custom';
    custom_color_schema?: {
      color?: string;
      label?: string;
    }[];
  };
}

/**
 * Options for a metric widget (type=metric).
 */
export interface WidgetOptionsMetricV3Type {
  /** Data source type. */
  data_source?: 'table' | 'view' | 'filter';
  /** Metric aggregation configuration. */
  metric?: {
    /** 'count' counts all rows, 'summary' aggregates a column. */
    type: 'count' | 'summary';
    /** Column to aggregate. Required when type is 'summary'. */
    field_id?: string;
    /** Aggregation function. */
    aggregation: 'sum' | 'avg' | 'count' | 'min' | 'max';
  };
  appearance?: {
    /** Visual style variant. */
    type?: 'default' | 'filled' | 'coloured';
    /** Color theme. */
    theme?:
      | 'gray'
      | 'red'
      | 'green'
      | 'yellow'
      | 'pink'
      | 'blue'
      | 'orange'
      | 'maroon'
      | 'purple';
  };
}

export interface DashboardDataResponseV3Type {
  /** Map of widget IDs to their data. A widget that fails to load maps to `{ error }` instead of failing the request. */
  widgets: Record<
    string,
    | object
    | {
        /** Why the widget's data could not be loaded. */
        error: string;
      }
    | (object & {
        /** Why the widget's data could not be loaded. */
        error: string;
      })
  >;
}

export type DashboardGetResponseV3Type = DashboardListItemV3Type & {
  /** List of widgets. Only included when the request passes `include=widgets`. */
  widgets?: WidgetReadV3Type[];
};

export interface DashboardListV3Type {
  list: DashboardListItemV3Type[];
}

export interface DashboardListItemV3Type {
  /** Unique identifier for the dashboard. */
  id: string;
  /** Title of the dashboard. */
  title: string;
  /** Description of the dashboard. */
  description?: string | null;
  /** Unique identifier for the base. */
  base_id: string;
  /** Unique identifier for the workspace. */
  workspace_id: string;
  /**
   * Timestamp when the dashboard was created.
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp when the dashboard was last updated.
   * @format date-time
   */
  updated_at: string;
  /** User ID of the dashboard creator. */
  created_by?: string;
}

/**
 * Script with additional info
 */
export interface ScriptGetResponseV3Type {
  /** Unique identifier for the script */
  id: string;
  /** Title of the script. */
  title: string;
  /** Description of the script. */
  description?: string | null;
  /** Script content. */
  script: string;
  /** Configuration for the script. */
  config?: object;
  /** Metadata of the script. */
  meta?: object;
  /** Unique identifier for the base */
  base_id: string;
  /** Unique identifier for the workspace */
  workspace_id: string;
  /**
   * Timestamp when the script was created
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp when the script was last updated
   * @format date-time
   */
  updated_at: string;
}

/**
 * Script update request body
 */
export interface ScriptUpdateReqV3Type {
  /** Title of the script. */
  title?: string;
  /** Description of the script. */
  description?: string | null;
  /** Script content. */
  script?: string;
  /** Configuration for the script. */
  config?: object;
  /** Metadata for the script. */
  meta?: object;
}

/**
 * Script create request body
 */
export interface ScriptCreateReqV3Type {
  /** Title of the script. */
  title: string;
  /** Description of the script. */
  description?: string | null;
  /** Script content. */
  script?: string;
  /** Configuration for the script. */
  config?: object;
  /** Metadata for the script. */
  meta?: object;
}

export interface ScriptListV3Type {
  list: {
    /** Unique identifier for the script. */
    id: string;
    /** Title of the script. */
    title: string;
    /** Description of the script. */
    description?: string | null;
    /** Unique identifier for the base to which this script belongs to. */
    base_id: string;
    /** Unique identifier for the workspace to which this base belongs to. */
    workspace_id: string;
  }[];
}

export interface PermissionSetV3Type {
  /** What the grant is attached to. */
  entity: 'table' | 'field';
  /** Table ID for entity `table`, field ID for entity `field`. */
  entity_id: string;
  /** `TABLE_*` keys attach to a table, `RECORD_FIELD_EDIT` to a field. `TABLE_DATA_DOWNLOAD` controls CSV, Excel and JSON downloads; with no grant, every base member can download. */
  permission:
    | 'TABLE_VISIBILITY'
    | 'TABLE_RECORD_ADD'
    | 'TABLE_RECORD_DELETE'
    | 'TABLE_DATA_DOWNLOAD'
    | 'RECORD_FIELD_EDIT';
  /** `role`: a minimum base role. `user`: only the listed subjects. `nobody`: no one. */
  granted_type: 'role' | 'user' | 'nobody';
  /** Minimum role. Required with `granted_type` `role` and rejected otherwise. To restrict to owners, use `granted_type` `user`. */
  granted_role?: 'creator' | 'editor';
  /** Users and teams allowed. Required (non-empty) with `granted_type` `user`, rejected otherwise. Give each by `id`, or a user by `email`. */
  subjects?: {
    type: 'user' | 'team';
    id?: string;
    /** @format email */
    email?: string;
    /** Team subjects only: whether the grant covers just that team or its sub-teams too. */
    hierarchy_scope?: 'self_only' | 'self_and_descendants';
  }[];
  /** Also enforce for automations. */
  enforce_for_automation?: boolean;
  /** Also enforce for form submissions. */
  enforce_for_form?: boolean;
}

export interface PermissionListV3Type {
  list: PermissionV3Type[];
}

export interface PermissionV3Type {
  /** Unique identifier for the grant. */
  id?: string;
  /** What the grant is attached to. */
  entity?: 'table' | 'field';
  /** Table ID or field ID. */
  entity_id?: string;
  /** `TABLE_*` keys attach to a table, `RECORD_FIELD_EDIT` to a field. `TABLE_DATA_DOWNLOAD` controls CSV, Excel and JSON downloads; with no grant, every base member can download. */
  permission?:
    | 'TABLE_VISIBILITY'
    | 'TABLE_RECORD_ADD'
    | 'TABLE_RECORD_DELETE'
    | 'TABLE_DATA_DOWNLOAD'
    | 'RECORD_FIELD_EDIT';
  /** `role`: a minimum base role. `user`: only the listed subjects. `nobody`: no one. */
  granted_type?: 'role' | 'user' | 'nobody';
  /** Minimum role for a role grant, else null. */
  granted_role?: string | null;
  subjects?: {
    type?: 'user' | 'team' | 'appTeam' | 'agent';
    id?: string;
    /** Team subjects only: whether the grant covers just that team or its sub-teams too. */
    hierarchy_scope?: 'self_only' | 'self_and_descendants';
  }[];
  enforce_for_automation?: boolean;
  enforce_for_form?: boolean;
  created_by?: string;
}

/**
 * Bulk delete base team requests for v3 API
 */
export interface BaseTeamDeleteBulkV3Type {
  /**
   * Array of teams to remove from base
   * @example [{"team_id":"team123"},{"team_id":"team456"}]
   */
  teams: BaseTeamDeleteV3Type[];
}

/**
 * Delete base team request for v3 API
 */
export interface BaseTeamDeleteV3Type {
  /**
   * Team ID to remove from base
   * @example team123
   */
  team_id: string;
}

/**
 * Update base team request for v3 API
 */
export interface BaseTeamUpdateV3Type {
  /**
   * Team ID to update in base
   * @example team123
   */
  team_id: string;
  /**
   * New base role for the team (creator or lower only). app-user is the base standing of an app-attached team.
   * @example viewer
   */
  base_role:
    | 'creator'
    | 'editor'
    | 'viewer'
    | 'commenter'
    | 'app-user'
    | 'no-access';
}

/**
 * Bulk create base team requests for v3 API
 */
export interface BaseTeamCreateBulkV3Type {
  /**
   * Array of teams to add to base
   * @example [{"team_id":"team123","base_role":"editor"},{"team_id":"team456","base_role":"viewer"}]
   */
  teams: BaseTeamCreateV3Type[];
}

/**
 * Create base team request for v3 API
 */
export interface BaseTeamCreateV3Type {
  /**
   * Team ID to add to base
   * @example team123
   */
  team_id: string;
  /**
   * Base role to assign to the team (creator or lower only). app-user is the base standing of an app-attached team.
   * @example editor
   */
  base_role:
    | 'creator'
    | 'editor'
    | 'viewer'
    | 'commenter'
    | 'app-user'
    | 'no-access';
}

/**
 * Bulk delete workspace team requests for v3 API
 */
export interface WorkspaceTeamDeleteBulkV3Type {
  /**
   * Array of teams to remove from workspace
   * @example [{"team_id":"team123"},{"team_id":"team456"}]
   */
  teams: WorkspaceTeamDeleteV3Type[];
}

/**
 * Delete workspace team request for v3 API
 */
export interface WorkspaceTeamDeleteV3Type {
  /**
   * Team ID to remove from workspace
   * @example team123
   */
  team_id: string;
}

/**
 * Update workspace team request for v3 API
 */
export interface WorkspaceTeamUpdateV3Type {
  /**
   * Team ID to update in workspace
   * @example team123
   */
  team_id: string;
  /**
   * New workspace role for the team (creator or lower only)
   * @example workspace-level-viewer
   */
  workspace_role:
    | 'workspace-level-creator'
    | 'workspace-level-editor'
    | 'workspace-level-viewer'
    | 'workspace-level-commenter'
    | 'workspace-level-no-access';
}

/**
 * Bulk create workspace team requests for v3 API
 */
export interface WorkspaceTeamCreateBulkV3Type {
  /**
   * Array of teams to add to workspace
   * @example [{"team_id":"team123","workspace_role":"workspace-level-editor"},{"team_id":"team456","workspace_role":"workspace-level-viewer"}]
   */
  teams: WorkspaceTeamCreateV3Type[];
}

/**
 * Create workspace team request for v3 API
 */
export interface WorkspaceTeamCreateV3Type {
  /**
   * Team ID to add to workspace
   * @example team123
   */
  team_id: string;
  /**
   * Workspace role to assign to the team (creator or lower only)
   * @example workspace-level-editor
   */
  workspace_role:
    | 'workspace-level-creator'
    | 'workspace-level-editor'
    | 'workspace-level-viewer'
    | 'workspace-level-commenter'
    | 'workspace-level-no-access';
}

/**
 * Workspace role as reported on a member read. A superset of `WorkspaceRoles`: `workspace-level-inherit` means the role is inherited from the organization rather than set on the workspace. It cannot be assigned — it is never valid in a request body.
 */
export enum WorkspaceRolesResponseV3Type {
  WorkspaceLevelOwner = 'workspace-level-owner',
  WorkspaceLevelCreator = 'workspace-level-creator',
  WorkspaceLevelEditor = 'workspace-level-editor',
  WorkspaceLevelViewer = 'workspace-level-viewer',
  WorkspaceLevelCommenter = 'workspace-level-commenter',
  WorkspaceLevelNoAccess = 'workspace-level-no-access',
  WorkspaceLevelInherit = 'workspace-level-inherit',
}

/**
 * Workspace roles for the user. These are the values accepted when granting a role.
 */
export enum WorkspaceRolesV3Type {
  WorkspaceLevelOwner = 'workspace-level-owner',
  WorkspaceLevelCreator = 'workspace-level-creator',
  WorkspaceLevelEditor = 'workspace-level-editor',
  WorkspaceLevelViewer = 'workspace-level-viewer',
  WorkspaceLevelCommenter = 'workspace-level-commenter',
  WorkspaceLevelNoAccess = 'workspace-level-no-access',
}

/**
 * Team user relationship
 */
export interface TeamUserV3Type {
  /** Team ID */
  fk_team_id: string;
  /** User ID */
  fk_user_id: string;
  /** Whether user is team owner */
  is_owner: boolean;
  /**
   * Creation timestamp
   * @format date-time
   */
  created_at?: string;
  /**
   * Last update timestamp
   * @format date-time
   */
  updated_at?: string;
}

/**
 * Update team members request for v3 API
 */
export interface TeamMembersUpdateV3ReqV3Type {
  /**
   * User ID to update
   * @example user123
   */
  user_id: string;
  /**
   * New team role
   * @example member
   */
  team_role: 'member' | 'owner';
}

/**
 * Remove team members request for v3 API
 */
export interface TeamMembersRemoveV3ReqV3Type {
  /**
   * User ID to remove
   * @example user123
   */
  user_id: string;
}

/**
 * Add team members request for v3 API
 */
export interface TeamMembersAddV3ReqV3Type {
  /**
   * User ID to add
   * @example xxxx
   */
  user_id: string;
  /**
   * Team role to assign
   * @example member
   */
  team_role: 'member' | 'owner';
}

/**
 * Team member response for v3 API
 */
export interface TeamMemberV3ResponseV3Type {
  /**
   * User email address
   * @format email
   * @example user@nocodb.com
   */
  user_email: string;
  /**
   * User ID
   * @example id
   */
  user_id: string;
  /**
   * Team role
   * @example member
   */
  team_role: 'member' | 'owner';
}

/**
 * Team member information for v3 API
 */
export interface TeamMemberV3V3Type {
  /**
   * User ID
   * @example xxxx
   */
  user_id: string;
  /**
   * Team role
   * @example member
   */
  team_role: 'member' | 'owner';
}

/**
 * A team member inherited from an ancestor team
 */
export interface InheritedTeamMemberV3V3Type {
  /**
   * Member email address
   * @example user@example.com
   */
  user_email: string;
  /**
   * Member user ID
   * @example usr_xxxx
   */
  user_id: string;
  /**
   * Member role in the ancestor team
   * @example member
   */
  team_role: 'owner' | 'member';
  /**
   * ID of the ancestor team this member is inherited from
   * @example tm_xxxx
   */
  inherited_from_team_id: string;
  /**
   * Title of the ancestor team this member is inherited from
   * @example Engineering
   */
  inherited_from_team_title: string;
}

/**
 * Detailed team information for v3 API
 */
export interface TeamDetailV3V3Type {
  /**
   * Team name
   * @example Design Team
   */
  title: string;
  /**
   * Team icon (emoji or icon identifier)
   * @example 🎨
   */
  icon?: string | null;
  /**
   * Team icon type
   * @example EMOJI
   */
  icon_type?: 'EMOJI' | 'ICON' | null;
  /**
   * Team badge color (hex code)
   * @example #FF5733
   */
  badge_color?: string;
  /** Team members */
  members: TeamMemberV3ResponseV3Type[];
  /** Members inherited from ancestor teams */
  inherited_members?: InheritedTeamMemberV3V3Type[];
}

/**
 * Environment update request for v3 API. Only `title`, `description`, `color` and `order` are editable — the `key` slug is frozen at create time and renaming the title never re-derives it. The built-in environments (`production` / `staging`) cannot be updated.
 */
export interface EnvironmentUpdateV3ReqV3Type {
  /**
   * New environment name. The `key` slug is NOT re-derived on rename.
   * @example QA Renamed
   */
  title?: string;
  /**
   * Optional description shown on the environment card / editor
   * @example Pre-release verification
   */
  description?: string;
  /**
   * Solid color (hex) used for the environment’s dot / badge
   * @example #c2410c
   */
  color?: string;
  /**
   * Display position among environments. Write-only — it is persisted but is not returned on any environment response.
   * @example 1
   */
  order?: number;
}

/**
 * Environment creation request for v3 API. Creates a CUSTOM environment — the built-in `production` and `staging` environments always exist and cannot be created. The stable `key` slug is auto-derived from the title server-side; clients never send a key.
 */
export interface EnvironmentCreateV3ReqV3Type {
  /**
   * Environment name. Must contain at least one letter or number, must not collide with a built-in environment name (Production / Staging), and must derive to a key not already in use in the scope.
   * @example QA
   */
  title: string;
  /**
   * Optional description shown on the environment card / editor
   * @example Pre-release verification
   */
  description?: string;
  /**
   * Solid color (hex) used for the environment’s dot / badge
   * @example #6A7184
   */
  color?: string;
  /**
   * Display position among environments; defaults to the end of the list. Write-only — it is persisted but is not returned on any environment response.
   * @example 1
   */
  order?: number;
}

/**
 * Environment for v3 API — a named stage (production / staging / custom) that resolves per-environment integration configuration. The built-in `production` and `staging` environments are virtual: they exist for every workspace and organization without a stored row, are locked, and use their reserved key as `id`.
 */
export interface EnvironmentV3V3Type {
  /**
   * Environment ID. Custom environments use a generated ID; the built-in environments use their reserved key (`production` / `staging`).
   * @example envabc12345
   */
  id: string;
  /**
   * Stable slug auto-derived from the title at create time and frozen thereafter — renaming the title never changes it. Used to reference the environment.
   * @example qa
   */
  key: string;
  /**
   * Human-readable environment name
   * @example QA
   */
  title: string;
  /**
   * Optional description shown on the environment card / editor
   * @example Pre-release verification
   */
  description?: string | null;
  /**
   * Solid color (hex) used for the environment’s dot / badge
   * @example #6A7184
   */
  color?: string | null;
  /** True only for the built-in `production` environment — the fallback whose configuration is the integration’s own config. */
  is_default: boolean;
  /** True for the built-in environments (`production` / `staging`) — they cannot be renamed or deleted. */
  is_locked: boolean;
  /**
   * Present on workspace-scoped custom environments. At most one of `workspace_id` / `org_id` is set; both are absent on the virtual built-in environments.
   * @example w6dw3fo0
   */
  workspace_id?: string;
  /**
   * Present on organization-scoped environments, which are shared by all of the organization’s workspaces.
   * @example org123
   */
  org_id?: string;
  /**
   * Creation timestamp (absent on the virtual built-in environments)
   * @format date-time
   */
  created_at?: string;
  /**
   * Last update timestamp (absent on the virtual built-in environments)
   * @format date-time
   */
  updated_at?: string;
  /**
   * ID of the user who created the environment (absent on the virtual built-in environments)
   * @example usr1234567
   */
  created_by?: string;
}

/**
 * Team update request for v3 API
 */
export interface TeamUpdateV3ReqV3Type {
  /**
   * Updated team name
   * @example Updated Team Name
   */
  title?: string;
  /**
   * Updated team icon (emoji or icon identifier)
   * @example 🛠️
   */
  icon?: string | null;
  /**
   * Team icon type
   * @example EMOJI
   */
  icon_type?: 'EMOJI' | 'ICON' | null;
  /**
   * Updated team badge color (hex code)
   * @pattern ^#[0-9A-Fa-f]{6}$
   * @example #00AEEF
   */
  badge_color?: string;
}

/**
 * Team creation request for v3 API
 */
export interface TeamCreateV3ReqV3Type {
  /**
   * Team name
   * @example Design Team
   */
  title: string;
  /**
   * Team icon (emoji or icon identifier)
   * @example 🎨
   */
  icon?: string | null;
  /**
   * Team icon type
   * @example EMOJI
   */
  icon_type?: 'EMOJI' | 'ICON' | null;
  /**
   * Team badge color (hex code)
   * @pattern ^#[0-9A-Fa-f]{6}$
   * @example #FF5733
   */
  badge_color?: string;
  /** Initial team members */
  members?: TeamMemberV3V3Type[];
  /**
   * Parent team ID. Null or omitted = root team.
   * @example tmd_abc123
   */
  parent_team_id?: string | null;
}

/**
 * Team information for v3 API
 */
export interface TeamV3V3Type {
  /**
   * Unique team identifier
   * @example t12345
   */
  id: string;
  /**
   * Team name
   * @example Design Team
   */
  title: string;
  /**
   * Team icon (emoji or icon identifier)
   * @example 🎨
   */
  icon?: string | null;
  /**
   * Team icon type
   * @example EMOJI
   */
  icon_type?: 'EMOJI' | 'ICON' | null;
  /**
   * Team badge color (hex code)
   * @pattern ^#[0-9A-Fa-f]{6}$
   * @example #FF5733
   */
  badge_color?: string;
  /**
   * Number of team members
   * @example 10
   */
  members_count: number;
  /**
   * Number of team managers
   * @example 2
   */
  managers_count?: number;
  /** Organization ID (for Cloud Enterprise) */
  fk_org_id?: string;
  /** Workspace ID (for other plans) */
  fk_workspace_id?: string;
  /**
   * Team creation timestamp
   * @format date-time
   */
  created_at?: string;
  /**
   * Team last update timestamp
   * @format date-time
   */
  updated_at?: string;
  /** Parent team ID. Null = root team. */
  fk_parent_team_id?: string | null;
  /**
   * Depth in the team tree. Root teams have depth 0.
   * @example 1
   */
  depth?: number;
  /**
   * Materialized path for efficient ancestor/descendant queries.
   * @example /eng/fe/web
   */
  path?: string;
  /** Whether the requesting user is a member of this team. */
  is_member?: boolean;
  /** Whether the team is provisioned by SCIM from an identity provider. */
  scim_managed?: boolean;
  /** List of user IDs who are owners/managers of this team. */
  managers?: string[];
}

/**
 * Array of workspace users to be deleted.
 */
export type WorkspaceUserDeleteV3Type = {
  /** Unique identifier for the user */
  user_id: string;
}[];

/**
 * Array of workspace user updates.
 */
export type WorkspaceUserUpdateV3Type = {
  /** Unique identifier for the user */
  user_id: string;
  /** New workspace role to assign to the user */
  workspace_role: WorkspaceRolesV3Type;
}[];

/**
 * Array of workspace users to be created.
 */
export type WorkspaceUserCreateV3Type = (
  | {
      /** Unique identifier for the user (skip if email is provided) */
      user_id: string;
      /** Workspace role to assign to the user */
      workspace_role: WorkspaceRolesV3Type;
    }
  | {
      /**
       * Email address of the user (skip if user_id is provided)
       * @format email
       */
      email: string;
      /** Workspace role to assign to the user */
      workspace_role: WorkspaceRolesV3Type;
    }
)[];

/**
 * Workspace user information
 */
export interface WorkspaceUserV3Type {
  /**
   * Email address of the user
   * @format email
   */
  email: string;
  /** Unique identifier for the user */
  user_id: string;
  /**
   * Timestamp when the user was added to the workspace
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp when the user was last updated in the workspace
   * @format date-time
   */
  updated_at: string;
  /** Role assigned to the user in the workspace */
  workspace_role: WorkspaceRolesResponseV3Type;
}

/**
 * Individual workspace member information
 */
export interface WorkspaceMemberV3Type {
  /**
   * Email address of the member
   * @format email
   */
  email: string;
  /** Unique identifier for the user */
  user_id: string;
  /**
   * Timestamp when the user was added to the workspace
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp when the user was last updated in the workspace
   * @format date-time
   */
  updated_at: string;
  /** Role assigned to the user in the workspace */
  workspace_role: WorkspaceRolesResponseV3Type;
}

/**
 * Workspace information including member details
 */
export type WorkspaceWithMembersV3Type = WorkspaceV3Type & {
  individual_members: {
    /** List of workspace members */
    workspace_members: WorkspaceMemberV3Type[];
  };
};

/**
 * Workspace list response
 */
export interface WorkspaceV3ListResponseV3Type {
  /** List of workspaces */
  list: WorkspaceV3V3Type[];
}

/**
 * Workspace update request
 */
export interface WorkspaceV3UpdateV3Type {
  /** Title of the workspace */
  title: string;
}

/**
 * Workspace creation request
 */
export interface WorkspaceV3CreateV3Type {
  /** Title of the workspace */
  title: string;
  /** Organization identifier (required for cloud, absent for on-prem EE) */
  org_id?: string;
}

/**
 * Workspace V3 information with meta data
 */
export interface WorkspaceV3V3Type {
  /** Unique identifier for the workspace */
  id: string;
  /** Title of the workspace */
  title: string;
  /** Organization identifier (required for cloud, absent for on-prem EE) */
  org_id?: string;
  /**
   * Timestamp when the workspace was created
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp when the workspace was last updated
   * @format date-time
   */
  updated_at: string;
}

/**
 * Basic workspace information
 */
export interface WorkspaceV3Type {
  /** Unique identifier for the workspace */
  id: string;
  /** Title of the workspace */
  title: string;
  /**
   * Timestamp when the workspace was created
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp when the workspace was last updated
   * @format date-time
   */
  updated_at: string;
}

/**
 * Base role as reported on a member read. A superset of `BaseRoles`: `inherit` means the role comes from the workspace rather than the base, and `app-user` is an external app-only collaborator with no ambient base access. Neither can be assigned — they are never valid in a request body.
 */
export enum BaseRolesResponseV3Type {
  Owner = 'owner',
  Creator = 'creator',
  Editor = 'editor',
  Viewer = 'viewer',
  Commenter = 'commenter',
  NoAccess = 'no-access',
  Inherit = 'inherit',
  AppUser = 'app-user',
}

/**
 * Base roles for the user. These are the values accepted when granting a role.
 */
export enum BaseRolesV3Type {
  Owner = 'owner',
  Creator = 'creator',
  Editor = 'editor',
  Viewer = 'viewer',
  Commenter = 'commenter',
  NoAccess = 'no-access',
}

/**
 * V3 Nested Data List Response format - supports both single record and array responses
 */
export interface DataNestedListResponseV3V3Type {
  /** Array of records for has-many and many-to-many relationships */
  records?: DataRecordV3V3Type[];
  /** Single record for belongs-to and one-to-one relationships */
  record?: DataRecordV3V3Type | null;
  /** Pagination token for next page */
  next?: string | null;
  /** Pagination token for previous page */
  prev?: string | null;
  /** Nested pagination token for next page */
  nestedNext?: string | null;
  /** Nested pagination token for previous page */
  nestedPrev?: string | null;
}

/**
 * V3 Data Read Response format
 */
export type DataReadResponseV3V3Type = DataRecordV3V3Type;

/**
 * V3 Data Delete Response format
 */
export interface DataDeleteResponseV3V3Type {
  /** Array of deleted records */
  records: DataRecordWithDeletedV3V3Type[];
}

/**
 * V3 Data Update Response format
 */
export interface DataUpdateResponseV3V3Type {
  /** Array of updated record identifiers */
  records: {
    /** Updated record identifier */
    id: string | number;
    /** Record fields data, excluding the primary key. Always present; an empty object when the record has no other fields. */
    fields?: Record<string, any>;
  }[];
  /** Present when part of the write was not applied, e.g. computed fields named in the payload. */
  warnings?: string[];
  /** Titles of computed fields (Formula, Lookup, Rollup, ...) named in the payload. Their values are calculated, so they were not written. */
  ignored_fields?: string[];
}

/**
 * V3 Data Insert Response format
 */
export interface DataInsertResponseV3V3Type {
  /** Array of created records */
  records: DataRecordV3V3Type[];
  /** Present when part of the write was not applied, e.g. computed fields named in the payload. */
  warnings?: string[];
  /** Titles of computed fields (Formula, Lookup, Rollup, ...) named in the payload. Their values are calculated, so they were not written. */
  ignored_fields?: string[];
}

/**
 * A conditional write's `expected` values no longer match.
 */
export interface RecordConflictErrorV3V3Type {
  error?: 'ERR_RECORD_CONFLICT';
  message?: string;
  details?: {
    records?: {
      id: string | number;
      /** The record's current values; absent when the caller can no longer read the record. */
      fields?: Record<string, any>;
      mismatched: string[];
    }[];
  };
}

/**
 * Single record delete request
 */
export interface DataDeleteRequestV3V3Type {
  /** Record identifier */
  id: string | number;
  /** Delete only if the record still holds these values, checked by the server under a row lock in the same transaction; otherwise nothing is written and the call answers 409. Keys are field names or ids, values are compared for equality as a read returns them (`null` or `[]` means empty). Fields stored on the record can be named (text, number, select, checkbox, date, JSON and user fields, plus `CreatedAt`/`UpdatedAt` — the record's `UpdatedAt` serves as its version, `null` until its first update; MySQL, SQL Server and Oracle store it to the second, so it is refused there); any of them also takes `{ "blank": true }` or `{ "notblank": true }`, named like the filter operators. A link field takes only `{ "blank": true }` (no linked records, e.g. link a many-to-one field only while it is empty) or `{ "notblank": true }`. A link condition holds against other conditional writes to the record; a plain link write (the links endpoint) to a has-many or many-to-many field doesn't wait for it. In a bulk call every condition must hold, or no record is written. */
  expected?: Record<string, any>;
}

/**
 * V3 Data Update Request format
 */
export interface DataUpdateRequestV3V3Type {
  /** Record identifier */
  id: string | number;
  /** Record fields data to update */
  fields: Record<string, any>;
  /** Update only if the record still holds these values, checked by the server under a row lock in the same transaction; otherwise nothing is written and the call answers 409. Keys are field names or ids, values are compared for equality as a read returns them (`null` or `[]` means empty). Fields stored on the record can be named (text, number, select, checkbox, date, JSON and user fields, plus `CreatedAt`/`UpdatedAt` — the record's `UpdatedAt` serves as its version, `null` until its first update; MySQL, SQL Server and Oracle store it to the second, so it is refused there); any of them also takes `{ "blank": true }` or `{ "notblank": true }`, named like the filter operators. A link field takes only `{ "blank": true }` (no linked records, e.g. link a many-to-one field only while it is empty) or `{ "notblank": true }`. To link records only while no other record has them (has-many, one-to-one), update them from the other table: set their link field back to this record with `{ "blank": true }` on it in `expected`. A link condition holds against other conditional writes to the record; a plain link write (the links endpoint) to a has-many or many-to-many field doesn't wait for it. Link conditions are refused on an update to a SQLite database, where links are written after the check. In a bulk call every condition must hold, or no record is written. */
  expected?: Record<string, any>;
}

/**
 * V3 Data Insert Request format
 */
export interface DataInsertRequestV3V3Type {
  /** Record fields data */
  fields: Record<string, any>;
}

/**
 * V3 Data List Response format
 */
export interface DataListResponseV3V3Type {
  /** Array of records for has-many and many-to-many relationships */
  records?: DataRecordV3V3Type[];
  /** Pagination token for next page */
  next?: string | null;
  /** Pagination token for previous page */
  prev?: string | null;
  /** Nested pagination token for next page */
  nestedNext?: string | null;
  /** Nested pagination token for previous page */
  nestedPrev?: string | null;
}

export type DataRecordWithDeletedV3V3Type = DataRecordV3V3Type & {
  /** Indicates if the record was deleted */
  deleted: boolean;
};

/**
 * V3 Data Record format with id and fields separation
 */
export interface DataRecordV3V3Type {
  /** Record identifier (primary key value) */
  id: string | number;
  /** Individual primary key field values as object */
  id_fields?: Record<string, any>;
  /** Record fields data, excluding the primary key. Always present; an empty object when the record has no other fields. */
  fields?: Record<string, any>;
  /** Fields whose value could not be computed because the field is broken (e.g. a lookup through a deleted link). Their value in `fields` is null. */
  field_errors?: string[];
}

export interface SortListResponseV3Type {
  list: SortV3Type[];
}

export type FilterUpdateV3Type = {
  /** Unique identifier for the filter. */
  id: string;
} & (FilterV3Type | FilterGroupV3Type);

export type FilterCreateV3Type = FilterV3Type | FilterGroupLevel1V3Type;

export type FilterCreateUpdateResponseV3Type =
  | FilterResponseV3Type
  | FilterGroupResponseV3Type;

/**
 * A filter group as returned by the API. Nested filters are `FilterResponse`, so their `value` is always a string (or `null`).
 */
export interface FilterGroupResponseV3Type {
  /** Unique identifier for the group. */
  id: string;
  /** Parent ID of this filter-group. */
  parent_id?: string;
  /** Logical operator for combining filters in the group. */
  group_operator: 'AND' | 'OR';
  /** Whether the group is switched on. A switched-off group is skipped only when the plan includes toggle filters; otherwise it is still applied. Returned on reads; ignored on create, update and replace, so a recreated group comes back switched on. */
  enabled?: boolean;
  /** Nested filters or filter groups. */
  filters: (
    | FilterResponseV3Type
    | FilterGroupResponseV3Type
    | (FilterResponseV3Type & FilterGroupResponseV3Type)
  )[];
}

/**
 * A filter as returned by the API. Same shape as `Filter`, except that `value` always comes back as a string (or `null`).
 */
export interface FilterResponseV3Type {
  /** Unique identifier for the filter. */
  id?: string;
  /** Parent ID of the filter, specifying this filters group association. Defaults to **root**. */
  parent_id?: string;
  /** Field ID to which this filter applies. */
  field_id: string;
  /** Primary comparison operator (e.g., eq, gt, lt). */
  operator: string;
  /** Secondary comparison operator (if applicable). */
  sub_operator?: string | null;
  /** Value for comparison, always returned as a string: a filter created with `100` reads back as `"100"`, and `true` as `"true"`. */
  value?: string | null;
  /** Whether the filter is switched on. A switched-off filter is skipped only when the plan includes toggle filters; otherwise it is still applied. Returned on reads; ignored on create, update and replace, so a recreated filter comes back switched on. */
  enabled?: boolean;
  /**
   * IANA time zone (e.g. `Asia/Kolkata`) used to evaluate date and date-time conditions such as `today` or `exactDate`. When the filter has none, the field's display time zone is used, then the request's `whereTz` query parameter, then UTC. An unknown zone is rejected. On create, a date filter that omits it stores the request's `whereTz` when the field has no time zone of its own; `null` stores no zone. Send `null` on update to clear it.
   * @example Asia/Kolkata
   */
  timezone?: string | null;
}

export interface FilterGroupV3Type {
  /** Unique identifier for the group. */
  id: string;
  /** Parent ID of this filter-group. */
  parent_id?: string;
  /** Logical operator for combining filters in the group. */
  group_operator: 'AND' | 'OR';
  /** Whether the group is switched on. A switched-off group is skipped only when the plan includes toggle filters; otherwise it is still applied. Returned on reads; ignored on create, update and replace, so a recreated group comes back switched on. */
  enabled?: boolean;
  /** Nested filters or filter groups. */
  filters: (
    | FilterV3Type
    | FilterGroupV3Type
    | (FilterV3Type & FilterGroupV3Type)
  )[];
}

export interface FilterGroupLevel1V3Type {
  /** Logical operator for the group. */
  group_operator: 'AND' | 'OR';
  /** List of filters or nested filter groups at level 2. */
  filters: (FilterV3Type | FilterGroupLevel2V3Type)[];
}

export interface FilterGroupLevel2V3Type {
  /** Logical operator for the group. */
  group_operator: 'AND' | 'OR';
  /** List of filters or nested filter groups at level 3. */
  filters: (FilterV3Type | FilterGroupLevel3V3Type)[];
}

export interface FilterGroupLevel3V3Type {
  /** Logical operator for the group. */
  group_operator: 'AND' | 'OR';
  /** List of filters in this group. */
  filters: FilterV3Type[];
}

export interface FilterListResponseV3Type {
  /** The view's filters, nested under a single root group whose `id` is **root**. Despite the name this is one group object, not an array. Omitted when the view has no filters. */
  list?: FilterGroupResponseV3Type;
}

export interface FilterV3Type {
  /** Unique identifier for the filter. */
  id?: string;
  /** Parent ID of the filter, specifying this filters group association. Defaults to **root**. */
  parent_id?: string;
  /** Field ID to which this filter applies. */
  field_id: string;
  /** Primary comparison operator (e.g., eq, gt, lt). */
  operator: string;
  /** Secondary comparison operator (if applicable). */
  sub_operator?: string | null;
  /** Value for comparison. Numbers and booleans are accepted, but stored and returned as strings (see `FilterResponse`). */
  value?: string | number | boolean | null;
  /** Whether the filter is switched on. A switched-off filter is skipped only when the plan includes toggle filters; otherwise it is still applied. Returned on reads; ignored on create, update and replace, so a recreated filter comes back switched on. */
  enabled?: boolean;
  /**
   * IANA time zone (e.g. `Asia/Kolkata`) used to evaluate date and date-time conditions such as `today` or `exactDate`. When the filter has none, the field's display time zone is used, then the request's `whereTz` query parameter, then UTC. An unknown zone is rejected. On create, a date filter that omits it stores the request's `whereTz` when the field has no time zone of its own; `null` stores no zone. Send `null` on update to clear it.
   * @example Asia/Kolkata
   */
  timezone?: string | null;
}

/**
 * The type-specific half of the body. `anyOf`, not `oneOf`: PATCH is partial, so a body that omits `type` constrains none of these branches.
 */
export type FieldUpdateV3Type = FieldBaseV3Type &
  (
    | {
        type?: 'LongText';
        options?: FieldOptionsLongTextV3Type;
      }
    | {
        type?: 'PhoneNumber' | 'URL' | 'Email';
        options?: FieldOptionsPhoneNumberV3Type;
      }
    | {
        type?: 'Number' | 'Decimal';
        options?: FieldOptionsNumberV3Type;
      }
    | {
        type?: 'JSON';
      }
    | {
        type?: 'Currency';
        /** Currency settings for this column. `currency_locale` defaults to `en-US` and `currency_code` defaults to `USD` */
        options?: FieldOptionsCurrencyV3Type;
      }
    | {
        type?: 'Percent';
        options?: FieldOptionsPercentV3Type;
      }
    | {
        type?: 'Duration';
        options?: FieldOptionsDurationV3Type;
      }
    | {
        type?: 'Date' | 'DateTime' | 'Time';
        options?: FieldOptionsDateTimeV3Type;
      }
    | {
        type?: 'SingleSelect' | 'MultiSelect';
        options?: FieldOptionsSelectV3Type;
      }
    | {
        type?: 'Checkbox';
        options?: FieldOptionsCheckboxV3Type;
      }
    | {
        type?: 'Rating';
        options?: FieldOptionsRatingV3Type;
      }
    | {
        type?: 'Barcode';
        options?: FieldOptionsBarcodeV3Type;
      }
    | {
        type?: 'Formula';
        options?: FieldOptionsFormulaV3Type;
      }
    | {
        type?: 'User';
        options?: FieldOptionsUserV3Type;
      }
    | {
        type?: 'Lookup';
        options?: FieldOptionsLookupV3Type;
      }
    | {
        type?: 'Links';
        /** Creates a relation between two tables, stored with field type `Links`. `LinkToAnotherRecord` accepts the same options and creates the same kind of relation; for `relation_type: oo` the choice decides the underlying implementation (`Links` the foreign-key form, `LinkToAnotherRecord` the junction-table form). Neither type is deprecated. */
        options?: FieldOptionsLinksV3Type;
      }
    | {
        type?: 'LinkToAnotherRecord';
        /** Creates a relation between two tables, stored with field type `LinkToAnotherRecord`. `Links` accepts the same options and creates the same kind of relation; for `relation_type: oo` the choice decides the underlying implementation (`Links` the foreign-key form, `LinkToAnotherRecord` the junction-table form). Neither type is deprecated. */
        options?: FieldOptionsLinkToAnotherRecordV3Type;
      }
    | {
        type?: 'Rollup';
        /** Plain rollups take no `display_type`. Numeric formatting is `precision` and `separator`; currency and percent come from the rolled-up field (a Currency or Percent field, or the `display_type` of a Formula or Lookup it reads). A formula rollup (`rollup_function` `formula`) can instead set `display_type` and `display_column_meta` to render its result as another field type. */
        options?: FieldOptionsRollupV3Type;
      }
    | {
        type?: 'Button';
        options?: FieldOptionsButtonV3Type;
      }
    | {
        type?: 'Attachment';
        options?: FieldOptionsAttachmentV3Type;
      }
    | {
        type?: 'QrCode';
        options?: FieldOptionsQrCodeV3Type;
      }
    | {
        type?: 'CreatedTime' | 'LastModifiedTime';
        options?: FieldOptionsDateTimeV3Type;
      }
    | {
        type?: 'CreatedBy';
        options?: FieldOptionsCreatedByV3Type;
      }
    | {
        type?: 'LastModifiedBy';
        options?: FieldOptionsLastModifiedByV3Type;
      }
    | {
        type?: 'Geometry' | 'GeoData' | 'Year' | 'AutoNumber';
      }
    | ({
        type?: 'LongText';
        options?: FieldOptionsLongTextV3Type;
      } & {
        type?: 'PhoneNumber' | 'URL' | 'Email';
        options?: FieldOptionsPhoneNumberV3Type;
      } & {
        type?: 'Number' | 'Decimal';
        options?: FieldOptionsNumberV3Type;
      } & {
        type?: 'JSON';
      } & {
        type?: 'Currency';
        /** Currency settings for this column. `currency_locale` defaults to `en-US` and `currency_code` defaults to `USD` */
        options?: FieldOptionsCurrencyV3Type;
      } & {
        type?: 'Percent';
        options?: FieldOptionsPercentV3Type;
      } & {
        type?: 'Duration';
        options?: FieldOptionsDurationV3Type;
      } & {
        type?: 'Date' | 'DateTime' | 'Time';
        options?: FieldOptionsDateTimeV3Type;
      } & {
        type?: 'SingleSelect' | 'MultiSelect';
        options?: FieldOptionsSelectV3Type;
      } & {
        type?: 'Checkbox';
        options?: FieldOptionsCheckboxV3Type;
      } & {
        type?: 'Rating';
        options?: FieldOptionsRatingV3Type;
      } & {
        type?: 'Barcode';
        options?: FieldOptionsBarcodeV3Type;
      } & {
        type?: 'Formula';
        options?: FieldOptionsFormulaV3Type;
      } & {
        type?: 'User';
        options?: FieldOptionsUserV3Type;
      } & {
        type?: 'Lookup';
        options?: FieldOptionsLookupV3Type;
      } & {
        type?: 'Links';
        /** Creates a relation between two tables, stored with field type `Links`. `LinkToAnotherRecord` accepts the same options and creates the same kind of relation; for `relation_type: oo` the choice decides the underlying implementation (`Links` the foreign-key form, `LinkToAnotherRecord` the junction-table form). Neither type is deprecated. */
        options?: FieldOptionsLinksV3Type;
      } & {
        type?: 'LinkToAnotherRecord';
        /** Creates a relation between two tables, stored with field type `LinkToAnotherRecord`. `Links` accepts the same options and creates the same kind of relation; for `relation_type: oo` the choice decides the underlying implementation (`Links` the foreign-key form, `LinkToAnotherRecord` the junction-table form). Neither type is deprecated. */
        options?: FieldOptionsLinkToAnotherRecordV3Type;
      } & {
        type?: 'Rollup';
        /** Plain rollups take no `display_type`. Numeric formatting is `precision` and `separator`; currency and percent come from the rolled-up field (a Currency or Percent field, or the `display_type` of a Formula or Lookup it reads). A formula rollup (`rollup_function` `formula`) can instead set `display_type` and `display_column_meta` to render its result as another field type. */
        options?: FieldOptionsRollupV3Type;
      } & {
        type?: 'Button';
        options?: FieldOptionsButtonV3Type;
      } & {
        type?: 'Attachment';
        options?: FieldOptionsAttachmentV3Type;
      } & {
        type?: 'QrCode';
        options?: FieldOptionsQrCodeV3Type;
      } & {
        type?: 'CreatedTime' | 'LastModifiedTime';
        options?: FieldOptionsDateTimeV3Type;
      } & {
        type?: 'CreatedBy';
        options?: FieldOptionsCreatedByV3Type;
      } & {
        type?: 'LastModifiedBy';
        options?: FieldOptionsLastModifiedByV3Type;
      } & {
        type?: 'Geometry' | 'GeoData' | 'Year' | 'AutoNumber';
      })
  );

/**
 * Remove choices (options) from a SingleSelect/MultiSelect field by title. Titles not present on the field are ignored (idempotent).
 */
export interface FieldOptionsDeleteReqV3Type {
  choices: FieldOptionDeleteItemV3Type[];
}

/**
 * Add choices (options) to a SingleSelect/MultiSelect field. Titles that already exist on the field are skipped (idempotent).
 */
export interface FieldOptionsAddReqV3Type {
  choices: FieldOptionAddItemV3Type[];
}

export interface FieldOptionDeleteItemV3Type {
  /** Title of the choice to remove. Must match an existing choice title exactly. */
  title: string;
}

export interface FieldOptionAddItemV3Type {
  /** Choice title. */
  title: string;
  /**
   * Tile color for the choice as a hex code (e.g. `#36BFFF`). Defaults to a palette color when omitted.
   * @pattern ^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$
   */
  color?: string;
}

export type FilterCreateUpdateV3Type = FilterV3Type | FilterGroupV3Type;

export type FieldV3Type = FieldBaseV3Type &
  (
    | {
        type?: 'SingleLineText';
      }
    | {
        type?: 'LongText';
        options?: FieldOptionsLongTextV3Type;
      }
    | {
        type?: 'PhoneNumber' | 'URL' | 'Email';
        options?: FieldOptionsPhoneNumberV3Type;
      }
    | {
        type?: 'Number' | 'Decimal';
        options?: FieldOptionsNumberV3Type;
      }
    | {
        type?: 'JSON';
      }
    | {
        type?: 'Currency';
        /** Currency settings for this column. `currency_locale` defaults to `en-US` and `currency_code` defaults to `USD` */
        options?: FieldOptionsCurrencyV3Type;
      }
    | {
        type?: 'Percent';
        options?: FieldOptionsPercentV3Type;
      }
    | {
        type?: 'Duration';
        options?: FieldOptionsDurationV3Type;
      }
    | {
        type?: 'Date' | 'DateTime' | 'Time';
        options?: FieldOptionsDateTimeV3Type;
      }
    | {
        type?: 'SingleSelect' | 'MultiSelect';
        options?: FieldOptionsSelectV3Type;
      }
    | {
        type?: 'Rating';
        options?: FieldOptionsRatingV3Type;
      }
    | {
        type?: 'Checkbox';
        options?: FieldOptionsCheckboxV3Type;
      }
    | {
        type?: 'Barcode';
        options?: FieldOptionsBarcodeV3Type;
      }
    | {
        type?: 'Formula';
        options?: FieldOptionsFormulaV3Type;
      }
    | {
        type?: 'User';
        options?: FieldOptionsUserV3Type;
      }
    | {
        type?: 'Lookup';
        options?: FieldOptionsLookupV3Type;
      }
    | {
        type?: 'Links';
        /** Creates a relation between two tables, stored with field type `Links`. `LinkToAnotherRecord` accepts the same options and creates the same kind of relation; for `relation_type: oo` the choice decides the underlying implementation (`Links` the foreign-key form, `LinkToAnotherRecord` the junction-table form). Neither type is deprecated. */
        options?: FieldOptionsLinksV3Type;
      }
    | {
        type?: 'LinkToAnotherRecord';
        /** Creates a relation between two tables, stored with field type `LinkToAnotherRecord`. `Links` accepts the same options and creates the same kind of relation; for `relation_type: oo` the choice decides the underlying implementation (`Links` the foreign-key form, `LinkToAnotherRecord` the junction-table form). Neither type is deprecated. */
        options?: FieldOptionsLinkToAnotherRecordV3Type;
      }
    | {
        type?: 'Rollup';
        /** Plain rollups take no `display_type`. Numeric formatting is `precision` and `separator`; currency and percent come from the rolled-up field (a Currency or Percent field, or the `display_type` of a Formula or Lookup it reads). A formula rollup (`rollup_function` `formula`) can instead set `display_type` and `display_column_meta` to render its result as another field type. */
        options?: FieldOptionsRollupV3Type;
      }
    | {
        type?: 'Button';
        options?: FieldOptionsButtonV3Type;
      }
    | {
        type?: 'Attachment';
        options?: FieldOptionsAttachmentV3Type;
      }
    | {
        type?: 'QrCode';
        options?: FieldOptionsQrCodeV3Type;
      }
    | {
        type?: 'CreatedTime' | 'LastModifiedTime';
        options?: FieldOptionsDateTimeV3Type;
      }
    | {
        type?: 'CreatedBy';
        options?: FieldOptionsCreatedByV3Type;
      }
    | {
        type?: 'LastModifiedBy';
        options?: FieldOptionsLastModifiedByV3Type;
      }
    | {
        type?: 'Geometry' | 'GeoData' | 'Year' | 'AutoNumber';
      }
  );

/**
 * Creates a relation between two tables, stored with field type `LinkToAnotherRecord`. `Links` accepts the same options and creates the same kind of relation; for `relation_type: oo` the choice decides the underlying implementation (`Links` the foreign-key form, `LinkToAnotherRecord` the junction-table form). Neither type is deprecated.
 */
export interface FieldOptionsLinkToAnotherRecordV3Type {
  /**
   * Type of relationship: `om` one-to-many, `mo` many-to-one, `mm` many-to-many, `oo` one-to-one, `hm` has-many, `bt` belongs-to.
   *
   * Normalised on create: when the link is backed by a junction table `hm` is stored as `om` and `bt` as `mo`, and `oo` is always stored as a `LinkToAnotherRecord` field, so a read may report a different field type than the one requested.
   */
  relation_type: 'om' | 'mo' | 'mm' | 'oo' | 'hm' | 'bt';
  /** Identifier of the linked table. */
  related_table_id: string;
  /** Identifier of the base the linked table belongs to, for a link to a table in another base of the same workspace. Omit it for a link within this base. Read back only on a cross-base link. */
  related_base_id?: string;
  /** Apply the link's configured filters when resolving linked records. */
  enable_conditions?: boolean;
}

/**
 * Creates a relation between two tables, stored with field type `Links`. `LinkToAnotherRecord` accepts the same options and creates the same kind of relation; for `relation_type: oo` the choice decides the underlying implementation (`Links` the foreign-key form, `LinkToAnotherRecord` the junction-table form). Neither type is deprecated.
 */
export interface FieldOptionsLinksV3Type {
  /**
   * Type of relationship: `om` one-to-many, `mo` many-to-one, `mm` many-to-many, `oo` one-to-one, `hm` has-many, `bt` belongs-to.
   *
   * Normalised on create: when the link is backed by a junction table `hm` is stored as `om` and `bt` as `mo`, and `oo` is always stored as a `LinkToAnotherRecord` field, so a read may report a different field type than the one requested.
   */
  relation_type: 'om' | 'mo' | 'mm' | 'oo' | 'hm' | 'bt';
  /** Identifier of the linked table. */
  related_table_id: string;
  /** Identifier of the base the linked table belongs to, for a link to a table in another base of the same workspace. Omit it for a link within this base. Read back only on a cross-base link. */
  related_base_id?: string;
  /** Apply the link's configured filters when resolving linked records. */
  enable_conditions?: boolean;
}

export type FieldOptionsButtonV3Type =
  | {
      /** Button type: formula */
      type: 'formula';
      /** Formula to execute */
      formula: string;
      /** Label of the button */
      label?: string;
      /** Icon of the button */
      icon?: string;
      /** Color of the button */
      color?:
        | 'brand'
        | 'red'
        | 'green'
        | 'maroon'
        | 'blue'
        | 'orange'
        | 'pink'
        | 'purple'
        | 'yellow'
        | 'gray';
      /** Theme of the button */
      theme?: 'solid' | 'light' | 'text';
    }
  | {
      /** Button type: webhook */
      type: 'webhook';
      /** ID of the webhook to trigger */
      webhook_id: string;
      /**
       * Deprecated alias of `webhook_id`, accepted on write and normalised to it. Responses always use `webhook_id`.
       * @deprecated
       */
      button_hook_id?: string;
      /** Label of the button */
      label?: string;
      /** Icon of the button */
      icon?: string;
      /** Color of the button */
      color?:
        | 'brand'
        | 'red'
        | 'green'
        | 'maroon'
        | 'blue'
        | 'orange'
        | 'pink'
        | 'purple'
        | 'yellow'
        | 'gray';
      /** Theme of the button */
      theme?: 'solid' | 'light' | 'text';
    }
  | {
      /** Button type: AI */
      type: 'ai';
      /** AI prompt to execute */
      prompt: string;
      /** Integration ID for AI service */
      integration_id: string;
      /** Theme of the button */
      theme?: 'solid' | 'light' | 'text';
      /** IDs of columns where AI output should be stored */
      output_column_ids?: string;
      /** Label of the button */
      label?: string;
      /** Icon of the button */
      icon?: string;
      /** Color of the button */
      color?:
        | 'brand'
        | 'red'
        | 'green'
        | 'maroon'
        | 'blue'
        | 'orange'
        | 'pink'
        | 'purple'
        | 'yellow'
        | 'gray';
    }
  | {
      /** Button type: script */
      type: 'script';
      /** ID of the script to trigger */
      script_id: string;
      /** Label of the button */
      label?: string;
      /** Icon of the button */
      icon?: string;
      /** Color of the button */
      color?:
        | 'brand'
        | 'red'
        | 'green'
        | 'maroon'
        | 'blue'
        | 'orange'
        | 'pink'
        | 'purple'
        | 'yellow'
        | 'gray';
      /** Theme of the button */
      theme?: 'solid' | 'light' | 'text';
    }
  | {
      /** Button type: url */
      type: 'url';
      /** Formula that produces the URL to open */
      formula: string;
      /** Label of the button */
      label?: string;
      /** Icon of the button */
      icon?: string;
      /** Color of the button */
      color?:
        | 'brand'
        | 'red'
        | 'green'
        | 'maroon'
        | 'blue'
        | 'orange'
        | 'pink'
        | 'purple'
        | 'yellow'
        | 'gray';
      /** Theme of the button */
      theme?: 'solid' | 'light' | 'text';
    };

/**
 * Plain rollups take no `display_type`. Numeric formatting is `precision` and `separator`; currency and percent come from the rolled-up field (a Currency or Percent field, or the `display_type` of a Formula or Lookup it reads). A formula rollup (`rollup_function` `formula`) can instead set `display_type` and `display_column_meta` to render its result as another field type.
 */
export interface FieldOptionsRollupV3Type {
  /** Linked field ID. */
  related_field_id: string;
  /** Rollup field ID in the linked table. */
  related_table_rollup_field_id: string;
  /** Rollup function. The accepted set depends on the target field's type — date-like targets take only `count`, `countAll`, `min`, `max` and `countDistinct`, numeric targets additionally take `sum`, `avg`, `sumDistinct` and `avgDistinct`. A function outside the target's set is rejected with `400`. `count` counts linked records whose target value is not empty; `countAll` counts every linked record. With no linked records (or only empty values), `sum` and the count functions return `0`, while `avg`, `min` and `max` return `null`. `formula` aggregates with `formula` instead, for any target type. */
  rollup_function:
    | 'count'
    | 'countAll'
    | 'min'
    | 'max'
    | 'avg'
    | 'sum'
    | 'countDistinct'
    | 'sumDistinct'
    | 'avgDistinct'
    | 'formula';
  /** Required when `rollup_function` is `formula`: an expression over `values`, the linked records' values of the rollup field — e.g. `ROUND(SUM(values) * 1.1, 2)` or `ARRAYJOIN(ARRAYUNIQUE(values), "; ")`. Aggregates: SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, COUNTALL, AND, OR, XOR, CONCATENATE, ARRAYJOIN; set modifiers: ARRAYUNIQUE, ARRAYCOMPACT, ARRAYSLICE, ARRAYFLATTEN. */
  formula?: string;
  /** Error message recorded by the server when a field this one depends on is deleted. Server-maintained and never returned by v3 reads. */
  error?: string;
  /**
   * Number of decimal places for numeric rollups. Defaults to 0; a formula rollup defaults to the digits of an outer ROUND, else 0 for a whole-number result and 2 otherwise. Display-only: the API returns the unrounded value.
   * @min 0
   * @max 8
   */
  precision?: number;
  /** Formula rollups only: field type the result is rendered as (e.g. `Currency`, `Percent`, `Date`). Null renders the raw result. */
  display_type?: string | null;
  /** Formula rollups only: field options applied to the rendered result, shaped like the `display_type` field's own options. */
  display_column_meta?: object;
  /** Apply the linked field's filters when computing the rollup. */
  enable_conditions?: boolean;
  /** Thousand/decimal separator style for numeric rollups. `locale` uses the runtime locale, `none_period` / `none_comma` disable thousand grouping. */
  separator?:
    | 'locale'
    | 'none_period'
    | 'none_comma'
    | 'comma_period'
    | 'period_comma'
    | 'space_period'
    | 'space_comma';
}

export interface FieldOptionsLookupV3Type {
  /** Linked field ID. Can be of type Links or LinkToAnotherRecord */
  related_field_id: string;
  /** Lookup field ID in the linked table. */
  related_table_lookup_field_id: string;
  /** Error message recorded by the server when a field this one depends on is deleted. Server-maintained and never returned by v3 reads. */
  error?: string;
  /** Apply the linked field's filters when resolving the lookup. */
  enable_conditions?: boolean;
  /**
   * Show only the first N linked records in this lookup (N = this number); `lookup_limit_type: 'last'` shows the last N instead. `null` or `0` removes the limit. PostgreSQL bases only (other databases reject it with a 400), and requires a plan with lookup sort and limit (otherwise the write is rejected naming that plan feature).
   * @min 0
   */
  lookup_limit?: number | null;
  /** Which end of the linked records `lookup_limit` keeps. Defaults to `first`. Only meaningful with `lookup_limit`. */
  lookup_limit_type?: 'first' | 'last';
  /** Resolve lookups of lookups recursively. */
  use_recursive_evaluation?: boolean;
  /** Field type the looked-up value is rendered as. Null renders the raw value. */
  display_type?: string | null;
  /** Options for the `display_type` field, nested as `{meta: {...}, custom: {}}`, e.g. `{meta: {currency_code: 'USD'}, custom: {}}`. Flat options are nested on write. */
  display_column_meta?: object;
}

export interface FieldOptionsUserV3Type {
  /** Allow selecting multiple users. */
  allow_multiple_users?: boolean;
  /** Notify the user when they are assigned to a record. */
  notify?: boolean;
}

export interface FieldOptionsLastModifiedByV3Type {
  /** Allow selecting multiple users. */
  allow_multiple_users?: boolean;
  /** Notify the user when they are assigned to a record. */
  notify?: boolean;
}

export interface FieldOptionsCreatedByV3Type {
  /** Allow selecting multiple users. */
  allow_multiple_users?: boolean;
  /** Notify the user when they are assigned to a record. */
  notify?: boolean;
}

export interface FieldOptionsAttachmentV3Type {
  /**
   * Maximum number of files per cell. Cannot raise the cap above the workspace plan's per-cell attachment limit (10 on the free plan), which still applies.
   * @min 1
   */
  max_number_of_attachments?: number;
  /**
   * Maximum size per file, in megabytes.
   * @min 1
   */
  max_attachment_size?: number;
  /** Allowed MIME types. `*` allows everything. */
  supported_attachment_mime_types?: string[];
}

export interface FieldOptionsFormulaV3Type {
  /** Formula expression. Numeric results are returned as raw floating-point values (e.g. `468.90000000000003`), not rounded; wrap the expression in `ROUND()` for a fixed number of decimals. */
  formula?: string;
  /** Field type the formula result is rendered as. Null renders the raw result. */
  display_type?: string | null;
  /** Options for the `display_type` field, nested as `{meta: {...}, custom: {}}`, e.g. `{meta: {currency_code: 'USD'}, custom: {}}`. Flat options are nested on write. */
  display_column_meta?: object;
}

export interface FieldOptionsQrCodeV3Type {
  /** Field ID that contains the value. */
  qrcode_value_field_id?: string;
}

export interface FieldOptionsBarcodeV3Type {
  /** Barcode format (e.g., CODE128). */
  barcode_format?: string;
  /** Field ID that contains the value. */
  barcode_value_field_id?: string;
}

export interface FieldOptionsCheckboxV3Type {
  /**
   * Icon to display checkbox on the UI. Supported options are listed below
   * - `square`
   * - `circle-check`
   * - `circle-filled`
   * - `star`
   * - `heart`
   * - `thumbs-up`
   * - `flag`
   */
  icon?:
    | 'square'
    | 'circle-check'
    | 'circle-filled'
    | 'star'
    | 'heart'
    | 'thumbs-up'
    | 'flag';
  /**
   * Specifies icon color using a hexadecimal color code (e.g., `#36BFFF`). 3-, 6- and 8-digit (with alpha) forms are accepted.
   * @pattern ^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$
   */
  color?: string;
}

export interface FieldOptionsRatingV3Type {
  /**
   * Icon to display rating on the UI. Supported options are listed below
   * - `star`
   * - `heart`
   * - `circle-filled`
   * - `thumbs-up`
   * - `flag`
   */
  icon?: 'star' | 'heart' | 'circle-filled' | 'thumbs-up' | 'flag';
  /**
   * Maximum value for the rating. Allowed range: 1-10.
   * @min 1
   * @max 10
   */
  max_value?: number;
  /**
   * Specifies icon color using a hexadecimal color code (e.g., `#36BFFF`). 3-, 6- and 8-digit (with alpha) forms are accepted.
   * @pattern ^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$
   */
  color?: string;
}

export interface FieldOptionsSelectV3Type {
  choices?: {
    /** Stable identifier for the choice. Returned on reads; pass it back unchanged on update so the choice and the records referencing it are preserved. */
    id?: string;
    /** Choice title. */
    title: string;
    /**
     * Specifies the tile color for the choice using a hexadecimal color code (e.g., `#36BFFF`).
     * @pattern ^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$
     */
    color?: string;
  }[];
}

export interface FieldOptionsTimeV3Type {
  /** Use 12-hour time format. */
  '12hr_format'?: boolean;
}

export interface FieldOptionsDateV3Type {
  /**
   * Date format. Supported options are listed below
   * - `YYYY/MM/DD`
   * - `YYYY-MM-DD`
   * - `YYYY MM DD`
   * - `DD/MM/YYYY`
   * - `DD-MM-YYYY`
   * - `DD MM YYYY`
   * - `MM/DD/YYYY`
   * - `MM-DD-YYYY`
   * - `MM DD YYYY`
   * - `YYYY-MM`
   * - `YYYY MM`
   * - `dddd YYYY-MM-DD`
   * - `ddd YYYY-MM-DD`
   * - `dddd DD/MM/YYYY`
   * - `ddd DD/MM/YYYY`
   * - `dddd MM/DD/YYYY`
   * - `ddd MM/DD/YYYY`
   */
  date_format?: string;
}

export interface FieldOptionsDateTimeV3Type {
  /**
   * Date format. Supported options are listed below
   * - `YYYY/MM/DD`
   * - `YYYY-MM-DD`
   * - `YYYY MM DD`
   * - `DD/MM/YYYY`
   * - `DD-MM-YYYY`
   * - `DD MM YYYY`
   * - `MM/DD/YYYY`
   * - `MM-DD-YYYY`
   * - `MM DD YYYY`
   * - `YYYY-MM`
   * - `YYYY MM`
   * - `dddd YYYY-MM-DD`
   * - `ddd YYYY-MM-DD`
   * - `dddd DD/MM/YYYY`
   * - `ddd DD/MM/YYYY`
   * - `dddd MM/DD/YYYY`
   * - `ddd MM/DD/YYYY`
   */
  date_format?: string;
  /**
   * Time format. Supported options are listed below
   * - `HH:mm`
   * - `HH:mm:ss`
   * - `HH:mm:ss.SSS`
   */
  time_format?: string;
  /** Use 12-hour time format. */
  '12hr_format'?: boolean;
  /** Display timezone. */
  display_timezone?: boolean;
  /** Timezone. Refer to https://en.wikipedia.org/wiki/List_of_tz_database_time_zones */
  timezone?: string;
  /** Use same timezone for all records. */
  use_same_timezone_for_all?: boolean;
}

export interface FieldOptionsDurationV3Type {
  /**
   * Duration format.
   *
   * - `h:mm`
   * - `h:mm:ss`
   * - `h:mm:ss.s`
   * - `h:mm:ss.ss`
   * - `h:mm:ss.sss`
   * - `d h`
   * - `d h:mm`
   * - `d h:mm:ss`
   * - `d h m`
   * - `d h m s`
   * `h:mm:ss.S`, `h:mm:ss.SS` and `h:mm:ss.SSS` are accepted as aliases of the lowercase forms, which earlier revisions of this document named instead.
   */
  duration_format?:
    | 'h:mm'
    | 'h:mm:ss'
    | 'h:mm:ss.s'
    | 'h:mm:ss.ss'
    | 'h:mm:ss.sss'
    | 'd h'
    | 'd h:mm'
    | 'd h:mm:ss'
    | 'd h m'
    | 'd h m s'
    | 'h:mm:ss.S'
    | 'h:mm:ss.SS'
    | 'h:mm:ss.SSS';
}

export interface FieldOptionsPercentV3Type {
  /** Display as a progress bar. */
  show_as_progress?: boolean;
  /**
   * Progress bar shape. Only applies when `show_as_progress` is enabled.
   * - `bar` (default)
   * - `circle`
   */
  shape?: 'bar' | 'circle';
  /**
   * Number of decimal places. Defaults to 2.
   * @min 0
   * @max 8
   */
  precision?: number;
  /**
   * Progress bar fill colour as a hex code (e.g. `#36BFFF`), used when no `progress_color_conditions` rule matches. Only applies when `show_as_progress` is enabled.
   * @pattern ^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$
   */
  progress_color?: string;
  /** Ordered colour rules for the progress bar. The first rule whose conditions match sets the colour; otherwise `progress_color` is used. Only applies when `show_as_progress` is enabled. */
  progress_color_conditions?: {
    id?: string;
    /**
     * Hex colour applied when the rule matches.
     * @pattern ^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$
     */
    color: string;
    /** How the rule's conditions combine. Defaults to `and`. */
    logical_op?: 'and' | 'or';
    conditions: {
      id?: string;
      comparison_op: 'eq' | 'neq' | 'lt' | 'gt' | 'lte' | 'gte';
      /** Compared with the stored value in percent units (50 means 50%). */
      value: number | null;
    }[];
  }[];
}

/**
 * Currency settings for this column. `currency_locale` defaults to `en-US` and `currency_code` defaults to `USD`
 */
export interface FieldOptionsCurrencyV3Type {
  /** Large number abbreviation for display (1.2K, 3.4M). `auto` picks the unit by magnitude; `none` shows the full number. Defaults to `none`. */
  abbreviate?:
    | 'none'
    | 'auto'
    | 'thousand'
    | 'million'
    | 'billion'
    | 'trillion';
  /** Locale for currency formatting. Refer https://simplelocalize.io/data/locales/ */
  currency_locale?: string;
  /**
   * Number of decimal places. Defaults to 2.
   * @min 0
   * @max 8
   */
  precision?: number;
  /** Currency code (ISO 4217). Refer https://simplelocalize.io/data/locales/. Withdrawn codes such as BYR or GHC are still accepted so existing columns keep validating. */
  currency_code?:
    | 'AED'
    | 'AFN'
    | 'ALL'
    | 'AMD'
    | 'ANG'
    | 'AOA'
    | 'ARS'
    | 'AUD'
    | 'AWG'
    | 'AZN'
    | 'BAM'
    | 'BBD'
    | 'BDT'
    | 'BGN'
    | 'BHD'
    | 'BIF'
    | 'BMD'
    | 'BND'
    | 'BOB'
    | 'BOV'
    | 'BRL'
    | 'BSD'
    | 'BTN'
    | 'BWP'
    | 'BYN'
    | 'BYR'
    | 'BZD'
    | 'CAD'
    | 'CDF'
    | 'CHE'
    | 'CHF'
    | 'CHW'
    | 'CLF'
    | 'CLP'
    | 'CNY'
    | 'COP'
    | 'COU'
    | 'CRC'
    | 'CUC'
    | 'CUP'
    | 'CVE'
    | 'CYP'
    | 'CZK'
    | 'DJF'
    | 'DKK'
    | 'DOP'
    | 'DZD'
    | 'EEK'
    | 'EGP'
    | 'ERN'
    | 'ETB'
    | 'EUR'
    | 'FJD'
    | 'FKP'
    | 'GBP'
    | 'GEL'
    | 'GHC'
    | 'GHS'
    | 'GIP'
    | 'GMD'
    | 'GNF'
    | 'GTQ'
    | 'GYD'
    | 'HKD'
    | 'HNL'
    | 'HRK'
    | 'HTG'
    | 'HUF'
    | 'IDR'
    | 'ILS'
    | 'INR'
    | 'IQD'
    | 'IRR'
    | 'ISK'
    | 'JMD'
    | 'JOD'
    | 'JPY'
    | 'KES'
    | 'KGS'
    | 'KHR'
    | 'KMF'
    | 'KPW'
    | 'KRW'
    | 'KWD'
    | 'KYD'
    | 'KZT'
    | 'LAK'
    | 'LBP'
    | 'LKR'
    | 'LRD'
    | 'LSL'
    | 'LTL'
    | 'LVL'
    | 'LYD'
    | 'MAD'
    | 'MDL'
    | 'MGA'
    | 'MKD'
    | 'MMK'
    | 'MNT'
    | 'MOP'
    | 'MRO'
    | 'MRU'
    | 'MTL'
    | 'MUR'
    | 'MVR'
    | 'MWK'
    | 'MXN'
    | 'MXV'
    | 'MYR'
    | 'MZN'
    | 'NAD'
    | 'NGN'
    | 'NIO'
    | 'NOK'
    | 'NPR'
    | 'NZD'
    | 'OMR'
    | 'PAB'
    | 'PEN'
    | 'PGK'
    | 'PHP'
    | 'PKR'
    | 'PLN'
    | 'PYG'
    | 'QAR'
    | 'ROL'
    | 'RON'
    | 'RSD'
    | 'RUB'
    | 'RWF'
    | 'SAR'
    | 'SBD'
    | 'SCR'
    | 'SDD'
    | 'SDG'
    | 'SEK'
    | 'SGD'
    | 'SHP'
    | 'SIT'
    | 'SKK'
    | 'SLE'
    | 'SLL'
    | 'SOS'
    | 'SRD'
    | 'SSP'
    | 'STD'
    | 'STN'
    | 'SVC'
    | 'SYP'
    | 'SZL'
    | 'THB'
    | 'TJS'
    | 'TMM'
    | 'TMT'
    | 'TND'
    | 'TOP'
    | 'TRY'
    | 'TTD'
    | 'TWD'
    | 'TZS'
    | 'UAH'
    | 'UGX'
    | 'USD'
    | 'USN'
    | 'USS'
    | 'UYI'
    | 'UYU'
    | 'UYW'
    | 'UZS'
    | 'VEB'
    | 'VED'
    | 'VES'
    | 'VND'
    | 'VUV'
    | 'WST'
    | 'XAF'
    | 'XAG'
    | 'XAU'
    | 'XBA'
    | 'XBB'
    | 'XBC'
    | 'XBD'
    | 'XCD'
    | 'XDR'
    | 'XFO'
    | 'XFU'
    | 'XOF'
    | 'XPD'
    | 'XPF'
    | 'XPT'
    | 'XSU'
    | 'XTS'
    | 'XUA'
    | 'XXX'
    | 'YER'
    | 'ZAR'
    | 'ZMK'
    | 'ZMW'
    | 'ZWD'
    | 'ZWG'
    | 'ZWL';
}

export interface FieldOptionsDecimalV3Type {
  /** Large number abbreviation for display (1.2K, 3.4M). `auto` picks the unit by magnitude; `none` shows the full number. Defaults to `none`. */
  abbreviate?:
    | 'none'
    | 'auto'
    | 'thousand'
    | 'million'
    | 'billion'
    | 'trillion';
  /**
   * Decimal field precision. Defaults to 0
   * @min 0
   * @max 8
   */
  precision?: number;
  /** Thousand/decimal separator style. `locale` uses the runtime locale, `none_period` / `none_comma` disable thousand grouping. */
  separator?:
    | 'locale'
    | 'none_period'
    | 'none_comma'
    | 'comma_period'
    | 'period_comma'
    | 'space_period'
    | 'space_comma';
}

export interface FieldOptionsNumberV3Type {
  /** Large number abbreviation for display (1.2K, 3.4M). `auto` picks the unit by magnitude; `none` shows the full number. Defaults to `none`. */
  abbreviate?:
    | 'none'
    | 'auto'
    | 'thousand'
    | 'million'
    | 'billion'
    | 'trillion';
  /** Thousand/decimal separator style. `locale` uses the runtime locale, `none_period` / `none_comma` disable thousand grouping. */
  separator?:
    | 'locale'
    | 'none_period'
    | 'none_comma'
    | 'comma_period'
    | 'period_comma'
    | 'space_period'
    | 'space_comma';
}

export interface FieldOptionsEmailV3Type {
  /** Enable validation for Email. */
  validate?: boolean;
}

export interface FieldOptionsURLV3Type {
  /** Enable validation for URL. */
  validate?: boolean;
}

export interface FieldOptionsPhoneNumberV3Type {
  /** Enable validation for phone numbers. */
  validate?: boolean;
}

export interface FieldOptionsLongTextV3Type {
  /** Enable rich text formatting. */
  rich_text?: boolean;
  /** Enable text generation for this field using NocoAI. */
  generate_text_using_ai?: boolean;
  /** Enable smart text mode. */
  smart_mode?: boolean;
}

export type TableFieldBaseCreateV3Type = FieldBaseV3Type & {
  /** Field data type. */
  type?:
    | 'SingleLineText'
    | 'LongText'
    | 'PhoneNumber'
    | 'URL'
    | 'Email'
    | 'Number'
    | 'Decimal'
    | 'Currency'
    | 'Percent'
    | 'Duration'
    | 'Date'
    | 'DateTime'
    | 'Time'
    | 'SingleSelect'
    | 'MultiSelect'
    | 'Rating'
    | 'Checkbox'
    | 'Attachment'
    | 'Geometry'
    | 'GeoData'
    | 'Links'
    | 'LinkToAnotherRecord'
    | 'Button'
    | 'Formula'
    | 'Year'
    | 'CreatedTime'
    | 'LastModifiedTime'
    | 'CreatedBy'
    | 'LastModifiedBy'
    | 'User'
    | 'JSON'
    | 'AutoNumber';
};

export type FieldBaseCreateV3Type = FieldBaseV3Type;

export interface FieldBaseV3Type {
  /** Unique identifier for the field. */
  id?: string;
  /** Title of the field. */
  title?: string;
  /** Field data type. Read responses additionally return `ID` for a table's auto-generated primary-key field; `ID` cannot be used when creating or updating a field. */
  type?:
    | 'SingleLineText'
    | 'LongText'
    | 'PhoneNumber'
    | 'URL'
    | 'Email'
    | 'Number'
    | 'Decimal'
    | 'Currency'
    | 'Percent'
    | 'Duration'
    | 'Date'
    | 'DateTime'
    | 'Time'
    | 'SingleSelect'
    | 'MultiSelect'
    | 'Rating'
    | 'Checkbox'
    | 'Attachment'
    | 'Geometry'
    | 'GeoData'
    | 'Links'
    | 'Lookup'
    | 'Rollup'
    | 'Button'
    | 'Formula'
    | 'Barcode'
    | 'Year'
    | 'QrCode'
    | 'CreatedTime'
    | 'LastModifiedTime'
    | 'CreatedBy'
    | 'LastModifiedBy'
    | 'LinkToAnotherRecord'
    | 'User'
    | 'JSON'
    | 'AutoNumber';
  /** Description of the field. */
  description?: string | null;
  /** Default value for the field. Applicable for SingleLineText, LongText, PhoneNumber, URL, Email, Number, Decimal, Currency, Percent, Duration, Date, DateTime, Time, SingleSelect, MultiSelect, Rating, Checkbox, User and JSON fields. A MultiSelect default holding several choices is given as a single comma-separated string of choice titles. */
  default_value?: string | boolean | number;
  /** Enable unique constraint for the field. When enabled, the field will only accept unique values (no duplicates allowed). Note: Unique constraint is only supported for NC-DB (not external databases) and is mutually exclusive with default values. Supported field types: SingleLineText, PhoneNumber, URL, Email, Number, Decimal, Currency, Percent, Date, DateTime and Time */
  unique?: boolean;
}

export type ViewV3Type = {
  /** Unique identifier for the view. */
  id: string;
  /** Id of table associated with the view. */
  table_id?: string;
} & ViewBaseV3Type & {
    /** User ID of the creator. */
    created_by?: string;
    /** User ID of the owner. */
    owned_by?: string;
    /**
     * Timestamp of creation.
     * @format date-time
     */
    created_at?: string;
    /**
     * Timestamp of last update.
     * @format date-time
     */
    updated_at?: string;
  } & (
    | {
        type?: 'grid';
        options?: ViewOptionsGridV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateResponseV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourResponseV3Type;
      }
    | {
        type?: 'gallery';
        options?: ViewOptionsGalleryV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateResponseV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourResponseV3Type;
      }
    | {
        type?: 'kanban';
        options: ViewOptionsKanbanV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateResponseV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourResponseV3Type;
      }
    | {
        type?: 'calendar';
        options: ViewOptionsCalendarV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateResponseV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourResponseV3Type;
      }
    | {
        type?: 'timeline';
        /** Timeline view configuration. A timeline may have multiple date ranges (e.g. "planned" vs "actual"); each range has a required start field and an optional end field. */
        options: ViewOptionsTimelineV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateResponseV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourResponseV3Type;
      }
    | {
        type?: 'gantt';
        /** Gantt view configuration. Bundles the per-view DateDependency rule with presentation settings stored on the view's meta JSON. */
        options?: ViewOptionsGanttV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateResponseV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourResponseV3Type;
      }
    | {
        type?: 'map';
        options?: ViewOptionsMapV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateResponseV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourResponseV3Type;
      }
    | {
        type?: 'list';
        /** List view configuration. Records are organised into a hierarchy of levels; each level is a table linked to its parent through a link field. */
        options?: ViewOptionsListV3Type;
      }
  );

/**
 * The type-specific half of the body. `anyOf`, not `oneOf`: PATCH is partial, so a body that omits `type` constrains none of these branches.
 */
export type ViewUpdateV3Type = ViewBaseInUpdateV3Type &
  (
    | {
        type?: any;
        options?: ViewOptionsGridV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: any;
        options?: ViewOptionsGalleryV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: any;
        options?: ViewOptionsKanbanV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: any;
        options?: ViewOptionsCalendarV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: any;
        /** Timeline view configuration. A timeline may have multiple date ranges (e.g. "planned" vs "actual"); each range has a required start field and an optional end field. */
        options?: ViewOptionsTimelineV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: any;
        /** Gantt view configuration. Bundles the per-view DateDependency rule with presentation settings stored on the view's meta JSON. */
        options?: ViewOptionsGanttV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: any;
        options?: ViewOptionsMapV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: any;
        options?: ViewOptionsFormV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
      }
    | {
        type?: any;
        /** List view configuration. Records are organised into a hierarchy of levels; each level is a table linked to its parent through a link field. */
        options?: ViewOptionsListV3Type;
      }
    | ({
        type?: any;
        options?: ViewOptionsGridV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      } & {
        type?: any;
        options?: ViewOptionsGalleryV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      } & {
        type?: any;
        options?: ViewOptionsKanbanV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      } & {
        type?: any;
        options?: ViewOptionsCalendarV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      } & {
        type?: any;
        /** Timeline view configuration. A timeline may have multiple date ranges (e.g. "planned" vs "actual"); each range has a required start field and an optional end field. */
        options?: ViewOptionsTimelineV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      } & {
        type?: any;
        /** Gantt view configuration. Bundles the per-view DateDependency rule with presentation settings stored on the view's meta JSON. */
        options?: ViewOptionsGanttV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      } & {
        type?: any;
        options?: ViewOptionsMapV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      } & {
        type?: any;
        options?: ViewOptionsFormV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
      } & {
        type?: any;
        /** List view configuration. Records are organised into a hierarchy of levels; each level is a table linked to its parent through a link field. */
        options?: ViewOptionsListV3Type;
      })
  );

export type ViewCreateV3Type = ViewBaseV3Type &
  (
    | {
        type?: 'grid';
        options?: ViewOptionsGridV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: 'gallery';
        options?: ViewOptionsGalleryV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: 'kanban';
        options: ViewOptionsKanbanV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: 'calendar';
        options: ViewOptionsCalendarV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: 'timeline';
        /** Timeline view configuration on create — same shape as ViewOptionsTimeline but requires date_ranges. Update (PATCH) uses the base schema so partial updates are allowed. */
        options: ViewOptionsTimelineCreateV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: 'gantt';
        /** Gantt view configuration on create — same shape as ViewOptionsGantt but requires date_dependency. Update (PATCH) uses the base schema so partial updates are allowed. */
        options: ViewOptionsGanttCreateV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: 'map';
        options?: ViewOptionsMapV3Type;
        /** List of sorts to be applied to the view. */
        sorts?: SortCreateV3Type[];
        filters?: FilterCreateUpdateV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
        /** Row colour configuration for the view. */
        row_coloring?: ViewRowColourV3Type;
      }
    | {
        type?: 'form';
        options?: ViewOptionsFormV3Type;
        /**
         * List of fields to be displayed in the view.
         *
         * - If not specified, all fields are displayed by default.
         * - If an empty array is provided, only the display value field will be shown (form views hide it as well).
         * - On every view type except form the display value field is pinned visible, so its position in the list is not applied.
         * - In case of partial list, fields not included in the list will be excluded from the view.
         * - A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
         */
        fields?: ViewFieldsV3Type;
      }
    | {
        type?: 'list';
        /** List view configuration. Records are organised into a hierarchy of levels; each level is a table linked to its parent through a link field. */
        options?: ViewOptionsListV3Type;
      }
  );

export interface ViewOptionsFormV3Type {
  /** Heading for the form. */
  form_title?: string;
  /** Subheading for the form. */
  form_description?: string;
  /** Success message shown after form submission. */
  thank_you_message?: string;
  /** Seconds to wait before redirecting. */
  form_redirect_after_secs?: number;
  /** Whether to show another form after submission. */
  show_submit_another_button?: boolean;
  /** Whether to show a blank form after submission. */
  reset_form_after_submit?: boolean;
  /** Whether a shared form keeps unsubmitted answers in the visitor's browser across refreshes. Set false to reset fields to their defaults on refresh. */
  save_draft_to_browser?: boolean;
  /** Whether to hide the banner on the form. */
  form_hide_banner?: boolean;
  /** Whether to hide branding on the form. */
  form_hide_branding?: boolean;
  /** Banner image for the form. A bare URL string is accepted and normalized into an attachment object. */
  banner?: string | FormImageV3Type | null;
  /** Logo for the form. A bare URL string is accepted and normalized into an attachment object. */
  logo?: string | FormImageV3Type | null;
  /**
   * Background color for the form. 3-, 6- and 8-digit (with alpha) forms are accepted.
   * @pattern ^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$
   */
  form_background_color?: string;
  /**
   * URL to redirect to after form submission.
   * @format uri
   */
  redirect_url?: string;
  /** Custom label for the submit button. */
  submit_button_label?: string;
  /** Email address to send form responses to. */
  send_response_email_to?: string;
  /** Per-field form configuration keyed by field_id. */
  fields_by_id?: Record<string, FormFieldConfigV3Type>;
}

/**
 * List view configuration. Records are organised into a hierarchy of levels; each level is a table linked to its parent through a link field.
 */
export interface ViewOptionsListV3Type {
  /** Ordered levels of the list. Level 1 is the root table; deeper levels connect to their parent via link_field_id. */
  levels?: {
    /** 1-based depth of this level (1 = root). */
    level: number;
    /** Table shown at this level. */
    table_id: string;
    /** Link field connecting this level to its parent. Omitted/null for the root level. */
    link_field_id?: string | null;
    /** Filters applied at this level. */
    filters?: FilterCreateV3Type;
    /** Sorts applied at this level. */
    sorts?: SortCreateV3Type[];
    /** Field visibility/order at this level. Listed fields are shown in order; unlisted fields are hidden (same semantics as top-level fields). */
    fields?: ViewFieldsV3Type;
  }[];
  /** Show parent rows that have no child records. */
  show_empty_parents?: boolean;
  /** Height of the rows in the list view. */
  row_height?: 'short' | 'medium' | 'tall' | 'extra';
}

export interface ViewOptionsMapV3Type {
  /** Field ID of the GeoData column plotted on the map. */
  geo_data_field_id?: string;
}

export interface ViewOptionsGalleryV3Type {
  /** Attachment field ID to be used as cover image in gallery view. Is optional, if not provided, the first attachment field will be used. */
  cover_field_id?: string;
}

/**
 * Date dependency rule for a gantt view. Top-level properties are all optional; supplying a child object (`dates`, `dependency`) commits to providing every property inside it.
 */
export interface DateDependencyV3Type {
  /** Date column pair. Atomic — supply both or omit the block entirely. */
  dates?: {
    /** Field ID of the start date column. */
    start_field_id: string;
    /** Field ID of the end date column. */
    end_field_id: string;
  };
  /** Optional standalone duration field; independent of the `dates` block. */
  duration_field_id?: string | null;
  /** Predecessor/successor link configuration. Atomic — supply all five properties or omit the block entirely. */
  dependency?: {
    /** Link-to-another-record field that connects predecessor/successor records. */
    linkrow_field_id: string;
    linkrow_role: 'predecessors' | 'successors';
    connection_type:
      | 'end-to-start'
      | 'end-to-end'
      | 'start-to-end'
      | 'start-to-start';
    buffer_type: 'flexible' | 'fixed' | 'none';
    /**
     * Buffer in days. Meaningful when `buffer_type` is `fixed`; pass 0 when buffer_type is `flexible` or `none`.
     * @min 0
     */
    buffer_days: number;
  };
  include_weekends?: boolean;
  /** Soft-disable the rule without deleting it. */
  is_active?: boolean;
}

/**
 * Gantt view configuration on create — same shape as ViewOptionsGantt but requires date_dependency. Update (PATCH) uses the base schema so partial updates are allowed.
 */
export type ViewOptionsGanttCreateV3Type = ViewOptionsGanttV3Type;

/**
 * Gantt view configuration. Bundles the per-view DateDependency rule with presentation settings stored on the view's meta JSON.
 */
export interface ViewOptionsGanttV3Type {
  /** The view-owned date dependency rule. When null, the gantt falls back to the table-level default rule (if any). PATCH replaces the entire object — no partial updates. */
  date_dependency?: DateDependencyV3Type | null;
}

/**
 * Timeline view configuration on create — same shape as ViewOptionsTimeline but requires date_ranges. Update (PATCH) uses the base schema so partial updates are allowed.
 */
export type ViewOptionsTimelineCreateV3Type = ViewOptionsTimelineV3Type;

/**
 * Timeline view configuration. A timeline may have multiple date ranges (e.g. "planned" vs "actual"); each range has a required start field and an optional end field.
 */
export interface ViewOptionsTimelineV3Type {
  date_ranges?: {
    /** Field ID of the start date column. */
    start_date_field_id: string;
    /** Field ID of the end date column. Null means the range is a single point in time. */
    end_date_field_id?: string | null;
  }[];
}

export interface ViewOptionsCalendarV3Type {
  date_ranges: {
    /** Date field ID to be used as start date in calendar view. */
    start_date_field_id: string;
    /** Date field ID to be used as end date in calendar view. */
    end_date_field_id?: string;
    /** Optional label shown on this range's cards when the view has several date ranges. */
    label?: string;
  }[];
}

export interface ViewOptionsKanbanV3Type {
  stack_by: {
    /** Single select field ID to be used for stacking cards in kanban view. */
    field_id: string;
    /**
     * Order of the stacks in kanban view. If not provided, the order will be determined by options listed in associated field.
     *
     * Stacks are named by option title for a SingleSelect field, by user id or email for a User field, and by linked record id for a link field.
     * Example: ```stack_order: ['option1', 'option2', 'option3']```
     */
    stack_order?: string[];
  };
  /** Attachment field ID to be used as cover image in kanban view. If not provided, cover field configuration is skipped. */
  cover_field_id?: string;
}

export interface ViewOptionsGridV3Type {
  /** List of groups to be applied on the grid view. At most five grouping levels are supported. */
  groups?: {
    /** Identifier for the field being sorted. */
    field_id: string;
    /** Direction of the group, either 'asc' (ascending) or 'desc' (descending). */
    direction?: 'asc' | 'desc';
  }[];
  /** Height of the rows in the grid view. */
  row_height?: 'short' | 'medium' | 'tall' | 'extra';
}

/**
 * Row colour configuration as returned by the API. Same shape as `ViewRowColour`, except that condition filters are `FilterGroupResponse`.
 */
export type ViewRowColourResponseV3Type =
  | {
      /** Mode of row coloring. In this mode, the color is selected based on conditions applied to the fields. */
      mode: 'filter';
      conditions: {
        /** Unique identifier for the condition. */
        id?: string;
        apply_as_row_background?: boolean;
        color?: string;
        /** The condition's filters, nested under a root group. Values come back as strings, as in `FilterResponse`. */
        filters?: FilterGroupResponseV3Type;
      }[];
    }
  | {
      /** Mode of row coloring. In this mode, the color is selected based on a single select field. */
      mode: 'select';
      /** Single select field ID to be used for colouring rows in the view. */
      field_id: string;
      /** Whether to additionally apply the color as row background. */
      apply_as_row_background?: boolean;
    };

export type ViewRowColourV3Type =
  | {
      /** Mode of row coloring. In this mode, the color is selected based on conditions applied to the fields. */
      mode: 'filter';
      conditions: {
        apply_as_row_background?: boolean;
        color?: string;
        filters?: FilterCreateUpdateV3Type;
      }[];
    }
  | {
      /** Mode of row coloring. In this mode, the color is selected based on a single select field. */
      mode: 'select';
      /** Single select field ID to be used for colouring rows in the view. */
      field_id: string;
      /** Whether to additionally apply the color as row background. */
      apply_as_row_background?: boolean;
    };

/**
* List of fields to be displayed in the view. 

- If not specified, all fields are displayed by default.
- If an empty array is provided, only the display value field will be shown (form views hide it as well).
- On every view type except form the display value field is pinned visible, so its position in the list is not applied.
- In case of partial list, fields not included in the list will be excluded from the view.
- A `field_id` that does not exist on the table is rejected with `422` (`ERR_FIELD_NOT_FOUND`).
*/
export type ViewFieldsV3Type = {
  /** Unique identifier for the field. */
  field_id: string;
  /** Indicates whether the field should be displayed in the view. */
  show: boolean;
  /**
   * Width of the field in pixels.
   *
   *  **Applicable to grid views, and to list views when sent per level under `options.levels[].fields`.** Accepted but not stored on other view types.
   */
  width?: number;
  /**
   * Aggregation function to be applied to the field.
   *
   *  **Applicable only for grid view.**
   */
  aggregation?: ViewAggregationEnumV3Type;
}[];

export interface ViewBaseInUpdateV3Type {
  /** Title of the view. */
  title?: string;
  /**
   * Lock type of the view.
   *
   *  Note: Assigning view as personal using API is not supported currently
   */
  lock_type?: 'collaborative' | 'locked' | 'personal';
  /** Description of the view. */
  description?: string;
}

export interface ViewBaseV3Type {
  /** Title of the view. */
  title: string;
  /** Type of the view. */
  type:
    | 'grid'
    | 'gallery'
    | 'kanban'
    | 'calendar'
    | 'map'
    | 'form'
    | 'timeline'
    | 'gantt'
    | 'list';
  /**
   * Lock type of the view.
   *
   *  Note: Assigning view as personal using API is not supported currently
   */
  lock_type?: 'collaborative' | 'locked' | 'personal';
  /** Description of the view. */
  description?: string;
}

export interface ViewListV3Type {
  list: {
    /** Unique identifier for the view. */
    id: string;
    /** Id of table associated with the view. */
    table_id?: string;
    /** Title of the view. */
    title: string;
    /** Description of the view. */
    description?: string | null;
    /** Type of the view. */
    type:
      | 'grid'
      | 'gallery'
      | 'kanban'
      | 'calendar'
      | 'form'
      | 'map'
      | 'timeline'
      | 'gantt';
    /** View configuration edit state. */
    lock_type: 'collaborative' | 'locked' | 'personal';
    /** User ID of the creator. */
    created_by: string;
    /** User ID of the owner. Applicable only for personal views. */
    owned_by?: string;
    /**
     * Timestamp of creation.
     * @format date-time
     */
    created_at: string;
    /**
     * Timestamp of last update.
     * @format date-time
     */
    updated_at: string;
  }[];
}

export enum ViewAggregationEnumV3Type {
  Sum = 'sum',
  Min = 'min',
  Max = 'max',
  Avg = 'avg',
  Median = 'median',
  StdDev = 'std_dev',
  Range = 'range',
  Count = 'count',
  CountEmpty = 'count_empty',
  CountFilled = 'count_filled',
  CountUnique = 'count_unique',
  PercentEmpty = 'percent_empty',
  PercentFilled = 'percent_filled',
  PercentUnique = 'percent_unique',
  None = 'none',
  AttachmentSize = 'attachment_size',
  Checked = 'checked',
  Unchecked = 'unchecked',
  PercentChecked = 'percent_checked',
  PercentUnchecked = 'percent_unchecked',
  EarliestDate = 'earliest_date',
  LatestDate = 'latest_date',
  DateRange = 'date_range',
  MonthRange = 'month_range',
}

export interface ViewSummaryV3Type {
  /** Unique identifier for the view. */
  id?: string;
  /** Name of the view. */
  title?: string;
  /** Type of the view. */
  view_type?:
    | 'grid'
    | 'gallery'
    | 'kanban'
    | 'calendar'
    | 'form'
    | 'map'
    | 'timeline'
    | 'gantt';
}

export type HookNotificationV3V3Type =
  | HookNotificationV3UrlV3Type
  | HookNotificationV3EmailV3Type
  | HookNotificationV3ScriptV3Type
  | HookNotificationV3MessagingV3Type;

/**
 * Messaging notification via plugin adapter (Slack, Discord, Telegram, etc.).
 */
export interface HookNotificationV3MessagingV3Type {
  /** Messaging platform type. */
  type: 'Slack' | 'Discord' | 'Telegram' | 'Whatsapp' | 'Twilio';
  /** Messaging configuration. */
  payload: {
    /** Message body. Supports Handlebars templates. */
    body: string;
  };
  /** If true, the hook only fires when submitted via a specific form. */
  trigger_form?: boolean;
  /** Form view ID that triggers this hook. Only applicable when trigger_form is true. */
  trigger_form_id?: string;
  /** If true, includes the triggering user's info in the webhook payload. */
  include_user?: boolean;
}

/**
 * Script notification. Executes a saved script when triggered.
 */
export interface HookNotificationV3ScriptV3Type {
  /** Notification channel type. */
  type: 'Script';
  /** Script execution configuration. */
  payload: {
    /** Identifier of the script to execute. */
    scriptId: string;
    /** HTTP method used to invoke the script endpoint. */
    method?: string;
    /** Script execution endpoint path. */
    path?: string;
  };
  /** If true, the hook only fires when submitted via a specific form. */
  trigger_form?: boolean;
  /** Form view ID that triggers this hook. Only applicable when trigger_form is true. */
  trigger_form_id?: string;
  /** If true, includes the triggering user's info in the webhook payload. */
  include_user?: boolean;
}

/**
 * Email notification via configured email adapter.
 */
export interface HookNotificationV3EmailV3Type {
  /** Notification channel type. */
  type: 'Email';
  /** Email configuration. */
  payload: {
    /** Recipient email address. Supports Handlebars templates. */
    to: string;
    /** Email subject line. Supports Handlebars templates. */
    subject: string;
    /** Email body (HTML). Supports Handlebars templates. */
    body: string;
  };
  /** If true, the hook only fires when submitted via a specific form. */
  trigger_form?: boolean;
  /** Form view ID that triggers this hook. Only applicable when trigger_form is true. */
  trigger_form_id?: string;
  /** If true, includes the triggering user's info in the webhook payload. */
  include_user?: boolean;
}

/**
 * URL webhook notification. Sends an HTTP request when triggered.
 */
export interface HookNotificationV3UrlV3Type {
  /** Notification channel type. */
  type: 'URL';
  /** HTTP request configuration. */
  payload: {
    /** HTTP method for the webhook request. */
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    /** URL to send the webhook to. Supports Handlebars templates. */
    path: string;
    /** Request body. Supports Handlebars templates. */
    body?: string;
    /** Custom HTTP headers to include in the request. */
    headers?: {
      /** Header name. */
      name?: string;
      /** Header value. Supports Handlebars templates. */
      value?: string;
      /** Whether this header is active. */
      enabled?: boolean;
    }[];
    /** Query parameters to append to the URL. */
    parameters?: {
      /** Query parameter name. */
      name?: string;
      /** Query parameter value. Supports Handlebars templates. */
      value?: string;
      /** Whether this parameter is active. */
      enabled?: boolean;
    }[];
    /** Authentication configuration. Supports Handlebars templates. */
    auth?: string;
  };
  /** If true, the hook only fires when submitted via a specific form. */
  trigger_form?: boolean;
  /** Form view ID that triggers this hook. Only applicable when trigger_form is true. */
  trigger_form_id?: string;
  /** If true, includes the triggering user's info in the webhook payload. */
  include_user?: boolean;
}

/**
 * Request body for updating an existing hook.
 */
export interface HookV3UpdateV3Type {
  /** Title of the hook. */
  title?: string;
  /** Description of the hook. */
  description?: string;
  /** Event trigger type. 'record' triggers after the operation completes. */
  event?: 'record' | 'manual';
  /** Operations that trigger the hook. */
  operation?: ('insert' | 'update' | 'delete')[];
  notification?: HookNotificationV3V3Type;
  /** Indicates if the hook is active. */
  active?: boolean;
  /** Field IDs that trigger the hook when modified. */
  trigger_fields?: string[];
}

/**
 * Request body for creating a new hook.
 */
export interface HookV3CreateV3Type {
  /** Title of the hook. */
  title: string;
  /** Description of the hook. */
  description?: string;
  /** Event trigger type. Defaults to 'record' (triggers after the operation completes). */
  event?: 'record' | 'manual';
  /** Operations that trigger the hook. */
  operation: ('insert' | 'update' | 'delete')[];
  notification: HookNotificationV3V3Type;
  /** Indicates if the hook is active. */
  active?: boolean;
  /** Field IDs that trigger the hook when modified. */
  trigger_fields?: string[];
}

/**
 * List response containing hooks.
 */
export interface HookV3ListV3Type {
  /** Array of hooks. */
  list: HookV3V3Type[];
}

/**
 * Hook configuration for table-level event triggers.
 */
export interface HookV3V3Type {
  /** Unique identifier for the hook. */
  id: string;
  /** Unique identifier of the associated table. */
  table_id: string;
  /** Title of the hook. */
  title: string;
  /** Description of the hook. */
  description?: string | null;
  /** Event trigger type. 'record' triggers after the operation completes. */
  event: 'record' | 'manual';
  /** Operations that trigger the hook. */
  operation: ('insert' | 'update' | 'delete')[];
  notification?: HookNotificationV3V3Type;
  /** Indicates if the hook is active. */
  active?: boolean;
  /** Field IDs that trigger the hook when modified. */
  trigger_fields?: string[];
  /**
   * Timestamp when the hook was created.
   * @format date-time
   */
  created_at?: string;
  /**
   * Timestamp when the hook was last updated.
   * @format date-time
   */
  updated_at?: string;
}

export interface SortUpdateV3Type {
  /** Unique identifier for the sort. */
  id: string;
  /** Identifier for the field being sorted. */
  field_id?: string;
  /** Sorting direction, either 'asc' (ascending) or 'desc' (descending). */
  direction?: 'asc' | 'desc';
  /** How a SingleSelect field is ordered: 'alphabetical' (default, by option text) or 'option_order' (by the field's option order). Only SingleSelect fields support 'option_order'. */
  order_by?: 'alphabetical' | 'option_order';
  /** Whether this sort is enabled. Disabled sorts are skipped during evaluation. */
  enabled?: boolean | null;
}

export interface SortCreateV3Type {
  /** Identifier for the field being sorted. */
  field_id: string;
  /** Sorting direction, either 'asc' (ascending) or 'desc' (descending). */
  direction?: 'asc' | 'desc';
  /** How a SingleSelect field is ordered: 'alphabetical' (default, by option text) or 'option_order' (by the field's option order). Only SingleSelect fields support 'option_order'. */
  order_by?: 'alphabetical' | 'option_order';
}

export interface SortV3Type {
  /** Unique identifier for the sort. */
  id: string;
  /** Identifier for the field being sorted. */
  field_id: string;
  /** Sorting direction, either 'asc' (ascending) or 'desc' (descending). */
  direction: 'asc' | 'desc';
  /** How a SingleSelect field is ordered: 'alphabetical' (default, by option text) or 'option_order' (by the field's option order). Only SingleSelect fields support 'option_order'. */
  order_by?: 'alphabetical' | 'option_order';
  /** Whether this sort is enabled. Disabled sorts are skipped during evaluation. */
  enabled?: boolean | null;
}

export type TableUpdateV3Type = {
  /** New title of the table. */
  title?: string;
  /** Description of the table. Send `null` to clear it. */
  description?: string | null;
  /** Unique identifier for the display field of the table. The type of the field should be one of the allowed types for display field. */
  display_field_id?: string;
  /** Icon prefix to the table name that needs to be displayed in-lieu of the default table icon. */
  meta?: TableMetaReqV3Type;
};

export interface TableMetaReqV3Type {
  /** Icon prefix to the table name that needs to be displayed in-lieu of the default table icon. */
  icon?: string;
}

export type BaseMemberDeleteV3Type = {
  /** User unique identifier for the member. */
  user_id: string;
}[];

/**
 * Array of member updates.
 */
export type BaseMemberUpdateV3Type = {
  /** Unique user identifier for the member. */
  user_id: string;
  /** Base roles for the user. These are the values accepted when granting a role. */
  base_role: BaseRolesV3Type;
}[];

/**
 * Array of members to be created.
 */
export type BaseMemberCreateV3Type = ((
  | {
      /** Unique identifier for the user (skip if email is provided) */
      user_id: string;
      /** Full name of the user. */
      user_name?: string;
    }
  | {
      /**
       * Email address of the user (skip if user_id is provided)
       * @format email
       */
      email: string;
      /** Full name of the user. */
      user_name?: string;
    }
) & {
  /** Base roles for the user. These are the values accepted when granting a role. */
  base_role: BaseRolesV3Type;
})[];

export interface BaseMemberListV3Type {
  list: BaseMemberV3Type[];
}

export type BaseUserDeleteRequestV3Type = any;

export interface BaseMemberWithWorkspaceRoleV3Type {
  /** Unique identifier for the user. */
  user_id: string;
  /**
   * Email address of the user.
   * @format email
   */
  email: string;
  /** Display name of the user. */
  display_name?: string;
  /**
   * Timestamp of when the user was added to the base.
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp of when the membership was last updated.
   * @format date-time
   */
  updated_at: string;
  /** Base role as reported on a member read. A superset of `BaseRoles`: `inherit` means the role comes from the workspace rather than the base, and `app-user` is an external app-only collaborator with no ambient base access. Neither can be assigned — they are never valid in a request body. */
  base_role: BaseRolesResponseV3Type;
  /** Role assigned to the user in the workspace */
  workspace_role?: WorkspaceRolesResponseV3Type;
}

export interface BaseMemberV3Type {
  /** Unique identifier for the user. */
  user_id: string;
  /**
   * Email address of the user.
   * @format email
   */
  email: string;
  /** Display name of the user. */
  display_name?: string;
  /**
   * Timestamp of when the user was added to the base.
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp of when the membership was last updated.
   * @format date-time
   */
  updated_at: string;
  /** Base role as reported on a member read. A superset of `BaseRoles`: `inherit` means the role comes from the workspace rather than the base, and `app-user` is an external app-only collaborator with no ambient base access. Neither can be assigned — they are never valid in a request body. */
  base_role: BaseRolesResponseV3Type;
}

export interface TableV3Type {
  /** Unique identifier for the table. */
  id: string;
  /** Unique identifier for the data source. This information will be included only if the table is associated with an external data source. */
  source_id?: string;
  /** Unique identifier for the base to which this table belongs to. */
  base_id: string;
  /** Title of the table. */
  title: string;
  /** Description of the table. */
  description?: string;
  /** Unique identifier for the display field of the table. First non system field is set as display field by default. */
  display_field_id: string;
  /** Unique identifier for the workspace to which this base belongs to. */
  workspace_id: string;
  /** List of fields associated with this table. */
  fields: FieldV3Type[];
  /** List of views associated with this table. */
  views: ViewSummaryV3Type[];
}

/**
 * A field declared inline while creating a table. Lookup, Rollup, Barcode and QrCode are not accepted here because each one points at another field by id, and those ids do not exist until the table has been created — add such a field afterwards with the create-field endpoint.
 */
export type TableCreateFieldV3Type = TableFieldBaseCreateV3Type;

export type CreateFieldV3Type = FieldBaseCreateV3Type;

export type FieldOptionsV3Type = any;

export interface TableCreateV3Type {
  /** Title of the table. */
  title: string;
  /** Description of the table. */
  description?: string | null;
  meta?: TableMetaV3Type;
  fields?: TableCreateFieldV3Type[];
}

export interface TableMetaV3Type {
  /** Icon prefix to the table name that needs to be displayed in-lieu of the default table icon. */
  icon?: string;
}

export interface TableListV3Type {
  list: {
    /** Unique identifier for the table. */
    id: string;
    /** Title of the table. */
    title: string;
    /** Description of the table. */
    description?: string | null;
    meta?: TableMetaV3Type;
    /** Unique identifier for the base to which this table belongs to. */
    base_id: string;
    /** Unique identifier for the data source. This information will be included only if the table is associated with an external data source. */
    source_id?: string;
    /** Unique identifier for the workspace to which this base belongs to. */
    workspace_id: string;
  }[];
}

export interface BaseUpdateV3Type {
  /** Title of the base. */
  title?: string;
  meta?: BaseMetaReqV3Type;
}

export interface BaseCreateV3Type {
  /** Title of the base. */
  title: string;
  meta?: BaseMetaReqV3Type;
}

export interface BaseMetaReqV3Type {
  /**
   * Specifies the color of the base icon using a hexadecimal color code (e.g., `#36BFFF`).
   *
   * **Constraints**:
   * - Must be a valid 6-character hexadecimal color code preceded by a `#`.
   * - Optional field; defaults to a standard color if not provided.
   * @pattern ^#[0-9A-Fa-f]{6}$
   */
  icon_color?: string;
}

export interface BaseMetaResV3Type {
  /**
   * Specifies the color of the base icon using a hexadecimal color code (e.g., `#36BFFF`)
   * @pattern ^#[0-9A-Fa-f]{6}$
   */
  icon_color?: string;
}

export interface BaseWithMembersV3Type {
  /** Unique identifier for the base. */
  id: string;
  /** Title of the base. */
  title: string;
  meta: BaseMetaResV3Type;
  /**
   * Timestamp of when the base was created.
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp of when the base was last updated.
   * @format date-time
   */
  updated_at: string;
  /** Unique identifier for the workspace to which this base belongs to. */
  workspace_id: string;
  /** List of data sources associated with this base. This information will be included only if one or more external data sources are associated with the base. */
  sources?: {
    /** Unique identifier for the data source. */
    id: string;
    /** Title of the data source. */
    title: string;
    /** Type of the data source (e.g., pg, mysql). */
    type: string;
    /** Indicates if the schema in this data source is read-only. */
    is_schema_readonly: boolean;
    /** Indicates if the data (records) in this data source is read-only. */
    is_data_readonly: boolean;
    /** Integration ID for the data source. */
    integration_id: string;
  }[];
  individual_members?: {
    base_members?: BaseMemberWithWorkspaceRoleV3Type[];
    workspace_members?: WorkspaceMemberV3Type[];
  };
}

export interface BaseV3Type {
  /** Unique identifier for the base. */
  id: string;
  /** Title of the base. */
  title: string;
  meta: BaseMetaResV3Type;
  /**
   * Timestamp of when the base was created.
   * @format date-time
   */
  created_at: string;
  /**
   * Timestamp of when the base was last updated.
   * @format date-time
   */
  updated_at: string;
  /** Unique identifier for the workspace to which this base belongs to. */
  workspace_id: string;
  /** List of data sources associated with this base. This information will be included only if one or more external data sources are associated with the base. */
  sources?: {
    /** Unique identifier for the data source. */
    id: string;
    /** Title of the data source. */
    title: string;
    /** Type of the data source (e.g., pg, mysql). */
    type: string;
    /** Indicates if the schema in this data source is read-only. */
    is_schema_readonly: boolean;
    /** Indicates if the data (records) in this data source is read-only. */
    is_data_readonly: boolean;
    /** Integration ID for the data source. */
    integration_id: string;
  }[];
}

export interface DataUpsertResponseV3Type {
  records?: DataUpsertRecordResponseV3Type[];
  /** Present when part of the write was not applied, e.g. computed fields named in the payload. */
  warnings?: string[];
  /** Titles of computed fields (Formula, Lookup, Rollup, ...) named in the payload. Their values are calculated, so they were not written. */
  ignored_fields?: string[];
}

export interface DataUpsertRecordResponseV3Type {
  /** Primary key value */
  id?: string | number;
  /** Composite PK values (when table has multi-column PK) */
  id_fields?: object;
  /** Full record fields after upsert */
  fields?: object;
  /** Whether this record was inserted or updated */
  status?: 'inserted' | 'updated';
}

export interface DataUpsertRequestV3Type {
  /** Field titles or IDs to match on (max 3). If a matching record exists it is updated; otherwise a new record is created. When multiple records match the same combination, the request is rejected. */
  fieldsToMergeOn: string[];
  /** Records to upsert — single object or array */
  records: DataUpsertRecordRequestV3Type | DataUpsertRecordRequestV3Type[];
}

export interface DataUpsertRecordRequestV3Type {
  /** Field title → value map */
  fields: object;
}

export interface FeedbackResponseV3Type {
  /** Receipt id for the report. */
  feedbackId: string;
  status: 'received';
  /** Earlier report this one matched, when known. */
  duplicateOf?: string;
}

export interface FeedbackSubmitV3Type {
  source: {
    /** `user_request`: the user asked to send it. `agent_observed`: the agent noticed it (requires `evidence`). */
    origin: 'user_request' | 'agent_observed';
    /** Informational only. */
    agent?: {
      name?: string;
      model?: string;
    };
  };
  /** `bug`: the call failed or errored wrongly. `silent_bug`: the call reported success but did the wrong thing. */
  type:
    | 'bug'
    | 'silent_bug'
    | 'missing_capability'
    | 'confusing_behavior'
    | 'docs_gap';
  /** One line. */
  summary: string;
  /** What the caller was trying to accomplish. */
  intent: string;
  /** What happened vs what was expected. */
  details?: string;
  /** Proposed fix or API shape. */
  suggestion?: string;
  /** The failed call. Required when `source.origin` is `agent_observed`. */
  evidence?: {
    /** MCP tool name. */
    toolName?: string;
    /** REST method. */
    method?: string;
    /** REST path. */
    path?: string;
    /** `requestId` from the failed call's error response. */
    requestId?: string;
    errorMessage?: string;
  };
  /** The user's own words (`user_request` only). */
  userQuote?: string;
  /** The section the issue falls under: `account`, `records`, `schema`, `views`, `automation`, `interfaces`, `access`, `platform` or `other`. An unrecognised value is stored as `other`. */
  area?: string;
  /** The MCP tool family, e.g. `fields`, `filters`, `links`; `other` if none fits. An unrecognised value is stored as `other`. */
  feature?: string;
  /** The workspace the issue happened in. Kept only if you can access it. */
  workspaceId?: string;
  /** The base the issue happened in. Kept only if you can access it. */
  baseId?: string;
}

export interface ErrorV3Type {
  /**
   * Stable machine-readable error code, for example `ERR_TABLE_NOT_FOUND`. Match on this rather than on the message. Absent on an unhandled server error.
   * @example ERR_TABLE_NOT_FOUND
   */
  error?: string;
  /** Human-readable description of what went wrong. Wording is not stable across releases. */
  message?: string;
  /** Extra context carried by some errors — the failing validation entries for an invalid request body, or the plan, limit and current count for a plan-limit refusal. Omitted when the error carries none. */
  details?: any;
}

/**
 * Model for API Token
 */
export interface ApiTokenType {
  /** Unique API Token ID */
  id?: IdType;
  /** Foreign Key to User */
  fk_user_id?: IdType;
  /**
   * API Token Description
   * @example This API Token is for ABC application
   */
  description?: string;
  /**
   * API Token
   * @example DYh540o8hbWpUGdarekECKLdN5OhlgCUWutVJYX2
   */
  token?: string;
}

export interface AbuseReportReqType {
  resource_type:
    | 'shared_view'
    | 'interface'
    | 'dashboard'
    | 'artifact'
    | 'automation_email';
  /** Public share id of the resource, or an email report token */
  identifier: string;
  reason:
    | 'phishing'
    | 'scam'
    | 'impersonation'
    | 'malware'
    | 'illegal_content'
    | 'spam'
    | 'other';
  name: string;
  /** @format email */
  email: string;
  description: string;
  /** Honeypot. Must be empty. */
  website?: string;
}

/**
 * Model for API Token Request
 */
export interface ApiTokenReqType {
  /**
   * Description of the API token
   * @example This API Token is for ABC application
   */
  description?: string;
}

/**
 * Model for API Token List
 */
export interface ApiTokenListType {
  /**
   * List of api token objects
   * @example [{"list":[{"id":"1","fk_user_id":"us_b3xo2i44nx5y9l","description":"This API Token is for ABC application","token":"DYh540o8hbWpUGdarekECKLdN5OhlgCUWutVJYX2"}],"pageInfo":{"isFirstPage":true,"isLastPage":true,"page":1,"pageSize":10,"totalRows":1}}]
   */
  list: ApiTokenType[];
  /** Model for Paginated */
  pageInfo: PaginatedType;
}

/**
 * Model for Attachment
 */
export interface AttachmentType {
  /** FileReference ID for the attachment */
  id?: string;
  /** Data for uploading */
  data?: any;
  /** The mimetype of the attachment */
  mimetype?: string;
  /** File Path */
  path?: string;
  /** Attachment Size */
  size?: number;
  /** The title of the attachment. Used in UI. */
  title?: string;
  /** Attachment URL */
  url?: string;
}

/**
 * Model for Attachment Request
 */
export interface AttachmentReqType {
  /** The mimetype of the attachment */
  mimetype?: string;
  /** The file path of the attachment */
  path?: string;
  /** The size of the attachment */
  size?: number;
  /** The title of the attachment used in UI */
  title?: string;
  /** Attachment URL to be uploaded via upload-by-url */
  url?: string;
  /** The name of the attachment file name */
  fileName?: string;
}

/**
 * Model for Attachment Response
 */
export type AttachmentResType = {
  /** The mimetype of the attachment */
  mimetype?: string;
  /** The attachment stored path */
  path?: string;
  /** The size of the attachment */
  size?: number;
  /** The title of the attachment used in UI */
  title?: string;
  /** The attachment stored url */
  url?: string;
  /** Attachment signedPath will allow to access attachment directly */
  signedPath?: string;
  /** Attachment signedUrl will allow to access attachment directly */
  signedUrl?: string;
} | null;

/**
 * Model for File Request
 */
export interface FileReqType {
  /** The mimetype of the file */
  mimetype?: string;
  /** The name of the input used to upload the file */
  fieldname?: string;
  /** The original name of the file */
  originalname?: string;
  /** The size of the file */
  size?: number;
  /** The encoding of the file */
  encoding?: string;
  /** An buffer array containing the file content */
  buffer?: any;
}

/**
 * Model for Audit
 */
export interface AuditType {
  /** Unique ID */
  id?: IdType;
  /**
   * The user name performing the action
   * @example w@nocodb.com
   */
  user?: string;
  /**
   * The display name of user performing the action
   * @example NocoDB
   */
  display_name?: string;
  /**
   * IP address from the user
   * @example ::ffff:127.0.0.1
   */
  ip?: string;
  /**
   * Source ID in where action is performed
   * @example ds_3l9qx8xqksenrl
   */
  source_id?: string;
  /**
   * Base ID in where action is performed
   * @example p_9sx43moxhqtjm3
   */
  base_id?: string;
  /**
   * Model ID in where action is performed
   * @example md_ehn5izr99m7d45
   */
  fk_model_id?: string;
  /**
   * Row ID
   * @example rec0Adp9PMG9o7uJy
   */
  row_id?: string;
  /**
   * Operation Type
   * @example AUTHENTICATION
   */
  op_type?:
    | 'COMMENT'
    | 'DATA'
    | 'PROJECT'
    | 'VIRTUAL_RELATION'
    | 'RELATION'
    | 'TABLE_VIEW'
    | 'TABLE'
    | 'VIEW'
    | 'META'
    | 'WEBHOOKS'
    | 'AUTHENTICATION'
    | 'TABLE_COLUMN'
    | 'ORG_USER';
  /**
   * Operation Sub Type
   * @example UPDATE
   */
  op_sub_type?:
    | 'UPDATE'
    | 'INSERT'
    | 'BULK_INSERT'
    | 'BULK_UPDATE'
    | 'BULK_DELETE'
    | 'LINK_RECORD'
    | 'UNLINK_RECORD'
    | 'DELETE'
    | 'CREATE'
    | 'RENAME'
    | 'IMPORT_FROM_ZIP'
    | 'EXPORT_TO_FS'
    | 'EXPORT_TO_ZIP'
    | 'SIGNIN'
    | 'SIGNUP'
    | 'PASSWORD_RESET'
    | 'PASSWORD_FORGOT'
    | 'PASSWORD_CHANGE'
    | 'EMAIL_VERIFICATION'
    | 'ROLES_MANAGEMENT'
    | 'INVITE'
    | 'RESEND_INVITE';
  /** Audit Status */
  status?: string;
  /**
   * Description of the action
   * @example Table nc_snms___Table_1 : field Date got changed from  2023-03-12 to
   */
  description?: string;
  /**
   * Detail
   * @example <span class="">Date</span>   : <span class="text-decoration-line-through red px-2 lighten-4 black--text">2023-03-12</span>   <span class="black--text green lighten-4 px-2"></span>
   */
  details?: string;
  /** Version of the audit */
  version?: number;
}

/**
 * Model for Audit Row Update Request
 */
export interface AuditRowUpdateReqType {
  /**
   * Column Name
   * @example baz
   */
  column_name?: string;
  /**
   * Foreign Key to Model
   * @example md_ehn5izr99m7d45
   */
  fk_model_id?: string;
  /**
   * Row ID
   * @example rec0Adp9PMG9o7uJy
   */
  row_id?: string;
  /** The previous value before the action */
  prev_value?: any;
  /** The current value after the action */
  value?: any;
}

/**
 * Model for Source
 */
export interface SourceType {
  /** Source Name */
  alias?: StringOrNullType;
  /** Integration Name */
  integration_title?: StringOrNullType;
  /** Integration Id */
  fk_integration_id?: StringOrNullType;
  /** Source Configuration */
  config?: any;
  /** Is this source enabled */
  enabled?: BoolType;
  /** Unique Source ID */
  id?: string;
  /**
   * Inflection for columns
   * @example camelize
   */
  inflection_column?: string;
  /**
   * Inflection for tables
   * @example camelize
   */
  inflection_table?: string;
  /** Is the data source connected externally */
  is_meta?: BoolType;
  /** Is the data source minimal db */
  is_local?: BoolType;
  /** Is the data source schema readonly */
  is_schema_readonly?: BoolType;
  /** Is the data source data readonly */
  is_data_readonly?: BoolType;
  /**
   * The order of the list of sources
   * @example 1
   */
  order?: number;
  /** The base ID that this source belongs to */
  base_id?: string;
  /**
   * DB Type
   * @example mysql2
   */
  type?:
    | 'mysql'
    | 'mysql2'
    | 'mssql'
    | 'oracledb'
    | 'pg'
    | 'snowflake'
    | 'sqlite3'
    | 'databricks';
}

/**
 * Model for Integration
 */
export interface IntegrationType {
  /** Source Name - Default BASE will be null by default */
  title?: StringOrNullType;
  /** Source Configuration */
  config?: any;
  /** Is this Intgration enabled */
  enabled?: BoolType;
  /** Unique Integration ID */
  id?: string;
  /** Unique Workspace ID */
  fk_workspace_id?: string;
  /**
   * The order of the list of sources
   * @example 1
   */
  order?: number;
  /** The base ID that this source belongs to */
  base_id?: string;
  /** Model for Bool */
  is_private?: BoolType;
  /** Credential sharing mode for AUTH integrations */
  credential_mode?: 'shared' | 'per_user';
  /** EE only. On per-user integrations: environment ids the REQUESTING user has connected (attached to list/read responses; empty when unconnected). */
  connected_environment_ids?: string[];
  /** Model for Bool */
  is_default?: BoolType;
  /** Integration Type */
  type?: IntegrationsType;
  /**
   * DB Type
   * @example mysql2
   */
  sub_type?: string;
  /**
   * DB Type
   * @example mysql2
   */
  created_by?: string;
  /** EE only. Per-environment config overrides for this integration. Each entry's `config` is decrypted only when the caller may also see the integration's own config (same gate); otherwise it is omitted. Absent/empty in CE. */
  environments?: {
    /** The environment this override belongs to */
    fk_environment_id?: string;
    /** The per-environment config (decrypted for authorized callers, omitted otherwise) */
    config?: any;
  }[];
}

/**
 * Model for Source List
 */
export interface BaseListType {
  /** List of source objects */
  list: SourceType[];
  /** Paginated Info */
  pageInfo: PaginatedType;
}

/**
 * Model for Source Request
 */
export interface BaseReqType {
  /**
   * Source Name - Default BASE will be null by default
   * @example My Source
   */
  alias?: string;
  /** Source Configuration */
  config?: any;
  /**
   * Inflection for columns
   * @example camelize
   */
  inflection_column?: string;
  /**
   * Inflection for tables
   * @example camelize
   */
  inflection_table?: string;
  /** Is the data source connected externally */
  is_meta?: boolean;
  /** Is the data source minimal db */
  is_local?: boolean;
  /** Is the data source schema readonly */
  is_schema_readonly?: BoolType;
  /** Is the data source data readonly */
  is_data_readonly?: BoolType;
  /** DB Type */
  type?:
    | 'mysql'
    | 'mysql2'
    | 'mssql'
    | 'oracledb'
    | 'pg'
    | 'snowflake'
    | 'sqlite3'
    | 'databricks';
  fk_integration_id?: string;
}

/**
 * Integration Type
 */
export enum IntegrationsType {
  Database = 'database',
  Ai = 'ai',
  Auth = 'auth',
  Sync = 'sync',
  Communication = 'communication',
  Channel = 'channel',
  SpreadSheet = 'spread-sheet',
  ProjectManagement = 'project-management',
  Crm = 'crm',
  Marketing = 'marketing',
  Ats = 'ats',
  Development = 'development',
  Finance = 'finance',
  Ticketing = 'ticketing',
  Storage = 'storage',
  Others = 'others',
  WorkflowNode = 'workflow-node',
  Actions = 'actions',
}

/**
 * Model for Integration Request
 */
export interface IntegrationReqType {
  /**
   * Integration Name - Default BASE will be null by default
   * @example Integration
   */
  title: string;
  /** Source Configuration */
  config: any;
  /** Integration metas */
  meta?: any;
  /** Integration Type */
  type: IntegrationsType;
  /** Sub Type */
  sub_type?: string;
  /** ID of integration to be copied from. Used in Copy Integration. */
  copy_from_id?: StringOrNullType;
  /** Whether the integration is restricted to specific bases */
  is_restricted?: BoolType;
  /** Whether the integration is visible only to its creator. Not combinable with credential_mode 'per_user'. */
  is_private?: BoolType;
  /** EE only. Credential sharing mode for AUTH integrations: 'shared' (default — one credential everyone uses) or 'per_user' (each user connects their own account). Ignored in CE. */
  credential_mode?: 'shared' | 'per_user';
  /** EE only. Per-environment config overrides to apply when creating the integration. Each entry's `config` is persisted as that environment's override (production is skipped — it uses the integration's own config). Ignored in CE. */
  environments?: {
    /** The environment this override belongs to */
    fk_environment_id?: string;
    /** The per-environment config override */
    config?: any;
  }[];
}

/**
 * Model for Bool
 */
export type BoolType = number | boolean | null;

/**
 * Model for Column
 */
export interface ColumnType {
  /** Is Auto-Increment? */
  ai?: BoolType;
  /** Auto Update Timestamp */
  au?: BoolType;
  /** Column Description */
  description?: TextOrNullType;
  /**
   * Source ID that this column belongs to
   * @example ds_krsappzu9f8vmo
   */
  source_id?: string;
  /** Column Comment */
  cc?: string;
  /** Column Default */
  cdf?: StringOrNullOrBooleanOrNumberType;
  /** Character Maximum Length */
  clen?: number | null | string;
  /** Column Options */
  colOptions?:
    | FormulaType
    | LinkToAnotherRecordType
    | LookupType
    | RollupType
    | SelectOptionsType
    | object
    | (FormulaType &
        LinkToAnotherRecordType &
        LookupType &
        RollupType &
        SelectOptionsType &
        object);
  /**
   * Column Name
   * @example title
   */
  column_name?: string;
  /** Column Ordinal Position */
  cop?: string;
  /** Character Set Name */
  csn?: StringOrNullType;
  /**
   * Column Type
   * @example varchar(45)
   */
  ct?: string;
  /** Is Deleted? */
  deleted?: BoolType;
  /**
   * Data Type in DB
   * @example varchar
   */
  dt?: string;
  /**
   * Data Type X
   * @example specificType
   */
  dtx?: string;
  /** Data Type X Precision */
  dtxp?: null | number | string;
  /** Data Type X Scale */
  dtxs?: null | number | string;
  /**
   * Model ID that this column belongs to
   * @example md_yvwvbt2i78rgcm
   */
  fk_model_id?: string;
  /** Unique ID */
  id?: IdType;
  /** Meta Info */
  meta?: MetaType;
  /** Numeric Precision */
  np?: number | null | string;
  /** Numeric Scale */
  ns?: number | null | string;
  /** The order of the list of columns */
  order?: number;
  /** Is Primary Key? */
  pk?: BoolType;
  /** Is Primary Value? */
  pv?: BoolType;
  /** Is Required? */
  rqd?: BoolType;
  /** Is System Column? */
  system?: BoolType;
  /**
   * Column Title
   * @example Title
   */
  title?: string;
  /**
   * The data type in UI
   * @example SingleLineText
   */
  uidt?:
    | 'Attachment'
    | 'AutoNumber'
    | 'Barcode'
    | 'Button'
    | 'Checkbox'
    | 'Collaborator'
    | 'Count'
    | 'CreatedTime'
    | 'Currency'
    | 'Date'
    | 'DateTime'
    | 'Decimal'
    | 'Duration'
    | 'Email'
    | 'Formula'
    | 'ForeignKey'
    | 'GeoData'
    | 'Geometry'
    | 'ID'
    | 'JSON'
    | 'LastModifiedTime'
    | 'LongText'
    | 'LinkToAnotherRecord'
    | 'Lookup'
    | 'MultiSelect'
    | 'Number'
    | 'Percent'
    | 'PhoneNumber'
    | 'Rating'
    | 'Rollup'
    | 'SingleLineText'
    | 'SingleSelect'
    | 'SpecificDBType'
    | 'Time'
    | 'URL'
    | 'Year'
    | 'QrCode'
    | 'Links'
    | 'User'
    | 'CreatedBy'
    | 'LastModifiedBy'
    | 'AI'
    | 'Order'
    | 'Meta'
    | 'Colour'
    | 'UUID'
    | 'Deleted';
  /** Is Unsigned? */
  un?: BoolType;
  /** Is unique? */
  unique?: BoolType;
  /** Is Visible? */
  visible?: BoolType;
  /** Is this column readonly? */
  readonly?: BoolType;
}

/**
 * Model for Column List
 */
export interface ColumnListType {
  /** List of column objects */
  list: ColumnType[];
  /** Model for Paginated */
  pageInfo: PaginatedType;
}

/**
 * Model for Column Request
 */
export type ColumnReqType = (
  | ButtonColumnReqType
  | FormulaColumnReqType
  | LinkToAnotherColumnReqType
  | LookupColumnReqType
  | NormalColumnRequestType
  | RollupColumnReqType
  | (ButtonColumnReqType &
      FormulaColumnReqType &
      LinkToAnotherColumnReqType &
      LookupColumnReqType &
      NormalColumnRequestType &
      RollupColumnReqType)
) & {
  /** Model for StringOrNull */
  column_name?: StringOrNullType;
  /** Model for TextOrNull */
  description?: TextOrNullType;
  /** Column order in a specific view */
  column_order?: {
    order?: number;
    view_id?: string;
  };
  title: string;
  view_id?: string;
};

/**
 * Model for Comment Request
 */
export interface CommentReqType {
  /**
   * Description for the target row
   * @example This is the comment for the row
   */
  comment?: string;
  /**
   * Foreign Key to Model
   * @example md_ehn5izr99m7d45
   */
  fk_model_id: string;
  /**
   * Row ID
   * @example 3
   */
  row_id: string;
  /** Files attached to the comment */
  attachments?: AttachmentType[];
  /** Meta info for the comment (e.g. image annotation anchor) */
  meta?: MetaType;
  /**
   * Comment this one replies to. A reply to a reply joins the same thread.
   * @example cmt043cx4r30343ff
   */
  parent_comment_id?: string;
  /**
   * Field the comment is about. Omit for a comment on the whole record; replies take their thread's field.
   * @example cl_8iw2o4ejzvdyna
   */
  fk_column_id?: string | null;
}

/**
 * Model for Comment Update Request
 */
export interface CommentUpdateReqType {
  /**
   * Description for the target row
   * @example This is the comment for the row
   */
  comment?: string;
  /**
   * Foreign Key to Model
   * @example md_ehn5izr99m7d45
   */
  fk_model_id?: string;
  /** Files attached to the comment */
  attachments?: AttachmentType[];
  /** Meta info for the comment (e.g. image annotation anchor) */
  meta?: MetaType;
}

/**
 * Model for Filter
 */
export interface FilterType {
  /** Unqiue Source ID */
  source_id?: string;
  /** Children filters. Available when the filter is grouped. */
  children?: FilterType[];
  /** Comparison Operator */
  comparison_op?:
    | 'allof'
    | 'anyof'
    | 'blank'
    | 'btw'
    | 'checked'
    | 'empty'
    | 'eq'
    | 'ge'
    | 'gt'
    | 'gte'
    | 'ieq'
    | 'in'
    | 'is'
    | 'isWithin'
    | 'isnot'
    | 'le'
    | 'like'
    | 'lt'
    | 'lte'
    | 'nallof'
    | 'nanyof'
    | 'nbtw'
    | 'neq'
    | 'nieq'
    | 'nlike'
    | 'not'
    | 'notblank'
    | 'notchecked'
    | 'notempty'
    | 'notnull'
    | 'null'
    | null
    | (
        | 'allof'
        | 'anyof'
        | 'blank'
        | 'btw'
        | 'checked'
        | 'empty'
        | 'eq'
        | 'ge'
        | 'gt'
        | 'gte'
        | 'ieq'
        | 'in'
        | 'is'
        | 'isWithin'
        | 'isnot'
        | 'le'
        | 'like'
        | 'lt'
        | 'lte'
        | 'nallof'
        | 'nanyof'
        | 'nbtw'
        | 'neq'
        | 'nieq'
        | 'nlike'
        | 'not'
        | 'notblank'
        | 'notchecked'
        | 'notempty'
        | 'notnull'
        | ('null' & null)
      );
  /** Comparison Sub-Operator */
  comparison_sub_op?:
    | 'daysAgo'
    | 'daysFromNow'
    | 'hoursAgo'
    | 'hoursFromNow'
    | 'minutesAgo'
    | 'minutesFromNow'
    | 'nextNumberOfHours'
    | 'nextNumberOfMinutes'
    | 'pastNumberOfHours'
    | 'pastNumberOfMinutes'
    | 'exactDate'
    | 'nextMonth'
    | 'nextNumberOfDays'
    | 'nextWeek'
    | 'nextYear'
    | 'oneMonthAgo'
    | 'oneMonthFromNow'
    | 'oneWeekAgo'
    | 'oneWeekFromNow'
    | 'pastMonth'
    | 'pastNumberOfDays'
    | 'pastWeek'
    | 'thisCalendarWeek'
    | 'thisCalendarMonth'
    | 'thisCalendarYear'
    | 'lastCalendarWeek'
    | 'lastCalendarMonth'
    | 'lastCalendarYear'
    | 'nextCalendarWeek'
    | 'nextCalendarMonth'
    | 'nextCalendarYear'
    | 'dateRange'
    | 'pastYear'
    | 'today'
    | 'tomorrow'
    | 'yesterday'
    | null
    | (
        | 'daysAgo'
        | 'daysFromNow'
        | 'hoursAgo'
        | 'hoursFromNow'
        | 'minutesAgo'
        | 'minutesFromNow'
        | 'nextNumberOfHours'
        | 'nextNumberOfMinutes'
        | 'pastNumberOfHours'
        | 'pastNumberOfMinutes'
        | 'exactDate'
        | 'nextMonth'
        | 'nextNumberOfDays'
        | 'nextWeek'
        | 'nextYear'
        | 'oneMonthAgo'
        | 'oneMonthFromNow'
        | 'oneWeekAgo'
        | 'oneWeekFromNow'
        | 'pastMonth'
        | 'pastNumberOfDays'
        | 'pastWeek'
        | 'thisCalendarWeek'
        | 'thisCalendarMonth'
        | 'thisCalendarYear'
        | 'lastCalendarWeek'
        | 'lastCalendarMonth'
        | 'lastCalendarYear'
        | 'nextCalendarWeek'
        | 'nextCalendarMonth'
        | 'nextCalendarYear'
        | 'dateRange'
        | 'pastYear'
        | 'today'
        | 'tomorrow'
        | ('yesterday' & null)
      );
  /** Foreign Key to parent column */
  fk_parent_column_id?: StringOrNullType;
  /** Foreign Key to Column */
  fk_column_id?: StringOrNullType;
  /** Foreign Key to Hook */
  fk_hook_id?: StringOrNullType;
  /** Foreign Key to Model */
  fk_model_id?: IdType;
  /** Foreign Key to parent group. */
  fk_parent_id?: StringOrNullType;
  /** Foreign Key to View */
  fk_view_id?: StringOrNullType;
  /** Foreign Key to dynamic value Column */
  fk_value_col_id?: StringOrNullType;
  /** Foreign Key to Link Column */
  fk_link_col_id?: StringOrNullType;
  /** Foreign Key to RLS Policy */
  fk_rls_policy_id?: StringOrNullType;
  /** Foreign Key to Button Column */
  fk_button_col_id?: StringOrNullType;
  /** Unique ID */
  id?: IdType;
  /** Is this filter grouped? */
  is_group?: boolean | number | null;
  /** Logical Operator */
  logical_op?: 'and' | 'not' | 'or';
  /** Unique Base ID */
  base_id?: string;
  /** The filter value. Can be NULL for some operators. */
  value?: any;
  /**
   * The order of the filter
   * @example 1
   */
  order?: number;
  /** Whether this filter is enabled. Disabled filters are skipped during evaluation. */
  enabled?: BoolType;
  /** Foreign Key to List View Level */
  fk_level_id?: StringOrNullType;
}

/**
 * Model for Filter List
 */
export interface FilterListType {
  /** List of filter objects */
  list: FilterType[];
  /** Model for Paginated */
  pageInfo: PaginatedType;
}

/**
 * Model for Filter Log List
 */
export interface FilterLogListType {
  /** List of filter objects */
  list: FilterType[];
  /** Model for Paginated */
  pageInfo: PaginatedType;
}

/**
 * Model for Filter Request
 */
export interface FilterReqType {
  /** Comparison Operator */
  comparison_op?:
    | 'allof'
    | 'anyof'
    | 'blank'
    | 'btw'
    | 'checked'
    | 'empty'
    | 'eq'
    | 'ge'
    | 'gt'
    | 'gte'
    | 'ieq'
    | 'in'
    | 'is'
    | 'isWithin'
    | 'isnot'
    | 'le'
    | 'like'
    | 'lt'
    | 'lte'
    | 'nallof'
    | 'nanyof'
    | 'nbtw'
    | 'neq'
    | 'nieq'
    | 'nlike'
    | 'not'
    | 'notblank'
    | 'notchecked'
    | 'notempty'
    | 'notnull'
    | 'null'
    | null
    | (
        | 'allof'
        | 'anyof'
        | 'blank'
        | 'btw'
        | 'checked'
        | 'empty'
        | 'eq'
        | 'ge'
        | 'gt'
        | 'gte'
        | 'ieq'
        | 'in'
        | 'is'
        | 'isWithin'
        | 'isnot'
        | 'le'
        | 'like'
        | 'lt'
        | 'lte'
        | 'nallof'
        | 'nanyof'
        | 'nbtw'
        | 'neq'
        | 'nieq'
        | 'nlike'
        | 'not'
        | 'notblank'
        | 'notchecked'
        | 'notempty'
        | 'notnull'
        | ('null' & null)
      );
  /** Comparison Sub-Operator */
  comparison_sub_op?:
    | 'daysAgo'
    | 'daysFromNow'
    | 'hoursAgo'
    | 'hoursFromNow'
    | 'minutesAgo'
    | 'minutesFromNow'
    | 'nextNumberOfHours'
    | 'nextNumberOfMinutes'
    | 'pastNumberOfHours'
    | 'pastNumberOfMinutes'
    | 'exactDate'
    | 'nextMonth'
    | 'nextNumberOfDays'
    | 'nextWeek'
    | 'nextYear'
    | 'oneMonthAgo'
    | 'oneMonthFromNow'
    | 'oneWeekAgo'
    | 'oneWeekFromNow'
    | 'pastMonth'
    | 'pastNumberOfDays'
    | 'pastWeek'
    | 'thisCalendarWeek'
    | 'thisCalendarMonth'
    | 'thisCalendarYear'
    | 'lastCalendarWeek'
    | 'lastCalendarMonth'
    | 'lastCalendarYear'
    | 'nextCalendarWeek'
    | 'nextCalendarMonth'
    | 'nextCalendarYear'
    | 'dateRange'
    | 'pastYear'
    | 'today'
    | 'tomorrow'
    | 'yesterday'
    | null
    | (
        | 'daysAgo'
        | 'daysFromNow'
        | 'hoursAgo'
        | 'hoursFromNow'
        | 'minutesAgo'
        | 'minutesFromNow'
        | 'nextNumberOfHours'
        | 'nextNumberOfMinutes'
        | 'pastNumberOfHours'
        | 'pastNumberOfMinutes'
        | 'exactDate'
        | 'nextMonth'
        | 'nextNumberOfDays'
        | 'nextWeek'
        | 'nextYear'
        | 'oneMonthAgo'
        | 'oneMonthFromNow'
        | 'oneWeekAgo'
        | 'oneWeekFromNow'
        | 'pastMonth'
        | 'pastNumberOfDays'
        | 'pastWeek'
        | 'thisCalendarWeek'
        | 'thisCalendarMonth'
        | 'thisCalendarYear'
        | 'lastCalendarWeek'
        | 'lastCalendarMonth'
        | 'lastCalendarYear'
        | 'nextCalendarWeek'
        | 'nextCalendarMonth'
        | 'nextCalendarYear'
        | 'dateRange'
        | 'pastYear'
        | 'today'
        | 'tomorrow'
        | ('yesterday' & null)
      );
  /** Foreign Key to Column */
  fk_column_id?: StringOrNullType;
  /** Foreign Key to Widget */
  fk_widget_id?: StringOrNullType;
  /** Belong to which filter ID */
  fk_parent_id?: StringOrNullType;
  /** Is this filter grouped? */
  is_group?: BoolType;
  /** Logical Operator */
  logical_op?: 'and' | 'not' | 'or' | null | ('and' | 'not' | ('or' & null));
  /** The filter value. Can be NULL for some operators. */
  value?: any;
  /** Whether this filter is enabled. Disabled filters are skipped during evaluation. */
  enabled?: BoolType;
  /** Foreign Key to List View Level */
  fk_level_id?: StringOrNullType;
}

export interface FollowerType {
  fk_follower_id?: string;
}

/**
 * Model for Form
 */
export interface FormType {
  /** Unique ID */
  id?: IdType;
  /** Banner Image URL */
  banner_image_url?: AttachmentResType;
  /** Form Columns */
  columns?: FormColumnType[];
  /** Email to sned after form is submitted */
  email?: TextOrNullType;
  /**
   * Foreign Key to Model
   * @example md_rsu68aqjsbyqtl
   */
  fk_model_id?: string;
  /**
   * Source ID
   * @example md_rsu68aqjsbyqtl
   */
  source_id?: string;
  /**
   * The heading of the form
   * @example My Form
   */
  heading?: string;
  /**
   * Lock Type of this view
   * @example collaborative
   */
  lock_type?: 'collaborative' | 'locked' | 'personal';
  /** Logo URL */
  logo_url?: AttachmentResType;
  /** Meta Info for this view */
  meta?: MetaType;
  /** The numbers of seconds to redirect after form submission */
  redirect_after_secs?: StringOrNullType;
  /** URL to redirect after submission */
  redirect_url?: TextOrNullType;
  /** Auto-save in-progress form data to the visitor's browser localStorage. Restored on return; cleared on submit. */
  save_draft_to_browser?: BoolType;
  /** Show `Blank Form` after 5 seconds */
  show_blank_form?: BoolType;
  /**
   * The subheading of the form
   * @example My Form Subheading
   */
  subheading?: TextOrNullType;
  /** Show `Submit Another Form` button */
  submit_another_form?: BoolType;
  /** Custom message after the form is successfully submitted */
  success_msg?: TextOrNullType;
  /**
   * Form View Title
   * @example Form View 1
   */
  title?: string;
  /** Form start date. Before this date, the form shows a countdown and does not accept submissions. */
  starts_at?: StringOrNullType;
  /** Form expiration date. After this date, the form will no longer accept submissions. */
  expires_at?: StringOrNullType;
}

/**
 * Model for Form Update Request
 */
export interface FormUpdateReqType {
  /** Banner Image URL */
  banner_image_url?: AttachmentReqType | null;
  /** Email to sned after form is submitted */
  email?: TextOrNullType;
  /**
   * The heading of the form
   * @example My Form
   */
  heading?: string;
  /** Logo URL */
  logo_url?: AttachmentReqType | null;
  /** Meta Info for this view */
  meta?: MetaType;
  /** The numbers of seconds to redirect after form submission */
  redirect_after_secs?: StringOrNullType;
  /** URL to redirect after submission */
  redirect_url?: TextOrNullType;
  /** Auto-save in-progress form data to the visitor's browser localStorage. Restored on return; cleared on submit. */
  save_draft_to_browser?: BoolType;
  /** Show `Blank Form` after 5 seconds */
  show_blank_form?: BoolType;
  /**
   * The subheading of the form
   * @example My Form Subheading
   */
  subheading?: TextOrNullType;
  /** Show `Submit Another Form` button */
  submit_another_form?: BoolType;
  /** Custom message after the form is successfully submitted */
  success_msg?: TextOrNullType;
  /** Form start date. Before this date, the form shows a countdown and does not accept submissions. */
  starts_at?: StringOrNullType;
  /** Form expiration date. After this date, the form will no longer accept submissions. */
  expires_at?: StringOrNullType;
}

/**
 * Model for Form Column
 */
export interface FormColumnType {
  /** Unique ID */
  id?: IdType;
  /** Form Column Description */
  description?: TextOrNullType;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /** Foreign Key to View */
  fk_view_id?: IdType;
  /** Form Column Help Text (Not in use) */
  help?: TextOrNullType;
  /** Form Column Label */
  label?: TextOrNullType;
  /** Meta Info */
  meta?: MetaType;
  /**
   * The order among all the columns in the form
   * @example 1
   */
  order?: number;
  /**
   * Grid layout row grouping id. Columns sharing a row_id render on the same horizontal row (equal width). null means the field is solo / not grouped.
   * @example fr_12ab34cd
   */
  row_id?: string | null;
  /** Is this form column required in submission? */
  required?: BoolType;
  /** Is this column shown in Form? */
  show?: BoolType;
  /**
   * Indicates whether the 'Fill by scan' button is visible for this column or not.
   * @example true
   */
  enable_scanner?: BoolType;
  /** Form Column UUID (Not in use) */
  uuid?: StringOrNullType;
}

/**
 * Model for Form Column Request
 */
export interface FormColumnReqType {
  /** Form Column Description */
  description?: TextOrNullType;
  /** Form Column Help Text (Not in use) */
  help?: TextOrNullType;
  /** Form Column Label */
  label?: TextOrNullType;
  /** Meta Info */
  meta?: MetaType;
  /** The order among all the columns in the form */
  order?: number;
  /** Grid layout row grouping id. Columns sharing a row_id render on the same horizontal row (equal width). null means the field is solo / not grouped. */
  row_id?: string | null;
  /** Is this form column required in submission? */
  required?: BoolType;
  /** Is this column shown in Form? */
  show?: BoolType;
}

/**
 * Model for Formula
 */
export interface FormulaType {
  /** Error Message */
  error?: string;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /**
   * Formula with column ID replaced
   * @example CONCAT("FOO", {{cl_c5knoi4xs4sfpt}})
   */
  formula?: string;
  /**
   * Original Formula inputted in UI
   * @example CONCAT("FOO", {Title})
   */
  formula_raw?: string;
  /** Unique ID */
  id?: IdType;
  /** Parsed Formula Tree */
  parsed_tree?: any;
}

/**
 * Model for Button
 */
export interface ButtonType {
  /** Unique ID */
  id?: IdType;
  /** Whether button is webhook or url */
  type?: ButtonActionsType;
  /** Label of Button */
  label?: string;
  /** Button Theme */
  theme?: 'solid' | 'text' | 'light';
  /** Button color */
  color?:
    | 'brand'
    | 'red'
    | 'green'
    | 'maroon'
    | 'blue'
    | 'orange'
    | 'pink'
    | 'purple'
    | 'yellow'
    | 'gray';
  /** Button Icon */
  icon?: string;
  /**
   * Formula with column ID replaced
   * @example CONCAT("FOO", {{cl_c5knoi4xs4sfpt}})
   */
  formula?: string;
  /**
   * Original Formula inputted in UI
   * @example CONCAT("FOO", {Title})
   */
  formula_raw?: string;
  /** Error Message */
  error?: string;
  /** Parsed Formula Tree */
  parsed_tree?: object;
  /** Webhook ID */
  fk_webhook_id?: IdType;
  /** Script ID */
  fk_script_id?: IdType;
  /** Workflow ID */
  fk_workflow_id?: IdType;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /** Comma separated column ids to be updated with the generated value */
  output_column_ids?: string;
  /** Foreign key to AI integration */
  fk_integration_id?: string;
  /** AI model */
  model?: string;
  /** Visibility condition filters for the button */
  filters?: FilterType[];
}

/**
 * Model for Button Column Request
 */
export interface ButtonColumnReqType {
  /** Formula Title */
  title?: string;
  /** UI Data Type */
  uidt?: 'Formula';
  /** Whether button is webhook or url */
  type?: ButtonActionsType;
  /** Button Theme */
  theme?: 'solid' | 'text' | 'light';
  /** Button color */
  color?:
    | 'brand'
    | 'red'
    | 'green'
    | 'maroon'
    | 'blue'
    | 'orange'
    | 'pink'
    | 'purple'
    | 'yellow'
    | 'gray';
  /** Label of Button */
  label?: string;
  /** Button Icon */
  icon?: string;
  /** Webhook ID */
  fk_webhook_id?: IdType;
  /** Formula with column ID replaced */
  formula?: string;
  /** Original Formula inputted in UI */
  formula_raw?: string;
}

/**
 * Model for Formula Column Request
 */
export interface FormulaColumnReqType {
  /** Formula with column ID replaced */
  formula?: string;
  /** Original Formula inputted in UI */
  formula_raw?: string;
  /** Formula Title */
  title?: string;
  /** UI Data Type */
  uidt?: 'Formula';
}

/**
 * Model for Gallery
 */
export interface GalleryType {
  alias?: string;
  columns?: GalleryColumnType[];
  cover_image?: string;
  cover_image_idx?: number;
  /** Model for Bool */
  deleted?: BoolType;
  /** Foreign Key to Cover Image Column */
  fk_cover_image_col_id?: StringOrNullType;
  /** Foreign Key to Model */
  fk_model_id?: string;
  /** Foreign Key to View */
  fk_view_id?: string;
  lock_type?: 'collaborative' | 'locked' | 'personal';
  /** Model for Bool */
  next_enabled?: BoolType;
  /** Order of Gallery */
  order?: number;
  /** Model for Bool */
  prev_enabled?: BoolType;
  restrict_number?: string;
  restrict_size?: string;
  restrict_types?: string;
  title?: string;
}

/**
 * Model for Gallery Column
 */
export interface GalleryColumnType {
  fk_col_id?: string;
  fk_gallery_id?: string;
  help?: string;
  /** Unique ID */
  id?: IdType;
  label?: string;
}

/**
 * Model for Gallery View Update Request
 */
export interface GalleryUpdateReqType {
  /** The id of the column that contains the cover image */
  fk_cover_image_col_id?: StringOrNullType;
  /** Meta Info */
  meta?: MetaType;
}

/**
 * Model for Geo Location
 */
export interface GeoLocationType {
  /**
   * The latitude of the location
   * @format double
   * @example 18.52139
   */
  latitude?: number;
  /**
   * The longitude of the location
   * @format double
   * @example 179.87295
   */
  longitude?: number;
}

/**
 * Model for Grid
 */
export interface GridType {
  /** Unique ID */
  id?: IdType;
  /** Base ID */
  base_id?: IdType;
  /** Source ID */
  source_id?: IdType;
  /** Foreign Key to View */
  fk_view_id?: IdType;
  /**
   * Row Height
   * @example 1
   */
  row_height?: number;
  /** Meta info for Grid Model */
  meta?: MetaType;
  /** Grid View Columns */
  columns?: GridColumnType[];
}

/**
 * Model for Grid
 */
export interface GridCopyType {
  /** Unique ID */
  id?: IdType;
  /** Base ID */
  base_id?: IdType;
  /** Source ID */
  source_id?: IdType;
  /** Foreign Key to View */
  fk_view_id?: IdType;
  /**
   * Row Height
   * @example 1
   */
  row_height?: number;
  /** Meta info for Grid Model */
  meta?: MetaType;
  /** Grid View Columns */
  columns?: GridColumnType[];
}

/**
 * Model for Grid Column
 */
export interface GridColumnType {
  /** Unique ID */
  id?: IdType;
  /** Foreign Key to View */
  fk_view_id?: IdType;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /** Base ID */
  base_id?: IdType;
  /** Source ID */
  source_id?: IdType;
  /** Model for Bool */
  show?: BoolType;
  /**
   * Grid Column Order
   * @example 1
   */
  order?: number;
  /**
   * Column Width
   * @example 200px
   */
  width?: string;
  /** Column Help Text */
  help?: StringOrNullType;
  /** Group By */
  group_by?: BoolType;
  /**
   * Group By Order
   * @example 1
   */
  group_by_order?: number;
  /**
   * Group By Sort
   * @example asc
   */
  group_by_sort?: StringOrNullType;
  /** Whether this group-by is enabled. Disabled group-bys retain their config but are not applied. */
  group_by_enabled?: BoolType;
  /**
   * Aggregation Type
   * @example sum
   */
  aggregation?: StringOrNullType;
}

/**
 * Model for Grid Column Request
 */
export interface GridColumnReqType {
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  help?: string;
  /**
   * The label of the column
   * @example My Column
   */
  label?: string;
  /**
   * The width of the column
   * @pattern ^[0-9]+(px|%)$
   * @example 200px
   */
  width?: string;
  /** Group By */
  group_by?: BoolType;
  /**
   * Group By Order
   * @example 1
   */
  group_by_order?: any;
  /**
   * Group By Sort
   * @example asc
   */
  group_by_sort?: StringOrNullType;
  /** Whether this group-by is enabled. Disabled group-bys retain their config but are not applied. */
  group_by_enabled?: BoolType;
  /**
   * Aggregation
   * @example sum
   */
  aggregation?: StringOrNullType;
}

/**
 * Model for Grid View Update
 */
export interface GridUpdateReqType {
  /**
   * Row Height
   * @example 1
   */
  row_height?: number;
  /** Meta Info for grid view */
  meta?: MetaType;
}

/**
 * Comment-source webhook filters (only used when event = 'comment'). Stored as JSON on the hook.
 */
export interface CommentHookConfigType {
  /** Only fire for comments that @mention a user. */
  mention?: {
    enabled?: boolean;
    /** anyone = any mention; specific = only mentions of user_ids */
    scope?: 'anyone' | 'specific';
    user_ids?: string[];
  };
  /** Include or exclude comments authored by specific users (e.g. exclude API/automation accounts to prevent loops). */
  commenter?: {
    enabled?: boolean;
    mode?: 'include' | 'exclude';
    user_ids?: string[];
  };
}

/**
 * Model for Hook
 */
export interface HookType {
  /** Is the hook active? */
  active?: BoolType;
  /** Is the hook aysnc? */
  async?: BoolType;
  /**
   * Hook Description
   * @example This is my hook description
   */
  description?: string;
  /**
   * Environment for the hook
   * @example all
   */
  env?: string;
  /**
   * Event Type for the operation
   * @example after
   */
  event?: 'view' | 'field' | 'after' | 'before' | 'manual' | 'comment';
  /**
   * Foreign Key to Model
   * @example md_rsu68aqjsbyqtl
   */
  fk_model_id?: string;
  /** Unique ID */
  id?: IdType;
  /** Hook Notification including info such as type, payload, method, body, and etc */
  notification?: object | string;
  /**
   * Hook Operation
   * @example insert
   */
  operation?: (
    | 'insert'
    | 'update'
    | 'delete'
    | 'trigger'
    | 'added'
    | 'edited'
    | 'deleted'
    | 'resolved'
    | 'reopened'
  )[];
  /**
   * Retry Count
   * @example 10
   */
  retries?: number;
  /**
   * Retry Interval
   * @example 60000
   */
  retry_interval?: number;
  /**
   * Timeout
   * @example 60000
   */
  timeout?: number;
  /**
   * Hook Title
   * @example My Webhook
   */
  title?: string;
  /** Hook Type */
  type?: string;
  /**
   * Hook Version
   * @example v3
   */
  version?: 'v1' | 'v2' | 'v3';
  /** Is this hook only trigger when some fields are affected */
  trigger_field?: boolean;
  trigger_fields?: string[];
  /** Comment-source filters (mention / commenter). Only used when event = 'comment'. */
  comment_config?: CommentHookConfigType | null;
}

/**
 * Model for Hook
 */
export interface HookReqType {
  /** Is the hook active? */
  active?: BoolType;
  /** Is the hook aysnc? */
  async?: BoolType;
  /** Hook Description */
  description?: StringOrNullType;
  /**
   * Environment for the hook
   * @example all
   */
  env?: string;
  /**
   * Event Type for the operation
   * @example after
   */
  event: 'view' | 'field' | 'after' | 'before' | 'manual' | 'comment';
  /**
   * Foreign Key to Model
   * @example md_rsu68aqjsbyqtl
   */
  fk_model_id?: string;
  /** Unique ID */
  id?: IdType;
  /** Hook Notification including info such as type, payload, method, body, and etc */
  notification: object | string;
  /**
   * Hook Operation
   * @example insert
   */
  operation: (
    | 'insert'
    | 'update'
    | 'delete'
    | 'trigger'
    | 'added'
    | 'edited'
    | 'deleted'
    | 'resolved'
    | 'reopened'
  )[];
  /**
   * Retry Count
   * @example 10
   */
  retries?: number;
  /**
   * Retry Interval
   * @example 60000
   */
  retry_interval?: number;
  /**
   * Timeout
   * @example 60000
   */
  timeout?: number;
  /**
   * Hook Title
   * @example My Webhook
   */
  title: string;
  /** Hook Type */
  type?: string | null;
  /** Is this hook assoicated with some filters */
  condition?: BoolType;
  /** Is this hook only trigger when some fields are affected */
  trigger_field?: boolean;
  trigger_fields?: string[];
  /** Optional list of filter rows to attach to this hook in the same call. Useful for atomic save (one op = hook + filters) so undo restores both as one unit. */
  filters?: FilterReqType[];
  /** Comment-source filters (mention / commenter). Only used when event = 'comment'. */
  comment_config?: CommentHookConfigType | null;
}

/**
 * Model for Hook List
 */
export interface HookListType {
  /** List of hook objects */
  list: HookType[];
  /** Model for Paginated */
  pageInfo: PaginatedType;
}

/**
 * Model for Hook Log
 */
export interface HookLogType {
  /**
   * Unique Source ID
   * @example ds_jxuewivwbxeum2
   */
  source_id?: string;
  /** Hook Conditions */
  conditions?: string;
  /** Error */
  error?: StringOrNullType;
  /** Error Code */
  error_code?: StringOrNullType;
  /** Error Message */
  error_message?: StringOrNullType;
  /**
   * Hook Event
   * @example after
   */
  event?: 'field' | 'view' | 'after' | 'before' | 'manual' | 'comment';
  /**
   * Execution Time in milliseconds
   * @example 98
   */
  execution_time?: string;
  /** Foreign Key to Hook */
  fk_hook_id?: StringOrNullType;
  /** Unique ID */
  id?: StringOrNullType;
  /** Hook Notification */
  notifications?: string;
  /**
   * Hook Operation
   * @example insert
   */
  operation?:
    | 'insert'
    | 'update'
    | 'delete'
    | 'trigger'
    | 'added'
    | 'edited'
    | 'deleted'
    | 'resolved'
    | 'reopened';
  /**
   * Hook Payload
   * @example {"method":"POST","body":"{{ json data }}","headers":[{}],"parameters":[{}],"auth":"","path":"https://webhook.site/6eb45ce5-b611-4be1-8b96-c2965755662b"}
   */
  payload?: string;
  /**
   * Base ID
   * @example p_tbhl1hnycvhe5l
   */
  base_id?: string;
  /** Hook Response */
  response?: StringOrNullType;
  /** Is this testing hook call? */
  test_call?: BoolType;
  /** Who triggered the hook? */
  triggered_by?: StringOrNullType;
  /**
   * Hook Type
   * @example URL
   */
  type?: string;
}

/**
 * Model for Hook Log List
 */
export interface HookLogListType {
  /** List of hook objects */
  list: HookLogType[];
  /** Model for Paginated */
  pageInfo: PaginatedType;
}

/**
 * Model for Hook Test Request
 */
export interface HookTestReqType {
  /** Model for Hook */
  hook: HookReqType;
  /** Payload to be sent */
  payload: any;
}

/**
 * Model for ID
 */
export type IdType = string;

/**
 * Model for Kanban
 */
export interface KanbanType {
  /** Unique ID */
  id?: IdType;
  /** Grouping Field Column ID */
  fk_grp_col_id?: StringOrNullType;
  /** View ID */
  fk_view_id?: IdType;
  /** Cover Image Column ID */
  fk_cover_image_col_id?: StringOrNullType;
  /** Kanban Columns */
  columns?: KanbanColumnType[];
  /** Meta Info for Kanban */
  meta?: MetaType;
  /** Per-stack summary function (aggregation key) */
  summary_fn?: StringOrNullType;
  /** Per-stack summary calculation field */
  fk_summary_col_id?: StringOrNullType;
  /** Per-stack summary label ({ mode, text }) */
  summary_label?: MetaType;
  /** Per-stack summary colour rules ({ rules, default_color }) */
  summary_colors?: MetaType;
  /**
   * Kanban Title
   * @example My Kanban
   */
  title?: string;
}

/**
 * Model for Kanban Column
 */
export interface KanbanColumnType {
  /** Unique ID */
  id?: IdType;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /** Foreign Key to View */
  fk_view_id?: IdType;
  /**
   * Baes ID
   *
   */
  source_id?: IdType;
  /** Base ID */
  base_id?: IdType;
  /** Base ID */
  title?: string;
  /** Is this column shown? */
  show?: BoolType;
  /**
   * Column Order
   * @example 1
   */
  order?: number;
}

/**
 * Model for Kanban Update Request
 */
export interface KanbanUpdateReqType {
  /** Foreign Key to Grouping Field Column */
  fk_grp_col_id?: StringOrNullType;
  /** Foreign Key to Cover Image Column */
  fk_cover_image_col_id?: StringOrNullType;
  /** Meta Info */
  meta?: MetaType;
  /** Per-stack summary function (aggregation key) */
  summary_fn?: StringOrNullType;
  /** Per-stack summary calculation field */
  fk_summary_col_id?: StringOrNullType;
  /** Per-stack summary label ({ mode, text }) */
  summary_label?: MetaType;
  /** Per-stack summary colour rules ({ rules, default_color }) */
  summary_colors?: MetaType;
}

/**
 * Model for MCP Token
 */
export interface MCPTokenType {
  /** Unique ID */
  id?: string;
  /** Title of the MCP Token */
  title?: string;
  /** Order of the Script */
  order?: number;
  /** MCP Token */
  token?: string;
  /** Workspace ID */
  fk_workspace_id?: IdType;
  /** Base ID */
  base_id?: IdType;
  /** User ID of the creator */
  fk_user_id?: IdType;
  /** Last updated time */
  updated_at?: string;
  /** Creation time */
  created_at?: string;
}

/**
 * Model for Calendar
 */
export interface CalendarType {
  /** Unique ID */
  id?: IdType;
  /** View ID */
  fk_view_id?: IdType;
  /** Cover Image Column ID */
  fk_cover_image_col_id?: StringOrNullType;
  /** Calendar Columns */
  columns?: CalendarColumnType[];
  /** Calendar Date Range */
  calendar_range?: CalendarRangeType[];
  /** Meta Info for Kanban */
  meta?: MetaType;
  /**
   * Kanban Title
   * @example My Kanban
   */
  title?: string;
}

/**
 * Model for Calendar Column
 */
export interface CalendarColumnType {
  /** Unique ID */
  id?: IdType;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /** Foreign Key to View */
  fk_view_id?: IdType;
  /**
   * Baes ID
   *
   */
  source_id?: IdType;
  /** Base ID */
  base_id?: IdType;
  /** Base ID */
  title?: string;
  /** Is this column shown? */
  show?: BoolType;
  /** Is this column shown as bold? */
  bold?: BoolType;
  /** Is this column shown as italic? */
  italic?: BoolType;
  /** Is this column shown underlines? */
  underline?: BoolType;
  /**
   * Column Order
   * @example 1
   */
  order?: number;
}

/**
 * Model for Date Dependency
 */
export interface DateDependencyType {
  /** Unique identifier */
  id?: IdType;
  /** Foreign Key to Model (Table) */
  fk_model_id?: IdType;
  /** Foreign Key to start date Column */
  fk_start_date_field_id?: StringOrNullType;
  /** Foreign Key to end date Column */
  fk_end_date_field_id?: StringOrNullType;
  /** Foreign Key to duration Column */
  fk_duration_field_id?: StringOrNullType;
  /** Foreign Key to link-row Column used for predecessor/successor dependency */
  fk_dependency_linkrow_field_id?: StringOrNullType;
  /** Whether the linkrow field links to predecessors or successors */
  dependency_linkrow_role?: 'predecessors' | 'successors';
  /** Which date from predecessor drives which date in successor */
  dependency_connection_type?:
    | 'end-to-start'
    | 'end-to-end'
    | 'start-to-end'
    | 'start-to-start';
  /** Type of buffer between predecessor end and successor start */
  dependency_buffer_type?: 'flexible' | 'fixed' | 'none';
  /** Buffer in days between predecessor and successor */
  dependency_buffer_days?: number;
  /** Whether to include weekends in date calculations */
  include_weekends?: boolean;
  /** Whether the date dependency rule is active */
  is_active?: boolean;
}

/**
 * Request model for creating/updating Date Dependency
 */
export interface DateDependencyReqType {
  /** Foreign Key to start date Column */
  fk_start_date_field_id?: StringOrNullType;
  /** Foreign Key to end date Column */
  fk_end_date_field_id?: StringOrNullType;
  /** Foreign Key to duration Column */
  fk_duration_field_id?: StringOrNullType;
  /** Foreign Key to link-row Column */
  fk_dependency_linkrow_field_id?: StringOrNullType;
  dependency_linkrow_role?: 'predecessors' | 'successors';
  dependency_connection_type?:
    | 'end-to-start'
    | 'end-to-end'
    | 'start-to-end'
    | 'start-to-start';
  dependency_buffer_type?: 'flexible' | 'fixed' | 'none';
  /** @min 0 */
  dependency_buffer_days?: number;
  include_weekends?: boolean;
  is_active?: boolean;
}

/**
 * Model for Calendar Date Range
 */
export interface CalendarRangeType {
  /** Foreign Key to Column */
  fk_from_column_id?: IdType;
  /** Foreign Key to View */
  fk_view_id?: StringOrNullType;
  /** Label shown on the range's cards */
  label?: string | null;
}

/**
 * Model for Calendar Update Request
 */
export interface CalendarUpdateReqType {
  /** Foreign Key to Cover Image Column */
  fk_cover_image_col_id?: StringOrNullType;
  /**
   * Calendar Title
   * @example Calendar 01
   */
  title?: string;
  /** Calendar Columns */
  calendar_range?: CalendarRangeType[];
  /** Meta Info */
  meta?: MetaType;
}

/**
 * Model for Kanban Request
 */
export interface LicenseReqType {
  /**
   * The license key
   * @example 1234567890
   */
  key?: string;
}

/**
 * Model for LinkToAnotherColumn Request
 */
export interface LinkToAnotherColumnReqType {
  /** Foreign Key to child view */
  childViewId?: IdOrNullType;
  /** Foreign Key to chhild column */
  childId: IdType;
  /** Foreign Key to parent column */
  parentId: IdType;
  /** The title of the virtual column */
  title: string;
  /** The type of the relationship */
  type: 'bt' | 'hm' | 'mm' | 'om' | 'mo' | 'oo';
  /** Abstract type of the relationship */
  uidt: 'LinkToAnotherRecord' | 'Links';
  /** Is this relationship virtual? */
  virtual?: BoolType;
}

/**
 * Model for LinkToAnotherRecord
 */
export interface LinkToAnotherRecordType {
  deleted?: string;
  dr?: string;
  fk_child_column_id?: string;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  fk_index_name?: string;
  fk_relation_view_id?: string;
  fk_mm_child_column_id?: string;
  fk_mm_model_id?: string;
  fk_mm_parent_column_id?: string;
  fk_parent_column_id?: string;
  fk_related_model_id?: string;
  /** Unique ID */
  id?: IdType;
  order?: string;
  type?: string;
  ur?: string;
  /** Model for Bool */
  virtual?: BoolType;
  fk_related_base_id?: string;
  fk_mm_base_id?: string;
  base_id?: string;
  fk_related_source_id?: string;
  fk_mm_source_id?: string;
  version?: number;
  fk_display_value_column_id?: string | null;
}

/**
 * Model for Lookup
 */
export interface LookupType {
  /** Unique ID */
  id?: IdType;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /** Foreign Key to Lookup Column */
  fk_lookup_column_id?: IdType;
  /** Foreign Key to Relation Column */
  fk_relation_column_id?: IdType;
  /**
   * The order among the list
   * @example 1
   */
  order?: number;
  /** Error Message */
  error?: string;
}

/**
 * Model for Lookup Column Request
 */
export interface LookupColumnReqType {
  /** Foreign Key to Lookup Column */
  fk_lookup_column_id?: IdType;
  /** Foreign Key to Relation Column */
  fk_relation_column_id?: IdType;
  /**
   * Lookup Title
   * @example My Lookup
   */
  title?: string;
  /** UI DataType */
  uidt?: 'Lookup';
}

/**
 * Model for Map
 */
export interface MapType {
  /**
   * The ID of the source that this view belongs to
   * @example ds_g4ccx6e77h1dmi
   */
  source_id?: string;
  /** Columns in this view */
  columns?: MapColumnType[];
  /**
   * Foreign Key to GeoData Column
   * @example cl_8iw2o4ejzvdyna
   */
  fk_geo_data_col_id?: string;
  /**
   * Unique ID for Map
   * @example vw_qjt7klod1p9kyv
   */
  fk_view_id?: string;
  /** Meta data for this view */
  meta?: MetaType;
  /** The order of the map list */
  order?: number;
  /**
   * The ID of the base that this view belongs to
   * @example p_xm3thidrblw4n7
   */
  base_id?: string;
  /** To show this Map or not */
  show?: boolean;
  /**
   * Title of Map View
   * @example My Map
   */
  title?: string;
}

/**
 * Model for Map
 */
export interface MapUpdateReqType {
  /**
   * Foreign Key to GeoData Column
   * @example cl_8iw2o4ejzvdyna
   */
  fk_geo_data_col_id?: string;
  /** Meta data for this view */
  meta?: MetaType;
}

/**
 * Model for Map Column
 */
export interface MapColumnType {
  /**
   * The ID of the source that this map column belongs to
   * @example ds_g4ccx6e77h1dmi
   */
  source_id?: string;
  /**
   * Foreign Key to Column
   * @example cl_8iw2o4ejzvdyna
   */
  fk_column_id?: string;
  /**
   * Foreign Key to View
   * @example vw_qjt7klod1p9kyv
   */
  fk_view_id?: string;
  /**
   * Unique ID of Map Column
   * @example nc_46xcacqn4rc9xf
   */
  id?: string;
  /**
   * the order in the list of map columns
   * @example 1
   */
  order?: number;
  /**
   * The ID of the base that this map column belongs to
   * @example p_xm3thidrblw4n7
   */
  base_id?: string;
  /** Whether to show this column or not */
  show?: BoolType;
}

/**
 * Model for Meta
 */
export type MetaType = null | object | string;

/**
 * Model for ModelRoleVisibility
 */
export interface ModelRoleVisibilityType {
  source_id?: string;
  /** Model for Bool */
  disabled?: BoolType;
  fk_model_id?: string;
  fk_view_id?: string;
  /** Unique ID */
  id?: IdType;
  base_id?: string;
  role?: string;
}

/**
 * Model for Normal Column Request
 */
export interface NormalColumnRequestType {
  /** Is this column auto-incremented? */
  ai?: BoolType;
  /** Is this column auto-updated datetime field? */
  au?: BoolType;
  /** Column Comment */
  cc?: StringOrNullType;
  /** Column Default Value */
  cdf?: StringOrNullOrBooleanOrNumberType;
  /** Column Name */
  column_name?: string;
  /** Model for StringOrNull */
  csn?: StringOrNullType;
  /** Data Type */
  dt?: string;
  /** Data Type Extra */
  dtx?: StringOrNullType;
  /** Data Type Extra Precision */
  dtxp?: string | number | null;
  /** Data Type Extra Scale */
  dtxs?: StringOrNullType | number;
  /** Numeric Precision */
  np?: StringOrNullType | number;
  /** Numeric Scale */
  ns?: StringOrNullType | number;
  /** Is this column a primary key? */
  pk?: BoolType;
  /** Is this column a primary value? */
  pv?: BoolType;
  /** Is this column required? */
  rqd?: BoolType;
  /** Column Title */
  title: string;
  /** UI Data Type */
  uidt?:
    | 'Attachment'
    | 'AutoNumber'
    | 'Barcode'
    | 'Button'
    | 'Checkbox'
    | 'Collaborator'
    | 'Count'
    | 'CreatedTime'
    | 'Currency'
    | 'Date'
    | 'DateTime'
    | 'Decimal'
    | 'Duration'
    | 'Email'
    | 'Formula'
    | 'ForeignKey'
    | 'GeoData'
    | 'Geometry'
    | 'ID'
    | 'JSON'
    | 'LastModifiedTime'
    | 'LongText'
    | 'LinkToAnotherRecord'
    | 'Lookup'
    | 'MultiSelect'
    | 'Number'
    | 'Percent'
    | 'PhoneNumber'
    | 'Rating'
    | 'Rollup'
    | 'SingleLineText'
    | 'SingleSelect'
    | 'SpecificDBType'
    | 'Time'
    | 'URL'
    | 'Year'
    | 'QrCode'
    | 'Links'
    | 'User'
    | 'CreatedBy'
    | 'LastModifiedBy'
    | 'AI'
    | 'Order'
    | 'Deleted'
    | 'Meta'
    | 'Colour'
    | 'UUID';
  /** Is this column unique? */
  un?: BoolType;
  /** Is this column unique? */
  unique?: BoolType;
  /** Is this column readonly? */
  readonly?: BoolType;
}

/**
 * Model for Organisation User Update Request
 */
export interface OrgUserReqType {
  /** @format email */
  email?: string;
  /** Roles for the base user */
  roles?: 'org-level-creator' | 'org-level-viewer';
}

/**
 * Model for Paginated
 */
export interface PaginatedType {
  /** Is the current page the first page */
  isFirstPage?: boolean;
  /** Is the current page the last page */
  isLastPage?: boolean;
  /**
   * The current page
   * @example 1
   */
  page?: number;
  /**
   * The current offset and it will be present only when the page is not included
   * @example 1
   */
  offset?: number;
  /**
   * The number of records per page
   * @example 10
   */
  pageSize?: number;
  /**
   * The number of rows in the given result
   * @example 1
   */
  totalRows?: number;
}

/**
 * Model for Paginated
 */
export interface PaginatedV3Type {
  /** URL to access next page */
  next?: string;
  /** URL to access previous page */
  prev?: string;
  /** URL to access current page data with next set of nested fields data */
  nestedNext?: string;
  /** URL to access current page data with previous set of nested fields data */
  nestedPrev?: string;
}

/**
 * Model for Password
 * @example password123456789
 */
export type PasswordType = string;

/**
 * Model for Password Change Request
 */
export interface PasswordChangeReqType {
  /** Also revoke OAuth grants and the user's API, MCP and app tokens. Sessions are always ended. */
  disconnectApps?: boolean;
  currentPassword: string;
  newPassword: string;
}

/**
 * Model for Password Forgot Request
 */
export interface PasswordForgotReqType {
  /**
   * Email address of the user
   * @format email
   */
  email: string;
}

/**
 * Model for Password Reset Request
 */
export interface PasswordResetReqType {
  /** Also revoke OAuth grants and the user's API, MCP and app tokens. Sessions are always ended. */
  disconnectApps?: boolean;
  /**
   * New password
   * @example newpassword
   */
  password: string;
}

/**
 * Model for Plugin
 */
export interface PluginType {
  /** Is plguin active? */
  active?: BoolType;
  /**
   * Plugin Category
   * @example Storage
   */
  category?: string;
  /** Plugin Creator (Not in use) */
  creator?: string;
  /** Plugin Creator website (Not in use) */
  creator_website?: string;
  /**
   * Plugin Description
   * @example Amazon Simple Storage Service (Amazon S3) is an object storage service that offers industry-leading scalability, data availability, security, and performance.
   */
  description?: string;
  /** Documentation of plugin (Not in use) */
  docs?: string;
  /** Plugin Icon - IconMapKey. Takes priority over 'logo' if both are provided. */
  icon?: string;
  /** Unique ID */
  id?: IdType;
  /** Plugin Input */
  input?: StringOrNullType | number;
  /**
   * Plugin Input Schema
   *
   */
  input_schema?: string;
  /**
   * Plugin logo
   * @example plugins/s3.png
   */
  logo?: string;
  /** Plugin Price (Not in use) */
  price?: string;
  /** Plugin Rating (Not in use) */
  rating?: number;
  /**
   * Plugin Status
   * @example install
   */
  status?: string;
  /** Not in use */
  status_details?: string;
  /**
   * Plugin tags
   * @example Storage
   */
  tags?: string;
  /** Plugin Title */
  title?: string;
  /**
   * Plugin Version
   * @example 0.0.1
   */
  version?: string;
}

/**
 * Model for Plugin Request
 */
export interface PluginReqType {
  /** Is Plugin Active? */
  active?: BoolType;
  /** Plugin Input */
  input?: string | null;
}

/**
 * Model for Plugin Test Request
 */
export interface PluginTestReqType {
  /** Plugin Title */
  title: string;
  /** Plugin Input as JSON string */
  input: string | object;
  /** @example Email */
  category: string;
}

/**
 * Model for Base
 */
export interface BaseType {
  /** List of source models */
  sources?: SourceType[];
  /**
   * Primary Theme Color
   * @example #24716E
   */
  color?: string;
  /** Is the base deleted */
  deleted?: BoolType;
  /**
   * Base Description
   * @example This is my base description
   */
  description?: string;
  /**
   * Unique Base ID
   * @example p_124hhlkbeasewh
   */
  id?: string;
  /**
   * Workspace ID
   * @example ws_123456
   */
  fk_workspace_id?: string;
  /** Model for Bool */
  is_meta?: BoolType;
  /** Meta Info such as theme colors */
  meta?: MetaType;
  /** The order in base list */
  order?: number;
  /**
   * Base prefix. Used in XCDB only.
   * @example nc_vm5q__
   */
  prefix?: string;
  type?: 'database' | 'documentation' | 'dashboard';
  /** List of linked Database Projects that this base has access to (only used in Dashboard bases so far) */
  linked_db_projects?: BaseType[];
  status?: string;
  /**
   * Base Title
   * @example my-base
   */
  title?: string;
  /** ID of custom url */
  fk_custom_url_id?: StringOrNullType;
  /** List of permissions for the base */
  permissions?: {
    /** Permission id */
    id?: string;
    /** Permission entity */
    entity: string;
    /** ID of the entity */
    entity_id: string;
    /** Permission key */
    permission: string;
    /** Type of permission granted */
    granted_type: string;
    /** Role to which permission is granted */
    granted_role?: string | null;
    /** List of subjects (users or groups) for the permission */
    subjects?: {
      /** Type of the subject */
      type: 'user' | 'team' | 'appTeam' | 'agent';
      /** ID of the subject */
      id: string;
    }[];
  }[];
  /** Indicates if the base is an environment instance */
  is_lane_instance?: BoolType;
  /** Indicates if the base is a production base (has at least one environment instance derived from it) */
  has_lane_instances?: BoolType;
}

/**
 * Model for Base List
 */
export interface ProjectListType {
  /** List of Base Models */
  list: BaseType[];
  /** Pagination Info */
  pageInfo: PaginatedType;
}

/**
 * Model for Base Request
 */
export interface ProjectReqType {
  /** Array of Bases */
  sources?: BaseReqType[];
  /**
   * Primary Theme Color
   * @example #24716E
   */
  color?: string;
  /**
   * Base Description
   * @example This is my base description
   */
  description?: string;
  /**
   * Base Title
   * @example My Base
   */
  title: string;
  /**
   * Base Status
   * @example locked
   */
  status?: StringOrNullType;
  type?: 'database' | 'documentation' | 'dashboard';
  /** Base Meta */
  meta?: MetaType;
  /** Workspace ID */
  fk_workspace_id?: string;
}

/**
 * Model for Base Update Request
 */
export interface ProjectUpdateReqType {
  /**
   * Primary Theme Color
   * @example #24716E
   */
  color?: string;
  /** Base Meta */
  meta?: MetaType;
  /**
   * Base Title
   * @example My Base
   */
  title?: string;
  /**
   * Base Status
   * @example locked
   */
  status?: StringOrNullType;
  /**
   * The order of the list of projects.
   * @min 0
   * @example 1
   */
  order?: number;
}

/**
 * Model for Base User Request
 */
export interface ProjectUserReqType {
  /** Base User Email */
  email: string;
  /** Base User Role */
  roles:
    | 'no-access'
    | 'commenter'
    | 'editor'
    | 'guest'
    | 'owner'
    | 'viewer'
    | 'creator'
    | 'inherit';
}

/**
 * Model for Base User Request
 */
export interface ProjectUserUpdateReqType {
  /**
   * Base User Email
   * @format email
   */
  email?: string;
  /** Base User Role */
  roles:
    | 'no-access'
    | 'commenter'
    | 'editor'
    | 'guest'
    | 'owner'
    | 'viewer'
    | 'creator'
    | 'inherit';
}

/**
 * Model for Base User Meta Request
 */
export interface ProjectUserMetaReqType {
  /** Star Base */
  starred?: BoolType;
  /**
   * The order among the bases
   * @example 1
   */
  order?: number;
  /** Model for Bool */
  hidden?: BoolType;
}

/**
 * Model for Rollup
 */
export interface RollupType {
  /** Unique ID */
  id?: IdType;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /** Foreign to Relation Column */
  fk_relation_column_id?: IdType;
  /** Foreign to Rollup Column */
  fk_rollup_column_id?: IdType;
  /**
   * Rollup Function
   * @example count
   */
  rollup_function?:
    | 'count'
    | 'countAll'
    | 'min'
    | 'max'
    | 'avg'
    | 'sum'
    | 'countDistinct'
    | 'sumDistinct'
    | 'avgDistinct'
    | 'formula';
  /**
   * Formula over `values` (the linked records' values) when rollup_function is `formula`
   * @example SUM(values) * 1.1
   */
  rollup_formula?: string;
  /** Typed parse tree of rollup_formula */
  parsed_tree?: any;
  /** Error Message */
  error?: string;
  /** Resolved result type, set when the rollup returns a date (min/max over a Date, DateTime, CreatedTime or LastModifiedTime field). Read-only, not persisted. */
  result_uidt?: 'Date' | 'DateTime';
}

/**
 * Model for Rollup Column Request
 */
export interface RollupColumnReqType {
  /** Foreign Key to Relation Column */
  fk_relation_column_id?: IdType;
  /** Foreign Key to Rollup Column */
  fk_rollup_column_id?: IdType;
  /** Rollup Column Title */
  title?: string;
  /** Rollup Function */
  rollup_function?:
    | 'avg'
    | 'avgDistinct'
    | 'count'
    | 'countAll'
    | 'countDistinct'
    | 'max'
    | 'min'
    | 'sum'
    | 'sumDistinct'
    | 'formula';
  /**
   * Formula over `values` (the linked records' values), required when rollup_function is `formula`
   * @example SUM(values) * 1.1
   */
  rollup_formula?: string | null;
  /** UI DataType */
  uidt?: 'Rollup';
}

/**
 * Model for SelectOption
 */
export interface SelectOptionType {
  /** Unique ID */
  id?: IdType;
  /**
   * Option Title
   *
   * @example Option A
   */
  title?: string;
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /**
   * Option Color
   * @example #cfdffe
   */
  color?: string;
  /**
   * The order among the options
   * @example 1
   */
  order?: number;
}

/**
 * Model for SelectOptions
 */
export interface SelectOptionsType {
  /** Array of select options */
  options: SelectOptionType[];
}

/**
 * Model for Shared Base Request
 */
export interface SharedBaseReqType {
  /**
   * The role given the target user
   * @example viewer
   */
  roles?: 'commenter' | 'editor' | 'viewer';
}

/**
 * Model for Shared View
 */
export type SharedViewType = ViewType;

/**
 * Model for Shared View List
 */
export interface SharedViewListType {
  /** List of shared view objects */
  list: SharedViewType[];
  /** Paginated Info */
  pageInfo: PaginatedType;
}

/**
 * Model for Shared View Request
 */
export interface SharedViewReqType {
  /** Meta data passing to Shared View such as if download is allowed or not. */
  meta?: MetaType;
  /** Password to restrict access */
  password?: StringOrNullType;
  /** Custom URL path of the shared view; `null` removes it */
  custom_url_path?: StringOrNullType;
}

/**
 * Model for Signin Request
 */
export interface SignInReqType {
  /**
   * Email address of the user
   * @format email
   */
  email: string;
  /** Password of the user */
  password: string;
}

/**
 * Model for Signup Request
 */
export interface SignUpReqType {
  /**
   * Email address of the user
   * @format email
   * @example user@example.com
   */
  email: string;
  /**
   * Password of the user
   * @example password123456789
   */
  password: string;
  /** Model for StringOrNull */
  firstname?: StringOrNullType;
  /** Model for StringOrNull */
  lastname?: StringOrNullType;
  /** Sign Up Token. Used for invitation. */
  token?: StringOrNullType;
  /** Ignore Subscription */
  ignore_subscribe?: BoolType;
}

/**
 * Model for Sort
 */
export interface SortType {
  /** Unique ID */
  id?: IdType;
  /** Model for ID */
  fk_column_id?: IdType;
  /** Model for ID */
  fk_model_id?: IdType;
  /**
   * Source ID
   * @example ds_3l9qx8xqksenrl
   */
  source_id?: string;
  /**
   * Sort direction
   * @example desc
   */
  direction?: 'asc' | 'desc' | 'count-desc' | 'count-asc';
  /** @example 1 */
  order?: number;
  /**
   * Base ID
   * @example p_9sx43moxhqtjm3
   */
  base_id?: string;
  /** Foreign Key to List View Level */
  fk_level_id?: StringOrNullType;
  /** When set, scopes this sort to a lookup column (it orders that lookup's relation sub-query) instead of a view */
  fk_lookup_col_id?: StringOrNullType;
  /** How a SingleSelect field is ordered: `alphabetical` (default, by option text) or `option_order` (by the field's option order). Only SingleSelect fields support `option_order`. */
  order_by?: 'alphabetical' | 'option_order' | null;
  /** Whether this sort is enabled. Disabled sorts are skipped during evaluation. */
  enabled?: boolean | null;
}

/**
 * Model for Sort List
 */
export interface SortListType {
  /** List of Sort Objects */
  list: SortType[];
  /** Model for Paginated */
  pageInfo: PaginatedType;
}

/**
 * Model for Sort Request
 */
export interface SortReqType {
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /** Sort direction */
  direction?: 'asc' | 'desc';
  /** Foreign Key to List View Level */
  fk_level_id?: StringOrNullType;
  /** Whether this sort is enabled. Disabled sorts are skipped during evaluation. */
  enabled?: boolean | null;
  /** How a SingleSelect field is ordered: `alphabetical` (default, by option text) or `option_order` (by the field's option order). Only SingleSelect fields support `option_order`. */
  order_by?: 'alphabetical' | 'option_order' | null;
  /** The order in which the sort is applied relative to other sorts on the view. */
  order?: number | null;
}

/**
 * Model for TextOrNull
 */
export type TextOrNullType = string | null;

/**
 * Model for CalendarRangeOrNull
 * @example [{"id":"kvc_2skkg5mi1eb37f","fk_from_column_id":"cl_hzos4ghyncqi4k","fk_to_column_id":"cl_hzos4ghyncqi4k","fk_view_id":"vw_wqs4zheuo5lgdy","label":"string"}]
 */
export type CalendarRangeOrNullType = null | CalendarRangeType[];

/**
 * Model for StringOrNull
 */
export type StringOrNullType = string | null;

/**
 * Model for StringOrNullOrBooleanOrNumber
 */
export type StringOrNullOrBooleanOrNumberType =
  | string
  | null
  | boolean
  | number;

/**
 * Model for IdOrNull
 */
export type IdOrNullType = IdType | null;

/**
 * Model for Table
 */
export interface TableType {
  /** Unique Source ID */
  source_id?: string;
  /** ID of the base-level section this table is grouped under, if any */
  fk_base_section_id?: string | null;
  /** Date dependency rule for this table */
  date_dependency?: DateDependencyType | null;
  /** The columns included in this table */
  columns?: ColumnType[];
  /** Column Models grouped by IDs */
  columnsById?: Record<string, any>;
  /** Hash of columns */
  columnsHash?: string;
  /** Model for Bool */
  deleted?: BoolType;
  /** Is this table enabled? */
  enabled?: BoolType;
  /** Unique Table ID */
  id?: string;
  /** Meta Data */
  meta?: MetaType;
  /** Is this table used for M2M */
  mm?: BoolType;
  /** The order of the list of tables */
  order?: number;
  /** Currently not in use */
  pinned?: BoolType;
  /** Unique Base ID */
  base_id?: string;
  /** Table Description */
  description?: TextOrNullType;
  /** Table Name. Prefix will be added for XCDB bases. */
  table_name?: string;
  /** Currently not in use */
  tags?: StringOrNullType;
  /** Table Title */
  title: string;
  /** Table Type */
  type?: string;
  /** Is this table synced? */
  synced?: BoolType;
  /** Is record trash disabled for this table? */
  trash_disabled?: BoolType;
  /** Custom trash retention period in days. null = use default. */
  trash_retention_days?: number | null;
}

/**
 * Model for Table List
 */
export interface TableListType {
  /** List of table objects */
  list: TableType[];
  /** Paginated Info */
  pageInfo: PaginatedType;
}

/**
 * Model for Table Request
 */
export interface TableReqType {
  /** The column models in this table */
  columns: NormalColumnRequestType[];
  /** Table description */
  description?: TextOrNullType;
  /** the meta data for this table */
  meta?: MetaType;
  /**
   * The order of table list
   * @example 1
   */
  order?: number;
  /**
   * Table name
   * @example my_table
   */
  table_name?: string;
  /**
   * Table title
   * @example My Table
   */
  title: string;
}

/**
 * Model for User
 */
export interface UserType {
  /** Unique identifier for the given user. */
  id: string;
  /** @format email */
  email: string;
  roles?: string;
  /** Set to true if the user's email has been verified. */
  email_verified: boolean;
  /**
   * The date that the user was created.
   * @format date
   */
  created_at?: string;
  /**
   * The date that the user was created.
   * @format date
   */
  updated_at?: string;
  display_name?: string;
  user_name?: string;
  bio?: string;
  location?: string;
  website?: string;
  avatar?: string;
  is_new_user?: boolean;
  /** Access token version */
  token_version?: string;
  /** Set to true when the user has been blocked by an administrator. */
  blocked?: boolean;
  /** Operator-facing reason a user was blocked. Never echoed to the blocked user. */
  blocked_reason?: string;
  /** Meta data for user */
  meta?: MetaType;
}

/**
 * How a user left the first-run onboarding, and what they answered
 */
export interface UserOnboardingReqType {
  /**
   * Which onboarding flow asked; the keys in `answers` depend on it.
   * @min 1
   * @max 1000
   */
  version: number;
  skipped: boolean;
  /**
   * Seconds from opening the flow to leaving it.
   * @min 0
   * @max 2147483647
   */
  time_taken?: number;
  answers?: Record<string, string>;
}

/**
 * Model for User Info
 */
export interface UserInfoType {
  /**
   * User Email
   * @format email
   */
  email?: string;
  /** Set to true if the user's email has been verified. */
  email_verified?: boolean;
  /** The firstname of the user */
  firstname?: string;
  /** User ID */
  id?: string;
  /** The lastname of the user */
  lastname?: string;
  /** The roles of the user */
  roles?: any;
  /** The base roles of the user */
  base_roles?: any;
  /** The workspace roles of the user */
  workspace_roles?: any;
}

/**
 * Model for User List
 */
export interface UserListType {
  /** List of user objects */
  list: UserType[];
  /** Paginated Info */
  pageInfo: PaginatedType;
}

/**
 * Model for View
 */
export interface ViewType {
  /** Unique Source ID */
  source_id?: IdType;
  /** Unique Model ID */
  fk_model_id: IdType;
  /** Unique ID for View */
  id?: IdType;
  /** Lock Type of the view */
  lock_type?: 'collaborative' | 'locked' | 'personal';
  /** Meta data for this view */
  meta?: MetaType;
  /** The rder of the list of views */
  order?: number;
  /** View Description */
  description?: TextOrNullType;
  /** Password for protecting the view */
  password?: StringOrNullType;
  /** Unique Base ID */
  base_id?: IdType;
  /** If this view is shown? */
  show: BoolType;
  /** Should show system fields in this view? */
  show_system_fields?: BoolType;
  /** View Title */
  title: string;
  /** View Type */
  type: number;
  /** UUID of the view */
  uuid?: StringOrNullType;
  /** Associated View Model */
  view?:
    | FormType
    | GalleryType
    | GridType
    | KanbanType
    | MapType
    | CalendarType
    | ListType
    | (FormType &
        GalleryType &
        GridType &
        KanbanType &
        MapType &
        CalendarType &
        ListType);
  /** ID of view owner user */
  owned_by?: IdType;
  /** Whether this view can be used as a source for internal sync. */
  allow_sync?: BoolType;
  /** The row coloring mode whether it is select, condition or not set */
  row_coloring_mode?: 'filter' | 'select';
  /** ID of custom url */
  fk_custom_url_id?: StringOrNullType;
}

/**
 * Model for View List
 */
export interface ViewListType {
  /** List of view objects */
  list: ViewType[];
  /** Paginated Info */
  pageInfo: PaginatedType;
}

/**
 * Model for View Create Request
 */
export interface ViewCreateReqType {
  /**
   * View Title
   * @example My View
   */
  title: string;
  /** View Type */
  type?: number;
  /** ID of view to be copied from. Used in Copy View. */
  copy_from_id?: StringOrNullType;
  /** Foreign Key to Grouping Column. Used in creating Kanban View. */
  fk_grp_col_id?: StringOrNullType;
  /** Foreign Key to Geo Data Column. Used in creating Map View. */
  fk_geo_data_col_id?: StringOrNullType;
  /** Calendar Range or Null */
  calendar_range?: CalendarRangeOrNullType;
  /**
   * Description of the view.
   * @example This is a grid view.
   */
  description?: TextOrNullType;
  /**
   * Lock type of View. Applied as the initial mode on create.
   * @example collaborative
   */
  lock_type?: 'collaborative' | 'locked' | 'personal';
}

/**
 * Model for View Update Request
 */
export interface ViewUpdateReqType {
  /**
   * View Title
   * @example Grid View 1
   */
  title?: string;
  /**
   * Description of the view.
   * @example This is a grid view.
   */
  description?: TextOrNullType;
  /**
   * View UUID. Used in Shared View.
   * @example e2457bbf-e29c-4fec-866e-fe3b01dba57f
   */
  uuid?: string;
  /**
   * View Password. Used in Shared View.
   * @example password123
   */
  password?: string;
  /**
   * Lock type of View.
   * @example collaborative
   */
  lock_type?: 'collaborative' | 'locked' | 'personal';
  /** Meta info used in View. */
  meta?: MetaType;
  /**
   * The order of the list of views.
   * @min 0
   * @example 1
   */
  order?: number;
  /** Should this view show system fields? */
  show_system_fields?: BoolType;
  /** ID of view owner user */
  owned_by?: IdType;
  /** Whether this view can be used as a source for internal sync. */
  allow_sync?: BoolType;
}

/**
 * Model for View Column Update Request. Applies `show` and `order` (plus `underline`/`bold`/`italic` on calendar, timeline and gantt views, and `group_by`/`group_by_order`/`group_by_sort`/`group_by_enabled` on gallery views). On a grid, `width` and the `group_by*` properties are ignored; use the Grid Column Update endpoint (`PATCH /api/v1/db/meta/grid-columns/{columnId}`) for those.
 */
export interface ViewColumnUpdateReqType {
  /** View Title */
  show?: BoolType;
  /**
   * The order of the list of views.
   * @min 0
   * @example 1
   */
  order?: number;
  /** Gallery only: group by this column */
  group_by?: BoolType;
  /**
   * Gallery only: position of this column among the group-bys
   * @example 1
   */
  group_by_order?: number | null;
  /**
   * Gallery only: group order
   * @example asc
   */
  group_by_sort?: 'asc' | 'desc' | 'count-asc' | 'count-desc' | null;
  /** Gallery only: whether this group-by is applied. Disabled group-bys keep their config. */
  group_by_enabled?: BoolType;
}

/**
 * Model for View Column Request
 */
export interface ViewColumnReqType {
  /** Foreign Key to Column */
  fk_column_id?: IdType;
  /** View Title */
  show?: BoolType;
  /**
   * The order of the list of views.
   * @min 0
   * @example 1
   */
  order?: number;
}

/**
 * Model for Visibility Rule Request
 */
export type VisibilityRuleReqType = {
  id?: string | null;
  disabled?: {
    /** Model for Bool */
    commenter?: BoolType;
    /** Model for Bool */
    creator?: BoolType;
    /** Model for Bool */
    editor?: BoolType;
    /** Model for Bool */
    guest?: BoolType;
    /** Model for Bool */
    owner?: BoolType;
    /** Model for Bool */
    viewer?: BoolType;
  };
}[];

export interface WebhookType {
  id?: string;
  title?: string;
  type?: string;
}

export interface ProjectInviteEventType {
  /** The ID of the user who receives the base invite */
  fk_user_id: string;
  /** The type of event, which should be set to 'PROJECT_INVITE' */
  type: string;
  body: {
    /** The ID of the base being invited to */
    base: {
      /** The ID of the base being invited to */
      id: string;
      /** The title of the base being invited to */
      title: string;
      /** The type of the base being invited to */
      type: string;
    };
    user: {
      /** The ID of the user who invited to the base */
      id: string;
      /** The email address of the user who invited to the base */
      email: string;
      /** The display name of the user who invited to the base */
      display_name?: string;
    };
  };
}

export interface WelcomeEventType {
  /** The ID of the user receiving the welcome message */
  fk_user_id: string;
  /** The type of event, which should be set to 'WELCOME' */
  type: string;
  /** An empty object */
  body: object;
}

export type NotificationType = {
  /** Unique ID */
  id?: IdType;
  /** Whether the notification has been read by the user */
  is_read?: boolean;
  /** Whether the notification has been deleted by the user */
  is_deleted?: boolean;
  /** Type of notification */
  type?: string;
  updated_at?: any;
  created_at?: any;
} & (ProjectInviteEventType | WelcomeEventType);

/**
 * Model for Notification List
 */
export interface NotificationListType {
  /** List of notification objects */
  list: NotificationType[];
  /** Model for Paginated */
  pageInfo: PaginatedType;
}

export interface NotificationUpdateType {
  is_read?: boolean;
}

export interface UserFieldRecordType {
  id: string;
  display_name?: string;
  email: string;
  deleted?: boolean;
  /** Meta data for user */
  meta?: MetaType;
}

export type NestedListCopyPasteOrDeleteAllReqType = {
  operation: 'copy' | 'paste' | 'deleteAll';
  rowId: string;
  columnId: string;
  fk_related_model_id: string;
}[];

export type NestedBulkLinkByDisplayValueReqType = {
  columnId: string;
  rowId: string;
  displayValues: string[];
}[];

/**
 * Model for Kanban Column Request
 */
export interface KanbanColumnReqType {
  /** Title */
  title?: string;
  /** Is this column shown? */
  show?: BoolType;
  /**
   * Column Order
   * @example 1
   */
  order?: number;
}

/**
 * Model for Gallery Column Request
 */
export interface GalleryColumnReqType {
  /** Show */
  show?: BoolType;
  /**
   * Order
   * @example 1
   */
  order?: number;
  /** Group By */
  group_by?: BoolType;
  /**
   * Group By Order
   * @example 1
   */
  group_by_order?: number | null;
  /**
   * Group By Sort
   * @example asc
   */
  group_by_sort?: 'asc' | 'desc' | 'count-asc' | 'count-desc' | null;
  /** Whether this group-by is enabled. Disabled group-bys retain their config but are not applied. */
  group_by_enabled?: BoolType;
}

/**
 * Model for Calendar Column Request
 */
export interface CalendarColumnReqType {
  /** Is this column shown? */
  show?: BoolType;
  /** Is this column shown as bold? */
  bold?: BoolType;
  /** Is this column shown as italic? */
  italic?: BoolType;
  /** Is this column shown underlines? */
  underline?: BoolType;
  /**
   * Column Order
   * @example 1
   */
  order?: number;
}

export interface ErrorReportReqType {
  errors?: {
    message?: string;
    stack?: string;
  }[];
  extra?: object;
}

/**
 * Model for Comment
 */
export interface CommentType {
  /** Unique ID */
  id?: IdType;
  /**
   * Row ID
   * @example rec0Adp9PMG9o7uJy
   */
  row_id?: string;
  /**
   * Comment
   * @example This is a comment
   */
  comment?: string;
  /**
   * Created By User ID
   * @example usr0Adp9PMG9o7uJy
   */
  created_by?: IdType;
  /**
   * Created By User Email
   * @example xxx@nocodb.com
   */
  created_by_email?: string;
  /**
   * Resolved By User ID
   * @example usr0Adp9PMG9o7uJy
   */
  resolved_by?: IdType;
  /**
   * Resolved By User Email
   * @example xxx@nocodb.com
   */
  resolved_by_email?: string;
  /**
   * Parent Comment ID
   * @example cmt043cx4r30343ff
   */
  parent_comment_id?: IdType;
  /**
   * Field the comment is about; null = the whole record
   * @example cl_8iw2o4ejzvdyna
   */
  fk_column_id?: string | null;
  /**
   * Source ID
   * @example src0Adp9PMG9o7uJy
   */
  source_id?: IdType;
  /**
   * Base ID
   * @example bas0Adp9PMG9o7uJy
   */
  base_id?: IdType;
  /**
   * Model ID
   * @example mod0Adp9PMG9o7uJy
   */
  fk_model_id?: IdType;
  /**
   * Created At
   * @example 2020-05-20T12:00:00.000000Z
   */
  created_at?: string;
  /**
   * Updated At
   * @example 2020-05-20T12:00:00.000000Z
   */
  updated_at?: string;
  /** Whether the comment has been deleted by the user or not */
  is_deleted?: boolean;
  /** Files attached to the comment */
  attachments?: AttachmentType[];
  /** Meta info for the comment (e.g. image annotation anchor) */
  meta?: MetaType;
}

/**
 * Model for User Comment Notification Preference
 */
export interface UserCommentNotificationPreferenceType {
  /** Unique ID */
  id?: IdType;
  /** User ID */
  row_id?: string;
  /** User ID */
  user_id?: IdType;
  /**
   * Source ID
   * @example src0Adp9PMG9o7uJy
   */
  source_id?: IdType;
  /**
   * Base ID
   * @example bas0Adp9PMG9o7uJy
   */
  base_id?: IdType;
  /**
   * Model ID
   * @example mod0Adp9PMG9o7uJy
   */
  fk_model_id?: IdType;
  /** Comment notification preference for the record */
  preferences?: 'all' | 'mentions';
  /** Created At */
  created_at?: string;
  /** Updated At */
  updated_at?: string;
}

/**
 * Model for Comment Reactions
 */
export interface CommentReactionsType {
  /** Unique ID */
  id?: IdType;
  /** Row ID */
  row_id?: string;
  /** Comment ID */
  comment_id?: IdType;
  /** Reaction */
  reaction?: string;
  /** User ID */
  user_id?: IdType;
  /**
   * Source ID
   * @example src0Adp9PMG9o7uJy
   */
  source_id?: IdType;
  /**
   * Base ID
   * @example bas0Adp9PMG9o7uJy
   */
  base_id?: IdType;
  /**
   * Model ID
   * @example mod0Adp9PMG9o7uJy
   */
  fk_model_id?: IdType;
  /** Created At */
  created_at?: string;
  /** Updated At */
  updated_at?: string;
}

export interface ExtensionType {
  /** Unique ID */
  id?: IdType;
  /** Unique Base ID */
  base_id?: IdType;
  /** Unique User ID */
  fk_user_id?: IdType;
  /** Extension ID */
  extension_id?: string;
  /** Extension Title */
  title?: string;
  /** Key Value Store for the extension */
  kv_store?: MetaType;
  /** Meta data for the extension */
  meta?: MetaType;
  /** Order of the extension */
  order?: number;
}

/**
 * Model for Snapshot
 */
export interface SnapshotType {
  /** Unique ID */
  id?: IdType;
  /** Title of the Snapshot */
  title?: string;
  /** Foreign Key to Base */
  base_id?: IdType;
  /** Foreign Key to Snapshot Base */
  snapshot_base_id?: IdType;
  /** Foreign Key to Workspace */
  fk_workspace_id?: IdType;
  /**
   * Date of creation
   * @format date
   */
  created_at?: string;
  /** User ID of the creator */
  created_by?: IdType;
  /** Status of the Snapshot */
  status?: string;
  /** Whether the snapshot was created by a schedule */
  is_auto?: BoolType;
}

/**
 * Model for Snapshot Schedule
 */
export interface SnapshotScheduleType {
  /** Unique ID */
  id?: IdType;
  /** Foreign Key to Base */
  base_id?: IdType;
  /** Foreign Key to Workspace */
  fk_workspace_id?: IdType;
  /** Whether the schedule is active */
  enabled?: BoolType;
  /** Schedule frequency preset or custom cron */
  frequency?: 'daily' | 'weekly' | 'monthly' | 'cron';
  /** Frequency-specific configuration */
  config?: {
    /** Time of day HH:mm (daily/weekly/monthly) */
    time?: string;
    /** Day of week 0-6, Sunday=0 (weekly) */
    dayOfWeek?: number;
    /** Day of month 1-31 (monthly) */
    dayOfMonth?: number;
    /** Custom cron expression (cron frequency) */
    cron?: string;
  };
  /** IANA timezone the schedule is evaluated in */
  timezone?: string;
  /** Normalized cron expression (server-computed) */
  cron_expression?: string;
  /** Retention: number of automatic snapshots to keep */
  keep_last?: number;
  /** Retention: delete automatic snapshots older than this many days */
  delete_after_days?: number;
  /** Next scheduled run time (ISO, UTC) */
  next_run_at?: string;
  /** Last scheduled run time (ISO, UTC) */
  last_run_at?: string;
  /** User ID of the creator */
  created_by?: IdType;
  /**
   * Date of creation
   * @format date
   */
  created_at?: string;
  /**
   * Date of last update
   * @format date
   */
  updated_at?: string;
}

/**
 * Model for Script
 */
export interface ScriptType {
  /** Unique ID */
  id?: string;
  /** Title of the Script */
  title?: string;
  /** Description of the Script */
  description?: string;
  /** Meta data for the Script */
  meta?: object;
  /** Config for the Script */
  config?: object;
  /** Order of the Script */
  order?: number;
  /** ID of the automation folder this script is grouped under, if any */
  fk_automation_section_id?: string | null;
  /** Base ID */
  base_id?: IdType;
  /** Workspace ID */
  fk_workspace_id?: IdType;
  /** User ID of the creator */
  created_by?: IdType;
  /** Code of the script */
  script?: string;
  /** Last updated time */
  updated_at?: string;
  /** Creation time */
  created_at?: string;
}

/**
 * A workflow run stored in the step format (`version: 2`), as the run list, run get and socket messages return it. Runs without `version` keep their state in `execution_data`.
 */
export interface WorkflowRunType {
  id: string;
  version: number;
  workflow_id: string;
  fk_workflow_id?: string;
  status: string;
  finished?: boolean;
  started_at?: string | null;
  finished_at?: string | null;
  resume_at?: string | null;
  duration_ms?: number | null;
  trigger?: object | null;
  error?: object | null;
  skip_reason?: string | null;
  skipped_count?: number | null;
  last_seq: number;
  current_node_id?: string | null;
  current_node_started_at?: number | null;
  active_loops?: object[];
  pending_retry?: object | null;
  awaiting_run?: object | null;
  hold?: object | null;
  workflow_data?: object;
}

/**
 * One step of a version-2 run; `parent_id` is the loop step whose iteration holds it.
 */
export interface WorkflowRunStepType {
  id: string;
  seq: number;
  node_id: string;
  parent_id?: string | null;
  iteration?: number | null;
  status: string;
  started_at?: number | null;
  ended_at?: number | null;
  input?: any;
  output?: any;
  error?: string | null;
  child_count: number;
}

export interface WorkflowRunStepListType {
  list: WorkflowRunStepType[];
  next_after_seq: number | null;
}

/**
 * The `data` of one event of a run's stream (`GET /api/v2/internal/{workspaceId}/{baseId}/workflows/{workflowId}/executions/{executionId}/stream`). `step` events carry the step's seq as the event id; `heartbeat` carries none, so Last-Event-ID stays on the last step.
 */
export type WorkflowRunStreamEventType =
  | {
      type: any;
      seq: number;
      /** One step of a version-2 run; `parent_id` is the loop step whose iteration holds it. */
      step: WorkflowRunStepType;
    }
  | {
      type: any;
      seq: number;
      run: object;
    }
  | {
      type: any;
      seq: number;
      /** A workflow run stored in the step format (`version: 2`), as the run list, run get and socket messages return it. Runs without `version` keep their state in `execution_data`. */
      run: WorkflowRunType;
    }
  | {
      type: any;
      seq: number;
      /**
       * Server time
       * @format date-time
       */
      at: string;
    };

/**
 * Model for Workflow
 */
export interface WorkflowType {
  /** Unique ID */
  id?: string;
  /** Title of the Workflow */
  title?: string;
  /** Description of the Workflow */
  description?: string;
  /** Base ID */
  base_id?: IdType;
  /** Workspace ID */
  fk_workspace_id?: IdType;
  /** Whether the workflow is enabled */
  enabled?: boolean;
  /** Nodes configuration for the workflow workflow */
  nodes?: MetaType;
  /** Edges configuration for the workflow workflow */
  edges?: MetaType;
  /** Meta data for the Workflow */
  meta?: MetaType;
  /** Draft data for the Workflow */
  draft?: {
    /** Nodes configuration for the draft workflow */
    nodes?: MetaType;
    /** Edges configuration for the draft workflow */
    edges?: MetaType;
  };
  /** The order of the workflow in the list */
  order?: number;
  /** Revision of the draft; send it back on a draft save to be refused (409) if it changed since */
  draft_revision?: number;
  /** ID of the automation folder this workflow is grouped under, if any */
  fk_automation_section_id?: string | null;
  /** Latest run of the workflow (runs the trigger filtered out are ignored); list responses only */
  last_run?: {
    /** Run status */
    status?: string;
    /** When the run was created */
    at?: string;
  } | null;
  /** Last updated time */
  updated_at?: string;
  /** Creation time */
  created_at?: string;
  /** User ID of the creator */
  created_by?: IdType;
  /** User ID of the last updated user */
  updated_by?: IdType;
}

export interface ExtensionReqType {
  /** Extension Title */
  title?: string;
  /** Extension ID */
  extension_id?: string;
  /** Key Value Store for the extension */
  kv_store?: MetaType;
  /** Meta data for the extension */
  meta?: MetaType;
  /** Order of the extension */
  order?: number;
}

export interface AIRecordType {
  /** Value */
  value?: string;
  /** Last Modified By User ID */
  lastModifiedBy?: IdType;
  /** Last Modified Time */
  lastModifiedTime?: string;
  /** Is any referenced value updated? */
  isStale?: boolean;
  /** Is edited by AI? */
  isAiEdited?: boolean;
}

export enum ButtonActionsType {
  Webhook = 'webhook',
  Url = 'url',
  Ai = 'ai',
  Script = 'script',
  Workflow = 'workflow',
}

/**
 * Model for Custom Url
 */
export interface CustomUrlType {
  /** Id associated to the Custom url */
  id?: string;
  /** Workspace ID */
  fk_workspace_id?: string;
  /** Dashboard ID */
  fk_dashboard_id?: string;
  /** Base ID */
  base_id?: string;
  /** Model ID */
  fk_model_id?: string;
  /** View ID */
  view_id?: string;
  /** Original url used for redirection purpose */
  original_path?: string;
  /** Custom url path */
  custom_path?: string;
}

/**
 * Model for List View Level
 */
export interface ListViewLevelType {
  /** Unique ID for Level */
  id?: string;
  /** Foreign Key to View */
  fk_view_id?: string;
  /** Level number (1, 2, or 3) */
  level?: number;
  /** Foreign Key to Model (table) for this level */
  fk_model_id?: string;
  /** Foreign Key to Link Column connecting levels */
  fk_link_column_id?: string;
  /** Enable nested records (Level 1 only) */
  enable_nested_records?: BoolType;
  /** Foreign Key to Self-Link Column */
  fk_self_link_column_id?: string;
  /** Wrap column headers in this level */
  wrap_headers?: BoolType;
  /** Meta data for this level */
  meta?: MetaType;
}

/**
 * Model for List View
 */
export interface ListType {
  /** The ID of the source that this view belongs to */
  source_id?: string;
  /** Columns in this view */
  columns?: ListColumnType[];
  /** Foreign Key to View */
  fk_view_id?: string;
  /** Meta data for this view */
  meta?: MetaType;
  /** The order of the list */
  order?: number;
  /** The ID of the base that this view belongs to */
  base_id?: string;
  /** To show this view or not */
  show?: boolean;
  /** Title of List View */
  title?: string;
  /** Show empty parent sections */
  show_empty_parents?: BoolType;
  /** Row height for this list view */
  row_height?: number;
  /** Foreign Key to Prefix Column */
  fk_prefix_column_id?: StringOrNullType;
  /** Levels configuration for this list view */
  levels?: ListViewLevelType[];
}

/**
 * Model for List Column
 */
export interface ListColumnType {
  /** The ID of the source */
  source_id?: string;
  /** Foreign Key to Column */
  fk_column_id?: string;
  /** Foreign Key to View */
  fk_view_id?: string;
  /** Foreign Key to Level */
  fk_level_id?: string;
  /** Unique ID of List Column */
  id?: string;
  /** The order in the list of columns */
  order?: number;
  /** The ID of the base */
  base_id?: string;
  /** Whether to show this column or not */
  show?: number;
  /** Column width */
  width?: string;
}

/**
 * Model for List View Update Request
 */
export interface ListUpdateReqType {
  /** Meta data for this view */
  meta?: MetaType;
  /** Show empty parent sections */
  show_empty_parents?: BoolType;
  /** Row height for this list view */
  row_height?: number;
  /** Foreign Key to Prefix Column */
  fk_prefix_column_id?: StringOrNullType;
  /** Levels configuration for this list view */
  levels?: ListViewLevelReqType[];
}

/**
 * Model for List View Level Request
 */
export interface ListViewLevelReqType {
  /** Level number (1, 2, or 3) */
  level: number;
  /** Foreign Key to Model (table) for this level */
  fk_model_id: string;
  /** Foreign Key to Link Column */
  fk_link_column_id?: StringOrNullType;
  /** Model for Bool */
  enable_nested_records?: BoolType;
  /** Foreign Key to Self-Link Column */
  fk_self_link_column_id?: StringOrNullType;
  /** Wrap column headers in this level */
  wrap_headers?: BoolType;
}

export interface WorkspaceUserType {
  /** @format email */
  email?: string;
  fk_user_id?: string;
  invite_accepted?: boolean;
  invite_token?: string;
  roles?: string;
}

export interface WorkspaceUserInviteType {
  /** @format email */
  email?: string;
  roles?: string;
}

export interface WorkspaceUserListType {
  list?: WorkspaceUserType[];
  /** Model for Paginated */
  pageInfo?: PaginatedType;
}

/**
 * Model for Integration List
 */
export interface IntegrationListType {
  /** List of Integration Models */
  list: IntegrationType[];
  /** Pagination Info */
  pageInfo: PaginatedType;
}

/**
 * Model for Base Trash Entry
 */
export interface BaseTrashType {
  /** Unique Trash Entry ID */
  id?: IdType;
  /** Workspace ID */
  fk_workspace_id?: IdType;
  /** Base ID */
  base_id?: IdType;
  /** Type of the trashed resource */
  resource_type?:
    | 'table'
    | 'view'
    | 'field'
    | 'dashboard'
    | 'widget'
    | 'script'
    | 'workflow'
    | 'extension'
    | 'record'
    | 'hook'
    | 'app'
    | 'document';
  /** ID of the trashed resource */
  resource_id?: IdType;
  /** Type of the parent entity */
  parent_type?: string;
  /** ID of the parent entity */
  parent_id?: IdType;
  /** Display name of the trashed resource */
  name?: string;
  /** Display name of the parent entity */
  parent_name?: string;
  /** ID of the user who deleted */
  deleted_by?: IdType;
  /**
   * Timestamp of deletion
   * @format date-time
   */
  deleted_at?: string;
  /** JSON string tracking cascade effects */
  related_items?: string;
  /** Resource-specific metadata for UI rendering (e.g. view type, table icon, field uidt) */
  meta?: object;
}

/**
 * Model for Base Trash List
 */
export interface BaseTrashListType {
  /** List of Base Trash Entries */
  list: BaseTrashType[];
  /** Pagination Info */
  pageInfo: PaginatedType;
}

import type {
  AxiosInstance,
  AxiosRequestConfig,
  HeadersDefaults,
  ResponseType,
} from 'axios';
import axios from 'axios';

export type QueryParamsType = Record<string | number, any>;

export interface FullRequestParams
  extends Omit<AxiosRequestConfig, 'data' | 'params' | 'url' | 'responseType'> {
  /** set parameter to `true` for call `securityWorker` for this request */
  secure?: boolean;
  /** request path */
  path: string;
  /** content type of request body */
  type?: ContentType;
  /** query params */
  query?: QueryParamsType;
  /** format of response (i.e. response.json() -> format: "json") */
  format?: ResponseType;
  /** wrapped response */
  wrapped?: boolean;
  /** request body */
  body?: unknown;
}

export type RequestParams = Omit<
  FullRequestParams,
  'body' | 'method' | 'query' | 'path'
>;

export interface ApiConfig<SecurityDataType = unknown>
  extends Omit<AxiosRequestConfig, 'data' | 'cancelToken'> {
  securityWorker?: (
    securityData: SecurityDataType | null
  ) => Promise<AxiosRequestConfig | void> | AxiosRequestConfig | void;
  secure?: boolean;
  format?: ResponseType;
}

export enum ContentType {
  Json = 'application/json',
  FormData = 'multipart/form-data',
  UrlEncoded = 'application/x-www-form-urlencoded',
  Text = 'text/plain',
}

export class HttpClient<SecurityDataType = unknown> {
  public instance: AxiosInstance;
  private securityData: SecurityDataType | null = null;
  private securityWorker?: ApiConfig<SecurityDataType>['securityWorker'];
  private secure?: boolean;
  private format?: ResponseType;

  constructor({
    securityWorker,
    secure,
    format,
    ...axiosConfig
  }: ApiConfig<SecurityDataType> = {}) {
    this.instance = axios.create({
      ...axiosConfig,
      baseURL: axiosConfig.baseURL || 'https://app.nocodb.com',
    });
    this.secure = secure;
    this.format = format;
    this.securityWorker = securityWorker;
  }

  public setSecurityData = (data: SecurityDataType | null) => {
    this.securityData = data;
  };

  protected mergeRequestParams(
    params1: AxiosRequestConfig,
    params2?: AxiosRequestConfig
  ): AxiosRequestConfig {
    const method = params1.method || (params2 && params2.method);

    return {
      ...this.instance.defaults,
      ...params1,
      ...(params2 || {}),
      headers: {
        ...((method &&
          this.instance.defaults.headers[
            method.toLowerCase() as keyof HeadersDefaults
          ]) ||
          {}),
        ...(params1.headers || {}),
        ...((params2 && params2.headers) || {}),
      },
    };
  }

  protected stringifyFormItem(formItem: unknown) {
    if (typeof formItem === 'object' && formItem !== null) {
      return JSON.stringify(formItem);
    } else {
      return `${formItem}`;
    }
  }

  protected createFormData(input: Record<string, unknown>): FormData {
    return Object.keys(input || {}).reduce((formData, key) => {
      const property = input[key];
      const propertyContent: any[] =
        property instanceof Array ? property : [property];

      for (const formItem of propertyContent) {
        const isFileType = formItem instanceof Blob || formItem instanceof File;
        formData.append(
          key,
          isFileType ? formItem : this.stringifyFormItem(formItem)
        );
      }

      return formData;
    }, new FormData());
  }

  public request = async <T = any, _E = any>({
    secure,
    path,
    type,
    query,
    format,
    wrapped,
    body,
    ...params
  }: FullRequestParams): Promise<T> => {
    const secureParams =
      ((typeof secure === 'boolean' ? secure : this.secure) &&
        this.securityWorker &&
        (await this.securityWorker(this.securityData))) ||
      {};
    const requestParams = this.mergeRequestParams(params, secureParams);
    const responseFormat = format || this.format || undefined;

    if (
      type === ContentType.FormData &&
      body &&
      body !== null &&
      typeof body === 'object'
    ) {
      body = this.createFormData(body as Record<string, unknown>);
    }

    if (
      type === ContentType.Text &&
      body &&
      body !== null &&
      typeof body !== 'string'
    ) {
      body = JSON.stringify(body);
    }

    return this.instance
      .request({
        ...requestParams,
        headers: {
          ...(requestParams.headers || {}),
          ...(type && type !== ContentType.FormData
            ? { 'Content-Type': type }
            : {}),
        },
        params: query,
        responseType: responseFormat,
        data: body,
        url: path,
      })
      .then((response) => {
        if (wrapped) return response;
        return response.data;
      });
  };
}

/**
 * @title nocodb
 * @version 1.0
 * @baseUrl https://app.nocodb.com
 *
 * NocoDB API Documentation
 */
export class Api<
  SecurityDataType extends unknown
> extends HttpClient<SecurityDataType> {
  userProfile = {
    /**
     * @description Update User Profile
     *
     * @tags User profile
     * @name Update
     * @summary Update User Profile
     * @request PATCH:/api/v1/user/profile
     * @response `200` `UserType`
     */
    update: (
      data: UserType & {
        /** How a user left the first-run onboarding, and what they answered */
        onboarding?: UserOnboardingReqType;
      },
      params: RequestParams = {}
    ) =>
      this.request<UserType, any>({
        path: `/api/v1/user/profile`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        ...params,
      }),
  };
  auth = {
    /**
 * @description Create a new user with provided email and password and first user is marked as super admin. 
 * 
 * @tags Auth
 * @name Signup
 * @summary Signup
 * @request POST:/api/v1/auth/user/signup
 * @response `200` `{
  \**
   * The signed JWT token for information exchange
   * @example eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJlbWFpbCI6IndAbm9jb2RiLmNvbSIsImZpcnN0bmFtZSI6bnVsbCwibGFzdG5hbWUiOm51bGwsImlkIjoidXNfYjN4bzJpNDRueDV5OWwiLCJyb2xlcyI6Im9yZy1sZXZlbC1jcmVhdG9yLHN1cGVyIiwidG9rZW5fdmVyc2lvbiI6ImJmMTc3ZGUzYjk3YjAzMjY4YjU0NGZmMjMzNGU5YjFhMGUzYzgxM2NiYzliOTJkYWMwYmM5NTRiNmUzN2ZjMTJjYmFkNDM2NmIwYzExZTdjIiwiaWF0IjoxNjc4MDc4NDMyLCJleHAiOjE2NzgxMTQ0MzJ9.gzwp_svZlbA5PV_eawYV-9UFjZVjniy-tCDce16xrkI
   *\
  token?: string,

}` OK
 * @response `400` `{
  msg?: string,

}` Bad Request
 */
    signup: (data: SignUpReqType, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * The signed JWT token for information exchange
           * @example eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJlbWFpbCI6IndAbm9jb2RiLmNvbSIsImZpcnN0bmFtZSI6bnVsbCwibGFzdG5hbWUiOm51bGwsImlkIjoidXNfYjN4bzJpNDRueDV5OWwiLCJyb2xlcyI6Im9yZy1sZXZlbC1jcmVhdG9yLHN1cGVyIiwidG9rZW5fdmVyc2lvbiI6ImJmMTc3ZGUzYjk3YjAzMjY4YjU0NGZmMjMzNGU5YjFhMGUzYzgxM2NiYzliOTJkYWMwYmM5NTRiNmUzN2ZjMTJjYmFkNDM2NmIwYzExZTdjIiwiaWF0IjoxNjc4MDc4NDMyLCJleHAiOjE2NzgxMTQ0MzJ9.gzwp_svZlbA5PV_eawYV-9UFjZVjniy-tCDce16xrkI
           */
          token?: string;
        },
        {
          msg?: string;
        }
      >({
        path: `/api/v1/auth/user/signup`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Clear refresh token from the database and cookie.
 * 
 * @tags Auth
 * @name Signout
 * @summary Signout
 * @request POST:/api/v1/auth/user/signout
 * @response `200` `{
  \**
   * Success Message
   * @example Signed out successfully
   *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    signout: (params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Success Message
           * @example Signed out successfully
           */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/auth/user/signout`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
 * @description Authenticate existing user with their email and password. Successful login will return a JWT access-token. 
 * 
 * @tags Auth
 * @name Signin
 * @summary Signin
 * @request POST:/api/v1/auth/user/signin
 * @response `200` `{
  \**
   * The signed JWT token for information exchange
   * @example eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJlbWFpbCI6IndAbm9jb2RiLmNvbSIsImZpcnN0bmFtZSI6bnVsbCwibGFzdG5hbWUiOm51bGwsImlkIjoidXNfYjN4bzJpNDRueDV5OWwiLCJyb2xlcyI6Im9yZy1sZXZlbC1jcmVhdG9yLHN1cGVyIiwidG9rZW5fdmVyc2lvbiI6ImJmMTc3ZGUzYjk3YjAzMjY4YjU0NGZmMjMzNGU5YjFhMGUzYzgxM2NiYzliOTJkYWMwYmM5NTRiNmUzN2ZjMTJjYmFkNDM2NmIwYzExZTdjIiwiaWF0IjoxNjc4MDc4NDMyLCJleHAiOjE2NzgxMTQ0MzJ9.gzwp_svZlbA5PV_eawYV-9UFjZVjniy-tCDce16xrkI
   *\
  token?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    signin: (data: SignInReqType, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * The signed JWT token for information exchange
           * @example eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJlbWFpbCI6IndAbm9jb2RiLmNvbSIsImZpcnN0bmFtZSI6bnVsbCwibGFzdG5hbWUiOm51bGwsImlkIjoidXNfYjN4bzJpNDRueDV5OWwiLCJyb2xlcyI6Im9yZy1sZXZlbC1jcmVhdG9yLHN1cGVyIiwidG9rZW5fdmVyc2lvbiI6ImJmMTc3ZGUzYjk3YjAzMjY4YjU0NGZmMjMzNGU5YjFhMGUzYzgxM2NiYzliOTJkYWMwYmM5NTRiNmUzN2ZjMTJjYmFkNDM2NmIwYzExZTdjIiwiaWF0IjoxNjc4MDc4NDMyLCJleHAiOjE2NzgxMTQ0MzJ9.gzwp_svZlbA5PV_eawYV-9UFjZVjniy-tCDce16xrkI
           */
          token?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/auth/user/signin`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Returns authenticated user info
 * 
 * @tags Auth
 * @name Me
 * @summary Get User Info
 * @request GET:/api/v1/auth/user/me
 * @response `200` `UserInfoType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    me: (
      query?: {
        /** Pass base id to get base specific roles along with user info */
        base_id?: IdType;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        UserInfoType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/auth/user/me`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Emails user with a reset url.
 * 
 * @tags Auth
 * @name PasswordForgot
 * @summary Forget Password
 * @request POST:/api/v1/auth/password/forgot
 * @response `200` `{
  \**
   * Success Message
   * @example Please check your email to reset the password
   *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    passwordForgot: (data: PasswordForgotReqType, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Success Message
           * @example Please check your email to reset the password
           */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/auth/password/forgot`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Change password of authenticated user with a new one.
 * 
 * @tags Auth
 * @name PasswordChange
 * @summary Change Password
 * @request POST:/api/v1/auth/password/change
 * @response `200` `{
  \** Success Message *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    passwordChange: (data: PasswordChangeReqType, params: RequestParams = {}) =>
      this.request<
        {
          /** Success Message */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/auth/password/change`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Validate password reset url token.
 * 
 * @tags Auth
 * @name PasswordResetTokenValidate
 * @summary Verify Reset Token
 * @request POST:/api/v1/auth/token/validate/{token}
 * @response `200` `{
  \**
   * Success Message
   * @example Token has been validated successfully
   *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    passwordResetTokenValidate: (token: string, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Success Message
           * @example Token has been validated successfully
           */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/auth/token/validate/${token}`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
 * @description Api for verifying email where token need to be passed which is shared to user email.
 * 
 * @tags Auth
 * @name EmailValidate
 * @summary Verify Email
 * @request POST:/api/v1/auth/email/validate/{token}
 * @response `200` `{
  \**
   * Success Message
   * @example Email has been verified successfully
   *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    emailValidate: (token: string, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Success Message
           * @example Email has been verified successfully
           */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/auth/email/validate/${token}`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update user password to new by using reset token.
 * 
 * @tags Auth
 * @name PasswordReset
 * @summary Reset Password
 * @request POST:/api/v1/auth/password/reset/{token}
 * @response `200` `{
  \**
   * Success Message
   * @example Password has been reset successfully
   *\
  msg?: string,
  \** Whether apps and tokens were disconnected. False when disconnectApps was asked for but failed; the password is reset either way. *\
  appsDisconnected?: boolean,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    passwordReset: (
      token: string,
      data: PasswordResetReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * Success Message
           * @example Password has been reset successfully
           */
          msg?: string;
          /** Whether apps and tokens were disconnected. False when disconnectApps was asked for but failed; the password is reset either way. */
          appsDisconnected?: boolean;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/auth/password/reset/${token}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Creates a new refresh token and JWT auth token for the user. The refresh token is sent as a cookie, while the JWT auth token is included in the response body.
 * 
 * @tags Auth
 * @name TokenRefresh
 * @summary Refresh Token
 * @request POST:/api/v1/auth/token/refresh
 * @response `200` `{
  \**
   * New JWT auth token for user
   * @example 96751db2d53fb834382b682268874a2ea9ee610e4d904e688d1513f11d3c30d62d36d9e05dec0d63
   *\
  token?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    tokenRefresh: (params: RequestParams = {}) =>
      this.request<
        {
          /**
           * New JWT auth token for user
           * @example 96751db2d53fb834382b682268874a2ea9ee610e4d904e688d1513f11d3c30d62d36d9e05dec0d63
           */
          token?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/auth/token/refresh`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
 * @description List all users in the given base.
 * 
 * @tags Auth
 * @name BaseUserList
 * @summary List Base Users
 * @request GET:/api/v1/db/meta/projects/{baseId}/users
 * @response `200` `{
  users?: {
  list: (UserType)[],
  \** Model for Paginated *\
  pageInfo: PaginatedType,

},

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    baseUserList: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          users?: {
            list: UserType[];
            /** Model for Paginated */
            pageInfo: PaginatedType;
          };
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/users`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a user and add it to the given base
 * 
 * @tags Auth
 * @name BaseUserAdd
 * @summary Create Base User
 * @request POST:/api/v1/db/meta/projects/{baseId}/users
 * @response `200` `{
  \**
   * Success Message for inviting single email
   * @example The user has been invited successfully
   *\
  msg?: string,
  \** @example 8354ddba-a769-4d64-8397-eccb2e2b3c06 *\
  invite_token?: string,
  error?: ({
  \** @example w@nocodb.com *\
  email?: string,
  \** @example <ERROR_MESSAGE> *\
  error?: string,

})[],
  \** @example w@nocodb.com *\
  email?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    baseUserAdd: (
      baseId: IdType,
      data: ProjectUserReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * Success Message for inviting single email
           * @example The user has been invited successfully
           */
          msg?: string;
          /** @example 8354ddba-a769-4d64-8397-eccb2e2b3c06 */
          invite_token?: string;
          error?: {
            /** @example w@nocodb.com */
            email?: string;
            /** @example <ERROR_MESSAGE> */
            error?: string;
          }[];
          /** @example w@nocodb.com */
          email?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/users`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update a given user in a given base. Exclusive for Super Admin. Access with API Tokens will be blocked.
 * 
 * @tags Auth
 * @name BaseUserUpdate
 * @summary Update Base User
 * @request PATCH:/api/v1/db/meta/projects/{baseId}/users/{userId}
 * @response `200` `{
  \**
   * Success Message
   * @example The user has been updated successfully
   *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    baseUserUpdate: (
      baseId: IdType,
      userId: IdType,
      data: ProjectUserReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * Success Message
           * @example The user has been updated successfully
           */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/users/${userId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete a given user in a given base. Exclusive for Super Admin. Access with API Tokens will be blocked.
 * 
 * @tags Auth
 * @name BaseUserRemove
 * @summary Delete Base User
 * @request DELETE:/api/v1/db/meta/projects/{baseId}/users/{userId}
 * @response `200` `{
  \**
   * Success Message
   * @example The user has been updated successfully
   *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    baseUserRemove: (
      baseId: IdType,
      userId: IdType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * Success Message
           * @example The user has been updated successfully
           */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/users/${userId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Resend Invitation to a specific user
 * 
 * @tags Auth
 * @name BaseUserResendInvite
 * @summary Resend User Invitation
 * @request POST:/api/v1/db/meta/projects/{baseId}/users/{userId}/resend-invite
 * @response `200` `{
  \**
   * Success Message
   * @example The invitation has been sent to the user
   *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    baseUserResendInvite: (
      baseId: IdType,
      userId: IdType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * Success Message
           * @example The invitation has been sent to the user
           */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/users/${userId}/resend-invite`,
        method: 'POST',
        format: 'json',
        ...params,
      }),
  };
  orgTokens = {
    /**
 * @description List all organisation API tokens.  Access with API tokens will be blocked.
 * 
 * @tags Org Tokens
 * @name List
 * @summary List Organisation API Tokens
 * @request GET:/api/v1/tokens
 * @response `200` `ApiTokenListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (params: RequestParams = {}) =>
      this.request<
        ApiTokenListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/tokens`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Creat an organisation API token. Access with API tokens will be blocked.
 * 
 * @tags Org Tokens
 * @name Create
 * @summary Create Organisation API Token
 * @request POST:/api/v1/tokens
 * @response `200` `ApiTokenType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (data: ApiTokenReqType, params: RequestParams = {}) =>
      this.request<
        ApiTokenType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/tokens`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete an organisation API token. Access with API tokens will be blocked.
 * 
 * @tags Org Tokens
 * @name Delete
 * @summary Delete Organisation API Tokens
 * @request DELETE:/api/v1/tokens/{tokenId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (tokenId: string, params: RequestParams = {}) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/tokens/${tokenId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),
  };
  orgLicense = {
    /**
 * @description Get the application license key. Exclusive for super admin.
 * 
 * @tags Org License
 * @name Get
 * @summary Get App License
 * @request GET:/api/v1/license
 * @response `200` `{
  \** Application license key *\
  key?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    get: (params: RequestParams = {}) =>
      this.request<
        {
          /** Application license key */
          key?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/license`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Set the application license key. Exclusive for super admin.
 * 
 * @tags Org License
 * @name Set
 * @summary Create App License
 * @request POST:/api/v1/license
 * @response `200` `{
  \** @example The license key has been saved *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    set: (data: LicenseReqType, params: RequestParams = {}) =>
      this.request<
        {
          /** @example The license key has been saved */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/license`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  orgAppSettings = {
    /**
 * @description Get the application settings. Exclusive for super admin.
 * 
 * @tags Org App Settings
 * @name Get
 * @summary Get App Settings
 * @request GET:/api/v1/app-settings
 * @response `200` `{
  \**
   * Status of invite only signup
   * @example true
   *\
  invite_only_signup?: boolean,
  \**
   * Restrict workspace creation to super admin only
   * @example false
   *\
  restrict_workspace_creation?: boolean,
  \**
   * Show the email/password sign-in form alongside SSO (self-hosted only)
   * @example false
   *\
  allow_email_signin_with_sso?: boolean,
  \**
   * Let visitors of public shares report them for abuse
   * @example true
   *\
  allow_reporting_abuse?: boolean,
  \**
   * Email that receives abuse reports (self-hosted only). Empty means all super admins
   * @example abuse@example.com
   *\
  abuse_contact_email?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    get: (params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Status of invite only signup
           * @example true
           */
          invite_only_signup?: boolean;
          /**
           * Restrict workspace creation to super admin only
           * @example false
           */
          restrict_workspace_creation?: boolean;
          /**
           * Show the email/password sign-in form alongside SSO (self-hosted only)
           * @example false
           */
          allow_email_signin_with_sso?: boolean;
          /**
           * Let visitors of public shares report them for abuse
           * @example true
           */
          allow_reporting_abuse?: boolean;
          /**
           * Email that receives abuse reports (self-hosted only). Empty means all super admins
           * @example abuse@example.com
           */
          abuse_contact_email?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/app-settings`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the application settings. Exclusive for super admin.
 * 
 * @tags Org App Settings
 * @name Set
 * @summary Create App Settings
 * @request POST:/api/v1/app-settings
 * @response `200` `{
  \** @example The app settings have been saved *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    set: (
      data: {
        /**
         * Status of invite only signup
         * @example true
         */
        invite_only_signup?: boolean;
        /**
         * Restrict workspace creation to super admin only
         * @example false
         */
        restrict_workspace_creation?: boolean;
        /**
         * Show the email/password sign-in form alongside SSO (self-hosted only)
         * @example false
         */
        allow_email_signin_with_sso?: boolean;
        /**
         * Let visitors of public shares report them for abuse
         * @example true
         */
        allow_reporting_abuse?: boolean;
        /**
         * Email that receives abuse reports (self-hosted only). Empty means all super admins
         * @example abuse@example.com
         */
        abuse_contact_email?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** @example The app settings have been saved */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/app-settings`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  orgUsers = {
    /**
 * @description List all organisation users. Exclusive for Super Admin. Access with API Tokens will be blocked.
 * 
 * @tags Org Users
 * @name List
 * @summary List Organisation Users
 * @request GET:/api/v1/users
 * @response `200` `UserListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (params: RequestParams = {}) =>
      this.request<
        UserListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/users`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create an organisation user. Exclusive for Super Admin. Access with API Tokens will be blocked.
 * 
 * @tags Org Users
 * @name Add
 * @summary Create Organisation User
 * @request POST:/api/v1/users
 * @response `200` `{
  \** Invite Token *\
  invite_token?: string,
  \**
   * User email
   * @example user@example.com
   *\
  email?: string,
  \** True when an email plugin is configured but sending the invite failed; false when no email plugin is set up. Present only when invite_token is returned. *\
  mail_failed?: boolean,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    add: (data: OrgUserReqType, params: RequestParams = {}) =>
      this.request<
        {
          /** Invite Token */
          invite_token?: string;
          /**
           * User email
           * @example user@example.com
           */
          email?: string;
          /** True when an email plugin is configured but sending the invite failed; false when no email plugin is set up. Present only when invite_token is returned. */
          mail_failed?: boolean;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/users`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update an organisation user by User ID. Exclusive for Super Admin. Access with API Tokens will be blocked.
 * 
 * @tags Org Users
 * @name Update
 * @summary Update Organisation User
 * @request PATCH:/api/v1/users/{userId}
 * @response `200` `{
  \** @example The user has been updated successfully *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      userId: IdType,
      data: OrgUserReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** @example The user has been updated successfully */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/users/${userId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete an organisation user by User ID. Exclusive for Super Admin. Access with API Tokens will be blocked.
 * 
 * @tags Org Users
 * @name Delete
 * @summary Delete Organisation User
 * @request DELETE:/api/v1/users/{userId}
 * @response `200` `{
  \**
   * Sucess Message
   * @example The user has been deleted successfully
   *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (userId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Sucess Message
           * @example The user has been deleted successfully
           */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/users/${userId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
     * @description Organisation User GetByUsername
     *
     * @tags Org users
     * @name GetByUsername
     * @summary Organisation User GetByUsername
     * @request GET:/api/v1/users/{username}
     * @response `200` `UserType` OK
     */
    getByUsername: (username: string, params: RequestParams = {}) =>
      this.request<UserType, any>({
        path: `/api/v1/users/${username}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Resend Invitation to a specific user. Exclusive for Super Admin. Access with API Tokens will be blocked.
 * 
 * @tags Org Users
 * @name ResendInvite
 * @summary Invite Organisation User
 * @request POST:/api/v1/users/{userId}/resend-invite
 * @response `200` `{
  \**
   * Success Message
   * @example The invitation has been sent to the target user
   *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    resendInvite: (userId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Success Message
           * @example The invitation has been sent to the target user
           */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/users/${userId}/resend-invite`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
     * @description Create Organisation User Profile
     *
     * @tags Org users
     * @name ProfileCreate
     * @summary Organisation User Profile - Create
     * @request POST:/api/v1/users/{userId}/profile
     * @response `200` `void` OK
     */
    profileCreate: (
      userId: string,
      data: UserType,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/users/${userId}/profile`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Get Organisation User Profile
     *
     * @tags Org users
     * @name ProfileGet
     * @summary Organisation User Profile - Get
     * @request GET:/api/v1/users/{userId}/profile
     * @response `200` `void` OK
     */
    profileGet: (userId: string, params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/api/v1/users/${userId}/profile`,
        method: 'GET',
        ...params,
      }),

    /**
     * @description Update Organisation User Profile
     *
     * @tags Org users
     * @name ProfileUpdate
     * @request PATCH:/api/v1/users/{userId}/profile
     * @response `200` `void` OK
     */
    profileUpdate: (
      userId: string,
      data: UserType,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/users/${userId}/profile`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Create Organisation User Follower Relationship (Follow)
     *
     * @tags Org users
     * @name FollowerCreate
     * @summary Organisation User Follower - Create
     * @request POST:/api/v1/users/{userId}/follower
     * @response `200` `void` OK
     */
    followerCreate: (
      userId: string,
      data: FollowerType,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/users/${userId}/follower`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description List Organisation User Followers
     *
     * @tags Org users
     * @name FollowerList
     * @summary Organisation User Follower - List
     * @request GET:/api/v1/users/{userId}/follower
     * @response `200` `void` OK
     */
    followerList: (
      userId: string,
      data: FollowerType,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/users/${userId}/follower`,
        method: 'GET',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Delete Organisation User Follower Relationship (Unfollow)
     *
     * @tags Org users
     * @name FollowerDelete
     * @summary Organisation User Follower - Delete
     * @request DELETE:/api/v1/users/{userId}/follower
     * @response `200` `void` OK
     */
    followerDelete: (
      userId: string,
      data: FollowerType,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/users/${userId}/follower`,
        method: 'DELETE',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description List Organisation User Following
     *
     * @tags Org users
     * @name FollowingList
     * @summary Organisation User Following - List
     * @request GET:/api/v1/users/{userId}/following
     * @response `200` `void` OK
     */
    followingList: (userId: string, params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/api/v1/users/${userId}/following`,
        method: 'GET',
        ...params,
      }),

    /**
     * @description Check if Organisation User is following someone
     *
     * @tags Org users
     * @name IsFollowing
     * @summary Organisation User IsFollowing
     * @request GET:/api/v1/users/{userId}/isFollowing/{followerId}
     * @response `200` `void` OK
     */
    isFollowing: (
      userId: string,
      followerId: string,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/users/${userId}/isFollowing/${followerId}`,
        method: 'GET',
        ...params,
      }),

    /**
 * @description Generate Password Reset Token for Organisation User. Exclusive for Super Admin. Access with API Tokens will be blocked.
 * 
 * @tags Org Users
 * @name GeneratePasswordResetToken
 * @summary Generate Organisation User Password Reset Token
 * @request POST:/api/v1/users/{userId}/generate-reset-url
 * @response `200` `{
  \** Password Reset Token for the user *\
  reset_password_token?: string,
  \** Password Reset URL for the user *\
  reset_password_url?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    generatePasswordResetToken: (userId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          /** Password Reset Token for the user */
          reset_password_token?: string;
          /** Password Reset URL for the user */
          reset_password_url?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/users/${userId}/generate-reset-url`,
        method: 'POST',
        format: 'json',
        ...params,
      }),
  };
  base = {
    /**
 * @description Get info such as node version, arch, platform, is docker, rootdb and package version of a given base
 * 
 * @tags Base
 * @name MetaGet
 * @summary Get Base info
 * @request GET:/api/v1/db/meta/projects/{baseId}/info
 * @response `200` `{
  \**
   * Node version
   * @example v12.16.1
   *\
  Node?: string,
  \**
   * Architecture type
   * @example x64
   *\
  Arch?: string,
  \**
   * Platform type
   * @example linux
   *\
  Platform?: string,
  \**
   * Is docker
   * @example false
   *\
  Docker?: boolean,
  \**
   * Database type
   * @example postgres
   *\
  Database?: string,
  \**
   * Is base on rootdb
   * @example false
   *\
  ProjectOnRootDB?: boolean,
  \**
   * Root database type
   * @example postgres
   *\
  RootDB?: string,
  \**
   * Package version
   * @example 1.0.0
   *\
  PackageVersion?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    metaGet: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Node version
           * @example v12.16.1
           */
          Node?: string;
          /**
           * Architecture type
           * @example x64
           */
          Arch?: string;
          /**
           * Platform type
           * @example linux
           */
          Platform?: string;
          /**
           * Is docker
           * @example false
           */
          Docker?: boolean;
          /**
           * Database type
           * @example postgres
           */
          Database?: string;
          /**
           * Is base on rootdb
           * @example false
           */
          ProjectOnRootDB?: boolean;
          /**
           * Root database type
           * @example postgres
           */
          RootDB?: string;
          /**
           * Package version
           * @example 1.0.0
           */
          PackageVersion?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/info`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Hide / show views based on user role
 * 
 * @tags Base
 * @name ModelVisibilityList
 * @summary Get UI ACL
 * @request GET:/api/v1/db/meta/projects/{baseId}/visibility-rules
 * @response `200` `(any)[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    modelVisibilityList: (
      baseId: IdType,
      query?: {
        includeM2M?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        any[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/visibility-rules`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Hide / show views based on user role
 * 
 * @tags Base
 * @name ModelVisibilitySet
 * @summary Create UI ACL
 * @request POST:/api/v1/db/meta/projects/{baseId}/visibility-rules
 * @response `200` `{
  \** @example UI ACL has been created successfully *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    modelVisibilitySet: (
      baseId: IdType,
      data: VisibilityRuleReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** @example UI ACL has been created successfully */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/visibility-rules`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description List all base meta data
 * 
 * @tags Base
 * @name List
 * @summary List Projects
 * @request GET:/api/v1/db/meta/projects/
 * @response `200` `ProjectListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (params: RequestParams = {}) =>
      this.request<
        ProjectListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new base
 * 
 * @tags Base
 * @name Create
 * @summary Create Base
 * @request POST:/api/v1/db/meta/projects/
 * @response `200` `BaseType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (
      data: ProjectReqType & {
        /** If true, the base will us an external database else it will use the root database */
        external?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Duplicate a base
 * 
 * @tags Base
 * @name SourceDuplicate
 * @summary Duplicate Base Source
 * @request POST:/api/v1/db/meta/duplicate/{baseId}/{sourceId}
 * @response `200` `{
  name?: string,
  id?: string,
  base_id?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    sourceDuplicate: (
      baseId: IdType,
      data: {
        options?: {
          excludeData?: boolean;
          excludeViews?: boolean;
          excludeHooks?: boolean;
        };
        base?: object;
      },
      sourceId?: IdType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          name?: string;
          id?: string;
          base_id?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/duplicate/${baseId}/${sourceId}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Duplicate a base
 * 
 * @tags Base
 * @name Duplicate
 * @summary Duplicate Base
 * @request POST:/api/v1/db/meta/duplicate/{baseId}
 * @response `200` `{
  name?: string,
  id?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    duplicate: (
      baseId: IdType,
      data: {
        options?: {
          excludeData?: boolean;
          excludeViews?: boolean;
          excludeHooks?: boolean;
        };
        base?: object;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          name?: string;
          id?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/duplicate/${baseId}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the info of a given base
 * 
 * @tags Base
 * @name Read
 * @summary Get Base
 * @request GET:/api/v1/db/meta/projects/{baseId}
 * @response `200` `BaseType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    read: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        BaseType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the given base
 * 
 * @tags Base
 * @name Delete
 * @summary Delete Base
 * @request DELETE:/api/v1/db/meta/projects/{baseId}
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the given base
 * 
 * @tags Base
 * @name Update
 * @summary Update Base
 * @request PATCH:/api/v1/db/meta/projects/{baseId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      baseId: IdType,
      data: ProjectUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Base
     * @name UserMetaUpdate
     * @summary Base user meta update
     * @request PATCH:/api/v1/db/meta/projects/{baseId}/user
     * @response `200` `void` OK
     */
    userMetaUpdate: (
      baseId: string,
      data: ProjectUserMetaReqType,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/db/meta/projects/${baseId}/user`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
 * @description Get Base Shared Base
 * 
 * @tags Base
 * @name SharedBaseGet
 * @summary Get Base Shared Base
 * @request GET:/api/v1/db/meta/projects/{baseId}/shared
 * @response `200` `{
  \**
   * @format uuid
   * @example a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11
   *\
  uuid?: string,
  \** @format uri *\
  url?: string,
  \** @example viewer *\
  roles?: string,
  \** ID of custom url *\
  fk_custom_url_id?: StringOrNullType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    sharedBaseGet: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * @format uuid
           * @example a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11
           */
          uuid?: string;
          /** @format uri */
          url?: string;
          /** @example viewer */
          roles?: string;
          /** ID of custom url */
          fk_custom_url_id?: StringOrNullType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/shared`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete Base Shared Base
 * 
 * @tags Base
 * @name SharedBaseDisable
 * @summary Delete Base Shared Base
 * @request DELETE:/api/v1/db/meta/projects/{baseId}/shared
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    sharedBaseDisable: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/shared`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create Base Shared Base
 * 
 * @tags Base
 * @name SharedBaseCreate
 * @summary Create Base Shared Base
 * @request POST:/api/v1/db/meta/projects/{baseId}/shared
 * @response `200` `{
  \** Model for StringOrNull *\
  uuid?: StringOrNullType,
  \** Model for StringOrNull *\
  roles?: StringOrNullType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    sharedBaseCreate: (
      baseId: IdType,
      data: SharedBaseReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** Model for StringOrNull */
          uuid?: StringOrNullType;
          /** Model for StringOrNull */
          roles?: StringOrNullType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/shared`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update Base Shared Base
 * 
 * @tags Base
 * @name SharedBaseUpdate
 * @summary Update Base Shared Base
 * @request PATCH:/api/v1/db/meta/projects/{baseId}/shared
 * @response `200` `{
  \**
   * @format uuid
   * @example a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11
   *\
  uuid?: string,
  \** @format uri *\
  url?: string,
  \** @example viewer *\
  roles?: string,
  \** ID of custom url *\
  fk_custom_url_id?: StringOrNullType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    sharedBaseUpdate: (
      baseId: IdType,
      data: SharedBaseReqType & {
        /** Custom url path */
        custom_url_path?: StringOrNullType;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * @format uuid
           * @example a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11
           */
          uuid?: string;
          /** @format uri */
          url?: string;
          /** @example viewer */
          roles?: string;
          /** ID of custom url */
          fk_custom_url_id?: StringOrNullType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/shared`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Calculate the Base Cost
 * 
 * @tags Base
 * @name Cost
 * @summary Base Cost
 * @request GET:/api/v1/db/meta/projects/{baseId}/cost
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    cost: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/cost`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Duplicate a shared base
 * 
 * @tags Base
 * @name DuplicateShared
 * @summary Duplicate Shared Base
 * @request POST:/api/v2/meta/duplicate/{workspaceId}/shared/{sharedBaseId}
 * @response `200` `{
  name?: string,
  id?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    duplicateShared: (
      workspaceId: IdType,
      sharedBaseId: any,
      data: {
        options?: {
          excludeData?: boolean;
          excludeViews?: boolean;
        };
        base?: object;
        /** Origin of the instance hosting the shared base (e.g. https://app.nocodb.com). Provided when copying a template across domains/instances; the server pulls the shared base from this host. */
        sourceUrl?: string;
        /** When copying a template across instances, request the richer payload (documents, dashboards, workflows, interfaces) in addition to schema/views/data. */
        full?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          name?: string;
          id?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/meta/duplicate/${workspaceId}/shared/${sharedBaseId}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Synchronise the meta data difference between NC_DB and external data sources 
 * 
 * @tags Base
 * @name MetaDiffSync
 * @summary Sync Meta
 * @request POST:/api/v1/db/meta/projects/{baseId}/meta-diff
 * @response `200` `{
  \** @example The meta has been synchronized successfully *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    metaDiffSync: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          /** @example The meta has been synchronized successfully */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/meta-diff`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the meta data difference between NC_DB and external data sources 
 * 
 * @tags Base
 * @name MetaDiffGet
 * @summary Meta Diff
 * @request GET:/api/v1/db/meta/projects/{baseId}/meta-diff
 * @response `200` `({
  \**
   * Table Name
   * @example Table 1
   *\
  table_name?: string,
  \**
   * Source ID
   * @example ds_rrplkgy0pq1f3c
   *\
  source_id?: string,
  \**
   * Change Type
   * @example table
   *\
  type?: string,
  \** Detected Changes *\
  detectedChanges?: (object)[],

})[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    metaDiffGet: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Table Name
           * @example Table 1
           */
          table_name?: string;
          /**
           * Source ID
           * @example ds_rrplkgy0pq1f3c
           */
          source_id?: string;
          /**
           * Change Type
           * @example table
           */
          type?: string;
          /** Detected Changes */
          detectedChanges?: object[];
        }[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/meta-diff`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Check if a base contains empty and null filters. Used in `Show NULL and EMPTY in Filter` in Base Setting.
 * 
 * @tags Base
 * @name HasEmptyOrNullFilters
 * @summary List Empty & Null Filter
 * @request GET:/api/v1/db/meta/projects/{baseId}/has-empty-or-null-filters
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    hasEmptyOrNullFilters: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/has-empty-or-null-filters`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  source = {
    /**
 * @description Get the source details of a given base
 * 
 * @tags Source
 * @name Read
 * @summary Get Source
 * @request GET:/api/v1/db/meta/projects/{baseId}/bases/{sourceId}
 * @response `200` `SourceType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    read: (baseId: IdType, sourceId: string, params: RequestParams = {}) =>
      this.request<
        SourceType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/bases/${sourceId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the source details of a given base
 * 
 * @tags Source
 * @name Delete
 * @summary Delete Source
 * @request DELETE:/api/v1/db/meta/projects/{baseId}/bases/{sourceId}
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (baseId: IdType, sourceId: string, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/bases/${sourceId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the source details of a given base
 * 
 * @tags Source
 * @name Update
 * @summary Update Source
 * @request PATCH:/api/v1/db/meta/projects/{baseId}/bases/{sourceId}
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      baseId: IdType,
      sourceId: string,
      data: object,
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/bases/${sourceId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get base source list
 * 
 * @tags Source
 * @name List
 * @summary List Sources
 * @request GET:/api/v1/db/meta/projects/{baseId}/bases/
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/bases/`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new source on a given base
 * 
 * @tags Source
 * @name Create
 * @summary Create Source
 * @request POST:/api/v1/db/meta/projects/{baseId}/bases/
 * @response `200` `SourceType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (
      baseId: IdType,
      data: SourceType & {
        external?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        SourceType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/bases/`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Source
     * @name ShareErd
     * @summary share ERD view
     * @request POST:/api/v1/db/meta/projects/{baseId}/bases/{sourceId}/share/erd
     * @response `200` `SourceType` OK
     */
    shareErd: (baseId: string, sourceId: string, params: RequestParams = {}) =>
      this.request<SourceType, any>({
        path: `/api/v1/db/meta/projects/${baseId}/bases/${sourceId}/share/erd`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Source
     * @name DisableShareErd
     * @request DELETE:/api/v1/db/meta/projects/{baseId}/bases/{sourceId}/share/erd
     * @response `200` `void` OK
     */
    disableShareErd: (
      baseId: string,
      sourceId: string,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/db/meta/projects/${baseId}/bases/${sourceId}/share/erd`,
        method: 'DELETE',
        ...params,
      }),

    /**
 * @description List all tables in a given Base and Source
 * 
 * @tags Source
 * @name TableList
 * @summary List Tables
 * @request GET:/api/v1/db/meta/projects/{baseId}/{sourceId}/tables
 * @response `200` `TableListType`
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    tableList: (
      baseId: IdType,
      sourceId: string,
      query?: {
        page?: number;
        pageSize?: number;
        sort?: string;
        includeM2M?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        TableListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/${sourceId}/tables`,
        method: 'GET',
        query: query,
        ...params,
      }),

    /**
 * @description Create a new table in a given Base and Source
 * 
 * @tags Source
 * @name TableCreate
 * @summary Create Table
 * @request POST:/api/v1/db/meta/projects/{baseId}/{sourceId}/tables
 * @response `200` `TableType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    tableCreate: (
      baseId: IdType,
      sourceId: string,
      data: TableReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        TableType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/${sourceId}/tables`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Synchronise the meta data difference between NC_DB and external data sources in a given Source
 * 
 * @tags Source
 * @name MetaDiffSync
 * @summary Synchronise Source Meta
 * @request POST:/api/v1/db/meta/projects/{baseId}/meta-diff/{sourceId}
 * @response `200` `{
  \** @example The source meta has been synchronized successfully *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    metaDiffSync: (
      baseId: IdType,
      sourceId: string,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** @example The source meta has been synchronized successfully */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/meta-diff/${sourceId}`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the meta data difference between NC_DB and external data sources in a given Source
 * 
 * @tags Source
 * @name MetaDiffGet
 * @summary Source Meta Diff
 * @request GET:/api/v1/db/meta/projects/{baseId}/meta-diff/{sourceId}
 * @response `200` `({
  \**
   * Table Name
   * @example Table 1
   *\
  table_name?: string,
  \**
   * Source ID
   * @example ds_rrplkgy0pq1f3c
   *\
  source_id?: string,
  \**
   * Change Type
   * @example table
   *\
  type?: string,
  \** Detected Changes *\
  detectedChanges?: (object)[],

})[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    metaDiffGet: (
      baseId: IdType,
      sourceId: string,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * Table Name
           * @example Table 1
           */
          table_name?: string;
          /**
           * Source ID
           * @example ds_rrplkgy0pq1f3c
           */
          source_id?: string;
          /**
           * Change Type
           * @example table
           */
          type?: string;
          /** Detected Changes */
          detectedChanges?: object[];
        }[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/meta-diff/${sourceId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  dbTable = {
    /**
 * @description Create a new table in a given base
 * 
 * @tags DB Table
 * @name Create
 * @summary Create Table
 * @request POST:/api/v1/db/meta/projects/{baseId}/tables
 * @response `200` `TableType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (baseId: IdType, data: TableReqType, params: RequestParams = {}) =>
      this.request<
        TableType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/tables`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description List all tables in a given base
 * 
 * @tags DB Table
 * @name List
 * @summary List Tables
 * @request GET:/api/v1/db/meta/projects/{baseId}/tables
 * @response `200` `TableListType`
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (
      baseId: IdType,
      query?: {
        page?: number;
        pageSize?: number;
        sort?: string;
        includeM2M?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        TableListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/tables`,
        method: 'GET',
        query: query,
        ...params,
      }),

    /**
 * @description Read the table meta data by the given table ID
 * 
 * @tags DB Table
 * @name Read
 * @summary Read Table
 * @request GET:/api/v1/db/meta/tables/{tableId}
 * @response `200` `TableType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    read: (tableId: IdType, params: RequestParams = {}) =>
      this.request<
        TableType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the table meta data by the given table ID
 * 
 * @tags DB Table
 * @name Update
 * @summary Update Table
 * @request PATCH:/api/v1/db/meta/tables/{tableId}
 * @response `200` `{
  \** @example The table has been updated successfully *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      tableId: IdType,
      data: {
        /**
         * Table name
         * @example users
         */
        table_name?: string;
        /**
         * Table title
         * @example Users
         */
        title?: string;
        /**
         * Table description
         * @example Table for storing User Information
         */
        description?: TextOrNullType;
        /**
         * Base ID
         * @example p_124hhlkbeasewh
         */
        base_id?: string;
        /** Model for Meta */
        meta?: MetaType;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** @example The table has been updated successfully */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the table meta data by the given table ID
 * 
 * @tags DB Table
 * @name Delete
 * @summary Delete Table
 * @request DELETE:/api/v1/db/meta/tables/{tableId}
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (tableId: IdType, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Duplicate a table
 * 
 * @tags DB Table
 * @name Duplicate
 * @summary Duplicate Table
 * @request POST:/api/v1/db/meta/duplicate/{baseId}/table/{tableId}
 * @response `200` `{
  name?: string,
  id?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    duplicate: (
      baseId: IdType,
      tableId: IdType,
      data: {
        options?: {
          excludeData?: boolean;
          excludeViews?: boolean;
          excludeHooks?: boolean;
          /** New table title */
          title?: string;
        };
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          name?: string;
          id?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/duplicate/${baseId}/table/${tableId}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Duplicate a column
 * 
 * @tags DB Table
 * @name DuplicateColumn
 * @summary Duplicate Column
 * @request POST:/api/v1/db/meta/duplicate/{baseId}/column/{columnId}
 * @response `200` `{
  name?: string,
  id?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    duplicateColumn: (
      baseId: IdType,
      columnId: IdType,
      data: {
        options?: {
          excludeData?: boolean;
        };
        extra?: object;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          name?: string;
          id?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/duplicate/${baseId}/column/${columnId}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the order of the given Table
 * 
 * @tags DB Table
 * @name Reorder
 * @summary Reorder Table
 * @request POST:/api/v1/db/meta/tables/{tableId}/reorder
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    reorder: (
      tableId: IdType,
      data: {
        order?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/reorder`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  dbTableColumn = {
    /**
 * @description Create a new column in a given Table
 * 
 * @tags DB Table Column
 * @name Create
 * @summary Create Column
 * @request POST:/api/v1/db/meta/tables/{tableId}/columns
 * @response `200` `void` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (
      tableId: IdType,
      data: ColumnReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        void,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/columns`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
 * @description Update the existing column by the given column ID
 * 
 * @tags DB Table Column
 * @name Update
 * @summary Update Column
 * @request PATCH:/api/v1/db/meta/columns/{columnId}
 * @response `200` `ColumnType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      columnId: string,
      data: ColumnReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ColumnType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/columns/${columnId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the existing column by the given column ID
 * 
 * @tags DB Table Column
 * @name Delete
 * @summary Delete Column
 * @request DELETE:/api/v1/db/meta/columns/{columnId}
 * @response `200` `void` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (columnId: string, params: RequestParams = {}) =>
      this.request<
        void,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/columns/${columnId}`,
        method: 'DELETE',
        ...params,
      }),

    /**
 * @description Get the existing column by the given column ID
 * 
 * @tags DB Table Column
 * @name Get
 * @summary Get Column
 * @request GET:/api/v1/db/meta/columns/{columnId}
 * @response `200` `void` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    get: (columnId: string, params: RequestParams = {}) =>
      this.request<
        void,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/columns/${columnId}`,
        method: 'GET',
        ...params,
      }),

    /**
 * @description Set a primary value on a given column
 * 
 * @tags DB Table Column
 * @name PrimaryColumnSet
 * @summary Create Primary Value
 * @request POST:/api/v1/db/meta/columns/{columnId}/primary
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    primaryColumnSet: (columnId: string, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/columns/${columnId}/primary`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
 * @description Get columns hash for table
 * 
 * @tags DB Table Column
 * @name Hash
 * @summary Get columns hash for table
 * @request GET:/api/v1/db/meta/tables/{tableId}/columns/hash
 * @response `200` `{
  \** Columns hash *\
  hash?: string,

}` OK
 */
    hash: (tableId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          /** Columns hash */
          hash?: string;
        },
        any
      >({
        path: `/api/v1/db/meta/tables/${tableId}/columns/hash`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Bulk create-update-delete columns
 * 
 * @tags DB Table Column
 * @name Bulk
 * @summary Bulk create-update-delete columns
 * @request POST:/api/v1/db/meta/tables/{tableId}/columns/bulk
 * @response `200` `{
  failedOps?: (any)[],

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    bulk: (
      tableId: IdType,
      data: {
        /** Columns hash */
        hash?: string;
        ops?: any[];
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          failedOps?: any[];
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/columns/bulk`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  dbView = {
    /**
 * @description List all views in a given Table.
 * 
 * @tags DB View
 * @name List
 * @summary List Views
 * @request GET:/api/v1/db/meta/tables/{tableId}/views
 * @response `200` `ViewListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (tableId: IdType, params: RequestParams = {}) =>
      this.request<
        ViewListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/views`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the view with the given view Id.
 * 
 * @tags DB View
 * @name Update
 * @summary Update View
 * @request PATCH:/api/v1/db/meta/views/{viewId}
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      viewId: IdType,
      data: ViewUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the view with the given view Id.
 * 
 * @tags DB View
 * @name Delete
 * @summary Delete View
 * @request DELETE:/api/v1/db/meta/views/{viewId}
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (viewId: IdType, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the row color info from view.
 * 
 * @tags DB View
 * @name GetViewRowColor
 * @summary Get row color info
 * @request GET:/api/v1/db/meta/views/{viewId}/row-color
 * @response `200` `void` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    getViewRowColor: (viewId: IdType, params: RequestParams = {}) =>
      this.request<
        void,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/row-color`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the row color info from view.
 * 
 * @tags DB View
 * @name DeleteViewRowColor
 * @summary Delete row color info
 * @request DELETE:/api/v1/db/meta/views/{viewId}/row-color
 * @response `200` `void` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    deleteViewRowColor: (viewId: IdType, params: RequestParams = {}) =>
      this.request<
        void,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/row-color`,
        method: 'DELETE',
        ...params,
      }),

    /**
     * No description
     *
     * @tags DB View
     * @name ViewRowColorSelectAdd
     * @summary Set view row color select
     * @request POST:/api/v1/db/meta/views/{viewId}/row-color-select
     * @response `200` `void` OK
     */
    viewRowColorSelectAdd: (
      viewId: IdType,
      data: {
        /** Column ID to use for row coloring */
        fk_column_id: string;
        /** Whether to use the color as background */
        is_set_as_background: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/db/meta/views/${viewId}/row-color-select`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags DB View
     * @name ViewRowColorConditionAdd
     * @summary Add view row color condition
     * @request POST:/api/v1/db/meta/views/{viewId}/row-color-conditions
     * @response `200` `void` OK
     */
    viewRowColorConditionAdd: (
      viewId: IdType,
      data: {
        /** Color to apply to matching rows */
        color: string;
        /** Whether to use the color as background */
        is_set_as_background: boolean;
        /** Order of the condition */
        nc_order: number;
        filter: {
          /** Comparison operator */
          comparison_op:
            | 'eq'
            | 'neq'
            | 'ieq'
            | 'nieq'
            | 'gt'
            | 'gte'
            | 'lt'
            | 'lte'
            | 'like'
            | 'nlike'
            | 'in'
            | 'nin'
            | 'is'
            | 'isnot'
            | 'null'
            | 'notnull';
          /** Value to compare against */
          value: string;
          /** Column ID to filter on */
          fk_column_id: string;
        };
      },
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/db/meta/views/${viewId}/row-color-conditions`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags DB View
     * @name ViewRowColorConditionUpdate
     * @summary Update view row color condition
     * @request PATCH:/api/v1/db/meta/views/{viewId}/row-color-conditions/{id}
     * @response `200` `void` OK
     */
    viewRowColorConditionUpdate: (
      viewId: IdType,
      id: IdType,
      data: {
        /** Color to apply to matching rows */
        color: string;
        /** Whether to use the color as background */
        is_set_as_background: boolean;
        /** Order of the condition */
        nc_order: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/db/meta/views/${viewId}/row-color-conditions/${id}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * No description
     *
     * @tags DB View
     * @name ViewRowColorConditionDelete
     * @summary Delete view row color condition
     * @request DELETE:/api/v1/db/meta/views/{viewId}/row-color-conditions/{id}
     * @response `200` `void` OK
     */
    viewRowColorConditionDelete: (
      viewId: IdType,
      id: IdType,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/db/meta/views/${viewId}/row-color-conditions/${id}`,
        method: 'DELETE',
        ...params,
      }),

    /**
 * @description Show All Columns in a given View
 * 
 * @tags DB View
 * @name ShowAllColumn
 * @summary Show All Columns In View
 * @request POST:/api/v1/db/meta/views/{viewId}/show-all
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    showAllColumn: (
      viewId: IdType,
      query?: {
        ignoreIds?: any[];
      },
      params: RequestParams = {}
    ) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/show-all`,
        method: 'POST',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Hide All Columns in a given View
 * 
 * @tags DB View
 * @name HideAllColumn
 * @summary Hide All Columns In View
 * @request POST:/api/v1/db/meta/views/{viewId}/hide-all
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    hideAllColumn: (
      viewId: IdType,
      query?: {
        ignoreIds?: any[];
      },
      params: RequestParams = {}
    ) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/hide-all`,
        method: 'POST',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new grid view in a given Table
 * 
 * @tags DB View
 * @name GridCreate
 * @summary Create Grid View
 * @request POST:/api/v1/db/meta/tables/{tableId}/grids
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    gridCreate: (
      tableId: IdType,
      data: ViewCreateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/grids`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new form view in a given Table
 * 
 * @tags DB View
 * @name FormCreate
 * @summary Create Form View
 * @request POST:/api/v1/db/meta/tables/{tableId}/forms
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    formCreate: (
      tableId: IdType,
      data: ViewCreateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/forms`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the form data by Form ID
 * 
 * @tags DB View
 * @name FormUpdate
 * @summary Update Form View
 * @request PATCH:/api/v1/db/meta/forms/{formViewId}
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    formUpdate: (
      formViewId: IdType,
      data: FormUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/forms/${formViewId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the form data by Form ID
 * 
 * @tags DB View
 * @name FormRead
 * @summary Get Form
 * @request GET:/api/v1/db/meta/forms/{formViewId}
 * @response `200` `FormType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    formRead: (formViewId: IdType, params: RequestParams = {}) =>
      this.request<
        FormType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/forms/${formViewId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the form column(s) by Form View Column ID
 * 
 * @tags DB View
 * @name FormColumnUpdate
 * @summary Update Form Column
 * @request PATCH:/api/v1/db/meta/form-columns/{formViewColumnId}
 * @response `200` `FormColumnReqType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    formColumnUpdate: (
      formViewColumnId: IdType,
      data: FormColumnReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        FormColumnReqType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/form-columns/${formViewColumnId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update Grid View
 * 
 * @tags DB View
 * @name GridUpdate
 * @summary Update Grid View
 * @request PATCH:/api/v1/db/meta/grids/{viewId}
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    gridUpdate: (
      viewId: string,
      data: GridUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/grids/${viewId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description List all columns in the given Grid
 * 
 * @tags DB View
 * @name GridColumnsList
 * @summary List Grid Columns
 * @request GET:/api/v1/db/meta/grids/{gridId}/grid-columns
 * @response `200` `(GridColumnType)[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    gridColumnsList: (gridId: string, params: RequestParams = {}) =>
      this.request<
        GridColumnType[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/grids/${gridId}/grid-columns`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update grid column(s) in the given Grid
 * 
 * @tags DB View
 * @name GridColumnUpdate
 * @summary Update Grid Column
 * @request PATCH:/api/v1/db/meta/grid-columns/{columnId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    gridColumnUpdate: (
      columnId: IdType,
      data: GridColumnReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/grid-columns/${columnId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * No description
 * 
 * @tags DB View
 * @name GalleryCreate
 * @summary Create Gallery View
 * @request POST:/api/v1/db/meta/tables/{tableId}/galleries
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    galleryCreate: (
      tableId: IdType,
      data: ViewCreateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/galleries`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the Gallery View data with Gallery ID
 * 
 * @tags DB View
 * @name GalleryUpdate
 * @summary Update Gallery View
 * @request PATCH:/api/v1/db/meta/galleries/{galleryViewId}
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    galleryUpdate: (
      galleryViewId: string,
      data: GalleryUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/galleries/${galleryViewId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the Gallery View data with Gallery ID
 * 
 * @tags DB View
 * @name GalleryRead
 * @summary Get Gallery View
 * @request GET:/api/v1/db/meta/galleries/{galleryViewId}
 * @response `200` `GalleryType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    galleryRead: (galleryViewId: string, params: RequestParams = {}) =>
      this.request<
        GalleryType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/galleries/${galleryViewId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new Kanban View
 * 
 * @tags DB View
 * @name KanbanCreate
 * @summary Create Kanban View
 * @request POST:/api/v1/db/meta/tables/{tableId}/kanbans
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    kanbanCreate: (
      tableId: IdType,
      data: ViewCreateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/kanbans`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the Kanban View data with Kanban ID
 * 
 * @tags DB View
 * @name KanbanUpdate
 * @summary Update Kanban View
 * @request PATCH:/api/v1/db/meta/kanbans/{kanbanViewId}
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    kanbanUpdate: (
      kanbanViewId: string,
      data: KanbanUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/kanbans/${kanbanViewId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the Kanban View data by Kanban ID
 * 
 * @tags DB View
 * @name KanbanRead
 * @summary Get Kanban View
 * @request GET:/api/v1/db/meta/kanbans/{kanbanViewId}
 * @response `200` `KanbanType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    kanbanRead: (kanbanViewId: string, params: RequestParams = {}) =>
      this.request<
        KanbanType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/kanbans/${kanbanViewId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new Map View
 * 
 * @tags DB View
 * @name MapCreate
 * @summary Create Map View
 * @request POST:/api/v1/db/meta/tables/{tableId}/maps
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    mapCreate: (
      tableId: IdType,
      data: ViewCreateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/maps`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the Map View data by Map ID
 * 
 * @tags DB View
 * @name MapUpdate
 * @summary Update Map View
 * @request PATCH:/api/v1/db/meta/maps/{mapViewId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    mapUpdate: (
      mapViewId: string,
      data: MapUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/maps/${mapViewId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the Map View data by Map ID
 * 
 * @tags DB View
 * @name MapRead
 * @summary Get Map View
 * @request GET:/api/v1/db/meta/maps/{mapViewId}
 * @response `200` `MapType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    mapRead: (mapViewId: string, params: RequestParams = {}) =>
      this.request<
        MapType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/maps/${mapViewId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new Calendar View
 * 
 * @tags DB View
 * @name CalendarCreate
 * @summary Create Calendar View
 * @request POST:/api/v1/db/meta/tables/{tableId}/calendars
 * @response `200` `ViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    calendarCreate: (
      tableId: IdType,
      data: ViewCreateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/calendars`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the Calendar View data with Calendar ID
 * 
 * @tags DB View
 * @name CalendarUpdate
 * @summary Update Calendar View
 * @request PATCH:/api/v1/db/meta/calendars/{calendarViewId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    calendarUpdate: (
      calendarViewId: string,
      data: CalendarUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/calendars/${calendarViewId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the Calendar View data by Calendar ID
 * 
 * @tags DB View
 * @name CalendarRead
 * @summary Get Calendar View
 * @request GET:/api/v1/db/meta/calendars/{calendarViewId}
 * @response `200` `CalendarType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    calendarRead: (calendarViewId: string, params: RequestParams = {}) =>
      this.request<
        CalendarType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/calendars/${calendarViewId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  dbViewShare = {
    /**
 * @description List all shared views in a given Table
 * 
 * @tags DB View Share
 * @name List
 * @summary List Shared Views
 * @request GET:/api/v1/db/meta/tables/{tableId}/share
 * @response `200` `SharedViewListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (tableId: IdType, params: RequestParams = {}) =>
      this.request<
        SharedViewListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/share`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a shared view in a given View..
 * 
 * @tags DB View Share
 * @name Create
 * @summary Create Shared View
 * @request POST:/api/v1/db/meta/views/{viewId}/share
 * @response `200` `SharedViewReqType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (viewId: string, params: RequestParams = {}) =>
      this.request<
        SharedViewReqType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/share`,
        method: 'POST',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update a shared view in a given View..
 * 
 * @tags DB View Share
 * @name Update
 * @summary Update Shared View
 * @request PATCH:/api/v1/db/meta/views/{viewId}/share
 * @response `200` `SharedViewType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      viewId: string,
      data: SharedViewReqType & {
        /** Custom url path */
        custom_url_path?: StringOrNullType;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        SharedViewType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/share`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete a shared view in a given View.
 * 
 * @tags DB View Share
 * @name Delete
 * @summary Delete Shared View
 * @request DELETE:/api/v1/db/meta/views/{viewId}/share
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (viewId: string, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/share`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),
  };
  dbViewColumn = {
    /**
 * @description List all columns by ViewID
 * 
 * @tags DB View Column
 * @name List
 * @summary List Columns In View
 * @request GET:/api/v1/db/meta/views/{viewId}/columns
 * @response `200` `ColumnListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (viewId: string, params: RequestParams = {}) =>
      this.request<
        ColumnListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/columns`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new column in a given View
 * 
 * @tags DB View Column
 * @name Create
 * @summary Create Column in View
 * @request POST:/api/v1/db/meta/views/{viewId}/columns
 * @response `200` `ColumnType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (
      viewId: string,
      data: ViewColumnReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ColumnType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/columns`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update a column in a View. Applies `show` and `order` (plus `underline`/`bold`/`italic` on calendar, timeline and gantt views). Grid-only properties (`width`, `group_by`, `group_by_order`, `group_by_sort`) are ignored; set them via `PATCH /api/v1/db/meta/grid-columns/{columnId}`.
 * 
 * @tags DB View Column
 * @name Update
 * @summary Update View Column
 * @request PATCH:/api/v1/db/meta/views/{viewId}/columns/{columnId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      viewId: IdType,
      columnId: IdType,
      data: ViewColumnUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/columns/${columnId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  dbTableSort = {
    /**
 * @description List all the sort data in a given View
 * 
 * @tags DB Table Sort
 * @name List
 * @summary List View Sorts
 * @request GET:/api/v1/db/meta/views/{viewId}/sorts
 * @response `200` `SortListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (viewId: string, params: RequestParams = {}) =>
      this.request<
        SortListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/sorts`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the sort data in a given View
 * 
 * @tags DB Table Sort
 * @name Create
 * @summary Update View Sort
 * @request POST:/api/v1/db/meta/views/{viewId}/sorts
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (
      viewId: string,
      data: SortReqType & {
        /**
         * Push the sort to the top of the list
         * @example true
         */
        push_to_top?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/sorts`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the sort data by Sort ID
 * 
 * @tags DB Table Sort
 * @name Get
 * @summary Get Sort
 * @request GET:/api/v1/db/meta/sorts/{sortId}
 * @response `200` `SortType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    get: (sortId: string, params: RequestParams = {}) =>
      this.request<
        SortType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/sorts/${sortId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the sort data by Sort ID
 * 
 * @tags DB Table Sort
 * @name Update
 * @summary Update Sort
 * @request PATCH:/api/v1/db/meta/sorts/{sortId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (sortId: string, data: SortReqType, params: RequestParams = {}) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/sorts/${sortId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the sort data by Sort ID
 * 
 * @tags DB Table Sort
 * @name Delete
 * @summary Delete Sort
 * @request DELETE:/api/v1/db/meta/sorts/{sortId}
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (sortId: string, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/sorts/${sortId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),
  };
  dbTableFilter = {
    /**
 * @description Get the filter data in a given View
 * 
 * @tags DB Table Filter
 * @name Read
 * @summary Get View Filter
 * @request GET:/api/v1/db/meta/views/{viewId}/filters
 * @response `200` `FilterListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    read: (
      viewId: string,
      query?: {
        includeAllFilters?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        FilterListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/filters`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the filter data in a given View
 * 
 * @tags DB Table Filter
 * @name Create
 * @summary Create View Filter
 * @request POST:/api/v1/db/meta/views/{viewId}/filters
 * @response `200` `FilterType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (viewId: string, data: FilterReqType, params: RequestParams = {}) =>
      this.request<
        FilterType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/views/${viewId}/filters`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the filter data with a given Filter ID
 * 
 * @tags DB Table Filter
 * @name Get
 * @summary Get Filter
 * @request GET:/api/v1/db/meta/filters/{filterId}
 * @response `200` `FilterType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    get: (filterId: IdType, params: RequestParams = {}) =>
      this.request<
        FilterType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/filters/${filterId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the filter data with a given Filter ID
 * 
 * @tags DB Table Filter
 * @name Update
 * @summary Update Filter
 * @request PATCH:/api/v1/db/meta/filters/{filterId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      filterId: IdType,
      data: FilterReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/filters/${filterId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the filter data with a given Filter ID
 * 
 * @tags DB Table Filter
 * @name Delete
 * @summary Delete Filter
 * @request DELETE:/api/v1/db/meta/filters/{filterId}
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (filterId: IdType, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/filters/${filterId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Get Filter Group Children of a given group ID
 * 
 * @tags DB Table Filter
 * @name ChildrenRead
 * @summary Get Filter Group Children
 * @request GET:/api/v1/db/meta/filters/{filterGroupId}/children
 * @response `200` `FilterListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    childrenRead: (filterGroupId: IdType, params: RequestParams = {}) =>
      this.request<
        FilterListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/filters/${filterGroupId}/children`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  dbTableWebhookFilter = {
    /**
 * @description Get the filter data in a given Hook
 * 
 * @tags DB Table Webhook Filter
 * @name Read
 * @summary Get Hook Filter
 * @request GET:/api/v1/db/meta/hooks/{hookId}/filters
 * @response `200` `FilterListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    read: (hookId: IdType, params: RequestParams = {}) =>
      this.request<
        FilterListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/hooks/${hookId}/filters`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create filter(s) in a given Hook
 * 
 * @tags DB Table Webhook Filter
 * @name Create
 * @summary Create Hook Filter
 * @request POST:/api/v1/db/meta/hooks/{hookId}/filters
 * @response `200` `FilterType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (hookId: IdType, data: FilterReqType, params: RequestParams = {}) =>
      this.request<
        FilterType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/hooks/${hookId}/filters`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  dbTableWebhookLogs = {
    /**
 * @description List the log data in a given Hook
 * 
 * @tags DB Table Webhook Logs
 * @name List
 * @summary List Hook Logs
 * @request GET:/api/v1/db/meta/hooks/{hookId}/logs
 * @response `200` `HookLogListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (
      hookId: IdType,
      query?: {
        /** @min 1 */
        limit?: number;
        /** @min 0 */
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        HookLogListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/hooks/${hookId}/logs`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  dbTableRow = {
    /**
 * @description List all table rows in a given table and base
 * 
 * @tags DB Table Row
 * @name List
 * @summary List Table Rows
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}
 * @response `200` `{
  \** List of data objects *\
  list: (object)[],
  \** Paginated Info *\
  pageInfo: PaginatedType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (
      orgs: string,
      baseName: string,
      tableName: string,
      query?: {
        /** Which fields to be shown */
        fields?: any[];
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
        /**
         * Limit in rows
         * @min 1
         */
        limit?: number;
        /** Used for multiple sort queries */
        sortArrJson?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
        /** Comma separated list of pks */
        pks?: string;
        /** Get hidden columns on List Api */
        getHiddenColumns?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** List of data objects */
          list: object[];
          /** Paginated Info */
          pageInfo: PaginatedType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new row in a given table and base.
 * 
 * @tags DB Table Row
 * @name Create
 * @summary Create Table Row
 * @request POST:/api/v1/db/data/{orgs}/{baseName}/{tableName}
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (
      orgs: string,
      baseName: string,
      tableName: string,
      data: object,
      query?: {
        before?: string;
        undo?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Return the first result of the target Table Row
 * 
 * @tags DB Table Row
 * @name FindOne
 * @summary Find One Table Row
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/find-one
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    findOne: (
      orgs: string,
      baseName: string,
      tableName: string,
      query?: {
        fields?: any[];
        sort?: any[];
        where?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/find-one`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
     * @description Get the result grouped by the given query
     *
     * @tags DB Table Row
     * @name GroupBy
     * @summary Group By Table Row
     * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/groupby
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    groupBy: (
      orgs: string,
      baseName: string,
      tableName: string,
      query?: {
        /** Column name of the column you want to group by, eg. `column_name=column1` */
        column_name?: string;
        sort?: any[];
        where?: string;
        /** @min 1 */
        limit?: number;
        /** @min 0 */
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/groupby`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
     * @description Get the number of groups by the given query
     *
     * @tags DB Table Row
     * @name GroupByCount
     * @summary Group By Table Row Count
     * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/groupby/count
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    groupByCount: (
      orgs: string,
      baseName: string,
      tableName: string,
      query?: {
        /** Column name of the column you want to group by, eg. `column_name=column1` */
        column_name?: string;
        sort?: any[];
        where?: string;
        /** @min 0 */
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/groupby/count`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the grouped data By Column ID. Used in Kanban View.
 * 
 * @tags DB Table Row
 * @name GroupedDataList
 * @summary Table Group by Column
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/group/{columnId}
 * @response `200` `(any)[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    groupedDataList: (
      orgs: string,
      baseName: string,
      tableName: string,
      columnId: IdType,
      query?: {
        fields?: any[];
        sort?: any[];
        where?: string;
        /** Query params for nested data */
        nested?: any;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        any[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/group/${columnId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the Table Row by Row ID
 * 
 * @tags DB Table Row
 * @name Read
 * @summary Get Table Row
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/{rowId}
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    read: (
      orgs: string,
      baseName: string,
      tableName: string,
      rowId: any,
      query?: {
        /** To get Hidden Columns */
        getHiddenColumn?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/${rowId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the Table Row
 * 
 * @tags DB Table Row
 * @name Update
 * @summary Update Table Row
 * @request PATCH:/api/v1/db/data/{orgs}/{baseName}/{tableName}/{rowId}
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      orgs: string,
      baseName: string,
      tableName: string,
      rowId: any,
      data: object,
      query?: {
        /** To get Hidden Columns */
        getHiddenColumn?: boolean;
        /** When 'true', backend auto-casts incoming values (e.g. creates missing select options) instead of rejecting them. */
        typecast?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/${rowId}`,
        method: 'PATCH',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the Table Row
 * 
 * @tags DB Table Row
 * @name Delete
 * @summary Delete Table Row
 * @request DELETE:/api/v1/db/data/{orgs}/{baseName}/{tableName}/{rowId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (
      orgs: string,
      baseName: string,
      tableName: string,
      rowId: any,
      query?: {
        /** To get Hidden Columns */
        getHiddenColumn?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/${rowId}`,
        method: 'DELETE',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description check row with provided primary key exists or not
 * 
 * @tags DB Table Row
 * @name Exist
 * @summary Does Table Row Exist
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/{rowId}/exist
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    exist: (
      orgs: string,
      baseName: string,
      tableName: string,
      rowId: any,
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/${rowId}/exist`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Bulk upsert table rows in one go.
 * 
 * @tags DB Table Row
 * @name BulkUpsert
 * @summary Bulk Upsert Table Rows
 * @request POST:/api/v1/db/data/bulk/{orgs}/{baseName}/{tableName}/upsert
 * @response `200` `(any)[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    bulkUpsert: (
      orgs: string,
      baseName: string,
      tableName: string,
      data: object[],
      query?: {
        /** When 'true', backend auto-casts incoming values (e.g. creates missing select options) instead of rejecting them. */
        typecast?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        any[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/bulk/${orgs}/${baseName}/${tableName}/upsert`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Bulk insert table rows in one go.
 * 
 * @tags DB Table Row
 * @name BulkCreate
 * @summary Bulk Insert Table Rows
 * @request POST:/api/v1/db/data/bulk/{orgs}/{baseName}/{tableName}
 * @response `200` `({
  id?: string,

})[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    bulkCreate: (
      orgs: string,
      baseName: string,
      tableName: string,
      data: object[],
      query?: {
        undo?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          id?: string;
        }[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/bulk/${orgs}/${baseName}/${tableName}`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Bulk Update Table Rows by given IDs
 * 
 * @tags DB Table Row
 * @name BulkUpdate
 * @summary Bulk Update Table Rows by IDs
 * @request PATCH:/api/v1/db/data/bulk/{orgs}/{baseName}/{tableName}
 * @response `200` `(number)[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    bulkUpdate: (
      orgs: string,
      baseName: string,
      tableName: string,
      data: object[],
      query?: {
        /** When 'true', backend auto-casts incoming values (e.g. creates missing select options) instead of rejecting them. */
        typecast?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        number[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/bulk/${orgs}/${baseName}/${tableName}`,
        method: 'PATCH',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Bulk Delete Table Rows by given IDs
 * 
 * @tags DB Table Row
 * @name BulkDelete
 * @summary Bulk Delete Table Rows by IDs
 * @request DELETE:/api/v1/db/data/bulk/{orgs}/{baseName}/{tableName}
 * @response `200` `(number)[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    bulkDelete: (
      orgs: string,
      baseName: string,
      tableName: string,
      data: object[],
      params: RequestParams = {}
    ) =>
      this.request<
        number[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/bulk/${orgs}/${baseName}/${tableName}`,
        method: 'DELETE',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Bulk Update all Table Rows if the condition is true
 * 
 * @tags DB Table Row
 * @name BulkUpdateAll
 * @summary Bulk Update Table Rows with Conditions
 * @request PATCH:/api/v1/db/data/bulk/{orgs}/{baseName}/{tableName}/all
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    bulkUpdateAll: (
      orgs: string,
      baseName: string,
      tableName: string,
      data: object,
      query?: {
        where?: string;
        viewId?: string;
        /** Comma separated list of pks */
        skipPks?: string;
        /** JSON array of filters scoping the rows to update, as accepted by the list endpoints */
        filterArrJson?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/bulk/${orgs}/${baseName}/${tableName}/all`,
        method: 'PATCH',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Bulk Delete all Table Rows if the condition is true
 * 
 * @tags DB Table Row
 * @name BulkDeleteAll
 * @summary Bulk Delete Table Rows with Conditions
 * @request DELETE:/api/v1/db/data/bulk/{orgs}/{baseName}/{tableName}/all
 * @response `200` `(object)[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    bulkDeleteAll: (
      orgs: string,
      baseName: string,
      tableName: string,
      query?: {
        where?: string;
        viewId?: string;
        /** Comma separated list of pks */
        skipPks?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/bulk/${orgs}/${baseName}/${tableName}/all`,
        method: 'DELETE',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description List all nested relations rows
 * 
 * @tags DB Table Row
 * @name NestedList
 * @summary List Nested Relations Rows
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/{rowId}/{relationType}/{columnName}
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    nestedList: (
      orgs: string,
      baseName: string,
      tableName: string,
      rowId: any,
      relationType: 'mm' | 'hm' | 'bt' | 'oo' | 'ln',
      columnName: string,
      query?: {
        /** @min 1 */
        limit?: number;
        /** @min 0 */
        offset?: number;
        where?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/${rowId}/${relationType}/${columnName}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new nested relations row
 * 
 * @tags DB Table Row
 * @name NestedAdd
 * @summary Create Nested Relations Row
 * @request POST:/api/v1/db/data/{orgs}/{baseName}/{tableName}/{rowId}/{relationType}/{columnName}/{refRowId}
 * @response `200` `{
  \** @example The relation data has been created successfully *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    nestedAdd: (
      orgs: string,
      baseName: string,
      tableName: string,
      rowId: any,
      relationType: 'mm' | 'hm' | 'bt' | 'oo' | 'ln',
      columnName: string,
      refRowId: string,
      query?: {
        /** Which fields to be shown */
        fields?: any[];
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
        /**
         * Limit in rows
         * @min 1
         */
        limit?: number;
        /** Used for multiple sort queries */
        sortArrJson?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** @example The relation data has been created successfully */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/${rowId}/${relationType}/${columnName}/${refRowId}`,
        method: 'POST',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete a new nested relations row
 * 
 * @tags DB Table Row
 * @name NestedRemove
 * @summary Delete Nested Relations Row
 * @request DELETE:/api/v1/db/data/{orgs}/{baseName}/{tableName}/{rowId}/{relationType}/{columnName}/{refRowId}
 * @response `200` `{
  \** @example The relation data has been deleted successfully *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    nestedRemove: (
      orgs: string,
      baseName: string,
      tableName: string,
      rowId: any,
      relationType: 'mm' | 'hm' | 'bt' | 'oo' | 'ln',
      columnName: string,
      refRowId: string,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** @example The relation data has been deleted successfully */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/${rowId}/${relationType}/${columnName}/${refRowId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the table rows but exculding the current record's children and parent
 * 
 * @tags DB Table Row
 * @name NestedChildrenExcludedList
 * @summary Referenced Table Rows Excluding Current Record's Children / Parent
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/{rowId}/{relationType}/{columnName}/exclude
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    nestedChildrenExcludedList: (
      orgs: string,
      baseName: string,
      tableName: string,
      rowId: any,
      relationType: 'mm' | 'hm' | 'bt' | 'oo' | 'ln',
      columnName: string,
      query?: {
        /** @min 1 */
        limit?: number;
        /** @min 0 */
        offset?: number;
        where?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/${rowId}/${relationType}/${columnName}/exclude`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  dbViewRow = {
    /**
 * @description Get the grouped data By Column ID. Used in Kanban View.
 * 
 * @tags DB View Row
 * @name GroupedDataList
 * @summary Table Group by Column
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}/group/{columnId}
 * @response `200` `(any)[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    groupedDataList: (
      orgs: IdType,
      baseName: string,
      tableName: string,
      viewName: string,
      columnId: IdType,
      query?: {
        fields?: any[];
        sort?: any[];
        where?: string;
        /** Query params for nested data */
        nested?: any;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        any[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}/group/${columnId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description List all table view rows
 * 
 * @tags DB View Row
 * @name List
 * @summary List Table View Rows
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}
 * @response `200` `{
  \** List of table view rows *\
  list: (object)[],
  \** Paginated Info *\
  pageInfo: PaginatedType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      query?: {
        fields?: any[];
        sort?: any[];
        where?: string;
        /** Query params for nested data */
        nested?: any;
        offset?: number;
        getHiddenColumns?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** List of table view rows */
          list: object[];
          /** Paginated Info */
          pageInfo: PaginatedType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new row in the given Table View
 * 
 * @tags DB View Row
 * @name Create
 * @summary Create Table View Row
 * @request POST:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      data: object,
      query?: {
        before?: string;
        undo?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Return the first result of table view rows with the given query
 * 
 * @tags DB View Row
 * @name FindOne
 * @summary Find One Table View Row
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}/find-one
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    findOne: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      query?: {
        fields?: any[];
        sort?: any[];
        where?: string;
        /** Query params for nested data */
        nested?: any;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}/find-one`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the table view rows grouped by the given query
 * 
 * @tags DB View Row
 * @name GroupBy
 * @summary Group By Table View Row
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}/groupby
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    groupBy: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      query?: {
        /** Column name of the column you want to group by, eg. `column_name=column1` */
        column_name?: string;
        sort?: any[];
        where?: string;
        /** @min 1 */
        limit?: number;
        /** @min 0 */
        offset?: number;
        /** JSON array of filters applied on top of the view's own */
        filterArrJson?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}/groupby`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the table view rows grouped by count the given query
 * 
 * @tags DB View Row
 * @name GroupByCount
 * @summary Count of Group By Table View Row
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}/groupby/count
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    groupByCount: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      query?: {
        /** Column name of the column you want to group by, eg. `column_name=column1` */
        column_name?: string;
        sort?: any[];
        where?: string;
        /** @min 0 */
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}/groupby/count`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Count how many rows in the given Table View
 * 
 * @tags DB View Row
 * @name Count
 * @summary Count Table View Rows
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}/count
 * @response `200` `{
  count?: number,

}` OK
 */
    count: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      query?: {
        where?: string;
        /** Query params for nested data */
        nested?: any;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          count?: number;
        },
        any
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}/count`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the target Table View Row
 * 
 * @tags DB View Row
 * @name Read
 * @summary Get Table View Row
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}/{rowId}
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    read: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      rowId: any,
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}/${rowId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the target Table View Row
 * 
 * @tags DB View Row
 * @name Update
 * @summary Update Table View Row
 * @request PATCH:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}/{rowId}
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      rowId: any,
      data: object,
      query?: {
        /** When 'true', backend auto-casts incoming values (e.g. creates missing select options) instead of rejecting them. */
        typecast?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}/${rowId}`,
        method: 'PATCH',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the target Table View Row
 * 
 * @tags DB View Row
 * @name Delete
 * @summary Delete Table View Row
 * @request DELETE:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}/{rowId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      rowId: any,
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}/${rowId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Check row with provided primary key exists or not
 * 
 * @tags DB View Row
 * @name Exist
 * @summary Does Table View Row Exist
 * @request GET:/api/v1/db/data/{orgs}/{baseName}/{tableName}/views/{viewName}/{rowId}/exist
 * @response `201` `number` Created
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    exist: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      rowId: any,
      params: RequestParams = {}
    ) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/data/${orgs}/${baseName}/${tableName}/views/${viewName}/${rowId}/exist`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  dbCalendarViewRow = {
    /**
     * @description List all rows in Calendar View of a Table
     *
     * @tags DB Calendar View Row
     * @name List
     * @summary List rows in Calendar View of a Table
     * @request GET:/api/v1/db/calendar-data/{orgs}/{baseName}/{tableName}/views/{viewName}
     */
    list: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      query: {
        from_date: string;
        prev_date: string;
        next_date: string;
        to_date: string;
        fields?: any[];
        sort?: any[];
        where?: string;
        /** Query params for nested data */
        nested?: any;
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<any, any>({
        path: `/api/v1/db/calendar-data/${orgs}/${baseName}/${tableName}/views/${viewName}`,
        method: 'GET',
        query: query,
        ...params,
      }),

    /**
     * @description List all rows in Calendar View of a Table
     *
     * @tags DB Calendar View Row
     * @name PublicDataCalendarRowList
     * @summary List rows in Calendar View of a Table
     * @request GET:/api/v1/db/public/calendar-view/{sharedViewUuid}
     */
    publicDataCalendarRowList: (
      sharedViewUuid: string,
      query: {
        from_date: string;
        to_date: string;
        prev_date: string;
        next_date: string;
        fields?: any[];
        sort?: any[];
        where?: string;
        /** Query params for nested data */
        nested?: any;
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<any, any>({
        path: `/api/v1/db/public/calendar-view/${sharedViewUuid}`,
        method: 'GET',
        query: query,
        ...params,
      }),
  };
  api = {
    /**
     * No description
     *
     * @name ResponsesApi
     * @request RESPONSES:/api/v1/db/calendar-data/{orgs}/{baseName}/{tableName}/views/{viewName}
     */
    responsesApi: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      params: RequestParams = {}
    ) =>
      this.request<any, any>({
        path: `/api/v1/db/calendar-data/${orgs}/${baseName}/${tableName}/views/${viewName}`,
        method: 'RESPONSES',
        ...params,
      }),

    /**
     * No description
     *
     * @name ResponsesApi2
     * @request RESPONSES:/api/v1/db/public/calendar-view/{sharedViewUuid}
     * @originalName responsesApi
     * @duplicate
     */
    responsesApi2: (sharedViewUuid: string, params: RequestParams = {}) =>
      this.request<any, any>({
        path: `/api/v1/db/public/calendar-view/${sharedViewUuid}`,
        method: 'RESPONSES',
        ...params,
      }),
  };
  dbCalendarViewRowCount = {
    /**
 * @description Get the count of table view rows grouped by the dates
 * 
 * @tags DB Calendar View Row Count
 * @name DbCalendarViewRowCount
 * @summary Count of Records in Dates in Calendar View
 * @request GET:/api/v1/db/calendar-data/{orgs}/{baseName}/{tableName}/views/{viewName}/countByDate/
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dbCalendarViewRowCount: (
      orgs: string,
      baseName: string,
      tableName: string,
      viewName: string,
      query: {
        from_date: string;
        to_date: string;
        prev_date: string;
        next_date: string;
        sort?: any[];
        where?: string;
        /** IANA time zone for date conditions in `where` and in view filters without a time zone of their own */
        whereTz?: string;
        /** @min 1 */
        limit?: number;
        /** @min 0 */
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/calendar-data/${orgs}/${baseName}/${tableName}/views/${viewName}/countByDate/`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  public = {
    /**
 * No description
 * 
 * @tags Public
 * @name DataCalendarRowCount
 * @summary Count of Records in Dates in Calendar View
 * @request GET:/api/v1/db/public/calendar-view/{sharedViewUuid}/countByDate
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataCalendarRowCount: (
      sharedViewUuid: string,
      query: {
        from_date: string;
        prev_date: string;
        next_date: string;
        to_date: string;
        sort?: any[];
        where?: string;
        /** @min 1 */
        limit?: number;
        /** @min 0 */
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/public/calendar-view/${sharedViewUuid}/countByDate`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Reports a publicly shared view, form, interface, dashboard or artifact for abuse. Callable anonymously.
 * 
 * @tags Public
 * @name AbuseReportCreate
 * @summary Report a public share for abuse
 * @request POST:/api/v2/public/abuse-reports
 * @response `204` `void` Report received
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    abuseReportCreate: (data: AbuseReportReqType, params: RequestParams = {}) =>
      this.request<
        void,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/public/abuse-reports`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
 * @description Count how many rows in the given Table View
 * 
 * @tags Public
 * @name DbViewRowCount
 * @summary Count Table View Rows
 * @request GET:/api/v2/public/shared-view/{sharedViewUuid}/count
 * @response `200` `{
  count?: number,

}` OK
 */
    dbViewRowCount: (
      sharedViewUuid: string,
      query?: {
        where?: string;
        /** Query params for nested data */
        nested?: any;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          count?: number;
        },
        any
      >({
        path: `/api/v2/public/shared-view/${sharedViewUuid}/count`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Read bulk data from a given table with provided filters
 * 
 * @tags Public
 * @name DataTableBulkDataList
 * @summary Read Shared View Bulk Data List
 * @request POST:/api/v2/public/shared-view/{sharedViewUuid}/bulk/dataList
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataTableBulkDataList: (
      sharedViewUuid: string,
      data: object[],
      query?: {
        /** Extra filtering */
        where?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/public/shared-view/${sharedViewUuid}/bulk/dataList`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Read aggregated data from a given table
 * 
 * @tags Public
 * @name DataTableAggregate
 * @summary Read Shared View Aggregated Data
 * @request GET:/api/v2/public/shared-view/{sharedViewUuid}/aggregate
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataTableAggregate: (
      sharedViewUuid: string,
      query?: {
        /** Extra filtering */
        where?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
        /** List of fields to be aggregated */
        aggregation?: object[];
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/public/shared-view/${sharedViewUuid}/aggregate`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Read bulk aggregated data from a given table with provided filters
 * 
 * @tags Public
 * @name DataTableBulkAggregate
 * @summary Read Shared View Bulk Aggregated Data
 * @request POST:/api/v2/public/shared-view/{sharedViewUuid}/bulk/aggregate
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataTableBulkAggregate: (
      sharedViewUuid: string,
      data: object[],
      query?: {
        /** Extra filtering */
        where?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
        /** List of fields to be aggregated */
        aggregation?: object[];
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/public/shared-view/${sharedViewUuid}/bulk/aggregate`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Download attachment from a shared view
 * 
 * @tags Public
 * @name DataAttachmentDownload
 * @summary Get Shared View Attachment
 * @request GET:/api/v2/public/shared-view/{sharedViewUuid}/downloadAttachment/{columnId}/{rowId}
 * @response `200` `{
  \** URL to download the attachment *\
  url?: string,
  \** Path to download the attachment *\
  path?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataAttachmentDownload: (
      sharedViewUuid: string,
      columnId: IdType,
      rowId: any,
      query?: {
        /** URL or Path of the attachment */
        urlOrPath?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** URL to download the attachment */
          url?: string;
          /** Path to download the attachment */
          path?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/public/shared-view/${sharedViewUuid}/downloadAttachment/${columnId}/${rowId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description List Shared View Grouped Data
 * 
 * @tags Public
 * @name GroupedDataList
 * @summary List Shared View Grouped Data
 * @request GET:/api/v1/db/public/shared-view/{sharedViewUuid}/group/{columnId}
 * @response `200` `({
  \** The Grouped Key *\
  key: string,
  \** the paginated result of the given key *\
  value: {
  \** List of the target data *\
  list: (object)[],
  \** Paginated Info *\
  pageInfo: PaginatedType,

},

})[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    groupedDataList: (
      sharedViewUuid: string,
      columnId: IdType,
      query?: {
        /** Which fields to be shown */
        fields?: any[];
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
        /**
         * Limit in rows
         * @min 1
         */
        limit?: number;
        /** Used for multiple sort queries */
        sortArrJson?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** The Grouped Key */
          key: string;
          /** the paginated result of the given key */
          value: {
            /** List of the target data */
            list: object[];
            /** Paginated Info */
            pageInfo: PaginatedType;
          };
        }[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/public/shared-view/${sharedViewUuid}/group/${columnId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description List all shared view rows
 * 
 * @tags Public
 * @name DataList
 * @summary List Shared View Rows
 * @request GET:/api/v1/db/public/shared-view/{sharedViewUuid}/rows
 * @response `200` `SharedViewListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataList: (
      sharedViewUuid: string,
      query?: {
        /** Which fields to be shown */
        fields?: any[];
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
        /**
         * Limit in rows
         * @min 1
         */
        limit?: number;
        /** Used for multiple sort queries */
        sortArrJson?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
        /** Comma separated list of pks */
        pks?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        SharedViewListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/public/shared-view/${sharedViewUuid}/rows`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new row for the target shared view
 * 
 * @tags Public
 * @name DataCreate
 * @summary Create Share View Row
 * @request POST:/api/v1/db/public/shared-view/{sharedViewUuid}/rows
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataCreate: (
      sharedViewUuid: string,
      data: any,
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/public/shared-view/${sharedViewUuid}/rows`,
        method: 'POST',
        body: data,
        type: ContentType.FormData,
        format: 'json',
        ...params,
      }),

    /**
 * @description List all shared view rows grouped by a column
 * 
 * @tags Public
 * @name DataGroupBy
 * @summary List Shared View Rows
 * @request GET:/api/v1/db/public/shared-view/{sharedViewUuid}/groupby
 * @response `200` `SharedViewListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataGroupBy: (
      sharedViewUuid: string,
      query?: {
        /** Which fields to be shown */
        fields?: any[];
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
        /**
         * Limit in rows
         * @min 1
         */
        limit?: number;
        /** Used for multiple sort queries */
        sortArrJson?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
        /** Columns to group by */
        column_name?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        SharedViewListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/public/shared-view/${sharedViewUuid}/groupby`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the number of groups by the given query
 * 
 * @tags Public
 * @name DataGroupByCount
 * @summary Group By Table Row Count
 * @request GET:/api/v2/public/shared-view/{sharedViewUuid}/groupby/count
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataGroupByCount: (
      sharedViewUuid: string,
      query?: {
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
        /** Columns to group by */
        column_name?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/public/shared-view/${sharedViewUuid}/groupby/count`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description List all nested list data in a given shared view
 * 
 * @tags Public
 * @name DataNestedList
 * @summary List Nested List Data
 * @request GET:/api/v1/db/public/shared-view/{sharedViewUuid}/rows/{rowId}/{relationType}/{columnName}
 * @response `200` `{
  \** List of data objects *\
  list: (object)[],
  \** Paginated info *\
  pageInfo: PaginatedType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataNestedList: (
      sharedViewUuid: string,
      rowId: any,
      relationType: 'mm' | 'hm' | 'bt' | 'oo' | 'ln',
      columnName: string,
      query?: {
        /** Which fields to be shown */
        fields?: any[];
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
        /**
         * Limit in rows
         * @min 1
         */
        limit?: number;
        /** Used for multiple sort queries */
        sortArrJson?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** List of data objects */
          list: object[];
          /** Paginated info */
          pageInfo: PaginatedType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/public/shared-view/${sharedViewUuid}/rows/${rowId}/${relationType}/${columnName}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description List Nested Data Relation
 * 
 * @tags Public
 * @name DataRelationList
 * @summary List Nested Data Relation
 * @request GET:/api/v1/db/public/shared-view/{sharedViewUuid}/nested/{columnName}
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dataRelationList: (
      sharedViewUuid: string,
      columnName: string,
      query?: {
        /** Which fields to be shown */
        fields?: any[];
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
        /**
         * Limit in rows
         * @min 1
         */
        limit?: number;
        /** Used for multiple sort queries */
        sortArrJson?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/public/shared-view/${sharedViewUuid}/nested/${columnName}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get Share Source Meta
 * 
 * @tags Public
 * @name SharedBaseGet
 * @summary Get Share Source Meta
 * @request GET:/api/v1/db/public/shared-base/{sharedBaseUuid}/meta
 * @response `200` `{
  \** Base ID *\
  base_id?: string,
  \** Base Title *\
  base_title?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    sharedBaseGet: (sharedBaseUuid: string, params: RequestParams = {}) =>
      this.request<
        {
          /** Base ID */
          base_id?: string;
          /** Base Title */
          base_title?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/public/shared-base/${sharedBaseUuid}/meta`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Get Share View Meta
 * 
 * @tags Public
 * @name SharedViewMetaGet
 * @summary Get Share View Meta
 * @request GET:/api/v1/db/public/shared-view/{sharedViewUuid}/meta
 * @response `200` `(ViewType & {
  relatedMetas?: any,
  client?: string,
  source_id?: string,
  columns?: ((GridColumnType | FormColumnType | GalleryColumnType | (GridColumnType & FormColumnType & GalleryColumnType)) & ColumnType),
  \** Model for Table *\
  model?: TableType,

} & {
  view?: (FormType | GridType | GalleryType | (FormType & GridType & GalleryType)),

})` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    sharedViewMetaGet: (sharedViewUuid: string, params: RequestParams = {}) =>
      this.request<
        ViewType & {
          relatedMetas?: any;
          client?: string;
          source_id?: string;
          columns?: (
            | GridColumnType
            | FormColumnType
            | GalleryColumnType
            | (GridColumnType & FormColumnType & GalleryColumnType)
          ) &
            ColumnType;
          /** Model for Table */
          model?: TableType;
        } & {
          view?:
            | FormType
            | GridType
            | GalleryType
            | (FormType & GridType & GalleryType);
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/public/shared-view/${sharedViewUuid}/meta`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * No description
     *
     * @tags Public
     * @name SharedErdMetaGet
     * @request GET:/api/v1/db/public/shared-erd/{sharedErdUuid}/meta
     */
    sharedErdMetaGet: (sharedErdUuid: string, params: RequestParams = {}) =>
      this.request<any, any>({
        path: `/api/v1/db/public/shared-erd/${sharedErdUuid}/meta`,
        method: 'GET',
        ...params,
      }),

    /**
     * @description Trigger export as job
     *
     * @tags Public
     * @name ExportData
     * @summary Trigger export as job
     * @request POST:/api/v2/public/export/{publicDataUuid}/{exportAs}
     */
    exportData: (
      publicDataUuid: IdType,
      exportAs: 'csv',
      data: object,
      params: RequestParams = {}
    ) =>
      this.request<any, any>({
        path: `/api/v2/public/export/${publicDataUuid}/${exportAs}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),
  };
  dbDataTableBulkList = {
    /**
 * @description Read bulk data from a given table with given filters
 * 
 * @tags DB Data Table Bulk List
 * @name DbDataTableBulkList
 * @summary Read Bulk Data
 * @request POST:/api/v2/tables/{tableId}/bulk/dataList
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dbDataTableBulkList: (
      tableId: string,
      query: {
        /** View ID is required */
        viewId: string;
        /** Extra filtering */
        where?: string;
      },
      data: object[],
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/bulk/dataList`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  oAuth = {
    /**
 * @description Retrieve public information about an OAuth client for authorization display
 * 
 * @tags OAuth
 * @name V2PublicOauthClientDetail
 * @summary Get OAuth Client Information
 * @request GET:/api/v2/public/oauth/client/{clientId}
 * @response `200` `{
  \** OAuth client identifier *\
  client_id: string,
  \** Application name *\
  client_name: string,
  \**
   * Application homepage URL
   * @format uri
   *\
  client_uri?: string,
  \** Application logo URL or file metadata *\
  logo_uri?: (string | {
  path?: string,
  title?: string,
  mimetype?: string,
  size?: number,

}),
  \** Application description *\
  client_description?: string,
  \** Registered redirect URIs *\
  redirect_uris: (string)[],
  \** OAuth client type *\
  client_type: "public" | "confidential",
  \** Registered by an instance admin. Unverified clients are shown with a warning and without a logo. *\
  verified: boolean,

}` OAuth client information
 * @response `400` `{
  \** @example invalid_client_id *\
  error?: string,
  \** @example The client ID format is invalid *\
  error_description?: string,

}` Invalid client ID format
 * @response `404` `{
  \** @example client_not_found *\
  error?: string,
  \** @example The requested OAuth client does not exist *\
  error_description?: string,

}` OAuth client not found
 */
    v2PublicOauthClientDetail: (clientId: string, params: RequestParams = {}) =>
      this.request<
        {
          /** OAuth client identifier */
          client_id: string;
          /** Application name */
          client_name: string;
          /**
           * Application homepage URL
           * @format uri
           */
          client_uri?: string;
          /** Application logo URL or file metadata */
          logo_uri?:
            | string
            | {
                path?: string;
                title?: string;
                mimetype?: string;
                size?: number;
              };
          /** Application description */
          client_description?: string;
          /** Registered redirect URIs */
          redirect_uris: string[];
          /** OAuth client type */
          client_type: 'public' | 'confidential';
          /** Registered by an instance admin. Unverified clients are shown with a warning and without a logo. */
          verified: boolean;
        },
        | {
            /** @example invalid_client_id */
            error?: string;
            /** @example The client ID format is invalid */
            error_description?: string;
          }
        | {
            /** @example client_not_found */
            error?: string;
            /** @example The requested OAuth client does not exist */
            error_description?: string;
          }
      >({
        path: `/api/v2/public/oauth/client/${clientId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Handle OAuth authorization request with user approval/denial
 * 
 * @tags OAuth
 * @name Authorize
 * @summary OAuth Authorization
 * @request POST:/api/v2/oauth/authorize
 * @response `200` `{
  \**
   * URL to redirect the user to
   * @format uri
   *\
  redirect_url?: string,

}` Authorization processed successfully
 * @response `400` `{
  \** @example Missing required parameters: client_id, redirect_uri *\
  message?: string,

}` Missing required parameters
 */
    authorize: (
      data: {
        /**
         * The client identifier
         * @example your-client-id
         */
        client_id: string;
        /**
         * The client redirection URI
         * @format uri
         * @example https://your-app.com/callback
         */
        redirect_uri: string;
        /**
         * Opaque value used to maintain state between request and callback
         * @example xyz123
         */
        state?: string;
        /**
         * Whether the user approved the authorization request
         * @example true
         */
        approved?: boolean;
        /**
         * PKCE code challenge
         * @example dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
         */
        code_challenge?: string;
        /**
         * PKCE code challenge method
         * @example S256
         */
        code_challenge_method?: 'S256' | 'plain';
        /**
         * Space-delimited capability scopes the client is requesting, each '<category>:<level>' with level read, write or delete (e.g. records:read). When present the consent is locked to exactly these permissions and records no tools. EE only.
         * @example records:read tables:read
         */
        scope?: string;
        /**
         * Workspace the consent is limited to. EE only.
         * @example w1a2b3c4
         */
        workspace_id?: string;
        /**
         * Base the consent is pinned to, granting the user's full authority over it. Mutually exclusive with scopes.
         * @example p1a2b3c4d5e6f7g
         */
        base_id?: string;
        /**
         * RFC 8707 resource indicator, echoed back on the issued token.
         * @example https://app.nocodb.com/mcp
         */
        resource?: string;
        /** Resources this authorization may reach. Mutually exclusive with base_id. EE only; ignored on CE, where no scope model exists. */
        scopes?: {
          /** Kind of resource this scope names */
          resource_type: 'base' | 'workspace' | 'all';
          /**
           * Id of the resource, or '*' for an 'all' scope
           * @example p1a2b3c4d5e6f7g
           */
          resource_id: string;
          /** Permission categories granted on this resource. Omitted means every category the resource type allows. */
          permissions?: Record<string, any>;
        }[];
        /**
         * MCP tool allowlist for this authorization. Every name must exist in the server's tool catalog. Only meaningful alongside scopes. Opt-in tools (deleteBase, executeWorkflow, testHook) are refused here: they are switched on through opt_in_tools.
         * @example ["listTables","listRecords"]
         */
        tools?: string[];
        /**
         * Opt-in MCP tools the user switched on for this authorization on the consent screen; all are off unless named here. Nothing in the client's authorization request sets them. Refused (invalid_scope) without scopes. A name that is not an opt-in tool, or, on a consent locked by scope, a tool the requested scope cannot reach (e.g. deleteBase without base:delete), is refused with a 400. EE only.
         * @example ["deleteBase"]
         */
        opt_in_tools?: string[];
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * URL to redirect the user to
           * @format uri
           */
          redirect_url?: string;
        },
        {
          /** @example Missing required parameters: client_id, redirect_uri */
          message?: string;
        }
      >({
        path: `/api/v2/oauth/authorize`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  dbDataTableBulkAggregate = {
    /**
 * @description Read bulk aggregated data from a given table with given filters
 * 
 * @tags DB Data Table Bulk Aggregate
 * @name DbDataTableBulkAggregate
 * @summary Read Bulk Aggregated Data
 * @request POST:/api/v2/tables/{tableId}/bulk/aggregate
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dbDataTableBulkAggregate: (
      tableId: string,
      query: {
        /** View ID is required */
        viewId: string;
        /** List of fields to be aggregated */
        aggregation?: object[];
        /** Extra filtering */
        where?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
      },
      data: object[],
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/bulk/aggregate`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  utils = {
    /**
 * @description List all comments
 * 
 * @tags Utils
 * @name CommentList
 * @summary List Comments
 * @request GET:/api/v1/db/meta/comments
 * @response `200` `{
  list: (CommentType)[],

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    commentList: (
      query: {
        /**
         * Row ID
         * @example 10
         */
        row_id: string;
        /**
         * Foreign Key to Model
         * @example md_c6csq89tl37jm5
         */
        fk_model_id: IdType;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          list: CommentType[];
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/comments`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new comment in a row.
 * 
 * @tags Utils
 * @name CommentRow
 * @summary Comment Rows
 * @request POST:/api/v1/db/meta/comments
 * @response `200` `CommentType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    commentRow: (data: CommentReqType, params: RequestParams = {}) =>
      this.request<
        CommentType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/comments`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Update comment
     *
     * @tags Utils
     * @name CommentUpdate
     * @summary Update Comment
     * @request PATCH:/api/v1/db/meta/comment/{commentId}/
     * @response `200` `number` OK
     */
    commentUpdate: (
      commentId: string,
      data: CommentUpdateReqType,
      params: RequestParams = {}
    ) =>
      this.request<number, any>({
        path: `/api/v1/db/meta/comment/${commentId}/`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Delete comment
     *
     * @tags Utils
     * @name CommentDelete
     * @summary Delete Comment
     * @request DELETE:/api/v1/db/meta/comment/{commentId}/
     * @response `200` `number` OK
     */
    commentDelete: (commentId: string, data: any, params: RequestParams = {}) =>
      this.request<number, any>({
        path: `/api/v1/db/meta/comment/${commentId}/`,
        method: 'DELETE',
        body: data,
        format: 'json',
        ...params,
      }),

    /**
 * @description Return the number of comments in the given query.
 * 
 * @tags Utils
 * @name CommentCount
 * @summary Count Comments
 * @request GET:/api/v1/db/meta/comments/count
 * @response `200` `({
  \**
   * The number of comments
   * @example 4
   *\
  count: string,
  \**
   * Row ID
   * @example 1
   *\
  row_id: string,

})[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    commentCount: (
      query: {
        /** Comment IDs */
        ids: string[];
        /** Foreign Key to Model */
        fk_model_id: IdType;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * The number of comments
           * @example 4
           */
          count: string;
          /**
           * Row ID
           * @example 1
           */
          row_id: string;
        }[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/comments/count`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Test the DB Connection
 * 
 * @tags Utils
 * @name TestConnection
 * @summary Test DB Connection
 * @request POST:/api/v1/db/meta/connection/test
 * @response `200` `{
  code?: number,
  message?: string,
  data?: object,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    testConnection: (
      data: {
        /**
         * DB Type
         * @example mysql2
         */
        client?:
          | 'mysql'
          | 'mysql2'
          | 'pg'
          | 'snowflake'
          | 'sqlite3'
          | 'databricks';
        connection?: {
          host?: string;
          port?: string;
          user?: string;
          password?: string;
          /** Model for StringOrNull */
          database?: StringOrNullType;
        };
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          code?: number;
          message?: string;
          data?: object;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/connection/test`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Extract XC URL From JDBC and parse to connection config
 * 
 * @tags Utils
 * @name UrlToConfig
 * @summary Convert JDBC URL to Config
 * @request POST:/api/v1/url_to_config
 * @response `200` `{
  \**
   * DB Type
   * @example mysql2
   *\
  client?: "mysql" | "mysql2" | "mssql" | "oracledb" | "pg" | "snowflake" | "sqlite3" | "databricks",
  \** Connection Config *\
  connection?: {
  \** DB User *\
  user?: string,
  \** DB Password *\
  password?: string,
  \** DB Name *\
  database?: string,
  \** DB Host *\
  host?: string,
  \** DB Host *\
  port?: string,

},

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    urlToConfig: (
      data: {
        /**
         * JDBC URL
         * @example jdbc:mysql://username:password@localhost:3306/sakila
         */
        url?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /**
           * DB Type
           * @example mysql2
           */
          client?:
            | 'mysql'
            | 'mysql2'
            | 'mssql'
            | 'oracledb'
            | 'pg'
            | 'snowflake'
            | 'sqlite3'
            | 'databricks';
          /** Connection Config */
          connection?: {
            /** DB User */
            user?: string;
            /** DB Password */
            password?: string;
            /** DB Name */
            database?: string;
            /** DB Host */
            host?: string;
            /** DB Host */
            port?: string;
          };
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/url_to_config`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the application info such as authType, defaultLimit, version and etc.
 * 
 * @tags Utils
 * @name AppInfo
 * @summary Get App Info
 * @request GET:/api/v1/db/meta/nocodb/info
 * @response `200` `{
  authType?: string,
  baseHasAdmin?: boolean,
  firstUser?: boolean,
  type?: string,
  googleAuthEnabled?: boolean,
  githubAuthEnabled?: boolean,
  oneClick?: boolean,
  connectToExternalDB?: boolean,
  version?: string,
  defaultLimit?: number,
  ncMin?: boolean,
  teleEnabled?: boolean,
  errorReportingEnabled?: boolean,
  auditEnabled?: boolean,
  ncSiteUrl?: string,
  ee?: boolean,
  ncAttachmentFieldSize?: number,
  ncMaxAttachmentsAllowed?: number,
  isCloud?: boolean,
  \** @example OFF *\
  automationLogLevel?: "OFF" | "ERROR" | "ALL",

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    appInfo: (params: RequestParams = {}) =>
      this.request<
        {
          authType?: string;
          baseHasAdmin?: boolean;
          firstUser?: boolean;
          type?: string;
          googleAuthEnabled?: boolean;
          githubAuthEnabled?: boolean;
          oneClick?: boolean;
          connectToExternalDB?: boolean;
          version?: string;
          defaultLimit?: number;
          ncMin?: boolean;
          teleEnabled?: boolean;
          errorReportingEnabled?: boolean;
          auditEnabled?: boolean;
          ncSiteUrl?: string;
          ee?: boolean;
          ncAttachmentFieldSize?: number;
          ncMaxAttachmentsAllowed?: number;
          isCloud?: boolean;
          /** @example OFF */
          automationLogLevel?: 'OFF' | 'ERROR' | 'ALL';
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/nocodb/info`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description Error Reporting
     *
     * @tags Utils, Internal
     * @name ErrorReport
     * @summary Error Reporting
     * @request POST:/api/v1/error-reporting
     */
    errorReport: (data: any, params: RequestParams = {}) =>
      this.request<any, any>({
        path: `/api/v1/error-reporting`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
 * @description Generic Axios Call
 * 
 * @tags Utils
 * @name AxiosRequestMake
 * @summary Axios Request
 * @request POST:/api/v1/db/meta/axiosRequestMake
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    axiosRequestMake: (data: object, params: RequestParams = {}) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/axiosRequestMake`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the application version
 * 
 * @tags Utils
 * @name AppVersion
 * @summary Get App Version
 * @request GET:/api/v1/version
 * @response `200` `{
  \**
   * Current NocoDB Version
   * @example 0.104.0
   *\
  currentVersion?: string,
  \**
   * Latest Release Version
   * @example 0.105.3
   *\
  releaseVersion?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    appVersion: (params: RequestParams = {}) =>
      this.request<
        {
          /**
           * Current NocoDB Version
           * @example 0.104.0
           */
          currentVersion?: string;
          /**
           * Latest Release Version
           * @example 0.105.3
           */
          releaseVersion?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/version`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Get Application Health Status
 * 
 * @tags Utils
 * @name AppHealth
 * @summary Get Application Health Status
 * @request GET:/api/v1/health
 * @response `200` `{
  \** @example OK *\
  message?: string,
  \** @example 1678702175755 *\
  timestamp?: string,
  \** @example 1618.996877834 *\
  uptime?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    appHealth: (params: RequestParams = {}) =>
      this.request<
        {
          /** @example OK */
          message?: string;
          /** @example 1678702175755 */
          timestamp?: string;
          /** @example 1618.996877834 */
          uptime?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/health`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Checks the meta database and, when configured, the jobs and cache Redis. The throttler Redis is not checked: rate limiting fails open without it. Returns 503 when any check fails. Use it as a readiness probe; `/api/v1/health` is the liveness probe and checks only that the process is up.
 * 
 * @tags Utils
 * @name AppReadiness
 * @summary Get Application Readiness Status
 * @request GET:/api/v1/health/ready
 * @response `200` `{
  status?: "ok" | "error",
  \** One entry per dependency checked: `meta_db` always, `redis_job` and `redis_cache` when that Redis is configured. Roles that share a Redis URL share one check. *\
  checks?: Record<string, "ok" | "error">,

}` OK
 * @response `503` `{
  status?: "ok" | "error",
  \** One entry per dependency checked: `meta_db` always, `redis_job` and `redis_cache` when that Redis is configured. Roles that share a Redis URL share one check. *\
  checks?: Record<string, "ok" | "error">,

}` A dependency is unreachable
 */
    appReadiness: (params: RequestParams = {}) =>
      this.request<
        {
          status?: 'ok' | 'error';
          /** One entry per dependency checked: `meta_db` always, `redis_job` and `redis_cache` when that Redis is configured. Roles that share a Redis URL share one check. */
          checks?: Record<string, 'ok' | 'error'>;
        },
        {
          status?: 'ok' | 'error';
          /** One entry per dependency checked: `meta_db` always, `redis_job` and `redis_cache` when that Redis is configured. Roles that share a Redis URL share one check. */
          checks?: Record<string, 'ok' | 'error'>;
        }
      >({
        path: `/api/v1/health/ready`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * No description
 * 
 * @tags Utils
 * @name Feed
 * @summary Get Feed
 * @request GET:/api/v2/feed
 * @response `200` `({
  Id?: string,
  Description?: string,
  Tags?: string,
  Images?: (object)[],
  Url?: string,
  "Published Time"?: string,

})[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    feed: (
      query?: {
        type?: 'all' | 'github' | 'youtube' | 'cloud';
        per_page?: number;
        page?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          Id?: string;
          Description?: string;
          Tags?: string;
          Images?: object[];
          Url?: string;
          'Published Time'?: string;
        }[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/feed`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * No description
 * 
 * @tags Utils
 * @name CloudFeatures
 * @summary Get Cloud Features
 * @request GET:/api/v2/cloud-features
 * @response `200` `({
  Id?: number,
  Title?: string,
  Highlight?: boolean,
  "Coming Soon"?: boolean,

})[]` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    cloudFeatures: (params: RequestParams = {}) =>
      this.request<
        {
          Id?: number;
          Title?: string;
          Highlight?: boolean;
          'Coming Soon'?: boolean;
        }[],
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/cloud-features`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Get Aggregated Meta Info such as tableCount, dbViewCount, viewCount and etc.
 * 
 * @tags Utils
 * @name AggregatedMetaInfo
 * @summary Get Aggregated Meta Info
 * @request GET:/api/v1/aggregated-meta-info
 * @response `200` `{
  baseCount?: number,
  bases?: ({
  tableCount?: {
  \** Table Count *\
  table?: number,
  \** View Count *\
  view?: number,

},
  \** External Base *\
  external?: boolean,
  viewCount?: {
  \** Form Count *\
  formCount?: number,
  \** Grid Count *\
  gridCount?: number,
  \** Gallery Count *\
  galleryCount?: number,
  \** Kanban Count *\
  kanbanCount?: number,
  \** Calendar Count *\
  calendarCount?: number,
  \** Total View Count *\
  total?: number,
  \** Shared Form Count *\
  sharedFormCount?: number,
  \** Shared Grid Count *\
  sharedGridCount?: number,
  \** Shared Gallery Count *\
  sharedGalleryCount?: number,
  \** Shared Kanban Count *\
  sharedKanbanCount?: number,
  \** Shared Calendar Count *\
  sharedCalendarCount?: number,
  \** Shared Total View Count *\
  sharedTotal?: number,
  \** Shared Locked View Count *\
  sharedLockedCount?: number,

},
  \** Webhook Count *\
  webhookCount?: number,
  \** Filter Count *\
  filterCount?: number,
  \** Sort Count *\
  sortCount?: number,
  \** Row Count. Always null: counting rows would connect to every data source. *\
  rowCount?: ({
  TotalRecords?: string,

})[] | null,
  \** Total base user Count *\
  userCount?: number,

})[],
  \** Total user Count *\
  userCount?: number,
  \** Total shared base Count *\
  sharedBaseCount?: number,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    aggregatedMetaInfo: (params: RequestParams = {}) =>
      this.request<
        {
          baseCount?: number;
          bases?: {
            tableCount?: {
              /** Table Count */
              table?: number;
              /** View Count */
              view?: number;
            };
            /** External Base */
            external?: boolean;
            viewCount?: {
              /** Form Count */
              formCount?: number;
              /** Grid Count */
              gridCount?: number;
              /** Gallery Count */
              galleryCount?: number;
              /** Kanban Count */
              kanbanCount?: number;
              /** Calendar Count */
              calendarCount?: number;
              /** Total View Count */
              total?: number;
              /** Shared Form Count */
              sharedFormCount?: number;
              /** Shared Grid Count */
              sharedGridCount?: number;
              /** Shared Gallery Count */
              sharedGalleryCount?: number;
              /** Shared Kanban Count */
              sharedKanbanCount?: number;
              /** Shared Calendar Count */
              sharedCalendarCount?: number;
              /** Shared Total View Count */
              sharedTotal?: number;
              /** Shared Locked View Count */
              sharedLockedCount?: number;
            };
            /** Webhook Count */
            webhookCount?: number;
            /** Filter Count */
            filterCount?: number;
            /** Sort Count */
            sortCount?: number;
            /** Row Count. Always null: counting rows would connect to every data source. */
            rowCount?:
              | {
                  TotalRecords?: string;
                }[]
              | null;
            /** Total base user Count */
            userCount?: number;
          }[];
          /** Total user Count */
          userCount?: number;
          /** Total shared base Count */
          sharedBaseCount?: number;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/aggregated-meta-info`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description Get All K/V pairs in NocoCache
     *
     * @tags Utils
     * @name CacheGet
     * @summary Get Cache
     * @request GET:/api/v1/db/meta/cache
     */
    cacheGet: (params: RequestParams = {}) =>
      this.request<any, any>({
        path: `/api/v1/db/meta/cache`,
        method: 'GET',
        ...params,
      }),

    /**
 * @description Delete All K/V pairs in NocoCache
 * 
 * @tags Utils
 * @name CacheDelete
 * @summary Delete Cache
 * @request DELETE:/api/v1/db/meta/cache
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    cacheDelete: (params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/cache`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
     * @description Get dynamic command palette suggestions based on scope
     *
     * @tags Utils
     * @name CommandPalette
     * @summary Get command palette suggestions
     * @request POST:/api/v1/command_palette
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    commandPalette: (data: any, params: RequestParams = {}) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v1/command_palette`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  dbTableWebhook = {
    /**
 * @description List all hook records in the given Table
 * 
 * @tags DB Table Webhook
 * @name List
 * @summary List Table Hooks
 * @request GET:/api/v1/db/meta/tables/{tableId}/hooks
 * @response `200` `HookListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (tableId: IdType, params: RequestParams = {}) =>
      this.request<
        HookListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/hooks`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a hook in the given table
 * 
 * @tags DB Table Webhook
 * @name Create
 * @summary Create Table Hook
 * @request POST:/api/v1/db/meta/tables/{tableId}/hooks
 * @response `200` `HookType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (tableId: IdType, data: HookReqType, params: RequestParams = {}) =>
      this.request<
        HookType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/hooks`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Test the hook in the given Table
 * 
 * @tags DB Table Webhook
 * @name Test
 * @summary Test Hook
 * @request POST:/api/v1/db/meta/tables/{tableId}/hooks/test
 * @response `200` `{
  \** @example The hook has been tested successfully *\
  msg?: string,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    test: (
      tableId: IdType,
      data: HookTestReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** @example The hook has been tested successfully */
          msg?: string;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/hooks/test`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the sample hook payload
 * 
 * @tags DB Table Webhook
 * @name SamplePayloadGet
 * @summary Get Sample Hook Payload
 * @request GET:/api/v1/db/meta/tables/{tableId}/hooks/samplePayload/{event}/{operation}/{version}
 * @response `200` `{
  \** Sample Payload Data *\
  data?: object,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    samplePayloadGet: (
      tableId: IdType,
      event: 'field' | 'view' | 'after' | 'before' | 'manual' | 'comment',
      operation:
        | 'insert'
        | 'update'
        | 'delete'
        | 'bulkInsert'
        | 'bulkUpdate'
        | 'bulkDelete',
      version: 'v1' | 'v2' | 'v3',
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** Sample Payload Data */
          data?: object;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/tables/${tableId}/hooks/samplePayload/${event}/${operation}/${version}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the exsiting hook by its ID
 * 
 * @tags DB Table Webhook
 * @name Update
 * @summary Update Hook
 * @request PATCH:/api/v1/db/meta/hooks/{hookId}
 * @response `200` `HookType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (hookId: string, data: HookType, params: RequestParams = {}) =>
      this.request<
        HookType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/hooks/${hookId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the exsiting hook by its ID
 * 
 * @tags DB Table Webhook
 * @name Delete
 * @summary Delete Hook
 * @request DELETE:/api/v1/db/meta/hooks/{hookId}
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (hookId: string, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/hooks/${hookId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),

    /**
 * @description Trigger the manual WebHook
 * 
 * @tags DB Table Webhook
 * @name Trigger
 * @summary Trigger Manual Hook
 * @request POST:/api/v2/meta/hooks/{hookId}/trigger/{rowId}
 * @response `200` `void` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    trigger: (hookId: IdType, rowId: IdType, params: RequestParams = {}) =>
      this.request<
        void,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/meta/hooks/${hookId}/trigger/${rowId}`,
        method: 'POST',
        ...params,
      }),
  };
  plugin = {
    /**
 * @description List all plugins
 * 
 * @tags Plugin
 * @name List
 * @summary List Plugins
 * @request GET:/api/v1/db/meta/plugins
 * @response `200` `{
  list?: (PluginType)[],
  \** Model for Paginated *\
  pageInfo?: PaginatedType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (params: RequestParams = {}) =>
      this.request<
        {
          list?: PluginType[];
          /** Model for Paginated */
          pageInfo?: PaginatedType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/plugins`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description List all webhook plugins
 * 
 * @tags Plugin
 * @name WebhookList
 * @summary Webhook List Plugins
 * @request GET:/api/v1/db/meta/plugins/webhook
 * @response `200` `{
  list?: (PluginType)[],
  \** Model for Paginated *\
  pageInfo?: PaginatedType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    webhookList: (params: RequestParams = {}) =>
      this.request<
        {
          list?: PluginType[];
          /** Model for Paginated */
          pageInfo?: PaginatedType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/plugins/webhook`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Check plugin is active or not
 * 
 * @tags Plugin
 * @name Status
 * @summary Get Plugin Status
 * @request GET:/api/v1/db/meta/plugins/{pluginId}/status
 * @response `200` `boolean` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    status: (pluginId: string, params: RequestParams = {}) =>
      this.request<
        boolean,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/plugins/${pluginId}/status`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Test if the plugin is working with the given configurations
 * 
 * @tags Plugin
 * @name Test
 * @summary Test Plugin
 * @request POST:/api/v1/db/meta/plugins/test
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    test: (data: PluginTestReqType, params: RequestParams = {}) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/plugins/test`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Update the plugin data by ID
 * 
 * @tags Plugin
 * @name Update
 * @summary Update Plugin
 * @request PATCH:/api/v1/db/meta/plugins/{pluginId}
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      pluginId: string,
      data: PluginReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/plugins/${pluginId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get the plugin data by ID
 * 
 * @tags Plugin
 * @name Read
 * @summary Get Plugin
 * @request GET:/api/v1/db/meta/plugins/{pluginId}
 * @response `200` `PluginType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    read: (pluginId: string, params: RequestParams = {}) =>
      this.request<
        PluginType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/plugins/${pluginId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),
  };
  apiToken = {
    /**
 * @description List API Tokens in the given base
 * 
 * @tags API Token
 * @name List
 * @summary List API Tokens in Base
 * @request GET:/api/v1/db/meta/projects/{baseId}/api-tokens
 * @response `200` `ApiTokenListType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        ApiTokenListType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/api-tokens`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
 * @description Create API Token in a base
 * 
 * @tags API Token
 * @name Create
 * @summary Create API Token
 * @request POST:/api/v1/db/meta/projects/{baseId}/api-tokens
 * @response `200` `ApiTokenType` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (
      baseId: IdType,
      data: ApiTokenReqType,
      params: RequestParams = {}
    ) =>
      this.request<
        ApiTokenType,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/api-tokens`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Delete the given API Token in base
 * 
 * @tags API Token
 * @name Delete
 * @summary Delete API Token
 * @request DELETE:/api/v1/db/meta/projects/{baseId}/api-tokens/{tokenId}
 * @response `200` `number` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (baseId: IdType, tokenId: string, params: RequestParams = {}) =>
      this.request<
        number,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v1/db/meta/projects/${baseId}/api-tokens/${tokenId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),
  };
  storage = {
    /**
     * @description Upload attachment
     *
     * @tags Storage
     * @name Upload
     * @summary Attachment Upload
     * @request POST:/api/v1/db/storage/upload
     */
    upload: (
      query: {
        /**
         * Target File Path
         * @example download/noco/jango_fett/Table1/attachment/uVbjPVQxC_SSfs8Ctx.jpg
         */
        path: string;
        /**
         * The scope of the attachment
         * @example workspacePics
         */
        scope?: 'workspacePics' | 'profilePics' | 'organizationPics';
      },
      data: {
        files: FileReqType[];
      },
      params: RequestParams = {}
    ) =>
      this.request<any, any>({
        path: `/api/v1/db/storage/upload`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.FormData,
        ...params,
      }),

    /**
     * @description Upload attachment by URL. Used in Airtable Migration.
     *
     * @tags Storage
     * @name UploadByUrl
     * @summary Attachment Upload by URL
     * @request POST:/api/v1/db/storage/upload-by-url
     */
    uploadByUrl: (
      query: {
        /**
         * Target File Path
         * @example download/noco/jango_fett/Table1/attachment/c7z_UF8sZBgJUxMjpN.jpg
         */
        path: string;
        /**
         * The scope of the attachment
         * @example workspacePics
         */
        scope?: 'workspacePics' | 'profilePics' | 'organizationPics';
      },
      data: AttachmentReqType[],
      params: RequestParams = {}
    ) =>
      this.request<any, any>({
        path: `/api/v1/db/storage/upload-by-url`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        ...params,
      }),
  };
  notification = {
    /**
     * @description Poll notifications
     *
     * @tags Notification
     * @name Poll
     * @summary Notification Poll
     * @request GET:/api/v1/notifications/poll
     * @response `200` `object` OK
     */
    poll: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/api/v1/notifications/poll`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description List notifications
     *
     * @tags Notification
     * @name List
     * @summary Notification list
     * @request GET:/api/v1/notifications
     * @response `200` `NotificationListType` OK
     */
    list: (
      query?: {
        is_read?: boolean;
        limit?: number;
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<NotificationListType, any>({
        path: `/api/v1/notifications`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
     * @description Notificattion update
     *
     * @tags Notification
     * @name Update
     * @summary Notification update
     * @request PATCH:/api/v1/notifications/{notificationId}
     * @response `200` `void` OK
     */
    update: (
      notificationId: string,
      data: NotificationUpdateType,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/notifications/${notificationId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Delete notification
     *
     * @tags Notification
     * @name Delete
     * @summary Delete notification
     * @request DELETE:/api/v1/notifications/{notificationId}
     * @response `200` `void` OK
     */
    delete: (notificationId: string, params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/api/v1/notifications/${notificationId}`,
        method: 'DELETE',
        ...params,
      }),

    /**
     * @description Mark all notifications as read
     *
     * @tags Notification
     * @name MarkAllAsRead
     * @summary Mark all notifications as read
     * @request POST:/api/v1/notifications/mark-all-read
     * @response `200` `void` OK
     */
    markAllAsRead: (params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/api/v1/notifications/mark-all-read`,
        method: 'POST',
        ...params,
      }),
  };
  dbDataTableAggregate = {
    /**
 * @description Read aggregated data from a given table
 * 
 * @tags DB Data Table Aggregate
 * @name DbDataTableAggregate
 * @summary Read Aggregated Data
 * @request GET:/api/v2/tables/{tableId}/aggregate
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    dbDataTableAggregate: (
      tableId: string,
      query: {
        /** View ID is required */
        viewId: string;
        /** List of fields to be aggregated */
        aggregation?: object[];
        /** Extra filtering */
        where?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/aggregate`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  dbDataTableRow = {
    /**
 * @description List all table rows in a given table
 * 
 * @tags DB Data Table Row
 * @name List
 * @summary List Table Rows
 * @request GET:/api/v2/tables/{tableId}/records
 * @response `200` `{
  \** List of data objects *\
  list: (object)[],
  \** Paginated Info *\
  pageInfo: PaginatedType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    list: (
      tableId: string,
      query?: {
        /** View ID */
        viewId?: string;
        /** Which fields to be shown */
        fields?: any[];
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
        /**
         * Limit in rows
         * @min 1
         */
        limit?: number;
        /** Used for multiple sort queries */
        sortArrJson?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
        /** Comma separated list of pks */
        pks?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** List of data objects */
          list: object[];
          /** Paginated Info */
          pageInfo: PaginatedType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/records`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new row in a given table and base.
 * 
 * @tags DB Data Table Row
 * @name Create
 * @summary Create Table Rows
 * @request POST:/api/v2/tables/{tableId}/records
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    create: (
      tableId: string,
      data: object | object[],
      query?: {
        /** View ID */
        viewId?: string;
        before?: string;
        undo?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/records`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new row in a given table and base.
 * 
 * @tags DB Data Table Row
 * @name Update
 * @summary Update Table Rows
 * @request PATCH:/api/v2/tables/{tableId}/records
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    update: (
      tableId: string,
      data: object | object[],
      query?: {
        /** View ID */
        viewId?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/records`,
        method: 'PATCH',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new row in a given table and base.
 * 
 * @tags DB Data Table Row
 * @name Delete
 * @summary Delete Table Rows
 * @request DELETE:/api/v2/tables/{tableId}/records
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    delete: (
      tableId: string,
      data: object | object[],
      query?: {
        /** View ID */
        viewId?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/records`,
        method: 'DELETE',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Get table row in a given table
 * 
 * @tags DB Data Table Row
 * @name Read
 * @summary Read Table Row
 * @request GET:/api/v2/tables/{tableId}/records/{rowId}
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    read: (
      tableId: string,
      rowId: string,
      query?: {
        /** View ID */
        viewId?: string;
        /** Which fields to be shown */
        fields?: any[];
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/records/${rowId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Move the table row to new position
 * 
 * @tags DB Data Table Row
 * @name Move
 * @summary Move Table Row
 * @request POST:/api/v2/tables/{tableId}/records/{rowId}/move
 * @response `200` `object` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    move: (
      tableId: string,
      rowId: string,
      query?: {
        /** The row ID before which the row should be moved */
        before?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        object,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/records/${rowId}/move`,
        method: 'POST',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Count of rows in a given table
 * 
 * @tags DB Data Table Row
 * @name Count
 * @summary Table Rows Count
 * @request GET:/api/v2/tables/{tableId}/records/count
 * @response `200` `{
  count?: number,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    count: (
      tableId: string,
      query?: {
        /** View ID */
        viewId?: string;
        /** Which fields to be shown */
        fields?: any[];
        /** Extra filtering */
        where?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          count?: number;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/records/count`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Linked rows in a given Links/LinkToAnotherRecord column
 * 
 * @tags DB Data Table Row
 * @name NestedList
 * @summary Get Nested Relations Rows
 * @request GET:/api/v2/tables/{tableId}/links/{columnId}/records/{rowId}
 * @response `200` `{
  \** List of data objects *\
  list: (object)[],
  \** Paginated Info *\
  pageInfo: PaginatedType,

}` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    nestedList: (
      tableId: string,
      columnId: string,
      rowId: string,
      query?: {
        /** View ID */
        viewId?: string;
        /** Which fields to be shown */
        fields?: any[];
        /** The result will be sorted based on `sort` query */
        sort?: string[] | string;
        /** Extra filtering */
        where?: string;
        /**
         * Offset in rows
         * @min 0
         */
        offset?: number;
        /**
         * Limit in rows
         * @min 1
         */
        limit?: number;
        /** Used for multiple sort queries */
        sortArrJson?: string;
        /** Used for multiple filter queries */
        filterArrJson?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** List of data objects */
          list: object[];
          /** Paginated Info */
          pageInfo: PaginatedType;
        },
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/links/${columnId}/records/${rowId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a link with the row.
 * 
 * @tags DB Data Table Row
 * @name NestedLink
 * @summary Create Nested Relations Rows
 * @request POST:/api/v2/tables/{tableId}/links/{columnId}/records/{rowId}
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    nestedLink: (
      tableId: string,
      columnId: string,
      rowId: string,
      data: object | object[],
      query?: {
        /** View ID */
        viewId?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/links/${columnId}/records/${rowId}`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Create a new row in a given table and base.
 * 
 * @tags DB Data Table Row
 * @name NestedUnlink
 * @summary Delete Nested Relations Rows
 * @request DELETE:/api/v2/tables/{tableId}/links/{columnId}/records/{rowId}
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    nestedUnlink: (
      tableId: string,
      columnId: string,
      rowId: string,
      data: object | object[],
      query?: {
        /** View ID */
        viewId?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/links/${columnId}/records/${rowId}`,
        method: 'DELETE',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
 * @description Download attachment from a given row
 * 
 * @tags DB Data Table Row
 * @name AttachmentDownload
 * @summary Download Attachment
 * @request GET:/api/v2/downloadAttachment/{modelId}/{columnId}/{rowId}
 * @response `200` `{
  \** URL to download attachment *\
  url?: string,
  \** Path to download attachment *\
  path?: string,

}` OK
 */
    attachmentDownload: (
      modelId: string,
      columnId: string,
      rowId: string,
      query?: {
        /** URL or Path of the attachment */
        urlOrPath?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        {
          /** URL to download attachment */
          url?: string;
          /** Path to download attachment */
          path?: string;
        },
        any
      >({
        path: `/api/v2/downloadAttachment/${modelId}/${columnId}/${rowId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
 * @description Copy links from the one cell and paste them into another cell or delete all records from cell
 * 
 * @tags DB Data Table Row
 * @name NestedListCopyPasteOrDeleteAll
 * @summary Copy paste or deleteAll nested link
 * @request POST:/api/v2/tables/{tableId}/links/{columnId}/records
 * @response `200` `BaseUserDeleteRequestV3Type` OK
 * @response `400` `{
  \** @example BadRequest [Error]: <ERROR MESSAGE> *\
  msg: string,

}`
 */
    nestedListCopyPasteOrDeleteAll: (
      tableId: string,
      columnId: string,
      data: NestedListCopyPasteOrDeleteAllReqType,
      query?: {
        /** View ID */
        viewId?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<
        BaseUserDeleteRequestV3Type,
        {
          /** @example BadRequest [Error]: <ERROR MESSAGE> */
          msg: string;
        }
      >({
        path: `/api/v2/tables/${tableId}/links/${columnId}/records`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  extensions = {
    /**
 * @description Get all extensions for a given base
 * 
 * @tags Extensions
 * @name List
 * @summary Get Extensions
 * @request GET:/api/v2/extensions/{baseId}
 * @response `200` `{
  list?: (object)[],

}` OK
 */
    list: (baseId: IdType, params: RequestParams = {}) =>
      this.request<
        {
          list?: object[];
        },
        any
      >({
        path: `/api/v2/extensions/${baseId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description Create a new extension for a given base
     *
     * @tags Extensions
     * @name Create
     * @summary Create Extension
     * @request POST:/api/v2/extensions/{baseId}
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    create: (baseId: IdType, data: object, params: RequestParams = {}) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v2/extensions/${baseId}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Get extension details
     *
     * @tags Extensions
     * @name Read
     * @summary Get Extension
     * @request GET:/api/v2/extensions/{extensionId}
     * @response `200` `object` OK
     */
    read: (extensionId: IdType, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/api/v2/extensions/${extensionId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description Update extension details
     *
     * @tags Extensions
     * @name Update
     * @summary Update Extension
     * @request PATCH:/api/v2/extensions/{extensionId}
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    update: (extensionId: IdType, data: object, params: RequestParams = {}) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v2/extensions/${extensionId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Delete extension
     *
     * @tags Extensions
     * @name Delete
     * @summary Delete Extension
     * @request DELETE:/api/v2/extensions/{extensionId}
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    delete: (extensionId: IdType, params: RequestParams = {}) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v2/extensions/${extensionId}`,
        method: 'DELETE',
        format: 'json',
        ...params,
      }),
  };
  jobs = {
    /**
     * @description Listen for job events
     *
     * @tags Jobs
     * @name Listen
     * @summary Jobs Listen
     * @request POST:/jobs/listen
     */
    listen: (data: object, params: RequestParams = {}) =>
      this.request<any, any>({
        path: `/jobs/listen`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Get list of jobs for a given base for the user
     *
     * @tags Jobs
     * @name List
     * @summary Get Jobs
     * @request POST:/api/v2/jobs/{baseId}
     */
    list: (
      baseId: IdType,
      data: {
        job?: string;
        status?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<any, any>({
        path: `/api/v2/jobs/${baseId}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),
  };
  export = {
    /**
     * @description Trigger export as job
     *
     * @tags Export
     * @name Data
     * @summary Trigger export as job
     * @request POST:/api/v2/export/{viewId}/{exportAs}
     */
    data: (
      viewId: IdType,
      exportAs: 'csv',
      data: object,
      params: RequestParams = {}
    ) =>
      this.request<any, any>({
        path: `/api/v2/export/${viewId}/${exportAs}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),
  };
  ai = {
    /**
     * @description AI Utils
     *
     * @tags Ai
     * @name Utils
     * @summary AI Utils
     * @request POST:/api/v2/ai/bases/{baseId}/utils
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    utils: (
      baseId: IdType,
      data: {
        operation?: string;
        input: any;
      },
      params: RequestParams = {}
    ) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v2/ai/bases/${baseId}/utils`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description AI Completion
     *
     * @tags Ai
     * @name Completion
     * @summary AI Completion
     * @request POST:/api/v2/ai/bases/{baseId}/completion
     * @response `200` `object` OK
     */
    completion: (
      baseId: IdType,
      data: {
        schema?: object;
      },
      params: RequestParams = {}
    ) =>
      this.request<object, any>({
        path: `/api/v2/ai/bases/${baseId}/completion`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description AI Schema
     *
     * @tags Ai
     * @name Schema
     * @summary AI Schema
     * @request POST:/api/v2/ai/bases/{baseId}/schema
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    schema: (
      baseId: IdType,
      data: {
        operation?: string;
        input: any;
      },
      params: RequestParams = {}
    ) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v2/ai/bases/${baseId}/schema`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description AI Schema
     *
     * @tags Ai
     * @name SchemaCreate
     * @summary AI Schema
     * @request POST:/api/v2/ai/workspaces/{workspaceId}/bases
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    schemaCreate: (
      workspaceId: IdType,
      data: {
        operation?: string;
        input: any;
      },
      params: RequestParams = {}
    ) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v2/ai/workspaces/${workspaceId}/bases`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Generate AI data for specified rows
     *
     * @tags Ai
     * @name DataGenerate
     * @summary Generate AI Data
     * @request POST:/api/v2/ai/tables/{modelId}/rows/generate
     * @response `200` `(any)[]` OK
     */
    dataGenerate: (
      modelId: string,
      data: {
        rowIds: string[];
        column?:
          | string
          | {
              title: string;
              prompt_raw: string;
              fk_integration_id: string;
              uidt: string;
              model?: string;
              output_column_ids?: string;
            };
        preview?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<any[], any>({
        path: `/api/v2/ai/tables/${modelId}/rows/generate`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Fill AI data for specified rows
     *
     * @tags Ai
     * @name DataFill
     * @summary Fill AI Data
     * @request POST:/api/v2/ai/tables/{modelId}/rows/fill
     * @response `200` `(any)[]` OK
     */
    dataFill: (
      modelId: string,
      data: {
        rows?: any[];
        numRows: number;
        generateIds: string[];
      },
      params: RequestParams = {}
    ) =>
      this.request<any[], any>({
        path: `/api/v2/ai/tables/${modelId}/rows/fill`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Extract AI data from the input
     *
     * @tags Ai
     * @name DataExtract
     * @summary Extract Data using AI
     * @request POST:/api/v2/ai/tables/{modelId}/extract
     * @response `200` `(any)[]` OK
     */
    dataExtract: (
      modelId: string,
      data: {
        input: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<any[], any>({
        path: `/api/v2/ai/tables/${modelId}/extract`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  integration = {
    /**
     * @description Read integration
     *
     * @tags Integration
     * @name Read
     * @summary Read integration
     * @request GET:/api/v2/meta/integrations/{integrationId}
     * @response `200` `IntegrationType` OK
     */
    read: (
      integrationId: string,
      query?: {
        includeConfig?: boolean;
        includeSources?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<IntegrationType, any>({
        path: `/api/v2/meta/integrations/${integrationId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
     * @description Update integration
     *
     * @tags Integration
     * @name Update
     * @summary Update integration
     * @request PATCH:/api/v2/meta/integrations/{integrationId}
     * @response `200` `void` OK
     */
    update: (
      integrationId: string,
      data: IntegrationReqType,
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v2/meta/integrations/${integrationId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Delete integration
     *
     * @tags Integration
     * @name Delete
     * @summary Delete integration
     * @request DELETE:/api/v2/meta/integrations/{integrationId}
     * @response `200` `void` OK
     */
    delete: (integrationId: string, params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/api/v2/meta/integrations/${integrationId}`,
        method: 'DELETE',
        ...params,
      }),

    /**
     * @description Set integration as category default
     *
     * @tags Integration
     * @name SetDefault
     * @summary Set integration as category default
     * @request PATCH:/api/v2/meta/integrations/{integrationId}/default
     * @response `200` `void` OK
     */
    setDefault: (integrationId: string, params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/api/v2/meta/integrations/${integrationId}/default`,
        method: 'PATCH',
        ...params,
      }),

    /**
     * @description Store integration
     *
     * @tags Integration
     * @name Store
     * @summary Store integration
     * @request POST:/api/v2/integrations/:integrationId/store
     * @response `200` `void` OK
     */
    store: (
      integrationId: string,
      data:
        | {
            op: 'list';
            limit: number;
            offset: number;
          }
        | {
            op: 'get';
          }
        | {
            op: 'sum';
            fields: string[];
          },
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v2/integrations/${integrationId}/store`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description List integrations
     *
     * @tags Integration
     * @name List
     * @summary List integrations
     * @request GET:/api/v2/meta/workspaces/{workspaceId}/integrations
     * @response `200` `IntegrationListType` OK
     */
    list: (
      workspaceId: string,
      query?: {
        /** Integration Type */
        type?: IntegrationsType;
        includeDatabaseInfo?: boolean;
        limit?: number;
        offset?: number;
        baseId?: string;
        query?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<IntegrationListType, any>({
        path: `/api/v2/meta/workspaces/${workspaceId}/integrations`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
     * @description Create integration
     *
     * @tags Integration
     * @name Create
     * @summary Create integration
     * @request POST:/api/v2/meta/workspaces/{workspaceId}/integrations
     * @response `200` `IntegrationType` OK
     */
    create: (
      workspaceId: string,
      data: IntegrationReqType,
      params: RequestParams = {}
    ) =>
      this.request<IntegrationType, any>({
        path: `/api/v2/meta/workspaces/${workspaceId}/integrations`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  integrations = {
    /**
     * @description List available integrations
     *
     * @tags Integrations
     * @name List
     * @summary Integration List
     * @request GET:/api/v2/integrations
     * @response `200` `object` OK
     */
    list: (params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/api/v2/integrations`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description Get info for integration
     *
     * @tags Integrations
     * @name Info
     * @summary Get Integration Info
     * @request GET:/api/v2/integrations/:type/:subType
     * @response `200` `object` OK
     */
    info: (type: string, subType: string, params: RequestParams = {}) =>
      this.request<object, any>({
        path: `/api/v2/integrations/${type}/${subType}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description Call exposed integration endpoint
     *
     * @tags Integrations
     * @name Endpoint
     * @summary Call exposed integration endpoint
     * @request POST:/api/v2/integrations/:integrationId/:endpoint
     * @response `200` `object` OK
     */
    endpoint: (
      integrationId: string,
      endpoint: string,
      data: object,
      params: RequestParams = {}
    ) =>
      this.request<object, any>({
        path: `/api/v2/integrations/${integrationId}/${endpoint}`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  action = {
    /**
     * @description Trigger a button action
     *
     * @tags Action
     * @name TriggerButton
     * @summary Trigger a button action
     * @request POST:/api/v2/tables/:tableId/button/:fieldId
     * @response `200` `object` OK
     */
    triggerButton: (
      tableId: string,
      fieldId: string,
      data: {
        customRows?: any[];
        rowIds?: string[];
        customField?: object;
      },
      query?: {
        /** Trigger AI action with custom record data provided in request body as rows */
        passThrough?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<object, any>({
        path: `/api/v2/tables/${tableId}/button/${fieldId}`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
  internal = {
    /**
     * @description Trigger an internal operation
     *
     * @tags Internal
     * @name PostOperation
     * @summary Trigger an internal operation
     * @request POST:/api/v2/internal/:workspaceId/:baseId
     * @response `200` `Record<string, any>` OK
     */
    postOperation: (
      workspaceId: string,
      baseId: string,
      query: {
        /** Operation to trigger */
        operation: string;
        /** Model ID */
        fk_model_id?: string;
        /** Row ID */
        row_id?: string;
        /** Workflow ID */
        workflowId?: string;
        /** Cursor */
        cursor?: string;
        /** Table Id */
        tableId?: string;
        /** MCP Token Id */
        mcpTokenId?: string;
        /** Base Id to narrow an account-scoped listing to */
        scopeBaseId?: string;
        /** View Id */
        viewId?: string;
        /** Form View Id */
        formViewId?: string;
        /** Grid View Id */
        gridViewId?: string;
        /** Kanban View Id */
        kanbanViewId?: string;
        /** Gallery View Id */
        galleryViewId?: string;
        /** Calendar View Id */
        calendarViewId?: string;
        /** Public Data UUID */
        publicDataUuid?: string;
        /** Shared View UUID */
        sharedViewUuid?: string;
        /** Shared Base UUID */
        sharedBaseUuid?: string;
        /** Shared Dashboard UUID */
        sharedDashboardUuid?: string;
        /** Hook Id */
        hookId?: string;
        /** Row Color Condition Id */
        rowColorConditionId?: string;
        /** Grid View Column Id */
        gridViewColumnId?: string;
        /** Form View Column Id */
        formViewColumnId?: string;
        /** Gallery View Column Id */
        galleryViewColumnId?: string;
        /** Column Id */
        columnId?: string;
        /** Filter Id */
        filterId?: string;
        /** Filter Parent Id */
        filterParentId?: string;
        /** Widget ID */
        widgetId?: string;
        /** Sort Id */
        sortId?: string;
        /** Sync Id */
        syncId?: string;
        /** Extension Id */
        extensionId?: string;
        /** Team ID */
        teamId?: string;
        /** User ID */
        userId?: string;
        /** Client ID */
        clientId?: string;
        /** Token ID */
        tokenId?: string;
        /** Dashboard ID */
        dashboardId?: string;
        /** Entity ID */
        id?: string;
        /** Model ID */
        modelId?: string;
        /** Row ID */
        rowId?: string;
        /** URL or Path of the attachment */
        urlOrPath?: string;
        /** Document ID */
        docId?: string;
        /** Document Revision ID */
        revisionId?: string;
        /** App ID */
        appId?: string;
        /** App Team ID */
        appTeamId?: string;
        /** App Page ID */
        pageId?: string;
        /** App Routine ID */
        routineId?: string;
        /** App Chat Thread ID */
        threadId?: string;
        /** App Team handle to preview the app as */
        persona?: string;
        /** Abuse report Id */
        reportId?: string;
        /** Status to filter by */
        status?: string;
        /** Page number, from 1 */
        page?: number;
        /** Rows per page */
        pageSize?: number;
        /** Text to search for */
        search?: string;
      },
      data: Record<string, any>,
      params: RequestParams = {}
    ) =>
      this.request<Record<string, any>, any>({
        path: `/api/v2/internal/${workspaceId}/${baseId}`,
        method: 'POST',
        query: query,
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),

    /**
     * @description Trigger an internal operation
     *
     * @tags Internal
     * @name GetOperation
     * @summary Trigger an internal operation
     * @request GET:/api/v2/internal/:workspaceId/:baseId
     * @response `200` `Record<string, any>` OK
     */
    getOperation: (
      workspaceId: string,
      baseId: string,
      query: {
        /** Operation to trigger */
        operation: string;
        /** Model ID */
        fk_model_id?: string;
        /** Row ID */
        row_id?: string;
        /** Workflow ID */
        workflowId?: string;
        /** Cursor */
        cursor?: string;
        /** Table Id */
        tableId?: string;
        /** MCP Token Id */
        mcpTokenId?: string;
        /** Base Id to narrow an account-scoped listing to */
        scopeBaseId?: string;
        /** View Id */
        viewId?: string;
        /** Form View Id */
        formViewId?: string;
        /** Grid View Id */
        gridViewId?: string;
        /** Kanban View Id */
        kanbanViewId?: string;
        /** Gallery View Id */
        galleryViewId?: string;
        /** Calendar View Id */
        calendarViewId?: string;
        /** Public Data UUID */
        publicDataUuid?: string;
        /** Shared View UUID */
        sharedViewUuid?: string;
        /** Shared Base UUID */
        sharedBaseUuid?: string;
        /** Shared Dashboard UUID */
        sharedDashboardUuid?: string;
        /** Hook Id */
        hookId?: string;
        /** Row Color Condition Id */
        rowColorConditionId?: string;
        /** Grid View Column Id */
        gridViewColumnId?: string;
        /** Form View Column Id */
        formViewColumnId?: string;
        /** Gallery View Column Id */
        galleryViewColumnId?: string;
        /** Column Id */
        columnId?: string;
        /** Filter Id */
        filterId?: string;
        /** Filter Parent Id */
        filterParentId?: string;
        /** Widget ID */
        widgetId?: string;
        /** Sort Id */
        sortId?: string;
        /** Sync Id */
        syncId?: string;
        /** Extension Id */
        extensionId?: string;
        /** Team ID */
        teamId?: string;
        /** User ID */
        userId?: string;
        /** Client ID */
        clientId?: string;
        /** Token ID */
        tokenId?: string;
        /** Dashboard ID */
        dashboardId?: string;
        /** Entity ID */
        id?: string;
        /** Model ID */
        modelId?: string;
        /** Row ID */
        rowId?: string;
        /** URL or Path of the attachment */
        urlOrPath?: string;
        /** Document ID */
        docId?: string;
        /** Document Revision ID */
        revisionId?: string;
        /** App ID */
        appId?: string;
        /** App Team ID */
        appTeamId?: string;
        /** App Page ID */
        pageId?: string;
        /** App Routine ID */
        routineId?: string;
        /** App Chat Thread ID */
        threadId?: string;
        /** App Team handle to preview the app as */
        persona?: string;
        /** Abuse report Id */
        reportId?: string;
        /** Status to filter by */
        status?: string;
        /** Page number, from 1 */
        page?: number;
        /** Rows per page */
        pageSize?: number;
        /** Text to search for */
        search?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<Record<string, any>, any>({
        path: `/api/v2/internal/${workspaceId}/${baseId}`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),
  };
  workspaceUser = {
    /**
     * @description Workspace users list
     *
     * @tags Workspace user
     * @name List
     * @summary Workspace users list
     * @request GET:/api/v1/workspaces/{workspaceId}/users
     * @response `200` `WorkspaceUserListType` OK
     */
    list: (
      workspaceId: string,
      query?: {
        includeDeleted?: boolean;
      },
      params: RequestParams = {}
    ) =>
      this.request<WorkspaceUserListType, any>({
        path: `/api/v1/workspaces/${workspaceId}/users`,
        method: 'GET',
        query: query,
        format: 'json',
        ...params,
      }),

    /**
     * @description Workspace user read
     *
     * @tags Workspace user
     * @name Read
     * @summary Workspace user read
     * @request GET:/api/v1/workspaces/{workspaceId}/users/{userId}
     * @response `200` `WorkspaceUserType` OK
     */
    read: (workspaceId: string, userId: string, params: RequestParams = {}) =>
      this.request<WorkspaceUserType, any>({
        path: `/api/v1/workspaces/${workspaceId}/users/${userId}`,
        method: 'GET',
        format: 'json',
        ...params,
      }),

    /**
     * @description Update workspace user
     *
     * @tags Workspace user
     * @name Update
     * @summary Update workspace user
     * @request PATCH:/api/v1/workspaces/{workspaceId}/users/{userId}
     * @response `200` `void` OK
     */
    update: (
      workspaceId: string,
      userId: string,
      data: {
        roles?: string;
      },
      params: RequestParams = {}
    ) =>
      this.request<void, any>({
        path: `/api/v1/workspaces/${workspaceId}/users/${userId}`,
        method: 'PATCH',
        body: data,
        type: ContentType.Json,
        ...params,
      }),

    /**
     * @description Delete workspace user
     *
     * @tags Workspace User
     * @name Delete
     * @summary Delete workspace user
     * @request DELETE:/api/v1/workspaces/{workspaceId}/users/{userId}
     * @response `200` `void` OK
     */
    delete: (workspaceId: string, userId: string, params: RequestParams = {}) =>
      this.request<void, any>({
        path: `/api/v1/workspaces/${workspaceId}/users/${userId}`,
        method: 'DELETE',
        ...params,
      }),

    /**
     * @description Workspace user invite
     *
     * @tags Workspace user
     * @name Invite
     * @summary Workspace user invite
     * @request POST:/api/v1/workspaces/{workspaceId}/invitations
     * @response `200` `BaseUserDeleteRequestV3Type` OK
     */
    invite: (
      workspaceId: string,
      data: WorkspaceUserInviteType,
      params: RequestParams = {}
    ) =>
      this.request<BaseUserDeleteRequestV3Type, any>({
        path: `/api/v1/workspaces/${workspaceId}/invitations`,
        method: 'POST',
        body: data,
        type: ContentType.Json,
        format: 'json',
        ...params,
      }),
  };
}
