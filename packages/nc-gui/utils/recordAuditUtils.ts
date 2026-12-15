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

export const matchesRecordAuditFilter = (
  audit: RecordAuditLike,
  filter: RecordAuditFilter,
  isHiddenField?: (title: string) => boolean,
) =>
  (!filter.fields.length || getRecordAuditFields(audit, isHiddenField).some((title) => filter.fields.includes(title))) &&
  (!filter.people.length || filter.people.includes(getRecordAuditActor(audit)))

/**
 * What the filter offers: the fields and people the given changes have, each with how many changes.
 * Fields A to Z, people by change count. `sample` is a change by that person, for their name.
 */
export const getRecordAuditFilterOptions = <T extends RecordAuditLike>(
  audits: T[],
  isHiddenField?: (title: string) => boolean,
) => {
  const fieldCounts = new Map<string, number>()
  const people = new Map<string, { key: string; count: number; sample: T }>()

  for (const audit of audits) {
    for (const title of new Set(getRecordAuditFields(audit, isHiddenField))) {
      fieldCounts.set(title, (fieldCounts.get(title) ?? 0) + 1)
    }

    const key = getRecordAuditActor(audit)
    const person = people.get(key)
    if (person) person.count++
    else people.set(key, { key, count: 1, sample: audit })
  }

  return {
    fields: [...fieldCounts]
      .map(([title, count]) => ({ title, count }))
      .sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase())),
    people: [...people.values()].sort((a, b) => b.count - a.count),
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
