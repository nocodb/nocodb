/**
 * Where a cloud user came from. nocodb.com and the app keep it in a
 * `.nocodb.com` cookie; sign-up saves it on the user.
 * marketing/nc-website/lib/signup-source.ts writes the same cookie.
 */
export const SIGNUP_SOURCE_COOKIE = 'nc_signup_source';

/**
 * `{ first }` only, set by nocodb.com's server. The fallback in Safari, which
 * deletes cookies set by scripts after 7 days.
 */
export const SIGNUP_FIRST_COOKIE = 'nc_signup_first';

/** Set to 1 by nocodb.com while the visitor's choice is "Necessary only". */
export const ANALYTICS_DECLINED_COOKIE = 'nc_analytics_declined';

/** The visit's id in PostHog, a UUIDv7. nocodb.com sets it (lib/visit.ts). */
export const VISIT_COOKIE = 'nc_visit';

/** Campaign tags and ad click ids: the ones PostHog's own script collects. */
export const SIGNUP_SOURCE_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'gad_source',
  'gad_campaignid',
  'mc_cid',
  'gclid',
  'gclsrc',
  'dclid',
  'gbraid',
  'wbraid',
  'fbclid',
  'msclkid',
  'twclid',
  'li_fat_id',
  'igshid',
  'ttclid',
  'rdt_cid',
  'epik',
  'qclid',
  'sccid',
  'oppref',
  'bfcid',
  'irclid',
  '_kx',
] as const;

/** Longer values are dropped, not cut: half a click id matches nothing. */
export const SIGNUP_SOURCE_MAX_LENGTH = 255;

/** The newest ones kept in `between`. */
export const SIGNUP_SOURCE_MAX_BETWEEN = 5;

export type SignupTouch = {
  /** Epoch ms */
  at?: number;
  /** Outside page, without its query. Absent = direct. */
  referrer?: string;
  /** Host + path */
  landing_page?: string;
} & Partial<Record<(typeof SIGNUP_SOURCE_PARAMS)[number], string>>;

/** The last website or docs link the visitor followed into the app. */
export interface SignupClick {
  /** Epoch ms */
  at?: number;
  /** Path, e.g. "/pricing" */
  page?: string;
  /** Part of the page, e.g. "header" */
  placement?: string;
  /** Event name or text of the button */
  label?: string;
}

export interface SignupSource {
  first: SignupTouch;
  /** Last later arrival from an outside link or campaign. */
  latest?: SignupTouch;
  /** Arrivals between `first` and `latest`, oldest first. */
  between?: SignupTouch[];
  click?: SignupClick;
  /** A visit ends after 30 minutes without a page view, as in HubSpot. */
  visits?: number;
  /** nocodb.com and docs pages. */
  page_views?: number;
  timezone?: string;
  language?: string;
  /** e.g. "1512x982" */
  screen?: string;
  /** e.g. "Chrome on macOS", added at sign-up. */
  device?: string;
}
