<script lang="ts" setup>
import type { OnboardingMade } from '~/composables/useOnboardingProject'

/** The agent's own page, as it opens. Only for show, like the window around it. */
interface Props {
  made: OnboardingMade
}

defineProps<Props>()
</script>

<template>
  <div class="nc-ob-agent">
    <span class="nc-ob-agent-icon"><GeneralIcon icon="ncAgent" /></span>
    <b>{{ made.title }}</b>
    <p v-if="made.description">{{ made.description }}</p>

    <div class="nc-ob-agent-box">
      <span>{{ $t('labels.onboarding.agentPlaceholder') }}</span>
      <i><GeneralIcon icon="ncArrowUp" /></i>
    </div>

    <div v-if="made.prompts?.length" class="nc-ob-agent-starters">
      <small>{{ $t('labels.appAssistantStarters') }}</small>
      <div v-for="(prompt, i) of made.prompts" :key="i" class="nc-ob-agent-row" :style="{ '--i': i }">
        <GeneralIcon icon="ncArrowRight" />
        <span>{{ prompt }}</span>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-ob-agent {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  min-height: 0;
  padding: 36px 24px;
  overflow: hidden;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  color: #374151;
  background: #fff;

  > * {
    flex: none;
    width: 100%;
    max-width: 620px;
  }

  > b {
    margin-top: 10px;
    font-size: 18px;
    font-weight: 700;
    line-height: 28px;
    color: #101015;
    text-align: center;
  }

  p {
    max-width: 480px;
    margin: 6px 0 0;
    color: #4a5268;
    text-align: center;
  }

  .nc-ob-agent-icon {
    display: grid;
    place-items: center;
    width: 56px;
    height: 56px;
    color: #36f;
    background: #f0f3ff;
    border-radius: 16px;

    svg {
      width: 28px;
      height: 28px;
    }
  }
}

.nc-ob-agent-box {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  height: 88px;
  padding: 12px;
  margin-top: 24px;
  color: #6a7184;
  border: 1px solid #e7e7e9;
  border-radius: 12px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 6%);

  span {
    align-self: flex-start;
  }

  i {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    color: #9aa2af;
    background: #f4f4f5;
    border-radius: 8px;
  }
}

.nc-ob-agent-starters {
  margin-top: 22px;

  small {
    display: block;
    margin-bottom: 4px;
    font-size: 12px;
    font-weight: 700;
    line-height: 18px;
    color: #6a7184;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
}

.nc-ob-agent-row {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 44px;
  border-bottom: 1px solid #f4f4f5;

  svg {
    color: #6a7184;
  }

  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .nc-ob-agent-row {
    animation: nc-ob-agent-row 0.32s backwards cubic-bezier(0.2, 0.9, 0.25, 1);
    animation-delay: calc(200ms + var(--i) * 120ms);
  }

  @keyframes nc-ob-agent-row {
    from {
      opacity: 0;
      translate: 0 12px;
    }
  }
}
</style>
