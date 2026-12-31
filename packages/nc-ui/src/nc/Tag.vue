<script lang="ts" setup>
import { computed } from 'vue'
import type { CSSProperties, VNode } from 'vue'
import GeneralIcon from './lib/Icon.vue'

const props = defineProps<{
  /** Any CSS color, used as the background */
  color?: string | null
  closable?: boolean
  closeIcon?: VNode
}>()

const emits = defineEmits<{
  (e: 'close', event: MouseEvent): void
}>()

const style = computed<CSSProperties | undefined>(() => (props.color ? { backgroundColor: props.color } : undefined))
</script>

<template>
  <span class="ant-tag" :class="{ 'ant-tag-has-color': color }" :style="style">
    <slot />
    <span
      v-if="closable"
      class="ant-tag-close-icon"
      role="button"
      :aria-label="$t('general.remove')"
      @click.stop="emits('close', $event)"
    >
      <component :is="closeIcon" v-if="closeIcon" />
      <GeneralIcon v-else icon="close" class="h-3 w-3" />
    </span>
  </span>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-tag) {
    @apply inline-block me-2 px-1.75 text-xs whitespace-nowrap border-1 border-nc-border-gray-medium bg-nc-bg-gray-extralight text-nc-content-gray rounded-md;
    line-height: 20px;
  }

  :where(.ant-tag-has-color) {
    @apply border-transparent text-white;
  }

  :where(.ant-tag-close-icon) {
    @apply inline-flex items-center align-middle ms-1 cursor-pointer text-nc-content-gray-muted;

    &:hover {
      @apply text-nc-content-gray;
    }
  }
}
</style>
