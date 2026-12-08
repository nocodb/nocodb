import type { Edge, Node } from '@vue-flow/core'
import dayjs from 'dayjs'
import type {
  IWorkflowExecution,
  VariableDefinition,
  WorkflowExecutionStatus,
  WorkflowGeneralEdge,
  WorkflowGeneralNode,
  WorkflowNodeDefinition,
  WorkflowType,
} from 'nocodb-sdk'
import {
  GeneralNodeID,
  INIT_WORKFLOW_NODES,
  TRIGGER_MAX_CHAIN_DEPTH,
  TriggerTestMode,
  WorkflowNodeCategory,
  WorkflowSkipReason,
} from 'nocodb-sdk'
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
  const inputPorts = backendNode.ports.filter((p: any) => p.direction === 'input')
  const outputPorts = backendNode.ports.filter((p: any) => p.direction === 'output')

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

type StepTestStatus = 'notTested' | 'outOfDate' | 'success' | 'error'

type StepTestControl = 'sample' | 'webhook' | 'triggerEvent'

/**
 * The status badge of a step's Test section. A result from this session wins over the saved one:
 * a request that fails before the server answers leaves nothing saved.
 */
const getStepTestStatus = (testResult: any, localResult?: 'success' | 'error' | null): StepTestStatus => {
  if (localResult) return localResult
  const issue = getStepTestIssue(testResult)
  if (issue === 'notTested' || issue === 'outOfDate') return issue
  // Only a pass reads as one; like findBlockingParentNodes, anything else still needs attention.
  return testResult.status === 'success' ? 'success' : 'error'
}

const getStepTestStatusLabel = (status: StepTestStatus, testMode?: TriggerTestMode): string => {
  if (status === 'success') {
    if (testMode === TriggerTestMode.TRIGGER_EVENT) return 'labels.workflow.test.eventReceived'
    if (testMode === TriggerTestMode.LISTEN_WEBHOOK) return 'labels.workflow.test.webhookReceived'
    return 'labels.testSuccessful'
  }
  if (status === 'error') return 'labels.workflow.overview.testFailed'
  return `labels.workflow.overview.${status}`
}

/**
 * The test mode a test button asks for. The saved result keeps it, so the badge can name what came in.
 */
const getStepTestModeForControl = (control: StepTestControl): TriggerTestMode | undefined => {
  if (control === 'webhook') return TriggerTestMode.LISTEN_WEBHOOK
  if (control === 'triggerEvent') return TriggerTestMode.TRIGGER_EVENT
  return undefined
}

/**
 * The time and error shown beside the badge. A request can fail without replacing the saved result:
 * that result's time is not this test's, and its error under Results is not this failure.
 * `startTimeBeforeTest` is the saved result's startTime when this session's request began.
 */
const getStepTestResultDetails = ({
  testResult,
  localResult,
  localErrorMessage,
  startTimeBeforeTest,
}: {
  testResult: any
  localResult?: 'success' | 'error' | null
  localErrorMessage?: string | null
  startTimeBeforeTest?: number | string | null
}): { testedAt: number | string | null; localError: string | null } => {
  const status = getStepTestStatus(testResult, localResult)
  const savedIsThisTest =
    !localResult ||
    ((testResult?.startTime ?? null) !== (startTimeBeforeTest ?? null) && status === getStepTestStatus(testResult))
  const testedAt = status !== 'notTested' && savedIsThisTest ? testResult?.endTime || testResult?.startTime || null : null
  // Results already shows the saved error.
  const localError = status === 'error' && localErrorMessage && testResult?.error !== localErrorMessage ? localErrorMessage : null
  return { testedAt, localError }
}

/**
 * A test button's label, as an i18n key. It always names the action; the badge carries the outcome.
 * "Test again" only on the button that produced the last result.
 */
const getStepTestActionLabel = ({
  control,
  status,
  testMode,
  pending = false,
  isTriggerNode = false,
  isRecordTrigger = false,
}: {
  control: StepTestControl
  status: StepTestStatus
  testMode?: TriggerTestMode
  pending?: boolean
  isTriggerNode?: boolean
  isRecordTrigger?: boolean
}): string => {
  if (control === 'webhook') return pending ? 'labels.workflow.test.listening' : 'labels.workflow.test.listenForWebhook'
  if (control === 'triggerEvent') return pending ? 'labels.workflow.test.listening' : 'labels.workflow.test.listenForEvent'
  if (pending) return 'labels.workflow.validating'
  const testedHere =
    status !== 'notTested' && testMode !== TriggerTestMode.TRIGGER_EVENT && testMode !== TriggerTestMode.LISTEN_WEBHOOK
  if (testedHere) return 'labels.workflow.test.testAgain'
  if (isRecordTrigger) return 'labels.workflow.test.useSuggestedRecord'
  if (isTriggerNode) return 'labels.workflow.test.testTrigger'
  return 'labels.workflow.validateStep'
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
  const time = dayjs(value)
  return time.isSame(dayjs(), 'day') ? time.format('h:mm A') : time.format('MMM D, h:mm A')
}

function formatWorkflowDuration(ms?: number | null) {
  if (ms === null || ms === undefined) return '-'
  const { t } = getI18n().global
  if (ms < 1000) return t('labels.workflow.duration.milliseconds', { n: Math.round(ms) })
  if (ms < 59_950) return t('labels.workflow.duration.seconds', { n: (ms / 1000).toFixed(1) })
  // Round to whole seconds first, so 119.7s reads "2m 0s" and not "1m 60s".
  const totalSeconds = Math.round(ms / 1000)
  return t('labels.workflow.duration.minutesSeconds', { m: Math.floor(totalSeconds / 60), s: totalSeconds % 60 })
}

/** Attempt numbers for a run waiting to retry a step; `total` is absent when the policy is unknown. */
function getWorkflowPendingRetry(
  execution?: Pick<IWorkflowExecution, 'status' | 'execution_data' | 'workflow_data'> | null,
): { attempt: number; total?: number } | null {
  const state = execution?.execution_data
  if (execution?.status !== 'waiting' || !state?.pendingRetry) return null

  const nodes: WorkflowGeneralNode[] | undefined = execution.workflow_data?.nodes
  const node = nodes?.find((n) => n.id === state.nextNodeId)

  return {
    attempt: state.pendingRetry.attempts.length + 1,
    total: node ? (node.data?.retry?.retries ?? DEFAULT_STEP_RETRIES) + 1 : undefined,
  }
}

/** A live workflow whose latest (non-skipped) run failed. Paused and never-published
 *  workflows don't run, so an old failure doesn't flag them. */
const isWorkflowFailing = (workflow: Pick<WorkflowType, 'nodes' | 'enabled' | 'last_run'>) =>
  !!(workflow.nodes as unknown[] | undefined)?.length && !!workflow.enabled && workflow.last_run?.status === 'error'

const getWorkflowExecutionStatusDisplay = (
  execution?: Pick<IWorkflowExecution, 'status' | 'control' | 'execution_data' | 'resume_at' | 'workflow_data'> | null,
): WorkflowExecutionStatusDisplay => {
  const status = execution?.status
  const state = execution?.execution_data

  if (status === 'running' && execution?.control === 'cancel') return WORKFLOW_EXECUTION_STATUS_DISPLAY.stopping
  if (status === 'running' && execution?.control === 'pause') return WORKFLOW_EXECUTION_STATUS_DISPLAY.pausing
  if (status === 'error' && state?.errorCode === 'INTERRUPTED') {
    return WORKFLOW_EXECUTION_STATUS_DISPLAY.interrupted
  }
  // A run-level reason (invalid schedule, no steps to run, ...): no step carries it.
  if (status === 'error' && state?.errorMessage) {
    return { ...WORKFLOW_EXECUTION_STATUS_DISPLAY.error, detail: state.errorMessage }
  }
  if (status === 'cancelled' && state?.errorCode === 'APP_SUSPENDED') {
    return { ...WORKFLOW_EXECUTION_STATUS_DISPLAY.appSuspended, detail: state.errorMessage }
  }
  if (status === 'cancelled' && state?.errorCode === 'WORKSPACE_SUSPENDED') {
    return { ...WORKFLOW_EXECUTION_STATUS_DISPLAY.workspaceSuspended, detail: state.errorMessage }
  }
  // Stopped by the trigger loop guard.
  if (status === 'skipped' && state?.skipReason) {
    const { t } = getI18n().global
    return {
      ...WORKFLOW_EXECUTION_STATUS_DISPLAY.notRun,
      ...((state.skippedCount ?? 1) > 1
        ? { label: 'labels.workflow.status.notRunRecords', labelParams: { count: state.skippedCount! } }
        : {}),
      detail:
        state.skipReason === WorkflowSkipReason.SELF_TRIGGERED
          ? t('labels.workflow.skipReason.selfTriggered')
          : t('labels.workflow.skipReason.chainDepthExceeded', { limit: TRIGGER_MAX_CHAIN_DEPTH }),
    }
  }

  if (status === 'waiting') {
    if (state?.hold) return { ...WORKFLOW_EXECUTION_STATUS_DISPLAY.onHold, detail: state.hold.reason }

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

// Literal class strings: this file is on UnoCSS's scan list.
const WORKFLOW_NODE_TINTS = {
  purple: 'bg-nc-purple-100 dark:bg-nc-purple-20 text-nc-content-purple-dark',
  orange: 'bg-nc-orange-100 dark:bg-nc-orange-20 text-nc-content-orange-dark',
  pink: 'bg-nc-pink-100 dark:bg-nc-pink-20 text-nc-content-pink-dark',
  blue: 'bg-nc-blue-100 dark:bg-nc-blue-20 text-nc-content-blue-dark',
  green: 'bg-nc-green-100 dark:bg-nc-green-20 text-nc-content-green-dark',
  neutral: 'bg-nc-bg-gray-light text-nc-content-gray-subtle',
}

/** Icon tile colour by what a step does. Third-party steps carry brand logos, so they stay neutral. */
function getWorkflowNodeIconClass(node: Pick<WorkflowNodeDefinition, 'id' | 'category'>) {
  const id = node.id ?? ''
  if (node.category === WorkflowNodeCategory.TRIGGER) return WORKFLOW_NODE_TINTS.purple
  if (node.category === WorkflowNodeCategory.FLOW) return WORKFLOW_NODE_TINTS.orange
  if (id.startsWith('ai.') || id === 'nocodb.run_agent') return WORKFLOW_NODE_TINTS.pink
  if (id === 'nocodb.run_script' || id === 'core.action.http') return WORKFLOW_NODE_TINTS.neutral
  if (id.startsWith('nocodb.')) return WORKFLOW_NODE_TINTS.blue
  if (id.startsWith('core.action.send')) return WORKFLOW_NODE_TINTS.green
  return WORKFLOW_NODE_TINTS.neutral
}

interface WorkflowLoop {
  loopNodeId: string
  bodyNodeIds: Set<string>
  exitNodeId?: string
  exitEdgeId?: string
}

/** Each iterate node with the steps inside its loop and the step it continues to when done. */
function getWorkflowLoops(nodes: Pick<Node, 'id' | 'type'>[], edges: Pick<Edge, 'id' | 'source' | 'target' | 'sourceHandle'>[]) {
  const outgoing = new Map<string, string[]>()
  for (const edge of edges) {
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target])
  }

  const loops: WorkflowLoop[] = []
  for (const node of nodes) {
    if (node.type !== 'core.flow.iterate') continue
    const bodyEdge = edges.find((e) => e.source === node.id && e.sourceHandle === 'body')
    if (!bodyEdge) continue
    const exitEdge = edges.find((e) => e.source === node.id && e.sourceHandle === 'output')

    const bodyNodeIds = new Set<string>()
    const queue = [bodyEdge.target]
    while (queue.length) {
      const id = queue.shift()!
      if (bodyNodeIds.has(id) || id === node.id) continue
      bodyNodeIds.add(id)
      queue.push(...(outgoing.get(id) ?? []))
    }

    loops.push({ loopNodeId: node.id, bodyNodeIds, exitNodeId: exitEdge?.target, exitEdgeId: exitEdge?.id })
  }
  return loops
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
  getStepTestStatus,
  getStepTestStatusLabel,
  getStepTestActionLabel,
  getStepTestModeForControl,
  getStepTestResultDetails,
  prefixVariableKeysRecursive,
  generateUniqueNodeTitle,
  findAllChildNodes,
  findIterateNodePortForPath,
  updateVariableReferences,
  updateVariableReferencesInObject,
  withRepairedNodeTitles,
}

export type { StepTestControl, StepTestStatus, UIWorkflowNodeDefinition, WorkflowLoop }
