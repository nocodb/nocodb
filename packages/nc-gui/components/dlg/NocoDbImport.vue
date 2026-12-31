<script setup lang="ts">
import { JobStatus } from '#imports'

const { modelValue, baseId, transition } = defineProps<{
  modelValue: boolean
  baseId: string
  transition?: string
  showBackBtn?: boolean
}>()

const emit = defineEmits(['update:modelValue', 'back'])

const { $api, $e } = useNuxtApp()

const { t } = useI18n()

const { copy } = useCopy()

const { activeWorkspace } = storeToRefs(useWorkspace())

const { appInfo } = useGlobal()

const { ncSiteUrl } = appInfo.value

const { $poller } = useNuxtApp()

const baseStore = useBase()

const basesStore = useBases()

const { refreshCommandPalette } = useCommandPalette()

const showGoToDashboardButton = ref(false)

const step = ref(1)

const progressRef = ref()

const lastProgress = ref()

const listeningImport = ref(false)

const listeningJobId = ref<string | null>(null)

const goBack = ref(false)

const listeningForUpdates = ref(false)

// 'link' pastes a link from the other NocoDB, 'receive' gives one out and waits.
// On Cloud most projects come from self-hosted: no regular Cloud plan can export.
const mode = ref<'receive' | 'link'>(appInfo.value.isCloud ? 'receive' : 'link')

const modeOptions = computed(() => [
  { value: 'receive', label: t('labels.nocodbTransfer.selfHosted'), description: t('labels.nocodbTransfer.selfHostedHint') },
  { value: 'link', label: t('labels.nocodbTransfer.cloud'), description: t('labels.nocodbTransfer.cloudHint') },
])

const pastedLink = ref('')

const isPulling = ref(false)

const advancedOptionsCounter = ref(0)

const advancedOptionsEnabled = computed(() => advancedOptionsCounter.value >= 2)

const syncOptions = ref({
  baseId,
  workspaceMode: false,
  newBase: false,
  secretToken: null,
})

const migrationUrl = computed(() => {
  return syncOptions.value.secretToken ? `${ncSiteUrl}/?secret=${syncOptions.value.secretToken}` : ''
})

const stage = ref(0)

const warnings = ref<string[]>([])

const withoutAccess = ref<{ email: string; role: string }[]>([])

const PEOPLE_PREVIEW = 3

const isEveryoneShown = ref(false)

const peopleShown = computed(() => (isEveryoneShown.value ? withoutAccess.value : withoutAccess.value.slice(0, PEOPLE_PREVIEW)))

const stages = computed(() => [
  t('labels.nocodbTransfer.stageConnecting'),
  t('labels.nocodbTransfer.stageTables'),
  t('labels.nocodbTransfer.stageRecords'),
])

const onLog = (data: { message: string }) => {
  const [, email, role] = data.message?.match(/^NO ACCESS: (.+) \((.+)\)$/) ?? []

  if (email && role) {
    if (!withoutAccess.value.some((person) => person.email === email)) withoutAccess.value.push({ email, role })
  } else if (data.message?.startsWith('WARNING: ')) warnings.value.push(data.message.slice('WARNING: '.length))
  else if (data.message?.startsWith('Importing data for model')) stage.value = 2
  else if (/^Importing (schema|users)/.test(data.message ?? '')) stage.value = Math.max(stage.value, 1)

  progressRef.value?.pushProgress(data.message, 'progress')
  lastProgress.value = { msg: data.message, status: 'progress' }
}

const onStatus = async (status: JobStatus, data?: any) => {
  lastProgress.value = { msg: data?.message, status }
  try {
    if (status === JobStatus.COMPLETED) {
      showGoToDashboardButton.value = true

      if (syncOptions.value.workspaceMode || syncOptions.value.newBase) {
        await basesStore.loadProjects()
      } else {
        await baseStore.loadProject()
      }

      progressRef.value?.pushProgress('Done!', status)
      refreshCommandPalette()
      // TODO: add tab of the first table
    } else if (status === JobStatus.FAILED) {
      if (syncOptions.value.workspaceMode || syncOptions.value.newBase) {
        await basesStore.loadProjects()
      } else {
        await baseStore.loadProject()
      }
      goBack.value = true
      progressRef.value?.pushProgress(data?.error?.message, status)

      lastProgress.value = { msg: data?.error?.message, status }

      refreshCommandPalette()
    }
  } catch (e: any) {
    console.log('Error while loading project(s)', e)
  }
}

const dialogShow = computed({
  get: () => modelValue,
  set: (v) => emit('update:modelValue', v),
})

function unsubscribeFromJob() {
  if (!listeningJobId.value) return
  $poller.unsubscribe({ id: listeningJobId.value })
  listeningJobId.value = null
}

function subscribeToJob(jobId: string) {
  unsubscribeFromJob()
  listeningJobId.value = jobId

  $poller.subscribe(
    { id: jobId },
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
        if (data.status) {
          onStatus(data.status as JobStatus, data.data)
        } else {
          step.value = 2
          onLog(data.data as any)
        }
      } else {
        listeningForUpdates.value = false
      }
    },
  )
}

// The window can close while a request is under way.
let isUnmounted = false

const isClosed = () => isUnmounted || !dialogShow.value

function resetProgress() {
  lastProgress.value = null
  stage.value = 0
  warnings.value = []
  withoutAccess.value = []
  isEveryoneShown.value = false
}

async function importFromLink() {
  const link = pastedLink.value.trim()
  if (!activeWorkspace.value?.id || !link || isPulling.value) return

  if (!link.includes('migration=')) {
    message.error(t('msg.error.copyLinkFromSettings'))
    return
  }

  $e('c:import:nocodb:start')

  isPulling.value = true
  try {
    const res = (await $api.internal.postOperation(
      activeWorkspace.value.id,
      baseId,
      { operation: 'pullRemoteBase' },
      { baseId, migrationUrl: link, newBase: syncOptions.value.newBase },
    )) as { id: string }

    if (isClosed()) return

    // Only the receive flow takes a whole workspace.
    syncOptions.value.workspaceMode = false
    resetProgress()
    step.value = 2
    subscribeToJob(res.id)
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    isPulling.value = false
  }
}

async function startListening() {
  const workspaceId = activeWorkspace.value?.id
  if (!workspaceId) return

  $e('c:import:nocodb:link:create')

  listeningImport.value = true

  try {
    const res = await $api.internal.postOperation(
      workspaceId,
      baseId,
      {
        operation: 'listenRemoteImport',
      },
      syncOptions.value,
    )

    if (isClosed()) {
      // Nobody has seen this link.
      await $api.internal.postOperation(workspaceId, baseId, { operation: 'abortRemoteImport' }, { secret: res.secret })
      return
    }

    syncOptions.value.secretToken = res.secret
    subscribeToJob(res.id)

    await copy(migrationUrl.value)
    message.toast(t('msg.info.copiedToClipboard'))
  } catch (e: any) {
    console.error(e)
    if (isClosed()) return
    message.error(t('msg.error.failedToStartListening'))
    listeningImport.value = false
  }

  // await createOrUpdate()
  // await sync()
}

async function abortListening() {
  if (!activeWorkspace.value?.id) return

  if (syncOptions.value.secretToken) {
    await $api.internal.postOperation(
      activeWorkspace.value.id,
      baseId,
      {
        operation: 'abortRemoteImport',
      },
      {
        secret: syncOptions.value.secretToken,
      },
    )
  }

  unsubscribeFromJob()

  listeningImport.value = false
  listeningForUpdates.value = false
  dialogShow.value = false
  emit('back')
}

async function retryImport() {
  unsubscribeFromJob()
  // A link works once, so the failed import used it up.
  pastedLink.value = ''
  step.value = 1
  resetProgress()
  syncOptions.value.secretToken = null
  listeningImport.value = false
}

function goToBase() {
  const workspaceId = activeWorkspace.value?.id ?? 'nc'

  // newBase / workspaceMode create base(s) elsewhere — land on the workspace
  // dashboard. Otherwise go to the base that received the migration.
  const path = syncOptions.value.workspaceMode || syncOptions.value.newBase ? `/${workspaceId}` : `/${workspaceId}/${baseId}`

  // Full document load (not a router push) so every per-base store — docs tree,
  // dashboards, scripts, workflows, … — is rebuilt from the server. A targeted
  // store refresh would silently miss any newly migratable entity type.
  window.location.href = path
}

const isInProgress = computed(() => {
  return !lastProgress.value || ![JobStatus.COMPLETED, JobStatus.FAILED].includes(lastProgress.value?.status)
})

const isFailed = computed(() => lastProgress.value?.status === JobStatus.FAILED)

const isNewBase = computed(() => syncOptions.value.workspaceMode || syncOptions.value.newBase)

const heading = computed(() => {
  if (step.value === 1) return { title: t('labels.nocodbTransfer.importTitle'), hint: t('labels.nocodbTransfer.importHint') }
  if (isInProgress.value) return { title: t('labels.nocodbTransfer.copyingTitle'), hint: t('labels.nocodbTransfer.copyingHint') }
  if (isFailed.value) return { title: t('labels.nocodbTransfer.failedTitle'), hint: t('labels.nocodbTransfer.failedHint') }
  return { title: t('labels.nocodbTransfer.doneTitle'), hint: t('labels.nocodbTransfer.doneHint') }
})

const isLogShown = ref(false)

// Hidden on purpose: double-clicking the logo shows the raw log while copying,
// and the advanced options before that.
function onLogoDblClick() {
  if (step.value === 2) isLogShown.value = !isLogShown.value
  else advancedOptionsCounter.value++
}

const collapseKey = ref('')

onMounted(async () => {
  await focusModalWrap('nc-modal-nocodb-import')
})

onUnmounted(() => {
  isUnmounted = true
  unsubscribeFromJob()
})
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
    width="512px"
    wrap-class-name="nc-modal-nocodb-import"
    hide
    @keydown.esc="dialogShow = false"
  >
    <div class="flex items-start gap-3.5 mb-5">
      <GeneralIcon
        icon="nocodb1"
        class="flex-none w-7 h-7"
        data-testid="nc-nocodb-import-logo"
        @mousedown.prevent
        @dblclick="onLogoDblClick"
      />
      <div class="min-w-0">
        <div class="text-subHeading2 text-nc-content-gray-emphasis">{{ heading.title }}</div>
        <div class="text-nc-content-gray-subtle2">{{ heading.hint }}</div>
      </div>
    </div>

    <div v-if="step === 1">
      <GeneralOptionCards
        v-if="appInfo.isCloud"
        v-model:value="mode"
        class="mb-5"
        :question="$t('labels.nocodbTransfer.whereFrom')"
        :options="modeOptions"
        :disabled="listeningImport || isPulling"
        data-testid="nc-nocodb-import-mode"
      />

      <div v-if="mode === 'link'" class="flex flex-col gap-4 mb-4">
        <GeneralNumberedSteps
          :steps="[
            $t('labels.nocodbTransfer.openSettings'),
            $t('labels.nocodbTransfer.getLinkThere'),
            $t('labels.nocodbTransfer.pasteHere'),
          ]"
        />
        <NcInput
          v-model:value="pastedLink"
          class="nc-input-sm !rounded-lg"
          :placeholder="$t('placeholder.pasteLink')"
          :aria-label="$t('labels.nocodbTransfer.linkFromOther')"
          :disabled="isPulling"
          data-testid="nc-nocodb-import-link"
          @press-enter="importFromLink"
        />
        <div class="text-bodySm text-nc-content-gray-muted">{{ $t('labels.nocodbTransfer.exportPlanHint') }}</div>
      </div>

      <div v-else class="flex flex-col gap-4 mb-4">
        <div v-if="listeningImport" class="h-8">
          <LazyGeneralCopyInput :model-value="migrationUrl" class="nc-input-shared-base" />
        </div>
        <GeneralNumberedSteps
          :steps="[
            ...(listeningImport ? [] : [$t('labels.nocodbTransfer.getLinkFirst')]),
            $t('labels.nocodbTransfer.openSettings'),
            $t('labels.nocodbTransfer.pasteInSettings'),
          ]"
        />
        <div v-if="listeningImport" role="status" class="flex items-center gap-2.5 px-3.5 py-3 rounded-lg bg-nc-bg-brand">
          <GeneralLoader size="medium" />
          <span>{{ $t('labels.nocodbTransfer.waiting') }}</span>
        </div>
      </div>

      <button
        v-if="!appInfo.isCloud && !listeningImport"
        type="button"
        class="nc-import-swap"
        :disabled="isPulling"
        data-testid="nc-nocodb-import-swap"
        @click="mode = mode === 'link' ? 'receive' : 'link'"
      >
        {{ $t(mode === 'link' ? 'labels.nocodbTransfer.getLinkHereInstead' : 'labels.nocodbTransfer.pasteLinkInstead') }}
      </button>

      <NcForm ref="form" :model="syncOptions" name="quick-import-nocodb-form" layout="horizontal" class="!m-0 w-full">
        <NcButton
          v-if="advancedOptionsEnabled && !listeningImport"
          class="!mt-2 -ml-1.75"
          type="text"
          size="small"
          @click="collapseKey = !collapseKey ? 'advanced-settings' : ''"
        >
          {{ $t('title.advancedSettings') }}
          <GeneralIcon
            icon="chevronDown"
            class="ml-2 !transition-all !transform"
            :class="{ '!rotate-180': collapseKey === 'advanced-settings' }"
          />
        </NcButton>

        <NcCollapse v-if="!listeningImport" v-model:active-key="collapseKey" ghost class="nc-import-collapse">
          <NcCollapsePanel key="advanced-settings">
            <div class="mb-2">
              <NcCheckbox v-model:checked="syncOptions.newBase"> {{ $t('title.newProj') }} </NcCheckbox>
            </div>

            <div v-if="mode === 'receive'" class="mt-2">
              <NcCheckbox v-model:checked="syncOptions.workspaceMode"> {{ $t('labels.workspaceMode') }} </NcCheckbox>
            </div>

            <!--
            <div class="my-2">
              <NcCheckbox v-model:checked="syncSource.details.options.syncViews">
                Import Workspace Mode
              </NcCheckbox>
            </div>
            -->
          </NcCollapsePanel>
        </NcCollapse>
      </NcForm>
    </div>

    <div v-if="step === 2">
      <GeneralProgressPanel
        v-show="isLogShown"
        ref="progressRef"
        class="w-full h-[200px] mb-4"
        data-testid="nc-nocodb-import-log"
      />

      <ul v-if="isInProgress" class="flex flex-col gap-3.5 list-none !m-0 !p-0" role="status">
        <li
          v-for="(label, i) of stages"
          :key="label"
          class="flex items-center gap-3"
          :class="
            i > stage ? 'text-nc-content-gray-muted' : i === stage ? 'font-bold text-nc-content-gray' : 'text-nc-content-gray'
          "
        >
          <GeneralIcon v-if="i < stage" icon="checkFill" class="flex-none w-4 h-4 text-white" />
          <GeneralLoader v-else-if="i === stage" size="medium" class="flex-none" />
          <span v-else class="flex-none w-4 h-4 rounded-full border-1 border-nc-border-gray-dark" />
          {{ label }}
        </li>
      </ul>

      <div
        v-else-if="isFailed"
        role="alert"
        class="flex items-start gap-3 p-4 rounded-xl border-1 border-nc-border-gray-medium text-nc-content-gray"
      >
        <GeneralIcon icon="ncAlertCircleFilled" class="flex-none w-4 h-4 mt-0.5 text-nc-content-red-medium" />
        <span class="min-w-0 break-words">{{ lastProgress?.msg || $t('msg.error.importError') }}</span>
      </div>

      <div
        v-if="!isInProgress && (warnings.length || withoutAccess.length)"
        class="flex flex-col gap-3"
        :class="{ 'mt-3': isFailed }"
      >
        <div
          v-if="withoutAccess.length"
          class="p-4 rounded-xl border-1 border-nc-border-gray-medium"
          data-testid="nc-nocodb-import-without-access"
        >
          <div class="font-semibold text-nc-content-gray">
            {{ $t('labels.nocodbTransfer.withoutAccess', { count: withoutAccess.length }, withoutAccess.length) }}
          </div>
          <div class="text-nc-content-gray-subtle2">{{ $t('labels.nocodbTransfer.withoutAccessHint') }}</div>
          <ul class="flex flex-col gap-2 list-none !mt-3 !mb-0 !p-0 max-h-38 overflow-auto nc-scrollbar-thin">
            <li v-for="person of peopleShown" :key="person.email" class="flex items-center justify-between gap-3">
              <span class="min-w-0 truncate text-nc-content-gray">{{ person.email }}</span>
              <span class="flex-none text-nc-content-gray-muted">{{ $t(`objects.roleType.${person.role}`) }}</span>
            </li>
          </ul>
          <NcButton
            v-if="peopleShown.length < withoutAccess.length"
            type="text"
            size="small"
            class="!mt-2 -ml-2"
            data-testid="nc-nocodb-import-show-everyone"
            @click="isEveryoneShown = true"
          >
            {{ $t('labels.nocodbTransfer.showEveryone', { count: withoutAccess.length }) }}
          </NcButton>
        </div>
        <div
          v-if="warnings.length"
          class="p-4 rounded-xl border-1 border-nc-border-gray-medium max-h-50 overflow-auto nc-scrollbar-thin"
          data-testid="nc-nocodb-import-warnings"
        >
          <div class="font-semibold text-nc-content-gray mb-1">{{ $t('labels.nocodbTransfer.needsAttention') }}</div>
          <div v-for="(warning, i) of warnings" :key="i" class="text-nc-content-gray-subtle2 break-words">{{ warning }}</div>
        </div>
      </div>

      <div v-if="!isInProgress" class="text-right mt-5">
        <NcButton v-if="isFailed" size="small" @click="retryImport">
          {{ $t('labels.nocodbTransfer.tryAgain') }}
        </NcButton>
        <NcButton v-else size="small" @click="goToBase">
          {{ $t(isNewBase ? 'labels.nocodbTransfer.openWorkspace' : 'labels.nocodbTransfer.openProject') }}
        </NcButton>
      </div>
    </div>

    <template #footer>
      <div v-if="step === 1" class="flex justify-between mt-5">
        <NcButton
          v-if="!listeningImport"
          key="back"
          type="text"
          :disabled="isPulling"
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
        </NcButton>
        <NcButton v-else key="abort" type="secondary" size="small" @click="abortListening">
          {{ $t('general.cancel') }}
        </NcButton>

        <NcButton
          v-if="mode === 'link'"
          type="primary"
          class="nc-btn-nocodb-import"
          size="small"
          :loading="isPulling"
          :disabled="!pastedLink.trim()"
          data-testid="nc-nocodb-import-link-btn"
          @click="importFromLink"
        >
          {{ $t('labels.nocodbTransfer.start') }}
        </NcButton>
        <NcButton v-else-if="!listeningImport" type="primary" class="nc-btn-nocodb-import" size="small" @click="startListening">
          {{ $t('labels.nocodbTransfer.getLink') }}
        </NcButton>
      </div>
    </template>
  </NcDialog>
</template>

<style lang="scss" scoped>
.nc-import-collapse :deep(.ant-collapse-header) {
  display: none !important;
}

.nc-import-swap {
  @apply p-0 border-0 bg-transparent text-left text-bodySm text-nc-content-gray-muted underline cursor-pointer hover:text-nc-content-gray;
}
</style>

<style lang="scss">
.nc-modal-nocodb-import .ant-modal-footer {
  @apply !border-none !p-0;
}
.nc-modal-nocodb-import .ant-collapse-content-box {
  padding-left: 6px;
}
</style>
