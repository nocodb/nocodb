import type { Edge, Node } from '@vue-flow/core'
import dayjs from 'dayjs'
import type {
  FormBuilderValidator,
  IWorkflowExecution,
  VariableDefinition,
  WorkflowExecutionStatus,
  WorkflowGeneralEdge,
  WorkflowGeneralNode,
  WorkflowLoop,
  WorkflowNodeDefinition,
  WorkflowRun,
  WorkflowType,
} from 'nocodb-sdk'
import {
  FormBuilderInputType,
  FormBuilderValidatorType,
  GeneralNodeID,
  INIT_WORKFLOW_NODES,
  TRIGGER_MAX_CHAIN_DEPTH,
  WorkflowNodeCategory,
  WorkflowSkipReason,
  getWorkflowLoops,
  ncIsArray,
  resolveWorkflowNodePorts,
} from 'nocodb-sdk'
import { parseStoredTime } from '~/utils/datetimeUtils'
import { generateRandomUUID } from '~/utils/generateName'
import type { IconMapKey } from '~/utils/iconUtils'
import { getI18n } from '~/plugins/a.i18n'

/**
 * Filter nodes and edges based on edit permission
 * Removes Plus and Trigger nodes when user doesn't have edit permission
 */
const filterNodesByPermission = (nodes: Array<Node>, edges: Array<Edge>, hasEditPermission: boolean) => {
  if (hasEditPermission) {
    return { nodes, edges }
  }

  // Filter out Plus and Trigger nodes when user doesn't have edit permission
  const filteredNodes = nodes.filter((node) => node.type !== GeneralNodeID.PLUS && node.type !== GeneralNodeID.TRIGGER)

  // Get IDs of filtered out nodes
  const filteredNodeIds = new Set(
    nodes.filter((node) => node.type === GeneralNodeID.PLUS || node.type === GeneralNodeID.TRIGGER).map((n) => n.id),
  )

  // Filter out edges connected to filtered nodes
  const filteredEdges = edges.filter((edge) => !filteredNodeIds.has(edge.source) && !filteredNodeIds.has(edge.target))

  return { nodes: filteredNodes, edges: filteredEdges }
}

/**
 * Get source nodes/edges based on permission
 * Don't use draft if user doesn't have edit permission
 */
const getSourceNodesAndEdges = (workflow: WorkflowType, hasEditPermission: boolean) => {
  const sourceNodes = hasEditPermission
    ? workflow?.draft?.nodes || workflow?.nodes || INIT_WORKFLOW_NODES
    : workflow?.nodes || INIT_WORKFLOW_NODES

  const sourceEdges = hasEditPermission ? workflow?.draft?.edges || workflow?.edges || [] : workflow?.edges || []

  return { sourceNodes: sourceNodes as Array<Node>, sourceEdges: sourceEdges as Array<Edge> }
}

const generateUniqueNodeId = (nodes: Node[]): string => {
  let candidateId = generateRandomUUID()

  // Keep incrementing until we find an ID that doesn't exist
  while (nodes.some((n) => n.id === candidateId)) {
    candidateId = generateRandomUUID()
  }

  return candidateId
}

/**
 * Generate a unique trigger ID for webhook triggers
 * Format: trg_{8 alphanumeric characters}
 */
const generateTriggerId = (): string => {
  const uuid = generateRandomUUID()
  // Use first 8 characters of UUID (removing hyphens)
  const shortId = uuid.replace(/-/g, '').substring(0, 8)
  return `trg_${shortId}`
}

interface UIWorkflowNodeDefinition extends WorkflowNodeDefinition {
  input?: number
  output?: number
  locked?: boolean
  requiredPlan?: string
  /** `config.mode` values this plan can't use, each with the plan that unlocks it. */
  lockedModes?: Record<string, string>
}

function transformNode(backendNode: WorkflowNodeDefinition): UIWorkflowNodeDefinition {
  // Counts for a node with no config yet; a Router's real count comes from `withNodePorts`.
  const ports = resolveWorkflowNodePorts(backendNode)
  const inputPorts = ports.filter((p) => p.direction === 'input')
  const outputPorts = ports.filter((p) => p.direction === 'output')

  return {
    ...backendNode,
    input: inputPorts.length > 0 ? inputPorts.length : undefined,
    output: outputPorts.length > 0 ? outputPorts.length : undefined,
  }
}

/**
 * Find all parent nodes (upstream nodes) for a given node
 * @param nodeId - The node ID to find parents for
 * @param edges - All edges in the workflow
 * @returns array of parent node IDs in execution order
 */
const findAllParentNodes = (nodeId: string, edges: Edge[]): string[] => {
  const parents: string[] = []
  const visited = new Set<string>()

  const traverse = (currentId: string) => {
    if (visited.has(currentId)) return
    visited.add(currentId)

    // Find edges that point to this node
    const parentEdges = edges.filter((edge) => edge.target === currentId)

    for (const edge of parentEdges) {
      if (edge.source && edge.source !== currentId) {
        // First traverse to parents of this parent (to maintain execution order)
        traverse(edge.source)
        // Then add this parent
        if (!parents.includes(edge.source)) {
          parents.push(edge.source)
        }
      }
    }
  }

  traverse(nodeId)
  return parents
}

/**
 * Why a step's test result needs another look, as a `labels.workflow.overview` key, or null when it
 * passed (or is still running). Editing an untested step leaves `{ isStale: true }` on a result
 * that never ran, so "ran" is judged by status or timestamps.
 */
const getStepTestIssue = (testResult: any): 'notTested' | 'outOfDate' | 'testFailed' | null => {
  const hasRun = !!testResult && (!!testResult.status || !!testResult.startTime || !!testResult.endTime)
  if (!hasRun) return 'notTested'
  if (testResult.isStale) return 'outOfDate'
  if (testResult.status === 'error') return 'testFailed'
  return null
}

/** A required, always-visible input of a step that is still empty. */
const isRequiredFieldEmpty = (
  field: { model?: string; condition?: unknown; validators?: FormBuilderValidator[] },
  nodeData?: Record<string, any>,
): boolean => {
  if (!field.model || field.condition) return false
  if (!field.validators?.some((validator) => validator.type === FormBuilderValidatorType.Required)) return false
  const value = field.model.split('.').reduce<any>((obj, key) => obj?.[key], nodeData)
  return value === undefined || value === null || value === '' || (ncIsArray(value) && !value.length)
}

/**
 * Whether a step's required table is still unpicked. A step can't be tested without its table, so
 * testing is blocked until it is set. Only the table is checked: steps with a custom config panel
 * store their other inputs in ways the form definition doesn't describe.
 */
const isStepTableMissing = (nodeMeta?: Pick<WorkflowNodeDefinition, 'form'> | null, nodeData?: Record<string, any>): boolean =>
  (nodeMeta?.form ?? []).some((field) => field.type === FormBuilderInputType.SelectTable && isRequiredFieldEmpty(field, nodeData))

const NODE_PICKER_MAX_HEIGHT = 420

const NODE_PICKER_MIN_HEIGHT = 200

interface NodePickerPlacement {
  placement: 'bottomLeft' | 'topLeft'
  maxHeight: number
  /** False when neither side has room for the shortest picker. */
  fits: boolean
}

/** Which side of its step the node picker opens on, given the room below and above it inside the canvas. */
const getNodePickerPlacement = (below: number, above: number): NodePickerPlacement => {
  const opensBelow = below >= NODE_PICKER_MAX_HEIGHT || below >= above
  const room = opensBelow ? below : above
  return {
    placement: opensBelow ? 'bottomLeft' : 'topLeft',
    maxHeight: Math.max(NODE_PICKER_MIN_HEIGHT, Math.min(NODE_PICKER_MAX_HEIGHT, room)),
    fits: room >= NODE_PICKER_MIN_HEIGHT,
  }
}

/**
 * Earlier steps a step reads from that lack a passing, current test result. A step can't be
 * tested until these are, so both the block and the reason come from here.
 */
const findBlockingParentNodes = (nodeId: string, nodes: Node[], edges: Edge[]): Node[] => {
  const ancestorIds = new Set(findAllParentNodes(nodeId, edges))
  return nodes.filter((node) => {
    if (node.type === GeneralNodeID.NOTE || !ancestorIds.has(node.id)) return false
    const testResult = node.data?.testResult
    return testResult?.status !== 'success' || testResult.isStale === true
  })
}

/**
 * Recursively prefix all variable keys (including children) with the node reference
 */
const prefixVariableKeysRecursive = (variable: any, prefix: string): any => {
  return {
    ...variable,
    key: `${prefix}.${variable.key}`,
    children: variable.children?.map((child: any) => prefixVariableKeysRecursive(child, prefix)),
  }
}

/**
 * Generate a unique node title based on the node type title
 * E.g., 'NocoDB', 'NocoDB1', 'NocoDB2', etc.
 */
const generateUniqueNodeTitle = (nodeMeta: UIWorkflowNodeDefinition, nodes: Node[]): string => {
  const baseTitle = nodeMeta.title

  // Get all existing node titles that start with this base title
  const existingTitles = nodes.map((n) => n.data?.title).filter((title): title is string => typeof title === 'string')

  // Check if base title is available (without number)
  if (!existingTitles.includes(baseTitle)) {
    return baseTitle
  }

  // Find the highest number used with this base title
  let maxNumber = 0
  const regex = new RegExp(`^${baseTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`)

  existingTitles.forEach((title) => {
    const match = title.match(regex)
    if (match && match[1]) {
      const num = parseInt(match[1], 10)
      if (num > maxNumber) {
        maxNumber = num
      }
    }
  })

  // Return the next available number
  return `${baseTitle}${maxNumber + 1}`
}

const findAllChildNodes = (nodeId: string, edges: Edge[]): Set<string> => {
  const children = new Set<string>()
  const visited = new Set<string>()

  const traverse = (currentId: string) => {
    if (visited.has(currentId)) return
    visited.add(currentId)

    const childEdges = edges.filter((edge) => edge.source === currentId)

    for (const edge of childEdges) {
      if (edge.target) {
        children.add(edge.target)
        traverse(edge.target)
      }
    }
  }

  traverse(nodeId)
  return children
}

/**
 * Find which output port from an iterate node leads to a target node
 * Recursively follows edges to determine the port path
 * @param iterateNodeId - The iterate node ID
 * @param targetNodeId - The target node ID we're trying to reach
 * @param edges - All edges in the workflow
 * @returns The port ID ('body' or 'output') or null if no path found
 */
const findIterateNodePortForPath = (iterateNodeId: string, targetNodeId: string, edges: Edge[]): string | null => {
  // Find all edges from the iterate node
  const iterateEdges = edges.filter((e) => e.source === iterateNodeId)

  // For each output port from the iterate node
  for (const edge of iterateEdges) {
    const portId = edge.sourceHandle

    // Check if this edge leads to the target node (directly or indirectly)
    const visited = new Set<string>()
    const queue = [edge.target]

    while (queue.length > 0) {
      const currentNodeId = queue.shift()!

      if (currentNodeId === targetNodeId) {
        // Found a path from this port to the target node
        return portId as string
      }

      if (visited.has(currentNodeId)) continue
      visited.add(currentNodeId)

      // Add all child nodes to the queue
      const childEdges = edges.filter((e) => e.source === currentNodeId)
      for (const childEdge of childEdges) {
        queue.push(childEdge.target)
      }
    }
  }

  return null
}

/**
 * Update variable references in a string when a node is renamed
 * Replaces $('oldName') with $('newName') and $("oldName") with $("newName")
 * @param content - The string content to update
 * @param oldTitle - The old node title
 * @param newTitle - The new node title
 * @returns Updated string with replaced variable references
 */
const updateVariableReferences = (content: string, oldTitle: string, newTitle: string): string => {
  if (!ncIsString(content)) return content

  // Escape special regex characters in both titles
  const escapedOldTitle = oldTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const escapedNewTitle = newTitle.replace(/\$/g, '$$$$') // Escape $ for replacement string

  // Replace both single and double quoted references
  const singleQuoteRegex = new RegExp(`\\$\\('${escapedOldTitle}'\\)`, 'g')
  const doubleQuoteRegex = new RegExp(`\\$\\("${escapedOldTitle}"\\)`, 'g')

  let updated = content.replace(singleQuoteRegex, `$('${escapedNewTitle}')`)
  updated = updated.replace(doubleQuoteRegex, `$("${escapedNewTitle}")`)

  return updated
}
/**
 * Recursively update variable references in an object
 * @param obj - The object to update
 * @param oldTitle - The old node title
 * @param newTitle - The new node title
 * @returns Updated object with replaced variable references
 */
const updateVariableReferencesInObject = (obj: any, oldTitle: string, newTitle: string): any => {
  if (ncIsNullOrUndefined(obj)) return obj

  if (ncIsString(obj)) {
    return updateVariableReferences(obj, oldTitle, newTitle)
  }

  if (ncIsArray(obj)) {
    return obj.map((item) => updateVariableReferencesInObject(item, oldTitle, newTitle))
  }

  if (ncIsObject(obj)) {
    const updated: any = {}
    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        updated[key] = updateVariableReferencesInObject(obj[key], oldTitle, newTitle)
      }
    }
    return updated
  }

  return obj
}

/**
 * Steps saved without a title get their default one, and `$('<id>')` references to them follow.
 * Runs look steps up by title, so an untitled step's outputs never resolve. Returns the same
 * array when nothing needed a title, so callers can skip the write.
 */
function withRepairedNodeTitles(nodes: Node[], getNodeMeta: (type?: string) => UIWorkflowNodeDefinition | null) {
  let repaired = nodes
  for (const node of nodes) {
    if (node.data?.title || node.type === GeneralNodeID.PLUS || node.type === GeneralNodeID.NOTE) continue
    const meta = getNodeMeta(node.type)
    if (!meta?.title) continue
    const title = generateUniqueNodeTitle(meta, repaired)
    repaired = repaired.map((n) =>
      n.id === node.id
        ? { ...n, data: { ...n.data, title } }
        : n.data?.config
        ? { ...n, data: { ...n.data, config: updateVariableReferencesInObject(n.data.config, node.id, title) } }
        : n,
    )
  }
  return repaired
}

// `label` / `tooltip` are i18n keys (filled from `labelParams`); `bg` fills the status dot,
// `text` colours inline status text. `detail` is free text, e.g. an operator's suspension reason.
interface WorkflowExecutionStatusDisplay {
  label: string
  labelParams?: Record<string, string | number>
  icon: IconMapKey
  bg: string
  text: string
  spin?: boolean
  tooltip?: string
  detail?: string | null
}

// The engine's retry policy for a retry-safe step with no "On failure" setting of its own.
const DEFAULT_STEP_RETRIES = 2

const WORKFLOW_EXECUTION_STATUS_DISPLAY = {
  queued: {
    label: 'labels.workflow.status.queued',
    icon: 'ncClock',
    bg: 'bg-nc-gray-400 dark:bg-nc-gray-500',
    text: 'text-nc-content-gray-subtle2',
  },
  running: {
    label: 'labels.workflow.status.running',
    icon: 'refresh',
    bg: 'bg-nc-brand-500 dark:bg-nc-brand-500',
    text: 'text-nc-content-brand',
    spin: true,
  },
  stopping: {
    label: 'labels.workflow.status.stopping',
    icon: 'refresh',
    bg: 'bg-nc-red-500 dark:bg-nc-red-500',
    text: 'text-nc-content-red-dark',
    spin: true,
  },
  pausing: {
    label: 'labels.workflow.status.pausing',
    icon: 'refresh',
    bg: 'bg-nc-orange-400 dark:bg-nc-orange-500',
    text: 'text-nc-content-orange-dark',
    spin: true,
  },
  waiting: {
    label: 'labels.workflow.status.waiting',
    icon: 'ncClock',
    bg: 'bg-nc-orange-400 dark:bg-nc-orange-500',
    text: 'text-nc-content-orange-dark',
  },
  retrying: {
    label: 'labels.workflow.status.retryingAt',
    icon: 'ncRotateCcw',
    bg: 'bg-nc-orange-400 dark:bg-nc-orange-500',
    text: 'text-nc-content-orange-dark',
  },
  onHold: {
    label: 'labels.workflow.status.onHoldAppSuspended',
    tooltip: 'tooltip.workflowExecutionOnHold',
    icon: 'ncPause',
    bg: 'bg-nc-orange-400 dark:bg-nc-orange-500',
    text: 'text-nc-content-orange-dark',
  },
  appSuspended: {
    label: 'labels.workflow.status.stoppedAppSuspended',
    icon: 'ncX',
    bg: 'bg-nc-gray-400 dark:bg-nc-gray-500',
    text: 'text-nc-content-gray-subtle2',
  },
  workspaceSuspended: {
    label: 'labels.workflow.status.stoppedWorkspaceSuspended',
    icon: 'ncX',
    bg: 'bg-nc-gray-400 dark:bg-nc-gray-500',
    text: 'text-nc-content-gray-subtle2',
  },
  paused: {
    label: 'labels.workflow.status.paused',
    icon: 'ncPause',
    bg: 'bg-nc-orange-400 dark:bg-nc-orange-500',
    text: 'text-nc-content-orange-dark',
  },
  completed: {
    label: 'labels.workflow.status.completed',
    icon: 'ncCheck',
    bg: 'bg-nc-green-700 dark:bg-nc-green-200',
    text: 'text-nc-content-green-dark',
  },
  error: {
    label: 'labels.workflow.status.error',
    icon: 'ncX',
    bg: 'bg-nc-red-500 dark:bg-nc-red-500',
    text: 'text-nc-content-red-dark',
  },
  interrupted: {
    label: 'labels.workflow.status.interrupted',
    tooltip: 'tooltip.workflowExecutionInterrupted',
    icon: 'ncAlertCircle',
    bg: 'bg-nc-red-500 dark:bg-nc-red-500',
    text: 'text-nc-content-red-dark',
  },
  cancelled: {
    label: 'labels.workflow.status.cancelled',
    icon: 'ncX',
    bg: 'bg-nc-gray-400 dark:bg-nc-gray-500',
    text: 'text-nc-content-gray-subtle2',
  },
  skipped: {
    label: 'labels.workflow.status.skipped',
    icon: 'ncMinus',
    bg: 'bg-nc-gray-400 dark:bg-nc-gray-500',
    text: 'text-nc-content-gray-subtle2',
  },
  notRun: {
    label: 'labels.workflow.status.notRun',
    icon: 'ncMinus',
    bg: 'bg-nc-gray-400 dark:bg-nc-gray-500',
    text: 'text-nc-content-gray-subtle2',
  },
} satisfies Record<
  | WorkflowExecutionStatus
  | 'stopping'
  | 'pausing'
  | 'interrupted'
  | 'retrying'
  | 'onHold'
  | 'appSuspended'
  | 'workspaceSuspended',
  WorkflowExecutionStatusDisplay
>

function formatWorkflowResumeTime(value: number | string | Date) {
  const time = parseStoredTime(value)
  return time.isSame(dayjs(), 'day') ? time.format('h:mm A') : time.format('MMM D, h:mm A')
}

function formatWorkflowDuration(ms?: number | null) {
  if (ms === null || ms === undefined) return '-'
  const { t } = getI18n().global
  if (ms < 1000) return t('labels.workflow.duration.milliseconds', { n: Math.round(ms) })
  if (ms < 59_950) return t('labels.workflow.duration.seconds', { n: (ms / 1000).toFixed(1) })
  // Round to whole seconds first, so 119.7s reads "2m 0s" and not "1m 60s".
  const totalSeconds = Math.round(ms / 1000)
  if (totalSeconds < 3600) {
    return t('labels.workflow.duration.minutesSeconds', { m: Math.floor(totalSeconds / 60), s: totalSeconds % 60 })
  }
  const totalMinutes = Math.floor(totalSeconds / 60)
  if (totalMinutes < 24 * 60) {
    return t('labels.workflow.duration.hoursMinutes', { h: Math.floor(totalMinutes / 60), m: totalMinutes % 60 })
  }
  const totalHours = Math.floor(totalMinutes / 60)
  return t('labels.workflow.duration.daysHours', { d: Math.floor(totalHours / 24), h: totalHours % 24 })
}

type StatusExecution =
  | Pick<IWorkflowExecution, 'status' | 'control' | 'execution_data' | 'resume_at' | 'workflow_data'>
  | WorkflowRun

const isVersion2 = (execution: StatusExecution): execution is WorkflowRun => 'version' in execution && execution.version === 2

/** Attempt numbers for a run waiting to retry a step; `total` is absent when the policy is unknown. */
function getWorkflowPendingRetry(execution?: StatusExecution | null): { attempt: number; total?: number } | null {
  if (execution?.status !== 'waiting') return null
  const retry = isVersion2(execution)
    ? execution.pending_retry && { nodeId: execution.pending_retry.node_id, attempts: execution.pending_retry.attempts }
    : execution.execution_data?.pendingRetry && {
        nodeId: execution.execution_data.nextNodeId,
        attempts: execution.execution_data.pendingRetry.attempts,
      }
  if (!retry) return null

  const nodes: WorkflowGeneralNode[] | undefined = execution.workflow_data?.nodes
  const node = nodes?.find((n) => n.id === retry.nodeId)

  return {
    attempt: retry.attempts.length + 1,
    total: node ? (node.data?.retry?.retries ?? DEFAULT_STEP_RETRIES) + 1 : undefined,
  }
}

/** A live workflow whose latest (non-skipped) run failed. Paused and never-published
 *  workflows don't run, so an old failure doesn't flag them. */
const isWorkflowFailing = (workflow: Pick<WorkflowType, 'nodes' | 'enabled' | 'last_run'>) =>
  !!(workflow.nodes as unknown[] | undefined)?.length && !!workflow.enabled && workflow.last_run?.status === 'error'

const getWorkflowExecutionStatusDisplay = (execution?: StatusExecution | null): WorkflowExecutionStatusDisplay => {
  const status = execution?.status
  const run = execution && isVersion2(execution) ? execution : null
  const state = execution && !isVersion2(execution) ? execution.execution_data : undefined
  const errorCode = run ? run.error?.code : state?.errorCode
  // A version-2 step failure stays on its step; only a run-level reason shows here.
  const errorMessage = run ? (run.error?.step_id ? undefined : run.error?.message ?? undefined) : state?.errorMessage
  const skipReason = run ? run.skip_reason : state?.skipReason
  const skippedCount = run ? run.skipped_count : state?.skippedCount
  const hold = run ? run.hold : state?.hold

  if (status === 'running' && execution?.control === 'cancel') return WORKFLOW_EXECUTION_STATUS_DISPLAY.stopping
  if (status === 'running' && execution?.control === 'pause') return WORKFLOW_EXECUTION_STATUS_DISPLAY.pausing
  if (status === 'error' && errorCode === 'INTERRUPTED') {
    return WORKFLOW_EXECUTION_STATUS_DISPLAY.interrupted
  }
  // A run-level reason (invalid schedule, no steps to run, ...): no step carries it.
  if (status === 'error' && errorMessage) {
    return { ...WORKFLOW_EXECUTION_STATUS_DISPLAY.error, detail: errorMessage }
  }
  if (status === 'cancelled' && errorCode === 'APP_SUSPENDED') {
    return { ...WORKFLOW_EXECUTION_STATUS_DISPLAY.appSuspended, detail: errorMessage }
  }
  if (status === 'cancelled' && errorCode === 'WORKSPACE_SUSPENDED') {
    return { ...WORKFLOW_EXECUTION_STATUS_DISPLAY.workspaceSuspended, detail: errorMessage }
  }
  // Stopped by the trigger loop guard.
  if (status === 'skipped' && skipReason) {
    const { t } = getI18n().global
    return {
      ...WORKFLOW_EXECUTION_STATUS_DISPLAY.notRun,
      ...((skippedCount ?? 1) > 1
        ? { label: 'labels.workflow.status.notRunRecords', labelParams: { count: skippedCount! } }
        : {}),
      detail:
        skipReason === WorkflowSkipReason.SELF_TRIGGERED
          ? t('labels.workflow.skipReason.selfTriggered')
          : t('labels.workflow.skipReason.chainDepthExceeded', { limit: TRIGGER_MAX_CHAIN_DEPTH }),
    }
  }

  if (status === 'waiting') {
    if (hold) return { ...WORKFLOW_EXECUTION_STATUS_DISPLAY.onHold, detail: hold.reason }

    const resumeAt = execution?.resume_at ?? state?.resumeAt
    const retry = getWorkflowPendingRetry(execution)
    if (retry && resumeAt) {
      return {
        ...WORKFLOW_EXECUTION_STATUS_DISPLAY.retrying,
        label: retry.total ? 'labels.workflow.status.retryingAt' : 'labels.workflow.status.retryingAtAttempt',
        labelParams: { time: formatWorkflowResumeTime(resumeAt), n: retry.attempt, total: retry.total ?? '' },
      }
    }
    if (resumeAt) {
      return {
        ...WORKFLOW_EXECUTION_STATUS_DISPLAY.waiting,
        label: 'labels.workflow.status.scheduledFor',
        labelParams: { time: formatWorkflowResumeTime(resumeAt) },
      }
    }
  }

  return (status && WORKFLOW_EXECUTION_STATUS_DISPLAY[status]) || WORKFLOW_EXECUTION_STATUS_DISPLAY.queued
}

// Literal class strings: this file is on Tailwind's `@source` list.
const WORKFLOW_NODE_TINTS = {
  purple: 'bg-nc-purple-100 dark:bg-nc-purple-20 text-nc-content-purple-dark',
  orange: 'bg-nc-orange-100 dark:bg-nc-orange-20 text-nc-content-orange-dark',
  pink: 'bg-nc-pink-100 dark:bg-nc-pink-20 text-nc-content-pink-dark',
  blue: 'bg-nc-blue-100 dark:bg-nc-blue-20 text-nc-content-blue-dark',
  green: 'bg-nc-green-100 dark:bg-nc-green-20 text-nc-content-green-dark',
  neutral: 'bg-nc-bg-gray-light text-nc-content-gray-subtle',
}

type WorkflowNodeTint = keyof typeof WORKFLOW_NODE_TINTS

/** Icon tile colour by what a step does. Third-party steps carry brand logos, so they stay neutral. */
function getWorkflowNodeTint(node: Pick<WorkflowNodeDefinition, 'id' | 'category'>): WorkflowNodeTint {
  const id = node.id ?? ''
  if (node.category === WorkflowNodeCategory.TRIGGER) return 'purple'
  if (node.category === WorkflowNodeCategory.FLOW) return 'orange'
  if (id.startsWith('ai.') || id === 'nocodb.run_agent') return 'pink'
  if (id === 'nocodb.run_script' || id === 'core.action.http') return 'neutral'
  if (id.startsWith('nocodb.')) return 'blue'
  if (id.startsWith('core.action.send')) return 'green'
  return 'neutral'
}

function getWorkflowNodeIconClass(node: Pick<WorkflowNodeDefinition, 'id' | 'category'>) {
  return WORKFLOW_NODE_TINTS[getWorkflowNodeTint(node)]
}

/** Ids of the steps inside an Iterate body: a run keeps a result per item for them, not one. */
const getLoopBodyNodeIds = (nodes: WorkflowGeneralNode[], edges: WorkflowGeneralEdge[]) => {
  // AI-built graphs may carry only sourcePortId.
  const flowEdges = edges.map((edge) => ({ ...edge, sourceHandle: edge.sourceHandle ?? edge.sourcePortId }))
  return new Set(getWorkflowLoops(nodes, flowEdges).flatMap((loop) => [...loop.bodyNodeIds]))
}

const RUN_STEP_PLACEHOLDERS = new Set<string>([GeneralNodeID.TRIGGER, GeneralNodeID.PLUS, GeneralNodeID.NOTE])

/**
 * Why an input of a "When another workflow completes" trigger can't read the
 * other workflow: each `$('Step')` it names that is gone, or inside a loop.
 */
const getRunStepReferenceIssues = (
  value: string,
  nodes: WorkflowGeneralNode[],
  edges: WorkflowGeneralEdge[],
): Array<{ step: string; reason: 'missing' | 'inLoop' }> => {
  const loopBody = getLoopBodyNodeIds(nodes, edges)
  // `$('…')` reads a step by its title only, as the run does. Titles aren't
  // unique: a title is in a loop only if no step outside one has it.
  const titled = nodes.filter((node) => !RUN_STEP_PLACEHOLDERS.has(node.type) && node.data?.title)
  const titles = new Set(titled.map((node) => node.data!.title as string))
  const outsideLoop = new Set(titled.filter((node) => !loopBody.has(node.id)).map((node) => node.data!.title as string))
  // Read the title the way the expression parser does: `$('Bob\'s step')` names "Bob's step".
  const steps = new Set(
    [...value.matchAll(/\$\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1\s*\)/g)].map((match) => match[2]!.replace(/\\(.)/g, '$1')),
  )
  return [...steps].flatMap((step) => {
    if (!titles.has(step)) return [{ step, reason: 'missing' as const }]
    return outsideLoop.has(step) ? [] : [{ step, reason: 'inLoop' as const }]
  })
}

/**
 * Picker groups for another workflow's steps, as one of its runs keeps them.
 * A step inside an Iterate body has a result per item, not one, so it is left
 * out; an Iterate step offers only what it has once done.
 */
const getRunStepVariableGroups = (
  nodes: WorkflowGeneralNode[],
  edges: WorkflowGeneralEdge[],
  getNodeMeta: (type: string) => UIWorkflowNodeDefinition | null,
  expandVariable: (v: VariableDefinition) => VariableDefinition = (v) => v,
) => {
  const loopBody = getLoopBodyNodeIds(nodes, edges)

  return nodes
    .filter((node) => !RUN_STEP_PLACEHOLDERS.has(node.type) && !loopBody.has(node.id))
    .flatMap((node) => {
      const outputVariables: VariableDefinition[] = node.data?.testResult?.outputVariables ?? []
      const variables =
        node.type === 'core.flow.iterate' ? outputVariables.filter((v) => v.extra?.port !== 'body') : outputVariables
      // An untitled step can't be read: `$('…')` finds steps by title.
      const title = node.data?.title
      if (!variables.length || !title) return []

      const meta = getNodeMeta(node.type)
      const prefix = `$('${title.replace(/[\\']/g, '\\$&')}')`
      return [
        {
          nodeId: node.id,
          nodeTitle: title,
          stepTitle: title,
          nodeIcon: meta?.icon,
          category: meta?.category ?? WorkflowNodeCategory.ACTION,
          isEnclosingLoop: false,
          variables: variables.map((v) => ({
            ...prefixVariableKeysRecursive(expandVariable(v), prefix),
            extra: { ...v.extra, sourceNodeId: node.id, sourceNodeTitle: title, nodeIcon: meta?.icon },
          })),
        },
      ]
    })
}

export {
  getRunStepReferenceIssues,
  getRunStepVariableGroups,
  getWorkflowLoops,
  getWorkflowNodeIconClass,
  getWorkflowNodeTint,
  isWorkflowFailing,
  getWorkflowExecutionStatusDisplay,
  formatWorkflowResumeTime,
  formatWorkflowDuration,
  filterNodesByPermission,
  getSourceNodesAndEdges,
  generateUniqueNodeId,
  generateTriggerId,
  transformNode,
  findAllParentNodes,
  findBlockingParentNodes,
  getStepTestIssue,
  isRequiredFieldEmpty,
  isStepTableMissing,
  getNodePickerPlacement,
  NODE_PICKER_MAX_HEIGHT,
  prefixVariableKeysRecursive,
  generateUniqueNodeTitle,
  findAllChildNodes,
  findIterateNodePortForPath,
  updateVariableReferences,
  updateVariableReferencesInObject,
  withRepairedNodeTitles,
}

export type { NodePickerPlacement, UIWorkflowNodeDefinition, WorkflowLoop, WorkflowNodeTint }
