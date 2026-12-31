import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import dayjs from 'dayjs';
import * as jwt from 'jsonwebtoken';
import { Injectable, Logger } from '@nestjs/common';
import {
  AppEvents,
  extractRolesObj,
  OrgUserRoles,
  validatePassword,
} from 'nocodb-sdk';
import { v4 as uuidv4 } from 'uuid';
import isEmail from 'validator/lib/isEmail';
import bcrypt from 'bcryptjs';
import type {
  MetaType,
  NcContext,
  PasswordChangeReqType,
  PasswordForgotReqType,
  PasswordResetReqType,
  SessionClient,
  SessionEndReason,
  SessionExtra,
  SessionInfoType,
  SignUpReqType,
  UserOnboardingReqType,
  UserType,
} from 'nocodb-sdk';
import type { Response } from 'express';
import type { NcRequest } from '~/interface/config';
import {
  ensureUserInDefaultWorkspace,
  verifyDefaultWsOwner,
} from '~/helpers/verifyDefaultWorkspace';
import { ensureUserInDefaultOrg } from '~/helpers/verifyDefaultOrg';
import { isEE, isOnPrem, sanitiseUserObj, T } from '~/utils';
import {
  clearAuthCookie,
  DEVICE_COOKIE,
  genJwt,
  setDeviceCookie,
  setTokenCookie,
} from '~/services/users/helpers';
import { parseMetaProp } from '~/utils/modelUtils';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { validatePayload } from '~/helpers';
import { MetaService } from '~/meta/meta.service';
import { MetaTable, RootScopes } from '~/utils/globals';
import Noco from '~/Noco';
import NocoCache from '~/cache/NocoCache';
import { runWithoutCache } from '~/cache/cacheBypassScope';
import NocoSocket from '~/socket/NocoSocket';
import {
  ApiToken,
  MCPToken,
  OAuthToken,
  PresignedUrl,
  User,
  UserRefreshToken,
} from '~/models';
import { randomTokenString } from '~/helpers/stringHelpers';
import {
  hashUserTokenColumns,
  storedTokenMatches,
} from '~/helpers/storedTokenHash';
import { NcError } from '~/helpers/catchError';
import { deviceLabel } from '~/helpers/deviceLabel';
import { assertMetaIconOwned } from '~/helpers/attachmentHelpers';
import { isTokenExpired } from '~/helpers/isTokenExpired';
import { withSignupClaim } from '~/helpers/signupClaim';
import { withFirstUserLock } from '~/helpers/firstUserLock';
import {
  SIGNUP_EMAIL_UNAVAILABLE_MSG,
  SIGNUP_INVITE_ONLY_MSG,
  SSO_SIGNUP_INVITE_ONLY_MSG,
} from '~/helpers/authMessages';
import { BasesService } from '~/services/bases.service';
import { extractProps } from '~/helpers/extractProps';
import { cleanDisplayName, displayNameError } from '~/helpers/displayName';
import deepClone from '~/helpers/deepClone';
import { MailService } from '~/services/mail/mail.service';
import { MailEvent } from '~/interface/Mail';
import { isAllowedMobileRedirect } from '~/modules/auth/helpers/mobileRedirect';
import {
  emailAliasNotAllowedMessage,
  isEmailAlias,
  sanitizeEmail,
} from '~/utils/emailUtils';

/** The `purpose` claim of a mobile sign-in code. */
const MOBILE_HANDOFF_PURPOSE = 'mobile-handoff';
const MOBILE_HANDOFF_TTL_SECONDS = 120;

// Live sessions a user may hold per client kind: a phone and a tablet, one browser.
const SESSION_LIMIT: Record<SessionClient, number> = { web: 1, mobile: 2 };
const MAX_KNOWN_DEVICES = 20;
const NEW_SIGN_IN_ALERTS_PER_HOUR = 3;

export interface MobileHandoffRequest {
  challenge: unknown;
  /** Where the browser sends the code; absent when the code is the response itself. */
  redirectUri?: unknown;
  /** The page's hint that a `Macintosh` user agent is an iPad. */
  touch?: boolean;
}

/** What a sign-in asks for in its headers; undefined: no hand-off. */
export function mobileHandoffFromHeaders(
  headers: NcRequest['headers'] | undefined,
): MobileHandoffRequest | undefined {
  const challenge = headers?.['xc-mobile-challenge'];
  if (challenge === undefined) return undefined;
  return {
    challenge,
    redirectUri: headers?.['xc-mobile-redirect-uri'],
    touch: headers?.['xc-mobile-touch'] === '1',
  };
}

@Injectable()
export class UsersService {
  logger = new Logger(UsersService.name);

  constructor(
    protected metaService: MetaService,
    protected appHooksService: AppHooksService,
    protected basesService: BasesService,
    protected mailService: MailService,
  ) {}

  // allow signup/signin only if email matches against pattern
  validateEmailPattern(email: string) {
    const emailPattern =
      process.env.NC_USER_ALLOWED_EMAIL_PATTERN ||
      process.env.NC_AUTH_EMAIL_PATTERN;
    if (emailPattern) {
      const regex = new RegExp(emailPattern);
      if (!regex.test(email)) {
        NcError.forbidden('Not allowed to signup/signin with this email');
      }
    }
  }

  async findOne(_email: string) {
    const user = await User.getByEmail(_email);

    await PresignedUrl.signMetaIconImage(user);

    return user;
  }

  async insert(
    param: {
      token_version: string;
      firstname: any;
      password: any;
      salt: any;
      email_verification_token: any;
      roles: string;
      email: string;
      lastname: any;
    },
    ncMeta = this.metaService || Noco.ncMeta,
  ) {
    return ncMeta.metaInsert2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.USERS,
      hashUserTokenColumns({
        ...param,
        email: param.email?.toLowerCase(),
      }),
    );
  }

  async profileUpdate({
    id,
    params,
    req,
  }: {
    id: string;
    params: {
      display_name?: string;
      avatar?: string;
      is_new_user?: boolean;
      meta?: MetaType;
      onboarding?: UserOnboardingReqType;
    };
    req: NcRequest;
  }) {
    if (params.onboarding !== undefined) {
      validatePayload(
        'swagger.json#/components/schemas/UserOnboardingReq',
        params.onboarding,
      );
    }

    const oldUser = await User.get(id);
    const updateObj = extractProps(params, [
      'display_name',
      'avatar',
      'is_new_user',
      'meta',
    ]);

    if (typeof updateObj.display_name === 'string') {
      updateObj.display_name = cleanDisplayName(updateObj.display_name);
      const error =
        updateObj.display_name !== oldUser?.display_name &&
        displayNameError(updateObj.display_name);
      if (error) NcError.badRequest(error);
    }

    await assertMetaIconOwned(
      { workspace_id: RootScopes.ROOT, base_id: RootScopes.ROOT },
      {
        meta: updateObj.meta,
        previousMeta: oldUser?.meta,
        userId: req?.user?.id ?? id,
      },
    );

    // Server-owned: a client writing back stale meta must not drop known devices.
    if (updateObj.meta !== undefined) {
      const known = parseMetaProp(oldUser)?.known_devices;
      updateObj.meta = {
        ...(parseMetaProp({ meta: updateObj.meta }) ?? {}),
        known_devices: known,
      };
    }

    const user = await User.update(id, updateObj);

    this.appHooksService.emit(AppEvents.USER_PROFILE_UPDATE, {
      user: deepClone(user),
      oldUser,
      req,
    });

    // Saved once. A repeat is ignored, not refused: it may be a retry to clear is_new_user.
    if (params.onboarding) {
      await User.addInternalMeta(id, { onboarding: params.onboarding });
    }

    await PresignedUrl.signMetaIconImage(user);

    // Strip secrets before returning this user as the API response.
    // sanitiseUserObj drops password/salt/tokens/totp; also drop token_version
    // here (the JWT-invalidation counter), which the shared sanitiser
    // intentionally keeps because the auth/token-issuance paths read it. The
    // audit hook above gets the full object but already excludes secrets and
    // only diffs changed fields.
    const safeUser = sanitiseUserObj(user);
    delete safeUser.token_version;
    return safeUser;
  }

  async registerNewUserIfAllowed(
    {
      email,
      salt,
      password,
      email_verification_token,
      req,
      invite_token,
      display_name,
      meta,
      is_invite = false,
      workspace_invite = false,
      allowEmailAlias = false,
    }: {
      email: string;
      salt: any;
      password;
      email_verification_token;
      req: NcRequest;
      invite_token?: string;
      display_name?: string;
      meta?: MetaType;
      is_invite?: boolean;
      workspace_invite?: boolean;
      allowEmailAlias?: boolean;
    },
    ncMeta = Noco.ncMeta,
  ) {
    this.validateEmailPattern(email);

    if (!allowEmailAlias && isEmailAlias(email)) {
      NcError.badRequest(emailAliasNotAllowedMessage());
    }

    return withFirstUserLock(async (isFirstUser) => {
      let roles: string = OrgUserRoles.CREATOR;

      if (isFirstUser && process.env.NC_CLOUD !== 'true') {
        roles = `${OrgUserRoles.CREATOR},${OrgUserRoles.SUPER_ADMIN}`;
        // todo: update in nc_store
        // roles = 'owner,creator,editor'
        T.emit('evt', {
          evt_type: 'base:invite',
          count: 1,
        });
      } else {
        const settings = await Noco.getAppSettings();

        if (settings?.invite_only_signup && !is_invite && !workspace_invite) {
          // SSO/OAuth callers register with an empty password.
          NcError.badRequest(
            password ? SIGNUP_INVITE_ONLY_MSG : SSO_SIGNUP_INVITE_ONLY_MSG,
          );
        } else {
          roles = OrgUserRoles.VIEWER;
        }
      }

      const token_version = randomTokenString();
      const user = await User.insert(
        {
          email,
          salt,
          password,
          email_verification_token,
          roles,
          token_version,
          invite_token,
          // set expiry only when an invite token is present
          invite_token_expires: invite_token
            ? new Date(Date.now() + 24 * 60 * 60 * 1000)
            : null,
          // `user_name` is deliberately not forwarded: it is absent from the CE
          // User type, and neither edition's User.insert persists it.
          display_name,
          meta,
        },
        ncMeta,
      );

      // if first user and super admin, create a base
      // On unlicensed on-prem (EE build), @EEOnly() falls back to this CE code,
      // so on-prem also needs workspace + base creation here.
      if (isFirstUser && (!isEE || isOnPrem)) {
        try {
          // Also makes this user the owner if a failed first signup left the workspace behind
          await verifyDefaultWsOwner(ncMeta);
          await ensureUserInDefaultOrg(user.id, undefined, ncMeta);

          // todo: update swagger type
          (user as any).createdProject = await this.createDefaultProject(
            user,
            req,
            ncMeta,
          );
        } catch (e) {
          await this.discardFailedFirstUser(user, e, ncMeta);
          throw e;
        }
      } else if (!isFirstUser && !is_invite && !workspace_invite) {
        // Only add to default workspace for self-signups, not invites.
        // Workspace invites set the role explicitly via the invite flow;
        // org invites call ensureUserInDefaultWorkspace separately.
        await ensureUserInDefaultWorkspace(user.id, undefined, ncMeta);
        await ensureUserInDefaultOrg(user.id, undefined, ncMeta);
      }

      // todo: update swagger type
      return user as any;
    }, ncMeta);
  }

  // Undoes a first signup whose setup failed. Never throws, so callers rethrow the setup error.
  protected async discardFailedFirstUser(
    user: Pick<User, 'id' | 'roles'>,
    setupError: Error,
    ncMeta = Noco.ncMeta,
  ) {
    if (!extractRolesObj(user.roles)?.[OrgUserRoles.SUPER_ADMIN]) {
      this.logger.error(setupError?.message, setupError?.stack);
      return;
    }
    try {
      await User.delete(user.id, ncMeta);
      this.logger.error(
        `First-user setup failed for user ${user.id}, account removed: ${setupError?.message}`,
        setupError?.stack,
      );
    } catch (cleanupError) {
      // Keep the row: it is still the only first-user claimant, so demoting would leave no super admin.
      this.logger.error(
        `First-user setup failed for user ${user.id} and removing the account also failed; keeping it as the first user. Setup error: ${setupError?.message}. Cleanup error: ${cleanupError?.message}`,
        setupError?.stack,
      );
    }
  }

  async passwordChange(param: {
    body: PasswordChangeReqType;
    user: UserType;
    req: NcRequest;
  }): Promise<any> {
    validatePayload(
      'swagger.json#/components/schemas/PasswordChangeReq',
      param.body,
    );

    const { currentPassword, newPassword } = param.body;

    if (!currentPassword || !newPassword) {
      return NcError.badRequest('Missing new/old password');
    }

    // validate password and throw error if password is satisfying the conditions
    const { valid, error } = validatePassword(newPassword);

    if (!valid) {
      NcError.badRequest(`Password : ${error}`);
    }

    const user = await User.getByEmail(param.user.email);

    const isValid = await promisify(bcrypt.compare)(
      currentPassword,
      user.password,
    );

    if (!isValid) {
      return NcError.badRequest('Current password is wrong');
    }

    const salt = await promisify(bcrypt.genSalt)(10);
    const password = await promisify(bcrypt.hash)(newPassword, salt);

    await User.update(user.id, {
      salt,
      password,
      email: user.email,
      reset_password_token: null,
      reset_password_expires: null,
    });

    // The password is changed now; a failure here must not fail the request
    // before the controller re-issues the current device's session.
    let sessionsRevoked = true;
    try {
      await this.revokeAllSessions(user, {
        revokeOAuthTokens: false,
        reason: 'password_changed',
      });
      if (param.body.disconnectApps) await this.disconnectApps(user.id);
    } catch (e) {
      this.logger.error(
        'Failed to revoke sessions after password change',
        e?.stack,
      );
      sessionsRevoked = false;
    }

    this.appHooksService.emit(AppEvents.USER_PASSWORD_CHANGE, {
      user: user,
      req: param.req,
    });

    return { sessionsRevoked };
  }

  async passwordForgot(param: {
    body: PasswordForgotReqType;
    siteUrl: string;
    req: NcRequest;
  }): Promise<any> {
    validatePayload(
      'swagger.json#/components/schemas/PasswordForgotReq',
      param.body,
    );

    const _email = sanitizeEmail(param.body.email);

    if (!_email) {
      NcError.badRequest('Please enter your email address.');
    }

    const email = _email.toLowerCase();
    const user = await User.getByEmail(email);

    if (user) {
      const token = uuidv4();
      // Issue the reset token WITHOUT rotating `token_version`. Rotating it here
      // would invalidate every active access JWT the moment an unauthenticated
      // caller requests a reset link for a known address, letting an attacker
      // repeatedly sign a user out (CWE-400). Session revocation belongs in
      // reset COMPLETION (passwordReset), not reset-token issuance.
      const updatedUser = await User.update(user.id, {
        email: user.email,
        reset_password_token: token,
        reset_password_expires: new Date(Date.now() + 60 * 60 * 1000),
      });
      try {
        await this.mailService.sendMail({
          mailEvent: MailEvent.RESET_PASSWORD,
          payload: {
            user: updatedUser,
            req: param.req,
            // The row holds only its digest.
            token,
          },
        });
      } catch (e) {
        return NcError.badRequest(
          'Email Plugin is not found. Please contact administrators to configure it in App Store first.',
        );
      }

      // Unauthenticated endpoint: revoking here would let anyone sign a user
      // out. passwordReset revokes on completion.

      this.appHooksService.emit(AppEvents.USER_PASSWORD_FORGOT, {
        user: user,
        req: param.req,
      });
    }

    return true;
  }

  async tokenValidate(param: { token: string }): Promise<any> {
    const token = param.token;

    const user = await User.getRowByUserToken('reset_password_token', token);

    if (!user || !user.email) {
      NcError.badRequest('Invalid reset url');
    }
    if (isTokenExpired(user.reset_password_expires)) {
      NcError.badRequest('Password reset url expired');
    }

    return true;
  }

  async passwordReset(param: {
    body: PasswordResetReqType;
    token: string;
    req: NcRequest;
  }): Promise<any> {
    validatePayload(
      'swagger.json#/components/schemas/PasswordResetReq',
      param.body,
    );

    const { token, body } = param;

    const user = await User.getRowByUserToken('reset_password_token', token);

    if (!user) {
      NcError.badRequest('Invalid reset url');
    }
    if (isTokenExpired(user.reset_password_expires)) {
      NcError.badRequest('Password reset url expired');
    }
    if (user.provider && user.provider !== 'local') {
      NcError.badRequest('Email registered via social account');
    }

    // validate password and throw error if password is satisfying the conditions
    const { valid, error } = validatePassword(body.password);
    if (!valid) {
      NcError.badRequest(`Password : ${error}`);
    }

    const salt = await promisify(bcrypt.genSalt)(10);
    const password = await promisify(bcrypt.hash)(body.password, salt);

    // The read above is stale by the time we get here — the bcrypt hash alone is
    // a ~100ms window in which the same link can be replayed. Claim the token in
    // the write itself and reject if another request already consumed it.
    const consumed = await User.consumeResetPasswordToken(
      token,
      { id: user.id, email: user.email },
      { salt, password, token_version: randomTokenString() },
    );

    if (!consumed) {
      NcError.badRequest('Invalid reset url');
    }

    // end every session, leaving tombstones so those devices are told
    await UserRefreshToken.supersedeAllUserTokens(user.id, 'password_changed');
    await NocoSocket.disconnectUsers([user.id]);

    // The reset is committed and the link used up, so this must not fail it.
    let appsDisconnected = !!body.disconnectApps;
    if (body.disconnectApps) {
      try {
        await this.disconnectApps(user.id);
      } catch (e) {
        this.logger.error(
          'Failed to disconnect apps after password reset',
          e?.stack,
        );
        appsDisconnected = false;
      }
    }

    this.appHooksService.emit(AppEvents.USER_PASSWORD_RESET, {
      user: user,
      req: param.req,
    });

    return { appsDisconnected };
  }

  async emailVerification(param: {
    token: string;
    // todo: exclude
    req: NcRequest;
  }): Promise<any> {
    const { token, req } = param;

    const user = await User.getRowByUserToken(
      'email_verification_token',
      token,
    );

    if (!user) {
      NcError.badRequest('Invalid verification url');
    }

    await User.update(user.id, {
      email: user.email,
      email_verification_token: '',
      email_verified: true,
    });

    this.appHooksService.emit(AppEvents.USER_EMAIL_VERIFICATION, {
      user: user,
      req,
    });

    return true;
  }

  async refreshToken(param: {
    body: SignUpReqType;
    req: any;
    res: any;
  }): Promise<any> {
    try {
      if (!param.req?.cookies?.refresh_token) {
        NcError.badRequest(`Missing refresh token`);
      }

      const presentedToken = param.req.cookies.refresh_token;
      const ncError = NcError.get(param.req.context);

      let userRefreshToken = await UserRefreshToken.getByToken(presentedToken);
      let grace: Awaited<
        ReturnType<typeof UserRefreshToken.getByRotatedToken>
      > = null;

      if (!userRefreshToken) {
        // A mobile token rotated in the last minute, whose response was lost.
        grace = await UserRefreshToken.getByRotatedToken(presentedToken);
        userRefreshToken = grace?.row;
      }

      if (!userRefreshToken) {
        const endReason = await UserRefreshToken.endReasonOf(presentedToken);
        if (endReason) ncError.sessionSuperseded(endReason);
        ncError.invalidRefreshToken('Invalid refresh token');
      }

      // Not `row.token`: a row may hold only the hash.
      const oldRefreshToken = grace?.token ?? presentedToken;

      // check if refresh token expired and delete it if expired
      if (
        userRefreshToken.expires_at &&
        new Date(userRefreshToken.expires_at) < new Date()
      ) {
        await UserRefreshToken.deleteToken(oldRefreshToken);
        ncError.invalidRefreshToken('Refresh token expired');
      }

      const user = await User.get(userRefreshToken.fk_user_id);

      if (!user) {
        ncError.invalidRefreshToken('Invalid refresh token');
      }

      User.assertNotBlocked(user);

      let refreshToken: string;
      if (grace) {
        // A replayed lost response: the same successor, no second rotation.
        refreshToken = grace.token;
      } else {
        refreshToken = randomTokenString();

        // Rotation is a compare-and-swap: 0 rows means this token was already
        // rotated (concurrent presentation / replay of a single-use token).
        let rotatedRows: number;
        try {
          rotatedRows = await UserRefreshToken.updateOldToken(
            oldRefreshToken,
            refreshToken,
          );
        } catch (error) {
          console.error('Failed to update old refresh token:', error);
          NcError.internalServerError('Failed to update refresh token');
        }

        if (!rotatedRows) {
          // Ended by a sign-in between reading the row and rotating it.
          const endReason = await UserRefreshToken.endReasonOf(oldRefreshToken);
          if (endReason) ncError.sessionSuperseded(endReason);
          // Reject without minting a second token. Deliberately not invalidating
          // the user's whole token set: rows are per-login with no lineage column,
          // so that would sign them out on every device for what is usually a
          // benign double-submit.
          NcError.unauthorized('Invalid refresh token');
        }

        // Best effort: without it a lost response costs a sign-in, not this refresh.
        try {
          await UserRefreshToken.rememberRotation(
            oldRefreshToken,
            refreshToken,
            userRefreshToken,
          );
        } catch (e) {
          this.logger.error(e.message, e.stack);
        }
      }

      let sid = userRefreshToken.session_id;
      if (!sid) {
        sid = await UserRefreshToken.ensureSessionId({
          token: refreshToken,
          session_id: sid,
        });
        // The row's earlier JWTs carry no sid, so only token_version ends
        // them; the JWT minted below carries the new one.
        user.token_version = randomTokenString();
        await User.update(user.id, { token_version: user.token_version });
      }

      setTokenCookie(param.res, refreshToken, param.req);

      return {
        token: genJwt(
          { ...user, extra: userRefreshToken.meta, sid },
          Noco.getConfig(),
        ),
      } as any;
    } catch (e) {
      if (e?.details?.reason === 'invalid_refresh_token') throw e;
      NcError.badRequest(e.message);
    }
  }

  async signup(param: {
    body: SignUpReqType;
    req: any;
    res: any;
  }): Promise<any> {
    validatePayload('swagger.json#/components/schemas/SignUpReq', param.body);

    const { email: rawEmail, token, ignore_subscribe } = param.req.body;
    const _email = sanitizeEmail(rawEmail);

    let { password } = param.req.body;

    // validate password and throw error if password is satisfying the conditions
    const { valid, error } = validatePassword(password);
    if (!valid) {
      NcError.badRequest(`Password : ${error}`);
    }

    if (!isEmail(_email)) {
      NcError.badRequest(`Invalid email`);
    }

    // Reject aliases (always abusive) — also refuses accepting an invite made out to one
    if (isEmailAlias(_email)) {
      NcError.badRequest(emailAliasNotAllowedMessage());
    }

    const email = _email.toLowerCase();

    this.validateEmailPattern(email);

    // Check for existing user by canonical email to prevent alias abuse
    let user = await User.getByCanonicalEmail(email);

    if (user) {
      if (token) {
        // A completed account never redeems a token; any sign-in clears it (see login).
        if (!storedTokenMatches(token, user.invite_token)) {
          // Same rule as for an unknown email, so a live token cannot tell registered emails apart.
          NcError.badRequest(
            (await User.hasPendingInvite(token))
              ? 'This invite was sent to a different email address'
              : 'Invalid invite url',
          );
        }
        // Matched: digest a clear row now, whatever the checks below decide.
        await User.rehashMatchedUserToken(user, 'invite_token');
        if (user.password) {
          NcError.badRequest(`Invalid invite url`);
        } else if (isTokenExpired(user.invite_token_expires)) {
          NcError.badRequest(
            'Expired invite url, Please contact super admin to get a new invite url',
          );
        }
      } else {
        // todo : opening up signup for timebeing
        // return next(new Error(`Email '${email}' already registered`));
      }
    } else if (token) {
      // Unknown tokens get the same answer as for a known email, so invite-only stays uniform.
      NcError.badRequest(
        (await User.hasPendingInvite(token))
          ? 'This invite was sent to a different email address'
          : 'Invalid invite url',
      );
    }

    const salt = await promisify(bcrypt.genSalt)(10);
    password = await promisify(bcrypt.hash)(password, salt);
    const email_verification_token = uuidv4();

    if (!ignore_subscribe) {
      T.emit('evt_subscribe', email);
    }
    let createdProject = undefined;

    if (user) {
      if (token) {
        await User.update(user.id, {
          salt,
          password,
          email_verification_token,
          invite_token: null,
          invite_token_expires: null,
          email: user.email,
        });
      } else {
        // One answer for registered, invited and SSO accounts; invite-only matches a new email's.
        NcError.badRequest(
          (await Noco.getAppSettings())?.invite_only_signup
            ? SIGNUP_INVITE_ONLY_MSG
            : SIGNUP_EMAIL_UNAVAILABLE_MSG,
        );
      }
    } else {
      // Lock outside the claim, so waiting on it cannot outlast the claim's TTL.
      const { createdProject: _createdProject } = await withFirstUserLock(() =>
        withSignupClaim(
          email,
          () => User.getByCanonicalEmail(email),
          () =>
            this.registerNewUserIfAllowed({
              email,
              salt,
              password,
              email_verification_token,
              req: param.req,
            }),
        ),
      );
      createdProject = _createdProject;
    }
    // An accepted invite keeps the invited address, which may only match canonically
    user = user ? await User.get(user.id) : await User.getByEmail(email);

    // TODO: Right now we are not actively enforcing email verification @pranavxc
    // so we are not sending email verification email
    // but we should send email verification email
    // once we start enforcing email
    /* try {
      await this.mailService.sendMail({
        mailEvent: MailEvent.VERIFY_EMAIL,
        payload: {
          user,
          req: param.req,
        },
      });
    } catch (e) {
      this.logger.warn(
        'Warning : `mailSend` failed, Please configure emailClient configuration.',
      );
    }
*/
    const handoff = await this.mobileHandoff(user, param.req);
    if (handoff) return { ...handoff, createdProject };

    const refreshToken = randomTokenString();

    const sid = await UserRefreshToken.startSession({
      token: refreshToken,
      fk_user_id: user.id,
      client: 'web',
      device: deviceLabel(param.req.headers?.['user-agent'], 'web'),
    });

    setTokenCookie(param.res, refreshToken);

    // The first device is learnt silently: seed it with the signup's own.
    await this.noteSignInDevice(param.req, param.res, user, 'web').catch((e) =>
      this.logger.warn(`Sign-up device: ${e?.message}`),
    );

    this.appHooksService.emit(AppEvents.USER_SIGNUP, {
      user: user,
      req: param.req,
    });

    await this.mailService.sendMail({
      mailEvent: MailEvent.WELCOME,
      payload: {
        user,
        req: param.req,
      },
    });

    this.appHooksService.emit(AppEvents.WELCOME, {
      user,
      req: param.req,
    });

    return {
      ...(await this.login({ ...user, sid }, param.req)),
      createdProject,
    };
  }

  async login(
    user: UserType & { provider?: string; sid?: string },
    req: NcRequest,
  ) {
    // Reject at signin so a blocked user gets a clear failure instead of a
    // successful login followed by 401s on every subsequent request.
    User.assertNotBlocked(user);

    // Signing in by any provider completes signup, so the invite can no longer set a password.
    if (user.id && (await User.get(user.id))?.invite_token) {
      await User.update(user.id, {
        invite_token: null,
        invite_token_expires: null,
      });
    }

    this.appHooksService.emit(AppEvents.USER_SIGNIN, {
      user,
      req,
    });
    return {
      token: genJwt(user, Noco.getConfig()),
    };
  }

  async signOut(param: { res: any; req: any }) {
    try {
      this.clearCookie(param);
      const user = (param.req as any).user;
      if (user?.id) {
        if (user.sid) {
          // This session only; its JWTs die with its row.
          await UserRefreshToken.deleteSession(user.id, user.sid);
        } else {
          // A JWT from before session ids ends only with token_version; the
          // user's other sessions survive it by refreshing.
          const presented = param.req.cookies?.refresh_token;
          const row = presented
            ? await UserRefreshToken.getByToken(presented)
            : null;
          if (row?.fk_user_id === user.id) {
            await UserRefreshToken.deleteToken(presented);
          }
          await User.update(user.id, {
            token_version: randomTokenString(),
          });
        }
        // The handshake checks only at connect; the user's other sessions
        // reconnect and re-handshake, the ended one can't.
        await NocoSocket.disconnectUsers([user.id]);
        // OAuth tokens are not revoked on sign-out: sign-out ends the user's
        // own session, not third-party OAuth client grants. They are revoked
        // only when the user asks to disconnect apps.
      }
      return { msg: 'Signed out successfully' };
    } catch (e) {
      NcError.badRequest(e.message);
    }
  }

  protected clearCookie(param: { res: any; req: any }) {
    param.res.clearCookie('refresh_token');
    clearAuthCookie(param.res);
  }

  private async createDefaultProject(
    user: User,
    req: any,
    ncMeta = Noco.ncMeta,
  ) {
    // create new base for user
    const base = await this.basesService.createDefaultBase(
      {
        user,
        req,
      },
      ncMeta,
    );

    return base;
  }

  // Test-only bypass: parallel Playwright workers share user@nocodb.com
  // and would otherwise invalidate each other's sessions. EE overrides to
  // add an operator-controlled opt-out as well.
  protected shouldEnforceSingleSession(_req?: any): boolean {
    return process.env.PLAYWRIGHT_TEST !== 'true';
  }

  /**
   * A PKCE challenge swaps the session for a one-time code bound to it, which
   * the app trades with the verifier in `redeemMobileHandoff`: the only way
   * to a mobile session. Single use through its pending row in the meta DB.
   * Bound to the redirect_uri it may be sent to, which the exchange must name.
   * No challenge (undefined): no hand-off.
   */
  async mobileHandoff(
    user: Pick<NcRequest['user'], 'id' | 'extra' | 'provider' | 'sid'>,
    req: Pick<NcRequest, 'headers' | 'ncSiteUrl'>,
    request: MobileHandoffRequest | undefined = mobileHandoffFromHeaders(
      req.headers,
    ),
  ): Promise<{ code: string } | null> {
    if (!request) return null;
    const { challenge, redirectUri } = request;
    // RFC 7636: base64url(sha256(verifier)) is always 43 characters.
    if (
      typeof challenge !== 'string' ||
      !/^[A-Za-z0-9_-]{43}$/.test(challenge)
    ) {
      NcError.badRequest('Invalid code_challenge');
    }
    if (
      redirectUri !== undefined &&
      !isAllowedMobileRedirect(redirectUri, {
        userAgent: req.headers?.['user-agent'],
        siteUrl: req.ncSiteUrl,
        touch: request.touch,
      })
    ) {
      NcError.badRequest('Invalid redirect_uri');
    }
    const code = jwt.sign(
      {
        purpose: MOBILE_HANDOFF_PURPOSE,
        id: user.id,
        challenge,
        ...(redirectUri !== undefined && { redirect_uri: redirectUri }),
        // The session's identity (SSO org/client, Cognito flavour): MFA gating
        // and org scoping read it, so the mobile session must keep it.
        extra: user.extra,
        provider: user.provider,
        // The approving session; the code dies with it.
        sid: user.sid,
        // Two codes minted in one second must not share a row.
        jti: randomBytes(16).toString('hex'),
      },
      Noco.getConfig().auth.jwt.secret,
      { expiresIn: MOBILE_HANDOFF_TTL_SECONDS, algorithm: 'HS256' },
    );
    await UserRefreshToken.insertHandoff(
      user.id,
      code,
      dayjs().add(MOBILE_HANDOFF_TTL_SECONDS, 'second').toDate(),
    );
    return { code };
  }

  /**
   * Trades a hand-off code and its PKCE verifier for the user it signs in,
   * with the session identity the code carried. Works once.
   */
  async redeemMobileHandoff(
    context: NcContext,
    code: unknown,
    verifier: unknown,
    redirectUri: unknown,
  ): Promise<NcRequest['user']> {
    const ncError = NcError.get(context);
    // RFC 7636: verifiers are 43-128 characters.
    if (
      typeof code !== 'string' ||
      typeof verifier !== 'string' ||
      !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
      (redirectUri !== undefined && typeof redirectUri !== 'string')
    ) {
      return ncError.badRequest('Invalid code or code_verifier');
    }

    let payload: {
      purpose?: string;
      id?: string;
      challenge?: string;
      redirect_uri?: string;
      extra?: SessionExtra;
      provider?: string;
      sid?: string;
    };
    try {
      payload = jwt.verify(code, Noco.getConfig().auth.jwt.secret, {
        algorithms: ['HS256'],
      }) as typeof payload;
    } catch {
      return ncError.unauthorized('Invalid or expired code');
    }
    if (payload?.purpose !== MOBILE_HANDOFF_PURPOSE || !payload.id) {
      ncError.unauthorized('Invalid or expired code');
    }

    const computed = Buffer.from(
      createHash('sha256').update(verifier).digest('base64url'),
    );
    const expected = Buffer.from(String(payload.challenge));
    if (
      computed.length !== expected.length ||
      !timingSafeEqual(computed, expected) ||
      payload.redirect_uri !== redirectUri
    ) {
      ncError.unauthorized('Invalid or expired code');
    }

    if (
      payload.sid &&
      !(await UserRefreshToken.isSessionActive(payload.sid, payload.id))
    ) {
      ncError.unauthorized('Invalid or expired code');
    }

    // After PKCE, so a stranger holding the code can't burn it.
    if (!(await UserRefreshToken.claimHandoff(code))) {
      ncError.unauthorized('Code already used');
    }

    const user = await User.get(payload.id);
    if (!user) return ncError.unauthorized('Invalid or expired code');
    User.assertNotBlocked(user);

    return {
      ...(await User.getWithRoles(context, user.id, { user })),
      ...(payload.extra ? { extra: payload.extra } : {}),
      ...(payload.provider ? { provider: payload.provider } : {}),
    } as NcRequest['user'];
  }

  /**
   * Emails the user when a sign-in comes from a device not seen before. The
   * first device ever recorded is learnt silently, so existing users are not
   * alerted on their next sign-in after this ships.
   */
  protected async noteSignInDevice(
    req: NcRequest,
    res: Response,
    user: User,
    client: SessionClient,
    installId?: string,
  ) {
    const ua =
      typeof req.headers?.['user-agent'] === 'string'
        ? req.headers['user-agent']
        : '';
    const device = deviceLabel(ua, client);
    // Keyed per user with the server secret: meta is visible to other members.
    const digest = (material: string) =>
      createHmac('sha256', Noco.getConfig().auth.jwt.secret)
        .update(`${user.id}:${material}`)
        .digest('hex');
    let key: string | undefined;
    if (client === 'mobile') {
      key = installId ? digest(`install:${installId}`) : undefined;
    } else if (device === 'Web browser') {
      // Scripts drop cookies; their user agent is the steadiest id they have.
      key = digest(`ua:${ua}`);
    } else {
      let id = req.cookies?.[DEVICE_COOKIE];
      if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) {
        id = randomBytes(16).toString('hex');
      }
      setDeviceCookie(res, id, req);
      key = digest(`cookie:${id}`);
    }
    const short = key?.slice(0, 24);

    // Fresh from the DB, so a concurrent sign-in's device is merged, not lost.
    const meta = ((await runWithoutCache(() => User.get(user.id)))?.meta ??
      {}) as Record<string, unknown>;
    const known = Array.isArray(meta.known_devices)
      ? (meta.known_devices as unknown[]).filter(
          (k): k is string => typeof k === 'string',
        )
      : undefined;
    if (short && known?.[0] === short) return;

    const isNew = !short || !known?.includes(short);
    if (short) {
      await User.update(user.id, {
        meta: {
          ...meta,
          known_devices: [
            short,
            ...(known ?? []).filter((k) => k !== short),
          ].slice(0, MAX_KNOWN_DEVICES),
        },
      });
    }
    if (!isNew || !known) return;

    // A browser that drops cookies is new on every sign-in: cap the emails.
    const sent = await NocoCache.incrbyExpiring(
      'root',
      `newSignInAlerts:${user.id}`,
      1,
      60 * 60,
    );
    if (sent > NEW_SIGN_IN_ALERTS_PER_HOUR) return;

    this.mailService
      .sendMail({
        mailEvent: MailEvent.NEW_SIGN_IN,
        payload: { req, user, device, ip: req.clientIp ?? req.ip },
      })
      .catch((e) => this.logger.warn(`New sign-in mail: ${e?.message}`));
  }

  /**
   * Starts a session. `client` defaults to the caller's own session kind, which
   * the JWT strategy read from its session row, so a re-issue keeps it; only
   * the mobile token exchange asks for 'mobile'.
   */
  async setRefreshToken({
    res,
    req,
    client,
    installId,
    expectTokenVersion,
  }: {
    res: Response;
    req: NcRequest;
    client?: SessionClient;
    /** The mobile app install signing in, when it says. */
    installId?: string;
    /** token_version seen when the password was checked: a reset since then refuses the session. */
    expectTokenVersion?: string;
  }) {
    const userId = req.user?.id;

    if (!userId) return;

    // A re-issue (password change, sign-out of others) carries the session's sid.
    // A re-issue carries a sid; API and OAuth tokens never start a sign-in.
    const isSignIn =
      !req.user?.sid && !req.user?.is_api_token && !req.user?.is_oauth_token;

    const user = await User.get(userId);

    if (!user) return;

    if (expectTokenVersion && user.token_version !== expectTokenVersion) {
      NcError.authenticationRequired();
    }

    client ??= req.user?.client ?? 'web';
    const refreshToken = randomTokenString();

    // A re-issue (password change, sign-out of others) stays on the caller's
    // install. Read before the sweep below can end the caller's session.
    const deviceKey =
      !installId && req.user?.sid
        ? await UserRefreshToken.deviceKeyOfSession(user.id, req.user.sid)
        : undefined;

    // Session limit, per client kind: a sign-in ends the user's other sessions
    // of its kind past the limit, least recently active first; their JWTs die
    // with their rows. API tokens are not sessions and are unaffected. The
    // bypass conditions live in `shouldEnforceSingleSession`, which EE overrides.
    // Without the limit, a sign-in still ends the sessions its own install
    // started: none of them is another device's.
    const swept = this.shouldEnforceSingleSession(req)
      ? await UserRefreshToken.deleteAllUserTokenOfClient(user.id, client, {
          keep: SESSION_LIMIT[client] - 1,
          installId,
        })
      : installId
      ? {
          ended: await UserRefreshToken.endInstallSessions(
            user.id,
            client,
            installId,
          ),
          legacy: false,
        }
      : undefined;

    // Rotated for users that pre-date the column, and to end a JWT without a
    // `sid`; the other kind's sessions recover by refreshing.
    if (!user.token_version || swept?.legacy) {
      user.token_version = randomTokenString();
      await User.update(user.id, {
        token_version: user.token_version,
      });
    }
    // The handshake checks only at connect. A legacy JWT has no session to
    // target, and the rotation above ended every JWT of the user anyway.
    if (swept?.legacy) {
      await NocoSocket.disconnectUsers([user.id]);
    } else {
      for (const sid of swept?.ended ?? []) {
        await NocoSocket.disconnectSession(user.id, sid);
      }
    }
    // req.user can predate a rotation earlier in this request (password
    // change, sign-out of other sessions).
    if (req.user) {
      req.user.token_version = user.token_version;
    }

    const sid = await UserRefreshToken.startSession({
      token: refreshToken,
      fk_user_id: user.id,
      client,
      meta: req.user?.extra,
      device: deviceLabel(req.headers?.['user-agent'], client),
      installId,
      deviceKey,
    });

    // A reset landing after the check above already swept sessions; this
    // one was written later, so end it here.
    if (expectTokenVersion) {
      const current = await User.get(userId);
      if (current?.token_version !== user.token_version) {
        await UserRefreshToken.deleteSession(userId, sid);
        NcError.authenticationRequired();
      }
    }

    // The JWT minted next (login/genJwt) belongs to this session.
    if (req.user) {
      req.user.sid = sid;
    }

    setTokenCookie(res, refreshToken, req);

    if (isSignIn) {
      await this.noteSignInDevice(req, res, user, client, installId).catch(
        (e) => this.logger.warn(`Sign-in device check: ${e?.message}`),
      );
    }
  }

  /** The user's signed-in devices; `current` is the one asking. */
  async listSessions(
    user: Pick<UserType, 'id'> & { sid?: string },
  ): Promise<SessionInfoType[]> {
    const sessions = await UserRefreshToken.listSessions(user.id);
    return sessions.map((session) => ({
      ...session,
      created_at: new Date(session.created_at).toISOString(),
      last_active_at: new Date(session.last_active_at).toISOString(),
      current: session.id === user.sid,
    }));
  }

  /** Ends one of the user's other sessions; false when it isn't a live one of theirs. */
  async signOutSession(userId: string, sid: string): Promise<boolean> {
    const ended = await UserRefreshToken.endSession(
      userId,
      sid,
      'signed_out_others',
    );
    // The socket handshake checks the session only once, at connect.
    if (ended) await NocoSocket.disconnectSession(userId, sid);
    return ended;
  }

  // Invalidates every session of the user, including the caller's; the caller
  // re-issues one for the current device. API tokens are left alone.
  async revokeAllSessions(
    user: Pick<UserType, 'id' | 'email'>,
    {
      revokeOAuthTokens = true,
      reason = 'signed_out_others',
    }: { revokeOAuthTokens?: boolean; reason?: SessionEndReason } = {},
  ) {
    await User.update(user.id, {
      email: user.email,
      token_version: randomTokenString(),
    });
    await UserRefreshToken.supersedeAllUserTokens(user.id, reason);
    // The socket handshake checks token_version only once, at connect.
    await NocoSocket.disconnectUsers([user.id]);
    if (revokeOAuthTokens) {
      await this.revokeAllOAuthTokensByUser(user.id);
    }
  }

  protected async revokeAllOAuthTokensByUser(userId: string) {
    await OAuthToken.revokeAllByUser(userId);
  }

  // "Also disconnect apps" on a password change/reset: OAuth grants and every
  // token the user minted. None of these are tied to token_version.
  protected async disconnectApps(userId: string) {
    await this.revokeAllOAuthTokensByUser(userId);
    await ApiToken.deleteByUser(userId);
    await MCPToken.bulkDelete({ fk_user_id: userId });
  }
}
