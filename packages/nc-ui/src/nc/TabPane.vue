<script lang="ts" setup>
/** One tab of `NcTabs`. The tab's label is the `tab` prop or slot; `NcTabs` reads it from here. */
defineProps<{
  tab?: string
  disabled?: boolean
  forceRender?: boolean
  /** Set by `NcTabs` */
  active?: boolean
  /** Set by `NcTabs` */
  rendered?: boolean
}>()
</script>

<template>
  <div
    v-show="active"
    role="tabpanel"
    class="ant-tabs-tabpane"
    :class="{ 'ant-tabs-tabpane-active': active }"
    :aria-hidden="!active"
    :tabindex="active ? 0 : -1"
  >
    <slot v-if="rendered" />
  </div>
</template>
