<script setup lang="ts">
/** What a composer's bottom row turns into while dictating: the mic's wave, discard and keep. */
interface Props {
  /** Live mic amplitude, 0–1 */
  level: number
}

defineProps<Props>()

const emits = defineEmits<{
  cancel: []
  accept: []
}>()
</script>

<template>
  <div class="flex flex-1 items-center gap-1.5 min-w-0" data-testid="nc-voice-recorder">
    <NcVoiceWaveform :level="level" class="flex-1 min-w-0 mx-2" />

    <NcButton
      size="small"
      type="secondary"
      class="flex-none !shadow-none"
      :aria-label="$t('general.cancel')"
      data-testid="nc-voice-cancel"
      @click="emits('cancel')"
    >
      <GeneralIcon icon="close" class="w-4 h-4" />
    </NcButton>

    <NcButton
      size="small"
      type="primary"
      class="flex-none !shadow-none"
      :aria-label="$t('general.done')"
      data-testid="nc-voice-accept"
      @click="emits('accept')"
    >
      <GeneralIcon icon="check" class="w-4 h-4" />
    </NcButton>
  </div>
</template>
