import type { ViewType } from 'nocodb-sdk'

/** Table syncs are EE: see `ee/composables/useSharePasswordSyncWarning.ts`. */
export function useSharePasswordSyncWarning() {
  return async (_view: ViewType, _meta: { workspaceId: string; baseId: string }, _removing = false): Promise<boolean> => true
}
