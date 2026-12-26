import type { BoolType } from 'nocodb-sdk';
import type { NcContext } from '~/interface/config';
import { NcError } from '~/helpers/catchError';
import { resolveAccessBaseId } from '~/helpers/environmentGuards';
import { Integration, IntegrationLink } from '~/models';
import Noco from '~/Noco';

/**
 * A private integration's decrypted connection config may only be read or
 * cloned by its creator. Mirrors the ownership check in
 * base-integrations.service.ts.
 *
 * @returns true when access must be denied.
 */
export function isPrivateIntegrationForbidden(
  isPrivate: boolean | null | undefined,
  createdBy: string | null | undefined,
  userId: string | null | undefined,
): boolean {
  if (!isPrivate) return false;
  return createdBy !== userId;
}

/** Someone else's private integration; fails closed without a user. */
export function isPrivateToOtherUser(
  integration:
    | Pick<Integration, 'is_private' | 'created_by'>
    | null
    | undefined,
  userId: string | null | undefined,
): boolean {
  return (
    !!integration &&
    isPrivateIntegrationForbidden(
      !!integration.is_private,
      integration.created_by,
      userId,
    )
  );
}

type BaseAvailabilityIntegration = Pick<Integration, 'id' | 'is_restricted'> & {
  is_global?: BoolType;
};

/**
 * A restricted integration may be used only in a base linked to it.
 * `baseId` null is a base being created, which has no links yet.
 * Mirrors the availability check in base-integrations.service.ts.
 */
export async function isIntegrationAvailableToBase(
  context: Pick<NcContext, 'workspace_id' | 'api_version'>,
  integration: BaseAvailabilityIntegration,
  baseId: string | null,
  ncMeta = Noco.ncMeta,
): Promise<boolean> {
  if (!integration.is_restricted || integration.is_global) return true;
  if (!baseId) return false;

  const baseContext: NcContext = {
    workspace_id: context.workspace_id,
    base_id: baseId,
    api_version: context.api_version,
  };
  return IntegrationLink.isAvailable(
    baseContext,
    {
      fk_integration_id: integration.id,
      base_id: await resolveAccessBaseId(baseContext, baseId),
      is_restricted: true,
    },
    ncMeta,
  );
}

/** Bad request unless the integration is available to `baseId`. */
export async function assertIntegrationAvailableToBase(
  context: Pick<NcContext, 'workspace_id' | 'api_version'>,
  integration: BaseAvailabilityIntegration,
  baseId: string | null,
  ncMeta = Noco.ncMeta,
): Promise<void> {
  if (await isIntegrationAvailableToBase(context, integration, baseId, ncMeta))
    return;

  NcError.get(context).badRequest('Integration is not available to this base.');
}

/**
 * Resolves a client-supplied integration id for a source to reference: it
 * must belong to the caller's workspace and not be someone else's private one.
 * Not-found either way, so the id's existence is not confirmed. It must also
 * be available to `baseId` (see assertIntegrationAvailableToBase).
 */
export async function getIntegrationForSource(
  context: Pick<NcContext, 'workspace_id' | 'api_version'>,
  integrationId: string,
  userId: string | null | undefined,
  baseId: string | null,
): Promise<Integration> {
  const integration = await Integration.get(context, integrationId);

  if (
    !integration ||
    (integration.fk_workspace_id &&
      context.workspace_id &&
      integration.fk_workspace_id !== context.workspace_id) ||
    isPrivateIntegrationForbidden(
      !!integration.is_private,
      integration.created_by,
      userId,
    )
  ) {
    NcError.get(context).integrationNotFound(integrationId);
  }

  await assertIntegrationAvailableToBase(context, integration, baseId);

  return integration;
}

/**
 * Resolves an integration a request is about to use with its stored
 * credentials. Someone else's private one is not-found, as on the read paths.
 */
export async function getIntegrationForUse(
  context: Pick<NcContext, 'workspace_id' | 'api_version'>,
  integrationId: string,
  userId: string | null | undefined,
): Promise<Integration> {
  const integration = await Integration.get(context, integrationId);

  if (!integration || isPrivateToOtherUser(integration, userId)) {
    NcError.get(context).integrationNotFound(integrationId);
  }

  return integration;
}
