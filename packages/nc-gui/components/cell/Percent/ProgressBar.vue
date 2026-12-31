<script setup lang="ts">
import tinycolor from 'tinycolor2'
import type { ProgressBarShape } from 'nocodb-sdk'

interface Props {
  percentage: number
  isShowNumber?: boolean
  precision?: number
  shape?: ProgressBarShape
  circleSize?: number
  /** Fill colour; brand when unset. */
  color?: string | null
}

const props = withDefaults(defineProps<Props>(), {
  precision: 2,
  shape: 'bar',
  circleSize: 18,
})

const cPercentage = computed(() => Math.max(0, Math.min(100, props.percentage)))

const CIRCLE_STROKE_WIDTH = 2

const circleRadius = computed(() => (props.circleSize - CIRCLE_STROKE_WIDTH) / 2)

const circleCenter = computed(() => props.circleSize / 2)

const circleCircumference = computed(() => 2 * Math.PI * circleRadius.value)

const circleDashOffset = computed(() => circleCircumference.value * (1 - cPercentage.value / 100))

const filledTextColor = computed(() =>
  props.color ? tinycolor.mostReadable(props.color, ['#ffffff', '#1f293a']).toHexString() : null,
)

const slots = useSlots()

const slotHasChildren = (name?: string) => {
  return (slots[name ?? 'default']?.()?.length ?? 0) > 0
}
</script>

<template>
  <div
    class="flex flex-col w-full progress-container min-h-[4px]"
    style="align-self: stretch; justify-self: stretch; height: 100%; border-radius: 9999px"
  >
    <div class="progress-bar-input" :class="slotHasChildren() ? 'has-child' : ''">
      <slot></slot>
    </div>
    <div
      class="progress-bar flex items-center gap-2 w-full h-full"
      :class="{ 'min-h-[16px]': isShowNumber, 'px-2': isShowNumber && shape === 'circle' }"
    >
      <template v-if="shape === 'circle'">
        <span
          class="nc-percent-progress-circle inline-flex shrink-0"
          :style="{ width: `${circleSize}px`, height: `${circleSize}px`, transform: 'rotate(-90deg)' }"
        >
          <svg
            :width="circleSize"
            :height="circleSize"
            :viewBox="`0 0 ${circleSize} ${circleSize}`"
            style="shape-rendering: geometricprecision"
          >
            <circle
              class="nc-percent-progress-circle-track"
              :cx="circleCenter"
              :cy="circleCenter"
              :r="circleRadius"
              :stroke-width="1.5"
              fill="transparent"
            />
            <circle
              v-if="cPercentage > 0"
              class="nc-percent-progress-circle-bar"
              :cx="circleCenter"
              :cy="circleCenter"
              :r="circleRadius"
              :stroke-width="CIRCLE_STROKE_WIDTH"
              :stroke-dasharray="circleCircumference"
              :stroke-dashoffset="circleDashOffset"
              :style="color ? { stroke: color } : undefined"
              fill="transparent"
              stroke-linecap="round"
            />
          </svg>
        </span>
        <div class="nc-percent-progress-text text-captionSm text-nc-content-gray-muted">
          {{ `${formatPercentage(percentage, precision)}` }}
        </div>
      </template>
      <template v-else>
        <div
          class="relative flex-1 flex rounded-full overflow-hidden self-center"
          :class="isShowNumber ? 'h-full' : 'h-[6px]'"
          :style="{ '--nc-percent-filled': `${cPercentage}%` }"
        >
          <div
            class="bg-nc-brand-500"
            style="align-self: stretch"
            :style="{ width: `${cPercentage}%`, ...(color && { backgroundColor: color }) }"
          ></div>
          <div
            class="bg-[#e5e5e5] dark:bg-nc-bg-brand-inverted"
            style="align-self: stretch"
            :style="{ width: `${100 - cPercentage}%` }"
          ></div>
          <template v-if="isShowNumber">
            <div class="nc-percent-number absolute inset-0 flex items-center justify-center pointer-events-none">
              <span class="nc-percent-progress-text text-captionSm leading-none text-nc-content-gray">
                {{ `${formatPercentage(percentage, precision)}` }}
              </span>
            </div>
            <div
              class="nc-percent-number nc-percent-number-filled absolute inset-0 flex items-center justify-center pointer-events-none"
              aria-hidden="true"
            >
              <span
                class="nc-percent-progress-text text-captionSm leading-none text-nc-content-inverted-primary"
                :style="filledTextColor ? { color: filledTextColor } : undefined"
              >
                {{ `${formatPercentage(percentage, precision)}` }}
              </span>
            </div>
          </template>
        </div>
        <div v-if="!isShowNumber" class="nc-percent-progress-text text-captionSm text-nc-content-gray-muted">
          {{ `${formatPercentage(percentage, precision)}` }}
        </div>
      </template>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-percent-progress-text {
  font-weight: var(--nc-cell-font-weight, 400);
}

// The number is drawn twice, each copy cut where the fill ends, so it stays readable on both sides.
.nc-percent-number {
  clip-path: inset(0 0 0 var(--nc-percent-filled));

  &.nc-percent-number-filled {
    clip-path: inset(0 calc(100% - var(--nc-percent-filled)) 0 0);
  }
}

.rtl .nc-percent-number {
  clip-path: inset(0 var(--nc-percent-filled) 0 0);

  &.nc-percent-number-filled {
    clip-path: inset(0 0 0 calc(100% - var(--nc-percent-filled)));
  }
}

.progress-container:not(:focus-within):not(:hover) > div.progress-bar-input:not(:focus-within):not(:hover) {
  position: absolute;
  top: 0px;
  max-height: 0px !important;
  overflow-y: hidden;
}
.progress-container:focus-within > div.progress-bar-input.has-child,
.progress-container:hover > div.progress-bar-input.has-child {
  position: relative;
  width: 100%;
  max-height: 100%;
  height: 100%;
  overflow-y: hidden;
  transition: max-height 0.1s ease-in;
}

.progress-container:focus-within:has(div.progress-bar-input.has-child) > div.progress-bar,
.progress-container:hover:has(div.progress-bar-input.has-child) > div.progress-bar {
  visibility: collapse;
  opacity: 0;
  display: none;
  transition: visibility 0.1s ease-out, opacity 0.1s ease-out, display 0.1s allow-discrete;
}

.nc-percent-progress-circle {
  line-height: 0;
}

.nc-percent-progress-circle-track {
  stroke: #e5e5e5;
}

.dark .nc-percent-progress-circle-track {
  stroke: var(--nc-bg-brand-inverted);
}

.nc-percent-progress-circle-bar {
  stroke: var(--color-brand-500);
}
</style>
