import ipaddr from 'ipaddr.js';
import type { IncomingMessage } from 'http';

/**
 * Resolve the Express `trust proxy` setting from `NC_TRUST_PROXY`.
 *
 * Default is **disabled** (`false`): without a configured, authoritative proxy
 * boundary, trusting `X-Forwarded-*` headers lets any client spoof the source
 * IP used in audit logs and IP-based controls (CWE-346). Operators with a known
 * proxy topology opt in via `NC_TRUST_PROXY`:
 *   - `true`  → trust the immediate upstream (all proxies)
 *   - `false` / unset → trust nothing (use the socket address)
 *   - a number → number of trusted proxy hops
 *   - anything else → passed through to Express (e.g. `loopback`,
 *     `10.0.0.0/8`, or a comma-separated subnet/keyword list)
 */
export function getTrustProxyConfig(): boolean | number | string {
  const raw = process.env.NC_TRUST_PROXY;

  if (raw === undefined || raw.trim() === '') return false;

  const value = raw.trim();
  const lower = value.toLowerCase();

  if (lower === 'true') return true;
  if (lower === 'false') return false;

  // Integer hop count (e.g. NC_TRUST_PROXY=1)
  if (/^\d+$/.test(value)) return Number(value);

  // Subnet / keyword list — Express compiles it via proxy-addr.
  return value;
}

/**
 * The client IP of a raw request, as Express's `req.ip` would resolve it under the
 * same compiled trust function (`app.get('trust proxy fn')`).
 */
export function clientIpFromRequest(
  req: IncomingMessage,
  trust?: (addr: string, i: number) => boolean,
): string {
  const remote = req.socket?.remoteAddress ?? '';
  if (!trust) return remote;
  const header = req.headers['x-forwarded-for'];
  const forwarded = (Array.isArray(header) ? header.join(',') : header ?? '')
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
    .reverse();
  const addrs = [remote, ...forwarded];
  for (let i = 0; i < addrs.length - 1; i++) {
    if (!trust(addrs[i], i)) return addrs[i];
  }
  return addrs[addrs.length - 1];
}

/** Rate-limit key for an IP: IPv4 as is, IPv6 by its /64. */
export function ipRateLimitKey(ip: string): string {
  try {
    const addr = ipaddr.process(ip);
    if (addr.kind() === 'ipv4') return addr.toString();
    return `${(addr as ipaddr.IPv6).parts
      .slice(0, 4)
      .map((p) => p.toString(16))
      .join(':')}::/64`;
  } catch {
    return ip;
  }
}
