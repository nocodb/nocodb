<script lang="ts" setup>
import type { TemplateCardType } from 'nocodb-sdk'
import { sanitizeEntityName } from 'nocodb-sdk'
import type { Pose, Stance } from '~/lib/leopard/rig'
import type { OnboardingAiKey, OnboardingRoleKey, OnboardingStarterKey } from '~/utils/onboardingUtils'
import type { OnboardingGoal, OnboardingProject, OnboardingTable } from '~/composables/useOnboardingProject'

type Step = 'welcome' | 'ai' | 'role' | 'goal' | 'build'

/** Both arms down behind the desk. */
const LEAN: Partial<Pose> = { armL: -34, armR: -85, elbowR: -20 }

const WAVE: Partial<Pose> = { armL: -34, handR: 'open', armR: 22, headTilt: -5, mouth: 0.6 }

/** Most copies are done well before this; past it they get told, and a way out. */
const SLOW_COPY_MS = 10_000

const { t } = useI18n()

const { $e } = useNuxtApp()

const { answers, continuePath, startOnboardingFlow, onCompleteOnboardingFlow } = useOnboardingFlow()

const { sharedBaseId } = useCopySharedBase()

const { productName } = useBranding()

const {
  templates,
  hasAi,
  canConnectAi,
  canCreate,
  prepare,
  findTemplate,
  createFromTemplate,
  loadTables,
  createEmpty,
  buildWithAi,
  open: openProject,
} = useOnboardingProject()

const router = useRouter()

const isStill = useMediaQuery('(prefers-reduced-motion: reduce)')

const sceneRef = ref<{
  desk?: HTMLElement
  focusHeadline: () => void
  ripple: (x: number, y: number) => void
  celebrate: () => void
}>()

const step = ref<Step>('welcome')

const previewRole = ref<OnboardingRoleKey>()

const isListening = ref(false)

const isLeaving = ref(false)

const greeting = ref<'waving' | 'lowering' | 'done'>('waving')

// His paw reaches the desk after this long.
const { start: finishGreeting } = useTimeoutFn(() => (greeting.value = 'done'), 200, { immediate: false })

// A finished dictation reads their goal back before building; typing doesn't change the question.
const hasJustSpoken = ref(false)

const template = ref<TemplateCardType>()

const pendingGoal = ref<OnboardingGoal>()

const hasCopyFailed = ref(false)

const isSlow = ref(false)

const { start: startSlowTimer, stop: stopSlowTimer } = useTimeoutFn(() => (isSlow.value = true), SLOW_COPY_MS, {
  immediate: false,
})

const project = ref<OnboardingProject>()

const madeTables = ref<OnboardingTable[]>([])

const { tables: shownTables, last: lastShown, isCaughtUp } = useOnboardingReveal(madeTables)

const preparing = prepare().catch((e) => console.error(e))

const ai = computed(() => onboardingAis.find(({ key }) => key === answers.value.ai))

const shownRole = computed(() => previewRole.value ?? answers.value.role)

const costume = computed(() => onboardingRoles.find(({ key }) => key === shownRole.value))

const suggestions = computed(() =>
  answers.value.role ? onboardingSuggestions(answers.value.role, templates.value, hasAi.value) : [],
)

const projectTitle = computed(
  () => (pendingGoal.value?.starter ? pendingGoal.value.title : template.value?.title) ?? pendingGoal.value?.title ?? '',
)

/** Someone on their way to a project they were sent, or to a template they picked, already has a first project. */
const isHeadedSomewhere = computed(
  () => !!sharedBaseId.value || !!(continuePath.value && router.resolve(continuePath.value).params.baseId),
)

const headline = computed(() => {
  if (step.value === 'welcome') return t('labels.firstRun.welcome', { product: productName.value })
  if (step.value === 'ai') return t('labels.firstRun.askAi')
  if (step.value === 'role') return answers.value.ai === 'none' ? t('labels.firstRun.askRoleNoAi') : t('labels.firstRun.askRole')
  if (step.value === 'goal') {
    if (isListening.value) return t('labels.firstRun.listening')

    return hasJustSpoken.value && answers.value.goal.trim() ? t('labels.firstRun.confirmGoal') : t('labels.firstRun.askGoal')
  }

  if (hasCopyFailed.value) return t('labels.firstRun.copyFailed')
  if (!project.value) {
    if (lastShown.value) return t(`labels.onboarding.now.${lastShown.value.stage}`)

    return isSlow.value ? t('labels.firstRun.stillCopying') : t('labels.firstRun.building')
  }

  // A template has a name worth saying; a blank project is called whatever they typed.
  return template.value && madeTables.value.length
    ? t('labels.onboarding.readyTitle', { name: project.value.title })
    : t('labels.firstRun.ready')
})

const pose = computed<Partial<Pose>>(() => {
  if (step.value === 'welcome') return WAVE

  if (step.value === 'ai') {
    const atTheTiles: Partial<Pose> = { ...LEAN, lookY: 0.8, nod: 0.7, headTilt: 4 }

    return greeting.value === 'lowering' ? { ...atTheTiles, handR: 'open', armR: -115 } : atTheTiles
  }

  if (step.value === 'role') return { ...LEAN, lookY: 0.6 }
  if (isListening.value) return { ...LEAN, headTilt: 9, earL: -14, earR: -14, browLift: 16, lean: 3, nod: 0.3 }
  if (project.value) return { ...LEAN, eyes: 'happy', mouth: 1, browLift: 14 }

  if (hasCopyFailed.value) return { ...LEAN, headTilt: 7, earL: -10, earR: -10 }

  return { ...LEAN, lookY: 0.9, nod: 0.6 }
})

const stance = computed<Stance>(() => (greeting.value !== 'done' ? 'wave' : 'down'))

/** Their words as a project name, cut between words. */
function shortTitle(text: string) {
  const clean = sanitizeEntityName(text).trim()

  return clean.length > 42 ? clean.slice(0, 43).replace(/\s+\S*$/, '') : clean
}

/** The dots ripple out from the button they pressed. */
function rippleFrom(event: Event) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()

  sceneRef.value?.ripple(box.left + box.width / 2, box.top + box.height / 2)
}

function animate(el: Element | undefined, frames: Keyframe[], options: KeyframeAnimationOptions) {
  if (el && !isStill.value) el.animate(frames, { fill: 'backwards', ...options })
}

function dress(role: OnboardingRoleKey, event: Event) {
  if (shownRole.value === role) return

  previewRole.value = role
  rippleFrom(event)
}

function onHoverRole(role: OnboardingRoleKey, event: PointerEvent) {
  if (event.pointerType === 'mouse') dress(role, event)
}

function goTo(next: Step) {
  step.value = next
  // The pressed button is gone, so focus would fall back to the page.
  nextTick(() => {
    if (next !== 'goal') sceneRef.value?.focusHeadline()
  })
}

function onStart(event: Event) {
  $e('c:auth:onboarding:start')
  rippleFrom(event)
  greeting.value = 'lowering'
  finishGreeting()
  goTo('ai')
}

function pickAi(key: OnboardingAiKey, event: Event) {
  rippleFrom(event)
  answers.value.ai = key
  goTo(answers.value.role ? 'goal' : 'role')
}

async function pickRole(role: OnboardingRoleKey, event: Event) {
  if (isLeaving.value) return

  dress(role, event)
  answers.value.role = role

  isLeaving.value = true
  await preparing
  isLeaving.value = false
  // They can go back through the header, or on to the goal, while this waits.
  if (step.value !== 'role') return

  if (isHeadedSomewhere.value || !canCreate.value) {
    isLeaving.value = true
    return onCompleteOnboardingFlow()
  }

  goTo('goal')
}

function pickStarter(starter: OnboardingStarterKey) {
  answers.value.goal = t(`labels.firstRun.starters.${starter}.goal`)
  answers.value.goalSource = 'starter'
  answers.value.starter = starter
  makeProject()
}

function submitGoal(source: 'typed' | 'voice') {
  answers.value.goalSource = source
  answers.value.starter = undefined
  makeProject()
}

function makeProject() {
  if (step.value === 'build') return

  const { goal: text, starter } = answers.value
  const name = starter && t(`labels.firstRun.starters.${starter}.name`)
  const goal: OnboardingGoal = { text: text.trim(), title: name || shortTitle(text) || t('general.untitled'), starter }

  template.value = findTemplate(goal)
  // Only NocoAI gets to read a starter with no template, and its line alone doesn't say what it is.
  if (name && !template.value) goal.text = `${name}: ${goal.text}`

  pendingGoal.value = goal
  goTo('build')
  build()
}

async function build() {
  const goal = pendingGoal.value!

  hasCopyFailed.value = false
  isSlow.value = false

  try {
    let made: OnboardingProject | undefined

    if (template.value) {
      startSlowTimer()
      made = await createFromTemplate(template.value, projectTitle.value, isLeaving)
      stopSlowTimer()
      // They went Home while it copied, where it shows up by itself.
      if (isLeaving.value) return
    }

    // A picked starter is what they asked for as it is; NocoAI is for goals with no template, or in their own words.
    if (hasAi.value && !(goal.starter && template.value)) {
      await buildWithAi(goal, { base: made, ai: answers.value.ai })
      await onCompleteOnboardingFlow({ isProjectOpen: true })
      return
    }

    if (template.value && !made) {
      hasCopyFailed.value = true
      return
    }

    // Nothing to show of an empty project.
    if (!made) {
      await leaveFor(await createEmpty(goal))
      return
    }

    await showProject(made)
  } catch (e: any) {
    await leaveOnError(e)
  }
}

async function showProject(created: OnboardingProject) {
  madeTables.value = await loadTables(created.baseId).catch((e) => {
    console.error(e)
    return []
  })

  await until(isCaughtUp).toBe(true)
  project.value = created
  sceneRef.value?.celebrate()
}

async function leaveOnError(e: any) {
  message.error(await extractSdkResponseErrorMsg(e))
  await onCompleteOnboardingFlow()
}

function onRetry() {
  $e('c:auth:onboarding:copy:retry')
  build()
}

async function onStartEmpty() {
  if (isLeaving.value) return

  isLeaving.value = true
  $e('c:auth:onboarding:empty:start')

  try {
    await leaveFor(await createEmpty(pendingGoal.value!))
  } catch (e: any) {
    await leaveOnError(e)
  }
}

function onLeaveCopying() {
  if (isLeaving.value) return

  isLeaving.value = true
  $e('c:auth:onboarding:copy:leave')
  onCompleteOnboardingFlow()
}

async function leaveFor(to: OnboardingProject, options: { guide?: string } = {}) {
  await openProject(to, options)
  await onCompleteOnboardingFlow({ isProjectOpen: true })
}

function onOpen() {
  if (!project.value) return

  $e('c:auth:onboarding:open', { ai: answers.value.ai })
  leaveFor(project.value)
}

function onConnect() {
  if (!project.value) return

  $e('c:auth:onboarding:connect', { ai: answers.value.ai })
  leaveFor(project.value, { guide: ai.value?.guide })
}

function onSkip() {
  if (isLeaving.value) return

  isLeaving.value = true
  onCompleteOnboardingFlow({ skipped: true })
}

/** Old choices drop behind the desk edge while the desk grows or shrinks to the new ones. */
function onLeave(el: Element, done: () => void) {
  if (isStill.value) return done()

  const old = el as HTMLElement
  old.inert = true
  old.style.position = 'absolute'
  old.style.inset = '0'
  old
    .animate(
      [
        { translate: '0 0', opacity: 1 },
        { translate: '0 60px', opacity: 0 },
      ],
      { duration: 220, easing: 'ease-in', fill: 'both' },
    )
    .finished.then(done, done)
}

let deskHeight = 0

function rememberDesk() {
  deskHeight = sceneRef.value?.desk?.offsetHeight ?? 0
}

function onEnter() {
  const height = sceneRef.value?.desk?.offsetHeight ?? 0

  if (step.value === 'build') {
    // Sliding, not growing: the page behind must never show under the desk.
    animate(sceneRef.value?.desk, [{ translate: `0 ${height - deskHeight}px` }, { translate: '0 0' }], {
      duration: 640,
      easing: 'cubic-bezier(.6,0,.15,1)',
    })
    return
  }

  animate(sceneRef.value?.desk, [{ height: `${deskHeight}px` }, { height: `${height}px` }], {
    duration: 480,
    easing: 'cubic-bezier(.2,.9,.25,1)',
  })
}

watch(step, (now, before) => {
  if (before === 'role') previewRole.value = undefined
  if (now === 'ai' || now === 'role') hasJustSpoken.value = false
})

watch(isListening, (listening) => {
  if (!listening) hasJustSpoken.value = true
})

onMounted(startOnboardingFlow)
</script>

<template>
  <AuthOnboardingScene
    ref="sceneRef"
    :class="`nc-ob-step-${step}`"
    :headline="headline"
    :pose="pose"
    :stance="stance"
    :outfit="costume?.outfit"
    :wear="costume?.wear"
    :is-raised="step === 'build'"
    :is-busy="step === 'build' && !project && !hasCopyFailed"
    data-testid="nc-onboarding-flow-container"
  >
    <template #header>
      <template v-if="step !== 'build'">
        <button
          v-if="ai && step !== 'ai'"
          type="button"
          class="nc-ob-answer"
          data-testid="nc-onboarding-flow-edit-ai"
          :class="{ 'nc-ob-answer-icon': ai.icon }"
          :aria-label="ai.name ?? $t('labels.firstRun.noAi')"
          @click="goTo('ai')"
        >
          <GeneralIcon v-if="ai.icon" :icon="ai.icon" class="flex-none w-5 h-5" />
          <span>{{ ai.name ?? $t('labels.firstRun.noAi') }}</span>
        </button>
        <button
          v-if="answers.role && step === 'goal'"
          type="button"
          class="nc-ob-answer"
          data-testid="nc-onboarding-flow-edit-role"
          @click="goTo('role')"
        >
          <span>{{ $t(`labels.firstRun.roles.${answers.role}`) }}</span>
        </button>

        <button
          type="button"
          class="nc-ob-skip"
          :disabled="isLeaving"
          data-testid="nc-onboarding-flow-skip-button"
          @click="onSkip"
        >
          {{ $t('general.skip') }}
        </button>
      </template>
    </template>

    <template #stage>
      <AuthOnboardingWorkCards v-if="shownRole && step !== 'build'" :role="shownRole" />
    </template>

    <Transition :css="false" @before-leave="rememberDesk" @leave="onLeave" @enter="onEnter">
      <div v-if="step === 'welcome'" key="welcome" class="nc-ob-desk-top nc-ob-welcome">
        <p class="nc-ob-pop">{{ $t('labels.firstRun.welcomeHint') }}</p>
        <button
          type="button"
          class="nc-ob-cta nc-ob-cta-primary nc-ob-pop"
          data-testid="nc-onboarding-flow-start"
          @click="onStart"
        >
          {{ $t('labels.firstRun.start') }}
          <GeneralIcon icon="ncArrowRight" class="nc-ob-cta-arrow w-6 h-6" />
        </button>
      </div>

      <div v-else-if="step === 'ai'" key="ai" class="nc-ob-desk-top nc-ob-tiles">
        <button
          v-for="option of onboardingAis"
          :key="option.key"
          type="button"
          class="nc-ob-tile nc-ob-pop"
          :class="{ 'nc-ob-tile-none': !option.icon }"
          :data-testid="`nc-onboarding-flow-ai-${option.key}`"
          @click="pickAi(option.key, $event)"
        >
          <i v-if="option.icon"><GeneralIcon :icon="option.icon" class="nc-ob-tile-icon" /></i>
          {{ option.name ?? $t('labels.firstRun.noAi') }}
        </button>
      </div>

      <div v-else-if="step === 'role'" key="role" class="nc-ob-desk-top nc-ob-tiles">
        <button
          v-for="option of onboardingRoles"
          :key="option.key"
          type="button"
          class="nc-ob-tile nc-ob-tile-role nc-ob-pop"
          :data-testid="`nc-onboarding-flow-role-${option.key}`"
          @pointerenter="onHoverRole(option.key, $event)"
          @focus="dress(option.key, $event)"
          @click="pickRole(option.key, $event)"
        >
          {{ $t(`labels.firstRun.roles.${option.key}`) }}
        </button>
      </div>

      <AuthOnboardingGoal
        v-else-if="step === 'goal'"
        key="goal"
        v-model="answers.goal"
        class="nc-ob-desk-top"
        :suggestions="suggestions"
        @listening="isListening = $event"
        @pick="pickStarter"
        @submit="submitGoal"
      />

      <AuthOnboardingPreview
        v-else
        key="build"
        :title="projectTitle"
        :tables="shownTables"
        :active-id="project ? undefined : lastShown?.id"
        :is-ready="!!project"
        :is-slow="isSlow && !shownTables.length"
        :has-failed="hasCopyFailed"
        :is-busy="isLeaving"
        :ai="canConnectAi && ai?.guide ? ai : undefined"
        @open="onOpen"
        @connect="onConnect"
        @leave="onLeaveCopying"
        @retry="onRetry"
        @empty="onStartEmpty"
      />
    </Transition>
  </AuthOnboardingScene>
</template>

<style lang="scss" scoped>
.nc-ob-answer {
  display: flex;
  gap: 8px;
  align-items: center;
  height: 44px;
  padding: 0 16px;
  font-weight: 700;
  white-space: nowrap;
  background: #fff;
  border: var(--border) solid var(--ink);
  border-radius: 22px;

  // Long words give way before Skip does.
  min-width: 0;

  span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  @media (hover: hover) {
    &:hover {
      background: var(--hover);
    }
  }
}

.nc-ob-skip {
  flex: none;
  height: 44px;
  padding: 0 14px;
  margin-left: auto;
  font-weight: 600;
  border-radius: 10px;
}

.nc-ob-desk-top {
  padding: 50px max(20px, calc(50% - 510px)) 36px;
}

.nc-ob-welcome {
  display: flex;
  flex-direction: column;
  gap: 24px;
  align-items: center;

  p {
    max-width: 520px;
    margin: 0;
    font-size: 20px;
    line-height: 1.45;
    color: var(--sub);
    text-align: center;
    text-wrap: balance;
  }

  .nc-ob-cta {
    height: 64px;
    padding: 0 36px;
  }
}

.nc-ob-tiles {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  justify-content: center;
}

.nc-ob-tile {
  position: relative;
  display: grid;
  gap: 11px;
  place-items: center;
  align-content: center;
  width: 134px;
  height: 142px;
  font-size: 18px;
  font-weight: 700;
  background: #fff;
  border: var(--border) solid var(--ink);
  border-radius: 18px;
  box-shadow: 0 var(--lift) 0 var(--ink);
  transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.18s, background 0.18s;

  @media (hover: hover) {
    &:hover {
      background: var(--hover);
      box-shadow: 0 calc(var(--lift) * 2) 0 var(--ink);
      transform: translateY(calc(var(--lift) * -1));
    }
  }

  &:active {
    box-shadow: 0 0 0 var(--ink);
    transform: translateY(var(--lift));
  }

  i {
    display: grid;
    place-items: center;
    width: 70px;
    height: 70px;
    background: #fff;
    border: var(--border) solid var(--ink);
    border-radius: 20px;
  }
}

.nc-ob-tile-icon {
  width: 42px;
  height: 42px;
}

.nc-ob-tile-none {
  width: 110px;
  color: var(--sub);
  background: transparent;
  border-color: var(--sub);
  border-style: dashed;
  box-shadow: none;

  @media (hover: hover) {
    &:hover {
      border-color: var(--ink);
      box-shadow: none;
    }
  }
}

.nc-ob-tile-role {
  width: auto;
  height: 56px;
  padding: 0 24px;
  border-radius: 28px;
}

@media (max-width: 640px) {
  .nc-ob-desk-top {
    padding: 34px 14px 22px;
  }

  .nc-ob-welcome {
    gap: 18px;

    p {
      font-size: 17px;
    }

    .nc-ob-cta {
      width: 100%;
      height: 56px;
    }
  }

  .nc-ob-tiles {
    gap: 8px;
  }

  .nc-ob-tile {
    gap: 6px;
    width: calc(25% - 6px);
    height: 98px;
    font-size: 14px;
    border-radius: 14px;

    i {
      width: 46px;
      height: 46px;
      border-radius: 14px;
    }
  }

  .nc-ob-tile-icon {
    width: 26px;
    height: 26px;
  }

  .nc-ob-tile-role {
    width: auto;
    height: 46px;
    padding: 0 14px;
    font-size: 15px;
  }

  .nc-ob-answer-icon {
    flex: none;
    padding: 0 12px;

    span {
      display: none;
    }
  }
}

@media (max-height: 480px) {
  .nc-ob:not(.nc-ob-step-build) {
    .nc-ob-stage > * {
      display: none;
    }

    .nc-ob-desk-top {
      padding-block: 26px 18px;
    }
  }
}
</style>
