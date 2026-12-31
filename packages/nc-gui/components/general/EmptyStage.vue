<script setup lang="ts">
/** A page with nothing in it yet: a heading over a drawing of what will be here, rising from the bottom edge. */
interface Props {
  icon: IconMapKey
  eyebrow: string
  title: string
  body: string
  /** `ai` for what NocoAI builds. */
  tone?: 'ai' | 'brand'
}

withDefaults(defineProps<Props>(), {
  tone: 'brand',
})
</script>

<template>
  <div class="nc-empty-stage" :class="`nc-empty-stage-${tone}`">
    <div class="flex-none flex flex-col items-center gap-3 px-8 pt-14 text-center">
      <span class="nc-empty-stage-eyebrow">
        <GeneralIcon :icon="icon" class="w-3.5 h-3.5" />
        {{ eyebrow }}
      </span>

      <h1 class="nc-empty-stage-title">{{ title }}</h1>

      <p class="m-0 max-w-[560px] text-[16px] leading-6 text-nc-content-gray-subtle2">{{ body }}</p>

      <div v-if="$slots.default" class="flex flex-col items-center gap-4 mt-3">
        <slot />
      </div>
    </div>

    <div v-if="$slots.stage" class="nc-empty-stage-band xs:hidden">
      <div class="nc-empty-stage-frame">
        <slot name="stage" />
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.nc-empty-stage {
  @apply h-full w-full flex flex-col overflow-hidden bg-nc-bg-default;
}

.nc-empty-stage-eyebrow {
  @apply inline-flex items-center gap-1.5 h-[26px] px-2.5 rounded-full font-semibold text-nc-content-brand bg-nc-bg-brand;
  font-size: 12px;
}

.nc-empty-stage-title {
  @apply m-0 font-bold text-nc-content-gray;
  font-size: 40px;
  line-height: 48px;
  letter-spacing: -0.02em;
  text-wrap: balance;
}

// Full width; the drawing inside is cropped by the page's bottom edge.
.nc-empty-stage-band {
  @apply flex-1 min-h-[220px] mt-10 flex items-end justify-center px-6 pt-9 bg-nc-bg-brand;
}

.nc-empty-stage-frame {
  @apply w-full max-w-[1180px] h-full overflow-hidden border-1 border-b-0 border-nc-border-gray-medium bg-nc-bg-default;
  border-radius: 12px 12px 0 0;
  box-shadow: 0 16px 36px -16px rgba(20, 30, 70, 0.3);
}

.nc-empty-stage-ai {
  .nc-empty-stage-eyebrow {
    @apply text-nc-content-purple-dark bg-nc-bg-purple-light;
  }

  .nc-empty-stage-band {
    @apply bg-nc-bg-purple-light;
  }
}

@media (max-width: 640px) {
  .nc-empty-stage-title {
    font-size: 28px;
    line-height: 36px;
  }
}
</style>
