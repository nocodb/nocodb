// `50,000`: grouped the same way in every template, whatever the server locale.
export const formatCount = (n: number): string => n.toLocaleString('en-US');

// `1 seat`, `3 seats`. `word` is the singular; nouns that don't take -s pass `many`.
export const plural = (n: number, word: string, many = `${word}s`): string =>
  `${formatCount(n)} ${n === 1 ? word : many}`;

// `records` → `Records used`.
export const usedLabel = (limitLabel: string): string =>
  `${limitLabel.charAt(0).toUpperCase()}${limitLabel.slice(1)} used`;

// `1,200 of 1,000`, or null when either side is unknown.
export const usageOf = (used: number, limit: number): string | null =>
  used > 0 && limit > 0
    ? `${formatCount(used)} of ${formatCount(limit)}`
    : null;
