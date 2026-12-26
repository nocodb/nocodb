import { Injectable, Logger } from '@nestjs/common';
import {
  AppEvents,
  EventType,
  extractRolesObj,
  OrderedProjectRoles,
  OrgUserRoles,
  PluginCategory,
  ProjectRoles,
  WorkspaceRolesToProjectRoles,
  WorkspaceUserRoles,
} from 'nocodb-sdk';
import { v4 as uuidv4 } from 'uuid';
import validator from 'validator';
import type {
  ProjectUserReqType,
  ProjectUserUpdateReqType,
  UserType,
} from 'nocodb-sdk';
import type { NcContext, NcRequest } from '~/interface/config';
import { validatePayload } from '~/helpers';
import Noco from '~/Noco';
import {
  isSignupClaimTimeout,
  withSignupClaimsHeld,
} from '~/helpers/signupClaim';
import { AppHooksService } from '~/services/app-hooks/app-hooks.service';
import { NcError } from '~/helpers/catchError';
import { aliasesWithoutAccount } from '~/helpers/emailAliasHelpers';
import { PagedResponseImpl } from '~/helpers/PagedResponse';
import { randomTokenString } from '~/helpers/stringHelpers';
import { Base, BaseUser, PresignedUrl, User } from '~/models';
import { MetaTable, RootScopes } from '~/utils/globals';
import { extractProps } from '~/helpers/extractProps';
import { getProjectRole, getProjectRolePower } from '~/utils/roleHelper';
import { MailService } from '~/services/mail/mail.service';
import { ensureUserInDefaultWorkspace } from '~/helpers/verifyDefaultWorkspace';
import { MailEvent } from '~/interface/Mail';
import { emailAliasNotAllowedMessage, sanitizeEmail } from '~/utils/emailUtils';
import { sanitizeBase } from '~/helpers/sanitizeBase';
import NocoSocket from '~/socket/NocoSocket';

@Injectable()
export class BaseUsersService {
  protected readonly logger = new Logger(BaseUsersService.name);

  constructor(
    protected appHooksService: AppHooksService,
    protected readonly mailService: MailService,
  ) {}

  async userList(
    context: NcContext,
    param: { baseId: string; mode?: 'full' | 'viewer' },
  ) {
    // Copies: a cached context shares the list with its other readers, and
    // this changes the users.
    const baseUsers = (
      await BaseUser.getUsersList(context, {
        base_id: param.baseId,
        mode: param.mode,
      })
    ).map((u) => ({ ...u }));

    // Signup with a matching token resets the password, and SSO accounts keep
    // a stale token with no password, so no token may reach the roster.
    for (const baseUser of baseUsers) delete baseUser.invite_token;

    await PresignedUrl.signMetaIconImage(baseUsers);

    return new PagedResponseImpl(baseUsers, {
      count: baseUsers.length,
    });
  }

  // Validates and authorizes an invite without writing anything.
  async preUserInvite(
    context: NcContext,
    param: {
      baseId: string;
      baseUser: ProjectUserReqType;
      req: NcRequest;
      workspaceInvited?: boolean;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<{ emails: string[] }> {
    validatePayload(
      'swagger.json#/components/schemas/ProjectUserReq',
      param.baseUser,
    );

    if (
      getProjectRolePower({
        base_roles: extractRolesObj(param.baseUser.roles),
      }) > getProjectRolePower(param.req.user)
    ) {
      NcError.forbidden(`Insufficient privilege to invite with this role`);
    }

    if (
      ![
        ProjectRoles.OWNER,
        ProjectRoles.CREATOR,
        ProjectRoles.EDITOR,
        ProjectRoles.COMMENTER,
        ProjectRoles.VIEWER,
        ProjectRoles.INHERIT,
        ProjectRoles.NO_ACCESS,
      ].includes(param.baseUser.roles as ProjectRoles)
    ) {
      NcError.baseUserError('Invalid role');
    }

    const emails = (param.baseUser.email || '')
      .toLowerCase()
      .split(/\s*,\s*/)
      .map((v) => sanitizeEmail(v))
      .filter(Boolean);

    // check for invalid emails
    const invalidEmails = emails.filter((v) => !validator.isEmail(v));
    if (!emails.length) {
      return NcError.baseUserError('Invalid email address');
    }
    if (invalidEmails.length) {
      NcError.baseUserError(
        'Invalid email address : ' + invalidEmails.join(', '),
      );
    }

    const aliasEmails = await aliasesWithoutAccount(emails, ncMeta);
    if (aliasEmails.length) {
      NcError.baseUserError(emailAliasNotAllowedMessage(aliasEmails));
    }

    const reverseOrderedProjectRoles = [...OrderedProjectRoles].reverse();
    const newRolePower = reverseOrderedProjectRoles.indexOf(
      param.baseUser.roles as ProjectRoles,
    );

    // Check if current user has sufficient privilege to assign this role
    if (newRolePower > getProjectRolePower(param.req.user)) {
      NcError.forbidden(`Insufficient privilege to assign this role`);
    }

    await this.assertNoExistingMembers(context, param.baseId, emails, ncMeta);
    await this.assertNoHigherMembers(context, param, emails, ncMeta);

    return { emails };
  }

  async userInvite(
    context: NcContext,
    param: {
      baseId: string;
      baseUser: ProjectUserReqType;
      req: NcRequest;
      workspaceInvited?: boolean;
      registeredEmails?: string[];
      invite_token?: string;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<any> {
    const { emails } = await this.preUserInvite(context, param, ncMeta);

    const error = [];

    for (const email of emails) {
      // Reuse the caller's token when there is one — the workspace invite that
      // precedes this call already stored it on the row.
      const invite_token = param.invite_token || uuidv4();
      // add user to base if user already exist (canonical lookup handles alias variants)
      let user = await User.getByCanonicalEmail(email, ncMeta);

      const base = await Base.get(context, param.baseId, ncMeta);

      if (!base) {
        return NcError.baseNotFound(param.baseId);
      }

      if (!user) {
        // Claimed until the commit, for this address only, so a signup cannot
        // add a second account meanwhile.
        let claimError: unknown;
        const outcome = await withSignupClaimsHeld([email], async () => {
          // A signup may have created the account while this waited.
          if (await User.getByCanonicalEmail(email, ncMeta)) return 'raced';
          // One unit, so a failed invite leaves no account or membership behind.
          const transaction = await ncMeta.startTransaction();
          try {
            // create new user with invite token
            const created = await User.insert(
              {
                invite_token,
                invite_token_expires: new Date(
                  Date.now() + 24 * 60 * 60 * 1000,
                ),
                email,
                roles: OrgUserRoles.VIEWER,
                token_version: randomTokenString(),
              },
              transaction,
            );

            // Ensure user exists in default workspace with NO_ACCESS —
            // role management happens at workspace or base level
            await ensureUserInDefaultWorkspace(
              created.id,
              WorkspaceUserRoles.NO_ACCESS,
              transaction,
            );

            // add user to base
            await BaseUser.insert(
              context,
              {
                base_id: param.baseId,
                fk_user_id: created.id,
                roles: param.baseUser.roles,
                invited_by: param.req?.user?.id,
              },
              transaction,
            );

            await transaction.commit();
            return created;
          } catch (e) {
            await transaction.rollback();
            this.logger.error(e.message, e.stack);
            return 'failed';
          }
        }).catch((e) => {
          claimError = e;
          // Another request held the address too long: fail this one only.
          if (isSignupClaimTimeout(e)) return 'unclaimed' as const;
          this.logger.error(e.message, e.stack);
          return 'failed' as const;
        });

        if (outcome === 'raced') {
          // A signup created the account meanwhile: invite it as an existing user.
          user = await User.getByCanonicalEmail(email, ncMeta);
        }
        if (!user && typeof outcome === 'string') {
          if (emails.length === 1) {
            if (claimError) throw claimError;
            NcError.get(context).baseUserError('Bad Request');
          }
          error.push({
            email,
            error:
              outcome === 'unclaimed'
                ? 'Unable to invite user right now, please retry'
                : 'Failed to invite user',
          });
          continue;
        } else if (typeof outcome !== 'string') {
          const invited: User = outcome;

          this.appHooksService.emit(AppEvents.PROJECT_INVITE, {
            base,
            user: invited,
            role: param.baseUser.roles,
            req: param.req,
            invitedBy: param.req?.user,
            context,
          });

          await this.broadcastBaseUserEvent(
            context,
            {
              action: 'base_user_add',
              baseId: param.baseId,
              userId: invited.id,
              base,
            },
            ncMeta,
          );

          try {
            await this.mailService.sendMail(
              {
                mailEvent: MailEvent.BASE_INVITE,
                payload: {
                  req: param.req,
                  user: invited,
                  base: base,
                  role: (param.baseUser.roles || 'editor') as ProjectRoles,
                  token: invite_token,
                },
              },
              ncMeta,
            );
          } catch (e) {
            this.logger.error(e.message, e.stack);
            // A new row's link can be shared by hand when the mail fails.
            if (emails.length === 1) return { invite_token, email };
            error.push({ email, error: 'Failed to send invite email' });
          }
          continue;
        }
      }

      if (user) {
        // check if this user has been added to this base
        const baseUser = await BaseUser.get(
          context,
          param.baseId,
          user.id,
          ncMeta,
        );

        const targetUser =
          baseUser &&
          (await User.getWithRoles(
            context,
            user.id,
            {
              user,
              baseId: param.baseId,
              workspaceId: context.workspace_id,
            },
            ncMeta,
          ));

        // if old role is owner and there is only one owner then restrict update
        if (targetUser && this.isOldRoleIsOwner(targetUser, base)) {
          const baseUsers = await BaseUser.getUsersList(
            context,
            {
              base_id: param.baseId,
            },
            ncMeta,
          );
          this.checkMultipleOwnerExist(baseUsers, base);
          await this.ensureBaseOwner(
            context,
            {
              baseUsers,
              ignoreUserId: user.id,
              baseId: param.baseId,
              req: param.req,
            },
            ncMeta,
          );
        }

        // if already exists and has a role then throw error
        if (baseUser?.is_mapped && baseUser?.roles) {
          NcError.baseUserError(
            `${user.email} with role ${baseUser.roles} already exists in this base`,
          );
        }
        // if user exist and role is not assigned then assign role by updating base user
        else if (baseUser?.is_mapped) {
          await BaseUser.updateRoles(
            context,
            param.baseId,
            user.id,
            param.baseUser.roles,
            ncMeta,
          );
          await this.mailService.sendMail(
            {
              mailEvent: MailEvent.BASE_ROLE_UPDATE,
              payload: {
                req: param.req,
                user: user,
                base: base,
                oldRole: (getProjectRole(baseUser) ??
                  this.getInheritedBaseRole({
                    base,
                    workspaceRole: (baseUser as any)?.workspace_roles,
                  })) as ProjectRoles,
                newRole: (param.baseUser.roles || 'editor') as ProjectRoles,
              },
            },
            ncMeta,
          );
        } else {
          await BaseUser.insert(
            context,
            {
              base_id: param.baseId,
              fk_user_id: user.id,
              roles: param.baseUser.roles || 'editor',
              invited_by: param.req?.user?.id,
            },
            ncMeta,
          );

          if (param?.workspaceInvited) {
            // buildUrl turns any token into a /signup/<token> link, which only
            // resolves if that token is on the row. Send one only to accounts
            // the workspace invite just created or that never finished signup;
            // everyone else (incl. passwordless SSO/OAuth accounts) gets the
            // base deep link.
            const needsSignupLink =
              !!param.registeredEmails?.includes(email) || !!user.invite_token;

            if (needsSignupLink) {
              await User.update(
                user.id,
                {
                  invite_token,
                  invite_token_expires: new Date(
                    Date.now() + 24 * 60 * 60 * 1000,
                  ),
                },
                ncMeta,
              );
            }

            await this.mailService.sendMail(
              {
                mailEvent: MailEvent.BASE_INVITE,
                payload: {
                  req: param.req,
                  user: user,
                  base: base,
                  role: (param.baseUser.roles || 'editor') as ProjectRoles,
                  token: needsSignupLink ? invite_token : null,
                },
              },
              ncMeta,
            );
          } else {
            await this.mailService.sendMail(
              {
                mailEvent: MailEvent.BASE_ROLE_UPDATE,
                payload: {
                  req: param.req,
                  user: user,
                  base: base,
                  oldRole: (getProjectRole(baseUser) ??
                    this.getInheritedBaseRole({
                      base,
                      workspaceRole: (baseUser as any)?.workspace_roles,
                    })) as ProjectRoles,
                  newRole: (param.baseUser.roles || 'editor') as ProjectRoles,
                },
              },
              ncMeta,
            );
          }
        }

        this.appHooksService.emit(AppEvents.PROJECT_INVITE, {
          base,
          user,
          role: param.baseUser.roles,
          invitedBy: param.req?.user,
          req: param.req,
          context,
        });

        await this.broadcastBaseUserEvent(
          context,
          {
            action: baseUser?.is_mapped ? 'base_user_update' : 'base_user_add',
            baseId: param.baseId,
            userId: user.id,
            base,
          },
          ncMeta,
        );
      }
    }
    if (emails.length === 1) {
      return {
        msg: 'The user has been invited successfully',
      };
    } else {
      return { msg: 'success', emails, error };
    }
  }

  /**
   * Refuse addresses that already hold a role, as one message, before anything
   * is written.
   *
   * Checking inside the invite loop instead means the first duplicate aborts a
   * run that has already invited the addresses ahead of it, and on the EE path
   * that throw unwinds a transaction mid-flight. A lone address keeps the
   * in-loop wording, which already names the role; with several, all the caller
   * needs is which ones to take out.
   */
  protected async assertNoExistingMembers(
    context: NcContext,
    baseId: string,
    emails: string[],
    ncMeta = Noco.ncMeta,
  ) {
    if (emails.length < 2) return;

    const alreadyMembers: string[] = [];

    for (const email of emails) {
      const user = await User.getByCanonicalEmail(email, ncMeta);

      if (!user) continue;

      const baseUser = await BaseUser.get(context, baseId, user.id, ncMeta);

      if (baseUser?.is_mapped && baseUser?.roles) {
        alreadyMembers.push(user.email);
      }
    }

    if (!alreadyMembers.length) return;

    NcError.get(context).baseUserError(
      `${alreadyMembers.join(', ')} ${
        alreadyMembers.length === 1 ? 'is' : 'are'
      } already part of this base`,
    );
  }

  /**
   * Refuses to invite members who outrank the inviter. One whose role comes
   * from the workspace or a team has no base row yet, and the row an invite
   * writes would override that role.
   */
  protected async assertNoHigherMembers(
    context: NcContext,
    param: { baseId: string; req: NcRequest },
    emails: string[],
    ncMeta = Noco.ncMeta,
  ) {
    for (const email of emails) {
      const user = await User.getByCanonicalEmail(email, ncMeta);
      if (!user) continue;

      const baseUser = await BaseUser.get(
        context,
        param.baseId,
        user.id,
        ncMeta,
      );
      // An explicit role is never overwritten: the invite reports it instead.
      if (!baseUser || (baseUser.is_mapped && baseUser.roles)) continue;

      const target = await User.getWithRoles(
        context,
        user.id,
        {
          user,
          baseId: param.baseId,
          workspaceId: context.workspace_id,
        },
        ncMeta,
      );

      if (getProjectRolePower(target) > getProjectRolePower(param.req.user)) {
        NcError.get(context).forbidden('Insufficient privilege to update user');
      }
    }
  }

  protected getInheritedBaseRole({
    base,
    workspaceRole,
  }: {
    workspaceRole: string | Record<string, boolean>;
    base: Base;
  }) {
    if (base?.default_role) return base?.default_role;

    if (
      workspaceRole !== null &&
      workspaceRole !== undefined &&
      typeof workspaceRole === 'object'
    ) {
      const wsRole = Object.keys(workspaceRole).filter(
        (role) => workspaceRole?.[role],
      )[0];

      return wsRole && WorkspaceRolesToProjectRoles[wsRole];
    }

    return WorkspaceRolesToProjectRoles[workspaceRole as string];
  }

  async baseUserUpdate(
    context: NcContext,
    param: {
      userId: string;
      baseUser: ProjectUserUpdateReqType;
      req: NcRequest;
      baseId: string;
      // Set when `ncMeta` is the caller's transaction: post-commit work goes here.
      afterCommit?: (fn: () => Promise<void>) => void;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<any> {
    validatePayload(
      'swagger.json#/components/schemas/ProjectUserUpdateReq',
      param.baseUser,
    );

    if (!param.baseId) {
      NcError.baseUserError('Missing base id');
    }

    const base = await Base.get(context, param.baseId, ncMeta);

    if (!base) {
      return NcError.baseNotFound(param.baseId);
    }

    if (
      ![
        ProjectRoles.OWNER,
        ProjectRoles.CREATOR,
        ProjectRoles.EDITOR,
        ProjectRoles.COMMENTER,
        ProjectRoles.VIEWER,
        ProjectRoles.INHERIT,
        ProjectRoles.NO_ACCESS,
      ].includes(param.baseUser.roles as ProjectRoles)
    ) {
      NcError.baseUserError('Invalid role');
    }

    const user = await User.get(param.userId, ncMeta);

    if (!user) {
      NcError.baseUserError(`User with id '${param.userId}' doesn't exist`);
    }

    const targetUser = await User.getWithRoles(
      context,
      param.userId,
      {
        user,
        baseId: param.baseId,
        workspaceId: base.fk_workspace_id,
      },
      ncMeta,
    );

    if (!targetUser) {
      NcError.baseUserError(
        `User with id '${param.userId}' doesn't exist in this base`,
      );
    }

    const reverseOrderedProjectRoles = [...OrderedProjectRoles].reverse();
    const newRolePower = reverseOrderedProjectRoles.indexOf(
      param.baseUser.roles as ProjectRoles,
    );

    // Check if current user has sufficient privilege to assign this role
    if (newRolePower > getProjectRolePower(param.req.user)) {
      NcError.forbidden(`Insufficient privilege to assign this role`);
    }

    if (getProjectRolePower(targetUser) > getProjectRolePower(param.req.user)) {
      NcError.forbidden(`Insufficient privilege to update user`);
    }

    // if old role is owner and there is only one owner then restrict update
    if (this.isOldRoleIsOwner(targetUser, base)) {
      const baseUsers = await BaseUser.getUsersList(
        context,
        {
          base_id: param.baseId,
        },
        ncMeta,
      );
      await this.checkMultipleOwnerExist(baseUsers, base);
      await this.ensureBaseOwner(
        context,
        {
          baseUsers,
          ignoreUserId: param.userId,
          baseId: param.baseId,
          req: param.req,
        },
        ncMeta,
      );
    }

    const oldBaseUser = await BaseUser.get(
      context,
      param.baseId,
      param.userId,
      ncMeta,
    );

    if (oldBaseUser) {
      await BaseUser.updateRoles(
        context,
        param.baseId,
        param.userId,
        param.baseUser.roles,
        ncMeta,
      );
    } else {
      await BaseUser.insert(
        context,
        {
          base_id: param.baseId,
          fk_user_id: param.userId,
          roles: param.baseUser.roles,
          invited_by: param.req?.user?.id,
        },
        ncMeta,
      );
    }

    const postCommit = async () => {
      await this.mailService.sendMail(
        {
          mailEvent: MailEvent.BASE_ROLE_UPDATE,
          payload: {
            req: param.req,
            user: user,
            base,
            oldRole: (getProjectRole(targetUser) ??
              this.getInheritedBaseRole({
                base,
                workspaceRole: (targetUser as any)?.workspace_roles,
              })) as ProjectRoles,
            newRole: (param.baseUser.roles || 'editor') as ProjectRoles,
          },
        },
        // Deferred work runs once the caller's transaction is gone.
        param.afterCommit ? Noco.ncMeta : ncMeta,
      );

      this.appHooksService.emit(AppEvents.PROJECT_USER_UPDATE, {
        base,
        user,
        baseUser: param.baseUser,
        oldBaseUser: oldBaseUser as Partial<ProjectUserReqType>,
        req: param.req,
        context,
      });

      await this.broadcastBaseUserEvent(
        context,
        {
          action: 'base_user_update',
          baseId: param.baseId,
          userId: param.userId,
          base,
        },
        param.afterCommit ? Noco.ncMeta : ncMeta,
      );
    };
    if (param.afterCommit) param.afterCommit(postCommit);
    else await postCommit();

    return {
      msg: 'User has been updated successfully',
    };
  }

  /**
   * Checks if the user's current role is OWNER.
   * This considers both base roles and workspace roles.
   */
  protected isOldRoleIsOwner(targetUser, base: Base) {
    // Super admins get OWNER via override, not from an actual base role —
    // don't treat them as a real base owner for the single-owner guard
    if (extractRolesObj(targetUser.roles)?.[OrgUserRoles.SUPER_ADMIN]) {
      return false;
    }

    // Check if a base role is defined and if it includes the OWNER role.
    if (targetUser.base_roles) {
      const baseRole = getProjectRole(targetUser);
      if (baseRole) {
        return baseRole === ProjectRoles.OWNER;
      }
    }

    // Check if workspace_roles are present and if OWNER role is derived from them.
    if (
      !base?.default_role &&
      (targetUser as { workspace_roles?: string }).workspace_roles
    ) {
      return extractRolesObj(
        (targetUser as { workspace_roles?: string }).workspace_roles,
      )?.[WorkspaceUserRoles.OWNER];
    }

    // Return false if no OWNER role is found.
    return false;
  }

  /**
   * Ensures that at least one owner exists among the base users.
   * Throws a bad request error if no valid owner is found.
   */
  protected checkMultipleOwnerExist(
    baseUsers: (Partial<User> & BaseUser)[],
    base: Base,
  ) {
    const ownersCount = baseUsers.filter((u) => {
      // Check if the user has an explicit OWNER role in base roles.
      if (u.roles?.includes(ProjectRoles.OWNER)) return true;

      // If no base roles, check if the workspace role maps to an OWNER role.
      // if default role is set, it will be used as the user role
      if (!u.roles && (u as { workspace_roles?: string }).workspace_roles) {
        // if default role assigned consider default role since workspace role will be overridden by default role
        if (base.default_role) {
          // return false since `default_role` never be owner
          return false;
        }

        return (
          WorkspaceRolesToProjectRoles[
            (
              u as {
                workspace_roles?: string;
              }
            ).workspace_roles
          ] === ProjectRoles.OWNER
        );
      }
      return false;
    }).length;

    // Throw error if no valid owner is found.
    if (ownersCount <= 1) {
      NcError.baseUserError('At least one owner is required');
    }
  }

  /**
   * Ensures that a base has an assigned owner.
   * If no direct owner is found, assigns ownership to the first user
   * whose role is derived from the workspace role.
   */
  protected async ensureBaseOwner(
    context,
    {
      baseUsers,
      ignoreUserId,
      baseId,
      req,
      base: _base,
    }: {
      baseUsers: (Partial<User> & BaseUser)[];
      ignoreUserId: string;
      baseId: string;
      req: NcRequest;
      base?: Base;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const base = _base || (await Base.get(context, baseId, ncMeta));

    // Check if at least one user (excluding ignored user) has an assigned OWNER role.
    const ownerUser = baseUsers.find(
      (u) => u.id !== ignoreUserId && u.roles?.includes(ProjectRoles.OWNER),
    );

    // If an owner exists, no further action is required.
    if (ownerUser) {
      return;
    }

    // Find the first user (excluding ignored user) with an OWNER role derived from workspace roles.
    const derivedOwner = baseUsers.find(
      (u) =>
        u.id !== ignoreUserId &&
        this.getInheritedBaseRole({
          base: base,
          workspaceRole: (u as { workspace_roles?: string }).workspace_roles,
        }) === ProjectRoles.OWNER,
    );

    // If no derived owner is found, return early.
    if (!derivedOwner) {
      return;
    }

    // Check if the baseUser already exists for the derived owner.
    const baseUser = await BaseUser.get(
      context,
      baseId,
      derivedOwner.id,
      ncMeta,
    );

    if (baseUser) {
      // Update the role to OWNER if the baseUser already exists.
      await BaseUser.updateRoles(
        context,
        baseId,
        derivedOwner.id,
        ProjectRoles.OWNER,
        ncMeta,
      );
    } else {
      // Insert a new baseUser with OWNER role if it doesn't exist.
      await BaseUser.insert(
        context,
        {
          base_id: baseId,
          fk_user_id: derivedOwner.id,
          roles: ProjectRoles.OWNER,
          invited_by: req?.user?.id,
        },
        ncMeta,
      );
    }
  }

  async baseUserDelete(
    context: NcContext,
    param: {
      baseId: string;
      userId: string;
      // todo: refactor
      req: any;
    },
    ncMeta = Noco.ncMeta,
  ): Promise<any> {
    const base_id = param.baseId;

    if (param.req.user?.id === param.userId) {
      NcError.baseUserError("Admin can't delete themselves!");
    }

    const user = await User.get(param.userId, ncMeta);

    const base = await Base.get(context, base_id, ncMeta);

    if (!user) {
      NcError.userNotFound(param.userId);
    }

    if (!param.req.user?.base_roles?.owner) {
      if (user.roles?.split(',').includes('super'))
        NcError.forbidden(
          'Insufficient privilege to delete a super admin user.',
        );
    }

    const baseUser = await User.getWithRoles(
      context,
      param.userId,
      {
        baseId: base_id,
        workspaceId: base.fk_workspace_id,
        user,
      },
      ncMeta,
    );

    // check if user have access to delete user based on role power
    if (getProjectRolePower(baseUser) > getProjectRolePower(param.req.user)) {
      NcError.forbidden('Insufficient privilege to delete user');
    }

    // if old role is owner and there is only one owner then restrict to delete
    if (this.isOldRoleIsOwner(baseUser, base)) {
      const baseUsers = await BaseUser.getUsersList(
        context,
        {
          base_id: param.baseId,
        },
        ncMeta,
      );
      this.checkMultipleOwnerExist(baseUsers, base);
      await this.ensureBaseOwner(
        context,
        {
          baseUsers,
          ignoreUserId: param.userId,
          baseId: param.baseId,
          req: param.req,
        },
        ncMeta,
      );
    }

    // block self delete if user is owner or super
    if (
      param.req.user.id === param.userId &&
      param.req.user.roles.includes('owner')
    ) {
      NcError.badRequest("Admin can't delete themselves!");
    }

    await BaseUser.delete(context, base_id, param.userId, ncMeta);

    this.appHooksService.emit(AppEvents.PROJECT_USER_DELETE, {
      base,
      user,
      req: param.req,
      context,
    });

    await this.broadcastBaseUserEvent(
      context,
      { action: 'base_user_remove', baseId: base_id, userId: param.userId },
      ncMeta,
    );

    return true;
  }

  async baseUserInviteResend(
    context: NcContext,
    param: {
      userId: string;
      baseUser: ProjectUserReqType;
      baseId: string;
      // todo: refactor
      req: any;
    },
  ): Promise<any> {
    const user = await User.get(param.userId);

    if (!user) {
      NcError.baseUserError(`User with id '${param.userId}' not found`);
    }

    const base = await Base.get(context, param.baseId);

    if (!base) {
      return NcError.baseNotFound(param.baseId);
    }

    // `userId` is looked up instance-wide, so check membership before minting
    // anything. `BaseUser.get` returns a row for any user (workspace member in
    // EE), so only `is_mapped` proves an explicit base membership.
    const baseUser = await BaseUser.get(context, param.baseId, user.id);

    if (!baseUser?.is_mapped) {
      NcError.baseUserError(
        `User with id '${param.userId}' is not invited to this base`,
      );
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

    if (!pluginData) {
      NcError.baseUserError(
        `No email plugin set up. Add one from the App Store to resend the invite.`,
      );
    }

    // Signup clears the token, so only a pending invite still holds one. A
    // token minted for a finished account would let its holder reset the
    // password through signup.
    const needsSignupLink = !!user.invite_token;
    const invite_token = needsSignupLink ? uuidv4() : null;
    const previousInvite = {
      invite_token: user.invite_token,
      invite_token_expires: user.invite_token_expires,
    };

    if (needsSignupLink) {
      await User.update(user.id, {
        invite_token,
        invite_token_expires: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
    }

    const sent = await this.mailService.sendMail({
      mailEvent: MailEvent.BASE_INVITE,
      payload: {
        req: param.req,
        user: user,
        base: base,
        role: (baseUser.roles || 'editor') as ProjectRoles,
        token: invite_token,
      },
    });

    // No mail went out: keep the link the admin already has working.
    if (!sent && needsSignupLink) {
      await User.update(user.id, previousInvite);
    }

    this.appHooksService.emit(AppEvents.PROJECT_USER_RESEND_INVITE, {
      base,
      user,
      baseUser: param.baseUser,
      req: param.req,
      context,
    });

    return true;
  }

  async baseUserMetaUpdate(
    context: NcContext,
    param: {
      body: any;
      baseId: string;
      user: UserType;
      req: NcRequest;
    },
  ) {
    // update base user data
    const baseUserData = extractProps(param.body, [
      'starred',
      'order',
      'hidden',
    ]);

    const base = await Base.get(context, param.baseId);

    if (Object.keys(baseUserData).length) {
      const existingBaseUserData = await BaseUser.get(
        context,
        param.baseId,
        param.user?.id,
      );

      // create new base user if it doesn't exist; inherit keeps their access unchanged
      if (!existingBaseUserData?.is_mapped) {
        await BaseUser.insert(context, {
          ...baseUserData,
          base_id: param.baseId,
          fk_user_id: param.user?.id,
          roles: ProjectRoles.INHERIT,
        });
        this.appHooksService.emit(AppEvents.PROJECT_UPDATE, {
          base: base,
          updateObj: baseUserData,
          oldBaseObj: { ...base, ...existingBaseUserData },
          user: param.user,
          req: param.req,
          context,
        });
      } else {
        await BaseUser.update(
          context,
          param.baseId,
          param.user?.id,
          baseUserData,
        );
        this.appHooksService.emit(AppEvents.PROJECT_UPDATE, {
          base: base,
          updateObj: baseUserData,
          oldBaseObj: { ...base, ...existingBaseUserData },
          user: param.user,
          req: param.req,
          context,
        });
      }
    }

    return true;
  }

  // The base broadcast skips anyone without access, so a user who just lost
  // theirs gets a copy of their own.
  protected async broadcastBaseUserEvent(
    context: NcContext,
    params: {
      action: 'base_user_add' | 'base_user_update' | 'base_user_remove';
      baseId: string;
      userId: string;
      base?: Base;
    },
    ncMeta = Noco.ncMeta,
  ) {
    const { action, baseId, userId, base } = params;

    const row: Partial<BaseUser> & {
      invite_token?: string;
      workspace_roles?: string;
    } = (await BaseUser.get(context, baseId, userId, ncMeta)) ?? {};
    // invite_token completes a pending invitee's signup; members must not see it.
    const { invite_token: _inviteToken, ...rest } = row;
    const baseUser = { ...rest, base_id: baseId, fk_user_id: userId };

    const event = {
      event: EventType.USER_EVENT,
      payload: {
        action,
        payload:
          action === 'base_user_add'
            ? { baseUser, base: sanitizeBase(base) }
            : action === 'base_user_update' && base
            ? // The base too, so a member granted access can list it.
              { ...baseUser, base: sanitizeBase(base) }
            : baseUser,
      },
    };

    await NocoSocket.broadcastEventToBaseUsers(
      context,
      event,
      context.socket_id,
    );

    // Their open sockets keep rooms from the old access until re-resolved.
    if (action !== 'base_user_add') {
      NocoSocket.resubscribeUsers(context, [userId]).catch((e) =>
        this.logger.error(e?.message, e?.stack),
      );
    }

    const role = row.roles ?? WorkspaceRolesToProjectRoles[row.workspace_roles];
    // An add carries the base itself, which a no-access invitee may not see.
    if (
      action !== 'base_user_add' &&
      (!role || role === ProjectRoles.NO_ACCESS)
    ) {
      NocoSocket.broadcastEventToUser(
        userId,
        {
          event: EventType.USER_EVENT,
          payload: {
            action,
            payload: baseUser,
            baseId,
            workspaceId: context.workspace_id,
          },
        },
        context.socket_id,
      );
    }
  }

  protected isUserManagementRestricted(_params: {
    base: Base;
    req: NcRequest;
  }) {
    // placeholder for future logic
  }
}
