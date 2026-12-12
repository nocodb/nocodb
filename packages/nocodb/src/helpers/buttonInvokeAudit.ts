import { Logger } from '@nestjs/common';
import {
  AuditV1OperationTypes,
  ButtonActionsType,
  NcErrorType,
} from 'nocodb-sdk';
import type { DataButtonInvokePayload } from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import type { ButtonColumn, Model } from '~/models';
import { NcBaseErrorv2 } from '~/helpers/catchError';
import { Audit } from '~/models';
import { generateAuditV1Payload } from '~/utils';

const logger = new Logger('ButtonInvokeAudit');

// A code, not the message: every viewer of the record sees the audit, and a
// message can carry downstream detail (e.g. a webhook target's host).
export function invokeErrorCode(error: unknown): string {
  return error instanceof NcBaseErrorv2 && error.error
    ? error.error
    : NcErrorType.ERR_UNKNOWN;
}

/** Records one Button field click on a record's audit. Never throws. */
export async function insertButtonInvokeAudit(
  context: NcContext,
  {
    model,
    button,
    rowId,
    req,
    page,
    executionId,
    failed,
    error,
  }: {
    model: Model;
    button: ButtonColumn;
    rowId: string;
    req: NcRequest;
    page?: { id: string; title?: string | null };
    executionId?: string;
    failed: boolean;
    error?: unknown;
  },
) {
  if (req?.skipAudit) return;

  try {
    const column = (await model.getColumns()).find(
      (c) => c.id === button.fk_column_id,
    );

    await Audit.insert(
      await generateAuditV1Payload<DataButtonInvokePayload>(
        AuditV1OperationTypes.DATA_BUTTON_INVOKE,
        {
          details: {
            table_title: model.title,
            button_id: button.fk_column_id,
            button_title: column?.title ?? button.label,
            button_type: button.type,
            ...(button.type === ButtonActionsType.Webhook &&
            button.fk_webhook_id
              ? { hook_id: button.fk_webhook_id }
              : {}),
            ...(button.type === ButtonActionsType.Workflow &&
            button.fk_workflow_id
              ? { workflow_id: button.fk_workflow_id }
              : {}),
            ...(button.type === ButtonActionsType.Script && button.fk_script_id
              ? { script_id: button.fk_script_id }
              : {}),
            ...(executionId ? { execution_id: executionId } : {}),
            ...(page?.id ? { page_id: page.id } : {}),
            ...(failed ? { error: invokeErrorCode(error) } : {}),
          },
          context: {
            ...context,
            source_id: model.source_id,
            fk_model_id: model.id,
            row_id: rowId,
          },
          req,
        },
      ),
      undefined,
      // The UI reads the click straight back after the response; outside
      // tests insert() wouldn't wait for the row.
      { forceAwait: true },
    );
  } catch (e) {
    logger.error(e?.message, e?.stack);
  }
}
