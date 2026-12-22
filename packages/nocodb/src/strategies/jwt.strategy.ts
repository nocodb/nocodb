import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import { User, UserRefreshToken } from '~/models';
import { UsersService } from '~/services/users/users.service';
import { NcError } from '~/helpers/ncError';
import Noco from '~/Noco';
import { isServiceTokenLifetimeValid } from '~/helpers/serviceTokenLifetime';

export const isGuardPrincipal = (p: any): boolean =>
  !!(
    p?.is_api_token ||
    p?.is_oauth_token ||
    p?.roles?.guest ||
    p?.isPublicBase
  );

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(options, private userService: UsersService) {
    super({
      expiresIn: '10h',
      ...options,
    });
  }

  // Principals GlobalGuard builds itself after their own strategy checked them
  // (API token, OAuth grant, shared base, guest). They never come off the wire.
  async validatePrincipal(req, principal) {
    if (isGuardPrincipal(principal)) return principal;
    return this.validate(req, principal);
  }

  // Passport: a payload that verified against the console secret.
  async validate(req, jwtPayload) {
    // No minted session JWT carries these flags, so a signed one claiming them
    // is forged (or an OAuth access token at the wrong door): never skip checks.
    if (isGuardPrincipal(jwtPayload)) {
      NcError.get().unauthorized('Invalid token');
    }

    // passport-jwt accepts a token without `exp`; every minted one has it.
    if (typeof jwtPayload?.exp !== 'number') {
      NcError.get().unauthorized('Invalid token');
    }
    if (!isServiceTokenLifetimeValid(jwtPayload)) {
      NcError.get().unauthorized('Invalid token');
    }

    // Everything else here IS a verified console token, and a console session
    // always carries an email. One that does not is a token from another realm
    // reaching the wrong door, so it is refused rather than returned as the
    // principal — returning it authenticated the request with the payload
    // standing in for a user.
    if (!jwtPayload?.email) {
      NcError.get().unauthorized('Invalid token');
    }

    const user = await User.getByEmail(jwtPayload?.email);

    if (!user) {
      NcError.get().unauthorized('Token Expired. Please login again.');
    }

    User.assertNotBlocked(user);

    if (
      !user.token_version ||
      !jwtPayload.token_version ||
      user.token_version !== jwtPayload.token_version
    ) {
      NcError.get().unauthorized('Token Expired. Please login again.');
    }
    const sid = typeof jwtPayload.sid === 'string' ? jwtPayload.sid : undefined;
    const client = sid
      ? await UserRefreshToken.activeSessionClient(sid, user.id)
      : undefined;
    if (sid && !client) {
      NcError.get().unauthorized('Token Expired. Please login again.');
    }
    const userWithRoles = await User.getWithRoles(req.context, user.id, {
      user,
      baseId: req.ncBaseId,
      workspaceId: req.ncWorkspaceId || Noco.ncDefaultWorkspaceId || undefined,
    });

    // `sid` lets sign-out end this session only; `client` is its kind.
    return (
      userWithRoles && { ...userWithRoles, sid, client, isAuthorized: true }
    );
  }
}
