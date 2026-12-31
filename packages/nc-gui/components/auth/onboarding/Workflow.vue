<script lang="ts" setup>
import type { OnboardingWorkflow } from '~/composables/useOnboardingProject'
import { WORKFLOW_CARD, layoutOnboardingWorkflow } from '~/utils/onboardingWorkflow'

/** The workflow editor with the steps joining on one by one. Only for show, like the window around it. */
interface Props {
  /** Nothing until NocoAI has made it. */
  workflow?: OnboardingWorkflow
  isBusy?: boolean
}

const props = defineProps<Props>()

const STEP_MS = 520

const MARGIN = 32

const SIDE_MARGIN = 14

/** Two branches side by side still fit a phone. */
const MIN_SCALE = 0.5

const canvasRef = ref<HTMLElement>()

const { width: canvasWidth, height: canvasHeight } = useElementSize(canvasRef)

const reducedMotion = usePreferredReducedMotion()

const shown = ref(0)

const steps = computed(() => props.workflow?.steps ?? [])

const graph = computed(() => layoutOnboardingWorkflow(props.workflow ?? { isLive: false, steps: [], links: [] }))

const isPlaying = computed(() => shown.value < steps.value.length)

/** The step being worked on. */
const current = computed(() => (!props.isBusy && !isPlaying.value ? -1 : shown.value - 1))

const scale = computed(() => {
  const { width, height } = graph.value
  const fit = Math.min((canvasWidth.value - SIDE_MARGIN * 2) / width, (canvasHeight.value - MARGIN * 2) / height)

  return Math.min(1, Math.max(MIN_SCALE, fit))
})

/** Centred when it fits; a longer one follows the newest step down, then goes back to the start. */
const view = computed(() => {
  const { width, cards } = graph.value
  const card = cards[Math.max(0, current.value)]
  const isWide = width * scale.value > canvasWidth.value
  const centre = isWide && card ? card.x + WORKFLOW_CARD.width / 2 : width / 2
  const bottom = card ? (card.y + WORKFLOW_CARD.height) * scale.value : 0
  const y = Math.min(MARGIN, canvasHeight.value - MARGIN * 2 - bottom)

  return { transform: `translate(${canvasWidth.value / 2 - centre * scale.value}px, ${y}px) scale(${scale.value})` }
})

const { pause, resume } = useIntervalFn(
  () => {
    if (isPlaying.value) shown.value += 1
    else pause()
  },
  STEP_MS,
  { immediate: false },
)

watch(
  () => steps.value.length,
  (count) => {
    if (reducedMotion.value === 'reduce') {
      shown.value = count
      return
    }

    shown.value = Math.min(count, Math.max(1, shown.value))
    resume()
  },
  { immediate: true },
)
</script>

<template>
  <div class="nc-ob-flow">
    <div class="nc-ob-flow-bar">
      <span class="nc-ob-flow-tab"><GeneralIcon icon="ncAutomation" />{{ $t('labels.onboarding.workflowEditor') }}</span>
      <template v-if="workflow?.isLive">
        <span class="nc-ob-flow-state nc-ob-flow-live">{{ $t('labels.live') }}</span>
        <i class="nc-ob-flow-switch nc-ob-flow-switch-on" />
      </template>
      <template v-else>
        <span class="nc-ob-flow-state">{{ $t('labels.workflow.status.paused') }}</span>
        <i class="nc-ob-flow-switch" />
      </template>
    </div>

    <div ref="canvasRef" class="nc-ob-flow-canvas">
      <!-- NocoAI is still writing the first step. -->
      <div v-if="!steps.length" class="nc-ob-flow-ghost"><i /><u /></div>

      <div v-else class="nc-ob-flow-graph" :style="view">
        <svg :width="graph.width" :height="graph.height">
          <template v-for="(line, i) of graph.lines" :key="i">
            <path v-if="line.to < shown" :d="line.path" pathLength="1" />
          </template>
        </svg>

        <template v-for="({ step, x, y }, i) of graph.cards" :key="i">
          <div
            v-if="i < shown"
            class="nc-ob-flow-card"
            :class="{ 'nc-ob-flow-now': i === current }"
            :style="{ left: `${x}px`, top: `${y}px` }"
          >
            <span class="nc-ob-flow-icon" :class="`nc-ob-flow-${step.tint ?? 'neutral'}`">
              <GeneralIcon :icon="step.icon ?? (i ? 'ncAutomation' : 'ncZap')" />
            </span>
            <div>
              <b>{{ step.title }}</b>
              <small v-if="step.kind && step.kind !== step.title">{{ step.kind }}</small>
            </div>
          </div>
        </template>

        <template v-for="(line, i) of graph.lines" :key="i">
          <span
            v-if="line.label && line.to < shown"
            class="nc-ob-flow-label"
            :style="{ left: `${line.labelX}px`, top: `${line.labelY}px` }"
          >
            {{ line.label.charAt(0).toUpperCase() + line.label.slice(1) }}
          </span>
        </template>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-ob-flow {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.nc-ob-flow-bar {
  display: flex;
  flex: none;
  gap: 10px;
  align-items: center;
  height: 48px;
  padding: 0 16px 0 8px;
  background: #fff;
  border-bottom: 1px solid #e7e7e9;
}

.nc-ob-flow-tab {
  display: flex;
  gap: 8px;
  align-items: center;
  height: 32px;
  padding: 0 12px;
  margin-right: auto;
  color: #36f;
  background: #f0f3ff;
  border-radius: 8px;
}

.nc-ob-flow-state {
  padding: 2px 8px;
  line-height: 20px;
  color: #6a7184;
  background: #f4f4f5;
  border-radius: 6px;
}

.nc-ob-flow-live {
  color: #17803d;
  background: #d4f7e0;
}

.nc-ob-flow-switch {
  display: grid;
  width: 28px;
  height: 16px;
  padding: 2px;
  background: #d5d5d9;
  border-radius: 8px;

  &::before {
    display: block;
    width: 12px;
    height: 12px;
    content: '';
    background: #fff;
    border-radius: 50%;
  }

  &.nc-ob-flow-switch-on {
    justify-items: end;
    background: #36f;
  }
}

.nc-ob-flow-canvas {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: #fff radial-gradient(circle, #d5d5d9 1px, transparent 1.2px) 0 0 / 20px 20px;
}

.nc-ob-flow-graph {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;

  > svg {
    display: block;
    width: auto;
    height: auto;
    overflow: visible;
  }

  path {
    fill: none;
    stroke: #b1b5c0;
    stroke-width: 1.5;
    stroke-dasharray: 1;
  }
}

.nc-ob-flow-card,
.nc-ob-flow-ghost {
  position: absolute;
  display: flex;
  gap: 12px;
  align-items: center;
  width: 308px;
  height: 64px;
  padding: 0 14px;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 8%), 0 1px 3px rgb(0 0 0 / 6%);
}

.nc-ob-flow-card {
  transition: box-shadow 0.25s;

  div {
    display: grid;
    min-width: 0;
  }

  b,
  small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  b {
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
    color: #101015;
  }

  small {
    font-size: 12px;
    font-weight: 500;
    line-height: 18px;
    color: #6a7184;
  }
}

.nc-ob-flow-now {
  box-shadow: 0 0 0 2.5px #fff, 0 0 0 4px #36f, 0 8px 24px rgb(51 102 255 / 18%);
}

.nc-ob-flow-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
}

// The editor's own tile colours in its light theme.
.nc-ob-flow-neutral {
  color: #4a5268;
  background: #f4f4f5;
}

.nc-ob-flow-purple {
  color: #4b177b;
  background: #e5d4f5;
}

.nc-ob-flow-orange {
  color: #c86827;
  background: #fee6d6;
}

.nc-ob-flow-pink {
  color: #972377;
  background: #fed8f4;
}

.nc-ob-flow-blue {
  color: #207399;
  background: #d7f2ff;
}

.nc-ob-flow-green {
  color: #17803d;
  background: #d4f7e0;
}

.nc-ob-flow-label {
  position: absolute;
  padding: 0 6px;
  font-size: 12px;
  font-weight: 500;
  line-height: 20px;
  color: #4a5268;
  white-space: nowrap;
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 8%);
  translate: -50% -50%;
}

.nc-ob-flow-ghost {
  top: 32px;
  left: 50%;
  border: 1px dashed #9aa2af;
  box-shadow: none;
  translate: -50% 0;

  i {
    width: 28px;
    height: 28px;
    background: #eeeff2;
    border-radius: 8px;
  }

  u {
    width: 55%;
    height: 10px;
    background: #eeeff2;
    border-radius: 5px;
  }
}

@media (max-width: 640px) {
  .nc-ob-flow-ghost {
    max-width: calc(100% - 32px);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .nc-ob-flow-graph {
    transition: transform 0.5s cubic-bezier(0.2, 0.9, 0.25, 1);
  }

  .nc-ob-flow-card {
    animation: nc-ob-flow-card 0.35s backwards 0.18s cubic-bezier(0.2, 0.9, 0.25, 1);
  }

  .nc-ob-flow-label {
    animation: nc-ob-flow-card 0.3s backwards 0.3s;
  }

  .nc-ob-flow-graph path {
    animation: nc-ob-flow-line 0.3s backwards ease-out;
  }

  .nc-ob-flow-ghost {
    animation: nc-ob-flow-ghost 1.4s infinite alternate ease-in-out;
  }

  @keyframes nc-ob-flow-card {
    from {
      opacity: 0;
      scale: 0.94;
    }
  }

  @keyframes nc-ob-flow-line {
    from {
      stroke-dashoffset: 1;
    }
  }

  @keyframes nc-ob-flow-ghost {
    to {
      opacity: 0.5;
    }
  }
}
</style>
