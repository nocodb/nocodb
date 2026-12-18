import { extractRolesObj } from 'nocodb-sdk';
import type { FileImportOptions, FileImportSheet } from 'nocodb-sdk';
import type { NcContext } from '~/interface/config';
import type { DataImportJobData } from '~/interface/Jobs';
import { NcError } from '~/helpers/catchError';
import { roleAllowsPermission } from '~/helpers/roleAllowsPermission';
import rolePermissions, { generateReadablePermissionErr } from '~/utils/acl';

// The import is an Editor permission, but a new table or field from it needs
// the same role as the tables and fields APIs.
export function assertImportSchemaPermission(
  context: NcContext,
  params: {
    sheets?: FileImportSheet[];
    options?: FileImportOptions;
    user?: { base_roles?: string | Record<string, boolean> | null };
    scope?: DataImportJobData['scope'];
  },
) {
  const { sheets, options, user, scope } = params;

  let permissionName: 'tableCreate' | 'columnAdd' | undefined;
  if (!options?.importDataOnly) {
    permissionName = 'tableCreate';
  } else if (
    // A scoped import skips createColumn mappings.
    !scope &&
    sheets?.some((s) =>
      s?.columnMapping?.some((m) => m?.enabled && m?.createColumn),
    )
  ) {
    permissionName = 'columnAdd';
  }
  if (!permissionName) return;

  const roles = extractRolesObj(user?.base_roles) ?? {};
  const allowed = Object.entries(roles).some(
    ([name, hasRole]) =>
      hasRole && roleAllowsPermission(rolePermissions[name], permissionName),
  );
  if (allowed) return;

  NcError.get(context).forbidden(
    generateReadablePermissionErr(permissionName, roles, 'base'),
    { details: { permissionName } },
  );
}
