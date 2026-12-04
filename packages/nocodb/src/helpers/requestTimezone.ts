import {
  getCanonicalTimezone,
  getNodejsTimezone,
  nodejsTimezones,
  timezoneAliases,
} from 'nocodb-sdk';
import type { NcApiVersion, NcContext } from 'nocodb-sdk';
import { NcError } from '~/helpers/catchError';

export const TIMEZONE_HEADER = 'xc-timezone';
export const TIMEZONE_QUERY_PARAM = 'xcTimezone';

const isKnownTimezone = (timezone: unknown): timezone is string =>
  typeof timezone === 'string' &&
  // own keys only: `constructor` etc. would pass a plain lookup
  (nodejsTimezones.has(timezone) || Object.hasOwn(timezoneAliases, timezone));

// Canonical name of a known zone, else undefined.
export const knownCanonicalTimezone = (value: unknown): string | undefined =>
  isKnownTimezone(value)
    ? getCanonicalTimezone(getNodejsTimezone(value))
    : undefined;

// Validated and canonical: the zone is written into SQL as a literal.
const parseTimezone = (
  apiVersion: NcApiVersion | undefined,
  source: string,
  value: unknown,
): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const timezone = knownCanonicalTimezone(value);
  if (timezone) return timezone;
  NcError.get({ api_version: apiVersion }).badRequest(
    `Invalid ${source} '${value}': expected an IANA time zone such as Asia/Kolkata`,
  );
};

/**
 * `readTimezone` comes from `xcTimezone` (query) or `xc-timezone` (header);
 * `timezone` (filters) additionally lets `whereTz` override both.
 */
export const resolveRequestTimezones = (
  req: {
    query?: Record<string, any>;
    headers?: Record<string, any>;
  },
  apiVersion?: NcApiVersion,
): Pick<NcContext, 'timezone' | 'readTimezone'> => {
  const readTimezone =
    parseTimezone(
      apiVersion,
      TIMEZONE_QUERY_PARAM,
      req.query?.[TIMEZONE_QUERY_PARAM],
    ) ??
    parseTimezone(apiVersion, TIMEZONE_HEADER, req.headers?.[TIMEZONE_HEADER]);

  return {
    // unvalidated as before; filters check it where it reaches SQL
    timezone: req.query?.whereTz || readTimezone,
    readTimezone,
  };
};
