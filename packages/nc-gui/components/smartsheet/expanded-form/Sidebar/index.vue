<script setup lang="ts">
import { useStorage } from '@vueuse/core'

const props = defineProps<{
  showFieldsTab?: boolean
  /** Render the Fields tab content in compact mode. Forwarded straight to
   * MiniColumnsWrapper. */
  compactMode?: boolean
  /** Discussion mode — the feed lives in the MAIN pane: Fields only, bell kept. */
  activityInMainPane?: boolean
}>()

const { $e } = useNuxtApp()

const { t } = useI18n()

const { isSqlView } = useSmartsheetStoreOrThrow()

const expandedFormStore = useExpandedFormStoreOrThrow()

// Audit (revision history) is hidden in public/shared bases — the backend
// blocks the read; offering an empty/forbidden feed makes no sense there.
const { isAuditEnabled } = expandedFormStore

const { isExpandedFormCommentMode, expandedFormCommentFieldId, expandedFormHistoryRequest } = storeToRefs(useConfigStore())

const { isSharedBase } = storeToRefs(useBase())

const FEEDS = [
  { value: 'fields', labelKey: 'objects.fields' },
  { value: 'audits', labelKey: 'labels.revisionHistory' },
  { value: 'activity', labelKey: 'activity.commentThread.commentsAndRevisions' },
] as const

/** Bottom section — picking one IS selecting the comments feed. */
const COMMENT_FILTERS = [
  { value: 'all', labelKey: 'labels.allComments' },
  { value: 'record', labelKey: 'labels.recordComments' },
  { value: 'onAttachments', labelKey: 'labels.commentsOnAttachments' },
  { value: 'withAttachments', labelKey: 'labels.commentsWithAttachments' },
  { value: 'mentions', labelKey: 'activity.commentThread.mentionsMe' },
  { value: 'unread', labelKey: 'activity.commentThread.unread' },
] as const

type SidebarFeed = (typeof FEEDS)[number]['value'] | 'comments'
type CommentFilter = (typeof COMMENT_FILTERS)[number]['value']

const tab = ref<SidebarFeed>(
  props.showFieldsTab && (props.activityInMainPane || !isExpandedFormCommentMode.value || isSqlView.value)
    ? 'fields'
    : 'comments',
)

const isSelectorOpen = ref(false)

const showCommentSearch = ref(false)

/** Own keys, not the interface drawer's — the two surfaces must not overwrite each other. */
const commentFilter = useStorage<CommentFilter>('nc-expanded-form-comment-filter', 'all')

/** Defaults ON — the classic feed passed no filter before, so it always showed resolved. */
const showResolvedComments = useStorage('nc-expanded-form-show-resolved', true)

/** Counts filter picks, so picking the current filter again still ends an Ask AI lift in the feed. */
const filterPickKey = ref(0)

const showCommentFilters = computed(() => !props.activityInMainPane && !isSqlView.value)

const showAudits = computed(() => !props.activityInMainPane && !isSqlView.value && isAuditEnabled.value)

/** Mentions and Unread read the signed-in user; Unread also needs the EE read state. */
const commentFilterOptions = computed(() =>
  COMMENT_FILTERS.filter((option) => {
    if (option.value === 'mentions') return !isSharedBase.value
    if (option.value === 'unread') return isEeUI && !isSharedBase.value
    return true
  }),
)

const feedOptions = computed(() =>
  FEEDS.filter((feed) => {
    if (feed.value === 'fields') return !!props.showFieldsTab
    return showAudits.value && (feed.value !== 'activity' || showCommentFilters.value)
  }),
)

const hasMenu = computed(() => showCommentFilters.value || feedOptions.value.length > 1)

const activeLabel = computed(() => {
  const feed = FEEDS.find((f) => f.value === tab.value)
  if (feed) return t(feed.labelKey)

  // The comments feed reads as its active filter ("All comments" & co).
  return t(COMMENT_FILTERS.find((f) => f.value === commentFilter.value)?.labelKey ?? 'labels.allComments')
})

/** The resolved toggle is meaningless for the attachment filters — those are open-comments-only. */
const offersResolvedToggle = computed(
  () =>
    tab.value === 'activity' || (tab.value === 'comments' && (commentFilter.value === 'all' || commentFilter.value === 'record')),
)

const isCommentFeed = computed(() => tab.value === 'comments' || tab.value === 'activity')

/**
 * As in Airtable: only the sidebar's comments feed, not the mixed "Comments and revisions" feed. Never in the Discussion
 * layout, whose timeline mixes in revisions, not even when its sidebar opens a field's comments.
 */
const showAskAi = computed(() => tab.value === 'comments' && !props.activityInMainPane)

/** The bell follows the comments feed — except in Discussion mode, where the main pane is it. */
const showNotificationBell = computed(() => isEeUI && !isSharedBase.value && (props.activityInMainPane || isCommentFeed.value))

function setFeed(value: SidebarFeed) {
  tab.value = value
  isSelectorOpen.value = false
}

function setCommentFilter(filter: CommentFilter) {
  commentFilter.value = filter
  filterPickKey.value++
  setFeed('comments')
  $e('c:row-expand:comment', { filter })
}

/** A scope toggle, not a feed pick — leaves the active filter alone. */
function toggleShowResolved() {
  showResolvedComments.value = !showResolvedComments.value
  $e('c:row-expand:show-resolved', { on: showResolvedComments.value })
}

// A field's comments were asked for: show a comment feed so the filter is visible.
// Immediate: the field is often set before this sidebar mounts (e.g. a cell thread's expand)
watch(
  expandedFormCommentFieldId,
  (id) => {
    if (id && !isCommentFeed.value) tab.value = 'comments'
  },
  { immediate: true },
)

watch(tab, (newValue) => {
  if (newValue === 'audits') {
    expandedFormStore.loadAudits()
  }
})

watch(
  expandedFormStore.requestedSidebarFeed,
  (feed) => {
    if (!feed) return
    if (feed === 'comments' ? showCommentFilters.value : showAudits.value) setFeed(feed)
    expandedFormStore.requestedSidebarFeed.value = null
  },
  { immediate: true },
)

// Waits for the requested record: the store drops the filter whenever the open record changes.
watch(
  [expandedFormHistoryRequest, expandedFormStore.primaryKey],
  ([request, rowId]) => {
    if (!request || request.rowId !== rowId || !showAudits.value) return
    expandedFormHistoryRequest.value = null
    expandedFormStore.auditFilter.value = { fields: [request.fieldId], people: [], isCellHistory: true }
    // Loaded pages can be another record's, or miss edits made in the grid since
    expandedFormStore.resetAuditPages()
    setFeed('audits')
  },
  { immediate: true },
)

// Options come and go with the host presentor (Fields) and the row's context
// (SQL view, shared base) — never leave the panel on a feed that's gone.
// A stored filter can name an option this context does not offer (e.g. Unread on a shared base).
watch(
  commentFilterOptions,
  (options) => {
    if (!options.some((option) => option.value === commentFilter.value)) commentFilter.value = 'all'
  },
  { immediate: true },
)

watch(
  [feedOptions, showCommentFilters],
  ([options, hasComments]) => {
    if (tab.value === 'comments' ? hasComments : options.some((feed) => feed.value === tab.value)) return
    if (hasComments) return setFeed('comments')
    if (options.length) setFeed(options[0].value)
  },
  { immediate: true },
)
</script>

<template>
  <div
    v-if="feedOptions.length || showCommentFilters"
    class="flex flex-col bg-nc-bg-elevated !h-full w-full rounded-br-2xl overflow-hidden"
  >
    <div class="flex-none flex items-center gap-1 px-2 py-1.5 border-b-1 border-nc-border-gray-light">
      <NcDropdown v-if="hasMenu" v-model:visible="isSelectorOpen" placement="bottomLeft">
        <NcButton type="text" size="small" data-testid="nc-expanded-form-sidebar-feed-selector">
          <div class="flex items-center gap-1.5 min-w-0 text-bodyDefaultSm font-medium text-nc-content-gray">
            <span class="truncate">{{ activeLabel }}</span>
            <GeneralIcon icon="chevronDown" class="flex-none w-3.5 h-3.5 text-nc-content-gray-muted" />
          </div>
        </NcButton>

        <template #overlay>
          <NcMenu variant="small">
            <NcMenuItem
              v-if="showFieldsTab"
              v-e="['c:row-expand:fields']"
              data-testid="nc-expanded-form-sidebar-feed-fields"
              @click="setFeed('fields')"
            >
              <div class="flex items-center gap-2 min-w-52">
                <span class="flex-1">{{ $t('objects.fields') }}</span>
                <GeneralIcon v-if="tab === 'fields'" icon="check" class="flex-none w-4 h-4 text-nc-content-brand" />
              </div>
            </NcMenuItem>

            <NcMenuItem
              v-if="showAudits"
              v-e="['c:row-expand:audit']"
              data-testid="nc-expanded-form-sidebar-feed-audits"
              @click="setFeed('audits')"
            >
              <div class="flex items-center gap-2 min-w-52">
                <span class="flex-1">{{ $t('labels.revisionHistory') }}</span>
                <GeneralIcon v-if="tab === 'audits'" icon="check" class="flex-none w-4 h-4 text-nc-content-brand" />
              </div>
            </NcMenuItem>

            <NcMenuItem
              v-if="feedOptions.some((feed) => feed.value === 'activity')"
              v-e="['c:comment:activity:open']"
              data-testid="nc-expanded-form-sidebar-feed-activity"
              @click="setFeed('activity')"
            >
              <div class="flex items-center gap-2 min-w-52">
                <span class="flex-1">{{ $t('activity.commentThread.commentsAndRevisions') }}</span>
                <GeneralIcon v-if="tab === 'activity'" icon="check" class="flex-none w-4 h-4 text-nc-content-brand" />
              </div>
            </NcMenuItem>

            <template v-if="showCommentFilters">
              <NcDivider v-if="feedOptions.length" class="!my-1" />

              <NcMenuItem
                v-for="option in commentFilterOptions"
                :key="option.value"
                :data-testid="`nc-expanded-form-sidebar-filter-${option.value}`"
                @click="setCommentFilter(option.value)"
              >
                <div class="flex items-center gap-2 min-w-52">
                  <span class="flex-1">{{ $t(option.labelKey) }}</span>
                  <GeneralIcon
                    v-if="tab === 'comments' && commentFilter === option.value"
                    icon="check"
                    class="flex-none w-4 h-4 text-nc-content-brand"
                  />
                </div>
              </NcMenuItem>

              <template v-if="offersResolvedToggle">
                <NcDivider class="!my-1" />

                <NcMenuItem data-testid="nc-expanded-form-sidebar-show-resolved" @click="toggleShowResolved">
                  <div class="flex items-center gap-2 min-w-52">
                    <span class="flex-1">{{ $t('labels.showResolvedComments') }}</span>
                    <GeneralIcon v-if="showResolvedComments" icon="check" class="flex-none w-4 h-4 text-nc-content-brand" />
                  </div>
                </NcMenuItem>
              </template>
            </template>
          </NcMenu>
        </template>
      </NcDropdown>

      <!-- Matches NcButton size="small" (px-1.75 h-8) so the label doesn't shift. -->
      <div v-else class="flex items-center h-8 px-1.75 min-w-0 text-bodyDefaultSm font-medium text-nc-content-gray">
        <span class="truncate">{{ activeLabel }}</span>
      </div>

      <!-- Record bell — per-user comment-notification preference (EE; CE stub
           renders nothing). -->
      <div class="flex-none flex items-center gap-1 ml-auto">
        <SmartsheetExpandedFormCommentSearchToggle v-if="isCommentFeed" v-model="showCommentSearch" />
        <SmartsheetExpandedFormSidebarAuditFilter v-if="tab === 'audits'" />
        <SmartsheetExpandedFormSidebarCommentNotificationBell v-if="showNotificationBell" />
      </div>
    </div>

    <div class="flex-1 min-h-0 overflow-hidden">
      <SmartsheetExpandedFormPresentorsFieldsMiniColumnsWrapper v-if="tab === 'fields'" :compact-mode="compactMode" />
      <SmartsheetExpandedFormSidebarComments
        v-else-if="isCommentFeed"
        v-model:show-search="showCommentSearch"
        :comment-filter="tab === 'activity' ? 'all' : commentFilter"
        :show-resolved="showResolvedComments"
        :show-revisions="tab === 'activity'"
        :filter-pick-key="filterPickKey"
        :ask-ai="showAskAi"
        class="h-full"
      />
      <SmartsheetExpandedFormSidebarAudits v-else-if="tab === 'audits'" class="h-full" />
    </div>
  </div>
</template>
