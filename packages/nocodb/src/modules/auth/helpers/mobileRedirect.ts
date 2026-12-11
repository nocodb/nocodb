import {
  ANDROID_ASSET_LINKS,
  APPLE_APP_SITE_ASSOCIATION,
} from '~/controllers/app-site-association.controller';

/** The app's verified return path (App Link / Universal Link), under the site. */
export const MOBILE_CALLBACK_PATH = '/mobile-auth/callback';

/** Fallback return for servers the published app can't verify (self-hosted). */
export const CUSTOM_SCHEME_CALLBACK = 'nocodb://auth';

/**
 * Where a mobile sign-in code may be sent: the site's own verified link, or
 * `nocodb://auth` only where the app can't verify this domain. `touch` is the
 * page's hint that a `Macintosh` user agent is an iPad.
 */
export function isAllowedMobileRedirect(
  redirectUri: unknown,
  opts: { userAgent?: string; siteUrl?: string; touch?: boolean },
): boolean {
  if (redirectUri === CUSTOM_SCHEME_CALLBACK) {
    // Any Android app can claim the scheme: only where the published app
    // can't verify this domain (no association file for the platform), or on
    // iOS before 17.4, whose ASWebAuthenticationSession has no https callback.
    // Anything else (Android's desktop site) needs no file.
    const ua = opts.userAgent ?? '';
    const ios =
      /\b(?:iPhone|iPad|iPod)\b.*?\bOS (\d+)_(\d+)/.exec(ua) ??
      (opts.touch === true
        ? /\bMacintosh\b.*?\bVersion\/(\d+)\.(\d+)/.exec(ua)
        : null);
    if (/\bAndroid\b/.test(ua)) return !ANDROID_ASSET_LINKS;
    if (ios) {
      const noHttpsCallback = +ios[1] < 17 || (+ios[1] === 17 && +ios[2] < 4);
      return noHttpsCallback || !APPLE_APP_SITE_ASSOCIATION;
    }
    return !ANDROID_ASSET_LINKS && !APPLE_APP_SITE_ASSOCIATION;
  }
  if (typeof redirectUri !== 'string' || !opts.siteUrl) return false;
  try {
    const target = new URL(redirectUri);
    const site = new URL(opts.siteUrl);
    return (
      target.protocol === 'https:' &&
      target.host === site.host &&
      target.pathname ===
        site.pathname.replace(/\/+$/, '') + MOBILE_CALLBACK_PATH &&
      !target.search &&
      !target.hash &&
      !target.username &&
      !target.password
    );
  } catch {
    return false;
  }
}
