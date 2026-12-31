<script lang="ts" setup>
import { computed } from 'vue'

export interface GeneralLoaderProps {
  size?: 'small' | 'medium' | 'large' | 'xlarge' | 'regular' | number
  loaderClass?: string
}

const props = withDefaults(defineProps<GeneralLoaderProps>(), {
  size: 'medium',
})

const sizes = { small: 12, medium: 14, regular: 16, large: 20, xlarge: 30 }

const px = computed(() => (typeof props.size === 'number' ? props.size : sizes[props.size]) || sizes.medium)
</script>

<template>
  <div class="nc-loader ant-spin ant-spin-spinning" role="status" aria-busy="true">
    <svg :class="loaderClass" :width="px" :height="px" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.75" opacity="0.2" />
      <path d="M14.5 8A6.5 6.5 0 0 0 8 1.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
    </svg>
  </div>
</template>

<style lang="scss" scoped>
@layer nc-components {
  // No specificity, so utilities such as `hidden` win
  :where(.nc-loader) {
    display: inline-flex;
    align-items: center;
    color: var(--nc-content-brand);

    svg {
      flex: none;
      animation: nc-loader-spin 0.7s linear infinite;
    }
  }
}

@keyframes nc-loader-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
