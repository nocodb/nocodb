<script lang="ts" setup>
import type { OnboardingStarterKey } from '~/utils/onboardingUtils'

interface Props {
  modelValue: string
  suggestions: OnboardingStarterKey[]
}

const props = defineProps<Props>()

const emits = defineEmits<{
  'update:modelValue': [value: string]
  'listening': [isListening: boolean]
  'pick': [starter: OnboardingStarterKey]
  'submit': [source: 'typed' | 'voice']
}>()

const { $e } = useNuxtApp()

const goal = useVModel(props, 'modelValue', emits)

const { isSupported, isListening, level, toggle, accept, cancel } = useVoiceInput(goal)

const textareaRef = ref<HTMLTextAreaElement>()

const wasSpoken = ref(false)

function onMic() {
  $e('c:auth:onboarding:voice:toggle', { listening: !isListening.value })
  wasSpoken.value = true
  toggle()
}

async function onSubmit() {
  if (isListening.value) await accept()

  // Always pressable: with nothing written yet, it takes them to where to write.
  if (!goal.value.trim()) {
    textareaRef.value?.focus()
    return
  }

  emits('submit', wasSpoken.value ? 'voice' : 'typed')
}

function onEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing || event.keyCode === 229) return

  event.preventDefault()
  onSubmit()
}

function onPick(starter: OnboardingStarterKey) {
  if (isListening.value) cancel()
  emits('pick', starter)
}

watch(isListening, (listening) => emits('listening', listening))

onMounted(() => {
  // On a phone the keyboard would cover him and the suggestions.
  if (matchMedia('(pointer: fine)').matches) textareaRef.value?.focus({ preventScroll: true })
})
</script>

<template>
  <div>
    <form class="nc-ob-composer nc-ob-pop" @submit.prevent="onSubmit">
      <div class="nc-ob-field" :class="{ 'nc-ob-field-live': isListening }">
        <textarea
          ref="textareaRef"
          v-model="goal"
          rows="1"
          maxlength="2000"
          :aria-label="$t('labels.firstRun.askGoal')"
          :placeholder="isSupported ? $t('labels.firstRun.goalPlaceholder') : $t('labels.firstRun.goalPlaceholderNoMic')"
          data-testid="nc-onboarding-flow-goal"
          @keydown.enter="onEnter"
        />

        <Transition name="nc-ob-wave">
          <NcVoiceWaveform v-if="isListening" :level="level" class="nc-ob-wave" data-testid="nc-onboarding-flow-wave" />
        </Transition>
      </div>

      <button
        v-if="isSupported"
        type="button"
        class="nc-ob-cta nc-ob-mic"
        :class="{ 'nc-ob-cta-primary nc-ob-mic-live': isListening }"
        :aria-pressed="isListening"
        :aria-label="isListening ? $t('general.done') : $t('labels.firstRun.speak')"
        data-testid="nc-onboarding-flow-mic"
        @click="onMic"
      >
        <GeneralIcon :icon="isListening ? 'ncCheck' : 'ncMic'" class="w-6 h-6" />
        <span class="nc-ob-mic-label">{{ isListening ? $t('general.done') : $t('labels.firstRun.speak') }}</span>
      </button>

      <button
        v-if="!isListening"
        type="submit"
        class="nc-ob-cta nc-ob-cta-primary nc-ob-build"
        data-testid="nc-onboarding-flow-build"
      >
        {{ $t('labels.firstRun.build') }}
        <GeneralIcon icon="ncArrowRight" class="nc-ob-cta-arrow w-6 h-6" />
      </button>
    </form>

    <template v-if="suggestions.length">
      <p class="nc-ob-or">{{ $t('labels.firstRun.orStartWith') }}</p>

      <div class="nc-ob-starters">
        <button
          v-for="starter of suggestions"
          :key="starter"
          type="button"
          class="nc-ob-cta nc-ob-starter nc-ob-pop"
          :data-testid="`nc-onboarding-flow-starter-${starter}`"
          @click="onPick(starter)"
        >
          <i :style="{ '--colour': onboardingStarters[starter].colour }">
            <GeneralIcon :icon="onboardingStarters[starter].icon" class="w-6 h-6" />
          </i>
          <span>
            <strong>{{ $t(`labels.firstRun.starters.${starter}.name`) }}</strong>
            {{ $t(`labels.firstRun.starters.${starter}.goal`) }}
          </span>
          <GeneralIcon icon="ncArrowRight" class="nc-ob-cta-arrow w-5 h-5" />
        </button>
      </div>
    </template>
  </div>
</template>

<style lang="scss" scoped>
.nc-ob-composer {
  display: flex;
  gap: 12px;
  align-items: center;

  textarea {
    display: block;
    width: 100%;
    min-height: 68px;
    max-height: 124px;
    padding: 17px 20px;
    font-size: 21px;
    line-height: 1.4;
    color: var(--ink);
    resize: none;
    background: #fff;
    border: var(--border) solid var(--ink);
    border-radius: 18px;
    outline: 0;
    box-shadow: none;
    field-sizing: content;

    &::placeholder {
      color: var(--sub) !important;
    }

    &:focus {
      border-color: var(--accent);
      box-shadow: 0 0 0 4px rgb(67 81 232 / 22%);
    }
  }
}

.nc-ob-field {
  position: relative;
  flex: 1;
  min-width: 0;
}

.nc-ob-field-live textarea {
  padding-right: 176px;
}

.nc-ob-wave {
  position: absolute;
  top: 17px;
  right: 20px;
  width: 136px;
  height: 34px;
  pointer-events: none;
}

.nc-ob-mic,
.nc-ob-build {
  flex: none;
  height: 68px;
}

.nc-ob-or {
  margin: 22px 0 10px;
  font-size: 16px;
  color: var(--sub);
}

.nc-ob-starters {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

// Grey until they reach for one, so the input keeps the attention.
.nc-ob-starter {
  --ink: #d3d5db;

  gap: 14px;
  justify-content: flex-start;
  padding: 14px 16px;
  font-size: 15px;
  font-weight: 400;
  line-height: 1.35;
  color: #666973;
  text-align: left;

  strong {
    display: block;
    font-size: 18px;
    color: #5b5e68;
  }

  span {
    flex: 1;
    min-width: 0;
  }

  i {
    display: grid;
    flex: none;
    place-items: center;
    width: 48px;
    height: 48px;
    color: #7d808a;
    background: #eeeff2;
    border: var(--border) solid var(--ink);
    border-radius: 14px;
  }

  @mixin reached {
    --ink: #0f1013;

    color: var(--ink);

    strong {
      color: var(--ink);
    }

    i {
      color: #fff;
      background: var(--colour);
    }
  }

  &:focus-visible {
    @include reached;
  }

  // A tap leaves :hover behind on touch screens, where it would look like a choice already made.
  @media (hover: hover) {
    &:hover {
      @include reached;

      background: var(--hover);
    }
  }
}

@media (max-width: 640px) {
  .nc-ob-composer {
    flex-wrap: wrap;
    gap: 10px;

    textarea {
      min-height: 56px;
      padding: 12px 16px;
      font-size: 18px;
    }
  }

  .nc-ob-field {
    flex: 1 0 100%;
  }

  .nc-ob-field-live textarea {
    padding-right: 112px;
  }

  .nc-ob-wave {
    top: 14px;
    right: 16px;
    width: 84px;
    height: 28px;
  }

  .nc-ob-mic,
  .nc-ob-build {
    height: 54px;
  }

  .nc-ob-build {
    flex: 1;
  }

  // The only button while they speak, so it takes the row.
  .nc-ob-mic-live {
    flex: 1;
  }

  .nc-ob-mic:not(.nc-ob-mic-live) {
    width: 62px;
    padding: 0;

    .nc-ob-mic-label {
      display: none;
    }
  }

  .nc-ob-or {
    margin: 14px 0 8px;
    font-size: 15px;
  }

  .nc-ob-starters {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }

  .nc-ob-starter {
    padding: 8px 12px;
    font-size: 14px;

    strong {
      font-size: 16px;
    }

    i {
      width: 38px;
      height: 38px;
      border-radius: 11px;
    }
  }
}

@media (prefers-reduced-motion: no-preference) {
  .nc-ob-wave-enter-active,
  .nc-ob-wave-leave-active {
    transition: opacity 0.2s;
  }

  .nc-ob-wave-enter-from,
  .nc-ob-wave-leave-to {
    opacity: 0;
  }
}
</style>
