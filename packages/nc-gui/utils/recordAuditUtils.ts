export interface RecordUpdateAuditDetails {
  old_data?: Record<string, unknown>
  data?: Record<string, unknown>
  column_meta?: Record<string, { type?: string; options?: { choices?: { id?: string }[] } } | undefined>
}

export const isSameRecordAuditValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

const dropAuditField = (details: RecordUpdateAuditDetails, title: string) => {
  delete details.old_data?.[title]
  delete details.data?.[title]
  delete details.column_meta?.[title]
}

/** Drops the fields of an update whose old and new values are the same. */
export const dropNoopRecordAuditFields = (details: RecordUpdateAuditDetails) => {
  for (const title of Object.keys(details.column_meta ?? {})) {
    if (isSameRecordAuditValue(details.old_data?.[title], details.data?.[title])) dropAuditField(details, title)
  }
}

/**
 * Folds `next` into the earlier update `prev`: each field keeps its first old value and its
 * latest new value, and a field that ends where it started is dropped.
 */
export const mergeRecordUpdateAuditDetails = (prev: RecordUpdateAuditDetails, next: RecordUpdateAuditDetails) => {
  prev.old_data ??= {}
  prev.data ??= {}
  prev.column_meta ??= {}

  for (const [title, meta] of Object.entries(next.column_meta ?? {})) {
    const prevMeta = prev.column_meta[title]
    if (prevMeta) {
      const choices = prevMeta.options?.choices
      for (const option of (choices && meta?.options?.choices) || []) {
        if (!choices!.some((it) => it.id === option.id)) choices!.push(option)
      }
    } else {
      prev.column_meta[title] = meta
      prev.old_data[title] = next.old_data?.[title]
    }
    prev.data[title] = next.data?.[title]

    if (isSameRecordAuditValue(prev.old_data[title], prev.data[title])) dropAuditField(prev, title)
  }
}

export const RECORD_AUDIT_UPDATE_OP_TYPES = ['DATA_UPDATE', 'DATA_BULK_UPDATE', 'DATA_BULK_ALL_UPDATE', 'DATA_CASCADE_UPDATE']

const RECORD_AUDIT_LINK_OP_TYPES = ['DATA_LINK', 'DATA_UNLINK']

/** What a record's revision history is narrowed to: any of the fields, by any of the people. Empty restricts nothing. */
export interface RecordAuditFilter {
  fields: string[]
  /** Actor keys, see `getRecordAuditActor`. */
  people: string[]
}

interface RecordAuditLike {
  op_type?: string
  details?: unknown
  user?: string
  fk_user_id?: string
}

export const parseRecordAuditDetails = (details: unknown): Record<string, any> => {
  if (typeof details === 'string') {
    try {
      const parsed = JSON.parse(details)
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }

  return details && typeof details === 'object' ? (details as Record<string, any>) : {}
}

const getRecordAuditDataTitles = (details: unknown): string[] => {
  const data = parseRecordAuditDetails(details).data

  return data && typeof data === 'object' ? Object.keys(data) : []
}

/** The fields a change touched: an update's changed fields, or the link field of a link / unlink. */
export const getRecordAuditFields = (audit: RecordAuditLike, isHiddenField?: (title: string) => boolean): string[] => {
  if (RECORD_AUDIT_LINK_OP_TYPES.includes(audit.op_type ?? '')) {
    const title = parseRecordAuditDetails(audit.details).link_field_title
    return typeof title === 'string' && title ? [title] : []
  }

  if (!RECORD_AUDIT_UPDATE_OP_TYPES.includes(audit.op_type ?? '')) return []

  return getRecordAuditDataTitles(audit.details).filter((title) => !isHiddenField?.(title))
}

/** Stands in for a change with neither an email nor a user id. */
export const RECORD_AUDIT_NO_ACTOR = 'no-actor'

/** Who made a change: the email, which rows from before `fk_user_id` existed still have, else the user id. */
export const getRecordAuditActor = (audit: RecordAuditLike) => audit.user || audit.fk_user_id || RECORD_AUDIT_NO_ACTOR

/** An update that touched only hidden fields (sync bookkeeping on a synced table): noise, not a real change. */
export const isRecordAuditHiddenUpdate = (audit: RecordAuditLike, isHiddenField: (title: string) => boolean) => {
  if (!RECORD_AUDIT_UPDATE_OP_TYPES.includes(audit.op_type ?? '')) return false

  const titles = getRecordAuditDataTitles(audit.details)

  return titles.length > 0 && titles.every(isHiddenField)
}

/** A change with its fields and actor read once, so filtering and counting never re-parse its details. */
export interface RecordAuditEntry<T extends RecordAuditLike = RecordAuditLike> {
  audit: T
  fields: string[]
  actor: string
}

export const toRecordAuditEntry = <T extends RecordAuditLike>(
  audit: T,
  isHiddenField?: (title: string) => boolean,
): RecordAuditEntry<T> => ({
  audit,
  fields: [...new Set(getRecordAuditFields(audit, isHiddenField))],
  actor: getRecordAuditActor(audit),
})

const matchesRecordAuditFields = (entry: RecordAuditEntry, fields: string[]) =>
  !fields.length || entry.fields.some((title) => fields.includes(title))

const matchesRecordAuditPeople = (entry: RecordAuditEntry, people: string[]) => !people.length || people.includes(entry.actor)

export const matchesRecordAuditFilter = (entry: RecordAuditEntry, filter: RecordAuditFilter) =>
  matchesRecordAuditFields(entry, filter.fields) && matchesRecordAuditPeople(entry, filter.people)

/**
 * What the filter offers: every field and person the changes have. Each count is how many changes it would
 * show alongside the other list's picks, so a field's count follows the picked people and vice versa.
 * Fields A to Z, people by their total changes so the list keeps its order while picking.
 * `sample` is a change by that person, for their name.
 */
export const getRecordAuditFilterOptions = <T extends RecordAuditLike>(
  entries: RecordAuditEntry<T>[],
  filter: RecordAuditFilter = { fields: [], people: [] },
) => {
  const fieldCounts = new Map<string, number>()
  const people = new Map<string, { key: string; count: number; total: number; sample: T }>()

  for (const entry of entries) {
    const byPickedPeople = matchesRecordAuditPeople(entry, filter.people)

    for (const title of entry.fields) {
      fieldCounts.set(title, (fieldCounts.get(title) ?? 0) + (byPickedPeople ? 1 : 0))
    }

    const onPickedFields = matchesRecordAuditFields(entry, filter.fields) ? 1 : 0
    const person = people.get(entry.actor)
    if (person) {
      person.count += onPickedFields
      person.total++
    } else {
      people.set(entry.actor, { key: entry.actor, count: onPickedFields, total: 1, sample: entry.audit })
    }
  }

  return {
    fields: [...fieldCounts]
      .map(([title, count]) => ({ title, count }))
      .sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase())),
    people: [...people.values()].sort((a, b) => b.total - a.total),
  }
}

interface RecordAuditActorLike {
  user?: string
  created_display_name_short?: string
}

/** The name a change shows under: "You" for the viewer, else the member's name, else their email. */
export const getRecordAuditActorLabel = (
  audit: RecordAuditActorLike,
  currentUserEmail: string | undefined,
  t: (key: string) => string,
) => {
  if (audit.user === currentUserEmail) {
    return t('general.you')
  } else if (audit.created_display_name_short?.trim()) {
    return audit.created_display_name_short || t('labels.sharedSource')
  } else if (audit.user) {
    return audit.user
  } else {
    return t('labels.sharedSource')
  }
}
