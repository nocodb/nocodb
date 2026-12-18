import type { NcRequest } from '~/interface/config';
import { NcError } from '~/helpers/catchError';
import { isCloud } from '~/utils/constants';
import { ncSiteUrl } from '~/utils/envs';

const hostnameOf = (value: string | undefined): string | null => {
  if (!value) return null;
  try {
    return new URL(value.includes('://') ? value : `http://${value}`).hostname;
  } catch {
    return null;
  }
};

/**
 * Token refresh from a browser must come from the app's own pages. Browsers
 * always send Origin on POST, so a request without one is a native or server
 * client (mobile app, CLI) and passes. `Origin: null` (sandboxed script
 * runners, data: and file: pages) never does.
 */
export function assertRefreshRequestOrigin(req: NcRequest) {
  const origin = req.headers?.origin;
  if (origin === undefined) return;

  const ncError = NcError.get(req.context);

  if (req.headers?.['xc-gui'] !== 'true') {
    ncError.forbidden('Token refresh is only allowed from the app');
  }

  const originHost = origin === 'null' ? null : hostnameOf(origin);
  if (!originHost) {
    ncError.forbidden('Token refresh is only allowed from the app');
  }

  // Self-hosted installs often sit behind a proxy that rewrites Host, so only
  // cloud, whose hosts are known, pins the origin to the app's own host.
  if (!isCloud) return;

  // Not req.hostname: with trust proxy it comes from X-Forwarded-Host.
  const allowed = [hostnameOf(req.headers?.host), hostnameOf(ncSiteUrl)].filter(
    Boolean,
  );

  if (!allowed.includes(originHost)) {
    ncError.forbidden('Token refresh is only allowed from the app');
  }
}
