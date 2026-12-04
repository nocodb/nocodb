<script setup lang="ts">
const props = defineProps<{
  // Lookup forces row height 1; a has-many / many-to-many cell would then clip its chips to one line.
  unclampRowHeight?: boolean
}>()

provide(LookupChipOpensRecordInj, ref(true))

if (props.unclampRowHeight) provide(RowHeightInj, ref())
</script>

<template>
  <slot />
</template>
