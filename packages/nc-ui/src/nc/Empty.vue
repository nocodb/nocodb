<script lang="ts" setup>
import type { CSSProperties } from 'vue'

defineProps<{
  description?: string
  imageStyle?: CSSProperties
}>()
</script>

<template>
  <div class="ant-empty ant-empty-normal">
    <div class="ant-empty-image" :style="imageStyle">
      <slot name="image">
        <svg width="64" height="41" viewBox="0 0 64 41" fill="none" aria-hidden="true">
          <ellipse cx="32" cy="34" rx="28" ry="6" class="nc-empty-shadow" />
          <path d="M14 13.5 20.6 5.9A2.5 2.5 0 0 1 22.5 5h19a2.5 2.5 0 0 1 1.9.9L50 13.5" class="nc-empty-line" />
          <path
            d="M14 13.5h9.6c1.4 0 2.4 1 2.4 2.3 0 1.4 1.1 2.7 2.5 2.7h7c1.4 0 2.5-1.3 2.5-2.7 0-1.3 1-2.3 2.4-2.3H50v15a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3v-15Z"
            class="nc-empty-line nc-empty-fill"
          />
        </svg>
      </slot>
    </div>
    <p class="ant-empty-description">
      <slot name="description">{{ description ?? $t('labels.noData') }}</slot>
    </p>
    <div v-if="$slots.default" class="ant-empty-footer"><slot /></div>
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-empty) {
    @apply text-center text-sm text-nc-content-gray-muted;
    margin: 32px 0;
  }

  :where(.ant-empty-image) {
    @apply mb-2;
    height: 40px;

    svg {
      @apply h-full mx-auto;
    }
  }

  :where(.ant-empty-description) {
    @apply m-0;
  }

  :where(.ant-empty-footer) {
    @apply mt-4;
  }
}

.nc-empty-shadow {
  fill: var(--nc-bg-gray-light);
}

.nc-empty-line {
  stroke: var(--nc-border-gray-dark);
}

.nc-empty-fill {
  fill: var(--nc-bg-gray-extralight);
}
</style>
