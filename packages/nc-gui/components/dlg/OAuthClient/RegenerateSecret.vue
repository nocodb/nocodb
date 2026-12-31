<script lang="ts" setup>
import type { OAuthClient } from 'nocodb-sdk'

const props = defineProps<Props>()

const emits = defineEmits<Emits>()

const { t } = useI18n()

interface Props {
  modelValue: boolean
  oauthClient: OAuthClient
}

interface Emits {
  (event: 'update:modelValue', data: boolean): void
  (event: 'regenerated'): void
}

const { oauthClient } = props

const vModel = useVModel(props, 'modelValue', emits)

const { regenerateClientSecret } = useOAuthClients()

const isRegenerating = ref(false)

async function onRegenerate() {
  if (!oauthClient.client_id) return

  try {
    isRegenerating.value = true
    const updated = await regenerateClientSecret(oauthClient.client_id)

    if (updated) {
      message.success(t('msg.success.clientSecretRegenerated'))
      vModel.value = false
      emits('regenerated')
    }
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    isRegenerating.value = false
  }
}
</script>

<template>
  <GeneralModal
    v-model:visible="vModel"
    size="small"
    class="!w-[440px]"
    :mask-closable="!isRegenerating"
    :keyboard="!isRegenerating"
  >
    <div class="flex flex-col gap-4 p-6">
      <div class="flex items-start gap-3">
        <GeneralIcon icon="alertTriangle" class="flex-none !text-nc-orange-500 h-5 w-5 mt-0.5" />
        <div class="flex flex-col gap-1">
          <h3 class="text-subHeading2 text-nc-content-gray-emphasis">{{ $t('labels.regenerateClientSecret') }}</h3>
          <div class="text-sm text-nc-content-gray-subtle">
            Are you sure you want to regenerate the client secret for
            <span class="font-semibold">{{ oauthClient.client_name }}</span
            >?
          </div>
        </div>
      </div>

      <div class="flex flex-row items-center py-2.25 px-2.5 bg-nc-bg-gray-extralight rounded-lg text-nc-content-gray-subtle">
        <div
          class="text-ellipsis overflow-hidden select-none w-full"
          :style="{ wordBreak: 'keep-all', whiteSpace: 'nowrap', display: 'inline' }"
        >
          <span>
            {{ oauthClient.client_name }}
          </span>
        </div>
      </div>

      <div class="flex justify-end gap-2 mt-2">
        <NcButton type="secondary" size="small" @click="vModel = false"> {{ $t('general.cancel') }} </NcButton>
        <NcButton type="danger" size="small" :loading="isRegenerating" @click="onRegenerate">
          {{ isRegenerating ? 'Regenerating...' : 'Regenerate secret' }}
        </NcButton>
      </div>
    </div>
  </GeneralModal>
</template>
