import { layout as dagreLayout, graphlib } from '@dagrejs/dagre';
import {
  GeneralNodeID,
  RESPOND_NODE_TYPE,
  WEBHOOK_TRIGGER_NODE_TYPE,
} from './constants';

/**
 * The workflow canvas layout, shared with the V3 draft writer so a stored
 * position is the one the canvas draws. Sizes are fixed per card, not measured.
 */

export const WORKFLOW_NODE_WIDTH = 308;
const PLUS_HEIGHT = 42;
const STEP_HEIGHT = 52;
const STEP_WITH_SUBTITLE_HEIGHT = 66;
// The description block under a card: margin, padding, border, then up to 2 lines.
const DESCRIPTION_BLOCK = 23;
const DESCRIPTION_LINE = 18;
const DESCRIPTION_LINE_CHARS = 40;

const RANK_GAP = 80;
const LOOP_EXIT_GAP = 32;
const FOLDED_LOOP_EXIT_GAP = 72;

export interface WorkflowLayoutNode {
  id: string;
  type?: string;
  data?: { config?: Record<string, any> | null; description?: string | null };
}

export interface WorkflowLayoutEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  sourcePortId?: string | null;
}

export interface WorkflowLoop {
  loopNodeId: string;
  bodyNodeIds: Set<string>;
  exitNodeId?: string;
  exitEdgeId?: string;
}

const portOf = (edge: WorkflowLayoutEdge) =>
  edge.sourceHandle ?? edge.sourcePortId ?? undefined;

/** Each iterate node with the steps inside its loop and the step it continues to when done. */
export function getWorkflowLoops(
  nodes: Array<Pick<WorkflowLayoutNode, 'id' | 'type'>>,
  edges: WorkflowLayoutEdge[]
): WorkflowLoop[] {
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    outgoing.set(edge.source, [
      ...(outgoing.get(edge.source) ?? []),
      edge.target,
    ]);
  }

  const loops: WorkflowLoop[] = [];
  for (const node of nodes) {
    if (node.type !== 'core.flow.iterate') continue;
    const bodyEdge = edges.find(
      (e) => e.source === node.id && portOf(e) === 'body'
    );
    if (!bodyEdge) continue;
    const exitEdge = edges.find(
      (e) => e.source === node.id && portOf(e) === 'output'
    );

    const bodyNodeIds = new Set<string>();
    const queue = [bodyEdge.target];
    while (queue.length) {
      const id = queue.shift()!;
      if (bodyNodeIds.has(id) || id === node.id) continue;
      bodyNodeIds.add(id);
      queue.push(...(outgoing.get(id) ?? []));
    }

    loops.push({
      loopNodeId: node.id,
      bodyNodeIds,
      exitNodeId: exitEdge?.target,
      exitEdgeId: exitEdge?.id,
    });
  }
  return loops;
}

const filled = (value: unknown) =>
  value !== undefined && value !== null && String(value).trim() !== '';

const conditionCount = (items: unknown): number =>
  Array.isArray(items)
    ? items.reduce(
        (count: number, item) =>
          count +
          (item?.is_group ? conditionCount(item.children) : item ? 1 : 0),
        0
      )
    : 0;

/**
 * Whether the card shows a one-line summary under its title (nc-gui
 * useWorkflowNodeSummary). Read from the config alone, so both sides agree.
 */
export function workflowNodeHasSubtitle(node: WorkflowLayoutNode): boolean {
  const type = node.type ?? '';
  const config = node.data?.config;
  if (!config || filled(node.data?.description)) return false;
  if (type === 'core.flow.if') return conditionCount(config.conditions) > 0;
  if (type === 'core.flow.router') return Array.isArray(config.branches);
  if (type === 'core.flow.iterate') {
    return config.mode === 'count'
      ? filled(config.count)
      : filled(config.array);
  }
  if (type === 'core.flow.delay') return filled(config.duration);
  if (type === 'core.flow.wait-until') {
    return filled(config.datetime) && !isNaN(Date.parse(config.datetime));
  }
  if (type.startsWith('core.action.send')) return filled(config.to);
  if (type === RESPOND_NODE_TYPE) return true;
  if (type === WEBHOOK_TRIGGER_NODE_TYPE) return !!config.waitForResponse;
  if (type === 'core.action.http') return filled(config.url);
  if (type === 'nocodb.run_script') return filled(config.script);
  if (type === 'core.trigger.cron') return filled(config.cronExpression);
  if (type === 'nocodb.trigger.workflow_completed') {
    return filled(config.workflowId);
  }
  if (type.startsWith('nocodb.')) return filled(config.modelId);
  return false;
}

export function workflowNodeLayoutSize(node: WorkflowLayoutNode) {
  if (node.type === GeneralNodeID.PLUS) {
    return { width: WORKFLOW_NODE_WIDTH, height: PLUS_HEIGHT };
  }
  const description = node.data?.description;
  if (filled(description)) {
    const lines = String(description).length > DESCRIPTION_LINE_CHARS ? 2 : 1;
    return {
      width: WORKFLOW_NODE_WIDTH,
      height: STEP_HEIGHT + DESCRIPTION_BLOCK + lines * DESCRIPTION_LINE,
    };
  }
  return {
    width: WORKFLOW_NODE_WIDTH,
    height: workflowNodeHasSubtitle(node)
      ? STEP_WITH_SUBTITLE_HEIGHT
      : STEP_HEIGHT,
  };
}

export interface WorkflowLayoutOptions {
  /** Steps inside folded loops: they take no space and get no position. */
  hiddenIds?: Set<string>;
  /** A fork's output ports in display order; its branches are laid out in that order. */
  portOrder?: (node: WorkflowLayoutNode) => string[];
}

/**
 * Top-down positions for every node but notes and hidden ones. Independent of
 * the order nodes and edges are stored in: they are walked from the roots,
 * each fork's edges in port order.
 */
export function layoutWorkflowGraph(
  nodes: WorkflowLayoutNode[],
  edges: WorkflowLayoutEdge[],
  { hiddenIds = new Set(), portOrder }: WorkflowLayoutOptions = {}
): Map<string, { x: number; y: number }> {
  const visible = nodes.filter(
    (node) => node.type !== GeneralNodeID.NOTE && !hiddenIds.has(node.id)
  );
  const byId = new Map(visible.map((node) => [node.id, node]));
  const visibleEdges = edges.filter(
    (edge) => byId.has(edge.source) && byId.has(edge.target)
  );

  const outgoing = new Map<string, WorkflowLayoutEdge[]>();
  for (const edge of visibleEdges) {
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
  }
  for (const [source, list] of outgoing) {
    const order = portOrder?.(byId.get(source)!) ?? [];
    const rank = (edge: WorkflowLayoutEdge) => {
      const i = order.indexOf(portOf(edge) ?? '');
      return i === -1 ? order.length : i;
    };
    outgoing.set(
      source,
      list
        .map((edge, i) => ({ edge, i }))
        .sort((a, b) => rank(a.edge) - rank(b.edge) || a.i - b.i)
        .map(({ edge }) => edge)
    );
  }

  // Walk from the roots so the same graph always lays out the same way.
  const targets = new Set(visibleEdges.map((edge) => edge.target));
  const ordered: WorkflowLayoutNode[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    ordered.push(byId.get(id)!);
    for (const edge of outgoing.get(id) ?? []) walk(edge.target);
  };
  // Triggers first, then islands; by id, the one thing both sides agree on.
  const isTrigger = (node: WorkflowLayoutNode) =>
    node.type === GeneralNodeID.TRIGGER || !!node.type?.includes('.trigger.');
  const byRootOrder = (a: WorkflowLayoutNode, b: WorkflowLayoutNode) =>
    Number(isTrigger(b)) - Number(isTrigger(a)) || (a.id < b.id ? -1 : 1);
  const roots = visible.filter((node) => !targets.has(node.id));
  for (const node of roots.sort(byRootOrder)) walk(node.id);
  // Cycles with no root.
  for (const node of [...visible].sort(byRootOrder)) walk(node.id);
  const orderedEdges = ordered.flatMap((node) => outgoing.get(node.id) ?? []);

  const graph = new graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({ rankdir: 'TB', nodesep: 80, ranksep: 80, edgesep: 380 });

  const sizes = new Map(
    ordered.map((node) => [node.id, workflowNodeLayoutSize(node)])
  );
  for (const node of ordered)
    graph.setNode(node.id, { ...sizes.get(node.id)! });

  // A loop's exit hangs below its last steps, not beside them. A folded loop
  // has no visible steps, so its exit sits straight under it.
  const loops = getWorkflowLoops(nodes, edges);
  const expandedLoops = loops.filter(
    (loop) => ![...loop.bodyNodeIds].every((id) => hiddenIds.has(id))
  );
  const loopExitEdgeIds = new Set(expandedLoops.map((loop) => loop.exitEdgeId));
  const loopExitNodeIds = new Set(loops.map((loop) => loop.exitNodeId));
  const foldedExitNodeIds = new Set(
    loops
      .filter((loop) => !expandedLoops.includes(loop))
      .map((loop) => loop.exitNodeId)
  );

  for (const edge of orderedEdges) {
    if (!loopExitEdgeIds.has(edge.id)) graph.setEdge(edge.source, edge.target);
  }
  for (const loop of expandedLoops) {
    if (!loop.exitNodeId || !byId.has(loop.exitNodeId)) continue;
    // Last steps of a nested loop already hang above that loop's own exit.
    const nested = loops.filter(
      (other) => loop.bodyNodeIds.has(other.loopNodeId) && other.exitNodeId
    );
    for (const id of loop.bodyNodeIds) {
      if (!byId.has(id) || outgoing.has(id)) continue;
      if (nested.some((other) => other.bodyNodeIds.has(id))) continue;
      graph.setEdge(id, loop.exitNodeId);
    }
  }

  dagreLayout(graph);

  // Ranks a fixed gap apart, edge to edge, whatever dagre spaced them.
  const ranks = new Map<number, string[]>();
  for (const node of ordered) {
    const y = graph.node(node.id)?.y;
    if (y === undefined) continue;
    ranks.set(y, [...(ranks.get(y) ?? []), node.id]);
  }
  const rankKeys = [...ranks.keys()].sort((a, b) => a - b);
  const positions = new Map<string, { x: number; y: number }>();
  let y = 0;
  rankKeys.forEach((key, i) => {
    const ids = ranks.get(key)!;
    if (i === 0) {
      y = key;
    } else {
      const above = Math.max(
        ...ranks.get(rankKeys[i - 1])!.map((id) => sizes.get(id)!.height)
      );
      const gap = ids.some((id) => foldedExitNodeIds.has(id))
        ? FOLDED_LOOP_EXIT_GAP
        : ids.some((id) => loopExitNodeIds.has(id))
        ? LOOP_EXIT_GAP
        : 0;
      y += above / 2 + RANK_GAP + gap + sizes.get(ids[0])!.height / 2;
    }
    // Whole pixels: a .5 row leaves a hairline gap to the SVG edge.
    for (const id of ids) {
      positions.set(id, { x: Math.round(graph.node(id).x), y: Math.round(y) });
    }
  });
  return positions;
}
