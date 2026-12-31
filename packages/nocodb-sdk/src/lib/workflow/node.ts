import { FormDefinition } from '~/lib/formBuilder';
import type { TriggerActivationType, TriggerTestMode } from './constants';

/**
 * Workflow Categories
 * Used to organize different types of workflow nodes
 */
export const WorkflowNodeCategory = {
  TRIGGER: 'trigger',
  ACTION: 'action',
  FLOW: 'flow',
} as const;

export type WorkflowNodeCategoryType =
  (typeof WorkflowNodeCategory)[keyof typeof WorkflowNodeCategory];

export type WorkflowPortDirection = 'input' | 'output';

export interface WorkflowNodePort {
  id: string; // must be unique per node
  label?: string;
  direction: WorkflowPortDirection;
  order?: number;
}

/**
 * Output ports read from the node's own config instead of being fixed per type,
 * e.g. one port per Router branch. Static output ports in `ports` follow them.
 */
export interface WorkflowNodeDynamicPorts {
  /** Config key of an ordered array whose `{ id, title? }` items each become an output port. */
  configKey: string;
  /** Items to use while the config has none yet, e.g. on a freshly added node. */
  defaultItems?: Array<{ id: string; title?: string }>;
}

/**
 * What a test of this node type does. Steps: `check` (probe, changes nothing),
 * `declared` (check on declared outputs only), `run_only` (must really run).
 * Triggers: `sample`, `listen` (needs a real call), `event` (fire it externally).
 */
export type WorkflowNodeTestKind =
  | 'check'
  | 'declared'
  | 'run_only'
  | 'sample'
  | 'listen'
  | 'event';

export interface WorkflowNodeDefinition {
  id: string;

  icon: string;

  title: string;

  description?: string;

  category: WorkflowNodeCategoryType;

  ports: WorkflowNodePort[];

  dynamicPorts?: WorkflowNodeDynamicPorts;

  form?: FormDefinition;

  /** Config keys a custom panel sets outside the form; with the form's, every key the node reads. */
  configKeys?: string[];

  /** What a setting takes, by config key: for keys a custom panel sets, which have no form help. */
  configHelp?: Record<string, string>;

  /**
   * Its check (probe, or a trigger's sample) reads only NocoDB, so saving a draft runs it.
   * Unset, the check may call out and runs only on an explicit test or at publish.
   */
  localCheck?: boolean;

  keywords?: string[];

  hidden?: boolean;

  documentation?: string;

  /**
   * Trigger activation type (only for trigger nodes)
   * - NONE: No activation needed (e.g., manual triggers, internal NocoDB triggers)
   * - WEBHOOK: Requires external webhook registration (e.g., GitHub, GitLab)
   * - CRON: Requires scheduling (e.g., cron triggers)
   */
  activationType?: TriggerActivationType;

  /**
   * Supported test modes for this trigger (array, can support multiple)
   * - SAMPLE_DATA: Use sample/mock data
   * - LISTEN_WEBHOOK: Listen for real webhook request
   * - TRIGGER_EVENT: User must trigger event externally
   *
   * If not specified, defaults to [SAMPLE_DATA]
   */
  testModes?: TriggerTestMode[];

  /** Set by the node catalog endpoint; not declared by nodes. */
  test?: WorkflowNodeTestKind;

  package?: {
    name: string; // e.g., 'github', 'google', 'core', 'nocodb'
    title: string; // e.g., 'GitHub', 'Google', 'Core', 'NocoDB'
    icon?: string; // Package icon
  };

  /**
   * Sub-group within a package for organizing many nodes (mega-menu style).
   * Nodes with the same `group` value are grouped together in the dropdown.
   */
  group?: string; // e.g., 'campaign', 'contact', 'audience'

  /**
   * Human-readable label for the group.
   * If not set, falls back to capitalizing the `group` value.
   */
  groupLabel?: string; // e.g., 'Campaign', 'Contact', 'Audience'

  /**
   * Display order of the group within the package dropdown.
   * Lower numbers appear first.
   */
  groupOrder?: number;

  /**
   * Running this step twice has no extra effect (reads, pure logic, waits).
   * Such steps are retried by default and resumed automatically when their
   * worker dies mid-step; others need an explicit retry policy or a person.
   */
  retrySafe?: boolean;
}

/** Per-step "On failure" setting, stored on the node as `data.retry`. */
export interface WorkflowNodeRetryPolicy {
  /** Extra attempts after the first; 0 turns retrying off. */
  retries: number;
  /** Wait before the first retry. */
  delaySeconds: number;
  /** exponential doubles the wait each time, capped at maxDelaySeconds. */
  backoff: 'fixed' | 'exponential';
  maxDelaySeconds?: number;
  /** temporary = timeouts, rate limits and server errors only. */
  retryOn: 'temporary' | 'any';
}

/**
 * A node's ports for its current config: `definition.ports` for most nodes; for
 * a node with `dynamicPorts`, one output per config item, then the static outputs.
 */
export function resolveWorkflowNodePorts(
  definition: Pick<WorkflowNodeDefinition, 'ports' | 'dynamicPorts'>,
  config?: Record<string, any> | null
): WorkflowNodePort[] {
  const ports = definition.ports || [];
  const dynamic = definition.dynamicPorts;
  if (!dynamic) return ports;

  const configured = config?.[dynamic.configKey];
  const items: Array<{ id?: unknown; title?: unknown }> = Array.isArray(
    configured
  )
    ? configured
    : dynamic.defaultItems || [];

  const seen = new Set<string>();
  const itemPorts: WorkflowNodePort[] = [];
  items.forEach((item, index) => {
    const id = typeof item?.id === 'string' ? item.id.trim() : '';
    if (!id || seen.has(id.toLowerCase())) return;
    seen.add(id.toLowerCase());
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    itemPorts.push({
      id,
      label: title || `Branch ${index + 1}`,
      direction: 'output',
      order: itemPorts.length,
    });
  });

  const staticOutputs = ports
    .filter((p) => p.direction === 'output' && !seen.has(p.id.toLowerCase()))
    .map((p) => ({ ...p, order: itemPorts.length + (p.order ?? 0) }));

  return [
    ...ports.filter((p) => p.direction !== 'output'),
    ...itemPorts,
    ...staticOutputs,
  ];
}
