import { withUtm } from 'nocodb-sdk'

const NOCODB_SITE = /^https:\/\/(?:(?:www|app|docs)\.)?nocodb\.com(?:[/?#]|$)/

/**
 * Tags a link from a self-hosted install to nocodb.com or NocoDB Cloud.
 * On cloud the link stays as is: tags would replace where the visitor really came from.
 */
export const selfHostedLink = (link: string, campaign: string, content?: string) => {
  if (useGlobal().appInfo.value.isCloud || !NOCODB_SITE.test(link)) return link

  return withUtm(link, { source: 'self_hosted', medium: 'product', campaign, content })
}
