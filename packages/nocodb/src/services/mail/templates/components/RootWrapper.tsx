import { Body, Head, Html, Preview } from '@react-email/components';
import * as React from 'react';
import type { WhiteLabelConfig } from 'nocodb-sdk';
import {
  BrandingContext,
  CANVAS,
  FONT,
  INK,
} from '~/services/mail/templates/components/tokens';

// Dark theme for clients that honour prefers-color-scheme (Apple Mail, Outlook
// for Mac/iOS). Inline styles carry token hexes, so attribute selectors on
// them restyle every template. Clients that invert on their own ignore this.
const DARK_TEXT: Record<string, string> = {
  '#17181C': '#EDEDF0',
  '#4E515B': '#B4B7C0',
  '#4351E8': '#8F98F7',
  '#6B4300': '#F0C46A',
  '#4D3000': '#FFD98A',
  '#7A1F1A': '#F2A39C',
  '#5C1410': '#FFC2BC',
};
const DARK_BG: Record<string, string> = {
  '#F3F3F5': '#0D0E11',
  '#FFFFFF': '#17181C',
  '#F6F6F8': '#1F2026',
  '#17181C': '#0D0E11',
  '#ECEEFD': '#23264A',
  '#E8EAFC': '#23264A',
  '#F7F8FE': '#1A1C2E',
  '#E9F8FF': '#10283A',
  '#FFF6E2': '#2A2210',
  '#FDECEB': '#2E1514',
  // CodeBlock, and the default workspace tile (navy vanishes on the dark card).
  '#1B1C21': '#25272E',
  '#0A1433': '#2B3D78',
};
const DARK_BORDER: Record<string, string> = {
  '#E6E6EA': '#2C2E35',
  '#1B1C21': '#3A3D47',
  '#F3DFAE': '#4A3B17',
  '#F6CBC8': '#5A2622',
};

const LOGO_SWAP = (scope: string) =>
  `${scope}.nc-light-img{display:none!important}\n${scope}.nc-dark-img{display:block!important;max-height:none!important;overflow:visible!important}`;

const DARK_RULES = [
  ...Object.entries(DARK_TEXT).map(
    ([from, to]) =>
      `[style^="color:${from}" i],[style*=";color:${from}" i]{color:${to}!important}`,
  ),
  ...Object.entries(DARK_BG).map(
    ([from, to]) =>
      `[style*="background-color:${from}" i]{background-color:${to}!important}`,
  ),
  ...Object.entries(DARK_BORDER).map(
    ([from, to]) =>
      `[style*="solid ${from}" i],[style*="border-color:${from}" i]{border-color:${to}!important}`,
  ),
  // Other near-black workspace colours get a faint ring instead of a recolour.
  '.nc-ws-tile{box-shadow:inset 0 0 0 1px #3A3D47!important}',
  LOGO_SWAP(''),
].join('\n');

// After the mobile rules: on a phone the card fills the screen.
// Outlook.com recolours text itself and marks the body with data-ogsc; only swap the logo there.
const DARK_CSS = `
@media (prefers-color-scheme: dark) {
${DARK_RULES}
}
@media only screen and (max-width: 480px) and (prefers-color-scheme: dark) {
  .nc-canvas { background-color: #17181C !important; }
}
${LOGO_SWAP('[data-ogsc] ')}`;

// Web fonts sit inside `@media screen` so Outlook on Windows never sees the
// @font-face and keeps the Arial fallback instead of Times New Roman.
const FONT_CSS = `
@media screen {
  @font-face { font-family: 'Geist'; font-style: normal; font-weight: 400 700; src: url(https://fonts.gstatic.com/s/geist/v5/gyByhwUxId8gMEwcGFWNOITd.woff2) format('woff2'); }
  @font-face { font-family: 'Geist Mono'; font-style: normal; font-weight: 400; src: url(https://fonts.gstatic.com/s/geistmono/v6/or3yQ6H-1_WfwkMZI_qYPLs1a-t7PU0AbeE9KK5U5Cl4PuCTfNg.woff2) format('woff2'); }
}`;

const HEAD_CSS = `
:root { color-scheme: light dark; supported-color-schemes: light dark; }
body { margin: 0; padding: 0; -webkit-font-smoothing: antialiased; -webkit-text-size-adjust: 100%; }
a { text-decoration: none; }
@media only screen and (max-width: 480px) {
  .nc-canvas { background-color: #ffffff !important; }
  .nc-outer { padding: 0 !important; }
  .nc-card { border: 0 !important; border-radius: 0 !important; }
  .nc-px { padding-left: 20px !important; padding-right: 20px !important; }
  .nc-sec { padding: 28px 20px !important; }
  .nc-title { font-size: 25px !important; }
  .nc-btns, .nc-btns tbody, .nc-btns tr { display: block !important; width: 100% !important; }
  .nc-btn-cell { display: block !important; width: 100% !important; padding: 0 0 14px 0 !important; text-align: center !important; }
  .nc-btn { display: block !important; text-align: center !important; }
  .nc-kv-label { width: 38% !important; }
}`;

export interface RootWrapperProps {
  children: React.ReactNode;
  /** Hidden preheader shown next to the subject in the inbox list. */
  preview: string;
  branding?: WhiteLabelConfig | null;
}

export const RootWrapper = ({
  children,
  preview,
  branding,
}: RootWrapperProps) => (
  <Html lang="en" dir="ltr">
    <Head>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="color-scheme" content="light dark" />
      <meta name="supported-color-schemes" content="light dark" />
      {/* One block each: Gmail drops a whole <style> over one rule it rejects. */}
      <style dangerouslySetInnerHTML={{ __html: FONT_CSS }} />
      <style dangerouslySetInnerHTML={{ __html: HEAD_CSS }} />
      <style dangerouslySetInnerHTML={{ __html: DARK_CSS }} />
    </Head>
    <Preview>{preview}</Preview>
    <Body
      className="nc-canvas"
      style={{
        margin: 0,
        padding: 0,
        backgroundColor: CANVAS,
        color: INK,
        fontFamily: FONT,
      }}
    >
      <BrandingContext.Provider value={branding ?? null}>
        {children}
      </BrandingContext.Provider>
    </Body>
  </Html>
);
