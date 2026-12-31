import type { OnboardingTable } from '~/composables/useOnboardingProject'
import type { OnboardingRevealStep, OnboardingRevealed } from '~/utils/onboardingReveal'
import { applyRevealStep, countRevealSteps, nextRevealStep } from '~/utils/onboardingReveal'

/** A big project speeds up rather than taking longer. */
const REVEAL_MS = 4000

const MIN_STEP_MS = 60

const MAX_STEP_MS = 140

/** How long a table stays before the next one opens: long enough to read what changed in it. */
const MIN_HOLD_MS = 600

const MAX_HOLD_MS = 1100

/** What the holds of a whole build may add up to, for projects with many tables. */
const HOLDS_MS = 20000

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Puts a project on screen piece by piece, however it arrived: whole tables land in one go. */
export function useOnboardingReveal(target: MaybeRefOrGetter<OnboardingTable[]>) {
  const isStill = useMediaQuery('(prefers-reduced-motion: reduce)')

  const revealed = shallowRef<OnboardingRevealed>(new Map())

  const last = ref<OnboardingRevealStep>()

  const next = computed(() => nextRevealStep(revealed.value, toValue(target)))

  const isCaughtUp = computed(() => !next.value)

  const tables = computed<OnboardingTable[]>(() =>
    toValue(target).flatMap((table) => {
      const shown = revealed.value.get(table.id)

      return shown
        ? [
            {
              ...table,
              fields: table.fields.slice(0, shown.fields),
              views: table.views.slice(0, shown.views),
              rows: table.rows.slice(0, shown.rows),
            },
          ]
        : []
    }),
  )

  const { start, isPending } = useTimeoutFn(
    step,
    () => {
      const all = toValue(target)

      // Every table is opened up to three times: for its fields, its views and its records.
      if (last.value && next.value?.id !== last.value.id) return clamp(HOLDS_MS / (all.length * 3), MIN_HOLD_MS, MAX_HOLD_MS)

      return clamp(REVEAL_MS / Math.max(1, countRevealSteps(revealed.value, all)), MIN_STEP_MS, MAX_STEP_MS)
    },
    { immediate: false },
  )

  function step() {
    do {
      if (!next.value) return

      last.value = next.value
      revealed.value = applyRevealStep(revealed.value, next.value)
    } while (isStill.value)

    if (next.value) start()
  }

  watch(
    next,
    (pending) => {
      if (pending && !isPending.value) start()
    },
    { immediate: true },
  )

  return { tables, last, isCaughtUp }
}
