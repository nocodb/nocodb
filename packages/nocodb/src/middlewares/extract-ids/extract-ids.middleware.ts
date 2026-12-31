import { Injectable, SetMetadata, UseInterceptors } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  CloudOrgUserRoles,
  extractRolesObj,
  isServiceUser,
  NcAccessSource,
  NcApiVersion,
  NO_SCOPE,
  OrgUserRoles,
  ProjectRoles,
  SourceRestriction,
  ViewLockType,
  WorkspaceUserRoles,
} from 'nocodb-sdk';
import { map } from 'rxjs';
import RowColorCondition from 'src/models/RowColorCondition';
import {
  assertLinkPickerColumnOfTable,
  checkIsPersonalViewOwner,
  editorPersonalViewOnlyPermissions,
  markPersonalViewIfNeeded,
  memoTableVisibility,
  personalViewOwnerAllowedPermissions,
  personalViewOwnerOnlyOps,
  resolveFilterTableId,
  resolveFilterViewId,
  resolveRequestChildView,
  resolveRequestTable,
  resolveSortTableId,
  roleAllowsPermission,
  VIEW_KEY,
} from './extract-ids.helpers';
import type { ViewTypes } from 'nocodb-sdk';
import type { Observable } from 'rxjs';
import type {
  CallHandler,
  CanActivate,
  ExecutionContext,
  NestInterceptor,
  NestMiddleware,
} from '@nestjs/common';
import { resolveShareAccessSource } from '~/helpers/accessSource';
import { resolveRequestTimezones } from '~/helpers/requestTimezone';
import { hasModelRoleVisibilityAccess } from '~/helpers/tableHelpers';
import {
  AutomationSection,
  Base,
  BaseSection,
  Column,
  Comment,
  Extension,
  Filter,
  FormViewColumn,
  GalleryViewColumn,
  GridViewColumn,
  Hook,
  Integration,
  Model,
  Sort,
  Source,
  SyncSource,
  View,
  ViewSection,
  Widget,
  Workspace,
} from '~/models';
import rolePermissions, {
  generateReadablePermissionErr,
  sourceRestrictions,
} from '~/utils/acl';
import { NcError } from '~/helpers/catchError';
import { isApiTokenBaseScopeViolation } from '~/helpers/apiHelpers';
import { GlobalGuard } from '~/guards/global/global.guard';
import { JwtStrategy } from '~/strategies/jwt.strategy';
import { RootScopes } from '~/utils/globals';
import MCPToken from '~/models/MCPToken';
import Noco from '~/Noco';
import { ncTrace } from '~/helpers/ncTrace';
// Re-export VIEW_KEY for external consumers (previously defined here)
export { VIEW_KEY };

export const rolesLabel = {
  [OrgUserRoles.SUPER_ADMIN]: 'Super Admin',
  [OrgUserRoles.CREATOR]: 'Org Creator',
  [OrgUserRoles.VIEWER]: 'Org Viewer',
  [WorkspaceUserRoles.OWNER]: 'Workspace Owner',
  [WorkspaceUserRoles.CREATOR]: 'Workspace Creator',
  [WorkspaceUserRoles.VIEWER]: 'Workspace Viewer',
  [WorkspaceUserRoles.EDITOR]: 'Workspace Editor',
  [WorkspaceUserRoles.COMMENTER]: 'Workspace Commenter',
  [ProjectRoles.OWNER]: 'Base Owner',
  [ProjectRoles.CREATOR]: 'Base Creator',
  [ProjectRoles.VIEWER]: 'Base Viewer',
  [ProjectRoles.EDITOR]: 'Base Editor',
  [ProjectRoles.COMMENTER]: 'Base Commenter',
};

export function getRolesLabels(
  roles: (OrgUserRoles | WorkspaceUserRoles | ProjectRoles | string)[],
) {
  return roles
    .filter(
      (role) =>
        ![OrgUserRoles.CREATOR, OrgUserRoles.VIEWER].includes(
          role as OrgUserRoles,
        ),
    )
    .map((role) => rolesLabel[role]);
}

const getApiVersionFromUrl = (url: string) => {
  if (url.startsWith('/api/v3')) return NcApiVersion.V3;
  else if (url.startsWith('/api/v2')) return NcApiVersion.V2;
  else if (url.startsWith('/api/v1')) return NcApiVersion.V1;
  return undefined;
};

// todo: refactor name since we are using it as auth guard
@Injectable()
export class ExtractIdsMiddleware implements NestMiddleware, CanActivate {
  constructor(protected readonly reflector: Reflector) {}

  async use(req, res, next): Promise<any> {
    const { params, query } = req;

    req.ncApiVersion = getApiVersionFromUrl(req.route.path);
    req.ncSocketId = req.headers['xc-socket-id'];

    const bypassContext = {
      workspace_id: RootScopes.BYPASS,
      base_id: RootScopes.BYPASS,
      api_version: req.ncApiVersion,
      socket_id: req.ncSocketId,
    };

    // this is a special route for ws operations we pass 'nc' as base id
    // Route pattern, not `req.path`: Express also matches `/API/v2/internal`.
    const isInternalApi = !!req.route.path?.startsWith('/api/v2/internal');
    const isInternalWorkspaceScope = isInternalApi && params.baseId === 'nc';

    const baseId = params.baseId || params.baseName;

    if (!isInternalWorkspaceScope && baseId) {
      const base = await Base.get(bypassContext, baseId);
      if (!base) {
        NcError.get(bypassContext).baseNotFound(baseId);
      }

      const context = {
        workspace_id: base.fk_workspace_id,
        base_id: base.id,
        api_version: req.ncApiVersion,
        socket_id: req.ncSocketId,
      };

      req.ncBaseId = base.id;
      req.ncWorkspaceId = base.fk_workspace_id;

      req.context = {
        workspace_id: req.ncWorkspaceId,
        base_id: req.ncBaseId,
        api_version: req.ncApiVersion,
        socket_id: req.ncSocketId,
        tab_id: req.ncTabId,
        nc_site_url: req.ncSiteUrl,
        // same as legacyExtractIds, so v1/v3 honour it like v2
        ...resolveRequestTimezones(req, req.ncApiVersion),
        permissions: [],
      };

      let view;
      // See the note on the same binding in `legacyExtractIds` — kept apart from
      // `view` so a shared view never reaches `markPersonalViewIfNeeded`.
      let shareViewType: ViewTypes | undefined;
      // Feeds the per-role table visibility gate in the ACL middleware.
      let tableIdToCheck: string | undefined;

      // Query-string only: no route pairs :mcpTokenId with :baseId, and the MCP
      // operations read `tokenId` instead — so accepting it here only let a
      // caller re-anchor the role lookup onto another base's token.
      const mcpTokenId = params.mcpTokenId;
      const integrationId = params.integrationId || query.integrationId;
      const tableId =
        params.tableId || params.modelId || params.tableName || query.tableId;
      const viewId = params.viewId || params.viewName || query.viewId;
      const formViewId = params.formViewId || query.formViewId;
      const gridViewId = params.gridViewId || query.gridViewId;
      const kanbanViewId = params.kanbanViewId || query.kanbanViewId;
      const galleryViewId = params.galleryViewId || query.galleryViewId;
      const calendarViewId = params.calendarViewId || query.calendarViewId;
      const mapViewId = params.mapViewId || query.mapViewId;
      const publicDataUuid = params.publicDataUuid || query.publicDataUuid;
      const sharedViewUuid = params.sharedViewUuid || query.sharedViewUuid;
      const sharedBaseUuid = params.sharedBaseUuid || query.sharedBaseUuid;
      const hookId = params.hookId || query.hookId;
      const buttonColId = params.buttonColId || query.buttonColId;
      const rowColorConditionId =
        params.rowColorConditionId || query.rowColorConditionId;
      const gridViewColumnId =
        params.gridViewColumnId || query.gridViewColumnId;
      const formViewColumnId =
        params.formViewColumnId || query.formViewColumnId;
      const galleryViewColumnId =
        params.galleryViewColumnId || query.galleryViewColumnId;
      const columnId = params.columnId || query.columnId;
      const filterId = params.filterId || query.filterId;
      const filterParentId = params.filterParentId || query.filterParentId;
      const widgetId = params.widgetId || query.widgetId;
      const sectionId = params.sectionId || query.sectionId;
      const baseSectionId = params.baseSectionId || query.baseSectionId;
      const automationSectionId =
        params.automationSectionId || query.automationSectionId;
      const sortId = params.sortId || query.sortId;
      const syncId = params.syncId || query.syncId;
      const extensionId = params.extensionId || query.extensionId;

      if (mcpTokenId) {
        const mcpToken = await MCPToken.get(
          {
            workspace_id: RootScopes.FULL_BYPASS,
            base_id: RootScopes.FULL_BYPASS,
          },
          mcpTokenId,
        );
        if (!mcpToken) {
          NcError.get(context).genericNotFound('MCPToken', mcpTokenId);
        }
        // A connection whose authority is its scopes carries the sentinel here
        // instead of a base. Extracting it would resolve a base id that does
        // not exist; the route resolves a base per tool call instead.
        if (mcpToken.base_id !== NO_SCOPE) {
          req.ncBaseId = mcpToken.base_id;
          req.ncWorkspaceId = mcpToken.fk_workspace_id;
        }
      } else if (integrationId) {
        const integration = await Integration.get(context, integrationId);
        if (!integration) {
          NcError.get(context).integrationNotFound(integrationId);
        }
      } else if (tableId) {
        const model = await Model.get(context, tableId);

        if (!model) {
          NcError.get(context).tableNotFound(tableId);
        }

        req.ncSourceId = model.source_id;
        tableIdToCheck = model.id;
      } else if (viewId) {
        const viewById = await View.get(context, viewId);
        const view = viewById || (await Model.get(context, viewId));

        if (!view) {
          NcError.get(context).viewNotFound(viewId);
        }

        req.ncSourceId = view.source_id;
        tableIdToCheck = viewById ? viewById.fk_model_id : view.id;

        markPersonalViewIfNeeded(req, view);
      } else if (
        formViewId ||
        gridViewId ||
        kanbanViewId ||
        galleryViewId ||
        calendarViewId ||
        mapViewId
      ) {
        const view = await View.get(
          context,
          formViewId ||
            gridViewId ||
            kanbanViewId ||
            galleryViewId ||
            calendarViewId ||
            mapViewId,
        );

        if (!view) {
          NcError.get(context).viewNotFound(
            formViewId ||
              gridViewId ||
              kanbanViewId ||
              galleryViewId ||
              calendarViewId ||
              mapViewId,
          );
        }

        req.ncSourceId = view.source_id;
        tableIdToCheck = view.fk_model_id;

        markPersonalViewIfNeeded(req, view);
      } else if (publicDataUuid) {
        const view = await View.getByUUID(context, publicDataUuid);

        if (!view) {
          NcError.get(context).viewNotFound(publicDataUuid);
        }

        shareViewType = view?.type;
        req.ncSourceId = view?.source_id;
      } else if (sharedViewUuid) {
        const view = await View.getByUUID(context, sharedViewUuid);

        if (!view) {
          NcError.get(context).viewNotFound(sharedViewUuid);
        }

        shareViewType = view.type;
        req.ncSourceId = view.source_id;
      } else if (sharedBaseUuid) {
        const base = await Base.getByUuid(context, sharedBaseUuid);

        if (!base) {
          NcError.get(context).baseNotFound(sharedBaseUuid);
        }
      } else if (hookId) {
        const hook = await Hook.get(context, hookId);

        if (!hook) {
          NcError.get(context).genericNotFound('Webhook', hookId);
        }

        req.ncSourceId = hook.source_id;
        tableIdToCheck = hook.fk_model_id;
      } else if (buttonColId) {
        const column = await Column.get(context, { colId: buttonColId });

        if (!column) {
          NcError.get(context).fieldNotFound(buttonColId);
        }

        req.ncSourceId = column.source_id;
        tableIdToCheck = column.fk_model_id;
      } else if (rowColorConditionId) {
        const rowColorCondition = await RowColorCondition.getById(
          context,
          rowColorConditionId,
        );

        if (!rowColorCondition) {
          NcError.get(context).genericNotFound(
            'Row color condition',
            rowColorConditionId,
          );
        }

        const view = await View.get(context, rowColorCondition.fk_view_id);
        req.ncSourceId = view.source_id;
        tableIdToCheck = view.fk_model_id;
      } else if (gridViewColumnId) {
        const gridViewColumn = await GridViewColumn.get(
          context,
          gridViewColumnId,
        );

        if (!gridViewColumn) {
          NcError.get(context).fieldNotFound(gridViewColumnId);
        }

        req.ncSourceId = gridViewColumn?.source_id;

        if (gridViewColumn?.fk_view_id) {
          view = await View.get(context, gridViewColumn.fk_view_id);
        }
      } else if (formViewColumnId) {
        const formViewColumn = await FormViewColumn.get(
          context,
          formViewColumnId,
        );

        if (!formViewColumn) {
          NcError.get(context).fieldNotFound(formViewColumnId);
        }

        req.ncSourceId = formViewColumn.source_id;

        if (formViewColumn?.fk_view_id) {
          view = await View.get(context, formViewColumn.fk_view_id);
        }
      } else if (galleryViewColumnId) {
        const galleryViewColumn = await GalleryViewColumn.get(
          context,
          galleryViewColumnId,
        );

        if (!galleryViewColumn) {
          NcError.get(context).fieldNotFound(galleryViewColumnId);
        }

        req.ncSourceId = galleryViewColumn.source_id;

        if (galleryViewColumn?.fk_view_id) {
          view = await View.get(context, galleryViewColumn.fk_view_id);
        }
      } else if (columnId) {
        const column = await Column.get(context, { colId: columnId });

        if (!column) {
          NcError.get(context).fieldNotFound(columnId);
        }

        req.ncSourceId = column.source_id;
        tableIdToCheck = column.fk_model_id;
      } else if (filterId) {
        const filter = await Filter.get(context, filterId);

        if (!filter) {
          NcError.genericNotFound('Filter', filterId);
        }

        const filterViewId = await resolveFilterViewId(context, filter);
        if (filterViewId) {
          view = await View.get(context, filterViewId);
        }

        req.ncSourceId = filter.source_id;
        tableIdToCheck = await resolveFilterTableId(context, filter);
      } else if (filterParentId) {
        const filter = await Filter.get(context, filterParentId);

        if (!filter) {
          NcError.genericNotFound('Filter', filterParentId);
        }

        const filterViewId = await resolveFilterViewId(context, filter);
        if (filterViewId) {
          view = await View.get(context, filterViewId);
        }

        req.ncSourceId = filter.source_id;
        tableIdToCheck = await resolveFilterTableId(context, filter);
      } else if (widgetId) {
        const widget = await Widget.get(context, widgetId);

        if (!widget) {
          NcError.widgetNotFound(widgetId);
        }
      } else if (sectionId) {
        const section = await ViewSection.get(context, sectionId);

        if (!section) {
          NcError.viewSectionNotFound(sectionId);
        }

        req.ncSourceId = section.source_id;
        tableIdToCheck = section.fk_model_id;
      } else if (baseSectionId) {
        // Base-level sections are base-scoped, so there is no source to pin.
        // This branch exists only to 404 an unknown id before the handler runs.
        const baseSection = await BaseSection.get(context, baseSectionId);

        if (!baseSection) {
          NcError.baseSectionNotFound(baseSectionId);
        }
      } else if (automationSectionId) {
        // Automation sections are base-scoped, so there is no source to pin.
        // This branch exists only to 404 an unknown id before the handler runs.
        const automationSection = await AutomationSection.get(
          context,
          automationSectionId,
        );

        if (!automationSection) {
          NcError.automationSectionNotFound(automationSectionId);
        }
      } else if (sortId) {
        const sort = await Sort.get(context, sortId);

        if (!sort) {
          NcError.genericNotFound('Sort', sortId);
        }

        if (sort.fk_view_id) {
          view = await View.get(context, sort.fk_view_id);
        }

        req.ncSourceId = sort.source_id;
        // A lookup field's sort has no view: check the lookup field's table.
        tableIdToCheck = await resolveSortTableId(context, sort);
      } else if (syncId) {
        const syncSource = await SyncSource.get(context, syncId);

        if (!syncSource) {
          NcError.genericNotFound('Sync Source', syncId);
        }

        req.ncSourceId = syncSource.source_id;
      } else if (extensionId) {
        const extension = await Extension.get(context, extensionId);

        if (!extension) {
          NcError.genericNotFound('Extension', extensionId);
        }
      }

      // The request's filter or sort is judged on its own view, whichever
      // branch above ran: the internal API also takes a tableId or viewId, and
      // those branches come first. A caller-chosen view must not stand in for
      // it, or a personal view would pass the owner gate.
      const childView = await resolveRequestChildView(context, {
        filterId: filterId || filterParentId,
        sortId,
      });
      if (childView !== undefined) {
        req[VIEW_KEY] = undefined;
        view = childView ?? undefined;
      } else if (!view && viewId) {
        // Routes carrying both :tableId and :viewId (nested v3) skip the viewId
        // branch above; resolve the view so the view gates still apply.
        const viewFromId = await View.get(context, viewId);
        if (viewFromId) {
          view = viewFromId;
        }
      }

      markPersonalViewIfNeeded(req, view);

      tableIdToCheck = await resolveRequestTable(
        context,
        tableIdToCheck ?? view?.fk_model_id,
        params,
        query,
      );
      if (tableIdToCheck) {
        req.context.ncTableId = tableIdToCheck;
      }

      if (publicDataUuid || sharedViewUuid || sharedBaseUuid) {
        req.context.is_public = true;
        req.context.access_source = resolveShareAccessSource(
          { publicDataUuid, sharedViewUuid, sharedBaseUuid },
          shareViewType,
        );
      }
    } else {
      await this.legacyExtractIds(req);
    }

    await this.additionalValidation({ req, res, next });

    next();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    // @Acl scope gates the default-workspace fallback in use() (undefined = no @Acl)
    req.ncAclScope = this.reflector.get<string>('scope', context.getHandler());
    await ncTrace.span('acl.extract-ids', null, () =>
      this.use(req, context.switchToHttp().getResponse(), () => {}),
    );
    return true;
  }

  // additional validation logic which can be overridden
  protected async additionalValidation(_param: {
    next: any;
    res: any;
    req: any;
  }) {
    // do nothing
  }

  protected async legacyExtractIds(req) {
    const { params } = req;
    let view;
    // Type of the view behind a share uuid, for the `access_source` refinement
    // where `req.context` is built. Deliberately NOT the `view` binding above:
    // that one feeds `markPersonalViewIfNeeded`, and attaching a locked or
    // personal view to an anonymous request would change its ACL evaluation.
    let shareViewType: ViewTypes | undefined;
    let tableIdToCheck: string | null = null; // Store table ID for permission check at the end

    const context = {
      workspace_id: RootScopes.BYPASS,
      base_id: RootScopes.BYPASS,
      api_version: getApiVersionFromUrl(req.route.path),
      socket_id: req.headers['xc-socket-id'],
      ...resolveRequestTimezones(req, getApiVersionFromUrl(req.route.path)),
    };
    req.ncApiVersion = context.api_version;
    req.ncSocketId = context.socket_id;

    // this is a special route for ws operations we pass 'nc' as base id
    // Route pattern, not `req.path`: Express also matches `/API/v2/internal`.
    const isInternalApi = !!req.route.path?.startsWith('/api/v2/internal');
    const isInternalWorkspaceScope = isInternalApi && params.baseId === 'nc';
    const isInternalOrgScope = isInternalApi && params.workspaceId === 'nc';

    // We don't extract ncBaseId here intentionally to keep single source of truth
    if (
      !(isInternalWorkspaceScope || isInternalOrgScope) &&
      (params.baseId || params.baseName)
    ) {
      // We only allow base id to be used for EE edition
      const base = await Base.get(context, params.baseId ?? params.baseName);

      if (!base) {
        NcError.get(context).baseNotFound(params.baseId ?? params.baseName);
      }

      if (params.tableId || params.modelId) {
        const model = await Model.getByIdOrName(
          {
            workspace_id: base.fk_workspace_id,
            base_id: base.id,
          },
          {
            id: params.tableId || params.modelId,
            base_id: base.id,
          },
        );
        if (!model) {
          NcError.get(context).tableNotFound(params.tableId || params.modelId);
        }

        // Extract table ID for permission check at the end — this branch owns
        // routes carrying both :baseId and :tableId, which the base-id arm of
        // the if/else chain below short-circuits before it can set this.
        tableIdToCheck = model.id;
      }
    }

    if (params.mcpTokenId) {
      const mcpToken = await MCPToken.get(context, params.mcpTokenId);
      if (!mcpToken) {
        NcError.get(context).genericNotFound('MCPToken', params.mcpTokenId);
      }

      if (mcpToken.base_id !== NO_SCOPE) {
        req.ncBaseId = mcpToken.base_id;
        req.ncWorkspaceId = mcpToken.fk_workspace_id;
      }
    } else if (
      params.baseId &&
      !(isInternalWorkspaceScope || isInternalOrgScope)
    ) {
      req.ncBaseId = params.baseId;
    } else if (params.integrationId) {
      const integration = await Integration.get(context, params.integrationId);
      if (!integration) {
        NcError.get(context).integrationNotFound(params.integrationId);
      }
      req.ncWorkspaceId = integration.fk_workspace_id;
    } else if (params.tableId || params.modelId) {
      const model = await Model.getByIdOrName(context, {
        id: params.tableId || params.modelId,
      });

      if (!model) {
        NcError.get(context).tableNotFound(params.tableId || params.modelId);
      }

      req.ncBaseId = model.base_id;
      req.ncSourceId = model.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = model.id;
    } else if (params.viewId) {
      view =
        (await View.get(context, params.viewId)) ||
        (await Model.get(context, params.viewId));

      if (!view) {
        NcError.get(context).viewNotFound(params.viewId);
      }

      req.ncBaseId = view.base_id;
      req.ncSourceId = view.source_id;

      // Extract table ID for permission check at the end. This slot also
      // resolves a Model (the `|| Model.get` above) — several data routes pass
      // a table id here — and a Model has no `fk_model_id`, so fall back to its
      // own id or the visibility gate never runs for those routes.
      tableIdToCheck = view?.fk_model_id ?? view?.id;
    } else if (
      params.formViewId ||
      params.gridViewId ||
      params.kanbanViewId ||
      params.galleryViewId ||
      params.calendarViewId ||
      params.mapViewId
    ) {
      view = await View.get(
        context,
        params.formViewId ||
          params.gridViewId ||
          params.kanbanViewId ||
          params.galleryViewId ||
          params.calendarViewId ||
          params.mapViewId,
      );

      if (!view) {
        NcError.get(context).viewNotFound(
          params.formViewId ||
            params.gridViewId ||
            params.kanbanViewId ||
            params.galleryViewId ||
            params.calendarViewId ||
            params.mapViewId,
        );
      }

      req.ncBaseId = view.base_id;
      req.ncSourceId = view.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = view?.fk_model_id;
    } else if (params.publicDataUuid) {
      const view = await View.getByUUID(context, req.params.publicDataUuid);

      if (!view) {
        NcError.get(context).viewNotFound(req.params.publicDataUuid);
      }

      shareViewType = view?.type;
      req.ncBaseId = view?.base_id;
      req.ncSourceId = view?.source_id;
    } else if (params.sharedViewUuid) {
      const view = await View.getByUUID(context, req.params.sharedViewUuid);

      if (!view) {
        NcError.get(context).viewNotFound(req.params.sharedViewUuid);
      }

      shareViewType = view.type;
      req.ncBaseId = view.base_id;
      req.ncSourceId = view.source_id;
    } else if (params.sharedBaseUuid) {
      const base = await Base.getByUuid(context, req.params.sharedBaseUuid);

      if (!base) {
        NcError.get(context).baseNotFound(req.params.sharedBaseUuid);
      }
      req.ncBaseId = base?.id;
    } else if (params.hookId) {
      const hook = await Hook.get(context, params.hookId);

      if (!hook) {
        NcError.get(context).genericNotFound('Webhook', params.hookId);
      }

      req.ncBaseId = hook.base_id;
      req.ncSourceId = hook.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = hook.fk_model_id;
    } else if (params.rowColorConditionId) {
      const rowColorCondition = await RowColorCondition.getById(
        context,
        params.rowColorConditionId,
      );

      if (!rowColorCondition) {
        NcError.get(context).genericNotFound(
          'Row color condition',
          params.rowColorConditionId,
        );
      }
      req.ncBaseId = rowColorCondition.base_id;

      view = await View.get(context, rowColorCondition.fk_view_id);
      req.ncSourceId = view.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = view?.fk_model_id;
    } else if (params.gridViewColumnId) {
      const gridViewColumn = await GridViewColumn.get(
        context,
        params.gridViewColumnId,
      );

      if (!gridViewColumn) {
        NcError.get(context).fieldNotFound(params.gridViewColumnId);
      }

      if (gridViewColumn.fk_view_id) {
        view = await View.get(context, gridViewColumn.fk_view_id);
      }

      req.ncBaseId = gridViewColumn?.base_id;
      req.ncSourceId = gridViewColumn?.source_id;

      // Extract table ID for permission check at the end
      if (view?.fk_model_id) {
        tableIdToCheck = view.fk_model_id;
      }
    } else if (params.formViewColumnId) {
      const formViewColumn = await FormViewColumn.get(
        context,
        params.formViewColumnId,
      );

      if (!formViewColumn) {
        NcError.get(context).fieldNotFound(params.formViewColumnId);
      }

      if (formViewColumn.fk_view_id) {
        view = await View.get(context, formViewColumn.fk_view_id);
      }

      req.ncBaseId = formViewColumn.base_id;
      req.ncSourceId = formViewColumn.source_id;

      // Extract table ID for permission check at the end
      if (view?.fk_model_id) {
        tableIdToCheck = view.fk_model_id;
      }
    } else if (params.galleryViewColumnId) {
      const galleryViewColumn = await GalleryViewColumn.get(
        context,
        params.galleryViewColumnId,
      );

      if (!galleryViewColumn) {
        NcError.get(context).fieldNotFound(params.galleryViewColumnId);
      }

      if (galleryViewColumn.fk_view_id) {
        view = await View.get(context, galleryViewColumn.fk_view_id);
      }

      req.ncBaseId = galleryViewColumn.base_id;
      req.ncSourceId = galleryViewColumn.source_id;

      // Extract table ID for permission check at the end
      if (view?.fk_model_id) {
        tableIdToCheck = view.fk_model_id;
      }
    } else if (params.columnId) {
      const column = await Column.get(context, { colId: params.columnId });

      if (!column) {
        NcError.get(context).fieldNotFound(params.columnId);
      }

      req.ncBaseId = column.base_id;
      req.ncSourceId = column.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = column.fk_model_id;
    } else if (params.filterId) {
      const filter = await Filter.get(context, params.filterId);

      if (!filter) {
        NcError.genericNotFound('Filter', params.filterId);
      }

      const filterViewId = await resolveFilterViewId(context, filter);
      if (filterViewId) {
        view = await View.get(context, filterViewId);
      }

      req.ncBaseId = filter.base_id;
      req.ncSourceId = filter.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = await resolveFilterTableId(context, filter);
    } else if (params.filterParentId) {
      const filter = await Filter.get(context, params.filterParentId);

      if (!filter) {
        NcError.genericNotFound('Filter', params.filterParentId);
      }

      const filterViewId = await resolveFilterViewId(context, filter);
      if (filterViewId) {
        view = await View.get(context, filterViewId);
      }

      req.ncBaseId = filter.base_id;
      req.ncSourceId = filter.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = await resolveFilterTableId(context, filter);
    } else if (params.widgetId) {
      const widget = await Widget.get(context, params.widgetId);

      if (!widget) {
        NcError.widgetNotFound(params.widgetId);
      }

      req.ncBaseId = widget.base_id;
    } else if (params.sectionId) {
      const section = await ViewSection.get(context, params.sectionId);

      if (!section) {
        NcError.viewSectionNotFound(params.sectionId);
      }

      req.ncBaseId = section.base_id;
      req.ncSourceId = section.source_id;

      if (section.fk_model_id) {
        tableIdToCheck = section.fk_model_id;
      }
    } else if (params.sortId) {
      const sort = await Sort.get(context, params.sortId);

      if (!sort) {
        NcError.genericNotFound('Sort', params.sortId);
      }

      if (sort.fk_view_id) {
        view = await View.get(context, sort.fk_view_id);
      }

      req.ncBaseId = sort.base_id;
      req.ncSourceId = sort.source_id;

      // Extract table ID for permission check at the end. A lookup field's
      // sort has no view: check the lookup field's table.
      tableIdToCheck = await resolveSortTableId(context, sort);
    } else if (params.syncId) {
      const syncSource = await SyncSource.get(context, req.params.syncId);

      if (!syncSource) {
        NcError.genericNotFound('Sync Source', req.params.syncId);
      }

      req.ncBaseId = syncSource.base_id;
      req.ncSourceId = syncSource.source_id;
    } else if (params.extensionId) {
      const extension = await Extension.get(context, req.params.extensionId);

      if (!extension) {
        NcError.genericNotFound('Extension', req.params.extensionId);
      }

      req.ncBaseId = extension.base_id;
    }
    // extract fk_model_id from query params only if it's audit post or comments post, get, patch, delete endpoint
    else if (
      ['/api/v1/db/meta/comments', '/api/v2/meta/comments'].some(
        (auditInsertOrUpdatePath) => req.route.path === auditInsertOrUpdatePath,
      ) &&
      req.method === 'POST' &&
      req.body?.fk_model_id
    ) {
      const model = await Model.getByIdOrName(context, {
        id: req.body.fk_model_id,
      });

      if (!model) {
        NcError.get(context).tableNotFound(req.body.fk_model_id);
      }

      req.ncBaseId = model.base_id;
      req.ncSourceId = model.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = model.id;
    } else if (
      [
        '/api/v2/meta/comments/count',
        '/api/v1/db/meta/comments/count',
        '/api/v2/meta/comments',
        '/api/v1/db/meta/comments',
      ].some((auditReadPath) => req.route.path === auditReadPath) &&
      req.method === 'GET' &&
      req.query.fk_model_id
    ) {
      const model = await Model.getByIdOrName(context, {
        id: req.query?.fk_model_id,
      });

      if (!model) {
        NcError.get(context).tableNotFound(req.query?.fk_model_id);
      }

      req.ncBaseId = model.base_id;
      req.ncSourceId = model.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = model.id;
    } else if (
      [
        '/api/v1/db/meta/comment/:commentId',
        '/api/v2/meta/comment/:commentId',
        '/api/v1/db/meta/comment/:commentId/resolve',
        '/api/v2/meta/comment/:commentId/resolve',
      ].some((auditPatchPath) => req.route.path === auditPatchPath) &&
      (req.method === 'PATCH' ||
        req.method === 'DELETE' ||
        req.method === 'POST') &&
      req.params.commentId
    ) {
      const audit = await Comment.get(context, params.commentId);

      if (!audit) {
        NcError.genericNotFound('Comment', params.commentId);
      }

      req.ncBaseId = audit.base_id;
      req.ncSourceId = audit.source_id;

      // Extract table ID for permission check at the end
      tableIdToCheck = audit.fk_model_id;
    }
    // extract base id from query params only if it's userMe endpoint
    else if (
      ['/auth/user/me', '/api/v1/db/auth/user/me', '/api/v1/auth/user/me'].some(
        (userMePath) => req.route.path === userMePath,
      ) &&
      (req.query.base_id || req.query.workspace_id)
    ) {
      // use base to get workspace id if base id is provided
      if (req.query.base_id) {
        req.ncBaseId = req.query.base_id;
      } else {
        req.ncWorkspaceId = req.query.workspace_id;
      }
    }

    // todo:  verify all scenarios
    // extract workspace id based on request path params or
    // extract base id based on request path params
    if (
      (params.baseId || params.baseName) &&
      !req.ncBaseId &&
      !(isInternalWorkspaceScope || isInternalOrgScope)
    ) {
      // we expect project_name to be id for EE
      const base = await Base.get(context, params.baseId ?? params.baseName);
      if (base) {
        req.ncBaseId = base.id;
        req.ncWorkspaceId = (base as Base).fk_workspace_id;

        if (req.params.tableName) {
          // extract model and then source id from model
          const model = await Model.getByAliasOrId(context, {
            base_id: base.id,
            aliasOrId: req.params.tableName,
          });

          if (!model) {
            NcError.get(context).tableNotFound(req.params.tableName);
          }

          req.ncSourceId = model?.source_id;

          // Extract table ID for permission check at the end — the whole
          // /:baseName/:tableName alias family resolves its model here and
          // never set this, so the visibility gate never ran for it.
          tableIdToCheck = model?.id;
        }
      } else {
        NcError.baseNotFound(params.baseId ?? params.baseName);
      }
    } else if (
      req.ncBaseId &&
      !(isInternalWorkspaceScope || isInternalOrgScope)
    ) {
      const base = await Base.get(context, req.ncBaseId);
      if (base) {
        req.ncWorkspaceId = (base as Base).fk_workspace_id;
      } else {
        NcError.baseNotFound(req.ncBaseId);
      }
    } else if (req.params.workspaceId && !isInternalOrgScope) {
      req.ncWorkspaceId = req.params.workspaceId;
    } else if (req.params.workspaceOrOrgId) {
      const workspace = await Workspace.get(req.params.workspaceOrOrgId);

      if (workspace) {
        req.ncWorkspaceId = workspace.id;
        req.ncWorkspace = workspace;
      } else {
        req.ncOrgId = req.params.workspaceOrOrgId;
      }
    }
    // extract workspace id from body only if it's base create endpoint
    else if (
      ['/api/v2/meta/bases', '/api/v1/db/meta/projects'].some(
        (baseCreatePath) => req.route.path === baseCreatePath,
      ) &&
      req.method === 'POST' &&
      req.body.fk_workspace_id
    ) {
      req.ncWorkspaceId = req.body.fk_workspace_id;
    }

    // if integration list endpoint is called with baseId, then extract baseId if it's valid
    if (
      req.route.path === '/api/v2/meta/workspaces/:workspaceId/integrations' &&
      req.method === 'GET' &&
      req.query.baseId
    ) {
      // check if baseId is valid and under the workspace
      const base = await Base.get(context, req.query.baseId);
      if (!base || base.fk_workspace_id !== req.ncWorkspaceId) {
        NcError.baseNotFound(req.query.baseId);
      }
      req.ncBaseId = base.id;
    }

    // The request's filter or sort is judged on its own view, whichever
    // branch above ran: the internal API also takes a tableId or viewId, and
    // those branches come first. A caller-chosen view must not stand in for
    // it, or a personal view would pass the owner gate.
    const childView = await resolveRequestChildView(context, {
      filterId: params.filterId || params.filterParentId || req.query.filterId,
      sortId: params.sortId || req.query.sortId,
    });
    if (childView !== undefined) {
      req[VIEW_KEY] = undefined;
      view = childView ?? undefined;
    } else if (!view && (params.viewId || req.query.viewId)) {
      // When viewId is present but wasn't the primary entity in the if-else
      // chain (e.g., internal API with viewId/filterId/sortId/viewColumnId
      // in query params), extract the view for personal-view permission checks.
      const viewFromId = await View.get(
        context,
        params.viewId || req.query.viewId,
      );
      if (viewFromId instanceof View) {
        view = viewFromId;
      }
    }

    markPersonalViewIfNeeded(req, view);

    // Workspace/base routes with no resolved workspace fall back to the default
    // one so their ACL resolves; org/no-scope routes stay above workspace.
    if (
      !req.ncWorkspaceId &&
      (req.ncAclScope === 'workspace' || req.ncAclScope === 'base')
    ) {
      req.ncWorkspaceId = Noco.ncDefaultWorkspaceId;
    }

    req.context = {
      org_id: req.ncOrgId,
      workspace_id: req.ncWorkspaceId,
      base_id: req.ncBaseId,
      api_version: context.api_version,
      socket_id: req.headers['xc-socket-id'],
      tab_id: req.ncTabId,
      nc_site_url: req.ncSiteUrl,
      timezone: context.timezone,
      readTimezone: context.readTimezone,
      is_api_token: req.user?.is_api_token,
      permissions: [],
      ...(params.publicDataUuid ||
      params.sharedViewUuid ||
      params.sharedBaseUuid
        ? {
            is_public: true,
            access_source: resolveShareAccessSource(params, shareViewType),
          }
        : {}),
    };

    if (tableIdToCheck) {
      await resolveRequestTable(context, tableIdToCheck, params, req.query);
    }

    // Store table ID to check in context for ACL middleware to perform table visibility check
    if (tableIdToCheck) {
      req.context.ncTableId = tableIdToCheck;
    }
  }
}

// todo: refactor and move scope name to enum
function getUserRoleForScope(user: any, scope: string) {
  if (scope === 'workspace') {
    return user?.workspace_roles;
  } else if (scope === 'base') {
    return user?.base_roles;
  } else if (scope === 'cloud-org') {
    return user?.org_roles;
  } else if (scope === 'org') {
    return user?.roles;
  }
}

@Injectable()
export class AclMiddleware implements NestInterceptor {
  constructor(
    private reflector: Reflector,
    private jwtStrategy: JwtStrategy,
  ) {}

  async aclFn(
    permissionName: string,
    {
      scope = 'base',
      allowedRoles,
      blockApiTokenAccess,
      blockOAuthTokenAccess,
      blockPublicBaseAccess,
      extendedScope,
    }: {
      scope?: string;
      allowedRoles?: (OrgUserRoles | string)[];
      blockApiTokenAccess?: boolean;
      blockOAuthTokenAccess?: boolean;
      blockPublicBaseAccess?: boolean;
      extendedScope?: string;
    } = {},
    context: ExecutionContext,
    req,
  ) {
    // if user is not defined then run GlobalGuard
    // it's to take care if we are missing @UseGuards(GlobalGuard) in controller
    // todo: later we can move guard part to this middleware or add where it's missing
    if (!req.user) {
      try {
        const guard = new GlobalGuard(this.jwtStrategy);
        await guard.canActivate(context);
      } catch (e) {
        console.log(e);
      }
    }

    if (!req.user?.isAuthorized) {
      NcError.unauthorized('Invalid token');
    }

    if (req.user?.isPublicBase && req.context) {
      req.context.is_public = true;
      // `xc-shared-base-id`: BaseViewStrategy resolved it into a pseudo-user, so
      // the request took the authenticated routes, not the share-uuid branch.
      req.context.access_source = NcAccessSource.SHARED_BASE;
    }

    // Block non-owners from modifying filters/sorts on someone else's personal view
    if (
      req[VIEW_KEY]?.lock_type === ViewLockType.Personal &&
      req[VIEW_KEY].owned_by !== req.user?.id &&
      personalViewOwnerOnlyOps.includes(permissionName)
    ) {
      NcError.forbidden('Unauthorized access');
    }

    const isPersonalViewOwner = checkIsPersonalViewOwner(req);

    // For editors: restrict filter/sort/view-management operations to personal views they own
    const userBaseRoles = extractRolesObj(req.user?.base_roles);
    const isEditor =
      userBaseRoles?.[ProjectRoles.EDITOR] &&
      !userBaseRoles?.[ProjectRoles.CREATOR] &&
      !userBaseRoles?.[ProjectRoles.OWNER];

    // This gate applies ONLY when the view is a personal view: editors can
    // perform sort/filter/view-column/layout ops on collaborative views (ACL
    // already grants them the permission) but are restricted on:
    //   - personal views they don't own
    //   - locked views (creator+ only)
    // On collaborative views VIEW_KEY is unset → the check short-circuits
    // and the caller proceeds to the normal role-based ACL check.
    if (
      isEditor &&
      editorPersonalViewOnlyPermissions.includes(permissionName) &&
      ((req[VIEW_KEY]?.lock_type === ViewLockType.Personal &&
        !isPersonalViewOwner) ||
        req[VIEW_KEY]?.lock_type === ViewLockType.Locked)
    ) {
      NcError.forbidden('Unauthorized access');
    }

    const userScopeRole = getUserRoleForScope(req.user, scope);
    // extendedScope is used to allow access based on extended scope in which permission is prefixed with scope name and separated by underscore
    const extendedScopeRoles =
      extendedScope && getUserRoleForScope(req.user, extendedScope);
    if (!userScopeRole && !extendedScopeRoles) {
      NcError.forbidden('Unauthorized access');
    }

    const roles: Record<string, boolean> = extractRolesObj(userScopeRole);

    if (req?.user?.is_api_token && blockApiTokenAccess) {
      NcError.apiTokenNotAllowed();
    }

    if (isApiTokenBaseScopeViolation(req, scope)) {
      NcError.apiTokenNotAllowed();
    }

    if (req?.user?.is_oauth_token && blockOAuthTokenAccess) {
      NcError.forbidden('Not allowed for OAuth token');
    }

    if (req?.user?.isPublicBase && blockPublicBaseAccess) {
      NcError.forbidden('Not allowed for shared base');
    }

    if (
      ![extendedScopeRoles, roles].some(
        (roles) =>
          roles &&
          (roles?.creator ||
            roles?.owner ||
            roles?.editor ||
            roles?.viewer ||
            roles?.commenter ||
            roles?.['no-access'] ||
            roles?.[WorkspaceUserRoles.OWNER] ||
            roles?.[WorkspaceUserRoles.CREATOR] ||
            roles?.[WorkspaceUserRoles.EDITOR] ||
            roles?.[WorkspaceUserRoles.VIEWER] ||
            roles?.[WorkspaceUserRoles.COMMENTER] ||
            roles?.[WorkspaceUserRoles.NO_ACCESS] ||
            roles?.[ProjectRoles.APP_USER] ||
            roles?.[OrgUserRoles.SUPER_ADMIN] ||
            roles?.[OrgUserRoles.CREATOR] ||
            roles?.[OrgUserRoles.VIEWER] ||
            roles?.[CloudOrgUserRoles.CREATOR] ||
            roles?.[CloudOrgUserRoles.VIEWER] ||
            roles?.[CloudOrgUserRoles.OWNER]),
      )
    ) {
      NcError.unauthorized('Unauthorized access');
    }
    // todo : verify user have access to base or not

    // `allowedRoles` narrows the role table for a route; it never widens it.
    if (
      allowedRoles?.length &&
      !allowedRoles.some(
        (role) => roles?.[role] || extractRolesObj(extendedScopeRoles)?.[role],
      )
    ) {
      NcError.forbidden(
        generateReadablePermissionErr(
          permissionName,
          roles ?? extendedScopeRoles,
          scope,
        ),
      );
    }

    // if user have no access role and trying to remove self from workspace then allow it
    const isUserWithNoAccessLeavingWorkspace =
      permissionName === 'workspaceUserDelete' &&
      req.method === 'DELETE' &&
      req.user?.workspace_roles?.[WorkspaceUserRoles.NO_ACCESS] &&
      req.params?.workspaceId &&
      req.params?.workspaceUserId &&
      req.params?.workspaceUserId === req.user?.id;

    const isPersonalViewOwnerAllowed =
      isPersonalViewOwner &&
      personalViewOwnerAllowedPermissions.includes(permissionName);

    const isAllowed =
      isPersonalViewOwnerAllowed ||
      (roles &&
        Object.entries(roles).some(([name, hasRole]) => {
          return (
            hasRole &&
            roleAllowsPermission(rolePermissions[name], permissionName)
          );
        })) ||
      // extendedScope is used to allow access based on extended scope in which permission is prefixed with scope name and separated by underscore
      (extendedScopeRoles &&
        Object.entries(extendedScopeRoles).some(([name, hasRole]) => {
          return (
            hasRole &&
            roleAllowsPermission(
              rolePermissions[name],
              scope + '_' + permissionName,
            )
          );
        })) ||
      isUserWithNoAccessLeavingWorkspace;
    if (!isAllowed) {
      NcError.forbidden(
        generateReadablePermissionErr(
          permissionName,
          roles ?? extendedScopeRoles,
          scope,
        ),
        // Stable tag for clients; the message is prose.
        { details: { permissionName } },
      );

      // NcError.forbidden(
      //   `${permissionName} - ${getRolesLabels(
      //     Object.keys(roles).filter((k) => roles[k]),
      //   )} : Not allowed`,
      // );
    }

    // Per-view role visibility, applied to routes that resolve a table or view
    // by id. `ncTableId` was being stored for exactly this check but nothing
    // consumed it, so hiding every view only removed the table from the list.
    if (
      req.context?.ncTableId &&
      req.user &&
      !isServiceUser(req.user) &&
      req.ncBaseId &&
      !(await memoTableVisibility(req, req.context.ncTableId, roles, () =>
        hasModelRoleVisibilityAccess(req.context, req.context.ncTableId, roles),
      ))
    ) {
      // 404, not 403 — matches `getTableWithAccessibleViews` and keeps the id
      // from confirming that a hidden table exists.
      NcError.get(req.context).tableNotFound(req.context.ncTableId);
    }

    if (req.context?.ncTableId && req.user && !isServiceUser(req.user)) {
      await assertLinkPickerColumnOfTable(req, permissionName);
    }

    // check if permission have source level permission restriction
    // 1. Check if it's present in the source restriction list
    // 2. If present, check if write permission is allowed
    if (
      sourceRestrictions[SourceRestriction.SCHEMA_READONLY][permissionName] ||
      sourceRestrictions[SourceRestriction.DATA_READONLY][permissionName]
    ) {
      let source: Source;

      // if tableCreate and source ID is empty, then extract the default source from base
      if (!req.ncSourceId && req.ncBaseId && permissionName === 'tableCreate') {
        const sources = await Source.list(req.context, {
          baseId: req.ncBaseId,
        });
        if (req.params.sourceId) {
          source = sources.find((s) => s.id === req.params.sourceId);
        } else {
          source = sources.find((s) => s.isMeta()) || sources[0];
        }
      } else if (req.ncSourceId) {
        source = await Source.get(req.context, req.ncSourceId);
      }

      // todo: replace with better error and this is not an expected error
      if (!source) {
        NcError.notFound('Source not found or source id not extracted');
      }

      if (
        source.is_schema_readonly &&
        sourceRestrictions[SourceRestriction.SCHEMA_READONLY][permissionName]
      ) {
        NcError.sourceMetaReadOnly(source.alias);
      }

      if (
        source.is_data_readonly &&
        sourceRestrictions[SourceRestriction.DATA_READONLY][permissionName]
      ) {
        NcError.sourceDataReadOnly(source.alias);
      }
    }

    if (req.context) {
      req.context.is_api_token = req.user.is_api_token;
    }
  }

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const permissionName = this.reflector.get<string>(
      'permission',
      context.getHandler(),
    );
    const allowedRoles = this.reflector.get<(OrgUserRoles | string)[]>(
      'allowedRoles',
      context.getHandler(),
    );
    const blockApiTokenAccess = this.reflector.get<boolean>(
      'blockApiTokenAccess',
      context.getHandler(),
    );
    const blockOAuthTokenAccess = this.reflector.get<boolean>(
      'blockOAuthTokenAccess',
      context.getHandler(),
    );
    const blockPublicBaseAccess = this.reflector.get<boolean>(
      'blockPublicBaseAccess',
      context.getHandler(),
    );
    const scope = this.reflector.get<string>('scope', context.getHandler());
    const extendedScope = this.reflector.get<string>(
      'extendedScope',
      context.getHandler(),
    );

    const req = context.switchToHttp().getRequest();

    await this.aclFn(
      permissionName,
      {
        scope,
        allowedRoles,
        blockApiTokenAccess,
        blockOAuthTokenAccess,
        blockPublicBaseAccess,
        extendedScope,
      },
      context,
      req,
    );

    return next.handle().pipe(
      map((data) => {
        return data;
      }),
    );
  }
}

export const Acl =
  (
    permissionName: string,
    {
      scope = 'base',
      allowedRoles,
      blockApiTokenAccess,
      blockOAuthTokenAccess,
      blockPublicBaseAccess,
      extendedScope,
    }: {
      scope?: string;
      allowedRoles?: (OrgUserRoles | string)[];
      blockApiTokenAccess?: boolean;
      blockOAuthTokenAccess?: boolean;
      blockPublicBaseAccess?: boolean;
      extendedScope?: string;
    } = {},
  ) =>
  (target: any, key?: string, descriptor?: PropertyDescriptor) => {
    SetMetadata('permission', permissionName)(target, key, descriptor);
    SetMetadata('scope', scope)(target, key, descriptor);
    // extendedScope is used to allow access based on extended scope in which permission is prefixed with scope name and separated by underscore
    SetMetadata('extendedScope', extendedScope)(target, key, descriptor);
    SetMetadata('allowedRoles', allowedRoles)(target, key, descriptor);
    SetMetadata('blockApiTokenAccess', blockApiTokenAccess)(
      target,
      key,
      descriptor,
    );
    SetMetadata('blockOAuthTokenAccess', blockOAuthTokenAccess)(
      target,
      key,
      descriptor,
    );
    SetMetadata('blockPublicBaseAccess', blockPublicBaseAccess)(
      target,
      key,
      descriptor,
    );
    UseInterceptors(AclMiddleware)(target, key, descriptor);
  };
