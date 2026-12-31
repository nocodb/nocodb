import { Img } from '@react-email/components';
import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import { NC_EMAIL_ASSETS_BASE_URL } from '~/constants';
import { resolveProductName } from '~/services/mail/templates/components/productName';
import {
  CANVAS,
  INK,
  INK2,
  LINE,
  MONO,
  useBranding,
} from '~/services/mail/templates/components/tokens';

export interface ContentWrapperProps {
  children: React.ReactNode;
  branding?: WhiteLabelConfig | null;
  /** Mono chip on the right of the header, e.g. a version or date range. */
  meta?: string;
}

// White-label logos resolve to an absolute, permanent asset-endpoint URL. A
// same-origin path can't load from an inbox, so anything not http(s) is dropped.
const httpUrl = (url?: string | null) =>
  url && /^https?:\/\//.test(url) ? url : null;

function pickEmailLogo(branding: WhiteLabelConfig | null | undefined): {
  light: string;
  dark: string | null;
} | null {
  if (!branding?.enabled) return null;
  const light = httpUrl(branding.logoUrl) || httpUrl(branding.logoDarkUrl);
  if (!light) return null;
  const dark = httpUrl(branding.logoDarkUrl);
  return { light, dark: dark && dark !== light ? dark : null };
}

const table = {
  role: 'presentation',
  cellPadding: 0,
  cellSpacing: 0,
  border: 0,
} as const;

const CARD_WIDTH = 600;

// React can't emit HTML comments, so these markers stand in for Outlook's
// fixed-width ghost table (its Word engine ignores max-width) until withMsoGhostTable.
const MSO_OPEN = 'nc-mso-open';
const MSO_CLOSE = 'nc-mso-close';
const NOT_MSO_OPEN = 'nc-not-mso-open';
const NOT_MSO_CLOSE = 'nc-not-mso-close';

export const withMsoGhostTable = (html: string) =>
  html
    .replace(
      `<${MSO_OPEN}></${MSO_OPEN}>`,
      `<!--[if mso]><table role="presentation" align="center" width="${CARD_WIDTH}" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`,
    )
    .replace(
      `<${MSO_CLOSE}></${MSO_CLOSE}>`,
      '<!--[if mso]></td></tr></table><![endif]-->',
    )
    .replaceAll(`<${NOT_MSO_OPEN}></${NOT_MSO_OPEN}>`, '<!--[if !mso]><!-->')
    .replaceAll(`<${NOT_MSO_CLOSE}></${NOT_MSO_CLOSE}>`, '<!--<![endif]-->');

/**
 * Shows `light`, and `dark` instead where the client is in dark mode (see
 * RootWrapper's dark CSS). Outlook on Windows never gets the dark copy.
 */
export const Themed = ({
  light,
  dark,
}: {
  light: React.ReactNode;
  dark: React.ReactNode;
}) => (
  <>
    <div className="nc-light-img">{light}</div>
    {React.createElement(NOT_MSO_OPEN)}
    <div
      className="nc-dark-img"
      style={{ display: 'none', maxHeight: 0, overflow: 'hidden' }}
    >
      {dark}
    </div>
    {React.createElement(NOT_MSO_CLOSE)}
  </>
);

const Logo = ({ branding }: { branding?: WhiteLabelConfig | null }) => {
  const customLogo = pickEmailLogo(branding);
  if (customLogo) {
    // Unknown aspect ratio: fix the height, let the width follow.
    const img = (src: string) => (
      <Img
        alt={resolveProductName(branding)}
        src={src}
        height={28}
        style={{
          display: 'block',
          width: 'auto',
          maxHeight: 28,
          maxWidth: 200,
        }}
      />
    );
    return customLogo.dark ? (
      <Themed light={img(customLogo.light)} dark={img(customLogo.dark)} />
    ) : (
      img(customLogo.light)
    );
  }
  if (branding?.enabled) {
    return (
      <span style={{ fontSize: 16, fontWeight: 600, color: INK }}>
        {resolveProductName(branding)}
      </span>
    );
  }
  const mark = (file: string) => (
    <Img
      alt=""
      src={`${NC_EMAIL_ASSETS_BASE_URL}/${file}`}
      width={26}
      height={26}
      style={{ display: 'block', border: 0 }}
    />
  );
  const wordmark = (file: string) => (
    <Img
      alt="NocoDB"
      src={`${NC_EMAIL_ASSETS_BASE_URL}/${file}`}
      width={96}
      height={15}
      /* Text styles apply to the alt text, shown when the image is missing. */
      style={{
        display: 'block',
        border: 0,
        color: INK,
        fontSize: 14,
        fontWeight: 600,
      }}
    />
  );
  return (
    <table {...table}>
      <tbody>
        <tr>
          <td valign="middle" style={{ paddingRight: 10 }}>
            <Themed
              light={mark('nocodb-logo.png')}
              dark={mark('nocodb-logo-dark.png')}
            />
          </td>
          <td valign="middle">
            <Themed
              light={wordmark('nocodb-wordmark.png')}
              dark={wordmark('nocodb-wordmark-dark.png')}
            />
          </td>
        </tr>
      </tbody>
    </table>
  );
};

export const ContentWrapper = ({
  children,
  branding,
  meta,
}: ContentWrapperProps) => {
  const ctxBranding = useBranding();
  const brand = branding ?? ctxBranding;
  return (
    <table
      {...table}
      width="100%"
      style={{ backgroundColor: CANVAS }}
      className="nc-canvas"
    >
      <tbody>
        <tr>
          <td
            align="center"
            className="nc-outer"
            style={{ padding: '24px 10px 32px' }}
          >
            {React.createElement(MSO_OPEN)}
            <table
              {...table}
              width="100%"
              className="nc-card"
              style={{
                maxWidth: CARD_WIDTH,
                backgroundColor: '#ffffff',
                border: `1px solid ${LINE}`,
                borderRadius: 12,
                borderCollapse: 'separate',
                overflow: 'hidden',
                textAlign: 'left',
                // Inherited: a long unbroken title or email otherwise widens the
                // card past 600px, or is clipped by overflow: hidden.
                wordBreak: 'break-word',
                overflowWrap: 'anywhere',
              }}
            >
              <tbody>
                <tr>
                  <td className="nc-px" style={{ padding: '22px 40px' }}>
                    <table {...table} width="100%">
                      <tbody>
                        <tr>
                          <td align="left" valign="middle">
                            <Logo branding={brand} />
                          </td>
                          {meta ? (
                            <td align="right" valign="middle">
                              <span
                                style={{
                                  fontFamily: MONO,
                                  fontSize: 12,
                                  lineHeight: '18px',
                                  color: INK2,
                                  border: `1px solid ${LINE}`,
                                  borderRadius: 5,
                                  padding: '2px 7px',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {meta}
                              </span>
                            </td>
                          ) : null}
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td>{children}</td>
                </tr>
              </tbody>
            </table>
            {React.createElement(MSO_CLOSE)}
          </td>
        </tr>
      </tbody>
    </table>
  );
};
