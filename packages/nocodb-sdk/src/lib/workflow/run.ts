import type {
  NodeExecutionAttempt,
  NodeExecutionLog,
  VariableDefinition,
  WorkflowExecutionControl,
  WorkflowExecutionHold,
  WorkflowExecutionStatus,
} from './interface';

/**
 * A run stored at version 2, as every API returns it: run-level fields only.
 * Its steps are read a page at a time (WorkflowRunStepList) or streamed
 * (WorkflowRunStreamEvent). Version-1 runs keep the legacy `execution_data`
 * shape; clients branch on `version`.
 */
export interface WorkflowRun {
  id: string;
  version: 2;
  workflow_id: string;
  fk_workflow_id: string;
  fk_workspace_id?: string;
  base_id?: string;
  status: WorkflowExecutionStatus;
  finished?: boolean;
  started_at?: string | null;
  finished_at?: string | null;
  resume_at?: string | null;
  duration_ms: number | null;
  created_at?: string;
  updated_at?: string;
  control?: WorkflowExecutionControl | null;
  fk_retry_of_id?: string | null;
  parent_execution_id?: string | null;
  execution_depth?: number;
  triggered_by?: string | null;
  is_test?: boolean;
  trigger: WorkflowRunTrigger | null;
  error: WorkflowRunError | null;
  skip_reason: string | null;
  skipped_count: number | null;
  // The seq of the run's latest step write; a stream resumes after it.
  last_seq: number;
  // The step the run is on or stopped at, and when it started.
  current_node_id: string | null;
  current_node_started_at: number | null;
  // Outermost first: where each loop the run is inside stands.
  active_loops: WorkflowRunActiveLoop[];
  // Failed tries of the step waiting on a retry backoff.
  pending_retry: { node_id: string | null; attempts: NodeExecutionAttempt[] } | null;
  // A Run workflow step waiting on the run it started.
  awaiting_run: { node_id: string; run_id: string; deadline: number } | null;
  hold: WorkflowExecutionHold | null;
  // Get only: the graph the run executes, with its trigger.
  workflow_data?: Record<string, any>;
}

export interface WorkflowRunTrigger {
  node_id: string | null;
  inputs?: unknown;
  // The data the run started on, when it differs from `inputs`.
  data?: unknown;
}

export interface WorkflowRunError {
  code: string | null;
  message: string | null;
  // The first failed step, when a step failed.
  step_id: string | null;
  node_id: string | null;
}

export interface WorkflowRunActiveLoop {
  node_id: string;
  step_id: string | null;
  index: number;
  total: number | null;
}

/** `running` while the step is in flight. */
export type WorkflowRunStepStatus =
  | 'running'
  | 'success'
  | 'error'
  | 'skipped'
  | 'pending';

export interface WorkflowRunStep {
  id: string;
  seq: number;
  node_id: string;
  // The loop step whose iteration holds this step; null at the top level.
  parent_id: string | null;
  iteration: number | null;
  status: WorkflowRunStepStatus;
  started_at: number | null;
  ended_at: number | null;
  input?: unknown;
  output?: unknown;
  error: string | null;
  // Loop steps: iterations with at least one step so far.
  child_count: number;
  title?: string;
  logs?: NodeExecutionLog[];
  attempts?: NodeExecutionAttempt[];
  input_variables?: VariableDefinition[];
  output_variables?: VariableDefinition[];
  html_input_paths?: string[];
  // e.g. AI token counts.
  metrics?: Record<string, number>;
  retryable?: boolean;
  // Loop steps: how many items the loop goes over.
  total_iterations?: number;
}

export interface WorkflowRunStepList {
  list: WorkflowRunStep[];
  // Pass as `after_seq` for the next page; null on the last one.
  next_after_seq: number | null;
}

export const WORKFLOW_RUN_STEPS_PAGE = { default: 20, max: 50 } as const;

/**
 * One event of a run's stream (SSE) and of its socket messages. `seq` is the
 * run's step seq at the event: a client resumes with the last one it saw.
 */
export type WorkflowRunStreamEvent =
  | { type: 'step'; seq: number; step: WorkflowRunStep }
  | {
      type: 'status';
      seq: number;
      run: Partial<WorkflowRun> & { id: string; last_seq: number };
    }
  | { type: 'end'; seq: number; run: WorkflowRun }
  // Stream only, every 15 s, without an event id: `seq` is the last one sent, `at` the server time (ISO).
  | { type: 'heartbeat'; seq: number; at: string };
