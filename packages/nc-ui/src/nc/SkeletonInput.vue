<script lang="ts" setup>
defineProps<{
  active?: boolean
  size?: 'small' | 'default' | 'large' | string
}>()
</script>

<template>
  <div class="ant-skeleton ant-skeleton-element" :class="{ 'ant-skeleton-active': active }" aria-hidden="true">
    <span
      class="ant-skeleton-input"
      :class="{ 'ant-skeleton-input-sm': size === 'small', 'ant-skeleton-input-lg': size === 'large' }"
    />
  </div>
</template>
