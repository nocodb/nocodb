<script setup lang="ts">
import type { AuditType } from 'nocodb-sdk'

defineProps<{
  audit: AuditType
}>()
</script>

<template>
  <NcSpanHidden />
</template>
