/**
 * Tags for links that start outside nocodb.com and NocoDB Cloud. Never tag a
 * link between the two: it would replace where the visitor really came from.
 */
export const UTM_SOURCES = [
  'self_hosted',
  'shared_form',
  'shared_view',
  'shared_base',
  'shared_doc',
  'published_app',
  'nocodb_email',
  'github',
  'mobile_app',
  'gcp_marketplace',
] as const;

export const UTM_MEDIUMS = [
  'product',
  'email',
  'referral',
  'marketplace',
] as const;

export interface UtmTags {
  source: (typeof UTM_SOURCES)[number];
  medium: (typeof UTM_MEDIUMS)[number];
  /** What the link is for, e.g. "invite", "buy_license". Lowercase, snake_case. */
  campaign?: string;
  /** Where the link is, e.g. "footer", "help_menu", or the base that was shared. */
  content?: string;
}

/** Adds the tags. Keeps the link's own query and hash; tags already there win. */
export function withUtm(link: string, tags: UtmTags): string {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return link;
  }
  for (const [key, value] of Object.entries(tags)) {
    if (value && !url.searchParams.has(`utm_${key}`)) {
      url.searchParams.set(`utm_${key}`, value);
    }
  }
  return url.toString();
}
