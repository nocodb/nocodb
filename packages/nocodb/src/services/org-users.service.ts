import { Injectable, Logger } from '@nestjs/common';
import {
  AppEvents,
  extractRolesObj,
  OrgUserRoles,
  PluginCategory,
  WorkspaceUserRoles,
} from 'nocodb-sdk';
import { v4 as uuidv4 } from 'uuid';
import validator from 'validator';
import type { UserType } from 'nocodb-sdk';
import type { NcRequest } from '~/interface/config';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { BaseUsersService } from '~/services/base-users/base-users.service';
import { MailService } from '~/services/mail/mail.service';
import { validatePayload } from '~/helpers';
import { NcBaseError, NcError } from '~/helpers/catchError';
import { aliasesWithoutAccount } from '~/helpers/emailAliasHelpers';
import { extractProps } from '~/helpers/extractProps';
import { randomTokenString } from '~/helpers/stringHelpers';
import { sanitiseUserObj } from '~/utils';
import { withSignupClaim } from '~/helpers/signupClaim';
import {
  ApiToken,
  BaseUser,
  MCPToken,
  PresignedUrl,
  SyncSource,
  User,
  UserRefreshToken,
} from '~/models';
import WorkspaceUser from '~/models/WorkspaceUser';
import { withInvitePending } from '~/helpers/storedTokenHash';

import Noco from '~/Noco';
import { MetaTable, RootScopes } from '~/utils/globals';
import { MailEvent } from '~/interface/Mail';
import { ensureUserInDefaultWorkspace } from '~/helpers/verifyDefaultWorkspace';
import { ensureUserInDefaultOrg } from '~/helpers/verifyDefaultOrg';
import { emailAliasNotAllowedMessage, sanitizeEmail } from '~/utils/emailUtils';

@Injectable()
export class OrgUsersService {
  private logger = new Logger(OrgUsersService.name);
  constructor(
    protected readonly baseUsersService: BaseUsersService,
    protected readonly appHooksService: AppHooksService,
    protected readonly mailService: MailService,
  ) {}

  async userList(param: {
    // todo: add better typing
    query: Record<string, any>;
  }) {
    const users = (await User.list(param.query)).map(withInvitePending);

    await PresignedUrl.signMetaIconImage(users);

    // Augment with workspace roles from default workspace
    if (Noco.ncDefaultWorkspaceId) {
      const wsUsers = await WorkspaceUser.userList({
        fk_workspace_id: Noco.ncDefaultWorkspaceId,
      });
      const wsRoleMap = new Map(wsUsers.map((wu) => [wu.fk_user_id, wu.roles]));
      for (const user of users) {
        (user as any).workspace_roles = wsRoleMap.get(user.id) || null;
      }
    }

    return users;
  }

  async userUpdate(param: {
    // todo: better typing
    user: Partial<UserType>;
    userId: string;
    req: NcRequest;
  }) {
    validatePayload('swagger.json#/components/schemas/OrgUserReq', param.user);

    const updateBody = extractProps(param.user, ['roles']);

    if (
      updateBody.roles &&
      ![OrgUserRoles.VIEWER, OrgUserRoles.CREATOR].includes(
        updateBody.roles as OrgUserRoles,
      )
    ) {
      NcError.badRequest('Invalid role');
    }

    const user = await User.get(param.userId);

    if (extractRolesObj(user.roles)[OrgUserRoles.SUPER_ADMIN]) {
      NcError.badRequest('Cannot update super admin roles');
    }

    await this.mailService.sendMail({
      mailEvent: MailEvent.ORGANIZATION_ROLE_UPDATE,
      payload: {
        req: param.req,
        user,
        newRole: param.user.roles as OrgUserRoles,
        oldRole: user.roles as OrgUserRoles,
      },
    });

    const result = await User.update(param.userId, {
      ...updateBody,
    });

    this.appHooksService.emit(AppEvents.ORG_USER_UPDATE, {
      userId: param.userId,
      orgId: 'default',
      oldRole: user.roles,
      newRole: updateBody.roles,
      req: param.req,
    });

    // The org role gates org-scoped operations only — upload, uploadViaURL,
    // genericGPT, testConnection, api tokens, bookmarks. It no longer cascades
    // to the default-workspace role, so changing it neither grants nor revokes
    // access to any workspace or base; workspace membership roles are the
    // enforced dimension there.
    if (updateBody.roles) {
      this.logger.warn(
        `Org role updated for user ${param.userId} — org roles do not grant or revoke workspace or base access; use workspace membership roles for that`,
      );
    }

    // Never return the raw row: it carries the password hash, salt and tokens.
    const safeUser = sanitiseUserObj(result);
    delete safeUser.token_version;
    return safeUser;
  }

  async userDelete(param: { userId: string; req?: NcRequest }) {
    const ncMeta = await Noco.ncMeta.startTransaction();
    try {
      const user = await User.get(param.userId, ncMeta);

      if (extractRolesObj(user.roles)[OrgUserRoles.SUPER_ADMIN]) {
        NcError.badRequest('Cannot delete super admin');
      }

      // Block deletion if user is SCIM-managed in any workspace
      const hasScimColumn = await ncMeta
        .knexConnection('nc_workspace_users')
        .columnInfo()
        .then((cols) => 'scim_managed' in cols)
        .catch(() => false);

      if (hasScimColumn) {
        const scimCount = await ncMeta
          .knexConnection('nc_workspace_users')
          .where('fk_user_id', param.userId)
          .where('scim_managed', true)
          .where(function () {
            this.where('deleted', false).orWhereNull('deleted');
          })
          .count('* as count')
          .first();

        if (scimCount && Number(scimCount.count) > 0) {
          NcError.badRequest(
            'This user is managed via SCIM in one or more workspaces. Removal must be done from the identity provider.',
          );
        }
      }

      // delete base user entry and assign to super admin
      const baseUsers = await BaseUser.getProjectsIdList(param.userId, ncMeta);

      // todo: clear cache

      // TODO: assign super admin as base owner
      for (const baseUser of baseUsers) {
        await BaseUser.delete(
          {
            workspace_id: baseUser.fk_workspace_id,
            base_id: baseUser.base_id,
          },
          baseUser.base_id,
          baseUser.fk_user_id,
          ncMeta,
        );
      }

      // delete sync source entry
      await SyncSource.deleteByUserId(param.userId, ncMeta);

      // delete workspace user entries (with cache invalidation)
      await WorkspaceUser.softDeleteByUser(param.userId, ncMeta);

      // soft-delete from org_users
      await ncMeta
        .knexConnection(MetaTable.ORG_USERS)
        .where('fk_user_id', param.userId)
        .update({ deleted: true, deleted_at: new Date().toISOString() });

      // delete refresh tokens
      await UserRefreshToken.deleteAllUserToken(param.userId, ncMeta);

      // delete api tokens (with cache invalidation)
      await ApiToken.deleteByUser(param.userId, ncMeta);

      // BaseUser.delete only clears MCP tokens for the base it leaves.
      await MCPToken.bulkDelete({ fk_user_id: param.userId }, ncMeta);

      // soft-delete user (preserves record for audit/cell data)
      await User.softDelete(param.userId, ncMeta);
      await ncMeta.commit();

      this.appHooksService.emit(AppEvents.ORG_USER_DELETE, {
        userId: param.userId,
        req: param.req,
      });
    } catch (e) {
      await ncMeta.rollback(e);
      if (e instanceof NcError || e instanceof NcBaseError) throw e;
      this.logger.error('Error deleting user', e);
      NcError.orgUserError('Bad Request');
    }

    return true;
  }

  async userAdd(param: {
    user: UserType;
    // todo: refactor
    req: NcRequest;
  }) {
    validatePayload('swagger.json#/components/schemas/OrgUserReq', param.user);

    // allow only viewer or creator role
    if (
      param.user.roles &&
      ![OrgUserRoles.VIEWER, OrgUserRoles.CREATOR].includes(
        param.user.roles as OrgUserRoles,
      )
    ) {
      NcError.badRequest('Invalid role');
    }

    // extract emails from request body
    const emails = (param.user.email || '')
      .toLowerCase()
      .split(/\s*,\s*/)
      .map((v) => sanitizeEmail(v))
      .filter(Boolean);

    // check for invalid emails
    const invalidEmails = emails.filter((v) => !validator.isEmail(v));

    if (!emails.length) {
      return NcError.badRequest('Invalid email address');
    }
    if (invalidEmails.length) {
      NcError.badRequest('Invalid email address : ' + invalidEmails.join(', '));
    }

    const aliasEmails = await aliasesWithoutAccount(emails);
    if (aliasEmails.length) {
      NcError.badRequest(emailAliasNotAllowedMessage(aliasEmails));
    }

    const error = [];

    for (const email of emails) {
      const invite_token = uuidv4();
      // add user to base if user already exist
      let user = await User.getByCanonicalEmail(email);

      if (user) {
        NcError.badRequest('User already exist');
      } else {
        // create new user with invite token; a signup racing it fails like the check above
        user = await withSignupClaim(
          email,
          () => User.getByCanonicalEmail(email),
          () =>
            User.insert({
              invite_token,
              invite_token_expires: new Date(Date.now() + 24 * 60 * 60 * 1000),
              email,
              roles: param.user.roles || OrgUserRoles.VIEWER,
              token_version: randomTokenString(),
            }),
        );
        try {
          // Add user to default workspace with NO_ACCESS —
          // role management happens at workspace or base level, not org invite
          await ensureUserInDefaultWorkspace(
            user.id,
            WorkspaceUserRoles.NO_ACCESS,
          );

          await ensureUserInDefaultOrg(user.id);

          const count = await User.count();

          this.appHooksService.emit(AppEvents.ORG_USER_INVITE, {
            user,
            count,
            req: param.req,
          });

          // in case of single user check for smtp failure
          // and send back token if failed
          if (emails.length === 1) {
            try {
              const res = await this.mailService.sendMail({
                mailEvent: MailEvent.ORGANIZATION_INVITE,
                payload: {
                  user,
                  req: param.req,
                  token: invite_token,
                },
              });

              if (!res) {
                // A configured mailer that returned false failed to send
                return {
                  invite_token,
                  email,
                  mail_failed: await this.mailService.isConfigured(),
                };
              }
            } catch (e) {
              return { invite_token, email, mail_failed: true };
            }
          } else {
            await this.mailService.sendMail({
              mailEvent: MailEvent.ORGANIZATION_INVITE,
              payload: {
                user,
                req: param.req,
                token: invite_token,
              },
            });
          }
        } catch (e) {
          this.logger.error(e.message, e.stack);
          if (emails.length === 1) {
            NcError.orgUserError('Bad Request');
          } else {
            error.push({ email, error: e.message });
          }
        }
      }
    }

    if (emails.length === 1) {
      return {
        msg: 'success',
      };
    } else {
      return { msg: 'success', emails, error };
    }
  }

  async userSettings(_param): Promise<any> {
    NcError.notImplemented();
  }

  async userInviteResend(param: {
    userId: string;
    req: NcRequest;
  }): Promise<any> {
    const user = await User.get(param.userId);

    if (!user) {
      NcError.userNotFound(param.userId);
    }

    const pluginData = await Noco.ncMeta.metaGet2(
      RootScopes.ROOT,
      RootScopes.ROOT,
      MetaTable.PLUGIN,
      {
        category: PluginCategory.EMAIL,
        active: true,
      },
    );

    // Check before rotating: the old link must keep working when no mail can go out.
    if (!pluginData) {
      NcError.badRequest(
        `No email plugin set up. Add one from the App Store to resend the invite.`,
      );
    }

    const previousInvite = {
      invite_token: user.invite_token,
      invite_token_expires: user.invite_token_expires,
    };
    const invite_token = uuidv4();

    await User.update(user.id, {
      invite_token,
      invite_token_expires: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const sent = await this.mailService.sendMail({
      mailEvent: MailEvent.ORGANIZATION_INVITE,
      payload: {
        user,
        req: param.req,
        token: invite_token,
      },
    });

    // sendMail reports SMTP failures as false rather than throwing
    if (!sent) {
      await User.update(user.id, previousInvite);
      NcError.badRequest(
        `Invite email not sent. Check the email plugin and site URL, then resend.`,
      );
    }

    this.appHooksService.emit(AppEvents.ORG_USER_RESEND_INVITE, {
      user: user as UserType,
      req: param.req,
    });

    return true;
  }

  async generateResetUrl(param: { userId: string; siteUrl: string }) {
    const user = await User.get(param.userId);

    if (!user) {
      NcError.userNotFound(param.userId);
    }
    const token = uuidv4();
    await User.update(user.id, {
      email: user.email,
      reset_password_token: token,
      reset_password_expires: new Date(Date.now() + 60 * 60 * 1000),
      token_version: randomTokenString(),
    });

    return {
      reset_password_token: token,
      reset_password_url: param.siteUrl + `/reset/${token}`,
    };
  }

  async appSettingsGet() {
    return await Noco.getAppSettings();
  }

  async appSettingsSet(param: { settings: any }) {
    const abuseEmail = param.settings?.abuse_contact_email;
    if (abuseEmail !== undefined) {
      if (typeof abuseEmail !== 'string') {
        NcError.badRequest('Invalid abuse contact email');
      }
      param.settings.abuse_contact_email = abuseEmail.trim();
      if (
        param.settings.abuse_contact_email &&
        !validator.isEmail(param.settings.abuse_contact_email)
      ) {
        NcError.badRequest('Invalid abuse contact email');
      }
    }
    await Noco.updateAppSettings(param.settings);
    return true;
  }
}
