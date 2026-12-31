<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    openSelector?: string
    height?: number
  }>(),
  { height: 420 },
)

const stageRef = ref<HTMLElement>()

provide(PopupContainerInj, stageRef)

function isPopupOpen() {
  const popups = stageRef.value?.querySelectorAll<HTMLElement>('.ant-dropdown, .ant-popover') ?? []
  return [...popups].some(
    (el) =>
      !el.classList.contains('ant-dropdown-hidden') &&
      !el.classList.contains('ant-popover-hidden') &&
      getComputedStyle(el).display !== 'none',
  )
}

async function open() {
  if (!props.openSelector) return
  // the Reopen click itself counts as an outside click: let that close land, then open again
  for (let waited = 0; isPopupOpen() && waited < 1000; waited += 50) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  if (isPopupOpen()) return
  stageRef.value?.querySelector<HTMLElement>(props.openSelector)?.click()
}

// Popups flip when they overflow the viewport, so wait for the stage to reach the upper half
useIntersectionObserver(
  stageRef,
  ([entry], observer) => {
    if (!props.openSelector || !entry?.isIntersecting) return
    observer.disconnect()
    setTimeout(open, 150)
  },
  { rootMargin: '0px 0px -50% 0px' },
)

defineExpose({ open })
</script>

<template>
  <div ref="stageRef" class="pg-popup-stage relative" :style="{ minHeight: `${height}px` }">
    <slot />
  </div>
</template>
