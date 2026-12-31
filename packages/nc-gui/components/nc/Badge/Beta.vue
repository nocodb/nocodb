<script lang="ts" setup>
// Relative: the compiler reads this type, and can't follow the alias before the first EE dev run
import type { NcBadgeProps } from 'nc-ui/types'

withDefaults(defineProps<NcBadgeProps>(), {
  border: false,
  color: 'brand',
  size: 'xs',
})
</script>

<template>
  <NcBadge :border="border" :color="color" :size="size" class="text-bodyDefaultSm">
    <slot>
      {{ $t('general.beta') }}
    </slot>
  </NcBadge>
</template>
