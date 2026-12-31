export const isMuxEnabled = false;
/** EE-only; CE has no MCP guide bundle to serve as a skill. */
export const isMcpSkillsEnabled = false;
export const isSecureAttachmentEnabled =
  process.env.NC_ATTACHMENT_ACCESS_CONTROL_ENABLED === 'true' ||
  process.env.NC_SECURE_ATTACHMENTS === 'true';
export const ncSiteUrl = process.env.NC_SITE_URL || process.env.NC_PUBLIC_URL;
/** Voice input uses the browser's speech recognition when unset. */
export const elevenLabsApiKey = process.env.NC_ELEVENLABS_API_KEY;
/** Accounts with data residency have their own server. */
export const elevenLabsApiUrl =
  process.env.NC_ELEVENLABS_API_URL || 'https://api.elevenlabs.io';
