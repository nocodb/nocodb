import { Injectable } from '@nestjs/common';
import { AppEvents, extractRolesObj, OrgUserRoles } from 'nocodb-sdk';
import type { User } from '~/models';
import type { ApiTokenReqType } from 'nocodb-sdk';
import type { NcRequest } from '~/interface/config';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { emitAbuseSignal } from '~/helpers/abuseSignals';
import { NcError } from '~/helpers/catchError';
import { validatePayload } from '~/helpers';
import { ApiToken } from '~/models';
import { withParsedIpAllowlist } from '~/helpers/ipAllowlist';

@Injectable()
export class ApiTokensService {
  constructor(protected readonly appHooksService: AppHooksService) {}

  async apiTokenList(param: { userId: string; req: NcRequest }) {
    // Check if user logged in via SSO
    const ssoClientId = (param.req.user as any)?.extra?.sso_client_id;

    // SSO sessions see SSO and normal tokens; others only non-SSO tokens.
    const tokens = ssoClientId
      ? await ApiToken.list(param.userId)
      : await ApiToken.listForNonSsoUser(param.userId);

    return withParsedIpAllowlist(tokens);
  }
  async apiTokenCreate(param: {
    userId: string;
    tokenBody: ApiTokenReqType;
    req: NcRequest;
    baseId?: string;
  }) {
    validatePayload(
      'swagger.json#/components/schemas/ApiTokenReq',
      param.tokenBody,
    );

    // Get SSO client ID if user logged in via SSO
    const ssoClientId = (param.req.user as any)?.extra?.sso_client_id;

    param.tokenBody.description = param.tokenBody.description?.trim();
    const token = await ApiToken.insert({
      ...param.tokenBody,
      fk_user_id: param.userId,
      fk_sso_client_id: ssoClientId || null,
      // Confine the token to the base it was created under. Account-wide
      // creation (org-tokens.controller) leaves this undefined → null.
      base_id: param.baseId ?? null,
    });

    this.appHooksService.emit(AppEvents.API_TOKEN_CREATE, {
      userId: param.userId,
      tokenTitle: param.tokenBody.description,
      tokenId: token.id,
      req: param.req,
    });

    return token;
  }

  async apiTokenDelete(param: { tokenId: string; user: User; req: NcRequest }) {
    const apiToken = await ApiToken.get(param.tokenId);
    if (
      !apiToken ||
      (!extractRolesObj(param.user.roles)[OrgUserRoles.SUPER_ADMIN] &&
        apiToken.fk_user_id !== param.user.id)
    ) {
      emitAbuseSignal({
        kind: 'auth.token_enum',
        target: param.tokenId,
        evidence: { exists: !!apiToken },
      });
      NcError.notFound('Token not found');
    }

    this.appHooksService.emit(AppEvents.API_TOKEN_DELETE, {
      userId: param.user?.id,
      tokenId: apiToken.id,
      tokenTitle: apiToken.description,
      req: param.req,
    });

    // todo: verify token belongs to the user
    return await ApiToken.delete(param.tokenId);
  }
}
