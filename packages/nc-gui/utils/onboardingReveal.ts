import type { OnboardingTable } from '~/composables/useOnboardingProject'

/** Named after what the headline says: a table and its fields arrive as one. */
export type OnboardingRevealStage = 'tables' | 'views' | 'records'

/** How much of each table is on screen, by its id. */
export type OnboardingRevealed = Map<string, { fields: number; views: number; rows: number }>

export interface OnboardingRevealStep {
  id: string
  stage: OnboardingRevealStage
}

const ROWS_PER_STEP = 3

/** The next thing to put on screen: every table with its fields, then their views, then their records. */
export function nextRevealStep(revealed: OnboardingRevealed, target: OnboardingTable[]): OnboardingRevealStep | undefined {
  for (const { id, fields } of target) {
    const shown = revealed.get(id)
    if (!shown || shown.fields < fields.length) return { id, stage: 'tables' }
  }

  for (const { id, views } of target) {
    if (revealed.get(id)!.views < views.length) return { id, stage: 'views' }
  }

  for (const { id, rows } of target) {
    if (revealed.get(id)!.rows < rows.length) return { id, stage: 'records' }
  }

  return undefined
}

export function applyRevealStep(revealed: OnboardingRevealed, { id, stage }: OnboardingRevealStep): OnboardingRevealed {
  const next = new Map(revealed)
  const shown = next.get(id)

  if (!shown) return next.set(id, { fields: 0, views: 0, rows: 0 })

  next.set(id, {
    fields: shown.fields + (stage === 'tables' ? 1 : 0),
    views: shown.views + (stage === 'views' ? 1 : 0),
    rows: shown.rows + (stage === 'records' ? ROWS_PER_STEP : 0),
  })

  return next
}

export function countRevealSteps(revealed: OnboardingRevealed, target: OnboardingTable[]) {
  return target.reduce((sum, { id, fields, views, rows }) => {
    const shown = revealed.get(id)
    const left = (total: number, done = 0) => Math.max(0, total - done)

    return (
      sum +
      (shown ? 0 : 1) +
      left(fields.length, shown?.fields) +
      left(views.length, shown?.views) +
      Math.ceil(left(rows.length, shown?.rows) / ROWS_PER_STEP)
    )
  }, 0)
}
