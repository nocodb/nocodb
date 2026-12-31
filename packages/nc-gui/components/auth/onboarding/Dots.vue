<script lang="ts" setup>
/** The website's moving dot grid. A press sends a ripple through it. */
const SPACING = 20

const RIPPLE_MS = 1500

const canvasRef = ref<HTMLCanvasElement>()

const isStill = useMediaQuery('(prefers-reduced-motion: reduce)')

let ripples: { x: number; y: number; at: number }[] = []

function draw(now: number) {
  const canvas = canvasRef.value
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return

  const { clientWidth: width, clientHeight: height } = canvas
  const ratio = window.devicePixelRatio || 1

  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
  }

  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)

  ripples = ripples.filter(({ at }) => now - at < RIPPLE_MS)

  for (let y = SPACING / 2; y < height; y += SPACING) {
    for (let x = SPACING / 2; x < width; x += SPACING) {
      const swell = 0.5 + 0.5 * Math.sin((now / 1000) * 1.1 + x * 0.012 - y * 0.016)

      let heat = 0
      for (const ripple of ripples) {
        const age = now - ripple.at
        const distance = Math.abs(Math.hypot(x - ripple.x, y - ripple.y) - age * 0.95)
        if (distance < 80) heat = Math.max(heat, (1 - distance / 80) * (1 - age / RIPPLE_MS))
      }

      ctx.fillStyle =
        heat > 0.05 ? `rgba(67, 81, 232, ${Math.min(1, 0.35 + heat)})` : `rgba(178, 180, 190, ${0.27 + swell * 0.48})`
      ctx.beginPath()
      ctx.arc(x, y, 1.3 + swell * 0.5 + heat * 2.6, 0, 7)
      ctx.fill()
    }
  }
}

const { pause, resume } = useRafFn(({ timestamp }) => draw(timestamp), { immediate: false })

/** From a point in the window. */
function ripple(x: number, y: number) {
  const box = canvasRef.value?.getBoundingClientRect()
  if (!box || isStill.value) return

  ripples.push({ x: x - box.left, y: y - box.top, at: performance.now() })
}

useResizeObserver(canvasRef, () => {
  if (isStill.value) draw(0)
})

watch(isStill, (still) => (still ? pause() : resume()), { immediate: true })

defineExpose({ ripple })
</script>

<template>
  <canvas ref="canvasRef" class="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true" />
</template>
