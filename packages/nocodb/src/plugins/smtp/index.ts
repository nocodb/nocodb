import { XcActionType, XcType } from 'nocodb-sdk';
import SMTPPlugin from './SMTPPlugin';
import type { XcPluginConfig } from '~/types/nc-plugin';

// @author <dean@deanlofts.xyz>

const config: XcPluginConfig = {
  builder: SMTPPlugin,
  id: 'smtp',
  title: 'SMTP',
  version: '0.0.7',
  icon: 'ncMail',
  description: 'SMTP email client',
  price: 'Free',
  tags: 'Email',
  category: 'Email',
  inputs: {
    title: 'Configure Email SMTP',
    items: [
      {
        key: 'from',
        label: 'From address',
        placeholder: 'admin@example.com',
        type: XcType.SingleLineText,
        required: true,
        help_text:
          "Enter the e-mail address to be used as the sender (appearing in the 'From' field of sent e-mails).",
      },
      {
        key: 'host',
        label: 'SMTP server',
        placeholder: 'smtp.example.com',
        help_text:
          'Enter the SMTP hostname. If you do not have this information available, contact your email service provider.',
        type: XcType.SingleLineText,
        required: true,
      },
      {
        key: 'name',
        label: 'EHLO hostname',
        placeholder: 'your-domain.com',
        type: XcType.SingleLineText,
        required: true,
        help_text:
          'Hostname NocoDB sends to the SMTP server in its EHLO greeting, such as your-domain.com. Use a plain hostname, not an email address.',
      },
      {
        key: 'port',
        label: 'SMTP port',
        placeholder: 'Port',
        type: XcType.SingleLineText,
        required: true,
        help_text:
          'Enter the port number used by the SMTP server: 587 for STARTTLS (e.g. Office 365), 465 for SSL/TLS, or 25 for unencrypted connections.',
      },
      {
        key: 'username',
        label: 'Username',
        placeholder: 'Username',
        type: XcType.SingleLineText,
        required: false,
        help_text:
          'Enter the username to authenticate with the SMTP server. This is usually your email address.',
      },
      {
        key: 'password',
        label: 'Password',
        placeholder: 'Password',
        type: XcType.Password,
        required: false,
        help_text:
          'Enter the password associated with the SMTP server username. Click the eye icon to view the password as you type',
      },
      {
        key: 'secure',
        label: 'Use secure connection',
        placeholder: 'Secure',
        type: XcType.Checkbox,
        required: false,
        help_text:
          'Connect over TLS from the start, usually on port 465. Leave this off for port 587, which upgrades with STARTTLS.',
      },
      {
        key: 'ignoreTLS',
        label: 'Disable STARTTLS',
        placeholder: 'Disable STARTTLS',
        type: XcType.Checkbox,
        required: false,
        help_text:
          'Send without upgrading to TLS, even if the server supports STARTTLS. Leave this off for most providers: many, including Office 365, only allow login over TLS. To accept an invalid certificate, turn off "Reject unauthorized" instead.',
      },
      {
        key: 'rejectUnauthorized',
        label: 'Reject unauthorized',
        placeholder: 'Reject unauthorized',
        type: XcType.Checkbox,
        required: false,
        help_text:
          'Disable this to allow connecting to an SMTP server that uses a self‑signed or otherwise invalid TLS certificate.',
      },
    ],
    actions: [
      {
        label: 'Test',
        key: 'test',
        actionType: XcActionType.TEST,
        type: XcType.Button,
      },
      {
        label: 'Save',
        key: 'save',
        actionType: XcActionType.SUBMIT,
        type: XcType.Button,
      },
    ],
    msgOnInstall:
      'Successfully installed and email notification will use SMTP configuration',
    msgOnUninstall: '',
    docs: [],
  },
};

export default config;
