import { Injectable } from '@nestjs/common';
import {
  AppEvents,
  EventType,
  extractRolesObj,
  getFirstNonPersonalView,
  MetaEventType,
  parseProp,
  ProjectRoles,
  ViewLockType,
  ViewTypes,
} from 'nocodb-sdk';
import type {
  SharedViewReqType,
  UserType,
  ViewType,
  ViewUpdateReqType,
} from 'nocodb-sdk';
import type { NcRequest } from '~/interface/config';
import { NcContext } from '~/interface/config';
import { MetaService } from '~/meta/meta.service';
import { validatePayload } from '~/helpers';
import { NcError } from '~/helpers/catchError';
import { extractProps } from '~/helpers/extractProps';
import {
  canManageViewShare,
  viewForBroadcast,
  viewWithoutShareSecrets,
} from '~/helpers/publicViewSecrets';
import { assertPersonalViewAllowed } from '~/helpers/checkPersonalViewFeature';
import { assertCustomUrlAllowed } from '~/helpers/customUrlGate';
import { isReplay } from '~/helpers/replayScope';
import {
  assertViewConfigEditable,
  assertViewIdConfigEditable,
} from '~/helpers/viewLockHelpers';
import {
  BaseUser,
  CustomUrl,
  Model,
  ModelRoleVisibility,
  User,
  View,
} from '~/models';
import DateDependency from '~/models/DateDependency';
import Noco from '~/Noco';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { MetaDependencyEventHandler } from '~/services/meta-dependency/event-handler.service';
import NocoSocket from '~/socket/NocoSocket';
import {
  type ViewWebhookManager,
  ViewWebhookManagerBuilder,
} from '~/utils/view-webhook-manager';
import { normalizeViewTitle } from '~/helpers/viewTitleHelpers';
import { TraceCommand } from '~/decorators/trace-command.decorator';
import { OperationName } from '~/command-registry/op-names';

// The `meta` keys a share update may write; the rest (row colouring, lock note, …) stay as stored.
const SHARE_META_KEYS = [
  'allowCSVDownload',
  'surveyMode',
  'transitionDuration',
  'withTheme',
  'theme',
  'defaultTheme',
  'rtl',
  'language',
  'preFillEnabled',
  'preFilledMode',
  'groupingFieldColumn',
];

// todo: move
async function xcVisibilityMetaGet(
  context: NcContext,
  param: {
    baseId: string;
    includeM2M?: boolean;
    models?: Model[];
  },
) {
  const { includeM2M = true, baseId, models: _models } = param ?? {};

  // todo: move to
  const roles = ['owner', 'creator', 'viewer', 'editor', 'commenter', 'guest'];

  const defaultDisabled = roles.reduce((o, r) => ({ ...o, [r]: false }), {});

  let models =
    _models ||
    (await Model.list(context, {
      base_id: baseId,
      source_id: undefined,
    }));

  models = includeM2M ? models : (models.filter((t) => !t.mm) as Model[]);

  const result = await models.reduce(async (_obj, model) => {
    const obj = await _obj;

    const views = await model.getViews();
    for (const view of views) {
      // Mask the bcrypt password hash — the owner UI never needs the stored
      // value; it sees a sentinel and renders a masked state.
      const safeView = View.maskPasswordForResponse(view);
      obj[view.id] = {
        ptn: model.table_name,
        _ptn: model.title,
        ptype: model.type,
        tn: view.title,
        _tn: view.title,
        table_meta: model.meta,
        ...safeView,
        disabled: { ...defaultDisabled },
      };
    }

    return obj;
  }, Promise.resolve({}));

  const disabledList = await ModelRoleVisibility.list(context, baseId);

  for (const d of disabledList) {
    if (result[d.fk_view_id])
      result[d.fk_view_id].disabled[d.role] = !!d.disabled;
  }

  return Object.values(result);
}

// A view is visible when any base role the user holds is not disabled for it
function isViewVisibleToRoles(
  disabled: Record<string, boolean>,
  baseRoles: Record<string, boolean> | string | undefined,
) {
  const roles = extractRolesObj(baseRoles) ?? {};
  return Object.values(ProjectRoles).some(
    (role) => roles[role] && !disabled[role],
  );
}

// Share paths gate on the view's own rules only: with none set, a caller the
// ACL admitted keeps access even without a base role (e.g. super admin).
function isViewShareVisibleToRoles(
  disabled: Record<string, boolean>,
  baseRoles: Record<string, boolean> | string | undefined,
) {
  return (
    !Object.values(disabled).some(Boolean) ||
    isViewVisibleToRoles(disabled, baseRoles)
  );
}

@Injectable()
export class ViewsService {
  constructor(
    protected appHooksService: AppHooksService,
    protected readonly metaDependencyEventHandler: MetaDependencyEventHandler,
  ) {}

  async viewList(
    context: NcContext,
    param: {
      tableId: string;
      user: {
        roles?: Record<string, boolean> | string;
        base_roles?: Record<string, boolean>;
        id: string;
        isPublicBase?: boolean;
      };
    },
  ) {
    const model = await Model.get(context, param.tableId);

    if (!model) {
      NcError.get(context).tableNotFound(param.tableId);
    }

    const viewList = await xcVisibilityMetaGet(context, {
      baseId: model.base_id,
      models: [model],
    });

    // todo: user roles
    //await View.list(param.tableId)
    const filteredViewList = viewList.filter((view: any) => {
      // if (
      //   view.lock_type === ViewLockType.Personal &&
      //   view.owned_by !== param.user.id &&
      //   !(!view.owned_by && !param.user.base_roles?.[ProjectRoles.OWNER])
      // ) {
      //   return false;
      // }

      return isViewVisibleToRoles(view.disabled, param?.user?.base_roles);
    });

    const canManageShare = canManageViewShare(param.user);
    return filteredViewList.map((view) =>
      viewWithoutShareSecrets(view, canManageShare),
    );
  }

  protected async disabledRolesByView(context: NcContext) {
    const byView = new Map<string, Record<string, boolean>>();
    for (const d of await ModelRoleVisibility.list(context, context.base_id)) {
      const disabled = byView.get(d.fk_view_id) ?? {};
      disabled[d.role] = !!d.disabled;
      byView.set(d.fk_view_id, disabled);
    }
    return byView;
  }

  // Single-view counterpart of the role filter in viewList
  async assertViewVisibleToUser(
    context: NcContext,
    param: {
      viewId: string;
      user: { base_roles?: Record<string, boolean> | string };
    },
  ) {
    const disabled =
      (await this.disabledRolesByView(context)).get(param.viewId) ?? {};
    if (!isViewVisibleToRoles(disabled, param.user?.base_roles)) {
      NcError.get(context).viewNotFound(param.viewId);
    }
  }

  // A share link exposes the view's rows, so a role it is hidden from can't
  // mint, edit or revoke one
  protected async assertViewShareable(
    context: NcContext,
    viewId: string,
    req: NcRequest,
  ) {
    const disabled =
      (await this.disabledRolesByView(context)).get(viewId) ?? {};
    if (!isViewShareVisibleToRoles(disabled, req.user?.base_roles)) {
      NcError.get(context).viewNotFound(viewId);
    }
  }

  async shareView(
    context: NcContext,
    param: { viewId: string; user: UserType; req: NcRequest },
  ) {
    await this.assertViewShareable(context, param.viewId, param.req);

    assertViewConfigEditable(
      context,
      await View.get(context, param.viewId),
      param.req,
    );

    const res = await View.share(context, param.viewId);

    const view = await View.get(context, param.viewId);

    if (!view) {
      NcError.get(context).viewNotFound(param.viewId);
    }

    this.appHooksService.emit(AppEvents.SHARED_VIEW_CREATE, {
      user: param.user,
      view,
      req: param.req,
      context,
    });

    return res;
  }

  async viewUpdate(
    context: NcContext,
    param: {
      viewId: string;
      view: ViewUpdateReqType;
      req: NcRequest;
      viewWebhookManager?: ViewWebhookManager;
    },
    ncMeta = Noco.ncMeta,
  ) {
    // Before the schema check, so an over-long title gets a readable error
    if (param.view?.title !== undefined) {
      param.view.title = normalizeViewTitle(context, param.view.title);
    }
    validatePayload(
      'swagger.json#/components/schemas/ViewUpdateReq',
      param.view,
    );
    if (context.schema_locked) {
      NcError.get(context).schemaLocked();
    }

    // The caller's `req.user` is the source of truth — populated from auth
    // for HTTP traffic and from `makeReplayReq` for sandbox replay / undo
    // dispatch. `extract-ids.middleware` attaches `base_roles` to it.
    const user = param.req?.user as
      | (UserType & { base_roles?: Record<string, boolean> | string })
      | undefined;

    const oldView = await View.get(context, param.viewId, false, ncMeta);

    if (!oldView) {
      NcError.get(context).viewNotFound(param.viewId);
    }

    // An update can publish the view (uuid, password, allow_sync) and answers
    // with its share uuid, so a role it is hidden from can't update it at all
    await this.assertViewShareable(context, param.viewId, param.req);

    if (param.view.title && param.view.title !== oldView.title) {
      const existingView = await View.getByTitleOrId(
        context,
        {
          titleOrId: param.view.title,
          fk_model_id: oldView.fk_model_id,
        },
        ncMeta,
      );
      if (existingView) {
        NcError.get(context).duplicateAlias({
          type: 'view',
          alias: param.view.title,
          label: 'title',
          base: context.base_id,
          additionalTrace: {
            table: oldView.fk_model_id,
          },
        });
      }
    }

    const viewWebhookManager =
      param.viewWebhookManager ??
      (
        await (
          await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
            oldView.fk_model_id,
          )
        ).withViewId(param.viewId)
      ).forUpdate();

    // `base_roles` may be a string or an object depending on auth path
    // (see BaseModelSqlv2.ts and extract-ids.middleware.ts for precedent).
    // Normalize via extractRolesObj before indexing.
    const userBaseRoles = extractRolesObj(user?.base_roles);
    const isCreatorPlus = !!(
      userBaseRoles?.[ProjectRoles.OWNER] ||
      userBaseRoles?.[ProjectRoles.CREATOR]
    );
    const isEditor = !!userBaseRoles?.[ProjectRoles.EDITOR];

    // Organisational fields (section membership, display order) can be changed
    // by any editor+ regardless of lock_type or ownership — they don't alter the
    // view's configuration, only its placement in the sidebar.
    const organisationalFields = new Set(['fk_view_section_id', 'order']);
    const updatedFields = Object.keys(param.view).filter(
      (k) => param.view[k] !== undefined,
    );
    const isOrganisationalOnly = updatedFields.every((k) =>
      organisationalFields.has(k),
    );

    if (!isOrganisationalOnly) {
      // Only creators or owners can modify a locked view (including unlocking).
      // Editors inherit viewUpdate permission via ACL but are blocked here so
      // that locked views remain frozen for them.
      if (oldView.lock_type === ViewLockType.Locked && !isCreatorPlus) {
        NcError.get(context).forbidden(
          'Only creators or owners can modify a locked view',
        );
      }

      // Only creators or owners can lock a view (collab/personal → locked).
      if (
        param.view.lock_type === ViewLockType.Locked &&
        oldView.lock_type !== ViewLockType.Locked &&
        !isCreatorPlus
      ) {
        NcError.get(context).forbidden(
          'Only creators or owners can lock a view',
        );
      }

      // Editors can only update personal views they own. Creator+ can update any.
      if (
        !isCreatorPlus &&
        oldView.lock_type === ViewLockType.Personal &&
        oldView.owned_by &&
        oldView.owned_by !== user?.id
      ) {
        NcError.get(context).forbidden(
          'Only the view owner or creator can modify this personal view',
        );
      }
    }

    let autoShareView = false;

    if (param.view.allow_sync !== undefined) {
      if (oldView.type !== ViewTypes.GRID) {
        NcError.get(context).badRequest(
          'Allow sync can only be enabled on grid views',
        );
      }
      if (
        oldView.lock_type === ViewLockType.Personal &&
        oldView.owned_by &&
        oldView.owned_by !== user?.id
      ) {
        NcError.get(context).forbidden(
          'Only the view owner can change allow sync on a personal view',
        );
      }

      if (param.view.allow_sync) {
        const model = await Model.get(
          context,
          oldView.fk_model_id,
          false,
          ncMeta,
        );
        const blockedReason =
          model && (await this.allowSyncBlockedReason(model, ncMeta));
        if (blockedReason) {
          NcError.get(context).badRequest(blockedReason);
        }
        if (!oldView.uuid) {
          autoShareView = true;
        }
      }
    }

    let ownedBy = oldView.owned_by;
    let createdBy = oldView.created_by;
    let includeCreatedByAndUpdateBy = false;

    // Converting a view to Personal: the current user claims ownership.
    // Any editor+ can do this (ACL already restricts to editor+); the view
    // creator can also always reclaim a view they originally made. Historical
    // owned_by data from a previous Personal state is ignored — the new
    // personal-view owner is whoever is calling this endpoint.
    if (
      param.view.lock_type === ViewLockType.Personal &&
      param.view.lock_type !== oldView.lock_type
    ) {
      // Payment-gated on unlicensed on-prem / non-Plus cloud.
      // EE override throws featureNotSupported; CE stub is a no-op.
      await assertPersonalViewAllowed(context, param.view.lock_type);
      // Prevent changing the last collaborative grid view to personal
      if (oldView.type === ViewTypes.GRID) {
        const views = await View.list(
          context,
          oldView.fk_model_id,
          false,
          ncMeta,
        );
        const otherNonPersonalGridView = getFirstNonPersonalView(
          views.filter((v) => v.id !== oldView.id),
          { includeViewType: ViewTypes.GRID },
        );

        if (!otherNonPersonalGridView) {
          NcError.get(context).badRequest(
            'Cannot change the last collaborative grid view to personal',
          );
        }
      }

      const isViewCreator = !!(createdBy && createdBy === user?.id);
      const isExistingOwner = !!(ownedBy && ownedBy === user?.id);

      if (!isViewCreator && !isExistingOwner && !isCreatorPlus && !isEditor) {
        NcError.get(context).forbidden(
          'Insufficient permissions to convert view to personal',
        );
      }

      includeCreatedByAndUpdateBy = true;
      ownedBy = user?.id;
      if (!createdBy) {
        createdBy = user?.id;
      }
    }

    // When changing FROM personal to non-personal: reset owned_by to created_by
    // (falling back to null). This preserves attribution of who originated the
    // view while removing the personal-view ownership semantics. The Personal
    // conversion block above always overwrites owned_by to the current user
    // regardless of any stale value, so no one gets locked out of re-converting.
    if (
      oldView.lock_type === ViewLockType.Personal &&
      param.view.lock_type &&
      param.view.lock_type !== ViewLockType.Personal
    ) {
      ownedBy = createdBy || null;
      includeCreatedByAndUpdateBy = true;
    }

    // Ownership transfer — fires whenever the request explicitly targets a
    // different owned_by from the current (or just-claimed) one. This covers
    // both assigning a brand-new personal view to someone else and re-assigning
    // an existing personal view. Editors can never transfer to another user;
    // their only path is self-assignment via the Personal conversion block,
    // which sets ownedBy = user.id and naturally skips this block.
    if (ownedBy && param.view.owned_by && ownedBy !== param.view.owned_by) {
      if (!isCreatorPlus) {
        NcError.get(context).forbidden(
          'Only owner/creator can transfer view ownership',
        );
      }

      ownedBy = param.view.owned_by;

      // verify if the new owned_by is a valid user who have access to the base/workspace
      // if not then throw error
      const baseUser = await BaseUser.get(
        context,
        context.base_id,
        param.view.owned_by,
        ncMeta,
      );

      if (!baseUser) {
        NcError.get(context).badRequest('Invalid user');
      }

      includeCreatedByAndUpdateBy = true;
    }

    const result = await View.update(
      context,
      param.viewId,
      {
        ...param.view,
        owned_by: ownedBy,
        created_by: createdBy,
      },
      includeCreatedByAndUpdateBy,
      ncMeta,
    );

    if (autoShareView) {
      await View.share(context, param.viewId, ncMeta);
      const sharedView = await View.get(context, param.viewId, false, ncMeta);
      this.appHooksService.emit(AppEvents.SHARED_VIEW_CREATE, {
        user: param.req.user,
        view: (sharedView ?? { ...oldView, allow_sync: true }) as ViewType,
        req: param.req,
        context,
      });
    }

    let owner = param.req.user;

    if (ownedBy && ownedBy !== param.req.user?.id) {
      owner = await User.get(ownedBy, ncMeta);
    }

    // Merge request body last so explicit fields win, then overlay
    // owned_by/created_by with the final values resolved by this service
    // (may differ from param.view when claiming/reverting personal views).
    // ViewType declares owned_by as `IdType | undefined`, coerce nulls.
    // Mask password so AppHooks listeners (audit logs, webhooks, sandbox
    // changelog) never see the stored bcrypt hash.
    const viewForEvent = View.maskPasswordForResponse({
      ...oldView,
      ...param.view,
      owned_by: ownedBy ?? undefined,
      created_by: createdBy ?? undefined,
    }) as ViewType;
    const oldViewForEvent = View.maskPasswordForResponse(oldView);

    this.appHooksService.emit(AppEvents.VIEW_UPDATE, {
      view: viewForEvent,
      oldView: oldViewForEvent,
      user: param.req.user,
      req: param.req,
      context,
      owner,
    });

    await this.metaDependencyEventHandler.handleEvent(
      context,
      {
        eventType: MetaEventType.VIEW_UPDATED,
        oldEntity: oldViewForEvent,
        newEntity: viewForEvent,
      },
      ncMeta,
    );

    await result.getView(ncMeta);

    // Strip the stored bcrypt password hash from every outbound payload.
    const safeResult = View.maskPasswordForResponse(result);

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'view_update',
          // share_changed: the share uuid isn't sent, refetch through the API.
          payload: autoShareView
            ? { ...viewForBroadcast(safeResult), share_changed: true }
            : viewForBroadcast(safeResult),
        },
      },
      context.socket_id,
    );

    if (!param.viewWebhookManager) {
      (await viewWebhookManager.withNewViewId(oldView.id)).emit();
    }

    return safeResult;
  }

  /** Why `allow_sync` (exposing the view as a table-sync source) is refused
   *  for this table, or null. EE narrows it to table-sync destinations. */
  protected async allowSyncBlockedReason(
    model: Model,
    _ncMeta?: MetaService,
  ): Promise<string | null> {
    return model.synced
      ? 'Allow sync cannot be enabled on a synced table'
      : null;
  }

  protected assertViewDeletable(
    context: NcContext,
    view: View,
    user?: UserType & { base_roles?: Record<string, boolean> | string },
  ) {
    // Only creators or owners can delete a locked view. Editors inherit
    // viewDelete via ACL but are blocked here to keep locked views frozen.
    const userBaseRoles = extractRolesObj(user?.base_roles);
    const isCreatorPlus = !!(
      userBaseRoles?.[ProjectRoles.OWNER] ||
      userBaseRoles?.[ProjectRoles.CREATOR]
    );

    if (view.lock_type === ViewLockType.Locked && !isCreatorPlus) {
      NcError.get(context).forbidden(
        'Only creators or owners can delete a locked view',
      );
    }

    // Editors can only delete personal views they own. Creator+ can delete any.
    if (
      !isCreatorPlus &&
      view.lock_type === ViewLockType.Personal &&
      view.owned_by &&
      view.owned_by !== user?.id
    ) {
      NcError.get(context).forbidden(
        'Only the view owner or creator can delete this personal view',
      );
    }
  }

  protected async assertNotLastCollaborativeGrid(
    context: NcContext,
    view: View,
    ncMeta = Noco.ncMeta,
  ) {
    // Undo and replay re-apply an accepted change; tables that lost their
    // last grid before EE checked this must still undo a grid create.
    if (
      isReplay() ||
      view.type !== ViewTypes.GRID ||
      view.lock_type === ViewLockType.Personal
    ) {
      return;
    }

    const views = await View.list(context, view.fk_model_id, false, ncMeta);
    const otherNonPersonalGridView = getFirstNonPersonalView(
      views.filter((v) => v.id !== view.id),
      { includeViewType: ViewTypes.GRID },
    );

    if (!otherNonPersonalGridView) {
      NcError.get(context).badRequest(
        'Cannot delete the last collaborative grid view',
      );
    }
  }

  async viewDelete(
    context: NcContext,
    param: {
      viewId: string;
      skipTrash?: boolean;
      req: NcRequest;
    },
    ncMeta = Noco.ncMeta,
  ) {
    if (context.schema_locked) {
      NcError.get(context).schemaLocked();
    }

    // The caller's `req.user` is the source of truth — populated from auth
    // for HTTP traffic and from `makeReplayReq` for sandbox replay / undo
    // dispatch. `extract-ids.middleware` attaches `base_roles` to it.
    const user = param.req?.user as
      | (UserType & { base_roles?: Record<string, boolean> | string })
      | undefined;

    const view = await View.get(context, param.viewId, false, ncMeta);

    if (!view) {
      NcError.get(context).viewNotFound(param.viewId);
    }

    this.assertViewDeletable(context, view, user);

    await this.assertNotLastCollaborativeGrid(context, view, ncMeta);

    const viewWebhookManager = (
      await (
        await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
          view.fk_model_id,
        )
      ).withViewId(view.id)
    ).forDelete();

    // For Gantt views, capture the per-view DateDependency rule BEFORE
    // View.delete's cascade drops it. View.delete removes the rule via a
    // direct ncMeta.metaDelete (no event), so without this snapshot the
    // audit trail would have no record of the rule that was removed
    // alongside the view — a compliance auditor reconstructing "what
    // date-dependency rules existed on table T at time Y" would lose the
    // dropped rule's config.
    let deletedGanttRule: Awaited<
      ReturnType<typeof DateDependency.getByGanttViewId>
    > | null = null;
    if (view.type === ViewTypes.GANTT) {
      deletedGanttRule = await DateDependency.getByGanttViewId(
        context,
        view.id,
        ncMeta,
      );
    }

    await View.delete(context, param.viewId, ncMeta);

    let deleteEvent = AppEvents.GRID_DELETE;

    //  decide event based on type
    if (view.type === ViewTypes.FORM) {
      deleteEvent = AppEvents.FORM_DELETE;
    } else if (view.type === ViewTypes.CALENDAR) {
      deleteEvent = AppEvents.CALENDAR_DELETE;
    } else if (view.type === ViewTypes.GALLERY) {
      deleteEvent = AppEvents.GALLERY_DELETE;
    } else if (view.type === ViewTypes.KANBAN) {
      deleteEvent = AppEvents.KANBAN_DELETE;
    } else if (view.type === ViewTypes.MAP) {
      deleteEvent = AppEvents.MAP_DELETE;
    } else if (view.type === ViewTypes.LIST) {
      deleteEvent = AppEvents.LIST_DELETE;
    } else if (view.type === ViewTypes.TIMELINE) {
      deleteEvent = AppEvents.TIMELINE_DELETE;
    } else if (view.type === ViewTypes.GANTT) {
      deleteEvent = AppEvents.GANTT_DELETE;
    }

    let owner = param.req.user;

    if (view.owned_by && view.owned_by !== param.req.user?.id) {
      owner = await User.get(view.owned_by);
    }

    this.appHooksService.emit(deleteEvent, {
      view,
      user,
      owner,
      req: param.req,
      context,
    });

    // Emit DATE_DEPENDENCY_DELETE after the view-delete event so the audit
    // ordering reads as "the view went away, and its per-view rule went
    // with it." Skipped when the rule didn't exist — Gantt views without
    // a configured rule fall back to the table-level default which is
    // untouched by the cascade. ganttView surfaces in the audit message so
    // the trail distinguishes "rule for view Y dropped" from a default-rule
    // delete (which goes through date-dependency.service.ts).
    if (deletedGanttRule) {
      const model = await Model.get(context, view.fk_model_id, false, ncMeta);
      this.appHooksService.emit(AppEvents.DATE_DEPENDENCY_DELETE, {
        context,
        req: param.req,
        table: {
          id: model?.id,
          title: model?.title,
          base_id: model?.base_id,
        },
        ganttView: { id: view.id, title: view.title },
      });
    }

    await this.metaDependencyEventHandler.handleEvent(
      context,
      {
        eventType: MetaEventType.VIEW_DELETED,
        oldEntity: view,
      },
      ncMeta,
    );

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'view_delete',
          payload: viewForBroadcast(view),
        },
      },
      context.socket_id,
    );
    viewWebhookManager.emit();

    return true;
  }

  async shareViewUpdate(
    context: NcContext,
    param: {
      viewId: string;
      sharedView: SharedViewReqType & {
        // `null` deletes the vanity path; `undefined` leaves it untouched — the
        // branches below distinguish the two.
        custom_url_path?: string | null;
      };
      user: UserType;
      req: NcRequest;
    },
  ) {
    validatePayload(
      'swagger.json#/components/schemas/SharedViewReq',
      param.sharedView,
    );

    const view = await View.get(context, param.viewId);

    if (!view) {
      NcError.get(context).viewNotFound(param.viewId);
    }

    await this.assertViewShareable(context, view.id, param.req);

    assertViewConfigEditable(context, view, param.req);

    let customUrl: CustomUrl | undefined = await CustomUrl.get({
      view_id: view.id,
      id: view.fk_custom_url_id,
    });

    await assertCustomUrlAllowed(
      context,
      param.sharedView.custom_url_path,
      customUrl?.custom_path,
    );

    // Update an existing custom URL if it exists
    if (customUrl?.id) {
      const original_path = await View.getSharedViewPath(context, view.id);

      if (param.sharedView.custom_url_path) {
        // Prepare updated fields conditionally
        const updates: Partial<CustomUrl> = {
          original_path,
        };

        if (param.sharedView.custom_url_path !== undefined) {
          updates.custom_path = param.sharedView.custom_url_path;
        }

        // Perform the update if there are changes
        if (Object.keys(updates).length > 0) {
          await CustomUrl.update(view.fk_custom_url_id, updates);
        }
      } else if (param.sharedView.custom_url_path !== undefined) {
        // Delete the custom URL if only the custom path is undefined
        await CustomUrl.delete({ id: view.fk_custom_url_id as string });
        customUrl = undefined;
      }
    } else if (param.sharedView.custom_url_path) {
      // Insert a new custom URL if it doesn't exist

      const original_path = await View.getSharedViewPath(context, view.id);

      customUrl = await CustomUrl.insert({
        fk_workspace_id: view.fk_workspace_id,
        base_id: view.base_id,
        fk_model_id: view.fk_model_id,
        view_id: view.id,
        original_path,
        custom_path: param.sharedView.custom_url_path,
      });
    }

    // Only share settings: lock, title and uuid go through viewUpdate.
    const shareFields = extractProps(param.sharedView, ['password', 'meta']);
    if (shareFields.meta !== undefined) {
      shareFields.meta = {
        ...(parseProp(view.meta) ?? {}),
        ...extractProps(parseProp(shareFields.meta) ?? {}, SHARE_META_KEYS),
      };
    }

    const result = await View.update(context, param.viewId, {
      ...shareFields,
      fk_custom_url_id: customUrl?.id ?? null,
    });

    this.appHooksService.emit(AppEvents.SHARED_VIEW_UPDATE, {
      user: param.user,
      sharedView: { ...view, ...shareFields },
      oldSharedView: { ...view },
      view,
      req: param.req,
      context,
    });

    await this.metaDependencyEventHandler.handleEvent(context, {
      eventType: MetaEventType.VIEW_UPDATED,
      oldEntity: View.maskPasswordForResponse(view),
      newEntity: View.maskPasswordForResponse(result),
    });

    return View.maskPasswordForResponse(result);
  }

  async shareViewDelete(
    context: NcContext,
    param: {
      viewId: string;
      user: UserType;
      req: NcRequest;
    },
  ) {
    const view = await View.get(context, param.viewId);

    if (!view) {
      NcError.get(context).viewNotFound(param.viewId);
    }

    await this.assertViewShareable(context, view.id, param.req);

    assertViewConfigEditable(context, view, param.req);

    await View.sharedViewDelete(context, param.viewId);

    if (view.allow_sync) {
      await View.update(context, param.viewId, { allow_sync: false }, false);
    }

    this.appHooksService.emit(AppEvents.SHARED_VIEW_DELETE, {
      user: param.user,
      view,
      req: param.req,
      context,
    });

    await this.metaDependencyEventHandler.handleEvent(context, {
      eventType: MetaEventType.VIEW_UPDATED,
      oldEntity: View.maskPasswordForResponse(view),
      newEntity: View.maskPasswordForResponse({
        ...view,
        uuid: null,
        allow_sync: false,
      }),
    });

    return true;
  }

  @TraceCommand(OperationName.showAllColumns)
  async showAllColumns(
    context: NcContext,
    param: {
      viewId: string;
      ignoreIds?: string[];
      levelId?: string;
      req?: NcRequest;
      viewWebhookManager?: ViewWebhookManager;
    },
    ncMeta?: MetaService,
  ) {
    await assertViewIdConfigEditable(context, param.viewId, param.req, ncMeta);

    let viewWebhookManager: ViewWebhookManager;
    if (!param.viewWebhookManager) {
      const view = await View.get(context, param.viewId, false, ncMeta);
      viewWebhookManager =
        param.viewWebhookManager ??
        (
          await (
            await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
              view.fk_model_id,
            )
          ).withViewId(view.id)
        ).forUpdate();
    }
    await View.showAllColumns(
      context,
      param.viewId,
      param.ignoreIds || [],
      undefined,
      param.levelId,
    );

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'view_column_refresh',
          payload: {
            fk_view_id: param.viewId,
            // `viewColumnList`'s rows; a list level's live elsewhere.
            ...(param.levelId
              ? {}
              : { columns: await View.getColumns(context, param.viewId) }),
          },
        },
      },
      context.socket_id,
    );

    if (viewWebhookManager) {
      (
        await viewWebhookManager.withNewViewId(viewWebhookManager.getViewId())
      ).emit();
    }

    return true;
  }

  @TraceCommand(OperationName.hideAllColumns)
  async hideAllColumns(
    context: NcContext,
    param: {
      viewId: string;
      ignoreIds?: string[];
      levelId?: string;
      req?: NcRequest;
      viewWebhookManager?: ViewWebhookManager;
    },
    ncMeta?: MetaService,
  ) {
    await assertViewIdConfigEditable(context, param.viewId, param.req, ncMeta);

    let viewWebhookManager: ViewWebhookManager;
    if (!param.viewWebhookManager) {
      const view = await View.get(context, param.viewId, false, ncMeta);
      viewWebhookManager =
        param.viewWebhookManager ??
        (
          await (
            await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
              view.fk_model_id,
            )
          ).withViewId(view.id)
        ).forUpdate();
    }

    await View.hideAllColumns(
      context,
      param.viewId,
      param.ignoreIds || [],
      ncMeta,
      param.levelId,
    );

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'view_column_refresh',
          payload: {
            fk_view_id: param.viewId,
            // `viewColumnList`'s rows; a list level's live elsewhere.
            ...(param.levelId
              ? {}
              : { columns: await View.getColumns(context, param.viewId) }),
          },
        },
      },
      context.socket_id,
    );

    if (viewWebhookManager) {
      (
        await viewWebhookManager.withNewViewId(viewWebhookManager.getViewId())
      ).emit();
    }

    return true;
  }

  async shareViewList(
    context: NcContext,
    param: { tableId: string; req: NcRequest },
  ) {
    const views = await View.shareViewList(context, param.tableId);
    const disabledByView = await this.disabledRolesByView(context);
    return views
      .filter((v) =>
        isViewShareVisibleToRoles(
          disabledByView.get(v.id) ?? {},
          param.req.user?.base_roles,
        ),
      )
      .map((v) => View.maskPasswordForResponse(v));
  }

  @TraceCommand(OperationName.viewColumnsBulkSetVisibility)
  async viewColumnsBulkSetVisibility(
    context: NcContext,
    param: {
      viewId: string;
      // Map of view-column id (NOT underlying column id) → desired show flag.
      columnVisibility: Record<string, boolean>;
      req?: NcRequest;
      viewWebhookManager?: ViewWebhookManager;
    },
    ncMeta?: MetaService,
  ) {
    const view = await View.get(context, param.viewId, false, ncMeta);
    if (!view) {
      NcError.get(context).viewNotFound(param.viewId);
    }
    assertViewConfigEditable(context, view, param.req);

    const viewWebhookManager: ViewWebhookManager =
      param.viewWebhookManager ??
      (
        await (
          await new ViewWebhookManagerBuilder(context, ncMeta).withModelId(
            view.fk_model_id,
          )
        ).withViewId(view.id)
      ).forUpdate();

    // One lookup for the whole call; ids of other views are skipped.
    const ownColumnIds = new Set(
      (await View.getColumns(context, param.viewId, ncMeta)).map((c) => c.id),
    );
    for (const [viewColumnId, show] of Object.entries(
      param.columnVisibility ?? {},
    )) {
      if (!ownColumnIds.has(viewColumnId)) continue;
      await View.updateColumn(
        context,
        param.viewId,
        viewColumnId,
        { show: !!show },
        ncMeta,
        { skipViewCheck: true },
      );
    }

    NocoSocket.broadcastEvent(
      context,
      {
        event: EventType.META_EVENT,
        payload: {
          action: 'view_column_refresh',
          payload: {
            fk_view_id: param.viewId,
            columns: await View.getColumns(context, param.viewId, ncMeta),
          },
        },
      },
      context.socket_id,
    );

    if (!param.viewWebhookManager) {
      (
        await viewWebhookManager.withNewViewId(viewWebhookManager.getViewId())
      ).emit();
    }

    return true;
  }
}
