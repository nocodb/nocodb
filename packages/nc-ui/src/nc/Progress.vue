<script lang="ts" setup>
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    percent?: number
    type?: 'line' | 'circle'
    size?: 'default' | 'small'
    strokeColor?: string
    trailColor?: string
    showInfo?: boolean
    /** Circle only: diameter in pixels */
    width?: number
    /** Line: height in pixels. Circle: thickness as a percentage of the width */
    strokeWidth?: number
  }>(),
  {
    percent: 0,
    type: 'line',
    size: 'default',
    strokeColor: 'var(--nc-fill-primary)',
    trailColor: 'var(--nc-bg-gray-medium)',
    showInfo: true,
    width: 120,
    strokeWidth: undefined,
  },
)

const value = computed(() => Math.min(100, Math.max(0, Number(props.percent) || 0)))

const lineHeight = computed(() => `${props.strokeWidth ?? (props.size === 'small' ? 6 : 8)}px`)

const thickness = computed(() => props.strokeWidth ?? 6)

const radius = computed(() => 50 - thickness.value / 2)

const length = computed(() => 2 * Math.PI * radius.value)
</script>

<template>
  <div
    class="ant-progress"
    :class="[`ant-progress-${type}`, `ant-progress-${size}`, { 'ant-progress-show-info': showInfo }]"
    role="progressbar"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="Math.round(value)"
  >
    <template v-if="type === 'line'">
      <div class="ant-progress-outer">
        <div class="ant-progress-inner" :style="{ backgroundColor: trailColor }">
          <div class="ant-progress-bg" :style="{ width: `${value}%`, height: lineHeight, background: strokeColor }" />
        </div>
      </div>
      <span v-if="showInfo" class="ant-progress-text">{{ Math.round(value) }}%</span>
    </template>

    <div v-else class="ant-progress-inner" :style="{ width: `${width}px`, height: `${width}px` }">
      <svg viewBox="0 0 100 100" class="ant-progress-circle" aria-hidden="true">
        <circle cx="50" cy="50" :r="radius" fill="none" :stroke="trailColor" :stroke-width="thickness" />
        <circle
          v-if="value > 0"
          cx="50"
          cy="50"
          :r="radius"
          class="ant-progress-circle-path"
          fill="none"
          :style="{ stroke: strokeColor }"
          :stroke-width="thickness"
          stroke-linecap="round"
          :stroke-dasharray="`${(length * value) / 100} ${length}`"
          transform="rotate(-90 50 50)"
        />
      </svg>
      <span v-if="showInfo" class="ant-progress-text">{{ Math.round(value) }}%</span>
    </div>
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-progress) {
    @apply inline-block text-sm text-nc-content-gray;
  }

  :where(.ant-progress-line) {
    @apply relative w-full;
  }

  :where(.ant-progress-small) {
    @apply text-xs;
  }

  :where(.ant-progress-line.ant-progress-show-info) {
    @apply flex items-center gap-2;
  }

  :where(.ant-progress-outer) {
    @apply inline-block w-full;
  }
}

.ant-progress-show-info .ant-progress-outer {
  @apply mr-0 pr-0 flex-1 min-w-0;
}
@layer nc-components {
  :where(.ant-progress-line .ant-progress-inner) {
    @apply relative block w-full overflow-hidden rounded-full;
  }

  :where(.ant-progress-bg) {
    @apply rounded-full transition-all duration-300;
  }

  :where(.ant-progress-circle .ant-progress-inner) {
    @apply relative inline-block align-middle;
  }

  :where(.ant-progress-text) {
    @apply flex-none tabular-nums leading-none;
  }

  :where(.ant-progress-circle) .ant-progress-text {
    @apply absolute inset-0 flex items-center justify-center;
  }
}
</style>
