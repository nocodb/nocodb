import { Injectable, Logger } from '@nestjs/common';
import {
  AuditV1OperationTypes,
  ButtonActionsType,
  isLinksOrLTAR,
  NcErrorType,
  UITypes,
  validateRowFilters,
} from 'nocodb-sdk';
import type { DataButtonInvokePayload } from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import type { ButtonColumn, LinkToAnotherRecordColumn } from '~/models';
import { NcBaseErrorv2, NcError } from '~/helpers/catchError';
import { Audit, Column, Model, Source } from '~/models';
import { generateAuditV1Payload } from '~/utils';
import { DatasService } from '~/services/datas.service';
import { HooksService } from '~/services/hooks.service';

/** A dispatched action: the API response, and the run it started, if any. */
export interface ButtonDispatchOutcome {
  response: unknown;
  executionId?: string;
}

/**
 * Runs a Button field click. The action is resolved from the column's own
 * config — the client only names the column and the row.
 */
@Injectable()
export class ButtonsService {
  protected readonly logger = new Logger(ButtonsService.name);

  constructor(
    protected readonly dataService: DatasService,
    protected readonly hooksService: HooksService,
  ) {}

  async buttonRun(
    context: NcContext,
    param: { columnId: string; rowId: string; req: NcRequest },
  ) {
    if (!param.columnId) {
      NcError.get(context).requiredFieldMissing('columnId');
    }
    if (!param.rowId) {
      NcError.get(context).requiredFieldMissing('rowId');
    }

    const column = await Column.get(context, { colId: param.columnId });
    if (!column || column.uidt !== UITypes.Button) {
      NcError.get(context).fieldNotFound(param.columnId);
    }

    const button = await column.getColOptions<ButtonColumn>();
    const model = await Model.get(context, column.fk_model_id);
    if (!model) NcError.get(context).tableNotFound(column.fk_model_id);

    return await this.runOnRow(context, {
      model,
      button,
      rowId: param.rowId,
      req: param.req,
    });
  }

  /** Runs a resolved button on a row, honouring its visibility condition. */
  async runOnRow(
    context: NcContext,
    {
      model,
      button,
      rowId,
      req,
      page,
    }: {
      model: Model;
      button: ButtonColumn;
      rowId: string;
      req: NcRequest;
      /** Interface page the click came from — handed to a workflow trigger. */
      page?: { id: string; title?: string | null };
    },
  ) {
    const row = await this.dataService.dataRead(context, {
      baseName: model.base_id,
      tableName: model.id,
      rowId,
      query: {},
    });
    if (!row) NcError.get(context).recordNotFound(rowId);

    // Before the audit: a disabled button can't be clicked in the UI, so a
    // request for one leaves no row in the record's history.
    if (!(await this.isButtonEnabledForRow(context, model, button, row, req))) {
      NcError.get(context).badRequest(
        'This button is disabled for this record',
      );
    }

    // Also before the audit: a refused caller never reached the action.
    this.assertCanDispatch(context, button, req);

    const outcome = await this.withInvokeAudit(
      context,
      { model, button, rowId, req, page },
      () =>
        this.dispatch(context, {
          model,
          button,
          row,
          rowId,
          req,
          page,
        }),
    );
    return outcome.response;
  }

  /** Whether the caller may run this button's action at all; CE has no token scopes. */
  protected assertCanDispatch(
    _context: NcContext,
    _button: ButtonColumn,
    _req: NcRequest,
  ) {}

  /**
   * Runs a button action and records the click on the record's audit, whether
   * the action succeeds or fails.
   */
  protected async withInvokeAudit(
    context: NcContext,
    {
      model,
      button,
      rowId,
      req,
      page,
    }: {
      model: Model;
      button: ButtonColumn;
      rowId: string;
      req: NcRequest;
      page?: { id: string; title?: string | null };
    },
    run: () => Promise<ButtonDispatchOutcome>,
  ): Promise<ButtonDispatchOutcome> {
    let outcome: ButtonDispatchOutcome | undefined;
    let failed = false;
    let error: unknown;
    try {
      outcome = await run();
      return outcome;
    } catch (e) {
      failed = true;
      error = e;
      throw e;
    } finally {
      await this.insertInvokeAudit(context, {
        model,
        button,
        rowId,
        req,
        page,
        executionId: outcome?.executionId,
        failed,
        error,
      });
    }
  }

  protected async insertInvokeAudit(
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
              ...(executionId ? { execution_id: executionId } : {}),
              ...(page?.id ? { page_id: page.id } : {}),
              ...(failed ? { error: this.invokeErrorCode(error) } : {}),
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
      this.logger.error(e?.message, e?.stack);
    }
  }

  // A code, not the message: every viewer of the record sees the audit, and a
  // message can carry downstream detail (e.g. a webhook target's host).
  protected invokeErrorCode(error: unknown): string {
    return error instanceof NcBaseErrorv2 && error.error
      ? error.error
      : NcErrorType.ERR_UNKNOWN;
  }

  protected async dispatch(
    context: NcContext,
    param: {
      model: Model;
      button: ButtonColumn;
      row: Record<string, any>;
      rowId: string;
      req: NcRequest;
      page?: { id: string; title?: string | null };
    },
  ): Promise<ButtonDispatchOutcome> {
    switch (param.button.type) {
      case ButtonActionsType.Webhook:
        if (!param.button.fk_webhook_id) {
          NcError.get(context).hookNotFound(param.button.fk_webhook_id);
        }
        return {
          response: await this.hooksService.hookTrigger(context, {
            hookId: param.button.fk_webhook_id,
            rowId: param.rowId,
            req: param.req,
          }),
        };
      default:
        NcError.get(context).badRequest(
          `Button type '${param.button.type}' cannot be run here`,
        );
    }
  }

  /** Evaluates the visibility condition the grid uses to disable the button. */
  protected async isButtonEnabledForRow(
    context: NcContext,
    model: Model,
    button: ButtonColumn,
    row: Record<string, any>,
    req: NcRequest,
  ) {
    if (!button.filters?.length) return true;
    if (!(await this.isVisibilityEnforced(context))) return true;

    const columns = await model.getColumns();
    const source = await Source.get(context, model.source_id);

    return validateRowFilters({
      filters: button.filters,
      data: row,
      columns,
      client: source?.type,
      metas: await this.relatedMetas(context, model),
      baseId: model.base_id,
      options: {
        currentUser: req.user?.id
          ? { id: req.user.id, email: req.user.email }
          : undefined,
      },
    });
  }

  /**
   * Tables reachable through link fields (two hops: lookups of lookups) — what
   * the grid has loaded when it resolves Lookup/Rollup conditions.
   */
  protected async relatedMetas(_context: NcContext, model: Model) {
    const metas: Record<string, Model> = {
      [`${model.base_id}:${model.id}`]: model,
    };
    let frontier: Model[] = [model];

    for (let depth = 0; depth < 2 && frontier.length; depth++) {
      const next: Model[] = [];
      for (const table of frontier) {
        for (const column of await table.getColumns()) {
          if (!isLinksOrLTAR(column)) continue;
          const relation =
            await column.getColOptions<LinkToAnotherRecordColumn>();
          const relatedId = relation?.fk_related_model_id;
          if (
            !relatedId ||
            Object.values(metas).some((m) => m.id === relatedId)
          )
            continue;

          // the related table may be in another base
          const related = await relation.getRelatedTable();
          if (!related) continue;
          await related.getColumns();
          metas[`${related.base_id}:${related.id}`] = related;
          next.push(related);
        }
      }
      frontier = next;
    }

    return metas;
  }

  // CE never offers conditions and the grid ignores saved ones — so does the server.
  protected async isVisibilityEnforced(_context: NcContext) {
    return false;
  }
}
