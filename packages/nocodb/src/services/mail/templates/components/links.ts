import { createContext } from 'react';
import { withUtm } from 'nocodb-sdk';
import { isCloud } from '~/utils/constants';

// Any other template uses its own name. Null: security mail, links stay plain.
const CAMPAIGNS: Record<string, string | null> = {
  BaseInvite: 'invite',
  WorkspaceInvite: 'invite',
  OrganizationInvite: 'invite',
  AppInvite: 'invite',
  InterfaceInvite: 'invite',
  SendRecord: 'record_share',
  FormSubmission: 'form_response',
  PasswordReset: null,
  VerifyEmail: null,
  NewSignIn: null,
};

export const mailCampaign = (template: string): string | null =>
  template in CAMPAIGNS
    ? CAMPAIGNS[template]
    : template.replace(/(?!^)[A-Z]/g, '_$&').toLowerCase();

/** The mail's campaign, for the shared footer. */
export const MailCampaignContext = createContext<string | null>(null);

/** Tags a link to nocodb.com. Self-hosted installs send the same mail. */
export const emailLink = (
  href: string,
  campaign: string,
  content?: string,
): string =>
  withUtm(href, {
    source: isCloud ? 'nocodb_email' : 'self_hosted',
    medium: 'email',
    campaign,
    content,
  });
