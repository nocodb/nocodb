<script setup lang="ts">
/**
 * Scrolling level history for the voice recording bar — new mic levels push in
 * on the right, older samples drift left. Pure feedback that the mic is live.
 */
const props = defineProps<{
  /** Live mic amplitude, 0–1 */
  level: number
}>()

const SAMPLE_MS = 60

// Pixels per bar (2px bar + ~4px gap) — bar count adapts to the available width
// so the pitch stays tight at any composer size.
const BAR_PITCH = 6

const rootEl = ref<HTMLDivElement>()

const levels = ref<number[]>(Array.from({ length: 48 }, () => 0))

useResizeObserver(rootEl, (entries) => {
  const width = entries[0]?.contentRect.width ?? 0
  const next = Math.max(16, Math.floor(width / BAR_PITCH))
  const cur = levels.value
  if (next === cur.length) return
  levels.value =
    next > cur.length ? [...Array.from({ length: next - cur.length }, () => 0), ...cur] : cur.slice(cur.length - next)
})

let timer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  timer = setInterval(() => {
    levels.value = [...levels.value.slice(1), props.level]
  }, SAMPLE_MS)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <div ref="rootEl" class="nc-voice-waveform" aria-hidden="true">
    <span
      v-for="(l, i) in levels"
      :key="i"
      class="nc-voice-waveform-bar"
      :style="{ height: `${Math.max(2, Math.round(l * 18))}px` }"
    />
  </div>
</template>

<style lang="scss" scoped>
.nc-voice-waveform {
  @apply flex items-center justify-between h-6 overflow-hidden;
}

.nc-voice-waveform-bar {
  @apply flex-none rounded-full bg-nc-content-gray-subtle;
  width: 2px;
  transition: height 60ms linear;
}
</style>
