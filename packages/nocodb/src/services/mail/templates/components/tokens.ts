import { createContext, useContext } from 'react';
import tinycolor from 'tinycolor2';
import type { WhiteLabelConfig } from 'nocodb-sdk';

export const INK = '#17181C';
export const INK2 = '#4E515B';
export const INK3 = '#868993';
export const LINE = '#E6E6EA';
export const SUNKEN = '#F6F6F8';
export const CANVAS = '#F3F3F5';
export const CTA = '#4351E8';
export const CTA_RING = '#2A1EA5';
export const RED = '#D6342C';
export const AMBER = '#E09A14';
// Own hex (not INK) so dark mode can lift the code block above the card.
export const CODE_BG = '#1B1C21';

// Longhands, not `borderTop`: dark-mode inverters (and the preview's) recolour
// `border-color` but can miss a single-side shorthand, leaving a white line.
export const HAIRLINE_TOP = {
  borderWidth: '1px 0 0 0',
  borderStyle: 'solid',
  borderColor: LINE,
} as const;
export const HAIRLINE_BOTTOM = {
  borderWidth: '0 0 1px 0',
  borderStyle: 'solid',
  borderColor: LINE,
} as const;

export const FONT =
  "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, Helvetica, sans-serif";
export const MONO =
  "'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, 'Courier New', monospace";

export const BrandingContext = createContext<WhiteLabelConfig | null>(null);

export const useBranding = () => useContext(BrandingContext);

// White-label brand colour replaces the CTA blue; the ring is a darker shade of it.
export const useBrandColors = (): { cta: string; ring: string } => {
  const branding = useBranding();
  const seed = branding?.enabled ? branding.brandColor : null;
  const c = seed ? tinycolor(seed) : null;
  if (!c?.isValid()) return { cta: CTA, ring: CTA_RING };
  return {
    cta: c.toHexString().toUpperCase(),
    ring: c.clone().darken(18).toHexString().toUpperCase(),
  };
};
