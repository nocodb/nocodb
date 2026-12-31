<script lang="ts" setup>
import { iconMap } from './icons'

const props = defineProps<{
  icon: string
}>()
</script>

<template>
  <component :is="iconMap[props.icon]" />
</template>
