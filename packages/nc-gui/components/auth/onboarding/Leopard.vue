<script lang="ts" setup>
import type { Accessory } from '~/lib/leopard/wardrobe'
import type { Outfit, Pose, Stance } from '~/lib/leopard/rig'

interface Props {
  pose: Partial<Pose>
  outfit?: Outfit
  wear?: Accessory[]
  /** Set when he leans on something; whoever draws it draws his paws over its edge. */
  stance?: Stance
}

const props = withDefaults(defineProps<Props>(), {
  outfit: 'tee',
  wear: () => [],
})

const svgRef = ref<SVGSVGElement>()

const state = reactive({ pose: props.pose, outfit: props.outfit, wear: props.wear, stance: props.stance })

const isStill = useMediaQuery('(prefers-reduced-motion: reduce)')

// The drawing is ~60 KB, so it loads apart from the page.
let leopard: ReturnType<typeof import('~/lib/leopard/render')['createLeopard']> | undefined

let isGone = false

const clampUnit = (value: number) => Math.max(-1, Math.min(1, value))

function talk(ms: number) {
  leopard?.talk(ms)
}

watchEffect(() => {
  state.pose = props.pose
  state.outfit = props.outfit
  state.wear = props.wear
  state.stance = props.stance
})

useEventListener('pointermove', (event: PointerEvent) => {
  const box = svgRef.value?.getBoundingClientRect()
  if (!box) return

  leopard?.look(
    clampUnit((event.clientX - box.left - box.width * 0.47) / 420),
    clampUnit((event.clientY - box.top - box.height * 0.28) / 360),
  )
})

onMounted(async () => {
  const { createLeopard } = await import('~/lib/leopard/render')
  if (isGone || !svgRef.value) return

  leopard = createLeopard(svgRef.value, toRaw(state), { isStill: isStill.value })
})

onBeforeUnmount(() => {
  isGone = true
  leopard?.stop()
})

defineExpose({ talk })
</script>

<template>
  <svg ref="svgRef" viewBox="650 300 1400 2000" class="h-full block overflow-visible" aria-hidden="true" />
</template>
