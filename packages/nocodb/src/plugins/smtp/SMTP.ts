import nodemailer from 'nodemailer';
import { Logger } from '@nestjs/common';
import type { IEmailAdapter } from '~/types/nc-plugin';
import type Mail from 'nodemailer/lib/mailer';
import type { XcEmail } from '~/interface/IEmailAdapter';
import { NcError } from '~/helpers/ncError';
import { emailAddressOnly } from '~/helpers/emailFrom';

const logger = new Logger('SMTP');

// nodemailer waits up to 2 min to connect. greetingTimeout keeps its 30s:
// some relays delay their banner on purpose.
const SMTP_TIMEOUTS = {
  connectionTimeout: 10_000,
  greetingTimeout: 30_000,
};

// Test only: nodemailer's 10 min idle wait outlives a 60s reverse proxy, so the
// user sees a bare timeout. Must exceed Microsoft's ~35s delay before `535 5.7.3`.
// Real sends keep the default, since content scanning after DATA can be slow.
const SMTP_TEST_SOCKET_TIMEOUT = 45_000;

interface SmtpError {
  message?: string;
  code?: string;
  command?: string;
  response?: string;
  responseCode?: number;
}

const smtpErrorHint = (e: SmtpError): string | undefined => {
  const message = e?.message ?? '';
  const response = e?.response ?? '';

  if (e?.code === 'EAUTH') {
    if (/5\.7\.(3|139)\b/.test(response)) {
      return 'Microsoft rejected the login. On Microsoft 365, an admin must enable Authenticated SMTP for this mailbox; Outlook.com personal accounts no longer allow SMTP login.';
    }
    if (e.responseCode === 535) {
      return 'Login rejected. Check the username and password; some providers need an app password.';
    }
  }
  if (/wrong version number/i.test(message)) {
    return 'TLS mismatch between port and "Use secure connection". Use port 587 with it off (STARTTLS), or port 465 with it on.';
  }
  if (['EHLO', 'HELO'].includes(e?.command) && e?.responseCode === 501) {
    return 'The server rejected the EHLO hostname. Set "EHLO hostname" to a plain hostname such as example.com, not an email address.';
  }
  if (e?.code === 'ETIMEDOUT' && /greeting never received/i.test(message)) {
    return 'Connected, but the server sent no greeting. On port 465, turn on "Use secure connection".';
  }
  if (
    (e?.code === 'ETIMEDOUT' && /connection timeout/i.test(message)) ||
    e?.code === 'EDNS' ||
    /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH/.test(message)
  ) {
    return 'Could not connect to the SMTP server. Check the host and port, and that a firewall allows outbound SMTP.';
  }
  // nodemailer's ECONNECTION is a close after the TCP connect, not a refusal.
  if (e?.code === 'ECONNECTION') {
    return 'The SMTP server closed the connection unexpectedly. It may be rate limiting or rejecting this client.';
  }
  if (e?.code === 'ETIMEDOUT') {
    return 'The SMTP server stopped responding.';
  }
};

// OpenSSL errors are one long unbroken string (code, file path, line) that
// overflows the toast; keep only the reason, e.g. "wrong version number".
const shortenTlsError = (message: string): string =>
  message.match(/SSL routines:[^:]*:([^:]+)/)?.[1] ?? message;

const smtpTestErrorMessage = (e: SmtpError): string => {
  const hint = smtpErrorHint(e);
  const raw = shortenTlsError(e?.message?.trim() ?? '');
  return hint ? `${hint} (${raw})` : raw;
};

export default class SMTP implements IEmailAdapter {
  private transporter: Mail;
  private input: any;

  constructor(input: any) {
    this.input = input;
  }

  public async init(): Promise<any> {
    this.transporter = nodemailer.createTransport(this.transportConfig());
  }

  private transportConfig(overrides: { socketTimeout?: number } = {}) {
    return {
      name: this.input?.name,
      host: this.input?.host,
      port: parseInt(this.input?.port, 10),
      secure:
        typeof this.input?.secure === 'boolean'
          ? this.input?.secure
          : this.input?.secure === 'true',
      ignoreTLS:
        typeof this.input?.ignoreTLS === 'boolean'
          ? this.input?.ignoreTLS
          : this.input?.ignoreTLS === 'true',
      tls: {
        rejectUnauthorized:
          typeof this.input?.rejectUnauthorized === 'boolean'
            ? this.input?.rejectUnauthorized
            : this.input?.rejectUnauthorized === 'true',
      },
      ...(this.input?.username || this.input?.password
        ? {
            auth: {
              ...(this.input?.username ? { user: this.input?.username } : {}),
              ...(this.input?.password ? { pass: this.input?.password } : {}),
            },
          }
        : {}),
      ...SMTP_TIMEOUTS,
      ...overrides,
      // Message fields can come from scripts and workflows: never read a local file or URL.
      disableFileAccess: true,
      disableUrlAccess: true,
    };
  }

  private async send(transporter: Mail, mail: XcEmail) {
    const { fromName, ...rest } = mail;
    // Override only the display name (keep the configured/verified address)
    // when a sender name is supplied (white-label); otherwise unchanged.
    const from = fromName
      ? { name: fromName, address: emailAddressOnly(this.input.from) }
      : this.input.from;
    return transporter.sendMail({ ...rest, from });
  }

  public async mailSend(mail: XcEmail): Promise<any> {
    if (this.transporter) return this.send(this.transporter, mail);
  }

  public async test(): Promise<boolean> {
    const transporter = nodemailer.createTransport(
      this.transportConfig({ socketTimeout: SMTP_TEST_SOCKET_TIMEOUT }),
    );
    try {
      await this.send(transporter, {
        to: this.input.from,
        subject: 'Test email',
        html: 'Test email',
      } as XcEmail);
      return true;
    } catch (e) {
      logger.warn(`SMTP test failed: ${e?.message}`);
      NcError.pluginTestError(smtpTestErrorMessage(e));
    } finally {
      transporter.close();
    }
  }
}
