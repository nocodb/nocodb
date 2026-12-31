<script lang="ts" setup>
import InfiniteLoading from 'v3-infinite-loading'

interface Props {
  /** Interface surfaces: the record-peek envelope (440x520) instead of 520x620. */
  compact?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  compact: false,
})

const emits = defineEmits(['close'])

const notificationStore = useNotification()

const { isMobileMode } = useGlobal()

const container = ref()

const { height } = useElementSize(container)

const { loadUnReadNotifications, loadReadNotifications, markAllAsRead } = notificationStore

const { unreadNotifications, readNotifications, readPageInfo, unreadPageInfo, notificationTab } = storeToRefs(notificationStore)
</script>

<template>
  <div
    ref="container"
    :style="!isMobileMode ? `width: min(80svw, ${props.compact ? 440 : 520}px);` : ''"
    :class="{
      'max-h-[70vh]': !isMobileMode,
      'h-[620px]': !isMobileMode && !props.compact,
      'h-[520px]': !isMobileMode && props.compact,
      'nc-h-screen nc-w-screen': isMobileMode,
      '!rounded-lg': !isMobileMode,
    }"
    class="pt-4"
  >
    <div class="space-y-3">
      <div class="flex px-6 justify-between items-center">
        <span class="text-base font-bold text-nc-content-gray" @click.stop> {{ $t('general.notification') }}s </span>

        <NcButton v-if="isMobileMode" size="small" type="secondary" @click="emits('close')">
          <GeneralIcon icon="close" class="text-nc-content-gray-subtle" />
        </NcButton>
      </div>
      <NcTabs v-model:active-key="notificationTab">
        <template v-if="notificationTab !== 'read'" #rightExtra>
          <div
            :class="unreadNotifications?.length ? 'text-nc-content-gray-subtle2' : 'text-nc-content-gray-disabled'"
            class="cursor-pointer pr-4 pb-1.5 text-[13px] font-semibold"
            @click.stop="markAllAsRead"
          >
            {{ $t('activity.markAllAsRead') }}
          </div>
        </template>
        <NcTabPane key="unread">
          <template #tab>
            <span class="text-xs">
              {{ $t('general.unread') }}
            </span>
          </template>
          <div
            class="overflow-y-auto"
            :style="`height: ${height - 72}px`"
            :class="{
              'flex flex-col items-center min-h-[48svh] justify-center': !unreadNotifications?.length,
            }"
          >
            <template v-if="!unreadNotifications?.length">
              <div class="text-sm !text-nc-content-gray-muted">{{ $t('msg.noNewNotifications') }}</div>
              <GeneralIcon icon="inbox" class="!text-[40px] !text-nc-content-gray-muted" />
            </template>
            <template v-else>
              <NotificationItem v-for="item in unreadNotifications" :key="item.id" :item="item" @close="emits('close')" />

              <InfiniteLoading
                v-if="unreadNotifications && unreadPageInfo && unreadPageInfo.totalRows > unreadNotifications.length"
                @infinite="loadUnReadNotifications(true)"
              >
              </InfiniteLoading>
            </template>
          </div>
        </NcTabPane>
        <NcTabPane key="read">
          <template #tab>
            <span class="text-xs">
              {{ $t('general.read') }}
            </span>
          </template>

          <div
            class="overflow-y-auto"
            :style="!isMobileMode ? `height: ${height - 72}px` : ''"
            :class="{
              'flex flex-col items-center min-h-[48svh] justify-center': !readNotifications?.length,
            }"
          >
            <template v-if="!readNotifications?.length">
              <div class="text-sm text-nc-content-gray-muted">{{ $t('msg.noNewNotifications') }}</div>
              <GeneralIcon icon="inbox" class="!text-[40px] text-nc-content-gray-muted" />
            </template>
            <template v-else>
              <NotificationItem v-for="item in readNotifications" :key="item.id" :item="item" @close="emits('close')" />

              <InfiniteLoading
                v-if="readNotifications && readPageInfo && readPageInfo.totalRows > readNotifications.length"
                @infinite="loadReadNotifications(true)"
              >
              </InfiniteLoading>
            </template>
          </div>
        </NcTabPane>
      </NcTabs>
    </div>
  </div>
</template>

<style lang="scss" scoped>
:deep(.ant-tabs-nav-wrap) {
  @apply px-3;
}

:deep(.ant-tabs-tab) {
  @apply pb-1.5 pt-1;
}

:deep(.ant-tabs-nav) {
  @apply !mb-0;
}

:deep(.ant-tabs-tab-btn) {
  @apply !mb-1;
}
</style>
