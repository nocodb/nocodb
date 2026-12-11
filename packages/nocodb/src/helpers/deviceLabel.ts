import type { SessionClient } from 'nocodb-sdk';

const MAX_UA_LENGTH = 512;

// Order matters: Edge, Opera and Chrome all say "Chrome", Chrome says "Safari".
const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\bOPR\//, 'Opera'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//, 'Chrome'],
  [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];

// iPhone and iPad UAs also say "Mac OS X".
const SYSTEMS: [RegExp, string][] = [
  [/\biPhone\b/, 'iPhone'],
  [/\biPad\b/, 'iPad'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bLinux\b/, 'Linux'],
];

const firstMatch = (table: [RegExp, string][], ua: string) =>
  table.find(([re]) => re.test(ua))?.[1];

/** What the session list shows for a device, e.g. "Chrome on macOS". */
export function deviceLabel(
  userAgent: string | undefined,
  client: SessionClient,
): string {
  const ua =
    typeof userAgent === 'string' ? userAgent.slice(0, MAX_UA_LENGTH) : '';
  const system = firstMatch(SYSTEMS, ua);

  if (client === 'mobile') {
    return system ? `NocoDB app on ${system}` : 'NocoDB mobile app';
  }

  const browser = firstMatch(BROWSERS, ua);
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? 'Web browser';
}
