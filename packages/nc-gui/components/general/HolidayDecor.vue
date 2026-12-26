<script setup lang="ts">
const { isVisible } = useHolidayDecor()

const SANTA_KEY = 'nc-holiday-santa-flown'

const snowCanvas = ref<HTMLCanvasElement>()

const isSantaFlying = ref(false)

function isDarkTheme() {
  return document.documentElement.classList.contains('dark')
}

function onSantaDone(e: AnimationEvent) {
  if (e.target === e.currentTarget) isSantaFlying.value = false
}

watch(snowCanvas, (canvas, _, onCleanup) => {
  if (canvas) onCleanup(startSnow(canvas, { isDark: isDarkTheme }))
})

// Santa crosses once per session, never under reduced motion.
onMounted(() => {
  if (!isVisible.value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  try {
    if (sessionStorage.getItem(SANTA_KEY)) return
    sessionStorage.setItem(SANTA_KEY, '1')
  } catch {
    // No session storage: fly anyway.
  }
  isSantaFlying.value = true
})
</script>

<template>
  <template v-if="isVisible">
    <div aria-hidden="true" class="nc-holiday-lights" data-testid="nc-holiday-lights">
      <span class="nc-hl-wire" />
      <span class="nc-hl-bulb nc-hl-1" />
      <span class="nc-hl-bulb nc-hl-2" />
      <span class="nc-hl-bulb nc-hl-3" />
      <span class="nc-hl-bulb nc-hl-4" />
    </div>
    <canvas ref="snowCanvas" aria-hidden="true" class="nc-holiday-snow" data-testid="nc-holiday-snow" data-openreplay-hidden />
    <div v-if="isSantaFlying" aria-hidden="true" class="nc-holiday-santa" @animationend="onSantaDone">
      <svg
        viewBox="0 0 220 56"
        fill="currentColor"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-linejoin="round"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path d="M96 33 L134 30 L176 27" fill="none" stroke-width="1" />
        <g
          v-for="deer in [
            { x: 0, y: 0 },
            { x: -38, y: 3 },
          ]"
          :key="deer.x"
          :transform="`translate(${deer.x} ${deer.y})`"
        >
          <ellipse cx="178" cy="28" rx="13" ry="5.5" stroke="none" />
          <path d="M187 26 L194 17 L201 16 L202 19 L196 21 L192 30 Z" stroke="none" />
          <path d="M196 17 L193 9 M194 12 L190 10 M197 17 L201 8 M200 11 L204 9" fill="none" stroke-width="1.4" />
          <path
            d="M188 31 L195 36 L197 41 M186 32 L190 39 M169 31 L162 35 L158 40 M171 32 L167 40 M165 26 L161 23"
            fill="none"
            stroke-width="2"
          />
        </g>
        <path d="M42 30 L90 30 Q98 30 96 37 L90 43 L48 43 Q42 43 42 37 Z" stroke="none" />
        <path d="M34 50 L94 50 Q102 50 103 43 M52 43 L52 50 M84 43 L84 50" fill="none" stroke-width="2" />
        <circle cx="48" cy="24" r="8" stroke="none" />
        <path d="M46 16 L50 12 M69 22 L78 26" fill="none" stroke-width="2.4" />
        <path d="M56 31 Q55 19 64 18 Q71 19 70 31 Z" stroke="none" />
        <circle cx="65" cy="14" r="5" stroke="none" />
        <path d="M60 12 L67 4 L72 11 Z" stroke="none" />
        <circle cx="73" cy="5.5" r="1.8" stroke="none" />
      </svg>
    </div>
  </template>
</template>

<style lang="scss">
/* Lights along the top of the app. Each colour is its own repeating layer with
   its glow, so bulb and halo blink together in the colour's part of the pattern. */
.nc-holiday-lights {
  position: fixed;
  inset: 0 0 auto;
  height: 24px;
  z-index: 503;
  overflow: hidden;
  pointer-events: none;

  > span {
    position: absolute;
    inset: 0;
    background-repeat: repeat-x;
    background-size: 120px 24px;
  }
}

.nc-hl-wire {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='112' height='22'%3E%3Cpath d='M0 1Q14 6 28 1Q42 6 56 1Q70 6 84 1Q98 6 112 1' fill='none' stroke='%239ca3af' stroke-width='1'/%3E%3Cg fill='%236b7280'%3E%3Crect x='12.8' y='3' width='2.4' height='2.6' rx='.6'/%3E%3Crect x='40.8' y='3' width='2.4' height='2.6' rx='.6'/%3E%3Crect x='68.8' y='3' width='2.4' height='2.6' rx='.6'/%3E%3Crect x='96.8' y='3' width='2.4' height='2.6' rx='.6'/%3E%3C/g%3E%3C/svg%3E");
}

.dark .nc-hl-wire {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='112' height='22'%3E%3Cpath d='M0 1Q14 6 28 1Q42 6 56 1Q70 6 84 1Q98 6 112 1' fill='none' stroke='%234b5563' stroke-width='1'/%3E%3Cg fill='%236b7280'%3E%3Crect x='12.8' y='3' width='2.4' height='2.6' rx='.6'/%3E%3Crect x='40.8' y='3' width='2.4' height='2.6' rx='.6'/%3E%3Crect x='68.8' y='3' width='2.4' height='2.6' rx='.6'/%3E%3Crect x='96.8' y='3' width='2.4' height='2.6' rx='.6'/%3E%3C/g%3E%3C/svg%3E");
}

/* One 8s pattern: a chase twice round, four flashes together, then all lit. */
.nc-hl-bulb {
  animation-duration: 8s;
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
}

.nc-hl-1 {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='112' height='22'%3E%3Cdefs%3E%3CradialGradient id='g'%3E%3Cstop offset='0' stop-color='%23e5484d' stop-opacity='.5'/%3E%3Cstop offset='.4' stop-color='%23e5484d' stop-opacity='.2'/%3E%3Cstop offset='1' stop-color='%23e5484d' stop-opacity='0'/%3E%3C/radialGradient%3E%3CradialGradient id='b' cx='.38' cy='.32' r='.8'%3E%3Cstop offset='0' stop-color='%23fff' stop-opacity='.9'/%3E%3Cstop offset='.3' stop-color='%23e5484d'/%3E%3Cstop offset='1' stop-color='%23e5484d'/%3E%3C/radialGradient%3E%3C/defs%3E%3Cellipse cx='14' cy='10' rx='11' ry='10' fill='url(%23g)'/%3E%3Cellipse cx='14' cy='8.6' rx='2.4' ry='3.3' fill='url(%23b)'/%3E%3C/svg%3E");
}

.nc-hl-2 {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='112' height='22'%3E%3Cdefs%3E%3CradialGradient id='g'%3E%3Cstop offset='0' stop-color='%23f5b83d' stop-opacity='.5'/%3E%3Cstop offset='.4' stop-color='%23f5b83d' stop-opacity='.2'/%3E%3Cstop offset='1' stop-color='%23f5b83d' stop-opacity='0'/%3E%3C/radialGradient%3E%3CradialGradient id='b' cx='.38' cy='.32' r='.8'%3E%3Cstop offset='0' stop-color='%23fff' stop-opacity='.9'/%3E%3Cstop offset='.3' stop-color='%23f5b83d'/%3E%3Cstop offset='1' stop-color='%23f5b83d'/%3E%3C/radialGradient%3E%3C/defs%3E%3Cellipse cx='42' cy='10' rx='11' ry='10' fill='url(%23g)'/%3E%3Cellipse cx='42' cy='8.6' rx='2.4' ry='3.3' fill='url(%23b)'/%3E%3C/svg%3E");
}

.nc-hl-3 {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='112' height='22'%3E%3Cdefs%3E%3CradialGradient id='g'%3E%3Cstop offset='0' stop-color='%2330a46c' stop-opacity='.5'/%3E%3Cstop offset='.4' stop-color='%2330a46c' stop-opacity='.2'/%3E%3Cstop offset='1' stop-color='%2330a46c' stop-opacity='0'/%3E%3C/radialGradient%3E%3CradialGradient id='b' cx='.38' cy='.32' r='.8'%3E%3Cstop offset='0' stop-color='%23fff' stop-opacity='.9'/%3E%3Cstop offset='.3' stop-color='%2330a46c'/%3E%3Cstop offset='1' stop-color='%2330a46c'/%3E%3C/radialGradient%3E%3C/defs%3E%3Cellipse cx='70' cy='10' rx='11' ry='10' fill='url(%23g)'/%3E%3Cellipse cx='70' cy='8.6' rx='2.4' ry='3.3' fill='url(%23b)'/%3E%3C/svg%3E");
}

.nc-hl-4 {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='112' height='22'%3E%3Cdefs%3E%3CradialGradient id='g'%3E%3Cstop offset='0' stop-color='%233e63dd' stop-opacity='.5'/%3E%3Cstop offset='.4' stop-color='%233e63dd' stop-opacity='.2'/%3E%3Cstop offset='1' stop-color='%233e63dd' stop-opacity='0'/%3E%3C/radialGradient%3E%3CradialGradient id='b' cx='.38' cy='.32' r='.8'%3E%3Cstop offset='0' stop-color='%23fff' stop-opacity='.9'/%3E%3Cstop offset='.3' stop-color='%233e63dd'/%3E%3Cstop offset='1' stop-color='%233e63dd'/%3E%3C/radialGradient%3E%3C/defs%3E%3Cellipse cx='98' cy='10' rx='11' ry='10' fill='url(%23g)'/%3E%3Cellipse cx='98' cy='8.6' rx='2.4' ry='3.3' fill='url(%23b)'/%3E%3C/svg%3E");
}

/* Dark: a stronger glow in each bulb's colour. */
.dark .nc-hl-1 {
  filter: drop-shadow(0 0 3px rgb(229 72 77 / 0.7));
}

.dark .nc-hl-2 {
  filter: drop-shadow(0 0 3px rgb(245 184 61 / 0.7));
}

.dark .nc-hl-3 {
  filter: drop-shadow(0 0 3px rgb(48 164 108 / 0.7));
}

.dark .nc-hl-4 {
  filter: drop-shadow(0 0 3px rgb(62 99 221 / 0.75));
}

.nc-hl-1 {
  animation-name: nc-hl-pattern-1;
}

.nc-hl-2 {
  animation-name: nc-hl-pattern-2;
}

.nc-hl-3 {
  animation-name: nc-hl-pattern-3;
}

.nc-hl-4 {
  animation-name: nc-hl-pattern-4;
}

@keyframes nc-hl-pattern-1 {
  0%,
  5.25%,
  25%,
  30.25%,
  50%,
  55.25%,
  62.5%,
  67.75%,
  75%,
  80.25%,
  81.25%,
  86.5%,
  87.5%,
  92.75%,
  93.75%,
  99%,
  100% {
    opacity: 1;
  }
  6.25%,
  11.5%,
  12.5%,
  17.75%,
  18.75%,
  24%,
  31.25%,
  36.5%,
  37.5%,
  42.75%,
  43.75%,
  49%,
  56.25%,
  61.5%,
  68.75%,
  74% {
    opacity: 0.28;
  }
}

@keyframes nc-hl-pattern-2 {
  6.25%,
  11.5%,
  31.25%,
  36.5%,
  50%,
  55.25%,
  62.5%,
  67.75%,
  75%,
  80.25%,
  81.25%,
  86.5%,
  87.5%,
  92.75%,
  93.75%,
  99% {
    opacity: 1;
  }
  0%,
  5.25%,
  12.5%,
  17.75%,
  18.75%,
  24%,
  25%,
  30.25%,
  37.5%,
  42.75%,
  43.75%,
  49%,
  56.25%,
  61.5%,
  68.75%,
  74%,
  100% {
    opacity: 0.28;
  }
}

@keyframes nc-hl-pattern-3 {
  12.5%,
  17.75%,
  37.5%,
  42.75%,
  50%,
  55.25%,
  62.5%,
  67.75%,
  75%,
  80.25%,
  81.25%,
  86.5%,
  87.5%,
  92.75%,
  93.75%,
  99% {
    opacity: 1;
  }
  0%,
  5.25%,
  6.25%,
  11.5%,
  18.75%,
  24%,
  25%,
  30.25%,
  31.25%,
  36.5%,
  43.75%,
  49%,
  56.25%,
  61.5%,
  68.75%,
  74%,
  100% {
    opacity: 0.28;
  }
}

@keyframes nc-hl-pattern-4 {
  18.75%,
  24%,
  43.75%,
  49%,
  50%,
  55.25%,
  62.5%,
  67.75%,
  75%,
  80.25%,
  81.25%,
  86.5%,
  87.5%,
  92.75%,
  93.75%,
  99% {
    opacity: 1;
  }
  0%,
  5.25%,
  6.25%,
  11.5%,
  12.5%,
  17.75%,
  25%,
  30.25%,
  31.25%,
  36.5%,
  37.5%,
  42.75%,
  56.25%,
  61.5%,
  68.75%,
  74%,
  100% {
    opacity: 0.28;
  }
}

/* Above the rail and sidebar (502, 501); below modals (1000), dropdowns (1050) and toasts. */
.nc-holiday-snow {
  position: fixed;
  inset: 0;
  z-index: 503;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.nc-holiday-santa {
  position: fixed;
  top: 64px;
  left: 0;
  z-index: 503;
  width: 140px;
  color: var(--nc-content-gray-muted);
  opacity: 0.6;
  pointer-events: none;
  transform: translateX(-160px);
  animation: nc-hs-santa 16s linear 4s 1 both;

  > svg {
    display: block;
    animation: nc-hs-bob 1.3s ease-in-out infinite alternate;
  }
}

@keyframes nc-hs-santa {
  to {
    transform: translateX(calc(100vw + 20px));
  }
}

@keyframes nc-hs-bob {
  to {
    transform: translateY(6px) rotate(-2deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .nc-hl-bulb {
    animation: none;
  }

  .nc-holiday-snow,
  .nc-holiday-santa {
    display: none;
  }
}
</style>
