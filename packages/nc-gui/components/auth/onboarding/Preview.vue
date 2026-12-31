<script lang="ts" setup>
import type { OnboardingTable } from '~/composables/useOnboardingProject'
import type { OnboardingAi } from '~/utils/onboardingUtils'

interface Props {
  title: string
  tables: OnboardingTable[]
  activeId?: string
  isReady: boolean
  isSlow: boolean
  hasFailed: boolean
  /** They already chose where to go. */
  isBusy: boolean
  /** The AI tool they can connect to it. */
  ai?: OnboardingAi
}

defineProps<Props>()

defineEmits<{
  open: []
  connect: []
  leave: []
  retry: []
  empty: []
}>()
</script>

<template>
  <AuthOnboardingProjectWindow
    :title="title"
    :tables="tables"
    :active-id="activeId"
    :is-busy="!isReady && !hasFailed"
    data-testid="nc-onboarding-flow-preview"
  >
    <template v-if="hasFailed || isReady || isSlow" #default>
      <template v-if="hasFailed">
        <p>{{ $t('labels.firstRun.copyFailedHint', { name: title }) }}</p>
        <button
          type="button"
          class="nc-ob-cta nc-ob-cta-primary nc-ob-pop"
          :disabled="isBusy"
          data-testid="nc-onboarding-flow-retry"
          @click="$emit('retry')"
        >
          {{ $t('labels.tryAgain') }}
        </button>
        <button
          type="button"
          class="nc-ob-cta nc-ob-pop"
          :disabled="isBusy"
          data-testid="nc-onboarding-flow-empty"
          @click="$emit('empty')"
        >
          {{ $t('labels.workspaceHome.starts.blank.description') }}
        </button>
      </template>

      <template v-else-if="isReady">
        <button
          type="button"
          class="nc-ob-cta nc-ob-cta-primary nc-ob-pop"
          data-testid="nc-onboarding-flow-open"
          @click="$emit('open')"
        >
          {{ $t('labels.onboarding.readyOpen') }}
          <GeneralIcon icon="ncArrowRight" class="nc-ob-cta-arrow w-6 h-6" />
        </button>
        <button
          v-if="ai?.name"
          type="button"
          class="nc-ob-cta nc-ob-pop"
          data-testid="nc-onboarding-flow-connect"
          @click="$emit('connect')"
        >
          <GeneralIcon v-if="ai.icon" :icon="ai.icon" class="w-6 h-6" />
          {{ $t('labels.firstRun.connect', { name: ai.name }) }}
        </button>
      </template>

      <template v-else>
        <p>{{ $t('labels.firstRun.stillCopyingHint', { name: title }) }}</p>
        <button
          type="button"
          class="nc-ob-cta nc-ob-pop"
          :disabled="isBusy"
          data-testid="nc-onboarding-flow-leave-copying"
          @click="$emit('leave')"
        >
          {{ $t('labels.firstRun.goHome') }}
        </button>
      </template>
    </template>
  </AuthOnboardingProjectWindow>
</template>
