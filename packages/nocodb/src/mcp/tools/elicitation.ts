import {
  CLIENT_CAPABILITIES_META_KEY,
  inputRequired,
  inputResponse,
} from '@modelcontextprotocol/server';
import type {
  ElicitRequestFormParams,
  InputRequiredResult,
  ServerContext,
} from '@modelcontextprotocol/server';

/**
 * Confirmation before destructive tools, through the multi-round-trip
 * `input_required` result. The server keeps no state between the two rounds:
 * the client re-sends the same tool call with the answer under `key`, and the
 * tool re-derives everything else from its arguments.
 *
 * Only a client that declares form elicitation on this request gets asked.
 * Every other client gets `{ ok: true }` and the tool runs as before.
 */

/** Deleting more rows than this in one call asks first. */
export const DELETE_RECORDS_CONFIRM_ABOVE = 10;

export type ConfirmStop = 'declined' | 'cancelled' | 'mismatch';

// `never` members let call sites narrow without strictNullChecks, which
// does not narrow on the `ok` literal.
export type ConfirmOutcome =
  | { ok: true; pause?: never; reason?: never }
  | { ok: false; pause: InputRequiredResult; reason?: never }
  | { ok: false; pause?: never; reason: ConfirmStop };

type FormSchema = ElicitRequestFormParams['requestedSchema'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * True when this request's client declares form elicitation. The capabilities
 * ride the per-request `_meta` envelope of protocol revision 2026-07-28, so a
 * 2025-11-25 request has none and reads as not-capable.
 */
export function clientCanElicit(extra: ServerContext | undefined): boolean {
  const envelope: unknown = extra?.mcpReq?.envelope;
  if (!isRecord(envelope)) return false;

  const caps: unknown = envelope[CLIENT_CAPABILITIES_META_KEY];
  if (!isRecord(caps)) return false;

  const elicitation: unknown = caps.elicitation;
  if (!isRecord(elicitation)) return false;

  // `{}` means form mode; a client that lists only `url` cannot show our form.
  return !('url' in elicitation) || 'form' in elicitation;
}

/**
 * Asks the user before a destructive write. `verify` sees the accepted
 * content, which the client sent and is untrusted, so check its types.
 */
export async function confirmWithUser(
  extra: ServerContext | undefined,
  spec: {
    key: string;
    message: string;
    requestedSchema: FormSchema;
    verify: (content: Record<string, unknown>) => boolean;
  },
): Promise<ConfirmOutcome> {
  if (!extra || !clientCanElicit(extra)) return { ok: true };

  const answer = inputResponse(extra.mcpReq.inputResponses, spec.key);

  if (answer.kind !== 'elicit') {
    return {
      ok: false,
      pause: inputRequired({
        inputRequests: {
          [spec.key]: inputRequired.elicit({
            message: spec.message,
            requestedSchema: spec.requestedSchema,
          }),
        },
      }),
    };
  }

  if (answer.action === 'decline') return { ok: false, reason: 'declined' };
  if (answer.action === 'cancel') return { ok: false, reason: 'cancelled' };
  if (spec.verify(answer.content ?? {})) return { ok: true };
  return { ok: false, reason: 'mismatch' };
}

/** A yes/no question. Anything but an accepted `confirm: true` is a no. */
export function yesNo(key: string, message: string) {
  return {
    key,
    message,
    requestedSchema: {
      type: 'object' as const,
      properties: {
        confirm: {
          type: 'boolean' as const,
          title: 'Confirm',
          description: 'Tick to go ahead.',
        },
      },
      required: ['confirm'],
    },
    verify: (content: Record<string, unknown>) => content.confirm === true,
  };
}

/** A question answered by typing `expected` exactly. */
export function typeToConfirm(key: string, message: string, expected: string) {
  return {
    key,
    message,
    requestedSchema: {
      type: 'object' as const,
      properties: {
        name: {
          type: 'string' as const,
          title: 'Type to confirm',
          description: `Type exactly: ${expected}`,
        },
      },
      required: ['name'],
    },
    verify: (content: Record<string, unknown>) => content.name === expected,
  };
}

const WHY: Record<ConfirmStop, string> = {
  declined: 'the user declined',
  cancelled: 'the user cancelled',
  mismatch:
    'the confirmation did not match (a different name was typed, or the answer was not yes)',
};

/** The non-error sentence a tool returns when nothing was done. */
export function notDoneMessage(action: string, reason: ConfirmStop) {
  return `Nothing was ${action}: ${WHY[reason]}.`;
}
