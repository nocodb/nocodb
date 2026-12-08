import { useStorage } from '@vueuse/core'
import { ExportTypes, PermissionEntity, PermissionKey } from 'nocodb-sdk'

/** Per-browser choice to export CSV/Excel dates in each field's display format; off by default. */
export const useExportFieldDateFormat = () => useStorage('nc-export-field-date-format', false)

/** Exports the injected view's data; call inside the smartsheet (or shared view) tree. */
export function useViewExport() {
  const { $api, $poller } = useNuxtApp()

  const { appInfo } = useGlobal()

  const { t } = useI18n()

  const meta = inject(MetaInj)!

  const isPublicView = inject(IsPublicInj, ref(false))

  const selectedView = inject(ActiveViewInj)!

  // Get the shared view password from the injected value
  const sharedViewPassword = inject(SharedViewPasswordInj, ref<string | null>(null))

  /**
   * The export menu is lazy loaded and might be initialized after the view is effectively unmounted.
   * In that case, the store is not available anymore, so we need to provide a fallback to avoid a crash.
   */
  const { sorts, nestedFilters, isLocked } = useSmartsheetStore() || {
    sorts: ref([]),
    nestedFilters: ref([]),
    isLocked: ref(false),
  }

  // A shared view's Download button sits outside the grid's store tree, so `nestedFilters`/`sorts` stay
  // empty there; the grid mirrors viewer-applied filters and sorts into these global refs instead.
  const { activeNestedFilters, activeSorts } = storeToRefs(useViewsStore())

  const effectiveSorts = computed(() => (isPublicView.value ? activeSorts.value : sorts.value))

  const effectiveNestedFilters = computed(() => (isPublicView.value ? activeNestedFilters.value : nestedFilters.value))

  const { isUIAllowed } = useRoles()

  const { isAllowed: isPermissionAllowed } = usePermissions()

  // Public shared views keep their own download setting; the server enforces this rule even after a plan downgrade.
  const canDownload = computed(
    () =>
      isPublicView.value ||
      !meta.value?.id ||
      isPermissionAllowed(PermissionEntity.TABLE, meta.value.id, PermissionKey.TABLE_DATA_DOWNLOAD, { ignorePlanBlock: true }),
  )

  const activeExportType = ref<ExportTypes | null>(null)

  const useFieldDateFormat = useExportFieldDateFormat()

  const urlHelper = (url: string) => {
    if (url.startsWith('http')) {
      return url
    } else {
      return `${appInfo.value.ncSiteUrl || BASE_FALLBACK_URL}/${url}`
    }
  }

  const handleDownload = async (url: string) => {
    url = urlHelper(url)

    const isExpired = await isLinkExpired(url)

    if (isExpired) {
      navigateTo(url, {
        open: navigateToBlankTargetOpenOption,
      })
      return
    }

    const link = document.createElement('a')
    link.href = url
    link.style.display = 'none' // Hide the link

    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  /**
   * `notify: false` (Cmd+K) drops the "preparing" and "exported" toasts and throws request errors
   * so the caller reports inline; the download itself confirms. A failed job still toasts.
   */
  const exportFile = async (exportType: ExportTypes, { notify = true }: { notify?: boolean } = {}) => {
    try {
      if (activeExportType.value || !selectedView.value.id) return

      activeExportType.value = exportType

      const filenameTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

      // Construct extra params for sort and filter
      const extraParams = {
        ...(!isUIAllowed('sortSync') || isLocked.value
          ? {
              sortArrJson: stringifyFilterOrSortArr(effectiveSorts.value.filter((s) => !s.id)),
            }
          : {}),
        ...(!isUIAllowed('filterSync') || isLocked.value
          ? {
              filterArrJson: stringifyFilterOrSortArr(effectiveNestedFilters.value.filter((f) => !f.id)),
            }
          : {}),
      }

      const options = {
        filenameTimeZone,
        ...extraParams,
        ...(useFieldDateFormat.value && [ExportTypes.CSV, ExportTypes.EXCEL].includes(exportType)
          ? { useFieldDateFormat: true }
          : {}),
      }

      let jobData: { id: string }

      if (isPublicView.value) {
        if (!selectedView.value.uuid) return

        // Pass the password in the params object
        const params = {
          headers: {
            'xc-password': sharedViewPassword.value || '',
          },
        }

        jobData = await $api.public.exportData(selectedView.value.uuid, exportType, options, params)
      } else {
        jobData = await $api.internal.postOperation(
          meta.value!.fk_workspace_id!,
          meta.value!.base_id!,
          {
            operation: 'dataExport',
            viewId: selectedView.value.id as string,
          },
          {
            options,
            exportAs: exportType,
          },
        )
      }

      if (notify) message.toast(t('msg.info.preparingForDownload', { type: exportType.toUpperCase() }))

      $poller.subscribe(
        { id: jobData.id },
        async (data: {
          id: string
          status?: string
          data?: {
            error?: {
              message: string
            }
            message?: string
            result?: { url?: string }
          }
        }) => {
          if (data.status !== 'close') {
            if (data.status === JobStatus.COMPLETED) {
              // Export completed successfully
              if (notify) message.toast(t('msg.success.dataExported'))

              handleDownload(data.data?.result?.url)

              activeExportType.value = null
            } else if (data.status === JobStatus.FAILED) {
              message.error(t('msg.error.dataExportFailed'))

              activeExportType.value = null
            }
          }
        },
      )
    } catch (e: unknown) {
      activeExportType.value = null
      if (!notify) throw e
      message.error(await extractSdkResponseErrorMsg(e as Error))
    }
  }

  return { exportFile, activeExportType, canDownload, useFieldDateFormat }
}
