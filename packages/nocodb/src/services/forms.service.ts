import { Injectable } from '@nestjs/common';
import {
  AppEvents,
  EventType,
  hasMinimumRoleAccess,
  ProjectRoles,
  ViewTypes,
} from 'nocodb-sdk';
import type {
  FormUpdateReqType,
  UserType,
  ViewCreateReqType,
} from 'nocodb-sdk';
import type { NcRequest } from '~/interface/config';
import { MetaService } from '~/meta/meta.service';
import { NcContext } from '~/interface/config';
import {
  type ViewWebhookManager,
  ViewWebhookManagerBuilder,
} from '~/utils/view-webhook-manager';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { validatePayload } from '~/helpers';
import { assertPersonalViewAllowed } from '~/helpers/checkPersonalViewFeature';
import { assertNotLaneInstance } from '~/helpers/environmentGuards';
import { NcError } from '~/helpers/catchError';
import { assertViewConfigEditable } from '~/helpers/viewLockHelpers';
import {
  assertNewAttachmentRefsOwned,
  holdAttachmentRefsInBase,
} from '~/helpers/attachmentHelpers';
import { extractProps } from '~/helpers/extractProps';
import { claimObjectTitle } from '~/helpers/customObjects';
import { normalizeViewTitle } from '~/helpers/viewTitleHelpers';
import { TraceCommand } from '~/decorators/trace-command.decorator';
import { OperationName } from '~/command-registry/op-names';
import { FormView, Model, Source, User, View } from '~/models';
import NocoCache from '~/cache/NocoCache';
import { CacheScope } from '~/utils/globals';
import NocoSocket from '~/socket/NocoSocket';
import {
  formWithoutRecipients,
  viewForBroadcast,
} from '~/helpers/publicViewSecrets';

const FORM_IMAGE_KEYS = ['banner_image_url', 'logo_url'] as const;

// Reads sign the banner and logo, so a newly set one must be the caller's upload or in this base.
async function assertFormImagesOwned(
  context: NcContext,
  param: { form: object; previous?: object; userId?: string },
) {
  const checked: string[] = [];
  for (const key of FORM_IMAGE_KEYS) {
    checked.push(
      ...(await assertNewAttachmentRefsOwned(context, {
        value: param.form?.[key],
        previous: param.previous?.[key],
        userId: param.userId,
      })),
    );
  }
  return checked;
}

@Injectable()
export class FormsService {
  constructor(protected readonly appHooksService: AppHooksService) {}

  // Imports pass no `req` and get the stored form.
  async formViewGet(
    context: NcContext,
    param: { formViewId: string; req?: NcRequest },
  ) {
    const form = await FormView.getWithInfo(context, param.formViewId);
    const user = param.req?.user;
    return user && !hasMinimumRoleAccess(user, ProjectRoles.EDITOR)
      ? formWithoutRecipients(form)
      : form;
  }

  @TraceCommand(OperationName.formViewCreate)
  async formViewCreate(
    context: NcContext,
    param: {
      tableId: string;
      body: ViewCreateReqType;
      user: UserType;
      req: NcRequest;
      ownedBy?: string;
      viewWebhookManager?: ViewWebhookManager;
    },
    ncMeta?: MetaService,
  ) {
    if (param?.ownedBy) {
      await assertNotLaneInstance(
        context,
        'Personal views cannot be created in an environment instance. Create them on the production base.',
      );
    }

    validatePayload(
      'swagger.json#/components/schemas/ViewCreateReq',
      param.body,
    );

    if (context.schema_locked) {
      NcError.get(context).schemaLocked();
    }

    await assertPersonalViewAllowed(context, param.body.lock_type);

    const model = await Model.get(context, param.tableId, false, ncMeta);

    if (model.synced) {
      NcError._.prohibitedSyncTableOperation({
        modelName: model.title,
        operation: 'create_form_view',
      });
    }

    const source = await Source.get(context, model.source_id);

    if (source.is_data_readonly) {
      NcError.get(context).sourceDataReadOnly(source.alias);
    }

    param.body.title = normalizeViewTitle(context, param.body.title);

    param.body.title = await claimObjectTitle(
      context,
      'view',
      param.body.title,
      {
        baseId: model.base_id,
        insideTable: model.table_name,
        ncMeta,
      },
    );
    const existingView = await View.getByTitleOrId(
      context,
      {
        titleOrId: param.body.title,
        fk_model_id: param.tableId,
      },
      ncMeta,
    );
    if (existingView) {
      NcError.get(context).duplicateAlias({
        type: 'view',
        alias: param.body.title,
        label: 'title',
        base: context.base_id,
        additionalTrace: {
          table: param.tableId,
        },
      });
    }
    const viewWebhookManager =
      param.viewWebhookManager ??
      (
        await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
          param.tableId,
        )
      ).forCreate();

    const imageRefs = await assertFormImagesOwned(context, {
      form: extractProps(param.body, [...FORM_IMAGE_KEYS]),
      previous: param.body.copy_from_id
        ? await FormView.get(context, param.body.copy_from_id, ncMeta)
        : undefined,
      userId: param.user?.id,
    });

    const { id } = await View.insertMetaOnly(
      context,
      {
        view: {
          ...param.body,
          // todo: sanitize
          fk_model_id: param.tableId,
          type: ViewTypes.FORM,
          base_id: model.base_id,
          source_id: model.source_id,
          created_by: param.user?.id,
          owned_by: param.ownedBy || param.user?.id,
        },
        model,
        req: param.req,
      },
      ncMeta,
    );

    await holdAttachmentRefsInBase(context, {
      refs: imageRefs,
      userId: param.user?.id,
    });

    // populate  cache and add to list since the list cache already exist
    const view = await View.get(context, id, false, ncMeta);
    await NocoCache.appendToList(
      context,
      CacheScope.VIEW,
      [view.fk_model_id],
      `${CacheScope.VIEW}:${id}`,
    );

    let owner = param.req.user;

    if (param.ownedBy) {
      owner = await User.get(param.ownedBy, ncMeta);
    }

    this.appHooksService.emit(AppEvents.FORM_CREATE, {
      user: param.user,
      view,
      req: param.req,
      owner,
      context,
    });

    await view.getViewWithInfo();

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'view_create',
          payload: viewForBroadcast(view),
        },
      },
      context.socket_id,
    );

    if (!param.viewWebhookManager) {
      (await viewWebhookManager.withNewViewId(view.id)).emit();
    }

    return view;
  }

  @TraceCommand(OperationName.formViewUpdate)
  async formViewUpdate(
    context: NcContext,
    param: {
      formViewId: string;
      form: FormUpdateReqType;
      req: NcRequest;
      viewWebhookManager?: ViewWebhookManager;
    },
    ncMeta?: MetaService,
  ) {
    validatePayload(
      'swagger.json#/components/schemas/FormUpdateReq',
      param.form,
    );
    const view = await View.get(context, param.formViewId, false, ncMeta);

    if (!view) {
      NcError.get(context).viewNotFound(param.formViewId);
    }
    assertViewConfigEditable(context, view, param.req);

    const viewWebhookManager =
      param.viewWebhookManager ??
      (
        await (
          await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
            view.fk_model_id,
          )
        ).withViewId(view.id)
      ).forUpdate();

    const oldFormView = await FormView.get(context, param.formViewId, ncMeta);

    const imageRefs = await assertFormImagesOwned(context, {
      form: param.form,
      previous: oldFormView,
      userId: param.req.user?.id,
    });

    await FormView.update(context, param.formViewId, param.form, ncMeta);

    await holdAttachmentRefsInBase(context, {
      refs: imageRefs,
      userId: param.req.user?.id,
    });

    let owner = param.req.user;

    if (view.owned_by && view.owned_by !== param.req.user?.id) {
      owner = await User.get(view.owned_by, ncMeta);
    }

    this.appHooksService.emit(AppEvents.FORM_UPDATE, {
      view: { ...view, ...param.form },
      req: param.req,
      formView: param.form,
      oldFormView: oldFormView,
      context,
      owner,
    });

    await view.getViewWithInfo(ncMeta);

    // Strip the stored bcrypt password hash from every outbound payload.
    const safeView = View.maskPasswordForResponse(view);

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'view_update',
          payload: viewForBroadcast(safeView),
        },
      },
      context.socket_id,
    );

    if (!param.viewWebhookManager) {
      (await viewWebhookManager.withNewViewId(view.id)).emit();
    }
    return safeView;
  }
}
