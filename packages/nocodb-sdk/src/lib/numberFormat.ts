const formatters = new Map<string, Intl.NumberFormat>();

/**
 * `new Intl.NumberFormat` is slow to construct, and cells format on every draw.
 * Returns one shared instance per locale and option set.
 */
export function getNumberFormat(
  locale?: string,
  options?: Intl.NumberFormatOptions
): Intl.NumberFormat {
  const key = options
    ? `${locale ?? ''}|${JSON.stringify(options)}`
    : locale ?? '';
  let formatter = formatters.get(key);
  if (!formatter) {
    // an invalid locale or currency throws here, and is not cached
    formatter = new Intl.NumberFormat(locale, options);
    if (formatters.size >= 500) formatters.clear();
    formatters.set(key, formatter);
  }
  return formatter;
}
