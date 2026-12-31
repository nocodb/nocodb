import { computed, ref, toValue, watch } from 'vue'
import type { MaybeRefOrGetter, Ref, WatchSource } from 'vue'

/**
 * A lift of the comment panel's filters, so an Ask AI source chip can show a
 * comment they hide without changing them: the filters keep their values and
 * apply again on restore. Any filter the user picks, or a new record, ends it.
 * Also keeps the shared comment field (where new threads go) on the field in focus.
 */
export function useCommentFilterLift(options: {
  /** Filter values, plus anything that changes on each pick (a pick counter), so re-picking ends a lift. */
  filters: WatchSource[]
  fieldFilterId: Ref<string | null>
  /** The field a cell's comment popover is fixed to; a lift never changes it. */
  fieldId: MaybeRefOrGetter<string | null | undefined>
  /** The field new comments are about, shared with the record form's field badges. */
  commentFieldId: Ref<string | null>
  recordKey: WatchSource
}) {
  const isFilterLifted = ref(false)

  /** The field the panel is about: a lifted field filter stops narrowing the list and the composer. */
  const focusedFieldId = computed(() => toValue(options.fieldId) ?? (isFilterLifted.value ? null : options.fieldFilterId.value))

  function lift() {
    isFilterLifted.value = true
  }

  function restore() {
    isFilterLifted.value = false
  }

  /** A field the user picks: applies it and ends any lift, even when it is the field already set. */
  function pickField(fieldId: string | null) {
    options.fieldFilterId.value = fieldId
    restore()
  }

  // New threads are about the field in focus.
  watch(
    focusedFieldId,
    (id) => {
      options.commentFieldId.value = id ?? null
    },
    { immediate: true },
  )

  // A field badge clears the filter by clearing the shared field. A lift clears it too, but keeps the filter.
  watch(options.commentFieldId, (id) => {
    if (!id && options.fieldFilterId.value && !toValue(options.fieldId) && !isFilterLifted.value) {
      options.fieldFilterId.value = null
    }
  })

  watch([...options.filters, options.fieldFilterId], restore)

  watch(options.recordKey, (key, prev) => {
    if (prev && key !== prev) restore()
  })

  return { isFilterLifted, focusedFieldId, lift, restore, pickField }
}
