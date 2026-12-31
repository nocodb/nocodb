<script lang="ts" setup>
defineProps<{
  active?: boolean
}>()
</script>

<template>
  <div class="ant-skeleton ant-skeleton-element" :class="{ 'ant-skeleton-active': active }" aria-hidden="true">
    <span class="ant-skeleton-image" />
  </div>
</template>
