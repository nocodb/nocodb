import { Injectable, Logger } from '@nestjs/common';
import { ncIsArray, RoleLabels } from 'nocodb-sdk';
import { createElement } from 'react';
import { render, toPlainText } from '@react-email/render';
import type { NcRequest, WhiteLabelConfig } from 'nocodb-sdk';
import type { MailParams, RawMailParams } from '~/interface/Mail';
import type { ComponentProps, ElementType } from 'react';
import * as MailTemplates from '~/services/mail/templates';
import { withMsoGhostTable } from '~/services/mail/templates/components/ContentWrapper';
import { formatMailTimestamp } from '~/services/mail/templates/components/dates';
import {
  mailCampaign,
  MailCampaignContext,
} from '~/services/mail/templates/components/links';
import { roleChangeHeading } from '~/services/mail/templates/components/roleSummary';
import { workspaceAvatar } from '~/services/mail/templates/components/workspaceAvatar';
import { MailEvent, SKIP_STORING_MAIL_EVENTS } from '~/interface/Mail';
import NcPluginMgrv2 from '~/helpers/NcPluginMgrv2';
import NocoCache from '~/cache/NocoCache';
import { CacheGetType, MetaTable, RootScopes } from '~/utils/globals';
import Noco from '~/Noco';
import config from '~/app.config';
import { extractDisplayNameFromEmail, isEE } from '~/utils';
import { ncSiteUrl } from '~/utils/envs';

type TemplateComponent<K extends keyof typeof MailTemplates> =
  (typeof MailTemplates)[K];
type TemplateProps<K extends keyof typeof MailTemplates> = Omit<
  ComponentProps<TemplateComponent<K>>,
  'branding'
>;

// html-to-text uppercases headings by default.
export const PLAIN_TEXT_OPTIONS = {
  selectors: ['h1', 'h2', 'h3'].map((selector) => ({
    selector,
    options: { uppercase: false },
  })),
};

@Injectable()
export class MailService {
  // String literal — MailService.name mangles under production minification,
  // which turns the log context into an unattributable name (e.g. "_0x276fcd").
  protected logger = new Logger('MailService');
  private static adapterMissingLogged = false;
  protected async getAdapter(ncMeta = Noco.ncMeta) {
    try {
      return await NcPluginMgrv2.emailAdapter(undefined, ncMeta);
    } catch (e) {
      if (!MailService.adapterMissingLogged) {
        MailService.adapterMissingLogged = true;
        this.logger.warn('Email Plugin not configured / active');
      }
      return null;
    }
  }

  protected static readonly PUBLIC_URL_NOTIFIED_CACHE_KEY =
    'system:public_url_missing_notified';

  protected isPublicUrlConfigured(): boolean {
    return !!Noco.config?.ncSiteUrl;
  }

  protected async notifySuperAdmin(ncMeta = Noco.ncMeta): Promise<void> {
    const cacheFlag = await NocoCache.get(
      'root',
      MailService.PUBLIC_URL_NOTIFIED_CACHE_KEY,
      CacheGetType.TYPE_STRING,
    );

    if (cacheFlag === 'true') return;

    await NocoCache.set(
      'root',
      MailService.PUBLIC_URL_NOTIFIED_CACHE_KEY,
      'true',
    );

    try {
      const superUser = await ncMeta
        .knexConnection(MetaTable.USERS)
        .where('roles', 'like', '%super%')
        .first();

      if (!superUser?.email) return;

      const mailerAdapter = await this.getAdapter(ncMeta);
      if (!mailerAdapter) return;

      await mailerAdapter.mailSend({
        to: superUser.email,
        subject: 'NocoDB: NC_SITE_URL is not configured',
        html: [
          '<p>Your NocoDB instance does not have <strong>NC_SITE_URL</strong> configured.</p>',
          '<p>Without this setting, emails cannot be sent because the system cannot generate safe URLs. ',
          'The host header from incoming requests can be spoofed, making it unsafe to use as a base URL in emails.</p>',
          '<p>Please set the <code>NC_SITE_URL</code> environment variable to the publicly accessible URL of your NocoDB instance ',
          '(e.g. <code>https://nocodb.example.com</code>) and restart the server.</p>',
        ].join(''),
      });
    } catch (e) {
      this.logger.error('Failed to send NC_SITE_URL notification', e.stack);
    }
  }

  protected async ensurePublicUrl(ncMeta = Noco.ncMeta): Promise<boolean> {
    if (this.isPublicUrlConfigured()) return true;

    await this.notifySuperAdmin(ncMeta);

    this.logger.error(
      'NC_SITE_URL is not configured. Email cannot be sent because the system cannot generate safe URLs.',
    );

    return false;
  }

  /**
   * Hook: subclasses (EE) override to return the active white-label config.
   * CE returns null — emails ship with default NocoDB branding.
   */
  protected async getBranding(): Promise<WhiteLabelConfig | null> {
    return null;
  }

  /**
   * Hook: subclasses (EE) return the white-label From display-name override for
   * emails (the configured sender NAME, not address). CE has none.
   */
  protected async getEmailSenderName(): Promise<string | null> {
    return null;
  }

  // Hook: EE stops printing a new account's free-text name in invite emails.
  protected async inviterName(
    inviter: { id?: string; email: string; display_name?: string },
    _workspaceId?: string,
  ): Promise<string> {
    return extractDisplayNameFromEmail(inviter.email, inviter.display_name);
  }

  /**
   * Resolve the subject line. Pass a `(productName) => string` builder for any
   * subject that references the product name — it receives the white-label name
   * when branding is enabled, else "NocoDB". Pass a plain string for subjects
   * that don't reference the product name; it is used VERBATIM.
   *
   * We intentionally do NOT string-replace "NocoDB" in plain strings: that
   * blunt substitution would rebrand unintended occurrences and silently miss
   * any subject that doesn't hardcode the literal. Product-name subjects must
   * use the builder form instead.
   */
  protected resolveSubject(
    subject: string | ((productName: string) => string),
    branding: WhiteLabelConfig | null,
  ): string {
    if (typeof subject === 'function') {
      const productName =
        (branding?.enabled && branding.productName) || 'NocoDB';
      return subject(productName);
    }
    return subject;
  }

  protected async renderMail<K extends keyof typeof MailTemplates>(
    template: K,
    props: TemplateProps<K>,
    branding: WhiteLabelConfig | null,
  ) {
    const Component = MailTemplates[template];
    // Rows saved before write-time validation can still hold a javascript:/data: link.
    const footerUrl = branding?.email?.footerUrl?.trim();
    const safeBranding =
      footerUrl && !/^https?:\/\/[^\s]+$/i.test(footerUrl)
        ? { ...branding, email: { ...branding.email, footerUrl: null } }
        : branding;
    return withMsoGhostTable(
      await render(
        createElement(
          MailCampaignContext.Provider,
          { value: mailCampaign(template) },
          createElement(Component as ElementType, {
            ...props,
            branding: safeBranding,
          }),
        ),
      ),
    );
  }

  /** Cloud tags it. Here it leads to the customer's own server, so untouched. */
  protected dashboardLink(url: string, _campaign: string): string {
    return url;
  }

  /**
   * Send via adapter and write an audit row to `nc_mail_sends`.
   *
   * Re-throws send errors so outer try/catch preserves the existing
   * boolean-return contract of `sendMail()`. Audit-row INSERT failures are
   * logged but never re-thrown — the email is what matters; missing audit is
   * an operational concern, not a user-visible one.
   *
   * Events in `SKIP_STORING_MAIL_EVENTS` send but don't log (user-content
   * paths — form responders, send-record).
   */
  protected async dispatchAndLog(
    adapter: any,
    ncMeta: any,
    args: {
      event: MailEvent;
      fk_user_id?: string | null;
      to: string;
      subject: string;
      html: string;
    },
  ): Promise<void> {
    let sendError: Error | undefined;
    try {
      // White-label sender-name override (display name only; null when not
      // white-labelled — the adapter then uses its configured From unchanged).
      const fromName = await this.getEmailSenderName();
      await adapter.mailSend({
        to: args.to,
        subject: args.subject,
        html: args.html,
        text: toPlainText(args.html, PLAIN_TEXT_OPTIONS),
        ...(fromName ? { fromName } : {}),
      });
    } catch (e) {
      sendError = e as Error;
    }

    if (!SKIP_STORING_MAIL_EVENTS.has(args.event)) {
      try {
        await ncMeta.metaInsert2(
          RootScopes.ROOT,
          RootScopes.ROOT,
          MetaTable.MAIL_SENDS,
          {
            event: args.event,
            fk_user_id: args.fk_user_id ?? null,
            to_email: args.to,
            subject: args.subject,
            status: sendError ? 'failed' : 'sent',
            error: sendError
              ? String(sendError?.message ?? sendError).slice(0, 8000)
              : null,
            sent_at: sendError ? null : new Date(),
          },
        );
      } catch (logError) {
        this.logger.error(
          'Failed to write nc_mail_sends audit row',
          (logError as Error).stack,
        );
      }
    }

    if (sendError) throw sendError;
  }

  buildUrl(
    req: NcRequest,
    params: {
      token?: string;
      workspaceId?: string;
      baseId?: string;
      tableId?: string;
      rowId?: string;
      commentId?: string;
      columnId?: string;
      resetPassword?: string;
      verificationToken?: string;
      automationId?: string;
      executionId?: string;
      hookId?: string;
      hookTab?: string;
    } = {},
  ) {
    if (params.token && !config.auth.disableEmailAuth) {
      return `${req.ncSiteUrl}/signup/${params.token}`;
    }

    let url = req?.ncSiteUrl || ncSiteUrl;

    // Reset password link is served from the backend. So no need to append the dashboard path
    if (params.resetPassword) {
      url += `/auth/password/reset/${params.resetPassword}`;
      return url;
    }

    // Email verification link is served from the backend. So no need to append the dashboard path
    if (params.verificationToken) {
      url += `/email/validate/${params.verificationToken}`;
      return url;
    }

    if (params.workspaceId) {
      url += `/${params.workspaceId}`;
    }

    if (params.baseId) {
      url += `/${params.baseId}`;

      if (params.tableId) {
        url += `/${params.tableId}`;

        if (params.hookId) {
          const searchParams = new URLSearchParams();
          searchParams.set('hookId', params.hookId);
          if (params.hookTab) {
            searchParams.set('hookTab', params.hookTab);
          }
          url += `?${searchParams.toString()}`;
        } else {
          const searchParams = new URLSearchParams();

          if (params.rowId) {
            searchParams.set('rowId', params.rowId);
          }
          if (params.commentId) {
            searchParams.set('commentId', params.commentId);
          }
          if (params.columnId) {
            searchParams.set('columnId', params.columnId);
          }
          if (searchParams.toString()) {
            url += `?${searchParams.toString()}`;
          }
        }
      }

      if (params.automationId) {
        url += `/workflows/${params.automationId}`;

        if (params.executionId) {
          const searchParams = new URLSearchParams();
          searchParams.set('tab', 'logs');
          searchParams.set('executionId', params.executionId);
          url += `?${searchParams.toString()}`;
        }
      }
    }

    return url;
  }

  async isConfigured(ncMeta = Noco.ncMeta): Promise<boolean> {
    return !!(await this.getAdapter(ncMeta));
  }

  async sendMailRaw(params: RawMailParams, ncMeta = Noco.ncMeta) {
    const mailerAdapter = await this.getAdapter(ncMeta);
    if (!mailerAdapter) {
      return false;
    }

    if (!params.to || !params.subject || (!params.html && !params.text)) {
      this.logger.error('Missing required parameters');
      return false;
    }

    // nodemailer reads an object body or an attachment `path`/`href` from disk or the network.
    if (
      [params.html, params.text].some(
        (body) => body != null && typeof body !== 'string',
      ) ||
      params.attachments?.some(
        (a) => typeof a?.content !== 'string' && !Buffer.isBuffer(a?.content),
      )
    ) {
      this.logger.error('Unsupported email body or attachment');
      return false;
    }

    try {
      const fromName = await this.getEmailSenderName();
      await mailerAdapter.mailSend({
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
        cc: ncIsArray(params.cc) ? params?.cc?.join(',') : params?.cc,
        bcc: ncIsArray(params.bcc) ? params?.bcc?.join(',') : params?.bcc,
        attachments: params.attachments?.map(
          ({ filename, content, contentType, cid, contentDisposition }) => ({
            filename,
            content,
            contentType,
            ...(typeof cid === 'string' ? { cid } : {}),
            ...(typeof contentDisposition === 'string'
              ? { contentDisposition }
              : {}),
          }),
        ),
        ...(fromName ? { fromName } : {}),
      });
    } catch (e) {
      this.logger.error(e);
      return false;
    }

    return true;
  }

  async sendMail(params: MailParams, ncMeta = Noco.ncMeta) {
    const mailerAdapter = await this.getAdapter(ncMeta);
    if (!mailerAdapter) {
      return false;
    }

    const { payload, mailEvent } = params;

    // Validate NC_SITE_URL is configured for events that generate URLs
    // FORM_SUBMISSION, ABUSE_REPORT and NEW_SIGN_IN build no links
    if (
      mailEvent !== MailEvent.FORM_SUBMISSION &&
      mailEvent !== MailEvent.ABUSE_REPORT &&
      mailEvent !== MailEvent.NEW_SIGN_IN
    ) {
      if (!(await this.ensurePublicUrl(ncMeta))) return false;
    }

    const branding = await this.getBranding();

    try {
      switch (mailEvent) {
        case MailEvent.BASE_INVITE: {
          const { base, user, req, token, role } = payload;

          const invitee = req.user;
          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            fk_user_id: user.id,
            to: user.email,
            subject: this.resolveSubject(
              (productName) => `Join ${base.title} on ${productName}`,
              branding,
            ),
            html: await this.renderMail(
              'BaseInvite',
              {
                baseTitle: base.title,
                role: RoleLabels[role],
                name: await this.inviterName(invitee, base.fk_workspace_id),
                email: invitee.email,
                link: this.dashboardLink(
                  this.buildUrl(req, {
                    workspaceId: base.fk_workspace_id,
                    baseId: base.id,
                    token,
                  }),
                  'invite',
                ),
              },
              branding,
            ),
          });
          break;
        }
        case MailEvent.BASE_ROLE_UPDATE: {
          const { req, user, base, oldRole, newRole } = payload;
          const invitee = req.user;

          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            fk_user_id: user.id,
            to: user.email,
            subject: roleChangeHeading(RoleLabels[newRole], base.title),
            html: await this.renderMail(
              'BaseRoleUpdate',
              {
                baseTitle: base.title,
                name: await this.inviterName(invitee, base.fk_workspace_id),
                email: invitee.email,
                oldRole: RoleLabels[oldRole],
                newRole: RoleLabels[newRole],
                link: this.buildUrl(req, {
                  workspaceId: base.fk_workspace_id,
                  baseId: base.id,
                }),
              },
              branding,
            ),
          });
          break;
        }
        case MailEvent.NEW_SIGN_IN: {
          const { user, req, device, ip } = payload;
          const siteUrl = req?.ncSiteUrl || ncSiteUrl;

          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            fk_user_id: user.id,
            to: user.email,
            subject: this.resolveSubject(
              (productName) => `New sign-in to your ${productName} account`,
              branding,
            ),
            html: await this.renderMail(
              'NewSignIn',
              {
                email: user.email,
                device,
                ip,
                signedInAt: formatMailTimestamp(new Date()),
                // The devices list is an EE account page.
                securityUrl:
                  isEE && siteUrl
                    ? `${siteUrl.replace(/\/+$/, '')}/account/security`
                    : undefined,
              },
              branding,
            ),
          });
          break;
        }
        case MailEvent.RESET_PASSWORD: {
          const { user, req, token } = payload;

          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            fk_user_id: user.id,
            to: user.email,
            subject: 'Reset your password',
            html: await this.renderMail(
              'PasswordReset',
              {
                email: user.email,
                link: this.buildUrl(req, {
                  resetPassword: token,
                }),
              },
              branding,
            ),
          });
          break;
        }

        case MailEvent.VERIFY_EMAIL: {
          const { user, req, token } = payload;
          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            fk_user_id: user.id,
            to: user.email,
            subject: 'Verify your email',
            html: await this.renderMail(
              'VerifyEmail',
              {
                email: user.email,
                link: this.buildUrl(req, {
                  verificationToken: token,
                }),
              },
              branding,
            ),
          });
          break;
        }
        case MailEvent.WELCOME: {
          const { req, user } = payload;
          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            fk_user_id: user.id,
            to: user.email,
            subject: this.resolveSubject(
              (productName) => `Welcome to ${productName}`,
              branding,
            ),
            html: await this.renderMail(
              'Welcome',
              {
                email: user.email,
                link: this.buildUrl(req, {}),
                name: user.display_name || undefined,
                workspaces: isEE,
              },
              branding,
            ),
          });
          break;
        }
        case MailEvent.ORGANIZATION_INVITE: {
          const { req, user, token } = payload;
          const invitee = req.user;
          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            fk_user_id: user.id,
            to: user.email,
            subject: this.resolveSubject(
              (productName) => `Join ${productName}`,
              branding,
            ),
            html: await this.renderMail(
              'OrganizationInvite',
              {
                name: extractDisplayNameFromEmail(
                  invitee.email,
                  invitee.display_name,
                ),
                email: invitee.email,
                link: this.dashboardLink(
                  this.buildUrl(req, {
                    token,
                  }),
                  'invite',
                ),
              },
              branding,
            ),
          });
          break;
        }
        case MailEvent.WORKSPACE_INVITE: {
          const { req, user, workspace, token } = payload;
          const invitee = req.user;
          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            fk_user_id: user.id,
            to: user.email,
            subject: this.resolveSubject(
              (productName) => `Join ${workspace.title} on ${productName}`,
              branding,
            ),
            html: await this.renderMail(
              'WorkspaceInvite',
              {
                workspaceTitle: workspace.title,
                ...workspaceAvatar(workspace),
                name: extractDisplayNameFromEmail(
                  invitee.email,
                  invitee.display_name,
                ),
                email: invitee.email,
                link: this.dashboardLink(
                  this.buildUrl(req, {
                    workspaceId: workspace.id,
                    token,
                  }),
                  'invite',
                ),
              },
              branding,
            ),
          });
          break;
        }
        case MailEvent.ORGANIZATION_ROLE_UPDATE: {
          const { req, user, oldRole, newRole } = payload;
          const invitee = req.user;
          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            fk_user_id: user.id,
            to: user.email,
            subject: this.resolveSubject(
              (productName) =>
                roleChangeHeading(RoleLabels[newRole], productName),
              branding,
            ),
            html: await this.renderMail(
              'OrganizationRoleUpdate',
              {
                name: extractDisplayNameFromEmail(
                  invitee.email,
                  invitee.display_name,
                ),
                email: invitee.email,
                oldRole: RoleLabels[oldRole],
                newRole: RoleLabels[newRole],
                link: this.buildUrl(req, {}),
              },
              branding,
            ),
          });
          break;
        }
        case MailEvent.FORM_SUBMISSION: {
          const { formView, data, model, emails, base, submitterCopy } =
            payload;

          // SKIP_STORING_MAIL_EVENTS — recipients + payload are end-user data
          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            to: emails.join(','),
            subject: this.resolveSubject(
              (productName) =>
                submitterCopy
                  ? `${productName} Forms: Thanks for responding to ${formView.title}`
                  : `${productName} Forms: New response to ${formView.title}`,
              branding,
            ),
            html: await this.renderMail(
              'FormSubmission',
              {
                formTitle: formView.title,
                tableTitle: model.title,
                submissionData: data,
                baseTitle: base.title,
                submitterCopy,
              },
              branding,
            ),
          });

          break;
        }
        case MailEvent.ABUSE_REPORT: {
          if ('held' in payload) {
            const { to, held } = payload;
            await this.dispatchAndLog(mailerAdapter, ncMeta, {
              event: mailEvent,
              to,
              subject: this.resolveSubject(
                (productName) =>
                  `${productName}: ${held} abuse ${
                    held === 1 ? 'report is' : 'reports are'
                  } waiting for review`,
                branding,
              ),
              html: await this.renderMail(
                'AbuseReportDigest',
                {
                  held,
                  reviewUrl: Noco.config?.ncSiteUrl
                    ? `${Noco.config.ncSiteUrl.replace(
                        /\/+$/,
                        '',
                      )}/admin?tab=abuse-reports`
                    : undefined,
                },
                branding,
              ),
            });
            break;
          }
          const { to, subjectTitle, ...props } = payload;

          await this.dispatchAndLog(mailerAdapter, ncMeta, {
            event: mailEvent,
            to,
            subject: this.resolveSubject(
              (productName) =>
                `${productName}: "${subjectTitle}" was reported for abuse`,
              branding,
            ),
            html: await this.renderMail('AbuseReport', props, branding),
          });
          break;
        }
      }
      return true;
    } catch (e) {
      // Pass e.message as the message and e.stack as the stack — NestJS treats
      // logger.error's 2nd arg as a stack string, so passing the Error object
      // there would discard its message and leave the real cause (e.g. SMTP
      // connection refused / auth failure) undiagnosable.
      this.logger.error(
        `Error sending email for ${params.mailEvent}: ${e.message}`,
        e.stack,
      );
      return false;
    }
  }
}
