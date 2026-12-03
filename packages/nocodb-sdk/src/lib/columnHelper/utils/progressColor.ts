import { parseProp } from '~/lib/helperFunctions';

export const progressColorOperators = [
  'eq',
  'neq',
  'lt',
  'gt',
  'lte',
  'gte',
] as const;

export type ProgressColorOperator = (typeof progressColorOperators)[number];

export const progressColorOperatorLabels: Record<
  ProgressColorOperator,
  string
> = {
  eq: '=',
  neq: '≠',
  lt: '<',
  gt: '>',
  lte: '≤',
  gte: '≥',
};

export interface ProgressColorCondition {
  id: string;
  comparison_op: ProgressColorOperator;
  /** In stored percent units: 50 means 50%. */
  value: number | null;
}

export interface ProgressColorRule {
  id: string;
  color: string;
  logical_op?: 'and' | 'or';
  conditions: ProgressColorCondition[];
}

export interface ProgressColorMeta {
  progress_color?: string | null;
  progress_color_conditions?: ProgressColorRule[] | null;
}

const isComplete = (c: ProgressColorCondition) =>
  !!c?.comparison_op &&
  c.value !== null &&
  c.value !== undefined &&
  (c.value as unknown) !== '' &&
  !Number.isNaN(Number(c.value));

function conditionMatches(c: ProgressColorCondition, value: number) {
  const target = Number(c.value);
  switch (c.comparison_op) {
    case 'eq':
      return value === target;
    case 'neq':
      return value !== target;
    case 'lt':
      return value < target;
    case 'gt':
      return value > target;
    case 'lte':
      return value <= target;
    case 'gte':
      return value >= target;
    default:
      return false;
  }
}

export function hasProgressColorConfig(meta: unknown): boolean {
  const m = parseProp(meta) as ProgressColorMeta;
  return !!m?.progress_color || !!m?.progress_color_conditions?.length;
}

/**
 * Fill colour for a progress bar/ring: the first rule whose complete conditions
 * match wins, else `meta.progress_color`. Null means the caller's default colour.
 */
export function resolveProgressColor(
  meta: unknown,
  rawValue: unknown
): string | null {
  const m = parseProp(meta) as ProgressColorMeta;
  const fallback = m?.progress_color || null;

  if (
    rawValue === null ||
    rawValue === undefined ||
    rawValue === '' ||
    !m?.progress_color_conditions?.length
  )
    return fallback;

  const value = Number(rawValue);
  if (Number.isNaN(value)) return fallback;

  for (const rule of m.progress_color_conditions) {
    if (!rule?.color) continue;
    const complete = (rule.conditions ?? []).filter(isComplete);
    if (!complete.length) continue;

    const matched =
      rule.logical_op === 'or'
        ? complete.some((c) => conditionMatches(c, value))
        : complete.every((c) => conditionMatches(c, value));

    if (matched) return rule.color;
  }

  return fallback;
}
