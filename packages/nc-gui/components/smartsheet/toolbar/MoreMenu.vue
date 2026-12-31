<script setup lang="ts">
import type { IconMapKey } from '~/utils/iconUtils'

const props = defineProps<{
  /** The toolbar is too narrow: its controls move into the menu. */
  compact: boolean
}>()

const { compact } = toRefs(props)

const { t } = useI18n()

const isOpen = ref(false)

const controlsRef = ref<HTMLElement>()

/** `note` marks a control that can't be used here, and says why. */
const CONTROLS: { key: string; selector: string; icon: IconMapKey; label: () => string; note?: () => string }[] = [
  { key: 'fields', selector: '.nc-fields-menu-btn', icon: 'fields', label: () => t('objects.fields') },
  { key: 'filter', selector: '.nc-filter-menu-btn', icon: 'filter', label: () => t('activity.filter') },
  { key: 'group', selector: '.nc-group-by-menu-btn', icon: 'group', label: () => t('activity.group') },
  { key: 'sort', selector: '.nc-sort-menu-btn', icon: 'sort', label: () => t('activity.sort') },
  { key: 'colour', selector: '.nc-coloring-menu-btn', icon: 'ncPaintRoller', label: () => t('general.colour') },
  { key: 'height', selector: '.nc-calendar-record-height-btn', icon: 'rowHeight', label: () => t('objects.rowHeight') },
  { key: 'theme', selector: '.nc-calendar-event-theme-btn', icon: 'palette', label: () => t('activity.eventTheme') },
  {
    key: 'summarize',
    selector: '[data-testid="nc-timeline-summarize-btn"]',
    icon: 'function',
    label: () => t('labels.summarize'),
  },
  {
    key: 'summarize-unsupported',
    selector: '[data-testid="nc-timeline-summarize-btn-unsupported"]',
    icon: 'function',
    label: () => t('labels.summarize'),
    note: () => t('tooltip.summarizeOnlyPg'),
  },
  {
    key: 'calendar-settings',
    selector: '[data-testid="nc-calendar-range-btn"]',
    icon: 'calendar',
    label: () => t('activity.settings'),
  },
  {
    key: 'timeline-settings',
    selector: '[data-testid="nc-timeline-range-btn"]',
    icon: 'timeline',
    label: () => t('activity.settings'),
  },
  {
    key: 'calendar-sidebar',
    selector: '[data-testid="nc-calendar-side-bar-btn"]',
    icon: 'sidebar',
    label: () => t('activity.toggleSidebar'),
  },
  {
    key: 'timeline-sidebar',
    selector: '[data-testid="nc-timeline-records-panel-btn"]',
    icon: 'sidebar',
    label: () => t('activity.toggleSidebar'),
  },
  { key: 'gantt-settings', selector: '[data-testid="nc-gantt-configure"]', icon: 'gantt', label: () => t('general.configure') },
  { key: 'tools', selector: '.nc-table-tools-btn', icon: 'ncSliders', label: () => t('general.tools') },
]

const items = ref<{ key: string; selector: string; icon: IconMapKey; label: string; note?: string; count: string }[]>([])

function findControl(selector: string) {
  return controlsRef.value?.querySelector<HTMLElement>(selector)
}

// The rendered controls already carry every role and plan check, so the menu lists what is there.
function readItems() {
  items.value = CONTROLS.flatMap(({ key, selector, icon, label, note }) => {
    const control = findControl(selector)
    if (!control) return []

    return [
      {
        key,
        selector,
        icon,
        label: label(),
        note: note?.(),
        count: control.querySelector('.nc-toolbar-btn-chip')?.textContent?.trim() ?? '',
      },
    ]
  })
}

// Deferred so this menu closes before the control opens its own.
function openControl(selector: string) {
  isOpen.value = false
  setTimeout(() => findControl(selector)?.click(), 50)
}

// Controls come and go with the role, the view's lock and its plan; an empty menu has no button.
useMutationObserver(controlsRef, readItems, { childList: true, subtree: true, characterData: true })

onMounted(readItems)
</script>

<template>
  <div :class="compact ? 'relative flex-none flex items-center' : 'contents'">
    <NcDropdown
      v-if="compact && items.length"
      v-model:visible="isOpen"
      :trigger="['click']"
      overlay-class-name="nc-dropdown-toolbar-more"
    >
      <NcTooltip :title="$t('general.more')" hide-on-click>
        <NcButton
          class="nc-toolbar-btn !border-0 !h-7 !px-1.5 !min-w-7"
          size="small"
          type="secondary"
          :aria-label="$t('general.more')"
          data-testid="nc-toolbar-more-btn"
        >
          <GeneralIcon icon="ncChevronsRight" class="h-4 w-4" />
        </NcButton>
      </NcTooltip>
      <template #overlay>
        <NcMenu class="!min-w-44" variant="small">
          <NcTooltip v-for="item of items" :key="item.key" :title="item.note" :disabled="!item.note" placement="right">
            <NcMenuItem
              :disabled="!!item.note"
              inner-class="w-full"
              :data-testid="`nc-toolbar-more-${item.key}`"
              @click="openControl(item.selector)"
            >
              <div class="flex items-center gap-2 w-full">
                <GeneralIcon :icon="item.icon" />
                {{ item.label }}
                <span v-if="item.count" class="ml-auto nc-toolbar-btn-chip bg-nc-bg-brand text-nc-content-brand">
                  {{ item.count }}
                </span>
              </div>
            </NcMenuItem>
          </NcTooltip>
        </NcMenu>
      </template>
    </NcDropdown>

    <!-- Kept mounted: the menu clicks the real control, which opens its own panel here -->
    <div ref="controlsRef" :class="compact ? 'nc-toolbar-more-controls' : 'contents'" :inert="compact || undefined">
      <slot />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-toolbar-more-controls {
  @apply absolute inset-0 overflow-hidden opacity-0 pointer-events-none -z-1;

  // Stacked under the menu button, so each control's panel opens from there
  > :deep(*) {
    @apply absolute inset-0;
  }
}
</style>
