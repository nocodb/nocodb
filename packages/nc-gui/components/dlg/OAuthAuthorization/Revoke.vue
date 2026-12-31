<script lang="ts" setup>
import type { OAuthAuthorization } from '#imports'

const props = defineProps<Props>()

const emits = defineEmits<Emits>()

const { t } = useI18n()

interface Props {
  modelValue: boolean
  authorization: OAuthAuthorization
}

interface Emits {
  (event: 'update:modelValue', data: boolean): void
  (event: 'revoked'): void
}

const { authorization } = props

const vModel = useVModel(props, 'modelValue', emits)

const authStore = useOAuthAuthorizations()

async function onRevoke() {
  if (!authorization.id) return

  try {
    const success = await authStore.revokeAuthorization(authorization.id)

    if (success) {
      message.success(t('msg.success.accessRevoked'))
      vModel.value = false
      emits('revoked')
    }
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  }
}
</script>

<template>
  <GeneralDeleteModal
    v-model:visible="vModel"
    :entity-name="$t('general.authorization')"
    :on-delete="onRevoke"
    :show-default-delete-msg="false"
    :delete-label="$t('general.revoke')"
  >
    <template #entity-preview>
      <div class="text-nc-content-gray-subtle text-sm">
        Are you sure you want to revoke access to

        <span class="font-semibold">{{ authorization.client_name }} </span>.
      </div>

      <div class="flex flex-row items-center mt-2 py-2.25 px-2.5 bg-nc-bg-gray-extralight rounded-lg text-nc-content-gray-subtle">
        <div
          class="text-ellipsis overflow-hidden select-none w-full"
          :style="{ wordBreak: 'keep-all', whiteSpace: 'nowrap', display: 'inline' }"
        >
          <span>
            {{ authorization.client_name }}
          </span>
        </div>
      </div>
    </template>
  </GeneralDeleteModal>
</template>
