<script setup lang="ts">
import type { NotificationType } from 'nocodb-sdk'
import { timeAgo } from '~/utils/datetimeUtils'

const props = defineProps<{
  item: NotificationType
}>()

const item = toRef(props, 'item')

const { isMobileMode } = useGlobal()

const actionLabel = inject(NotificationActionLabelInj, ref())

const notificationStore = useNotification()

const { toggleRead, deleteNotification } = notificationStore
</script>

<template>
  <div
    class="flex w-full overflow-x-hidden group py-4 gap-3 relative cursor-pointer"
    :class="{ 'pl-6 pr-4 hover:bg-nc-bg-gray-extralight': !actionLabel }"
  >
    <div class="w-[38.5px]">
      <slot name="avatar">
        <GeneralIcon icon="nocodb1" class="w-8 h-8" />
      </slot>
    </div>

    <div class="text-[13px] min-h-12 w-full leading-5">
      <slot />
    </div>
    <div
      v-if="item"
      class="text-xs whitespace-nowrap absolute bottom-5 text-nc-content-gray-subtle2"
      :class="actionLabel ? 'right-0' : 'right-[16.4px]'"
    >
      {{ timeAgo(item.created_at) }}
    </div>
    <div class="flex items-start">
      <NcTooltip v-if="!item.is_read">
        <template #title>
          <span>{{ $t('labels.markAsRead') }}</span>
        </template>

        <NcButton
          :class="{
            '!opacity-100': isMobileMode,
          }"
          type="text"
          class="transition-all duration-100 opacity-0 group-hover:!opacity-100"
          size="xsmall"
          @click.stop="() => toggleRead(item)"
        >
          <GeneralIcon icon="check" class="text-nc-content-gray-subtle" />
        </NcButton>
      </NcTooltip>
      <NcDropdown
        v-else
        :class="{
          '!opacity-100': isMobileMode,
        }"
        class="transition-all duration-100 opacity-0 group-hover:!opacity-100"
        placement="bottomRight"
      >
        <NcButton size="xsmall" type="secondary" @click.stop>
          <GeneralIcon icon="threeDotVertical" />
        </NcButton>

        <template #overlay>
          <NcMenu variant="small">
            <NcMenuItem @click.stop="() => toggleRead(item)"> {{ $t('labels.markAsUnread') }} </NcMenuItem>
            <NcDivider />
            <NcMenuItem danger @click.stop="deleteNotification(item)"> {{ $t('general.delete') }} </NcMenuItem>
          </NcMenu>
        </template>
      </NcDropdown>

      <!-- No handler: the click bubbles to the row, which opens it. -->
      <NcButton v-if="actionLabel" size="xs" type="secondary" class="ml-1" data-testid="nc-notification-action">
        {{ actionLabel }}
      </NcButton>
    </div>
  </div>
</template>
