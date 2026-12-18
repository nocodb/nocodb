import type { AgentRoleCap, UserType } from 'nocodb-sdk';
import type { NcContext } from '~/interface/config';
declare module 'express-serve-static-core' {
  interface Request {
    context: NcContext;
    ncWorkspaceId?: string;
    // @Acl scope of the matched route; gates the default-workspace fallback
    ncAclScope?: string;
    // @Acl permission of the matched route; lets token auth exempt discovery ops
    ncAclPermission?: string;
    ncBaseId?: string;
    // `base_id` of the legacy API token authenticating this request, if any
    ncApiTokenBaseId?: string | null;
    // A scoped API token none of whose scopes match this request.
    ncApiTokenUnscoped?: boolean;
    user: UserType & {
      base_roles?: Record<string, boolean>;
      workspace_roles?: Record<string, boolean>;
      provider?: string;
      direct_teams?: { team_id: string; path: string }[];
      is_agent?: boolean;
      acting_agent?: {
        id: string;
        title: string;
        role_cap?: AgentRoleCap | null;
      };
      agent_chain_depth?: number;
    };
    ncSiteUrl: string;
    clientIp: string;
    dashboardUrl: string;
    // Set by AppOriginMiddleware when the request Host is an app origin —
    // `<slug>.<NC_APPS_BASE_DOMAIN>` or a registered custom domain. Carries the
    // resolved app identity so the invoke/auth controller (B-3 / C-2) never
    // reads it from request input. `origin` is the serving origin of THIS
    // request's host (scheme://host), the value session `aud` and the invoke
    // CSRF origin check are pinned to.
    ncAppOrigin?: {
      slug: string;
      appId: string;
      baseId: string;
      fkWorkspaceId: string;
      origin: string;
    };
  }
}
