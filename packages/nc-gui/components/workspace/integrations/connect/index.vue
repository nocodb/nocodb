<script setup lang="ts">
import type { IntegrationCategoryType, SyncDataType } from 'nocodb-sdk'

const props = defineProps<{
  open: boolean
  integrationType: IntegrationCategoryType
  integrationSubType: SyncDataType
}>()

const emits = defineEmits(['update:open'])

const {
  connectionDetails,
  connectionUrl,
  connectionHost,
  selectedBase,
  createConnectionDetails,
  getConnectionDetails,
  deleteConnectionDetails,
  dataReflectionEnabled,
  refreshConnection,
} = useDataReflection()

const { t } = useI18n()

const { showWarningModal } = useNcConfirmModal()

const isRefreshing = ref(false)

async function onRefreshConnection(rotate = false) {
  isRefreshing.value = true
  try {
    await refreshConnection({ rotate })
  } catch (e) {
    // Handled in composable
  } finally {
    isRefreshing.value = false
  }
}

function onResetPassword() {
  showWarningModal({
    title: t('labels.resetConnectionPassword'),
    content: t('msg.info.resetConnectionPassword'),
    okText: t('labels.resetConnectionPassword'),
    okProps: { type: 'danger' },
    showCancelBtn: true,
    okCallback: async () => {
      await onRefreshConnection(true)
    },
  })
}

onMounted(async () => {
  await getConnectionDetails()
})
</script>

<template>
  <WorkspaceIntegrationsFormsEditOrAddCommonWrapper v-bind="props" @update:open="emits('update:open', $event)">
    <template v-if="dataReflectionEnabled" #headerRightExtra>
      <NcButton type="secondary" size="small" :disabled="isRefreshing" @click="onRefreshConnection()"
        ><GeneralIcon icon="refresh"
      /></NcButton>
      <NcButton
        type="secondary"
        size="small"
        :disabled="isRefreshing"
        data-testid="nc-data-reflection-reset-password"
        @click="onResetPassword"
        >{{ $t('labels.resetConnectionPassword') }}</NcButton
      >
      <NcButton type="danger" size="small" @click="deleteConnectionDetails">{{ $t('labels.disableConnection') }}</NcButton>
    </template>
    <template #leftPanel="{ class: leftPanelClass }">
      <div :class="leftPanelClass">
        <div
          v-if="!dataReflectionEnabled"
          class="nc-nocodb-connection-details-placeholder flex flex-col gap-8 w-full h-full items-center justify-center text-center mt-10"
        >
          <img
            src="~assets/img/placeholder/nocodb-pg-integration.png"
            class="!w-full !max-w-[864px] flex-none"
            alt="NocoDb X Pg integration"
          />
          <span class="text-base font-bold">{{ $t('labels.connectWithFavoriteTools') }}</span>
          <span class="text-sm text-nc-content-gray-subtle2">{{ $t('msg.info.integrateWithFavoriteTools') }}</span>
          <NcButton size="small" type="primary" @click="createConnectionDetails">
            {{ $t('labels.getConnectionDetails') }}
          </NcButton>
          <div>
            <!-- For spacing  -->
          </div>
        </div>
        <div v-else class="connection-details nc-form-boxes bg-nc-bg-default relative h-full flex flex-col w-full">
          <div class="h-full max-h-[calc(100%_-_65px)] flex">
            <div class="connection-details-left-panel nc-scrollbar-thin relative">
              <div v-if="connectionDetails" class="h-full w-[768px] mx-auto">
                <NcForm
                  ref="form"
                  :model="connectionDetails"
                  hide-required-mark
                  name="external-base-create-form"
                  layout="vertical"
                  no-style
                  class="flex flex-col gap-5.5"
                >
                  <div class="nc-form-section">
                    <div class="nc-form-section-title">{{ $t('general.general') }}</div>
                    <div class="nc-form-section-body">
                      <NcRow :gutter="24">
                        <NcCol :span="12">
                          <NcFormItem :label="$t('labels.connectionName')">
                            <NcInput value="NocoDB" disabled />
                          </NcFormItem>
                        </NcCol>
                      </NcRow>
                    </div>
                  </div>
                  <div class="nc-form-section">
                    <div class="flex items-center justify-between">
                      <div class="nc-form-section-title">{{ $t('labels.connectionDetailsSection') }}</div>
                    </div>

                    <div class="nc-form-section-body">
                      <NcRow :gutter="24">
                        <NcCol :span="24">
                          <NcFormItem :label="$t('labels.connectionUrl')">
                            <LazyGeneralCopyInput v-model="connectionUrl" class="nc-connection-url" />
                          </NcFormItem>
                        </NcCol>
                      </NcRow>

                      <NcRow :gutter="24">
                        <NcCol :span="12">
                          <NcFormItem :label="$t('labels.host')">
                            <LazyGeneralCopyInput v-model="connectionHost" class="nc-connection-host" />
                          </NcFormItem>
                        </NcCol>
                        <NcCol :span="12">
                          <NcFormItem :label="$t('labels.pgPort')">
                            <LazyGeneralCopyInput v-model="connectionDetails.port" class="nc-connection-port" />
                          </NcFormItem>
                        </NcCol>
                      </NcRow>

                      <NcRow :gutter="24">
                        <NcCol :span="12">
                          <NcFormItem :label="$t('labels.username')">
                            <LazyGeneralCopyInput v-model="connectionDetails.username" class="nc-connection-username" />
                          </NcFormItem>
                        </NcCol>
                        <NcCol :span="12">
                          <NcFormItem :label="$t('labels.password')">
                            <LazyGeneralCopyInput v-model="connectionDetails.password" password class="nc-connection-password" />
                          </NcFormItem>
                        </NcCol>
                      </NcRow>

                      <NcRow :gutter="24">
                        <NcCol :span="12">
                          <NcFormItem :label="$t('labels.database')">
                            <LazyGeneralCopyInput v-model="connectionDetails.database" class="nc-connection-database" />
                          </NcFormItem>
                        </NcCol>
                        <NcCol :span="12">
                          <NcFormItem :label="$t('labels.schema')">
                            <LazyWorkspaceIntegrationsConnectSchemaInput v-model="selectedBase" class="nc-connection-schema" />
                          </NcFormItem>
                        </NcCol>
                      </NcRow>
                    </div>
                  </div>

                  <div>
                    <!-- For spacing -->
                  </div>
                </NcForm>
              </div>
              <general-overlay v-else :model-value="true" inline transition class="">
                <div class="flex items-center justify-center h-full w-full !bg-nc-bg-default/85 z-1000">
                  <GeneralLoader size="xlarge" />
                </div>
              </general-overlay>
            </div>
          </div>
        </div>
      </div>
    </template>
    <template v-if="!dataReflectionEnabled" #rightPanel> </template>
  </WorkspaceIntegrationsFormsEditOrAddCommonWrapper>
</template>

<style lang="scss" scoped>
.connection-details-left-panel {
  @apply flex-1 flex justify-center;
}

:deep(.ant-collapse-header) {
  @apply !-mt-4 !p-0 !flex !items-center !cursor-default *:first:flex;
}
:deep(.ant-collapse-icon-position-right > .ant-collapse-item > .ant-collapse-header .ant-collapse-arrow) {
  @apply !right-0;
}

:deep(.ant-collapse-content-box) {
  @apply !px-0 !pb-0 !pt-3;
}

:deep(.ant-form-item-explain-error) {
  @apply !text-xs;
}

:deep(.ant-form-item) {
  @apply mb-0;
}

:deep(.ant-divider) {
  @apply m-0;
}

:deep(.ant-form-item-with-help .ant-form-item-explain) {
  @apply !min-h-0;
}

:deep(.ant-select .ant-select-selector .ant-select-selection-item) {
  @apply font-normal;
}

.connection-details {
  .nc-connection-json-editor {
    @apply min-h-[300px] max-h-[600px];
    resize: vertical;
    overflow-y: auto;
  }

  :deep(.ant-form-item-label > label.ant-form-item-required:after) {
    @apply content-['*'] inline-block text-nc-content-red-medium ml-1;
  }

  :deep(.ant-row:not(.ant-form-item)) {
    @apply !-mx-1.5;
    & > .ant-col {
      @apply !px-1.5;
    }
  }
}
</style>

<style lang="scss">
.nc-edit-or-add-integration-left-panel {
  &:has(.nc-nocodb-connection-details-placeholder) {
    @apply bg-nc-bg-gray-extralight;
  }
}
</style>
