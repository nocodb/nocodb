<script lang="ts" setup>
import type { Accessory } from '~/lib/leopard/wardrobe'
import type { Outfit, Pose, Stance } from '~/lib/leopard/rig'

/** The desk the leopard leans on: his headline above it, whatever the step needs on it. */
interface Props {
  headline: string
  pose: Partial<Pose>
  stance?: Stance
  outfit?: Outfit
  wear?: Accessory[]
  /** What the headline says is still going on: its full stop becomes moving dots. */
  isBusy?: boolean
  /** The desk has risen into the project and he peeks over it. */
  isRaised?: boolean
}

const props = withDefaults(defineProps<Props>(), { stance: 'down' })

/** Where each paw rests, in the leopard's units: on the desk, and on the project he peeks over. */
const PAWS = {
  desk: ['translate(908 1640)', 'translate(1692 1640)'],
  project: ['translate(960 1067) scale(0.85)', 'translate(1620 1067) scale(0.85)'],
}

const CONFETTI = ['#4351e8', '#ee215d', '#ffe36b']

const words = computed(() => (props.isBusy ? props.headline.replace(/\.$/, '') : props.headline).split(' '))

const isStill = useMediaQuery('(prefers-reduced-motion: reduce)')

const desk = ref<HTMLElement>()

const headlineRef = ref<HTMLElement>()

const leopardRef = ref<{ talk: (ms: number) => void }>()

const dotsRef = ref<{ ripple: (x: number, y: number) => void }>()

const look = ref({ x: 0, y: 0 })

function onPointerMove(event: PointerEvent) {
  look.value = { x: (event.clientX / window.innerWidth) * 2 - 1, y: (event.clientY / window.innerHeight) * 2 - 1 }
}

function focusHeadline() {
  headlineRef.value?.focus({ preventScroll: true })
}

function ripple(x: number, y: number) {
  dotsRef.value?.ripple(x, y)
}

function celebrate() {
  const scene = desk.value?.parentElement
  if (!desk.value || !scene || isStill.value) return

  for (let i = 0; i < 34; i++) {
    const bit = document.createElement('b')
    bit.className = 'nc-ob-confetti'
    bit.style.background = CONFETTI[i % CONFETTI.length]!
    bit.style.top = `${desk.value.offsetTop}px`
    scene.append(bit)

    const x = (Math.random() - 0.5) * Math.min(900, scene.clientWidth)
    const y = -60 - Math.random() * 130

    bit.animate(
      [
        { transform: 'none', opacity: 1 },
        { transform: `translate(${x * 0.7}px, ${y}px) rotate(200deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${x}px, 140px) rotate(520deg)`, opacity: 0 },
      ],
      { duration: 1300 + Math.random() * 600, easing: 'cubic-bezier(.2,.7,.5,1)', fill: 'both' },
    ).onfinish = () => bit.remove()
  }
}

watch(
  () => props.headline,
  (text) => leopardRef.value?.talk(260 + text.length * 28),
)

defineExpose({ desk, focusHeadline, ripple, celebrate })
</script>

<template>
  <div
    class="nc-ob"
    :class="{ 'nc-ob-step-build': isRaised }"
    :style="{ '--look-x': look.x, '--look-y': look.y }"
    @pointermove="onPointerMove"
  >
    <AuthOnboardingDots ref="dotsRef" />

    <header class="nc-ob-header">
      <span class="nc-ob-logo"><GeneralIcon icon="nocodb1" class="w-7 h-7" /></span>
      <slot name="header" />
    </header>

    <h1 ref="headlineRef" :key="headline" class="nc-ob-headline" tabindex="-1" aria-live="polite" :aria-label="headline">
      <template v-for="(word, i) of words" :key="i">
        <span aria-hidden="true" :style="{ '--i': i }">
          {{ word }}<template v-if="isBusy && i === words.length - 1"><i v-for="dot of 3" :key="dot">.</i></template>
        </span>
        {{ ' ' }}
      </template>
    </h1>

    <div class="nc-ob-stage">
      <slot name="stage" />

      <div class="nc-ob-leopard">
        <AuthOnboardingLeopard ref="leopardRef" :pose="pose" :stance="stance" :outfit="outfit" :wear="wear" />
      </div>

      <svg class="nc-ob-paws" viewBox="650 300 1400 2000" aria-hidden="true">
        <g v-for="(at, i) of isRaised ? PAWS.project : PAWS.desk" :key="i" :transform="at">
          <g class="nc-ob-paw" :class="{ 'nc-ob-paw-up': i === 1 && stance === 'wave' }">
            <g class="nc-ob-paw-tap">
              <path class="nc-ob-paw-shadow" d="M-108 62C-112 128 112 128 108 62Z" />
              <path
                d="M-104 -34C-126 6 -128 56 -112 84C-96 108 -56 108 -40 88C-26 112 26 112 40 88C56 108 96 108 112 84C128 56 126 6 104 -34C66 -66 -66 -66 -104 -34Z"
                fill="#fefefe"
              />
              <path d="M-40 88V38M40 88V38" fill="none" />
            </g>
          </g>
        </g>
      </svg>
    </div>

    <div ref="desk" class="nc-ob-desk">
      <slot />
    </div>
  </div>
</template>

<style src="../../../assets/style/geist/geist.css"></style>

<style lang="scss">
// The website's typeface. The app's own is Inter.
.nc-ob,
.nc-ob * {
  font-family: Geist, Inter, sans-serif;
}

// Dealt out by the parent, worn by children too, so not scoped.
@media (prefers-reduced-motion: no-preference) {
  .nc-ob-pop {
    animation: nc-ob-pop 0.46s backwards cubic-bezier(0.3, 1.7, 0.5, 1);

    @for $i from 1 through 9 {
      &:nth-child(#{$i}) {
        animation-delay: #{100 + $i * 38}ms;
      }
    }
  }

  @keyframes nc-ob-pop {
    from {
      opacity: 0;
      translate: 0 70px;
      scale: 0.8;
    }
  }
}

// Every action in the scene: a key that lifts on hover and presses down.
.nc-ob-cta {
  position: relative;
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: center;
  padding: 0 24px;
  font-size: 19px;
  font-weight: 700;
  color: var(--ink);
  white-space: nowrap;
  background: #fff;
  border: var(--border) solid var(--ink);
  border-radius: 18px;
  box-shadow: 0 var(--lift) 0 var(--ink);
  transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.18s, background 0.18s;

  .nc-ob-cta-arrow {
    flex: none;
    transition: translate 0.18s;
  }

  @media (hover: hover) {
    &:hover {
      box-shadow: 0 calc(var(--lift) * 1.8) 0 var(--ink);
      transform: translateY(calc(var(--lift) * -0.8));
    }

    &:hover .nc-ob-cta-arrow {
      translate: 5px 0;
    }
  }

  &:active {
    box-shadow: 0 0 0 var(--ink);
    transform: translateY(var(--lift));
  }
}

// Reaches down to where the key was, so lifting it doesn't take it out from under the pointer.
@media (hover: hover) {
  .nc-ob-cta:hover::after,
  .nc-ob-tile:hover::after {
    position: absolute;
    inset: 0 0 calc(var(--lift) * -2);
    content: '';
  }
}

.nc-ob-cta-primary {
  font-size: 21px;
  color: #fff;
  background: var(--accent);
}

.nc-ob-starter.nc-ob-cta {
  white-space: normal;
}

.nc-ob-confetti {
  position: absolute;
  left: 50%;
  z-index: 4;
  width: 12px;
  height: 16px;
  pointer-events: none;
  border: 2px solid var(--ink);
  border-radius: 3px;
}
</style>

<style lang="scss" scoped>
// The website's look, with its own fixed palette: the same in light and dark.
.nc-ob {
  --ink: #0f1013;
  --sub: #4a4c52;
  --accent: #4351e8;
  --hover: #eceefd;
  --border: 1.5px;
  --lift: 3px;
  // The dark theme forces this onto every input's text, and the inputs here stay white.
  --rgb-color-gray-800: 15, 16, 19;

  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: var(--ink);
  background: #fff;

  button:focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
}

.nc-ob-header {
  position: relative;
  z-index: 3;
  display: flex;
  flex: none;
  gap: 8px;
  align-items: center;
  min-height: 80px;
  padding: 18px 24px;
  font-size: 16px;
  font-weight: 700;
}

.nc-ob-logo {
  display: grid;
  flex: none;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-right: 4px;
  background: #fff;
  border: var(--border) solid var(--ink);
  border-radius: 12px;
}

.nc-ob-headline {
  position: relative;
  z-index: 1;
  flex: none;
  padding: 0 20px;
  margin: 0;
  font-size: clamp(32px, min(5.2vw, 9vh), 76px);
  font-weight: 500;
  line-height: 1.12;
  color: var(--ink);
  text-align: center;
  text-wrap: balance;
  letter-spacing: -0.045em;
  outline: 0;

  span {
    display: inline-block;
  }

  i {
    font-style: normal;
  }
}

.nc-ob-stage {
  position: relative;
  flex: 1;
  min-height: 110px;
  margin-top: 14px;
}

.nc-ob-leopard,
.nc-ob-paws {
  position: absolute;
  bottom: 0;
  left: 50%;
  aspect-ratio: 1400 / 2000;
  height: min(152%, 56vw, 720px);
  transform: translate(-46%, 33%);
}

// His arms go down behind the desk and his paws come over its front edge.
.nc-ob-paws {
  z-index: 3;
  overflow: visible;
  pointer-events: none;

  path {
    stroke: #010101;
    stroke-width: 22;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .nc-ob-paw-shadow {
    fill: rgb(15 16 40 / 20%);
    stroke: none;
  }
}

.nc-ob-paw,
.nc-ob-paw-tap {
  transform-origin: 50% 0;
  transform-box: fill-box;
}

.nc-ob-paw-up {
  opacity: 0;
  translate: 0 -110px;
}

.nc-ob-desk {
  position: relative;
  z-index: 2;
  flex: none;
  overflow: hidden;
  background: #fff;
  border-top: var(--border) solid var(--ink);

  // The edge's thickness.
  &::before {
    position: absolute;
    inset: 0 0 auto;
    height: 12px;
    content: '';
    background: #eceef4;
    border-bottom: 1px solid rgb(15 16 40 / 12%);
  }
}

// The desk rises into the project and he peeks over it.
.nc-ob-step-build {
  .nc-ob-header {
    position: absolute;
  }

  .nc-ob-headline {
    padding-top: 8px;
    margin-top: 28px;
    font-size: clamp(24px, 2.8vw, 36px);
  }

  .nc-ob-stage {
    flex: 0 0 138px;
    min-height: 0;
  }

  .nc-ob-leopard,
  .nc-ob-paws {
    height: 360px;
    transform: translate(-46%, 61.6%);
  }

  .nc-ob-desk {
    flex: 1;
    min-height: 0;
    margin: 0 clamp(0px, 3vw, 48px);
    border: calc(var(--border) + 1px) solid var(--ink);
    border-bottom: 0;
    border-radius: 18px 18px 0 0;

    &::before {
      display: none;
    }
  }
}

@media (max-width: 640px) {
  .nc-ob-header {
    min-height: 68px;
    padding: 12px 16px;
  }

  .nc-ob:not(.nc-ob-step-build) {
    .nc-ob-leopard,
    .nc-ob-paws {
      height: min(152%, 120vw);
    }
  }
}

// No room for the headline beside what the header holds.
@media (max-width: 900px) {
  .nc-ob-step-build {
    .nc-ob-header {
      position: relative;
    }

    .nc-ob-headline {
      margin-top: 0;
    }
  }
}

// Too short for all of it: the choices come first, and the page scrolls if they still don't fit.
@media (max-height: 760px) {
  .nc-ob:not(.nc-ob-step-build) {
    overflow: hidden auto;

    .nc-ob-stage {
      min-height: 84px;
    }
  }
}

@media (max-height: 480px) {
  .nc-ob-header {
    min-height: 60px;
    padding-block: 8px;
  }

  .nc-ob:not(.nc-ob-step-build) {
    .nc-ob-stage {
      flex: 1 0 14px;
      min-height: 0;

      > * {
        display: none;
      }
    }

    .nc-ob-desk {
      flex-grow: 1;
    }
  }

  .nc-ob-headline {
    font-size: 26px;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .nc-ob-headline span {
    animation: nc-ob-word 0.38s backwards cubic-bezier(0.3, 1.7, 0.5, 1);
    animation-delay: calc(80ms + var(--i) * 45ms);
  }

  .nc-ob-headline i {
    animation: nc-ob-dot 1.4s infinite both;

    &:nth-of-type(2) {
      animation-delay: 0.2s;
    }

    &:nth-of-type(3) {
      animation-delay: 0.4s;
    }
  }

  .nc-ob-leopard {
    animation: nc-ob-rise 0.62s 0.12s backwards cubic-bezier(0.3, 1.7, 0.5, 1);
  }

  .nc-ob-paw {
    transition: translate 0.28s cubic-bezier(0.3, 1.5, 0.5, 1), opacity 0.06s;
    animation: nc-ob-grip 0.4s 0.5s backwards cubic-bezier(0.3, 1.7, 0.5, 1);
  }

  .nc-ob-paw-tap {
    animation: nc-ob-tap 5s 2s infinite;
  }

  g + g > .nc-ob-paw > .nc-ob-paw-tap {
    animation-delay: 4.3s;
  }

  .nc-ob-step-build .nc-ob-leopard {
    animation: nc-ob-peek 0.52s 0.55s backwards cubic-bezier(0.3, 1.7, 0.5, 1);
  }

  .nc-ob-step-build .nc-ob-paws {
    animation: nc-ob-paws 0.76s backwards;
  }

  @keyframes nc-ob-dot {
    0%,
    80%,
    100% {
      opacity: 0.15;
    }

    40% {
      opacity: 1;
    }
  }

  @keyframes nc-ob-word {
    from {
      opacity: 0;
      translate: 0 0.5em;
      rotate: 4deg;
    }
  }

  @keyframes nc-ob-rise {
    from {
      translate: 0 85%;
    }
  }

  @keyframes nc-ob-grip {
    from {
      opacity: 0;
      translate: 0 -110px;
    }
  }

  @keyframes nc-ob-tap {
    0%,
    4%,
    8%,
    100% {
      transform: none;
    }

    2%,
    6% {
      transform: translateY(-16px) scaleY(0.88);
    }
  }

  @keyframes nc-ob-peek {
    from {
      translate: 0 90%;
    }
  }

  @keyframes nc-ob-paws {
    from,
    95% {
      opacity: 0;
    }
  }
}
</style>
