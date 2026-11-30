import type { S3 as S3Client } from '@aws-sdk/client-s3';

// Response headers the S3 client parses as RFC 7231 dates (`expires` the SDK already tolerates).
const DATE_HEADERS = ['last-modified', 'x-amz-abort-date'];

// IMF-fixdate, RFC 850 and asctime: the forms the SDK parser accepts.
const HTTP_DATE = [
  /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/,
  /^[A-Z][a-z]+, \d{2}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}:\d{2} GMT$/,
  /^[A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4}$/,
];

// Go-style `2026-01-22 10:31:53.050863199 +0000 UTC`, sent by Wasabi.
const GO_DATE =
  /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(\.\d{1,3})?\d* ([+-]\d{2})(\d{2})\b/;

export function toHttpDate(value: string): string | undefined {
  if (HTTP_DATE.some((re) => re.test(value))) return value;

  const go = GO_DATE.exec(value);
  const time = go
    ? Date.parse(`${go[1]}T${go[2]}${go[3] ?? ''}${go[4]}:${go[5]}`)
    : Date.parse(value);

  return Number.isNaN(time) ? undefined : new Date(time).toUTCString();
}

/**
 * Some S3-compatible providers send dates the SDK rejects ("Invalid RFC-7231
 * date-time value"), failing the whole request. Rewrite them before parsing,
 * or drop them when unparseable.
 */
export function acceptNonHttpDateHeaders(client: S3Client) {
  client.middlewareStack.addRelativeTo(
    (next) => async (args) => {
      const result = await next(args);
      const headers = (
        result.response as { headers?: Record<string, string> } | undefined
      )?.headers;

      for (const name of DATE_HEADERS) {
        if (!headers?.[name]) continue;
        const value = toHttpDate(headers[name]);
        if (value) headers[name] = value;
        else delete headers[name];
      }

      return result;
    },
    {
      name: 'ncHttpDateHeadersMiddleware',
      relation: 'after',
      toMiddleware: 'deserializerMiddleware',
      override: true,
    },
  );
}
