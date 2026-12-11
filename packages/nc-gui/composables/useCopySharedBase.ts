import { NcErrorType, ProjectTypes } from 'nocodb-sdk'

export const useCopySharedBase = createSharedComposable(() => {
  const workspaceStore = useWorkspace()

  const { populateWorkspace } = workspaceStore

  const sharedBaseId = ref<string | null>(null)

  const isDuplicateDlgOpen = ref(false)

  const selectedWorkspace = ref<string>()

  const isUseThisTemplate = ref(false)

  const templateName = ref<string>('')

  // Origin of the instance hosting the shared base (e.g. https://app.nocodb.com).
  // Set when the shared base / template lives on a different domain/instance than
  // the one the user is logged into — triggers the cross-domain remote pull.
  const sourceUrl = ref<string | null>(null)

  const isLoading = ref(false)

  // The interfaces switch shows only with appInfo.ee; elsewhere copies keep them, as before.
  const options = ref({
    includeData: true,
    includeViews: true,
    includeInterfaces: true,
  })

  const optionsToExclude = computed(() => {
    const { includeData, includeViews, includeInterfaces } = options.value

    return {
      excludeData: !includeData,
      excludeViews: !includeViews,
      excludeInterfaces: !includeInterfaces,
    }
  })

  const { api } = useApi()

  const { $e, $poller } = useNuxtApp()

  const { ncNavigateTo } = useGlobal()

  const { t } = useI18n()

  const duplicateSharedBase = async ({
    workspaceId,
    onComplete = (_status: 'success' | 'error') => undefined,
    failedToastMessage = isUseThisTemplate.value
      ? t('msg.error.failedToCopyTemplate')
      : t('msg.error.failedToDuplicateSharedBase'),
  }: {
    workspaceId: string
    onComplete?: (status: 'success' | 'error') => void
    failedToastMessage?: string
  }) => {
    if (!workspaceId && isEeUI) return

    isLoading.value = true

    try {
      const jobData = await api.base.duplicateShared(workspaceId ?? 'nc', sharedBaseId.value, {
        options: optionsToExclude.value,
        base: isEeUI
          ? {
              fk_workspace_id: workspaceId,
              type: ProjectTypes.DATABASE,
            }
          : {},
        // when set, the backend pulls the shared base from this host instead of
        // resolving it in the local DB (cross-domain template install)
        ...(sourceUrl.value ? { sourceUrl: sourceUrl.value } : {}),
        // a template install pulls the richer payload (docs/dashboards/workflows/interfaces);
        // a plain shared-base copy stays lean
        ...(isUseThisTemplate.value ? { full: true } : {}),
      })

      sharedBaseId.value = null

      sourceUrl.value = null

      const isTemplate = isUseThisTemplate.value

      $poller.subscribe(
        { id: jobData.id },
        async (data: {
          id: string
          status?: string
          data?: {
            error?: {
              message: string
              error?: NcErrorType
            }
            message?: string
            result?: any
          }
        }) => {
          if (data.status !== 'close') {
            if (data.status === JobStatus.COMPLETED) {
              $e('a:base:create:success', { source: isTemplate ? 'template' : 'shared-base', kind: 'database' })

              ncNavigateTo({
                ...(isEeUI ? { workspaceId: jobData.fk_workspace_id } : {}),
                baseId: jobData.base_id,
                query: {
                  openTable: 'true',
                },
              })
              isLoading.value = false
              onComplete?.('success')
            } else if (data.status === JobStatus.FAILED) {
              const jobError = data.data?.error
              const isPlanError =
                jobError?.error === NcErrorType.ERR_PLAN_LIMIT_EXCEEDED ||
                jobError?.error === NcErrorType.ERR_FEATURE_NOT_SUPPORTED
              message.error((isPlanError && jobError?.message) || failedToastMessage)
              await populateWorkspace().catch(() => {
                // ignore
              })
              isLoading.value = false
              onComplete?.('error')
            }
          }
        },
      )

      if (isUseThisTemplate.value) {
        $e('a:templates:use-this-template', {
          templateName: templateName.value,
        })
      } else {
        $e('a:base:duplicate-shared-base')
      }
    } catch (e: any) {
      message.error(await extractSdkResponseErrorMsg(e))
      isLoading.value = false
      onComplete?.('error')
    }
  }

  return {
    sharedBaseId,
    isUseThisTemplate,
    isLoading,
    options,
    optionsToExclude,
    duplicateSharedBase,
    isDuplicateDlgOpen,
    selectedWorkspace,
    templateName,
    sourceUrl,
  }
})
