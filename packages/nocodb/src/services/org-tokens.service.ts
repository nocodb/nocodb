import { Injectable } from '@nestjs/common';
import { AppEvents, extractRolesObj, OrgUserRoles } from 'nocodb-sdk';
import type { User } from '~/models';
import type { ApiTokenReqType } from 'nocodb-sdk';
import type { NcRequest } from '~/interface/config';
import { withParsedIpAllowlist } from '~/helpers/ipAllowlist';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { validatePayload } from '~/helpers';
import { emitAbuseSignal } from '~/helpers/abuseSignals';
import { NcError } from '~/helpers/catchError';
import { PagedResponseImpl } from '~/helpers/PagedResponse';
import { ApiToken } from '~/models';

@Injectable()
export class OrgTokensService {
  constructor(protected readonly appHooksService: AppHooksService) {}

  async apiTokenList(param: { user: User; query: any; req?: NcRequest }) {
    const fk_user_id = param.user.id;
    let includeUnmappedToken = false;
    if (extractRolesObj(param.user.roles)[OrgUserRoles.SUPER_ADMIN]) {
      includeUnmappedToken = true;
    }
    // Check if user logged in via SSO
    const ssoClientId = param.req?.user
      ? (param.req.user as any)?.extra?.sso_client_id
      : undefined;

    return new PagedResponseImpl(
      withParsedIpAllowlist(
        await ApiToken.listWithCreatedBy({
          ...param.query,
          fk_user_id,
          includeUnmappedToken,
          ssoClientId,
        }),
      ),
      {
        ...param.query,
        count: await ApiToken.count({
          includeUnmappedToken,
          fk_user_id,
          ssoClientId,
        }),
      },
    );
  }

  async apiTokenCreate(param: {
    user: User;
    apiToken: ApiTokenReqType;
    req: NcRequest;
  }) {
    validatePayload(
      'swagger.json#/components/schemas/ApiTokenReq',
      param.apiToken,
    );

    // Get SSO client ID if user logged in via SSO
    const ssoClientId = (param.req.user as any)?.extra?.sso_client_id;

    const apiToken = await ApiToken.insert({
      ...param.apiToken,
      fk_user_id: param['user'].id,
      fk_sso_client_id: ssoClientId || null,
    });

    this.appHooksService.emit(AppEvents.ORG_API_TOKEN_CREATE, {
      tokenTitle: apiToken.description,
      userId: param.user?.id,
      tokenId: apiToken.id,
      req: param.req,
    });

    return apiToken;
  }

  async apiTokenDelete(param: { user: User; tokenId: string; req: NcRequest }) {
    const fk_user_id = param.user.id;
    const apiToken = await ApiToken.get(param.tokenId);
    if (
      !apiToken ||
      (!extractRolesObj(param.user.roles)[OrgUserRoles.SUPER_ADMIN] &&
        apiToken.fk_user_id !== fk_user_id)
    ) {
      emitAbuseSignal({
        kind: 'auth.token_enum',
        target: param.tokenId,
        evidence: { exists: !!apiToken },
      });
      NcError.notFound('Token not found');
    }
    const res = await ApiToken.delete(param.tokenId);

    this.appHooksService.emit(AppEvents.ORG_API_TOKEN_DELETE, {
      tokenId: param.tokenId,
      tokenTitle: apiToken.description,
      userId: param.user?.id,
      req: param['req'],
    });

    return res;
  }
}
