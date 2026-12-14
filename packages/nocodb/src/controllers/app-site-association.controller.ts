import { Controller, Get, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { PublicApiLimiterGuard } from '~/guards/public-api-limiter.guard';

const csv = (value?: string) =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const IOS_APP_IDS = csv(process.env.NC_IOS_APP_IDS).filter((id) =>
  /^[A-Z0-9]{10}\.[A-Za-z0-9.-]+$/.test(id),
);
const ANDROID_PACKAGE = process.env.NC_ANDROID_PACKAGE?.trim();
const ANDROID_FINGERPRINTS = csv(process.env.NC_ANDROID_SHA256_FINGERPRINTS)
  .map((f) => f.toUpperCase())
  .filter((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f));

// Links carry the sub-path NocoDB is served under, if any.
let SITE_PATH = '';
try {
  SITE_PATH = new URL(
    process.env.NC_SITE_URL || process.env.NC_PUBLIC_URL,
  ).pathname.replace(/\/+$/, '');
} catch {
  // No site URL: served at the root.
}

// First match wins, so the exclusions go first.
const EXCLUDED = ['/api/*', '/nc/*/api/*', '/dashboard*', '/.well-known/*'];
const INCLUDED = [
  '/nc/*',
  // Shared bases, shared documents and custom URLs of shares.
  '/base/*',
  '/copy-shared-base',
  '/doc/*',
  '/p/*',
  '/reset/*',
  '/invite/*',
  '/signup/*',
  '/auth/password/reset/*',
  '/email/validate/*',
  // Browser sign-in returns its one-time code here.
  '/mobile-auth/callback',
  // `/{workspaceId}/{baseId}`: workspace ids start with w, base ids with p.
  '/w*/p*',
  '/w*/p*/*',
];

/** iOS universal links; null until `NC_IOS_APP_IDS` names a valid app. */
export const APPLE_APP_SITE_ASSOCIATION = IOS_APP_IDS.length
  ? {
      applinks: {
        details: [
          {
            appIDs: IOS_APP_IDS,
            components: [
              ...EXCLUDED.map((p) => ({ '/': SITE_PATH + p, exclude: true })),
              ...INCLUDED.map((p) => ({ '/': SITE_PATH + p })),
            ],
          },
        ],
      },
      webcredentials: { apps: IOS_APP_IDS },
    }
  : null;

/** Android App Links; null until the package and a valid fingerprint are set. */
export const ANDROID_ASSET_LINKS =
  ANDROID_PACKAGE && ANDROID_FINGERPRINTS.length
    ? [
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: ANDROID_PACKAGE,
            sha256_cert_fingerprints: ANDROID_FINGERPRINTS,
          },
        },
      ]
    : null;

// The mobile app's association files; 404 until configured.
@Controller()
export class AppSiteAssociationController {
  @UseGuards(PublicApiLimiterGuard)
  @Get(['/.well-known/apple-app-site-association'])
  appleAppSiteAssociation(@Res() res: Response) {
    if (!APPLE_APP_SITE_ASSOCIATION) return res.sendStatus(404);
    return res
      .set('Cache-Control', 'public, max-age=3600')
      .json(APPLE_APP_SITE_ASSOCIATION);
  }

  @UseGuards(PublicApiLimiterGuard)
  @Get(['/.well-known/assetlinks.json'])
  androidAssetLinks(@Res() res: Response) {
    if (!ANDROID_ASSET_LINKS) return res.sendStatus(404);
    return res
      .set('Cache-Control', 'public, max-age=3600')
      .json(ANDROID_ASSET_LINKS);
  }
}
