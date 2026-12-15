<script setup lang="ts">
const props = defineProps<{
  picks: { value: string; label: string }[]
  placeholder: string
}>()

const emit = defineEmits<{ (e: 'remove', value: string): void }>()

const rowRef = ref<HTMLElement>()

// How many picks wrapped out of the one visible line.
const hidden = ref(0)

function measure() {
  const row = rowRef.value
  if (!row) return

  hidden.value = Array.from(row.querySelectorAll<HTMLElement>('[data-pick]')).filter(
    (pick) => pick.offsetTop >= row.clientHeight,
  ).length
}

const hiddenLabels = computed(() =>
  props.picks
    .slice(-hidden.value)
    .map((pick) => pick.label)
    .join(', '),
)

useResizeObserver(rowRef, measure)

watch(
  () => props.picks,
  () => nextTick(measure),
  { flush: 'post' },
)
</script>

<template>
  <div class="w-[calc(100%_-_24px)] flex items-center gap-1">
    <div ref="rowRef" class="relative flex-1 min-w-0 h-5 flex flex-wrap items-center gap-1 overflow-hidden">
      <span
        v-for="(pick, index) of picks"
        :key="pick.value"
        data-pick
        :inert="index >= picks.length - hidden"
        class="flex items-center gap-1 h-5 pl-1.5 pr-0.5 min-w-0 max-w-full rounded-md border-1 text-captionSm bg-nc-bg-brand border-nc-border-brand text-nc-content-brand"
      >
        <span class="truncate">{{ pick.label }}</span>
        <NcButton
          type="text"
          size="xs"
          class="!h-4 !w-4 !min-w-0 flex-none"
          :aria-label="`${$t('general.remove')} ${pick.label}`"
          @keydown.enter.stop
          @click.stop="emit('remove', pick.value)"
        >
          <GeneralIcon icon="close" class="w-2.5 h-2.5" />
        </NcButton>
      </span>

      <span v-if="!picks.length" class="truncate text-bodySm text-nc-content-gray-muted">{{ placeholder }}</span>
    </div>

    <NcTooltip v-if="hidden" :title="hiddenLabels" class="flex-none">
      <span class="text-captionSm text-nc-content-gray-muted px-1">+{{ hidden }}</span>
    </NcTooltip>
  </div>
</template>
