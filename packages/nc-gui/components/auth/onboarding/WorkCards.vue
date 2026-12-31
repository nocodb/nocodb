<script lang="ts" setup>
import type { OnboardingRoleKey } from '~/utils/onboardingUtils'

interface Props {
  role: OnboardingRoleKey
}

defineProps<Props>()

const BARS = ['46%', '78%', '60%']
</script>

<template>
  <!-- Pieces of real work around him, for the role in hand. Grey, so the input keeps the attention. -->
  <div :key="role" class="nc-ob-cards" aria-hidden="true">
    <div class="nc-ob-card nc-ob-card-record">
      <strong>{{ $t(`labels.firstRun.cards.${role}.record`) }}</strong>
      <em>{{ $t(`labels.firstRun.cards.${role}.status`) }}</em>
    </div>
    <div class="nc-ob-card nc-ob-card-date">
      <span>{{ $t('labels.firstRun.cards.month') }}</span>
      <b>14</b>
      <small>{{ $t(`labels.firstRun.cards.${role}.event`) }}</small>
    </div>
    <div class="nc-ob-card nc-ob-card-number">
      <small>{{ $t(`labels.firstRun.cards.${role}.metric`) }}</small>
      <b>{{ $t(`labels.firstRun.cards.${role}.value`) }}</b>
    </div>
    <div class="nc-ob-card nc-ob-card-chart">
      <i v-for="height of BARS" :key="height" :style="{ height }" />
      <small>{{ $t(`labels.firstRun.cards.${role}.chart`) }}</small>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-ob-cards {
  --ink: #d3d5db;

  position: absolute;
  inset: 0;
  max-width: 1240px;
  margin: auto;
  color: #7d808a;

  @media (max-width: 1080px) {
    display: none;
  }
}

.nc-ob-card {
  position: absolute;
  display: grid;
  gap: 8px;
  justify-items: start;
  padding: 14px 18px;
  font-size: 17px;
  line-height: 1.3;
  background: #fff;
  border: var(--border) solid var(--ink);
  border-radius: 16px;
  box-shadow: 0 calc(var(--lift) + 2px) 0 var(--ink);
  transform: translate(calc(var(--look-x, 0) * var(--drift)), calc(var(--look-y, 0) * var(--drift))) rotate(var(--turn));
  transition: transform 0.25s ease-out;

  em {
    padding: 3px 10px;
    font-size: 15px;
    font-style: normal;
    background: #eeeff2;
    border-radius: 7px;
  }

  small {
    font-size: 14px;
  }

  b {
    font-size: 34px;
    line-height: 1;
  }
}

.nc-ob-card-record {
  --turn: -6deg;
  --drift: -14px;
  top: 9%;
  left: 4%;
}

.nc-ob-card-date {
  --turn: 5deg;
  --drift: -26px;
  bottom: 12%;
  left: 11%;
  justify-items: center;
  width: 132px;
  padding: 0 0 12px;
  overflow: hidden;
  text-align: center;

  span {
    width: 100%;
    padding: 5px;
    color: #fff;
    background: #b4b7c0;
    border-bottom: var(--border) solid var(--ink);
  }

  small {
    padding: 0 8px;
  }
}

.nc-ob-card-number {
  --turn: 6deg;
  --drift: 20px;
  top: 5%;
  right: 11%;
}

.nc-ob-card-chart {
  --turn: -5deg;
  --drift: 12px;
  right: 4%;
  bottom: 12%;
  grid-template-rows: 1fr auto;
  grid-template-columns: repeat(3, 34px);
  align-items: end;
  height: 148px;

  i {
    width: 100%;
    background: #e3e5ea;
    border: var(--border) solid var(--ink);
    border-radius: 7px 7px 0 0;
    transform-origin: bottom;
  }

  small {
    grid-column: 1 / -1;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .nc-ob-card {
    animation: nc-ob-card-in 0.42s backwards cubic-bezier(0.3, 1.7, 0.5, 1), nc-ob-card-bob 5s ease-in-out infinite;

    @for $i from 1 through 4 {
      &:nth-child(#{$i}) {
        animation-delay: #{$i * 60}ms, #{$i * -1.3}s;
      }
    }
  }

  .nc-ob-card-chart i {
    animation: nc-ob-card-grow 3.2s ease-in-out infinite alternate;

    &:nth-child(2) {
      animation-delay: -1.1s;
    }

    &:nth-child(3) {
      animation-delay: -2.2s;
    }
  }

  @keyframes nc-ob-card-in {
    from {
      scale: 0;
      opacity: 0;
    }
  }

  @keyframes nc-ob-card-bob {
    50% {
      translate: 0 -9px;
    }
  }

  @keyframes nc-ob-card-grow {
    from {
      transform: scaleY(0.72);
    }
  }
}
</style>
