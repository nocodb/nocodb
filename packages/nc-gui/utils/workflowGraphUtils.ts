import type { Edge, Node } from '@vue-flow/core'
import type { WorkflowNodeDefinition } from 'nocodb-sdk'
import { GeneralNodeID, resolveWorkflowNodePorts } from 'nocodb-sdk'

/**
 * A node type's meta with the ports of one node's config: a Router has one
 * output per branch. Returns the meta unchanged for fixed-port types.
 */
export function withNodePorts<T extends WorkflowNodeDefinition & { output?: number }>(
  nodeMeta: T | null,
  config?: Record<string, any> | null,
): T | null {
  if (!nodeMeta?.dynamicPorts) return nodeMeta

  const ports = resolveWorkflowNodePorts(nodeMeta, config)
  const outputCount = ports.filter((p) => p.direction === 'output').length

  return { ...nodeMeta, ports, output: outputCount || undefined }
}

/**
 * Filter out plus nodes and their associated edges
 * Used when viewing execution logs or workflow history
 */
export function filterOutPlusNodes(sourceNodes: Array<Node>, sourceEdges: Array<Edge>) {
  const filteredNodes = sourceNodes.filter((node: Node) => ![GeneralNodeID.PLUS].includes(node.type as any))

  const removedNodeIds = new Set(
    sourceNodes.filter((node: Node) => Object.values(GeneralNodeID).includes(node.type as any)).map((node: Node) => node.id),
  )

  const filteredEdges = sourceEdges.filter((edge: Edge) => !removedNodeIds.has(edge.source) && !removedNodeIds.has(edge.target))

  return { nodes: filteredNodes, edges: filteredEdges }
}

/**
 * Get all output ports for a node
 */
export function getNodeOutputPorts(
  nodeMeta: (WorkflowNodeDefinition & { output?: number }) | null,
): Array<{ id: string; label?: string; order?: number }> {
  if (!nodeMeta) return []

  // Skip Plus nodes - they are placeholders with no outputs
  if (nodeMeta.id === GeneralNodeID.PLUS) {
    return []
  }

  // First check ports array
  const ports = nodeMeta.ports?.filter((p) => p.direction === 'output').sort((a, b) => (a.order || 0) - (b.order || 0)) || []

  if (ports.length > 0) {
    return ports
  }

  return []
}

/**
 * Check if a node has any output ports
 */
export function hasOutputPorts(nodeMeta: WorkflowNodeDefinition | null): boolean {
  return getNodeOutputPorts(nodeMeta).length > 0
}

/**
 * Get all edges from a specific node
 */
export function getNodeOutgoingEdges(nodeId: string, edges: Edge[]): Edge[] {
  return edges.filter((e) => e.source === nodeId)
}

/** Which output port an edge leaves by. `sourceHandle` is Vue Flow's field and
 * `sourcePortId` the backend's; this canvas writes both, everything else writes
 * only the latter. */
export function edgeSourcePort(edge: Edge): string | undefined {
  return edge.sourceHandle ?? (edge as { sourcePortId?: string }).sourcePortId
}

/**
 * Get edges from a specific output port of a node
 */
export function getPortOutgoingEdges(nodeId: string, portId: string, edges: Edge[]): Edge[] {
  return edges.filter((e) => e.source === nodeId && edgeSourcePort(e) === portId)
}

/**
 * Find which output ports have no outgoing edges (empty ports)
 */
export function findEmptyOutputPorts(
  nodeId: string,
  nodeMeta: (WorkflowNodeDefinition & { output?: number }) | null,
  edges: Edge[],
): Array<{ id: string; label?: string }> {
  const outputPorts = getNodeOutputPorts(nodeMeta)
  if (outputPorts.length === 0) return []

  const emptyPorts: Array<{ id: string; label?: string }> = []

  // For single output nodes, check if there are ANY outgoing edges (sourceHandle might be undefined)
  const isSingleOutput = outputPorts.length === 1
  const allOutgoingEdges = getNodeOutgoingEdges(nodeId, edges)

  for (const port of outputPorts) {
    let hasEdge = false

    if (isSingleOutput) {
      // For single output, any outgoing edge counts (sourceHandle may be undefined)
      hasEdge = allOutgoingEdges.length > 0
    } else {
      // For multi-output, check specific port
      const portEdges = getPortOutgoingEdges(nodeId, port.id, edges)
      hasEdge = portEdges.length > 0
    }

    if (!hasEdge) {
      emptyPorts.push({ id: port.id, label: port.label })
    }
  }

  return emptyPorts
}

/**
 * Check if a node should have plus nodes added
 * A node needs plus nodes if it has output ports with no connections
 */
export function shouldAddPlusNodes(nodeId: string, nodeMeta: WorkflowNodeDefinition | null, edges: Edge[]): boolean {
  if (!nodeMeta) return false

  const outputPorts = getNodeOutputPorts(nodeMeta)
  if (outputPorts.length === 0) return false

  // Check if any output port is empty
  return findEmptyOutputPorts(nodeId, nodeMeta, edges).length > 0
}

/**
 * Ensure all output ports of a node have connections (add plus nodes if needed)
 * @param skipLayout - If true, skips layout trigger for each plus node (caller should trigger layout after)
 */
export async function ensurePortsConnected(
  nodeId: string,
  nodeMeta: WorkflowNodeDefinition | null,
  edges: Edge[],
  addPlusNodeFn: (sourceNodeId: string, edgeLabel?: string, sourcePortId?: string, skipLayout?: boolean) => Promise<string>,
  skipLayout = false,
): Promise<void> {
  if (!nodeMeta) return

  const emptyPorts = findEmptyOutputPorts(nodeId, nodeMeta, edges)

  // Add plus nodes sequentially
  for (const port of emptyPorts) {
    await addPlusNodeFn(nodeId, port.label, port.id, skipLayout)
  }
}

/**
 * Clean up ports when a node type changes
 * Only removes child nodes when the port structure actually changes
 */
export function cleanupPortsOnTypeChange(
  nodeId: string,
  oldNodeMeta: WorkflowNodeDefinition | null,
  newNodeMeta: WorkflowNodeDefinition | null,
  nodes: Node[],
  edges: Edge[],
  findAllChildNodesFn: (nodeId: string, edges: Edge[]) => Set<string>,
): { nodes: Node[]; edges: Edge[] } {
  // Get all outgoing edges from this node
  const outgoingEdges = getNodeOutgoingEdges(nodeId, edges)

  if (outgoingEdges.length === 0) {
    return { nodes, edges }
  }

  // Check if port structure actually changed
  const oldPorts = getNodeOutputPorts(oldNodeMeta)
  const newPorts = getNodeOutputPorts(newNodeMeta)

  // If same number of ports and same port IDs, preserve child nodes
  if (oldPorts.length === newPorts.length && oldPorts.length > 0) {
    const oldPortIds = new Set(oldPorts.map((p) => p.id))
    const newPortIds = new Set(newPorts.map((p) => p.id))
    const sameStructure = [...oldPortIds].every((id) => newPortIds.has(id))

    if (sameStructure) {
      return { nodes, edges }
    }
  }

  // Port structure changed, remove all child nodes
  const nodesToDelete = new Set<string>()

  for (const edge of outgoingEdges) {
    nodesToDelete.add(edge.target)
    const childNodeIds = findAllChildNodesFn(edge.target, edges)
    childNodeIds.forEach((id) => nodesToDelete.add(id))
  }

  // Filter out deleted nodes and their edges
  const filteredNodes = nodes.filter((n) => !nodesToDelete.has(n.id))
  const filteredEdges = edges.filter((edge) => !nodesToDelete.has(edge.source) && !nodesToDelete.has(edge.target))

  return { nodes: filteredNodes, edges: filteredEdges }
}

/**
 * Handle node deletion and restore empty ports
 * Returns a map of parent nodes to their empty ports that need plus nodes
 */
export function findParentNodesNeedingPlusNodes(
  deletedNodeIds: Set<string>,
  incomingEdges: Edge[],
  outgoingEdges: Edge[],
  nodes: Node[],
  getNodeMetaFn: (node: Node) => WorkflowNodeDefinition | null,
  allEdges: Edge[],
): Map<string, Array<{ id: string; label?: string }>> {
  const parentNodesWithEmptyPorts = new Map<string, Array<{ id: string; label?: string }>>()

  incomingEdges.forEach((inEdge) => {
    const parentNode = nodes.find((n) => n.id === inEdge.source)
    if (!parentNode) return

    const parentNodeMeta = getNodeMetaFn(parentNode)
    const outputPorts = getNodeOutputPorts(parentNodeMeta)

    // Only process multi-port nodes
    if (outputPorts.length <= 1) return

    // Check if the parent node's specific port still has any remaining connections
    // after this deletion (excluding edges to deleted nodes)
    const portStillHasConnection = allEdges.some(
      (edge) => edge.source === inEdge.source && edge.sourceHandle === inEdge.sourceHandle && !deletedNodeIds.has(edge.target),
    )

    if (!portStillHasConnection && inEdge.sourceHandle) {
      const port = outputPorts.find((p) => p.id === inEdge.sourceHandle)
      if (port) {
        if (!parentNodesWithEmptyPorts.has(inEdge.source)) {
          parentNodesWithEmptyPorts.set(inEdge.source, [])
        }
        const existingPorts = parentNodesWithEmptyPorts.get(inEdge.source)!
        // Only add if not already in the list (avoid duplicates)
        if (!existingPorts.some((p) => p.id === port.id)) {
          existingPorts.push({ id: port.id, label: port.label })
        }
      }
    }
  })

  return parentNodesWithEmptyPorts
}

/**
 * Presentation belongs to the canvas, not to whoever wrote the graph. An edge
 * with no `type` renders as Vue Flow's default, which draws no insert button —
 * so a workflow authored by the API, an agent or an import cannot be edited at
 * all until this runs.
 */
export function withCanvasEdgeDefaults(edges: Array<Edge>): Array<Edge> {
  return edges.map((edge) => {
    const port = edgeSourcePort(edge)

    return {
      ...edge,
      type: 'custom',
      animated: false,
      // Give Vue Flow the handle it renders from when only the backend's field
      // is set, or a branch hangs off the node's default handle.
      ...(edge.sourceHandle || !port ? {} : { sourceHandle: port }),
    }
  })
}

/**
 * Rebuild the plus nodes a graph is missing.
 *
 * Plus nodes are persisted alongside real ones, so a workflow written by
 * anything other than this canvas — the API, an agent, an import — arrives
 * with none, and its last node has no "Add Action" to click. Sweeping on load
 * gives those graphs the affordance back without a migration.
 *
 * Pure and idempotent: a port that already leads somewhere is not an empty
 * port, so re-running finds nothing to do.
 */
export function withRecoveredPlusNodes(
  nodes: Array<Node>,
  edges: Array<Edge>,
  getNodeMetaFn: (node: Node) => WorkflowNodeDefinition | null,
  generateNodeId: (nodes: Array<Node>) => string,
): { nodes: Array<Node>; edges: Array<Edge> } {
  const nextNodes = [...nodes]

  const nextEdges = [...edges]

  for (const node of nodes) {
    if (Object.values(GeneralNodeID).includes(node.type as any)) continue

    const nodeMeta = getNodeMetaFn(node)
    const isMultiPort = getNodeOutputPorts(nodeMeta).length > 1

    for (const port of findEmptyOutputPorts(node.id, nodeMeta, nextEdges)) {
      const plusNode: Node = {
        id: generateNodeId(nextNodes),
        type: GeneralNodeID.PLUS,
        position: { x: 250, y: 200 },
        data: {
          title: 'Add Action / Condition',
        },
      }

      const edge: Edge = {
        id: `e:${node.id}->${plusNode.id}`,
        source: node.id,
        target: plusNode.id,
        animated: false,
        type: 'custom',
        zIndex: 2,
      }

      if (port.label) {
        edge.label = port.label
        edge.labelStyle = { fill: '#6b7280', fontWeight: 600, fontSize: 12 }
        edge.labelBgStyle = { fill: 'white' }
      }

      // Single-output edges carry no handle, matching what addPlusNode writes.
      if (isMultiPort) {
        edge.sourceHandle = port.id
        ;(edge as any).sourcePortId = port.id
      }

      nextNodes.push(plusNode)
      nextEdges.push(edge)
    }
  }

  return { nodes: nextNodes, edges: nextEdges }
}

/**
 * Steps that only the given ports of a node lead to: what goes when those ports
 * go. A step another path still reaches (branches that converge) stays.
 */
export function stepsOnlyReachedVia(nodeId: string, portIds: Set<string>, edges: Edge[]): Set<string> {
  const isViaPort = (edge: Edge) => {
    const port = edgeSourcePort(edge)
    return edge.source === nodeId && !!port && portIds.has(port)
  }

  const candidates = new Set<string>()
  const collect = (id: string) => {
    if (candidates.has(id) || id === nodeId) return
    candidates.add(id)
    edges.filter((e) => e.source === id).forEach((e) => collect(e.target))
  }
  edges.filter(isViaPort).forEach((e) => collect(e.target))

  const keptEdges = edges.filter((e) => !isViaPort(e))
  const reached = new Set<string>()
  const queue = keptEdges.filter((e) => !candidates.has(e.source) && candidates.has(e.target)).map((e) => e.target)
  while (queue.length) {
    const id = queue.shift()!
    if (reached.has(id)) continue
    reached.add(id)
    keptEdges.filter((e) => e.source === id && candidates.has(e.target)).forEach((e) => queue.push(e.target))
  }

  return new Set([...candidates].filter((id) => !reached.has(id)))
}

/**
 * Bring a node's edges in line with its ports after its config changed them
 * (a Router branch added, removed or renamed). Edges of a removed port go,
 * together with the steps only they lead to; edges of a renamed port take the
 * new label. Ports with no edge yet are returned so the caller can add plus nodes.
 */
export function reconcileNodePorts(
  nodeId: string,
  oldPorts: Array<{ id: string; label?: string }>,
  newPorts: Array<{ id: string; label?: string }>,
  nodes: Node[],
  edges: Edge[],
): { nodes: Node[]; edges: Edge[]; addedPorts: Array<{ id: string; label?: string }> } {
  const newById = new Map(newPorts.map((p) => [p.id, p]))
  const removedIds = new Set(oldPorts.filter((p) => !newById.has(p.id)).map((p) => p.id))

  const isRemovedEdge = (edge: Edge) => {
    const port = edgeSourcePort(edge)
    return edge.source === nodeId && !!port && removedIds.has(port)
  }

  const keptEdges = edges.filter((e) => !isRemovedEdge(e))
  const deleted = stepsOnlyReachedVia(nodeId, removedIds, edges)

  const nextEdges = keptEdges
    .filter((e) => !deleted.has(e.source) && !deleted.has(e.target))
    .map((edge) => {
      const port = edge.source === nodeId ? newById.get(edgeSourcePort(edge) ?? '') : undefined
      if (!port?.label || edge.label === port.label) return edge
      return { ...edge, label: port.label }
    })

  const addedPorts = newPorts.filter((p) => !nextEdges.some((e) => e.source === nodeId && edgeSourcePort(e) === p.id))

  return {
    nodes: nodes.filter((n) => !deleted.has(n.id)),
    edges: nextEdges,
    addedPorts,
  }
}

/**
 * Put a node's outgoing edges, and the steps they lead to, in the order of its
 * ports, keeping the slots they hold in each list. The layout places branches in
 * list order, so a Router's new or moved branch would otherwise land after Otherwise.
 */
export function sortBranchesByPorts(
  nodeId: string,
  ports: Array<{ id: string }>,
  nodes: Node[],
  edges: Edge[],
): { nodes: Node[]; edges: Edge[] } {
  const rank = new Map(ports.map((p, i) => [p.id, i]))
  const byPort = (a: Edge, b: Edge) =>
    (rank.get(edgeSourcePort(a) ?? '') ?? ports.length) - (rank.get(edgeSourcePort(b) ?? '') ?? ports.length)

  const reorder = <T>(list: T[], picks: T[], sorted: T[]): T[] => {
    if (sorted.every((item, i) => item === picks[i])) return list
    const slots = picks.map((item) => list.indexOf(item))
    const next = [...list]
    slots.forEach((slot, i) => (next[slot] = sorted[i]!))
    return next
  }

  const outgoing = edges.filter((e) => e.source === nodeId)
  const sortedEdges = [...outgoing].sort(byPort)

  const targetIds = sortedEdges.map((e) => e.target)
  const targets = nodes.filter((n) => targetIds.includes(n.id))
  const sortedTargets = [...targets].sort((a, b) => targetIds.indexOf(a.id) - targetIds.indexOf(b.id))

  return { nodes: reorder(nodes, targets, sortedTargets), edges: reorder(edges, outgoing, sortedEdges) }
}

/**
 * Where a branch edge's label goes: over its own target, halfway down the drop
 * from the shared horizontal bar (`barY`, the step path's centre) into the
 * target, so with several branches each label stays on its own column.
 */
export function branchLabelPosition(barY: number, targetX: number, targetY: number): { x: number; y: number } {
  return { x: targetX, y: barY + (targetY - barY) / 2 }
}
