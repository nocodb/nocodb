<script lang="ts" setup>
defineProps<{
  active?: boolean
  shape?: 'circle' | 'square'
}>()
</script>

<template>
  <div class="ant-skeleton ant-skeleton-element" :class="{ 'ant-skeleton-active': active }" aria-hidden="true">
    <span class="ant-skeleton-avatar" :class="shape === 'square' ? 'ant-skeleton-avatar-square' : 'ant-skeleton-avatar-circle'" />
  </div>
</template>
