<script setup lang="ts">
import { AirtableImportIssueKind } from 'nocodb-sdk'
import type { AirtableImportReport } from 'nocodb-sdk'
import { JobStatus } from '#imports'

const {
  modelValue,
  baseId,
  sourceId,
  transition,
  showSourceSelector = true,
} = defineProps<{
  modelValue: boolean
  baseId: string
  sourceId: string
  transition?: string
  showBackBtn?: boolean
  showSourceSelector?: boolean
}>()

const emit = defineEmits(['update:modelValue', 'back'])

const { $api } = useNuxtApp()

const { $poller } = useNuxtApp()

const workspace = useWorkspace()

const { activeWorkspace } = storeToRefs(workspace)

const baseStore = useBase()

const { refreshCommandPalette } = useCommandPalette()

const { loadTables } = baseStore

const { getJobsForBase, loadJobsForBase } = useJobs()

const showGoToDashboardButton = ref(false)

const step = ref(1)

const progressRef = ref()

const lastProgress = ref()

const enableAbort = ref(false)

const goBack = ref(false)

const listeningForUpdates = ref(false)

const hasWarning = ref(false)

// What did not come across as-is, returned by the import job.
const importReport = ref<AirtableImportReport | null>(null)

const reportCounts = computed(() => {
  const counts = importReport.value?.counts
  if (!counts) return null
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  return total ? counts : null
})

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function downloadReport() {
  const report = importReport.value
  if (!report) return

  const header = ['kind', 'category', 'table', 'view', 'field', 'airtable_type', 'reason']
  const rows = report.issues.map((issue) =>
    [issue.kind, issue.category, issue.table, issue.view, issue.field, issue.airtable_type, issue.reason].map(csvCell).join(','),
  )
  const text = [header.join(','), ...rows].join('\n')

  const element = document.createElement('a')
  element.setAttribute('href', `data:text/csv;charset=utf-8,${encodeURIComponent(text)}`)
  element.setAttribute('download', 'airtable-import-report.csv')
  element.style.display = 'none'
  document.body.appendChild(element)
  element.click()
  document.body.removeChild(element)
}

const syncSource = ref({
  id: '',
  type: 'Airtable',
  details: {
    syncInterval: '15mins',
    syncDirection: 'Airtable to NocoDB',
    syncRetryCount: 1,
    apiKey: '',
    appId: '',
    shareId: '',
    syncSourceUrlOrId: '',
    options: {
      syncViews: true,
      syncData: true,
      syncRollup: false,
      syncLookup: true,
      syncFormula: false,
      syncAttachment: true,
      syncUsers: false,
    },
  },
})

const sourceSelectorRef = ref()

const sourceIdRef = ref(sourceId)

const onLog = (data: { message: string }) => {
  progressRef.value?.pushProgress(data.message, 'progress')
  lastProgress.value = { msg: data.message, status: 'progress' }

  if (data.message.startsWith('WARNING: ')) {
    hasWarning.value = true
  }
}

const onStatus = async (status: JobStatus, data?: any) => {
  lastProgress.value = { msg: data?.message, status }

  if (status === JobStatus.COMPLETED || status === JobStatus.FAILED) {
    importReport.value = data?.result?.report ?? null
  }

  if (status === JobStatus.COMPLETED) {
    showGoToDashboardButton.value = true
    await loadTables()
    progressRef.value?.pushProgress('Done!', status)
    refreshCommandPalette()
    if (activeWorkspace.value?.id) {
      workspace.loadWorkspace(activeWorkspace.value.id)
    }
    // TODO: add tab of the first table
  } else if (status === JobStatus.FAILED) {
    await loadTables()
    goBack.value = true
    progressRef.value?.pushProgress(data.error.message, status)
    refreshCommandPalette()
  }
}

// the token is only needed for shared bases; the backend rejects a base link without one
const validators = computed(() => ({
  'details.syncSourceUrlOrId': [fieldRequiredValidator()],
}))

const dialogShow = computed({
  get: () => modelValue,
  set: (v) => emit('update:modelValue', v),
})

const { validateInfos } = useForm(syncSource, validators)

const disableImportButton = computed(
  () => !syncSource.value.details.syncSourceUrlOrId || sourceSelectorRef.value?.selectedSource?.ncItemDisabled,
)

const isLoading = ref(false)

async function saveAndSync() {
  isLoading.value = true
  await createOrUpdate()
  await sync()
}

async function createOrUpdate() {
  try {
    const { id, ...payload } = syncSource.value

    if (id !== '') {
      await $api.internal.postOperation(
        activeWorkspace.value!.id,
        baseId,
        {
          operation: 'syncSourceUpdate',
          syncId: id,
        },
        payload,
      )
    } else {
      syncSource.value = await $api.internal.postOperation(
        activeWorkspace.value!.id,
        baseId,
        {
          operation: 'syncSourceCreate',
          sourceId: sourceIdRef.value,
        },
        payload,
      )
    }
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  }
}

async function listenForUpdates(id?: string) {
  if (listeningForUpdates.value) return

  listeningForUpdates.value = true

  await loadJobsForBase(baseId)

  const jobs = await getJobsForBase(baseId)

  const job = id
    ? { id }
    : jobs
        // sort by created_at desc (latest first)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .find((j) => j.base_id === baseId && j.status !== JobStatus.COMPLETED && j.status !== JobStatus.FAILED)

  if (!job) {
    listeningForUpdates.value = false
    return
  }

  $poller.subscribe(
    { id: job.id },
    (data: {
      id: string
      status?: string
      data?: {
        error?: {
          message: string
        }
        message?: string
        result?: any
      }
    }) => {
      if (data.status !== 'close') {
        step.value = 2
        if (data.status) {
          onStatus(data.status as JobStatus, data.data)
        } else {
          onLog(data.data as any)
        }
      } else {
        listeningForUpdates.value = false
        isLoading.value = false
      }
    },
  )
}

async function loadSyncSrc() {
  const data: any = await $api.internal.getOperation(activeWorkspace.value!.id, baseId, {
    operation: 'syncSourceList',
    sourceId: sourceIdRef.value,
  })

  const { list: srcs } = data

  if (srcs && srcs[0]) {
    srcs[0].details = srcs[0].details || {}
    syncSource.value = migrateSync(srcs[0])
    syncSource.value.details.syncSourceUrlOrId =
      srcs[0].details.appId && srcs[0].details.appId.length > 0 ? srcs[0].details.syncSourceUrlOrId : srcs[0].details.shareId
    listenForUpdates()
  } else {
    syncSource.value = {
      id: '',
      type: 'Airtable',
      details: {
        syncInterval: '15mins',
        syncDirection: 'Airtable to NocoDB',
        syncRetryCount: 1,
        apiKey: '',
        appId: '',
        shareId: '',
        syncSourceUrlOrId: '',
        options: {
          syncViews: true,
          syncData: true,
          syncRollup: false,
          syncLookup: true,
          syncFormula: false,
          syncAttachment: true,
          syncUsers: false,
        },
      },
    }
  }
}

async function sync() {
  importReport.value = null
  try {
    const jobData: any = await $api.internal.postOperation(
      activeWorkspace.value!.id,
      baseId,
      {
        operation: 'atImportTrigger',
        syncId: syncSource.value.id,
      },
      {},
    )
    listeningForUpdates.value = false
    listenForUpdates(jobData.id)
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  }
}

function migrateSync(src: any) {
  if (!src.details?.options) {
    src.details.options = {
      syncViews: false,
      syncData: true,
      syncRollup: false,
      syncLookup: true,
      syncFormula: false,
      syncAttachment: true,
    }
    src.details.options.syncViews = src.syncViews
    delete src.syncViews
  }

  return src
}

watch(
  () => syncSource.value.details.syncSourceUrlOrId,
  (v) => {
    if (syncSource.value.details) {
      const m = v && v.match(/(exp|shr).{14}/g)
      syncSource.value.details.shareId = m ? m[0] : ''
      const m2 = v && v.match(/(app).{14}/g)
      syncSource.value.details.appId = m2 ? m2[0] : ''
    }
  },
)

onMounted(async () => {
  if (syncSource.value.id) {
    listenForUpdates()
  }
  await loadSyncSrc()

  await focusModalWrap('nc-modal-airtable-import')
})

const isInProgress = computed(() => {
  return !lastProgress.value || ![JobStatus.COMPLETED, JobStatus.FAILED].includes(lastProgress.value?.status)
})

const detailsIsShown = ref(false)
const collapseKey = ref('')
</script>

<template>
  <NcDialog
    v-model:visible="dialogShow"
    class="!top-[25vh]"
    :class="{ active: dialogShow }"
    :closable="false"
    :transition-name="transition"
    :keyboard="step !== 2"
    :mask-closable="step !== 2"
    width="448px"
    wrap-class-name="nc-modal-airtable-import"
    hide
    @keydown.esc="dialogShow = false"
  >
    <div class="text-subHeading2 flex items-center gap-4 mb-6 text-nc-content-gray-emphasis" @dblclick="enableAbort = true">
      <GeneralIcon icon="airtable" class="w-6 h-6" />

      <span v-if="step === 1" class="flex-1">
        {{ $t('title.quickImportAirtable') }}
      </span>
      <span v-else-if="isInProgress" class="flex-1"> {{ `${$t('labels.importingFromAirtable')}...` }} </span>
      <span v-else class="flex-1"> {{ $t('labels.airtableBaseImported') }} </span>

      <template v-if="step === 1">
        <a
          href="https://nocodb.com/docs/product-docs/bases/import-base-from-airtable#get-airtable-credentials"
          class="!text-nc-content-gray-subtle2 text-sm font-normal ml-auto"
          target="_blank"
          rel="noopener"
        >
          {{ $t('title.docs') }}
        </a>
      </template>

      <div v-else-if="step === 2" class="flex items-center gap-2">
        <nc-button type="text" size="xs" class="ml-auto" @click="detailsIsShown = !detailsIsShown">
          {{ detailsIsShown ? 'Hide' : 'Show' }} details
          <GeneralIcon icon="chevronDown" class="ml-2 transition-all transform" :class="{ 'rotate-180': detailsIsShown }" />
        </nc-button>
        <NcButton v-if="!isInProgress" icon-only type="text" size="xs" @click.stop="dialogShow = false">
          <template #icon>
            <GeneralIcon icon="close" class="text-nc-content-gray-subtle2" />
          </template>
        </NcButton>
      </div>
    </div>

    <div v-if="step === 1">
      <NcForm
        ref="form"
        :model="syncSource"
        name="quick-import-airtable-form"
        layout="vertical"
        class="m-0 !text-nc-content-gray"
      >
        <NcFormItem v-bind="validateInfos['details.apiKey']" class="!my-5">
          <div class="flex items-end">
            <label class="text-nc-content-gray-subtle text-sm"> {{ $t('labels.personalAccessToken') }} </label>
            <a
              href="https://nocodb.com/docs/product-docs/bases/import-base-from-airtable#get-airtable-credentials"
              class="!text-nc-content-brand text-sm ml-auto"
              target="_blank"
              rel="noopener"
            >
              {{ $t('labels.whereToFind') }}
            </a>
          </div>

          <NcInputPassword
            v-model:value="syncSource.details.apiKey"
            :placeholder="$t('placeholder.airtablePersonalAccessToken')"
            class="!rounded-lg mt-2 nc-input-api-key nc-input-shadow !text-nc-content-gray"
          >
            <template #iconRender="{ isVisible }">
              <GeneralIcon :icon="!isVisible ? 'ncEye' : 'ncEyeOff'" />
            </template>
          </NcInputPassword>
          <div class="text-nc-content-gray-muted text-xs mt-1">{{ $t('labels.airtableTokenViewHint') }}</div>
        </NcFormItem>

        <NcFormItem v-bind="validateInfos['details.syncSourceUrlOrId']" class="!my-5">
          <label class="text-nc-content-gray-subtle text-sm"> {{ $t('labels.airtableSharedLink') }} </label>
          <NcInput
            v-model:value="syncSource.details.syncSourceUrlOrId"
            :placeholder="$t('placeholder.airtableBaseUrlOrId')"
            class="!rounded-lg !mt-2 nc-input-shared-base nc-input-shadow !text-nc-content-gray"
          />
        </NcFormItem>

        <div class="my-5">
          <NcListSourceSelector
            ref="sourceSelectorRef"
            v-model:source-id="sourceIdRef"
            :base-id="baseId"
            :show-source-selector="showSourceSelector"
            force-layout="vertical"
          />
        </div>

        <nc-button type="text" size="small" class="-ml-1.75" @click="collapseKey = !collapseKey ? 'advanced-settings' : ''">
          {{ $t('title.advancedSettings') }}
          <GeneralIcon
            icon="chevronDown"
            class="ml-2 !transition-all !transform"
            :class="{ '!rotate-180': collapseKey === 'advanced-settings' }"
          />
        </nc-button>

        <NcCollapse v-model:active-key="collapseKey" ghost class="nc-import-collapse">
          <NcCollapsePanel key="advanced-settings">
            <div class="mb-2">
              <NcCheckbox v-model:checked="syncSource.details.options.syncData">{{ $t('labels.importData') }}</NcCheckbox>
            </div>

            <div class="my-2">
              <NcCheckbox v-model:checked="syncSource.details.options.syncViews">
                {{ $t('labels.importSecondaryViews') }}
              </NcCheckbox>
            </div>

            <div class="my-2">
              <NcCheckbox v-model:checked="syncSource.details.options.syncRollup">
                {{ $t('labels.importRollupColumns') }}
              </NcCheckbox>
            </div>

            <div class="my-2">
              <NcCheckbox v-model:checked="syncSource.details.options.syncLookup">
                {{ $t('labels.importLookupColumns') }}
              </NcCheckbox>
            </div>

            <div class="my-2">
              <NcCheckbox v-model:checked="syncSource.details.options.syncAttachment">
                {{ $t('labels.importAttachmentColumns') }}
              </NcCheckbox>
            </div>

            <div class="my-2">
              <NcCheckbox v-model:checked="syncSource.details.options.syncFormula" disabled>
                {{ $t('labels.importFormulaColumns') }}
              </NcCheckbox>
            </div>
          </NcCollapsePanel>
        </NcCollapse>
      </NcForm>
    </div>

    <div v-if="step === 2">
      <GeneralProgressPanel v-show="detailsIsShown" ref="progressRef" class="w-full h-[200px]" />
      <div v-show="!detailsIsShown" class="flex items-center gap-2">
        <template v-if="isInProgress">
          <GeneralLoader size="large" class="!mr-1" />
          <span class="truncate">
            {{ lastProgress?.msg ?? '---' }}
          </span>
        </template>
        <template v-else-if="lastProgress?.status === JobStatus.FAILED">
          <NcAlert
            align="center"
            type="error"
            show-icon
            message-class="!text-sm"
            description-class="!text-small !leading-[18px]"
            :copy-text="lastProgress?.msg"
            :message="$t('msg.error.importError')"
            :description="$t('msg.error.anErrorOccuredWhileAirtableBaseImport')"
          />
        </template>
        <div v-else class="flex flex-col gap-3">
          <div class="flex items-center gap-3">
            <GeneralIcon icon="checkFill" class="text-white w-4 h-4" />
            <span> {{ $t('msg.airtableImportSuccess') }} </span>
          </div>
          <div v-if="hasWarning" class="text-yellow-500">{{ $t('msg.airtableImportWarning') }}</div>
        </div>
      </div>

      <div
        v-if="!isInProgress && reportCounts"
        class="flex items-center justify-between gap-3 mt-3 text-sm text-nc-content-gray-subtle"
      >
        <div class="flex flex-col gap-1">
          <span>
            {{
              $t('msg.airtableImportReportSummary', {
                skipped: reportCounts[AirtableImportIssueKind.SKIPPED],
                approximated: reportCounts[AirtableImportIssueKind.APPROXIMATED],
                failed: reportCounts[AirtableImportIssueKind.FAILED],
              })
            }}
          </span>
          <span v-if="importReport?.truncated" class="text-xs">
            {{
              $t('msg.airtableImportReportTruncated', {
                shown: importReport.issues.length,
                total: importReport.issues.length + importReport.truncated,
              })
            }}
          </span>
        </div>
        <NcButton size="small" type="secondary" class="flex-none" @click="downloadReport">
          <div class="flex items-center gap-2">
            <GeneralIcon icon="download" />
            {{ $t('labels.downloadReport') }}
          </div>
        </NcButton>
      </div>

      <div v-if="!isInProgress" class="text-right mt-5">
        <nc-button v-if="lastProgress?.status === JobStatus.FAILED" size="small" @click="step = 1">
          {{ $t('labels.retryImport') }}
        </nc-button>
        <nc-button v-else size="small" @click="dialogShow = false"> {{ $t('labels.goToBase') }} </nc-button>
      </div>
    </div>

    <template #footer>
      <div v-if="step === 1" class="flex justify-between mt-5">
        <nc-button
          key="back"
          type="text"
          size="small"
          class="-ml-1.75"
          @click="
            () => {
              dialogShow = false
              emit('back')
            }
          "
        >
          <GeneralIcon v-if="showBackBtn" icon="chevronLeft" class="mr-1" />

          {{ showBackBtn ? $t('general.back') : $t('general.cancel') }}
        </nc-button>

        <nc-button
          key="submit"
          v-e="['c:sync-airtable:save-and-sync']"
          type="primary"
          class="nc-btn-airtable-import"
          size="small"
          :loading="isLoading"
          :disabled="disableImportButton"
          @click="saveAndSync"
        >
          {{ $t('activity.import') }} base
        </nc-button>
      </div>
    </template>
  </NcDialog>
</template>

<style lang="scss" scoped>
.nc-import-collapse :deep(.ant-collapse-header) {
  display: none !important;
}

.nc-import-collapse :deep(.ant-collapse-content-box) {
  @apply !pb-0 !pt-2 !pr-[0.8px];
}

.nc-input-api-key {
  :deep(.ant-input-password-icon) {
    @apply !text-current hover:!text-current;
  }
}

.nc-input-api-key,
.nc-input-shared-base {
  @apply !text-nc-content-gray;
  input {
    @apply !text-nc-content-gray;
  }
}
</style>

<style lang="scss">
.nc-modal-airtable-import .ant-modal-footer {
  @apply !border-none !p-0;
}
.nc-modal-airtable-import .ant-collapse-content-box {
  padding-left: 6px;
}
</style>
