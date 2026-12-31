<script lang="ts" setup>
import type { CSSProperties } from 'vue'

withDefaults(
  defineProps<{
    title?: string
    bordered?: boolean
    hoverable?: boolean
    bodyStyle?: CSSProperties
    headStyle?: CSSProperties
  }>(),
  { bordered: true },
)
</script>

<template>
  <div class="ant-card" :class="{ 'ant-card-bordered': bordered, 'ant-card-hoverable': hoverable }">
    <div v-if="title || $slots.title || $slots.extra" class="ant-card-head" :style="headStyle">
      <div class="ant-card-head-wrapper">
        <div class="ant-card-head-title">
          <slot name="title">{{ title }}</slot>
        </div>
        <div v-if="$slots.extra" class="ant-card-extra"><slot name="extra" /></div>
      </div>
    </div>
    <div v-if="$slots.cover" class="ant-card-cover"><slot name="cover" /></div>
    <div class="ant-card-body" :style="bodyStyle"><slot /></div>
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-card) {
    @apply relative text-sm text-nc-content-gray bg-nc-bg-default rounded-lg;
  }

  :where(.ant-card-bordered) {
    @apply border-1 border-nc-border-gray-medium;
  }

  :where(.ant-card-hoverable) {
    @apply cursor-pointer transition-shadow;

    &:hover {
      @apply shadow-md;
    }
  }

  :where(.ant-card-head) {
    @apply px-6 border-b-1 border-nc-border-gray-medium font-medium text-base;
    min-height: 48px;
  }

  :where(.ant-card-head-wrapper) {
    @apply flex items-center;
  }

  :where(.ant-card-head-title) {
    @apply flex-1 py-4 truncate;
  }

  :where(.ant-card-body) {
    @apply p-6;
  }

  :where(.ant-card-cover) > * {
    @apply block w-full;
  }
}
</style>
