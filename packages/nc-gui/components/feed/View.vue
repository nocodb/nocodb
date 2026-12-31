<script setup lang="ts">
import FeedRecents from './Recents/index.vue'
import FeedChangelog from './Changelog/index.vue'
import FeedYoutube from './Youtube/index.vue'
// import FeedTwitter from './Twitter.vue'
// import FeedRoadmap from './Roadmap.vue'
const { activeTab } = useProductFeed()

const { isMobileMode } = useGlobal()

const { hideSidebar } = storeToRefs(useSidebarStore())

const { $e } = useNuxtApp()

const { t } = useI18n()

const tabs: Array<{
  key: string
  icon: keyof typeof iconMap
  title: string
  container: any
}> = [
  {
    key: 'recents',
    icon: 'ncClock',
    title: 'Recents',
    container: FeedRecents,
  },
  {
    key: 'cloud',
    icon: 'ncCloud',
    title: 'Cloud changelog',
    container: FeedChangelog,
  },
  {
    key: 'github',
    icon: 'ncList',
    title: t('general.changelog'),
    container: FeedChangelog,
  },
  /*  {
    key: 'roadmap',
    icon: 'ncMapPin',
    title: 'Roadmap',
    container: FeedRoadmap,
  }, */
  {
    key: 'youtube',
    icon: 'ncYoutube',
    title: t('general.youtube'),
    container: FeedYoutube,
  },
  /*  {
    key: 'twitter',
    icon: 'ncTwitter',
    title: 'Twitter',
    container: FeedTwitter,
  }, */
]

const router = useRouter()

watch(activeTab, (val) => {
  $e(`c:nocodb:feed:${val}`)
  router.push({ query: { tab: val } })
})

onMounted(() => {
  hideSidebar.value = true
  const tab = router.currentRoute.value.query.tab as string
  if (tab && tabs.some((t) => t.key === tab)) {
    activeTab.value = tab
  }
})

onBeforeUnmount(() => {
  hideSidebar.value = false
})
</script>

<template>
  <FeedHeader />

  <div class="flex flex-col h-full">
    <NcTabs v-model:active-key="activeTab" :centered="!isMobileMode">
      <NcTabPane v-for="tab in tabs" :key="tab.key" class="bg-nc-bg-gray-extralight !h-full">
        <template #tab>
          <div class="flex gap-2 items-center">
            <GeneralIcon
              :class="{
                'text-nc-content-brand': activeTab === tab.key,
                'text-nc-content-gray-subtle2': activeTab !== tab.key,
              }"
              :icon="tab.icon as any"
            />
            <span
              :class="{
                'text-nc-content-brand font-medium': activeTab === tab.key,
                'text-nc-content-gray-subtle': activeTab !== tab.key,
              }"
              class="text-sm"
              >{{ tab.title }}
            </span>
          </div>
        </template>
        <div class="relative">
          <FeedSocial
            :class="{
              'normal-left': ['recents', 'youtube', 'cloud'].includes(tab.key),
              'changelog-left': tab.key === 'github',
              'changelog-twitter': tab.key === 'twitter',
            }"
            class="absolute social-card max-[1160px]:hidden"
          />
          <component :is="tab.container" :type="tab.key" />
        </div>
      </NcTabPane>
    </NcTabs>
  </div>
</template>

<style scoped lang="scss">
.social-card {
  top: 24px;
}

.normal-left {
  @apply xl:left-[calc(50%+350px)] left-[calc(50%+300px)];
}

.changelog-left {
  @apply xl:left-[calc(50%+350px)] left-[calc(50%+300px)];
}

.changelog-twitter {
  left: calc(50% + 350px);
}
</style>
