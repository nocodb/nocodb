import { UITypes, resolveProgressColor } from 'nocodb-sdk'

/** Progress bar fill from the field's colour rules; null (the default colour) when the plan doesn't include them. */
export function useProgressBarColor(meta: MaybeRefOrGetter<unknown>, value: MaybeRefOrGetter<unknown>) {
  const { blockPercentProgressColor } = useEeConfig()

  return computed(() => (blockPercentProgressColor.value ? null : resolveProgressColor(toValue(meta), toValue(value))))
}

function stripColorKeys(meta: unknown) {
  const { progress_color: _color, progress_color_conditions: _conditions, ...rest } = parseProp(meta)
  return rest
}

/** A copy of the column without progress colours: Percent's own, or a Formula/Lookup/Rollup's shown as Percent. */
export function withoutProgressColor<T extends { uidt?: string; meta?: unknown }>(column: T): T {
  const meta = parseProp(column.meta)

  if (column.uidt === UITypes.Percent) return { ...column, meta: stripColorKeys(meta) }

  if (meta.display_type === UITypes.Percent && meta.display_column_meta) {
    return {
      ...column,
      meta: {
        ...meta,
        display_column_meta: { ...meta.display_column_meta, meta: stripColorKeys(meta.display_column_meta.meta) },
      },
    }
  }

  return column
}
