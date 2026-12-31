<script lang="ts" setup>
// Relative: the compiler reads this type, and can't follow the alias before the first EE dev run
import type { NcBadgeProps } from 'nc-ui/types'

const props = withDefaults(defineProps<NcBadgeProps>(), {
  border: false,
  color: 'gray',
  size: 'xs',
})
</script>

<template>
  <NcBadge v-bind="props" class="text-bodySm">
    <slot>
      {{ $t('title.comingSoon') }}
    </slot>
  </NcBadge>
</template>
