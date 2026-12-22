<script setup lang="ts">
import mascotImage from '~/assets/img/mascot-holiday.webp'

const props = withDefaults(defineProps<{ size?: 'medium' | 'small' }>(), { size: 'medium' })

// Stays on screen while the decorations are off, so it can turn them back on.
const { isAvailable, isHidden, toggle } = useHolidayDecor()

const { t } = useI18n()

const label = computed(() => (isHidden.value ? t('labels.showHolidayDecorations') : t('labels.hideHolidayDecorations')))

// Bumped on every click so the dance restarts even mid-way.
const danceKey = ref(0)

function onClick() {
  danceKey.value++
  toggle()
}
</script>

<template>
  <NcTooltip v-if="isAvailable" :title="label" :placement="props.size === 'small' ? 'top' : 'right'">
    <button
      type="button"
      class="nc-holiday-mascot"
      :class="[`nc-holiday-mascot-${props.size}`, { 'is-off': isHidden }]"
      role="switch"
      :aria-checked="!isHidden"
      :aria-label="label"
      data-testid="nc-holiday-mascot"
      @click="onClick"
    >
      <img
        :key="danceKey"
        :src="mascotImage"
        :class="{ 'is-dancing': danceKey > 0 }"
        alt=""
        draggable="false"
        width="40"
        height="41"
      />
    </button>
  </NcTooltip>
</template>

<style lang="scss" scoped>
.nc-holiday-mascot {
  @apply mb-1 p-0.5 rounded-lg select-none cursor-pointer transition-colors flex-none;

  img {
    @apply block transition-[filter,opacity] duration-200;
    transform-origin: 50% 90%;
  }

  &.nc-holiday-mascot-small {
    @apply mb-0;

    img {
      @apply w-7 h-auto;
    }
  }

  &.is-off img {
    filter: grayscale(1);
    opacity: 0.5;
  }

  &:hover {
    @apply bg-nc-bg-gray-light;
  }

  &:hover img:not(.is-dancing) {
    animation: nc-holiday-mascot-wiggle 0.6s ease-in-out;
  }

  img.is-dancing {
    animation: nc-holiday-mascot-dance 1.4s ease-in-out;
  }

  &:focus-visible {
    @apply outline-none ring-2 ring-nc-border-brand;
  }
}

@keyframes nc-holiday-mascot-wiggle {
  0%,
  100% {
    transform: rotate(0);
  }
  25% {
    transform: rotate(-8deg);
  }
  50% {
    transform: rotate(6deg) translateY(-2px);
  }
  75% {
    transform: rotate(-3deg);
  }
}

@keyframes nc-holiday-mascot-dance {
  0%,
  100% {
    transform: none;
  }
  12% {
    transform: translateY(-7px) rotate(-10deg);
  }
  24% {
    transform: translateY(0) rotate(0) scale(1.06, 0.94);
  }
  36% {
    transform: translateY(-9px) rotate(10deg);
  }
  48% {
    transform: translateY(0) rotate(0) scale(1.06, 0.94);
  }
  62% {
    transform: translateY(-11px) rotate(-360deg);
  }
  78% {
    transform: translateY(0) rotate(-360deg) scale(1.05, 0.95);
  }
  90% {
    transform: rotate(-363deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .nc-holiday-mascot img,
  .nc-holiday-mascot:hover img:not(.is-dancing),
  .nc-holiday-mascot img.is-dancing {
    animation: none;
  }
}

/* Short windows need the rail's room for its controls. */
@media (max-height: 720px) {
  .nc-holiday-mascot-medium {
    display: none;
  }
}
</style>
