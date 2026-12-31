<script setup lang="ts">
/** One question answered by picking a described card (radio semantics). */
defineProps<{
  question: string
  options: { value: string; label: string; description: string }[]
  disabled?: boolean
}>()

const value = defineModel<string>('value')
</script>

<template>
  <div class="flex flex-col gap-2.5">
    <div class="font-semibold text-nc-content-gray">{{ question }}</div>
    <div role="radiogroup" :aria-label="question" class="grid grid-cols-2 xs:grid-cols-1 gap-3">
      <button
        v-for="option of options"
        :key="option.value"
        type="button"
        role="radio"
        class="nc-option-card"
        :class="{ 'is-on': option.value === value }"
        :aria-checked="option.value === value"
        :disabled="disabled"
        :data-testid="`nc-option-card-${option.value}`"
        @click="value = option.value"
      >
        <span class="block font-bold text-nc-content-gray">{{ option.label }}</span>
        <span class="block text-bodySm text-nc-content-gray-muted">{{ option.description }}</span>
      </button>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-option-card {
  @apply min-w-0 px-4 py-3 text-left rounded-xl border-1 border-nc-border-gray-medium bg-nc-bg-default cursor-pointer outline-none;

  transition: border-color 0.15s, background-color 0.15s;

  &:hover:not(:disabled):not(.is-on) {
    @apply bg-nc-bg-gray-extralight;
  }

  &:focus-visible {
    @apply shadow-focus;
  }

  &:disabled {
    @apply cursor-not-allowed opacity-60;
  }

  &.is-on {
    @apply border-nc-border-brand bg-nc-bg-brand;
  }
}
</style>
