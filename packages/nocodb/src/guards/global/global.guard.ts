import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { lastValueFrom, Observable } from 'rxjs';

import type { Request } from 'express';
import type { ExecutionContext } from '@nestjs/common';
import { JwtStrategy } from '~/strategies/jwt.strategy';
import { ncTrace } from '~/helpers/ncTrace';
import { getApiTokenFromHeader } from '~/helpers';
import { getSessionCookie } from '~/helpers/sessionCookie';

@Injectable()
export class GlobalGuard extends AuthGuard(['jwt']) {
  constructor(private jwtStrategy: JwtStrategy) {
    super();
  }

  async canActivate(context: ExecutionContext) {
    let result;

    const req = context.switchToHttp().getRequest();

    // A shared base request leaves out xc-auth on purpose: it runs as the
    // share, not as the user whose session cookie rides along.
    const useSessionCookie =
      getSessionCookie(req) && !req.headers?.['xc-shared-base-id'];

    if (req.headers?.['xc-auth'] || useSessionCookie) {
      try {
        result = await ncTrace.span('auth.jwt', null, () =>
          this.extractBoolVal(super.canActivate(context)),
        );
        if (result && req.context) {
          req.context.user = {
            id: req.user.id,
            email: req.user.email,
            email_verified: req.user.email_verified,
            base_roles: req.user.base_roles,
          };
        }
      } catch (e) {
        console.log(e);
      }
    }

    if (result) return true;

    if (getApiTokenFromHeader(req)) {
      let canActivate = false;
      try {
        const guard = new (AuthGuard('authtoken'))(context);
        canActivate = await ncTrace.span('auth.token', null, () =>
          this.extractBoolVal(guard.canActivate(context)),
        );
      } catch {}

      // If API token validation failed and we have a Bearer token, try OAuth token validation
      if (
        !canActivate &&
        req.headers?.authorization?.toLowerCase().startsWith('bearer ')
      ) {
        try {
          const oauthGuard = new (AuthGuard('oauth-token'))(context);
          canActivate = await ncTrace.span('auth.oauth', null, () =>
            this.extractBoolVal(oauthGuard.canActivate(context)),
          );
        } catch {}
      }

      if (canActivate) {
        return this.authenticate(req, {
          ...req.user,
          isAuthorized: true,
          roles: req.user.roles,
        });
      }
    } else if (req.headers['xc-shared-base-id']) {
      let canActivate = false;
      try {
        const guard = new (AuthGuard('base-view'))(context);
        canActivate = await this.extractBoolVal(guard.canActivate(context));
      } catch {}

      if (canActivate) {
        return this.authenticate(req, {
          ...req.user,
          isAuthorized: true,
          isPublicBase: true,
        });
      }
    }

    // If JWT authentication fails, use the fallback strategy to set a default user
    return await this.authenticate(req);
  }

  private async authenticate(
    req: Request,
    user: any = {
      roles: {
        guest: true,
      },
    },
  ): Promise<any> {
    const u = await this.jwtStrategy.validatePrincipal(req, user);
    req.user = u;

    if (req.context) {
      req.context.user = {
        id: req.user.id,
        email: req.user.email,
        email_verified: req.user.email_verified,
        // A shared-base session's share role, as in EE.
        base_roles: req.user.base_roles,
      };
    }
    return true;
  }

  async extractBoolVal(
    canActivate: boolean | Promise<boolean> | Observable<boolean>,
  ) {
    if (canActivate instanceof Observable) {
      return lastValueFrom(canActivate);
    } else if (
      typeof canActivate === 'boolean' ||
      canActivate instanceof Promise
    ) {
      return canActivate;
    }
  }
}
