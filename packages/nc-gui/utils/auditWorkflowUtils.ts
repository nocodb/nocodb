import type {
  AuditButtonProvenance,
  AuditMcpProvenance,
  AuditType,
  AuditWorkflowProvenance,
  DataButtonInvokePayload,
  WorkflowType,
} from 'nocodb-sdk'

function auditDetails(audit: Pick<AuditType, 'details'> | null | undefined): Record<string, unknown> | undefined {
  try {
    const details = typeof audit?.details === 'string' ? JSON.parse(audit.details) : audit?.details
    return details && typeof details === 'object' ? details : undefined
  } catch {
    return undefined
  }
}

/**
 * The workflow run that wrote this audit row, if one did. Only ids are stored; the
 * title comes from the workflows the viewer has loaded, so viewers who can't list
 * workflows see none.
 */
export const auditWorkflow = (
  audit: Pick<AuditType, 'details'> | null | undefined,
  workflows?: Map<string, WorkflowType[]>,
): { id: string; executionId?: string; title?: string } | undefined => {
  const workflow = auditDetails(audit)?.workflow as Partial<AuditWorkflowProvenance> | undefined
  if (typeof workflow?.id !== 'string' || !workflow.id) return undefined

  const executionId = typeof workflow.execution_id === 'string' && workflow.execution_id ? workflow.execution_id : undefined

  for (const list of workflows?.values() ?? []) {
    const title = list.find((wf) => wf.id === workflow.id)?.title
    if (title) return { id: workflow.id, executionId, title }
  }
  return { id: workflow.id, executionId }
}

/** The button whose Script or AI run wrote this audit row, if one did. The title is the viewer's to resolve from the table's fields. */
export const auditButton = (
  audit: Pick<AuditType, 'details'> | null | undefined,
): { id: string; scriptId?: string; executionId?: string } | undefined => {
  const button = auditDetails(audit)?.button as Partial<AuditButtonProvenance> | undefined
  if (typeof button?.id !== 'string' || !button.id) return undefined

  return {
    id: button.id,
    scriptId: typeof button.script_id === 'string' && button.script_id ? button.script_id : undefined,
    executionId: typeof button.execution_id === 'string' && button.execution_id ? button.execution_id : undefined,
  }
}

/** The MCP connection that wrote this audit row, if one did. */
export const auditMcp = (audit: Pick<AuditType, 'details'> | null | undefined): AuditMcpProvenance | undefined => {
  const mcp = auditDetails(audit)?.mcp
  return mcp && typeof mcp === 'object' ? (mcp as AuditMcpProvenance) : undefined
}

/** Edits made through a different agent, workflow run, button run or MCP client never share a group with each other or with direct ones. */
export const auditOriginKey = (audit: Pick<AuditType, 'details'> | null | undefined): string => {
  const details = auditDetails(audit) as
    | {
        agent?: { id?: unknown }
        workflow?: { id?: unknown; execution_id?: unknown }
        button?: { id?: unknown; execution_id?: unknown }
      }
    | undefined
  const mcp = auditMcp(audit)
  return `${details?.agent?.id ?? ''}|${details?.workflow?.execution_id ?? details?.workflow?.id ?? ''}|${
    details?.button?.execution_id ?? details?.button?.id ?? ''
  }|${mcp ? mcp.oauth_client_id ?? mcp.mcp_token_id ?? mcp.api_token_id ?? mcp.client ?? 'mcp' : ''}`
}

/** The button click a DATA_BUTTON_INVOKE row records. */
export const auditButtonInvoke = (
  // `AuditType.op_type` still lists the v0 types only.
  audit: (Pick<AuditType, 'details'> & { op_type?: string }) | null | undefined,
): Partial<DataButtonInvokePayload> | undefined => {
  if (audit?.op_type !== 'DATA_BUTTON_INVOKE') return undefined
  return (auditDetails(audit) as Partial<DataButtonInvokePayload> | undefined) ?? {}
}
