<script setup lang="ts">
import { type AuditType, PlanLimitTypes } from 'nocodb-sdk'
import dayjs from 'dayjs'
import { RECORD_AUDIT_UPDATE_OP_TYPES, getRecordAuditActorLabel, getRecordAuditFieldTitles } from '~/utils/recordAuditUtils'
import type { IconMapKey } from '#imports'

type TimelineEventKind = 'created' | 'trashed' | 'restored' | 'clicked'

type TimelineItem =
  | { type: 'day'; key: string; label: string }
  | { type: 'event'; key: string; audit: AuditType; kind: TimelineEventKind }
  | { type: 'group'; key: string; audits: AuditType[] }

const { user } = useGlobal()

const { agents } = storeToRefs(useAgentStore())

const { t } = useI18n()

const { primaryKey, consolidatedAudits, isAuditLoading, loadMoreAudits, resetAuditPages, hasMoreAudits, auditFilter } =
  useExpandedFormStoreOrThrow()

const { isSyncedTable, visibleAudits, filteredAudits, isFiltered, fieldOptions, matchFields, clearFilter } =
  useRecordAuditFilter()

const { getPlanLimit } = useWorkspace()

const { handleUpgradePlan, isPaymentEnabled, isHigherActivePlan } = useEeConfig()

function showAuditUpgradeModal() {
  handleUpgradePlan({
    limitOrFeature: PlanLimitTypes.LIMIT_RECORD_AUDIT_RETENTION,
    triggerSource: 'record-audit',
  })
}

const auditRetentionLimit = computed(() => {
  const retention = getPlanLimit(PlanLimitTypes.LIMIT_RECORD_AUDIT_RETENTION)

  if (retention === 14) {
    return t('labels.audit.retention.twoWeeks')
  } else if (retention === 60) {
    return t('labels.audit.retention.twoMonths')
  } else if (retention === 180) {
    return t('labels.audit.retention.sixMonths')
  } else if (retention === 365) {
    return t('labels.audit.retention.oneYear')
  }

  return null
})

// View cell history names its field; a filter the user set does not.
const noMatchTitle = computed(() => {
  const { fields, isCellHistory } = auditFilter.value
  if (!isCellHistory) return t('labels.audit.noChangesMatch')

  return t(hasMoreAudits.value ? 'labels.audit.noRecentChangesToField' : 'labels.audit.noChangesToField', {
    field: fieldOptions.value.find(({ value }) => value === fields[0])?.label,
  })
})

const auditsWrapperEl = ref<HTMLElement | null>(null)

watch(primaryKey, () => {
  resetAuditPages()
})

// The comments feed and Discussion list the same changes, with no filter to clear.
onBeforeUnmount(() => {
  if (isFiltered.value) auditFilter.value = { fields: [], people: [] }
})

function scrollToLastAudit() {
  auditsWrapperEl.value?.scrollBy({
    top: 50000,
    behavior: 'instant',
  })
}

const createdByAudit = (
  audit: AuditType & {
    created_display_name_short?: string
  },
) => getRecordAuditActorLabel(audit, user.value?.email, t)

const shouldSkipAuditsScroll = ref(false)

function initLoadMoreAudits() {
  shouldSkipAuditsScroll.value = true
  loadMoreAudits()

  // Restore focus to the modal container to ensure escape key handling works
  nextTick(() => {
    document.querySelector('.nc-drawer-expanded-form.active > div[tabindex="0"]')?.focus?.()
  })
}

watch(
  consolidatedAudits,
  () => {
    // Loading earlier pages keeps the reader's place; the next change scrolls again.
    if (shouldSkipAuditsScroll.value) {
      shouldSkipAuditsScroll.value = false
      return
    }
    nextTick(() => {
      setTimeout(() => {
        scrollToLastAudit()
      }, 500)
    })
  },
  {
    immediate: true,
  },
)

// A narrower or wider list starts at the newest change again; watches the picks, not loads that re-key them.
watch(auditFilter, () => nextTick(scrollToLastAudit))

function safeJsonParse(json: string) {
  try {
    return JSON.parse(json)
  } catch (e) {
    return {}
  }
}

const EVENT_OP_TYPES: Record<string, TimelineEventKind> = {
  DATA_INSERT: 'created',
  DATA_BULK_INSERT: 'created',
  DATA_SOFT_DELETE: 'trashed',
  DATA_BULK_SOFT_DELETE: 'trashed',
  DATA_RESTORE: 'restored',
  DATA_BULK_RESTORE: 'restored',
  DATA_BUTTON_INVOKE: 'clicked',
}

const EVENT_ICONS: Record<TimelineEventKind, IconMapKey> = {
  created: 'ncPlus',
  trashed: 'ncTrash',
  restored: 'ncRotateCcw',
  clicked: 'cellButton',
}

// One person's edits within this many minutes of the group's first edit share a header.
const GROUP_GAP_MINUTES = 10

function isV0Audit(audit: AuditType) {
  if (audit.version === 0) {
    return true
  }

  if (['LINK_RECORD', 'UNLINK_RECORD'].includes(audit?.op_sub_type || '') && audit.details?.startsWith('<span')) {
    return true
  }

  return false
}

function dayLabel(at: dayjs.Dayjs) {
  const today = dayjs()
  if (at.isSame(today, 'day')) return t('labels.today')
  if (at.isSame(today.subtract(1, 'day'), 'day')) return t('labels.chatYesterday')
  return at.format(at.isSame(today, 'year') ? 'D MMM' : 'D MMM YYYY')
}

function timeLabel(audit: AuditType) {
  return timeAgo(audit.created_at!)
}

const timeline = computed(() => {
  const items: TimelineItem[] = []
  let lastDay = ''
  let group: Extract<TimelineItem, { type: 'group' }> | undefined

  for (const audit of filteredAudits.value) {
    const at = parseStoredTime(audit.created_at)
    const day = at.format('YYYY-MM-DD')
    if (day !== lastDay) {
      items.push({ type: 'day', key: `day-${day}`, label: dayLabel(at) })
      lastDay = day
      group = undefined
    }

    const kind = EVENT_OP_TYPES[audit.op_type as string]
    if (kind && !isV0Audit(audit)) {
      items.push({ type: 'event', key: audit.id!, audit, kind })
      group = undefined
      continue
    }

    // Measured from the first edit, so the header's time stays within GROUP_GAP_MINUTES of every edit under it.
    const first = group?.audits[0]
    if (
      group &&
      first &&
      first.user === audit.user &&
      // The header names the agent or automation too, so their edits group apart from direct ones.
      auditOriginKey(first) === auditOriginKey(audit) &&
      at.diff(parseStoredTime(first.created_at), 'minute') <= GROUP_GAP_MINUTES
    ) {
      group.audits.push(audit)
    } else {
      group = { type: 'group', key: audit.id!, audits: [audit] }
      items.push(group)
    }
  }

  return items
})

const expandedInserts = ref<Record<string, boolean>>({})

// The fields AuditMiniItem lists for the insert.
function initialValueCount(audit: AuditType) {
  const keys = [...getRecordAuditFieldTitles(audit, isSyncedTable.value ? isSyncSystemColumnTitle : undefined).keys()]
  return isFiltered.value && auditFilter.value.fields.length
    ? keys.filter((key) => matchFields.value.includes(key)).length
    : keys.length
}

// Filtered to a field, its first value is what was asked for.
function isInsertExpanded(id: string) {
  return expandedInserts.value[id] ?? auditFilter.value.fields.length > 0
}

function eventText(kind: TimelineEventKind, audit: AuditType) {
  if (kind === 'created') return t('labels.audit.createdThisRecord')
  if (kind === 'trashed') return t('labels.audit.trashedThisRecord')
  if (kind === 'clicked') {
    const click = auditButtonInvoke(audit)
    return t(click?.error ? 'labels.audit.clickedButtonFailed' : 'labels.audit.clickedButton', {
      button: click?.button_title ?? '',
    })
  }
  return t('labels.audit.restoredThisRecord')
}

function linkChanges(audit: AuditType) {
  const details = safeJsonParse(audit.details as string)
  return {
    title: details.link_field_title,
    added: details.consolidated_ref_display_values_links ?? [],
    removed: details.consolidated_ref_display_values_unlinks ?? [],
  }
}
</script>

<template>
  <div class="h-full">
    <div v-if="isAuditLoading && !filteredAudits.length" class="flex flex-col items-center justify-center w-full h-full">
      <GeneralLoader size="xlarge" />
    </div>

    <div v-else ref="auditsWrapperEl" class="flex flex-col h-full nc-scrollbar-thin pb-1">
      <template v-if="!visibleAudits.length && !isFiltered">
        <div class="flex flex-col text-center justify-center h-full">
          <div class="text-center text-3xl text-nc-content-gray-subtle2">
            <MdiHistory />
          </div>
          <div class="font-bold text-center my-1 text-nc-content-gray-subtle2">{{ $t('msg.info.seeChangesToRecord') }}</div>
          <i18n-t
            v-if="auditRetentionLimit"
            keypath="msg.info.planRevisionHistory"
            tag="div"
            scope="global"
            class="text-center text-nc-content-gray-subtle2"
          >
            <template #limit>
              <span class="font-bold">{{ auditRetentionLimit }}</span>
            </template>
          </i18n-t>
        </div>
      </template>
      <template v-else>
        <div class="mt-auto" />
        <div v-if="auditRetentionLimit && !isHigherActivePlan" class="flex flex-col items-center gap-2 my-2 mx-3">
          <i18n-t
            keypath="msg.info.revisionHistoryUpgrade"
            tag="div"
            scope="global"
            class="text-center text-nc-content-gray-subtle2 text-xs"
          >
            <template #limit>
              <span class="font-bold">{{ auditRetentionLimit }}</span>
            </template>
          </i18n-t>
          <NcButton
            v-if="isPaymentEnabled"
            v-e="['c:audit:retention:upgrade']"
            type="secondary"
            size="xs"
            @click="showAuditUpgradeModal"
          >
            <div class="flex items-center gap-1">
              <GeneralIcon icon="ncArrowUpCircle" class="h-3 w-3" />
              {{ $t('general.upgrade') }}
            </div>
          </NcButton>
        </div>
        <i18n-t
          v-if="hasMoreAudits && filteredAudits.length"
          keypath="labels.audit.showingRecentChanges"
          tag="div"
          scope="global"
          class="p-3 text-center text-xs text-nc-content-gray-subtle2"
        >
          <template #link>
            <button
              type="button"
              class="font-medium text-nc-content-brand hover:underline disabled:opacity-50"
              :disabled="isAuditLoading"
              data-testid="nc-audit-load-earlier"
              @click="initLoadMoreAudits"
            >
              {{ $t('general.loadEarlier') }}
            </button>
          </template>
        </i18n-t>

        <div
          v-if="!filteredAudits.length"
          class="flex-1 flex flex-col items-center justify-center px-6 py-10 text-center"
          data-testid="nc-audit-filter-no-match"
        >
          <GeneralIcon icon="filter" class="w-10 h-10 text-nc-content-gray-muted opacity-40" />
          <div class="mt-4 max-w-full break-words font-medium text-nc-content-gray-muted">
            {{ noMatchTitle }}
          </div>
          <i18n-t
            v-if="hasMoreAudits"
            keypath="labels.audit.mayHaveOlderChanges"
            tag="div"
            scope="global"
            class="mt-2 text-xs text-balance text-nc-content-gray-subtle2"
          >
            <template #link>
              <button
                type="button"
                class="font-medium text-nc-content-brand hover:underline disabled:opacity-50"
                :disabled="isAuditLoading"
                data-testid="nc-audit-load-earlier"
                @click="initLoadMoreAudits"
              >
                {{ $t('general.loadEarlier') }}
              </button>
            </template>
          </i18n-t>
          <div v-else-if="!auditFilter.isCellHistory" class="mt-2 text-xs text-balance text-nc-content-gray-subtle2">
            {{ $t('labels.audit.noChangesMatchAll') }}
          </div>
          <NcButton type="secondary" size="small" class="mt-4" data-testid="nc-audit-filter-show-all" @click="clearFilter">
            {{ $t('labels.audit.showAllChanges') }}
          </NcButton>
        </div>

        <div v-else class="flex flex-col gap-3 px-3 py-2">
          <template v-for="item of timeline" :key="item.key">
            <!-- Day separator -->
            <div
              v-if="item.type === 'day'"
              class="nc-audit-day flex items-center gap-2.5 text-xs font-medium text-nc-content-gray-subtle"
            >
              {{ item.label }}
            </div>

            <!-- Created / trashed / restored -->
            <div v-else-if="item.type === 'event'" :class="`${item.audit.id}`" class="nc-audit-item nc-audit-event">
              <div class="flex items-start gap-2 min-h-6 text-small1 text-nc-content-gray-subtle">
                <span
                  class="flex-none w-6 h-6 rounded-full border-1 border-nc-border-gray-medium bg-nc-bg-gray-light flex items-center justify-center"
                >
                  <GeneralIcon :icon="EVENT_ICONS[item.kind]" class="w-3 h-3 text-nc-content-gray-subtle" />
                </span>
                <span class="min-w-0 break-words leading-6">
                  <span class="font-medium text-nc-content-gray">{{ createdByAudit(item.audit) }}</span>
                  {{ ' ' }}
                  <template v-if="auditAgent(item.audit, agents)">
                    <span class="font-normal text-nc-content-gray-muted">
                      {{
                        auditAgent(item.audit, agents)?.title
                          ? $t('labels.agentPersonal.viaAgent', { agent: auditAgent(item.audit, agents)?.title })
                          : $t('labels.agentPersonal.viaAnAgent')
                      }}
                    </span>
                    {{ ' ' }}
                  </template>
                  <GeneralAuditWorkflowVia :audit="item.audit" class="font-normal text-nc-content-gray-muted" />
                  {{ eventText(item.kind, item.audit) }}
                  <span class="text-nc-content-gray-muted" aria-hidden="true">·</span>
                  <NcTooltip class="inline text-xs text-nc-content-gray-muted">
                    <template #title>{{ parseStringDateTime(item.audit.created_at) }}</template>
                    {{ timeLabel(item.audit) }}
                  </NcTooltip>
                </span>
              </div>
              <template v-if="item.kind === 'created' && initialValueCount(item.audit)">
                <button
                  v-e="['c:audit:initial-values:toggle']"
                  type="button"
                  class="nc-audit-link-btn ml-8 mt-1 text-xs font-medium text-nc-content-brand hover:text-nc-content-brand-disabled"
                  @click="expandedInserts[item.key] = !isInsertExpanded(item.key)"
                >
                  {{
                    isInsertExpanded(item.key)
                      ? $t('labels.audit.hideInitialValues')
                      : $t(
                          'labels.audit.showInitialValues',
                          { count: initialValueCount(item.audit) },
                          initialValueCount(item.audit),
                        )
                  }}
                </button>
                <div v-if="isInsertExpanded(item.key)" class="nc-audit-card ml-8 mt-1.5 flex flex-col gap-3">
                  <SmartsheetExpandedFormSidebarAuditMiniItem :audit="item.audit" :fields="matchFields" />
                </div>
              </template>
            </div>

            <!-- One person's run of edits -->
            <div v-else class="nc-audit-item flex flex-col gap-1.5">
              <div class="flex items-start gap-2 min-h-6 min-w-0">
                <GeneralUserIcon
                  :user="{
                    email: item.audits[0]?.created_by_email || item.audits[0]?.user,
                    display_name: item.audits[0]?.created_display_name,
                    meta: item.audits[0]?.created_by_meta,
                  }"
                  size="medium"
                />
                <div class="min-w-0 break-words leading-6 text-nc-content-gray font-medium text-small1">
                  {{ createdByAudit(item.audits[0]!) }}
                  <template v-if="auditAgent(item.audits[0]!, agents)">
                    <span class="font-normal text-nc-content-gray-muted">
                      {{
                        auditAgent(item.audits[0]!, agents)?.title
                          ? $t('labels.agentPersonal.viaAgent', { agent: auditAgent(item.audits[0]!, agents)?.title })
                          : $t('labels.agentPersonal.viaAnAgent')
                      }}
                    </span>
                    {{ ' ' }}
                  </template>
                  <GeneralAuditWorkflowVia :audit="item.audits[0]!" class="font-normal text-nc-content-gray-muted" />
                </div>
                <NcTooltip class="flex-none leading-6 text-xs text-nc-content-gray-muted">
                  <template #title>{{ parseStringDateTime(item.audits[0]!.created_at) }}</template>
                  {{ timeLabel(item.audits[0]!) }}
                </NcTooltip>
              </div>

              <div class="nc-audit-card ml-8 flex flex-col gap-3">
                <template v-for="audit of item.audits" :key="audit.id">
                  <div v-if="isV0Audit(audit)" :class="`${audit.id}`">
                    <div v-if="audit.details" v-dompurify-html="audit.details" @click="handleDompurifyLinkClick"></div>
                    <div v-else>{{ audit.description }}</div>
                  </div>

                  <div
                    v-else-if="['DATA_LINK', 'DATA_UNLINK'].includes(audit?.op_type)"
                    :class="`${audit.id}`"
                    class="nc-audit-change"
                  >
                    <div
                      class="!text-nc-content-gray-subtle2 uppercase !text-[11px] tracking-wide font-normal nc-audit-mini-item-header truncate"
                    >
                      {{ linkChanges(audit).title }}
                    </div>
                    <div class="mt-1 flex flex-wrap items-center gap-1.5 text-small1">
                      <span v-for="entry of linkChanges(audit).added" :key="`a-${entry.refRowId}`" class="nc-audit-record">
                        <span class="nc-audit-pm nc-audit-pm-plus">+</span>{{ entry.value }}
                      </span>
                      <span
                        v-for="entry of linkChanges(audit).removed"
                        :key="`r-${entry.refRowId}`"
                        class="nc-audit-record nc-audit-record-gone"
                      >
                        <span class="nc-audit-pm nc-audit-pm-minus">−</span><span class="line-through">{{ entry.value }}</span>
                      </span>
                    </div>
                  </div>

                  <template v-else-if="RECORD_AUDIT_UPDATE_OP_TYPES.includes(audit?.op_type)">
                    <div v-if="audit?.op_type === 'DATA_CASCADE_UPDATE'" class="text-xs text-nc-content-gray-muted -mb-2">
                      {{ $t('labels.dateDependency.cascadeUpdateDescription') }}
                    </div>
                    <SmartsheetExpandedFormSidebarAuditMiniItem :audit="audit" :fields="matchFields" />
                  </template>
                </template>
              </div>
            </div>
          </template>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped lang="scss">
:deep(.red.lighten-4) {
  @apply bg-nc-bg-red-dark rounded-md line-through;
}

:deep(.green.lighten-4) {
  @apply bg-nc-bg-green-dark rounded-md !mr-3;
}

.nc-audit-day {
  &::before,
  &::after {
    content: '';
    @apply flex-1 h-px bg-nc-border-gray-light;
  }
}

.nc-audit-card {
  @apply rounded-lg border-1 border-nc-border-gray-light bg-nc-bg-gray-extralight py-2.5 px-3 min-w-0;
}

.nc-audit-link-btn {
  background: transparent;
  border: 0;
  padding: 0;
  cursor: pointer;
}

.nc-audit-record {
  @apply inline-flex items-center gap-1 px-1.5 rounded-md border-1 border-nc-border-gray-medium bg-nc-bg-default text-nc-content-gray leading-5;
}
.nc-audit-record-gone {
  opacity: 0.55;
}

.nc-audit-pm {
  @apply flex-none text-xs font-bold;
}
.nc-audit-pm-plus {
  @apply text-nc-content-green-dark;
}
.nc-audit-pm-minus {
  @apply text-nc-content-red-dark;
}
</style>
