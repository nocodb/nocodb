<script lang="ts" setup>
defineProps<{
  dividerClass?: string
}>()
</script>

<template>
  <div class="nc-divider ant-divider ant-divider-horizontal" :class="dividerClass" role="separator" />
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-divider) {
    @apply w-full min-w-full border-0 border-t-1 border-nc-border-gray-medium;
  }

  // Quieter between the rows of a menu or dropdown list
  :where(.ant-dropdown, .ant-dropdown-menu, .ant-menu, .nc-list-root) :where(.ant-divider) {
    @apply border-nc-border-gray-light;
  }
}

.nc-divider.ant-divider {
  @apply my-1.25;
}
</style>
