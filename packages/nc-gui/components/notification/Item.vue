<script setup lang="ts">
import { AppEvents, ROADMAP_NOTIFICATION_TYPE } from 'nocodb-sdk'
import type { NotificationType } from 'nocodb-sdk'

const props = defineProps<{
  item: NotificationType
  /** Shows a button that opens the notification, as a click on the row does. */
  actionLabel?: string
}>()

const emits = defineEmits(['close'])

const item = toRef(props, 'item')

provide(NotificationActionLabelInj, toRef(props, 'actionLabel'))

const notificationStore = useNotification()

const { toggleRead } = notificationStore

// Clicking a notification acts on it (usually navigating away) — the popover
// closes so it doesn't sit over the destination.
function onItemClick() {
  toggleRead(item.value, item.value.is_read)
  emits('close')
}
</script>

<template>
  <div class="select-none" @click="onItemClick">
    <NotificationItemWelcome v-if="item.type === AppEvents.WELCOME" :item="item" />
    <NotificationItemProjectInvite v-else-if="item.type === AppEvents.PROJECT_INVITE" :item="item" />
    <NotificationItemWorkspaceInvite v-else-if="item.type === AppEvents.WORKSPACE_USER_INVITE" :item="item" />
    <NotificationItemMentionEvent v-else-if="['mention'].includes(item.type)" :item="item" />
    <NotificationItemCommentEvent v-else-if="item.type === 'comment'" :item="item" />
    <NotificationItemRowMentionEvent v-else-if="AppEvents.ROW_USER_MENTION === item.type" :item="item" />
    <NotificationItemRowUserAssignEvent v-else-if="AppEvents.ROW_USER_ASSIGN === item.type" :item="item" />
    <NotificationItemDocMentionEvent v-else-if="item.type === 'doc_mention'" :item="item" />
    <NotificationItemWorkspaceUpgradeRequest v-else-if="item.type === AppEvents.WORKSPACE_UPGRADE_REQUEST" :item="item" />
    <NotificationItemWorkspaceTeamInvite v-else-if="item.type === AppEvents.WORKSPACE_TEAM_INVITE" :item="item" />
    <NotificationItemProjectTeamInvite v-else-if="item.type === AppEvents.PROJECT_TEAM_INVITE" :item="item" />
    <NotificationItemTeamMemberInvite v-else-if="item.type === AppEvents.TEAM_MEMBER_ADD" :item="item" />
    <NotificationItemRoadmapEvent v-else-if="item.type === ROADMAP_NOTIFICATION_TYPE" :item="item" />
    <NotificationItemAppBuild v-else-if="item.type === AppEvents.APP_BUILD_FIRST_TURN" :item="item" />
    <NotificationItemTableSyncPassword v-else-if="item.type === AppEvents.TABLE_SYNC_SOURCE_PASSWORD_CHANGED" :item="item" />
    <NotificationItemNotionImport v-else-if="item.type === AppEvents.NOTION_IMPORT_END" :item="item" />
    <span v-else />
  </div>
</template>

<style scoped></style>
