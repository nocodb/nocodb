import type { OnboardingAiKey, OnboardingRoleKey, OnboardingStarterKey } from '~/utils/onboardingUtils'

interface OnboardingAnswers {
  ai?: OnboardingAiKey
  role?: OnboardingRoleKey
  goal: string
  /** How they gave the goal. The text itself is theirs and never goes into telemetry. */
  goalSource?: 'typed' | 'voice' | 'starter'
  starter?: OnboardingStarterKey
}

const emptyAnswers = (): OnboardingAnswers => ({ goal: '' })

export const useOnboardingFlow = createSharedComposable(() => {
  const { $e } = useNuxtApp()

  const router = useRouter()

  const route = router.currentRoute

  const { appInfo, user, signedIn } = useGlobal()

  const { isSharedBase, isSharedErd } = storeToRefs(useBase())

  const { updateUserProfile } = useUsers()

  const { hasBuildIntent } = useBuildIntent()

  const { markOnboardingHandoff } = useTours()

  const isEnabledOnboardingFlow = computed(() => {
    return (
      !appInfo.value.disableOnboardingFlow &&
      !ncIsPlaywright() &&
      signedIn.value &&
      // A visitor who arrived from the landing page already told us what they want to
      // build — hold the questionnaire back so the funnel goes straight to the build.
      // `is_new_user` is left untouched, so they still see it on a later visit.
      !hasBuildIntent.value &&
      !isSharedBase.value &&
      !isSharedErd.value &&
      !isSharedViewRoute(route.value) &&
      !isSharedFormViewRoute(route.value) &&
      !isPublicRoute(route.value)
    )
  })

  /**
   * If true, the onboarding flow will be shown in home page - `/`
   */
  const showOnboardingFlowLocalState = ref(false)

  const showOnboardingFlow = computed(() => {
    return isEnabledOnboardingFlow.value && showOnboardingFlowLocalState.value && route.value.name === 'index'
  })

  // Timestamp when the onboarding flow is started
  const startedAt = ref<number>()

  const answers = ref<OnboardingAnswers>(emptyAnswers())

  /** Where they were headed when the flow interrupted, e.g. a project someone shared with them. */
  const continuePath = computed(() => route.value.query.continueAfterOnboardingFlow as string | undefined)

  function startOnboardingFlow() {
    startedAt.value = Date.now()
  }

  /** Time taken as mm:ss */
  function formatTimeSpent(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60

    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }

  function reset() {
    showOnboardingFlowLocalState.value = false
    answers.value = emptyAnswers()
    startedAt.value = undefined
  }

  async function onCompleteOnboardingFlow({ skipped = false, isProjectOpen = false } = {}) {
    const { ai, role, goalSource, starter } = answers.value
    const version = 2
    const timeTaken = Math.max(0, Math.floor((Date.now() - (startedAt.value ?? Date.now())) / 1000))

    $e('a:auth:onboarding-flow', undefined, {
      time_taken: formatTimeSpent(timeTaken),
      skipped,
      version,
      onboarding_a_ai: ai,
      onboarding_a_role: role,
      onboarding_a_goal_source: goalSource,
      onboarding_a_starter: starter,
    })

    markOnboardingHandoff()

    // Opening their new project beats going back to where the flow interrupted them.
    const continueTo = isProjectOpen ? undefined : continuePath.value

    /**
     * Mark `is_new_user` as `false` in user object after onboarding flow is completed
     * So that user will not see onboarding flow again
     */
    try {
      await updateUserProfile({
        attrs: {
          is_new_user: false,
        },
        // The same answers as the event above. The goal's text stays out of both.
        onboarding: {
          version,
          skipped,
          time_taken: timeTaken,
          answers: Object.fromEntries(
            Object.entries({ ai, role, goal_source: goalSource, starter }).filter(
              (entry): entry is [string, string] => entry[1] !== undefined,
            ),
          ),
        },
      })
    } catch (e) {
      console.error(e)
    } finally {
      reset()
    }

    if (continueTo) await navigateTo(continueTo)
  }

  watch(
    () => user.value?.is_new_user,
    (isNewUser) => {
      if (!isNewUser || !isEnabledOnboardingFlow.value) {
        if (showOnboardingFlowLocalState.value) reset()

        return
      }

      showOnboardingFlowLocalState.value = true

      // If current route is root route then no need to navigate to root route again
      if (route.value.name === 'index') {
        return
      }

      const continueAfterOnboardingFlow = route.value.query.continueAfterOnboardingFlow ?? route.value.fullPath

      navigateTo({
        path: '/',
        query: {
          continueAfterOnboardingFlow,
        },
      })
    },
    {
      immediate: true,
    },
  )

  return {
    showOnboardingFlowLocalState,
    showOnboardingFlow,
    isEnabledOnboardingFlow,
    answers,
    continuePath,
    startOnboardingFlow,
    onCompleteOnboardingFlow,
  }
})
