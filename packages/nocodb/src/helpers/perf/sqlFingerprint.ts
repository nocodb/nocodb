// EE renders data queries with values inlined (`toQuery()`): literals become
// `?`, so logs carry no user data and N+1 queries differing by id count as one.
// Only the head is scanned; an inlined bulk insert can be tens of MB.
const SQL_LITERAL =
  /'(?:[^'\\]|\\.|'')*(?:'|$)|\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/gi;

export const sqlHead = (sql: string, len = 160) =>
  sql
    .slice(0, len * 4)
    .replace(SQL_LITERAL, '?')
    .replace(/\s+/g, ' ')
    .slice(0, len);
