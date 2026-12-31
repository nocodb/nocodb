<script setup lang="ts">
const { $e } = useNuxtApp()

const { isSupportChatAvailable, isSupportChatOpen, toggleSupportChat } = useSupportChat()

function onClick() {
  $e('c:nocodb:chat-support', { trigger: 'mini-sidebar' })
  toggleSupportChat()
}
</script>

<template>
  <DashboardMiniSidebarV2RailItem
    v-if="isSupportChatAvailable"
    icon="ncSupportAgent"
    :tooltip="$t('labels.chatWithNocoDBSupport')"
    panel-key="chat-support"
    :active="isSupportChatOpen"
    is-dropdown
    @click="onClick"
  />
</template>
