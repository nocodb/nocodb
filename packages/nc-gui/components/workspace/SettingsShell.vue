<script lang="ts" setup>
import { PlanFeatureTypes, PlanTitles } from 'nocodb-sdk'

// The workspace settings page at `/{ws}/settings/{slug}`: a full-screen page like
// the account page (its own sidebar, Back to where it was opened from), with the
// base settings shell's anatomy — nav rail, then header band → pane → save bar.
// It is a page, not a modal, because it hosts the billing and payment flows.
// The old `/{ws}/{page}` routes redirect here, bar Members, Teams and Integrations,
// which live on the workspace home page.

const props = defineProps<{
  tab: WsSettingsSlug
}>()

const { $e } = useNuxtApp()

const { isWorkspaceRolesLoaded } = useRoles()

const { isMobileMode } = useGlobal()

const workspaceStore = useWorkspace()

const { activeWorkspace } = storeToRefs(workspaceStore)

const router = useRouter()

const pageRoute = useRoute()

// EE only: CE has no workspace name. Written only while this page's route is current.
useEntityTabTitle(() => isEeUI && router.currentRoute.value.name === pageRoute.name && activeWorkspace.value?.title)

const { isEEFeatureBlocked, isPaymentEnabled, activePlanTitle, isPlanResolved } = useEeConfig()

const { isWhiteLabelled, faviconUrl, productName } = useBranding()

// Same rule as the home sidebar: free deployments show the NocoDB mark.
const isFreePlan = computed(
  () => isEEFeatureBlocked.value || (isPaymentEnabled.value && activePlanTitle.value === PlanTitles.FREE),
)

const { navGroups, paneMeta, availableTabs, firstAvailableTab, isWsAuditEnabled, blockWorkspaceSso } = useWorkspaceSettingsNav()

const { hasSaveBar, goBack } = useProvideShell()

// Panes read this to shed the page chrome they carry on their old routes.
provide(IsSettingsSidebarInj, ref(true))

const workspaceId = computed(() => activeWorkspace.value?.id)

// Gate on this workspace's roles: after a switch, the previous workspace's linger until the reload lands.
const isRolesLoaded = computed(() => isWorkspaceRolesLoaded(workspaceId.value))

const meta = computed(() => paneMeta.value[props.tab])

// `availableTabs` is a new Set on every recompute; watch its contents so reloads and telemetry fire only on real change.
const availableTabsKey = computed(() => [...availableTabs.value].sort().join(','))

// Panes load on mount, so one the reader cannot reach must never mount.
const isPaneAllowed = computed(() => isRolesLoaded.value && availableTabs.value.has(props.tab))

// The General page's sections, one rail row each.
const generalSectionBySlug: Partial<Record<WsSettingsSlug, WsSettingsSection>> = {
  'general': 'appearance',
  'skills': 'skills',
  'connectors': 'connectors',
  'security': 'security',
  'danger-zone': 'dangerZone',
}

const generalSection = computed(() => generalSectionBySlug[props.tab])

/** A phone shows rail or pane, not both — see the base settings shell. */
const isRailOnlyOnMobile = ref(props.tab === 'general')

const showRail = computed(() => !isMobileMode.value || isRailOnlyOnMobile.value)

const showPane = computed(() => !isMobileMode.value || !isRailOnlyOnMobile.value)

function goToTab(tab: string) {
  isRailOnlyOnMobile.value = false

  if (tab === props.tab || !workspaceId.value) return

  // A bare path: pane-scoped params (`integrationsView`, `autoScroll`…) belong to the pane they opened.
  navigateTo(wsSettingsPath(workspaceId.value, tab as WsSettingsSlug))
}

// The middleware records the origin before this page mounts, and leaving unmounts it.
const backLabel = useBackLabel(ncWsSettingsBackRoute().get())

function onBack() {
  const backRoute = ncWsSettingsBackRoute().get()

  // Only back into this workspace; a stale entry from another one falls back to its home.
  // CE has one workspace, and its bases live under `/nc/`, not under its id.
  const isSameWorkspace = !!backRoute && (!isEeUI || backRoute.split(/[/?#]/)[1] === workspaceId.value)

  navigateTo(isSameWorkspace ? backRoute : `/${workspaceId.value}`)
}

// Escape unwinds a pane's drill-in first, then leaves like Back.
useEventListener(document, 'keydown', (e: KeyboardEvent) => {
  // A held key would unwind every level at once.
  if (e.key !== 'Escape' || e.defaultPrevented || e.repeat) return

  if (isDrawerOrModalExist() || isNcDropdownOpen() || isActiveInputElementExist(e) || cmdKActive() || isCmdJActive()) return

  // A popup closes itself on this press; the shell takes the next one.
  if (isPortalledOverlayActive() || isGeneralOverlayActive()) return

  if (goBack()) return

  // On a phone, stepping out of a pane lands on the rail rather than leaving.
  if (isMobileMode.value && !isRailOnlyOnMobile.value) {
    isRailOnlyOnMobile.value = true
    return
  }

  onBack()
})

watch(
  [() => props.tab, isRolesLoaded, availableTabsKey, workspaceId],
  () => {
    if (!isRolesLoaded.value) return

    if (!workspaceId.value) return

    // Bounce a deep link this role, edition or plan cannot reach.
    if (!availableTabs.value.has(props.tab)) {
      navigateTo(firstAvailableTab.value ? wsSettingsPath(workspaceId.value, firstAvailableTab.value) : `/${workspaceId.value}`, {
        replace: true,
      })
      return
    }

    $e('a:ws:settings:tab:switch', { tab: props.tab })
  },
  { immediate: true },
)
</script>

<template>
  <div class="nc-ws-settings relative flex h-full w-full" data-testid="nc-ws-settings-wrapper">
    <ShellRail
      v-if="showRail"
      class="!bg-nc-bg-default"
      :full-width="isMobileMode"
      :groups="navGroups"
      :active="tab === 'connectors' ? 'skills' : tab"
      :search-placeholder="$t('labels.baseNav.searchPlaceholder')"
      empty-text="labels.baseNav.searchEmpty"
      testid-prefix="nc-ws-settings-rail"
      event-prefix="c:settings:ws:"
      @select="goToTab"
    >
      <template #top>
        <!-- Which workspace these settings belong to, level with the breadcrumb strip. -->
        <div class="nc-ws-settings-topbar gap-2 !px-4" data-testid="nc-ws-settings-workspace">
          <template v-if="activeWorkspace">
            <img
              v-if="isWhiteLabelled && faviconUrl"
              :src="faviconUrl"
              :alt="productName"
              class="flex-none !w-6 !h-6 object-contain"
            />
            <GeneralNocodbLogo v-else-if="isFreePlan" class="flex-none !w-6 !h-6" />
            <GeneralWorkspaceIcon v-else :workspace="activeWorkspace" size="medium" :initials-length="1" class="flex-none" />
            <!-- `capitalize`, like the main sidebar: display only, the stored title is untouched. -->
            <NcTooltip show-on-truncate-only class="truncate capitalize text-bodyDefaultSmBold text-nc-content-gray-emphasis">
              {{ activeWorkspace.title }}
            </NcTooltip>
          </template>
        </div>

        <div class="flex-none px-3 pt-2">
          <button type="button" class="nc-ws-settings-back-row" data-testid="nc-ws-settings-back-btn" @click="onBack">
            <GeneralIcon icon="ncArrowLeft" class="rtl:rotate-180 !h-4 !w-4 flex-none text-nc-content-gray-subtle2" />
            <NcTooltip show-on-truncate-only class="truncate flex-1 text-start">
              <template #title>{{ backLabel }}</template>
              {{ backLabel }}
            </NcTooltip>
            <kbd v-if="!isMobileMode" class="nc-ws-settings-kbd">Esc</kbd>
          </button>
        </div>
      </template>
    </ShellRail>

    <div v-if="showPane" class="flex-1 flex flex-col min-w-0 min-h-0">
      <!-- Same height as the rail's Back row, so both columns start on one line. -->
      <div class="nc-ws-settings-topbar nc-shell-gutter gap-1.5 text-bodyDefaultSm" :class="{ '!pl-3': isMobileMode }">
        <ShellBack
          v-if="isMobileMode && !isRailOnlyOnMobile"
          inline
          class="mr-1"
          testid="nc-ws-settings-back"
          @back="isRailOnlyOnMobile = true"
        />
        <span class="text-nc-content-gray-muted">{{ $t('labels.settings') }}</span>
        <span class="text-nc-content-gray-muted">/</span>
        <span class="text-bodyDefaultSmBold text-nc-content-gray truncate">{{ meta?.title }}</span>
      </div>

      <!-- Title on one line with the rail's Back row. -->
      <ShellHeader
        :title="meta?.title ?? ''"
        :description="meta?.description"
        :docs-href="meta?.docsHref"
        :class="{ '!pt-3': !isMobileMode }"
        no-close-inset
      />

      <!-- Until the plan loads, plan gates read open and a paid pane would fetch into a 403. -->
      <div v-if="!isPaneAllowed || !workspaceId || !isPlanResolved" class="flex-1 min-h-0 flex items-center justify-center">
        <GeneralLoader size="xlarge" />
      </div>

      <div v-else class="flex-1 min-h-0">
        <WorkspaceSettings v-if="generalSection" :workspace-id="workspaceId" :section="generalSection" />

        <PaymentBillingPage v-else-if="tab === 'billing'" />

        <WorkspaceUsage v-else-if="tab === 'usage'" :workspace-id="workspaceId" />

        <template v-else-if="tab === 'audits'">
          <div v-if="!isWsAuditEnabled" class="h-full overflow-auto nc-scrollbar-thin">
            <PaymentUpgradeFeatureCard
              :feature="PlanFeatureTypes.FEATURE_AUDIT_WORKSPACE"
              :title="$t('labels.wsNav.upgradeTitleAudits')"
              :detail="$t('labels.wsNav.upgradeDescAudits')"
              icon="audit"
              trigger-source="ws-settings-audits"
            />
          </div>
          <WorkspaceAudits v-else />
        </template>

        <template v-else-if="tab === 'sso'">
          <div v-if="blockWorkspaceSso" class="h-full overflow-auto nc-scrollbar-thin">
            <PaymentUpgradeFeatureCard
              :feature="PlanFeatureTypes.FEATURE_SSO"
              :title="$t('labels.wsNav.upgradeTitleSso')"
              :detail="$t('labels.wsNav.upgradeDescSso')"
              icon="sso"
              trigger-source="ws-settings-sso"
            />
          </div>
          <WorkspaceSso v-else class="h-full" />
        </template>
      </div>

      <ShellSaveBar v-if="hasSaveBar" />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-ws-settings-topbar {
  @apply h-[var(--topbar-height)] flex-none flex items-center border-b-1 border-nc-border-gray-medium;
}

// Sized like the rail's own rows, so the way out reads as one of them.
.nc-ws-settings-back-row {
  @apply w-full flex items-center gap-2.5 px-2.5 h-[34px] rounded-lg text-bodyDefaultSm text-nc-content-gray-emphasis outline-none hover:bg-nc-bg-gray-light focus-visible:shadow-focus;
}

.nc-ws-settings-kbd {
  @apply inline-flex items-center h-4.5 px-1 text-[11px] font-medium leading-none text-nc-content-gray-muted bg-nc-bg-gray-light border-1 border-nc-border-gray-medium rounded;
}

:deep(.nc-shell-header-actions) {
  @apply !mt-0;
}
</style>
