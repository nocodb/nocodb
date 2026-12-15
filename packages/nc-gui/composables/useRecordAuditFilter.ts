import type { ColumnType, TableType } from 'nocodb-sdk'
import {
  getRecordAuditActorLabel,
  getRecordAuditFilterOptions,
  isRecordAuditHiddenUpdate,
  matchesRecordAuditFilter,
  toRecordAuditEntry,
} from '~/utils/recordAuditUtils'

/**
 * Narrows a record's revision history to the fields and people picked. The pick lives in the
 * expanded form store so the sidebar header's button and the history list share it; the filter
 * runs over the changes loaded so far, as the audit API has no field or user parameter.
 */
export function useRecordAuditFilter() {
  const { $e } = useNuxtApp()

  const { t } = useI18n()

  const { user } = useGlobal()

  const { consolidatedAudits, auditFilter, meta } = useExpandedFormStoreOrThrow()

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

  const isFiltered = computed(() => auditFilter.value.fields.length + auditFilter.value.people.length > 0)

  // Parsed once per load, not on every pick.
  const entries = computed(() => visibleAudits.value.map((audit) => toRecordAuditEntry(audit, isHiddenField.value)))

  const filteredAudits = computed(() =>
    isFiltered.value
      ? entries.value.filter((entry) => matchesRecordAuditFilter(entry, auditFilter.value)).map((entry) => entry.audit)
      : visibleAudits.value,
  )

  const options = computed(() => getRecordAuditFilterOptions(entries.value, auditFilter.value))

  const columnsByTitle = computed(
    () => new Map((meta.value?.columns ?? []).map((column: ColumnType) => [column.title, column] as const)),
  )

  const fieldOptions = computed(() =>
    options.value.fields.map(({ title, count }) => ({
      value: title,
      label: title,
      count,
      column: columnsByTitle.value.get(title),
    })),
  )

  const personOptions = computed(() =>
    options.value.people.map(({ key, count, sample }) => ({
      value: key,
      label: getRecordAuditActorLabel(sample, user.value?.email, t),
      count,
      user: {
        email: sample.created_by_email || sample.user,
        display_name: sample.created_display_name,
        meta: sample.created_by_meta,
      },
    })),
  )

  // Offered only when there is something to choose between.
  const canFilter = computed(() => fieldOptions.value.length > 1 || personOptions.value.length > 1 || isFiltered.value)

  function setFilter(next: Partial<typeof auditFilter.value>) {
    auditFilter.value = { ...auditFilter.value, ...next }

    $e('c:record-expand:audit:filter', { fields: auditFilter.value.fields.length, people: auditFilter.value.people.length })
  }

  function clearFilter() {
    setFilter({ fields: [], people: [] })
  }

  return {
    auditFilter,
    isSyncedTable,
    visibleAudits,
    filteredAudits,
    isFiltered,
    fieldOptions,
    personOptions,
    canFilter,
    setFilter,
    clearFilter,
  }
}
