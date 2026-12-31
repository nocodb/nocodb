<script setup lang="ts">
import { OAuthClientType, PublicAttachmentScope } from 'nocodb-sdk'

const props = defineProps<{
  visible: boolean
}>()

const emits = defineEmits(['update:visible'])

const modalVisible = useVModel(props, 'visible', emits)

const { t } = useI18n()

const oauthStore = useOAuthClients()

const { createOAuthClient } = oauthStore

const { getPossibleAttachmentSrc } = useAttachment()

const supportedDocs: SupportedDocsType[] = [
  {
    title: 'NocoDB OAuth client setup',
    href: 'https://docs.nocodb.com/nc-gui/oauth-client-setup',
  },
  {
    title: 'NocoDB OAuth Client Setup',
    href: 'https://docs.nocodb.com/nc-gui/oauth-client-setup',
  },
]

// Form data
const clientRef = reactive({
  client_name: '',
  client_type: OAuthClientType.PUBLIC,
  client_description: '',
  client_uri: '',
  logo_uri: null,
  redirect_uris: '',
  allowed_grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
})

const loading = ref(false)
const titleDomRef = ref<HTMLInputElement>()
const createdClient = ref<any>(null)
const showSuccessView = ref(false)

// Validation rules
const validators = computed(() => ({
  client_name: [
    { required: true, message: t('msg.error.fieldRequired') },
    { min: 2, max: 255, message: 'Application name must be between 2 and 255 characters' },
  ],
  client_uri: [
    {
      validator: (_: any, _value: string) => {
        return Promise.resolve()
      },
    },
  ],
  redirect_uris: [
    { required: true, message: 'At least one redirect URI is required' },
    {
      validator: (_: any, value: string) => {
        if (!value) return Promise.resolve()

        const uris = value
          .split('\n')
          .map((uri) => uri.trim())
          .filter(Boolean)

        if (uris.length === 0) {
          return Promise.reject(new Error('At least one redirect URI is required'))
        }

        for (const uri of uris) {
          if (!isValidURL(uri)) {
            // return Promise.reject(new Error(`Invalid URL: ${uri}`))
          }
        }

        return Promise.resolve()
      },
    },
  ],
}))

const { validate, validateInfos, clearValidate } = useForm(clientRef, validators)

function resetForm() {
  Object.assign(clientRef, {
    client_name: '',
    client_type: 'public' as OAuthClientType,
    client_description: '',
    client_uri: '',
    logo_uri: '',
    redirect_uris: '',
    allowed_grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  })
  clearValidate()
  showSuccessView.value = false
  createdClient.value = null
}

async function handleSubmit() {
  try {
    await validate()
    loading.value = true

    const redirect_uris = clientRef.redirect_uris
      .split('\n')
      .map((uri) => uri.trim())
      .filter(Boolean)

    // the API rejects an empty logo_uri
    const { logo_uri, ...rest } = clientRef
    const payload = {
      ...rest,
      redirect_uris,
      ...(logo_uri ? { logo_uri } : {}),
    }

    createdClient.value = await createOAuthClient(payload)
    showSuccessView.value = true

    // Show success message
    message.success(t('msg.success.oauthClientCreated'))
  } catch (error: any) {
    if (error.errorFields) {
      // Form validation errors - these will be displayed automatically
      return
    }
  } finally {
    loading.value = false
  }
}

function handleClose() {
  modalVisible.value = false
  resetForm()
}

const { copy } = useCopy()

function copyToClipboard(text: string, label: string) {
  copy(text)
  message.toast(`${label} copied to clipboard!`)
}
</script>

<template>
  <NcModal
    v-model:visible="modalVisible"
    :show-separator="true"
    size="feature"
    nc-modal-class-name="!p-0"
    wrap-class-name="nc-modal-oauth-client-create-edit"
  >
    <template #header>
      <div class="flex w-full items-center p-2 justify-between">
        <div class="flex items-center gap-3 pl-1 flex-1">
          <GeneralIcon class="text-nc-content-gray-emphasis h-5 w-5" icon="ncLock" />
          <span class="text-subHeading2 text-nc-content-gray-emphasis truncate"> {{ $t('labels.createOauthClient') }} </span>
        </div>

        <div class="flex justify-end items-center gap-3 pr-0.5 flex-1">
          <NcButton
            v-if="!showSuccessView"
            type="primary"
            html-type="submit"
            size="small"
            :loading="loading"
            @click="handleSubmit"
          >
            {{ loading ? 'Creating...' : 'Create OAuth client' }}
          </NcButton>
          <NcButton v-if="showSuccessView" type="primary" size="small" @click="handleClose"> {{ $t('general.done') }} </NcButton>
          <NcButton type="text" size="small" data-testid="nc-close-oauth-modal" @click.stop="handleClose">
            <GeneralIcon icon="close" />
          </NcButton>
        </div>
      </div>
    </template>

    <div class="flex flex-1 min-h-0 bg-nc-bg-default rounded-b-2xl">
      <div
        ref="containerElem"
        class="h-full flex-1 flex flex-col overflow-y-auto scroll-smooth nc-scrollbar-thin px-4 md:px-24 py-6 mx-auto"
      >
        <!-- Success View -->
        <div v-if="showSuccessView" class="flex flex-col max-w-[640px] w-full mx-auto gap-6">
          <NcAlert type="info">
            <template #message> {{ $t('msg.success.oauthClientCreatedTitle') }} </template>
            <template #description>
              {{ $t('msg.info.oauthClientSecretCopyWarning') }}
            </template>
          </NcAlert>

          <div class="flex flex-col gap-4">
            <div class="flex flex-col gap-2">
              <label class="text-nc-content-gray-subtle text-sm">{{ $t('labels.clientId') }}</label>
              <div class="flex items-center gap-2">
                <NcInput :value="createdClient?.client_id" readonly class="nc-input-shadow !rounded-lg flex-1" />
                <NcButton type="secondary" size="small" @click="copyToClipboard(createdClient?.client_id, 'Client ID')">
                  <GeneralIcon icon="copy" />
                </NcButton>
              </div>
            </div>

            <div v-if="createdClient?.client_secret" class="flex flex-col gap-2">
              <label class="text-nc-content-gray-subtle text-sm">{{ $t('labels.clientSecret') }}</label>
              <div class="flex items-center gap-2">
                <NcInput :value="createdClient?.client_secret" readonly class="nc-input-shadow !rounded-lg flex-1" />
                <NcButton type="secondary" size="small" @click="copyToClipboard(createdClient?.client_secret, 'Client Secret')">
                  <GeneralIcon icon="copy" />
                </NcButton>
              </div>
            </div>
          </div>
        </div>

        <!-- Create Form -->
        <div v-else class="flex flex-col max-w-[640px] w-full mx-auto gap-3">
          <NcForm :model="clientRef" name="create-oauth-client" layout="vertical" class="flex flex-col gap-6">
            <NcFormItem v-bind="validateInfos.client_name" class="!mb-0 flex-1">
              <template #label>
                <span class="text-nc-content-gray-subtle">Application name</span>
              </template>
              <template #extra>
                <span class="text-xs text-nc-content-gray-muted">{{ $t('labels.oauthClientNameHint') }}</span>
              </template>
              <NcInput
                ref="titleDomRef"
                v-model:value="clientRef.client_name"
                :placeholder="$t('placeholder.oauthClientName')"
                class="nc-input-shadow !rounded-lg"
              />
            </NcFormItem>

            <NcFormItem v-bind="validateInfos.client_description" class="!mb-0 flex-1">
              <template #label>
                <span class="text-nc-content-gray-subtle">{{ $t('labels.applicationDescription') }}</span>
              </template>
              <template #extra>
                <span class="text-xs text-nc-content-gray-muted">{{ $t('labels.oauthClientDescriptionHint') }}</span>
              </template>
              <NcTextarea
                v-model:value="clientRef.client_description"
                :placeholder="$t('placeholder.oauthClientDescription')"
                :rows="3"
                class="nc-input-shadow !rounded-lg"
              />
            </NcFormItem>

            <NcFormItem :label="$t('labels.homepageUrl')" v-bind="validateInfos.client_uri" class="!mb-0 flex-1">
              <template #label>
                <span class="text-nc-content-gray-subtle">{{ $t('labels.homepageUrl') }}</span>
              </template>
              <NcInput
                v-model:value="clientRef.client_uri"
                placeholder="https://example.com"
                class="nc-input-shadow !rounded-lg"
              />
            </NcFormItem>

            <NcFormItem class="items-start !mb-0" v-bind="validateInfos.logo_uri">
              <template #label>
                <span class="text-nc-content-gray-subtle">{{ $t('general.logo') }}</span>
              </template>
              <template #extra>
                <span class="text-xs text-nc-content-gray-muted">{{ $t('labels.oauthClientLogoHint') }}</span>
              </template>
              <NcFileUpload
                v-model:attachment="clientRef.logo_uri"
                :upload-scope="PublicAttachmentScope.OAUTHCLIENTS"
                upload-path="clients/logos"
                :max-file-size="5"
              >
                <template #content>
                  <div v-if="clientRef.logo_uri" class="flex items-center space-x-3">
                    <CellAttachmentPreviewImage
                      :srcs="getPossibleAttachmentSrc(clientRef.logo_uri)"
                      class="flex-none !object-contain max-h-12 max-w-12 !rounded-lg !m-0"
                      :is-cell-preview="false"
                    />
                  </div>
                </template>
              </NcFileUpload>
            </NcFormItem>

            <!-- Client Type -->
            <NcFormItem class="!mb-0 flex-1">
              <template #label>
                <span class="text-nc-content-gray-subtle">{{ $t('labels.clientType') }}</span>
              </template>
              <template #extra>
                <span class="text-xs text-nc-content-gray-muted">
                  {{ $t('labels.oauthClientTypeHint') }}
                </span>
              </template>
              <NcRadioGroup v-model:value="clientRef.client_type" class="nc-input-shadow">
                <NcRadio value="public">{{ $t('general.public') }}</NcRadio>
                <NcRadio value="confidential">{{ $t('labels.confidential') }}</NcRadio>
              </NcRadioGroup>
            </NcFormItem>

            <!-- Redirect URIs -->
            <NcFormItem v-bind="validateInfos.redirect_uris">
              <template #label>
                <span class="text-nc-content-gray-subtle">Authorization Callback URLs</span>
              </template>
              <template #extra>
                <span class="text-xs text-nc-content-gray-muted">
                  {{ $t('labels.oauthCallbackUrlsHint') }}
                </span>
              </template>
              <NcTextarea
                v-model:value="clientRef.redirect_uris"
                :rows="4"
                placeholder="https://example.com/auth/callback&#10;http://localhost:3000/callback&#10;http://127.0.0.1:3000/callback"
                class="nc-input-shadow !rounded-lg"
              />
            </NcFormItem>
          </NcForm>
        </div>
      </div>

      <NcModalSupportedDocsSidebar class="max-md:hidden">
        <NcModalSupportedDocs :docs="supportedDocs"> </NcModalSupportedDocs>
      </NcModalSupportedDocsSidebar>
    </div>
  </NcModal>
</template>

<style lang="scss">
.nc-modal-oauth-client-create-edit {
  z-index: 1050;
  a {
    @apply !no-underline !text-nc-content-gray-subtle hover:!text-primary;
  }
  .nc-modal-header {
    @apply !mb-0 !pb-0;
  }
}
</style>
