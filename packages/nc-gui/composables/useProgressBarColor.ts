import { resolveProgressColor } from 'nocodb-sdk'

/** Progress bar fill from the field's colour rules; null (the default colour) when the plan doesn't include them. */
export function useProgressBarColor(meta: MaybeRefOrGetter<unknown>, value: MaybeRefOrGetter<unknown>) {
  const { blockPercentProgressColor } = useEeConfig()

  return computed(() => (blockPercentProgressColor.value ? null : resolveProgressColor(toValue(meta), toValue(value))))
}
