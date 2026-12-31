<script lang="ts" setup>
const router = useRouter()

const route = router.currentRoute

const { t } = useI18n()

const { isMobileMode } = useGlobal()

const workspaceStore = useWorkspace()

const { activeWorkspace, activeWorkspaceId } = storeToRefs(workspaceStore)

const { commandPalette } = useCommandPalette()

const { isBaseListAllLoading, loadBaseListAll } = useWsBaseListAll()

const searchQuery = useState<string>('ws-home-search', () => '')

const workspaceTitle = computed(() => {
  if (isEeUI) return activeWorkspace.value?.title
  return 'Default workspace'
})

const activeTabKey = computed(() => routeNameToWsTab[route.value.name as string] || 'bases')

const activeTabLabel = computed(() => {
  switch (activeTabKey.value) {
    case 'collaborators':
      return t('labels.members')
    case 'teams':
      return t('general.teams')
    case 'integrations':
      return t('general.integrations')
    default:
      return isEeUI ? t('general.home') : t('objects.projects')
  }
})

function navigateToBases() {
  const typeOrId = route.value.params.typeOrId || activeWorkspaceId.value || 'nc'

  router.push({ name: 'index-typeOrId', params: { typeOrId } })
}

function onWorkspaceCrumbClick() {
  if (activeTabKey.value === 'bases') return

  navigateToBases()
}

function openCommandPalette() {
  commandPalette.value?.open()
}

// Searching is only meaningful on the bases page — jump there when the user starts typing
watch(searchQuery, (value) => {
  if (value && activeTabKey.value !== 'bases') {
    navigateToBases()
  }
})

onMounted(() => {
  if (isEeUI) {
    loadBaseListAll()
  }
})
</script>

<template>
  <div class="flex items-center gap-2 px-2 sm:px-4 h-[var(--topbar-height)] flex-none border-b-1 border-nc-border-gray-light">
    <div class="flex-1 flex items-center gap-2 min-w-40">
      <GeneralOpenLeftSidebarBtn />
      <div class="flex items-center gap-1.5 min-w-0 text-bodyDefaultSm" data-testid="nc-ws-home-topbar-breadcrumb">
        <span
          class="text-nc-content-gray-muted truncate"
          :class="{ 'cursor-pointer hover:text-nc-content-gray': activeTabKey !== 'bases' }"
          data-testid="nc-ws-home-topbar-title"
          @click="onWorkspaceCrumbClick"
        >
          {{ workspaceTitle }}
        </span>
        <span class="text-nc-content-gray-muted">/</span>
        <span class="flex-none text-bodyDefaultSmBold text-nc-content-gray">{{ activeTabLabel }}</span>
      </div>
    </div>

    <!-- Centered search -->
    <div v-if="!isMobileMode" class="flex-1 min-w-[140px] max-w-[300px]">
      <NcInput
        v-model:value="searchQuery"
        type="text"
        class="nc-ws-home-search !h-8 !pl-2 !pr-1.5 !py-1 !rounded-lg !border-transparent !bg-nc-bg-gray-light"
        :placeholder="$t('placeholder.searchBases')"
        data-testid="nc-ws-home-topbar-search"
        allow-clear
        @keydown.stop
      >
        <template #prefix>
          <div class="flex items-center gap-1 me-1">
            <GeneralLoader v-if="isBaseListAllLoading" size="regular" class="h-4 w-4" />
            <!-- gray-400, not -muted: the placeholder beside it is #bfbfbf, and at
                 gray-500 the icon read heavier than the text it labels. -->
            <GeneralIcon v-else icon="search" class="h-4 w-4 text-nc-content-gray-disabled" />
          </div>
        </template>
        <template #suffix>
          <div class="nc-kbd-chip" dir="ltr" @click="openCommandPalette">{{ renderCmdOrCtrlKey(true) }} K</div>
        </template>
      </NcInput>
    </div>

    <div class="flex-1 hidden sm:flex justify-end">
      <PaymentUpgradeButton v-if="isEeUI" source="ws-topbar" />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-ws-home-search :deep(.ant-input) {
  @apply bg-transparent;
}

/* Styled as a key cap rather than a grey pill. */
.nc-kbd-chip {
  @apply px-1.5 py-0.5 rounded-md text-bodySmBold cursor-pointer transition-colors duration-150
    text-nc-content-gray-subtle2 bg-nc-bg-default border-1 border-nc-border-gray-medium;
  box-shadow: 0 1px 0 0 var(--nc-border-gray-medium);

  &:hover {
    @apply text-nc-content-gray bg-nc-bg-gray-extralight;
  }
}
</style>
