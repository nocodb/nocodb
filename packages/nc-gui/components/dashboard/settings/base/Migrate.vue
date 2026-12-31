<script setup lang="ts">
import dayjs from 'dayjs'

const { $api, $e } = useNuxtApp()

const { t } = useI18n()

const { copy } = useCopy()

const baseStore = useBase()
const basesStore = useBases()
const { base } = storeToRefs(baseStore)

const { appInfo } = useGlobal()

const { activeWorkspaceId } = storeToRefs(useWorkspace())

const _projectId = inject(ProjectIdInj, undefined)

const baseId = computed(() => _projectId?.value ?? base.value?.id)

const workspaceId = computed(() => base.value?.fk_workspace_id ?? activeWorkspaceId.value)

// 'send' pastes a link from the other NocoDB, 'link' creates one here. Everyone
// can reach Cloud, so a project on Cloud always starts with a link of its own.
const mode = ref<'send' | 'link'>(isEeUI && appInfo.value.isCloud ? 'link' : 'send')

const modeOptions = computed(() => [
  { value: 'send', label: t('labels.nocodbTransfer.cloud'), description: t('labels.nocodbTransfer.cloudHint') },
  { value: 'link', label: t('labels.nocodbTransfer.otherSelfHosted'), description: t('labels.nocodbTransfer.selfHostedHint') },
])

const sent = ref(false)

const migrationUrl = ref('')

const migrating = ref(false)

const migrationLink = ref<{ id: string; url: string; expires_at: string } | null>(null)

const isLinkLoading = ref(false)

const linkExpiry = computed(() => (migrationLink.value ? dayjs(migrationLink.value.expires_at).format('HH:mm') : ''))

async function migrateData() {
  if (migrating.value) return

  if (!migrationUrl.value.includes('secret=')) {
    message.error(t('msg.error.copyLinkFromImport'))
    return
  }

  $e('c:base:migrate:send')

  migrating.value = true
  sent.value = false
  try {
    const { data } = await $api.instance.post(`/api/v2/meta/migrate/${baseId.value}`, {
      migrationUrl: migrationUrl.value.trim(),
    })

    // The destination's own refusal comes back in a successful response.
    if (data?.base_id) {
      sent.value = true
      migrationUrl.value = ''
    } else {
      message.error(data?.message || data?.msg || t('msg.error.migrationFailed'))
    }
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    migrating.value = false
  }
}

async function createLink() {
  if (!workspaceId.value || !baseId.value || isLinkLoading.value) return

  $e('c:base:migrate:link:create')

  isLinkLoading.value = true
  try {
    migrationLink.value = (await $api.internal.postOperation(
      workspaceId.value,
      baseId.value,
      { operation: 'createMigrationLink' },
      {},
    )) as { id: string; url: string; expires_at: string }
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
    return
  } finally {
    isLinkLoading.value = false
  }

  try {
    await copy(migrationLink.value.url)
    message.toast(t('msg.info.copiedToClipboard'))
  } catch {
    // The link stays on screen with its own copy button.
  }
}

async function cancelLink() {
  if (!workspaceId.value || !baseId.value || !migrationLink.value || isLinkLoading.value) return

  if (dayjs().isAfter(migrationLink.value.expires_at)) {
    migrationLink.value = null
    return
  }

  $e('c:base:migrate:link:revoke')

  isLinkLoading.value = true
  try {
    await $api.internal.postOperation(
      workspaceId.value,
      baseId.value,
      { operation: 'revokeMigrationLink' },
      { id: migrationLink.value.id },
    )
    migrationLink.value = null
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    isLinkLoading.value = false
  }
}

onMounted(async () => {
  try {
    await basesStore.loadProject(baseId.value!, true)
  } catch (e: any) {
    // ignore
  }
})
</script>

<template>
  <!-- Title and description live in the shell header. -->
  <div
    data-testid="nc-settings-subtab-migrate"
    class="flex flex-col h-full nc-shell-gutter pb-6 pt-3 overflow-auto nc-scrollbar-thin"
  >
    <div class="flex flex-col w-full max-w-160 gap-6">
      <GeneralOptionCards
        v-if="isEeUI && !appInfo.isCloud"
        v-model:value="mode"
        :question="$t('labels.nocodbTransfer.whereTo')"
        :options="modeOptions"
        :disabled="migrating || isLinkLoading"
        data-testid="nc-migrate-mode"
      />

      <template v-if="mode === 'send'">
        <GeneralNumberedSteps
          :steps="[
            $t('labels.nocodbTransfer.openImport'),
            $t('labels.nocodbTransfer.pickSelfHosted'),
            $t('labels.nocodbTransfer.pasteHere'),
          ]"
        />
        <div class="flex gap-2">
          <NcInput
            v-model:value="migrationUrl"
            class="nc-input-sm !rounded-lg nc-input-api-key flex-1 min-w-0"
            :placeholder="$t('placeholder.pasteLink')"
            :aria-label="$t('labels.nocodbTransfer.linkFromOther')"
            :disabled="migrating"
            @press-enter="migrationUrl.trim() && migrateData()"
          />
          <NcButton
            type="primary"
            size="small"
            :loading="migrating"
            :disabled="!migrationUrl.trim()"
            data-testid="nc-migrate-btn"
            @click="migrateData"
          >
            {{ $t('labels.nocodbTransfer.start') }}
          </NcButton>
        </div>
        <div
          v-if="sent"
          role="status"
          class="flex items-start gap-3 p-4 rounded-xl border-1 border-nc-border-gray-medium"
          data-testid="nc-migrate-sent"
        >
          <GeneralIcon icon="checkFill" class="flex-none w-4 h-4 mt-0.5 text-white" />
          <div>
            <div class="font-bold text-nc-content-gray">{{ $t('labels.nocodbTransfer.sentTitle') }}</div>
            <div class="text-nc-content-gray-subtle2">{{ $t('labels.nocodbTransfer.sentHint') }}</div>
          </div>
        </div>
      </template>

      <template v-else-if="migrationLink">
        <div class="h-8" data-testid="nc-migration-link">
          <GeneralCopyInput :model-value="migrationLink.url" />
        </div>
        <GeneralNumberedSteps :steps="[$t('labels.nocodbTransfer.openImport'), $t('labels.nocodbTransfer.pasteThere')]" />
        <div class="text-bodySm text-nc-content-gray-muted">
          {{ $t('labels.nocodbTransfer.linkExpiry', { time: linkExpiry }) }}
        </div>
        <NcButton
          class="self-start"
          type="secondary"
          size="small"
          :loading="isLinkLoading"
          data-testid="nc-migration-link-cancel"
          @click="cancelLink"
        >
          {{ $t('labels.nocodbTransfer.turnOffLink') }}
        </NcButton>
      </template>

      <template v-else>
        <div class="text-nc-content-gray-subtle2">{{ $t('labels.nocodbTransfer.getLinkHint') }}</div>
        <NcButton
          class="self-start"
          type="primary"
          size="small"
          :loading="isLinkLoading"
          data-testid="nc-migration-link-create"
          @click="createLink"
        >
          {{ $t('labels.nocodbTransfer.getLink') }}
        </NcButton>
      </template>

      <div
        class="flex flex-col items-start gap-1.5 pt-4 border-t-1 border-nc-border-gray-medium text-bodySm text-nc-content-gray-muted"
      >
        <div>{{ $t('labels.nocodbTransfer.notIncluded') }}</div>
        <button
          v-if="isEeUI && (migrationLink || appInfo.isCloud)"
          type="button"
          class="nc-migrate-swap"
          :disabled="migrating || isLinkLoading"
          data-testid="nc-migrate-swap"
          @click="mode = mode === 'link' ? 'send' : 'link'"
        >
          {{ $t(mode === 'link' ? 'labels.nocodbTransfer.linkNotOpening' : 'labels.nocodbTransfer.getLinkHereInstead') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-migrate-swap {
  @apply p-0 border-0 bg-transparent text-left text-nc-content-gray-muted underline cursor-pointer hover:text-nc-content-gray;
}
</style>
