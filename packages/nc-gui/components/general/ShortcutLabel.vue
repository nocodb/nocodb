<script lang="ts" setup>
const props = defineProps<{
  keys: string[]
}>()

const isMacOs = isMac()

const getLabel = (key: string) => {
  if (isMacOs) {
    switch (key.toLowerCase()) {
      case 'alt':
        return '⌥'
      case 'shift':
        return '⇧'
      case 'meta':
        return '⌘'
      case 'control':
      case 'ctrl':
        return '⌃'
      case 'enter':
        return '↩'
    }
  }
  switch (key.toLowerCase()) {
    case 'arrowup':
      return '↑'
    case 'arrowdown':
      return '↓'
    case 'arrowleft':
      return '←'
    case 'arrowright':
      return '→'
  }

  return key
}
</script>

<template>
  <div class="nc-shortcut-label-wrapper">
    <div v-for="(key, index) in props.keys" :key="index" class="nc-shortcut-label">
      <span>{{ getLabel(key) }}</span>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-shortcut-label-wrapper {
  @apply flex gap-1;
}

.nc-shortcut-label {
  @apply text-[11px] leading-6 min-w-5 min-h-5 text-center relative z-0 after:content-[''] after:left-0 after:top-0 after:-z-1 after:bg-current after:opacity-10 after:absolute after:w-full after:h-full after:rounded px-1;
}
</style>
