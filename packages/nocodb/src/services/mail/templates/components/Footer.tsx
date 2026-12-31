import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  HAIRLINE_TOP,
  INK,
  INK2,
  INK3,
  LINE,
  useBranding,
} from '~/services/mail/templates/components/tokens';
import {
  emailLink,
  MailCampaignContext,
} from '~/services/mail/templates/components/links';
import { NC_EMAIL_ASSETS_BASE_URL } from '~/constants';

export const NOCODB_POSTAL_ADDRESS =
  'NocoDB Inc. · 1209 Orange Street, Wilmington, DE 19801, USA';

export interface FooterProps {
  /** transactional: social and site links, address. lifecycle: reason line and opt-out links first. */
  variant?: 'transactional' | 'lifecycle';
  branding?: WhiteLabelConfig | null;
  /** Why the reader got this email (lifecycle). */
  reason?: React.ReactNode;
  /** "Turn off tips like this" target (lifecycle). */
  unsubscribeUrl?: string;
  /** "Manage email preferences" target (lifecycle). */
  preferencesUrl?: string;
}

// Same set as nocodb.com's footer.
const SOCIAL = [
  { icon: 'github', alt: 'GitHub', href: 'https://github.com/nocodb/nocodb' },
  { icon: 'x', alt: 'X', href: 'https://x.com/nocodb' },
  {
    icon: 'linkedin',
    alt: 'LinkedIn',
    href: 'https://www.linkedin.com/company/nocodb',
  },
  { icon: 'youtube', alt: 'YouTube', href: 'https://www.youtube.com/@nocodb' },
];

const SITE_LINKS = [
  { label: 'NocoDB.com', href: 'https://nocodb.com' },
  { label: 'Docs', href: 'https://nocodb.com/docs/product' },
  { label: 'Community', href: 'https://community.nocodb.com/' },
];

const LEGAL_LINKS = [
  { label: 'Privacy Policy', href: 'https://nocodb.com/privacy' },
  { label: 'Terms', href: 'https://nocodb.com/terms' },
];

const presentation = {
  role: 'presentation',
  cellPadding: 0,
  cellSpacing: 0,
  border: 0,
} as const;

const linkStyle = {
  color: INK3,
  textDecoration: 'underline',
  textDecorationColor: LINE,
} as const;

const siteLinkStyle = {
  color: INK,
  textDecoration: 'underline',
  textUnderlineOffset: 3,
} as const;

export const Footer = ({
  variant = 'transactional',
  branding,
  reason,
  unsubscribeUrl,
  preferencesUrl,
}: FooterProps) => {
  const ctxBranding = useBranding();
  const brand = branding ?? ctxBranding;
  const lifecycle = variant === 'lifecycle';
  const campaign = React.useContext(MailCampaignContext);
  const tagged = (href: string) =>
    campaign ? emailLink(href, campaign, 'footer') : href;

  // White-labelled mail never shows NocoDB's address: the customer's own
  // footer text and product line take its place.
  let legal: React.ReactNode = null;
  if (brand?.enabled) {
    const productName = brand.productName || '';
    const footerText = brand.email?.footerText || null;
    const footerUrl = brand.email?.footerUrl || null;
    const line = productName
      ? `© ${new Date().getFullYear()} ${productName}`
      : null;
    if (footerText || line) {
      legal = (
        <>
          {footerText ? <div>{footerText}</div> : null}
          {line ? (
            <div>
              {footerUrl ? (
                <a href={footerUrl} style={linkStyle}>
                  {line}
                </a>
              ) : (
                line
              )}
            </div>
          ) : null}
        </>
      );
    }
  } else {
    legal = (
      <>
        <table {...presentation} width="100%">
          <tbody>
            <tr>
              <td valign="middle" style={{ fontSize: 14, color: INK2 }}>
                {SITE_LINKS.map((l, i) => (
                  <React.Fragment key={l.label}>
                    {i ? ' · ' : null}
                    <a href={tagged(l.href)} style={siteLinkStyle}>
                      {l.label}
                    </a>
                  </React.Fragment>
                ))}
              </td>
              {/* Icon-only links: in plain text they'd run together as bare URLs. */}
              <td
                valign="middle"
                align="right"
                data-skip-in-text="true"
                style={{ whiteSpace: 'nowrap' }}
              >
                {SOCIAL.map((s, i) => (
                  <a
                    key={s.alt}
                    href={s.href}
                    style={{
                      display: 'inline-block',
                      marginLeft: i ? 14 : 0,
                    }}
                  >
                    <img
                      src={`${NC_EMAIL_ASSETS_BASE_URL}/social/mono/${s.icon}.png`}
                      alt={s.alt}
                      width={18}
                      height={18}
                      style={{ display: 'block', border: 0 }}
                    />
                  </a>
                ))}
              </td>
            </tr>
          </tbody>
        </table>
        <div style={{ marginTop: 14 }}>
          © {new Date().getFullYear()} {NOCODB_POSTAL_ADDRESS}
        </div>
        <div style={{ marginTop: 6 }}>
          {LEGAL_LINKS.map((l, i) => (
            <React.Fragment key={l.label}>
              {i ? ' · ' : null}
              <a href={tagged(l.href)} style={linkStyle}>
                {l.label}
              </a>
            </React.Fragment>
          ))}
        </div>
      </>
    );
  }

  const links = lifecycle
    ? [
        unsubscribeUrl ? (
          <a key="u" href={unsubscribeUrl} style={linkStyle}>
            Turn off tips like this
          </a>
        ) : null,
        preferencesUrl ? (
          <a key="p" href={preferencesUrl} style={linkStyle}>
            Manage email preferences
          </a>
        ) : null,
      ].filter(Boolean)
    : [];
  const showReason = lifecycle && !!reason;

  if (!legal && !showReason && !links.length) return null;

  return (
    <table
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      width="100%"
    >
      <tbody>
        <tr>
          <td
            className="nc-px"
            style={{
              padding: '28px 40px 32px',
              ...HAIRLINE_TOP,
              fontSize: 13.5,
              lineHeight: '1.65',
              color: INK3,
            }}
          >
            {showReason ? <div>{reason}</div> : null}
            {links.length ? (
              <div>
                {links.map((l, i) => (
                  <React.Fragment key={i}>
                    {i ? ' · ' : null}
                    {l}
                  </React.Fragment>
                ))}
              </div>
            ) : null}
            {legal ? (
              <div style={{ marginTop: showReason || links.length ? 10 : 0 }}>
                {legal}
              </div>
            ) : null}
          </td>
        </tr>
      </tbody>
    </table>
  );
};
