<script lang="ts" setup>
const props = defineProps<{
  level: string
  field: string
  // Full text for the tooltip.
  label: string
  // Off while the field picker is open: the tooltip would cover the level switch.
  tooltipDisabled?: boolean
}>()
</script>

<template>
  <NcTooltip
    :title="props.label"
    :disabled="props.tooltipDisabled"
    placement="bottom"
    class="nc-search-level-field-tag min-w-0 flex items-center gap-[3px] whitespace-nowrap select-none"
  >
    <!-- The level part keeps its width up to 48px (truncated past that); the field name gets the rest. -->
    <span class="flex-none max-w-12 truncate">{{ props.level }}</span>
    <span aria-hidden="true" class="flex-none">›</span>
    <span class="flex-[0_1_auto] min-w-0 truncate">{{ props.field }}</span>
  </NcTooltip>
</template>
