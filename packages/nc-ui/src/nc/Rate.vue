<script lang="ts" setup>
import { computed, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    value?: number
    count?: number
    disabled?: boolean
    /** Names a star for screen readers, such as "3 of 5" */
    starLabel?: (star: number) => string
  }>(),
  { value: 0, count: 5, starLabel: undefined },
)

const emits = defineEmits<{
  (e: 'update:value', value: number): void
  (e: 'change', value: number): void
}>()

const hovered = ref<number>()

// Clearing leaves the pointer on the star, which must not fill it again
const cleared = ref<number>()

const shown = computed(() => hovered.value ?? props.value)

const set = (value: number) => {
  if (props.disabled) return

  emits('update:value', value)
  emits('change', value)
}

const onClick = (star: number) => {
  hovered.value = undefined
  cleared.value = star === props.value ? star : undefined
  set(cleared.value ? 0 : star)
}

const onHover = (star: number) => {
  if (props.disabled || star === cleared.value) return

  cleared.value = undefined
  hovered.value = star
}

const onLeave = () => {
  hovered.value = undefined
  cleared.value = undefined
}

const onArrow = (e: KeyboardEvent, step: number) => {
  if (props.disabled) return

  const next = Math.min(props.count, Math.max(0, (props.value || 0) + step))
  if (next !== props.value) set(next)
  e.preventDefault()
}
</script>

<template>
  <ul
    class="ant-rate"
    :class="{ 'ant-rate-disabled': disabled }"
    role="radiogroup"
    :tabindex="disabled ? -1 : 0"
    @mouseleave="onLeave"
    @keydown.right="onArrow($event, 1)"
    @keydown.left="onArrow($event, -1)"
  >
    <li
      v-for="star in count"
      :key="star"
      class="ant-rate-star"
      :class="star <= shown ? 'ant-rate-star-full' : 'ant-rate-star-zero'"
    >
      <div
        role="radio"
        tabindex="-1"
        :aria-checked="value >= star"
        :aria-posinset="star"
        :aria-setsize="count"
        :aria-label="starLabel?.(star)"
        @click="onClick(star)"
        @mousemove="onHover(star)"
      >
        <div class="ant-rate-star-second"><slot name="character" :star="star" /></div>
      </div>
    </li>
  </ul>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-rate) {
    @apply inline-block m-0 p-0 list-none outline-none;
    font-size: 20px;
  }

  :where(.ant-rate-star) {
    @apply relative inline-block cursor-pointer;

    &:not(:last-child) {
      @apply mr-2;
    }
  }

  :where(.ant-rate-disabled .ant-rate-star) {
    @apply cursor-default;
  }

  :where(.ant-rate-star-second) {
    @apply select-none transition-colors duration-100;
    color: var(--nc-bg-gray-medium);
  }

  :where(.dark .ant-rate-star-second) {
    color: var(--nc-content-gray-disabled);
  }

  :where(.ant-rate-star-full) .ant-rate-star-second {
    color: inherit;
  }
}
</style>
