<script lang="ts" setup>
import type { CSSProperties } from '@vue/runtime-dom'

defineProps<{
  // Key to be pressed on hover to trigger the tooltip
  modifierKey?: string
  tooltipStyle?: CSSProperties
  // force disable tooltip
  disabled?: boolean
}>()
</script>

<template>
  <NcTooltip :modifier-key="modifierKey" :tooltip-style="tooltipStyle" :disabled="disabled">
    <template #title>
      <slot name="title" />
    </template>

    <slot />
  </NcTooltip>
</template>
