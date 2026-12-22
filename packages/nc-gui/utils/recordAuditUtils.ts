import { type ColumnType, isAllowedLmtTrackedField, isSmartText } from 'nocodb-sdk'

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

/** Fields whose edits history records: ones a user can change, except Smart Text. */
export const isRecordAuditField = (column?: ColumnType) => !!column && isAllowedLmtTrackedField(column) && !isSmartText(column)

export const RECORD_AUDIT_UPDATE_OP_TYPES = ['DATA_UPDATE', 'DATA_BULK_UPDATE', 'DATA_BULK_ALL_UPDATE', 'DATA_CASCADE_UPDATE']

const RECORD_AUDIT_INSERT_OP_TYPES = ['DATA_INSERT', 'DATA_BULK_INSERT']

const RECORD_AUDIT_LINK_OP_TYPES = ['DATA_LINK', 'DATA_UNLINK']

/** What a record's revision history is narrowed to: any of the fields, by any of the people. Empty restricts nothing. */
export interface RecordAuditFilter {
  /** Field keys, see `getRecordAuditFieldTitles`. */
  fields: string[]
  /** Actor keys, see `getRecordAuditActor`. */
  people: string[]
  /** Set by View cell history; dropped once the user changes the filter. */
  isCellHistory?: boolean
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

/**
 * The fields a change touched, as key -> title at the time: an update's changed fields, a created record's
 * first values, or the link field of a link / unlink. The key is the field id, so a renamed field stays one
 * field; a row without ids falls back to the title.
 */
export const getRecordAuditFieldTitles = (
  audit: RecordAuditLike,
  isHiddenField?: (title: string) => boolean,
): Map<string, string> => {
  const details = parseRecordAuditDetails(audit.details)

  if (RECORD_AUDIT_LINK_OP_TYPES.includes(audit.op_type ?? '')) {
    const { link_field_id: id, link_field_title: title } = details
    return new Map(typeof title === 'string' && title ? [[id || title, title]] : [])
  }

  if (![...RECORD_AUDIT_UPDATE_OP_TYPES, ...RECORD_AUDIT_INSERT_OP_TYPES].includes(audit.op_type ?? '')) return new Map()

  return new Map(
    getRecordAuditDataTitles(details)
      .filter((title) => !isHiddenField?.(title))
      .map((title) => [details.column_meta?.[title]?.id ?? title, title]),
  )
}

/** Stands in for a change with neither an email nor a user id. */
export const RECORD_AUDIT_NO_ACTOR = 'no-actor'

/**
 * Who made a change: the user id, so a member who changed their email stays one person. A row from before
 * `fk_user_id` existed has only an email: `idByEmail` maps it to the id other rows pair it with.
 */
export const getRecordAuditActor = (audit: RecordAuditLike, idByEmail?: Map<string, string>) =>
  audit.fk_user_id || (audit.user && idByEmail?.get(audit.user)) || audit.user || RECORD_AUDIT_NO_ACTOR

/** An update that touched only hidden fields (sync bookkeeping on a synced table): noise, not a real change. */
export const isRecordAuditHiddenUpdate = (audit: RecordAuditLike, isHiddenField: (title: string) => boolean) => {
  if (!RECORD_AUDIT_UPDATE_OP_TYPES.includes(audit.op_type ?? '')) return false

  const titles = getRecordAuditDataTitles(audit.details)

  return titles.length > 0 && titles.every(isHiddenField)
}

/** A change with its fields and actor read once, so filtering and counting never re-parse its details. */
export interface RecordAuditEntry<T extends RecordAuditLike = RecordAuditLike> {
  audit: T
  fields: Map<string, string>
  actor: string
}

export const toRecordAuditEntries = <T extends RecordAuditLike>(
  audits: T[],
  isHiddenField?: (title: string) => boolean,
): RecordAuditEntry<T>[] => {
  const idByEmail = new Map<string, string>()
  for (const audit of audits) {
    if (audit.user && audit.fk_user_id) idByEmail.set(audit.user, audit.fk_user_id)
  }

  return audits.map((audit) => ({
    audit,
    fields: getRecordAuditFieldTitles(audit, isHiddenField),
    actor: getRecordAuditActor(audit, idByEmail),
  }))
}

/** Picks still keyed by an email that now belongs to a user id, re-keyed to that id. */
export const rekeyRecordAuditPeople = (people: string[], entries: RecordAuditEntry[]) => {
  const actorByEmail = new Map<string, string>()
  for (const entry of entries) {
    if (entry.audit.user) actorByEmail.set(entry.audit.user, entry.actor)
  }

  return [...new Set(people.map((key) => actorByEmail.get(key) ?? key))]
}

/** Field ids with their current titles: rows from before ids were recorded name a field by its title. */
export const withRecordAuditFieldTitles = (fields: string[], columns: ColumnType[] = []) => [
  ...new Set(fields.flatMap((key) => [key, columns.find((column) => column.id === key)?.title ?? key])),
]

export const matchesRecordAuditFilter = (entry: RecordAuditEntry, filter: RecordAuditFilter) =>
  (!filter.fields.length || filter.fields.some((key) => entry.fields.has(key))) &&
  (!filter.people.length || filter.people.includes(entry.actor))

/**
 * The fields and people the changes have: fields as key -> latest title, people with the most changes first.
 * `sample` is that person's latest change, for their current name and email.
 */
export const getRecordAuditFilterOptions = <T extends RecordAuditLike>(entries: RecordAuditEntry<T>[]) => {
  const fields = new Map<string, string>()
  const people = new Map<string, { key: string; changes: number; sample: T }>()

  for (const entry of entries) {
    for (const [key, title] of entry.fields) fields.set(key, title)

    const person = people.get(entry.actor)
    if (person) {
      person.changes++
      person.sample = entry.audit
    } else {
      people.set(entry.actor, { key: entry.actor, changes: 1, sample: entry.audit })
    }
  }

  return {
    fields,
    people: [...people.values()].sort((a, b) => b.changes - a.changes),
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
