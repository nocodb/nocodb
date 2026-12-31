import { extractRolesObj, OrgUserRoles } from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import rolePermissions from '~/utils/acl';
import { roleAllowsPermission } from '~/helpers/roleAllowsPermission';
import { isReplay } from '~/helpers/replayScope';
import { NcError } from '~/helpers/catchError';

/** Whether the caller's base roles (or super admin) grant `permission`. */
export function userHasBasePermission(
  req: Pick<NcRequest, 'user'> | undefined,
  permission: string,
): boolean {
  if (extractRolesObj(req?.user?.roles)?.[OrgUserRoles.SUPER_ADMIN]) {
    return true;
  }
  const roles = extractRolesObj(req?.user?.base_roles) ?? {};
  return Object.entries(roles).some(
    ([role, has]) =>
      has && roleAllowsPermission(rolePermissions[role], permission),
  );
}

/**
 * Refuses a caller who lacks `permission` on the base, and any shared-base
 * visitor. For services reached through generic routes whose route-level
 * permission is broader than the entity's owner allows.
 *
 * Requests without a user (internal jobs) are not checked, as with the view
 * lock. Neither are replays (undo/redo, environment promote): they re-apply
 * an authorised change and may carry no roles.
 */
export function assertBasePermission(
  context: NcContext,
  req: Pick<NcRequest, 'user'> | undefined,
  permission: string,
) {
  if (!req?.user || isReplay()) return;
  if (
    (req.user as { isPublicBase?: boolean }).isPublicBase ||
    !userHasBasePermission(req, permission)
  ) {
    NcError.get(context).forbidden('Unauthorized access');
  }
}
