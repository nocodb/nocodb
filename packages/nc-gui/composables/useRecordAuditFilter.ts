import type { ColumnType, TableType } from 'nocodb-sdk'
import {
  type RecordAuditFilter,
  getRecordAuditActorLabel,
  getRecordAuditFilterOptions,
  isRecordAuditField,
  isRecordAuditHiddenUpdate,
  matchesRecordAuditFilter,
  rekeyRecordAuditPeople,
  toRecordAuditEntries,
  withRecordAuditFieldTitles,
} from '~/utils/recordAuditUtils'

/**
 * Narrows a record's revision history to the fields and people picked. The pick lives in the
 * expanded form store so the sidebar header's button and the history list share it. The server filters
 * what it loads; this drops what it can't rule out (an update-all names unchanged fields too), and does
 * all the filtering on interface pages.
 */
export function useRecordAuditFilter() {
  const { $e } = useNuxtApp()

  const { t } = useI18n()

  const { user } = useGlobal()

  const { consolidatedAudits, auditFilter: pickedFilter, auditPeople, auditFields, meta } = useExpandedFormStoreOrThrow()

  // An interface page can leave fields out, so there only fields seen in the history are named.
  const isInterface = !!inject(InterfaceRecordSidebarInj, undefined)

  const isSyncedTable = computed(() => !!(meta.value as TableType | undefined)?.synced)

  // On synced tables the sync bookkeeping fields are noise, so they are neither listed nor matched.
  const isHiddenField = computed(() => (isSyncedTable.value ? isSyncSystemColumnTitle : undefined))

  // On synced tables, an update that touched ONLY sync bookkeeping fields (RemoteSyncedAt, SyncRunId, …)
  // is pure sync noise — drop the whole entry so the revision history only surfaces real data changes.
  // Mixed entries still render; AuditMiniItem hides their sync-system rows individually.
  const visibleAudits = computed(() =>
    isSyncedTable.value
      ? consolidatedAudits.value.filter((audit) => !isRecordAuditHiddenUpdate(audit, isSyncSystemColumnTitle))
      : consolidatedAudits.value,
  )

  const isFiltered = computed(() => pickedFilter.value.fields.length + pickedFilter.value.people.length > 0)

  // Parsed once per load, not on every pick. People go first, so an email in a change finds its user id.
  const allEntries = computed(() => toRecordAuditEntries([...auditPeople.value, ...visibleAudits.value], isHiddenField.value))

  const entries = computed(() => allEntries.value.slice(auditPeople.value.length))

  // The picks as stored, with a person picked by email re-keyed once a loaded change pairs that email with a user id.
  const auditFilter = computed<RecordAuditFilter>(() => ({
    fields: pickedFilter.value.fields,
    people: rekeyRecordAuditPeople(pickedFilter.value.people, allEntries.value),
  }))

  // The picked fields as rows key them: by id, or by title on rows from before ids were recorded.
  const matchFields = computed(() => withRecordAuditFieldTitles(auditFilter.value.fields, meta.value?.columns as ColumnType[]))

  const filteredAudits = computed(() =>
    isFiltered.value
      ? entries.value
          .filter((entry) => matchesRecordAuditFilter(entry, { ...auditFilter.value, fields: matchFields.value }))
          .map((entry) => entry.audit)
      : visibleAudits.value,
  )

  const options = computed(() => getRecordAuditFilterOptions(entries.value))

  // Every field history records, whether or not it has changed; plus ones seen in the history since deleted.
  const fieldOptions = computed(() => {
    const columns = new Map(((meta.value?.columns ?? []) as ColumnType[]).map((column) => [column.id!, column]))
    const seen = new Map([...auditFields.value, ...options.value.fields])
    // A row from before field ids keys a field by title; the live field's own option already matches it.
    const titles = new Set([...columns.values()].map((column) => column.title))
    const keys = new Set(
      [...seen.keys()].filter((key) => !isHiddenField.value?.(seen.get(key)!) && (columns.has(key) || !titles.has(key))),
    )

    if (!isInterface) {
      for (const [id, column] of columns) {
        if (column.title && isRecordAuditField(column) && !isHiddenField.value?.(column.title)) keys.add(id)
      }
    }

    return [...keys]
      .map((key) => ({
        value: key,
        label: columns.get(key)?.title ?? seen.get(key) ?? key,
        column: columns.get(key),
      }))
      .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()))
  })

  // Keeps the server's order, so picking a person doesn't move the list.
  const people = computed(() => {
    const loaded = options.value.people
    const everyone = getRecordAuditFilterOptions(allEntries.value.slice(0, auditPeople.value.length)).people
    const known = new Set(everyone.map(({ key }) => key))

    return [...everyone, ...loaded.filter(({ key }) => !known.has(key))]
  })

  const personOptions = computed(() =>
    people.value.map(({ key, sample }) => ({
      value: key,
      label: getRecordAuditActorLabel(sample, user.value?.email, t),
      user: {
        email: sample.created_by_email || sample.user,
        display_name: sample.created_display_name,
        meta: sample.created_by_meta,
      },
    })),
  )

  function setFilter(next: Partial<RecordAuditFilter>) {
    pickedFilter.value = { ...auditFilter.value, ...next }

    $e('c:record-expand:audit:filter', { fields: pickedFilter.value.fields.length, people: pickedFilter.value.people.length })
  }

  function clearFilter() {
    setFilter({ fields: [], people: [] })
  }

  return {
    auditFilter,
    isSyncedTable,
    visibleAudits,
    filteredAudits,
    matchFields,
    isFiltered,
    fieldOptions,
    personOptions,
    setFilter,
    clearFilter,
  }
}
