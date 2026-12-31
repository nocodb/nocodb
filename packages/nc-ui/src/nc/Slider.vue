<script lang="ts" setup>
import { computed, ref } from 'vue'

type SliderValue = number | [number, number]

const props = withDefaults(
  defineProps<{
    value?: SliderValue
    min?: number
    max?: number
    step?: number
    range?: boolean
    disabled?: boolean
  }>(),
  { value: undefined, min: 0, max: 100, step: 1 },
)

const emits = defineEmits<{
  (e: 'update:value', value: any): void
  (e: 'change', value: any): void
}>()

const trackRef = ref<HTMLElement>()

const values = computed<number[]>(() =>
  props.range
    ? (props.value as number[] | undefined) ?? [props.min, props.min]
    : [(props.value as number | undefined) ?? props.min],
)

const percent = (value: number) => ((value - props.min) / (props.max - props.min || 1)) * 100

const start = computed(() => (props.range ? percent(Math.min(...values.value)) : 0))

const end = computed(() => percent(Math.max(...values.value)))

const snap = (value: number) => {
  const decimals = String(props.step).split('.')[1]?.length ?? 0
  const stepped = Math.round((value - props.min) / props.step) * props.step + props.min

  return Number(Math.min(props.max, Math.max(props.min, stepped)).toFixed(decimals))
}

const dragging = ref<number>()

const focusHandle = (index: number) =>
  trackRef.value?.querySelectorAll<HTMLElement>('[role="slider"]')[index]?.focus({ preventScroll: true })

const set = (index: number, value: number) => {
  const next = [...values.value]
  next[index] = snap(value)
  if (next[index] === values.value[index]) return

  const moved = next[index]
  const result = props.range ? next.sort((a, b) => a - b) : next[0]
  emits('update:value', result)
  emits('change', result)

  // Past the other handle, the two trade places
  const movedTo = next.indexOf(moved)
  if (movedTo === index) return
  if (dragging.value !== undefined) dragging.value = movedTo
  focusHandle(movedTo)
}

const valueAt = (e: PointerEvent) => {
  const { left, width } = trackRef.value!.getBoundingClientRect()
  const ratio = (e.clientX - left) / (width || 1)
  const isRtl = getComputedStyle(trackRef.value!).direction === 'rtl'

  return props.min + (isRtl ? 1 - ratio : ratio) * (props.max - props.min)
}

const onPointerdown = (e: PointerEvent) => {
  if (props.disabled || e.button) return

  const value = valueAt(e)
  const distances = values.value.map((v) => Math.abs(v - value))
  dragging.value = distances.indexOf(Math.min(...distances))
  trackRef.value?.setPointerCapture(e.pointerId)
  focusHandle(dragging.value)
  e.preventDefault()
  set(dragging.value, value)
}

const onPointermove = (e: PointerEvent) => {
  if (dragging.value !== undefined) set(dragging.value, valueAt(e))
}

const onKeydown = (e: KeyboardEvent, index: number) => {
  if (props.disabled) return

  const steps: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }
  const current = values.value[index]

  if (e.key === 'Home') set(index, props.min)
  else if (e.key === 'End') set(index, props.max)
  else if (steps[e.key]) set(index, current! + steps[e.key]! * props.step)
  else return

  e.preventDefault()
}
</script>

<template>
  <div
    ref="trackRef"
    class="ant-slider"
    :class="{ 'ant-slider-disabled': disabled }"
    @pointerdown="onPointerdown"
    @pointermove="onPointermove"
    @pointerup="dragging = undefined"
    @pointercancel="dragging = undefined"
  >
    <div class="ant-slider-rail" />
    <div class="ant-slider-track" :style="{ insetInlineStart: `${start}%`, width: `${end - start}%` }" />
    <div
      v-for="(value, index) in values"
      :key="index"
      class="ant-slider-handle"
      role="slider"
      :tabindex="disabled ? -1 : 0"
      :aria-valuemin="min"
      :aria-valuemax="max"
      :aria-valuenow="value"
      :aria-disabled="disabled || undefined"
      :style="{ insetInlineStart: `${percent(value)}%` }"
      @keydown="onKeydown($event, index)"
    />
  </div>
</template>

<style lang="scss" scoped>
.ant-slider {
  @apply relative cursor-pointer select-none;
  height: 12px;
  margin: 10px 6px;
  touch-action: none;
}

.ant-slider-rail,
.ant-slider-track {
  @apply absolute rounded-full;
  top: 4px;
  height: 4px;
}

.ant-slider-rail {
  @apply w-full bg-nc-bg-gray-medium;
}

.ant-slider .ant-slider-track {
  @apply bg-nc-fill-primary;
}

.ant-slider .ant-slider-handle {
  @apply absolute m-0 rounded-full bg-white border-1 border-nc-border-gray-dark shadow-sm outline-none;
  top: -1px;
  width: 14px;
  height: 14px;
  transform: translateX(-50%);

  &:focus-visible {
    @apply shadow-focus;
  }
}

.rtl .ant-slider .ant-slider-handle {
  transform: translateX(50%);
}

.ant-slider-disabled {
  @apply cursor-not-allowed opacity-50;
}
</style>
