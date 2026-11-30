// Trailing id on an FK column: `billing_company_id`, `billing company id`, `BillingCompanyId`.
const FK_CAMEL_ID_SUFFIX = /(?<=[a-z\d])I[dD]$/;
const FK_SEPARATED_ID_SUFFIX = /[\s_-]+id$/i;

/** FK column title without its trailing id, or null when it has none. */
export function fkColumnLabel(fkColumnTitle: string): string | null {
  const label = fkColumnTitle
    ?.replace(FK_SEPARATED_ID_SUFFIX, '')
    .replace(FK_CAMEL_ID_SUFFIX, '')
    .trim();
  return label && label !== fkColumnTitle ? label : null;
}

/**
 * Title for a synced belongs-to Link. With several FKs to the same parent,
 * the parent title alone is ambiguous, so the FK column names the Link.
 */
export function belongsToLinkTitle({
  parentTitle,
  fkColumnTitle,
  fkCountToParent,
}: {
  parentTitle: string;
  fkColumnTitle: string;
  fkCountToParent?: number;
}): string {
  if (!(fkCountToParent > 1) || !fkColumnTitle) return parentTitle;
  // without an id suffix the label would equal the hidden FK column's title
  return fkColumnLabel(fkColumnTitle) ?? `${parentTitle} (${fkColumnTitle})`;
}

/** Title for a synced has-many Link; adds the FK label when ambiguous. */
export function hasManyLinkTitle({
  childTitle,
  fkColumnTitle,
  fkCountToParent,
}: {
  childTitle: string;
  fkColumnTitle: string;
  fkCountToParent?: number;
}): string {
  if (!(fkCountToParent > 1) || !fkColumnTitle) return childTitle;
  return `${childTitle} (${fkColumnLabel(fkColumnTitle) ?? fkColumnTitle})`;
}

export function countFksToParent(
  relations: Array<{ tn: string; rtn: string }>,
  tn: string,
  rtn: string,
): number {
  return relations.filter((r) => r.tn === tn && r.rtn === rtn).length;
}
