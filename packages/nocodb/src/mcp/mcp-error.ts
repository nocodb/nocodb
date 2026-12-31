import { HttpException } from '@nestjs/common';
import { NcApiVersion } from 'nocodb-sdk';
import { mapExceptionToResponse } from '~/filters/global-exception/exception-mapper';

// A type alias, not an interface: it must fit the SDK's indexed CallToolResult.
export type McpErrorResult = {
  content: { type: 'text'; text: string }[];
  isError: true;
  structuredContent?: Record<string, unknown>;
};

// Kept off the result object so it never goes over the wire.
const errorStatus = new WeakMap<object, number>();

/** The HTTP status a serialized error maps to; unset for hand-built results. */
export function mcpErrorStatus(result: object): number | undefined {
  return errorStatus.get(result);
}

/** One plain `Error: <message>` line, because the consumer is a model. */
export function mcpErrorResult(text: string, status?: number): McpErrorResult {
  const result: McpErrorResult = {
    content: [{ type: 'text', text: `Error: ${text}` }],
    isError: true,
  };
  if (status !== undefined) errorStatus.set(result, status);
  return result;
}

function messageOf(body: Record<string, unknown> | undefined): string {
  return (
    (typeof body?.message === 'string' && body.message) ||
    (typeof body?.msg === 'string' && body.msg) ||
    'The operation failed'
  );
}

/** A conflict's current records, so an agent can decide without re-reading. */
function conflictRecordsOf(body: Record<string, any> | undefined): string {
  const records = body?.details?.records;
  return Array.isArray(records) && records.length
    ? `\nCurrent records: ${JSON.stringify(records)}`
    : '';
}

/** A refused draft write's handles: where it stands now and what to do next. */
function draftDetailsOf(body: Record<string, any> | undefined): string {
  const details = body?.details;
  if (!details || typeof details !== 'object') return '';
  const out: Record<string, unknown> = {};
  for (const key of ['current_revision', 'reason', 'step', 'index']) {
    if (details[key] !== undefined && details[key] !== null) {
      out[key] = details[key];
    }
  }
  const draft = details.draft;
  if (draft?.revision !== undefined) out.current_revision ??= draft.revision;
  if (draft?.state?.next) out.next = draft.state.next;
  return Object.keys(out).length ? `\nDetails: ${JSON.stringify(out)}` : '';
}

/** V3 is the message-rich variant — validation issues arrive folded in. */
export function mcpErrorMessage(e: unknown): string {
  return messageOf(mapExceptionToResponse(e, NcApiVersion.V3).body);
}

/** A thrown error as an MCP tool result, never a raw `error.message`. */
export function serializeMcpError(e: unknown): McpErrorResult {
  const mapped = mapExceptionToResponse(e, NcApiVersion.V3);
  return mcpErrorResult(
    messageOf(mapped.body) +
      conflictRecordsOf(mapped.body) +
      draftDetailsOf(mapped.body),
    mapped.status,
  );
}

/**
 * One entry's error as the whole call's: same status, message naming the
 * entry by its index. `rolledBack` is false where the call had no transaction.
 */
export function entryFailedError(
  index: number,
  id: string | number,
  e: unknown,
  rolledBack: boolean,
): HttpException {
  const { status, body } = mapExceptionToResponse(e, NcApiVersion.V3);
  const { msg: _msg, ...rest } = body ?? {};
  const message = messageOf(body).replace(/\.?$/, '.');
  const outcome = rolledBack
    ? 'Nothing in this call was saved.'
    : 'Entries before it were saved; it and later entries were not.';
  return new HttpException(
    {
      ...rest,
      message: `Entry ${index} (record ${id}) failed: ${message} ${outcome}`,
    },
    status,
  );
}
