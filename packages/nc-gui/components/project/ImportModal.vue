<script lang="ts" setup>
import type { SourceType } from 'nocodb-sdk'

const props = defineProps<{
  visible: boolean
  source: SourceType
}>()

const emits = defineEmits(['update:visible'])

const source = toRef(props, 'source')

const visible = useVModel(props, 'visible', emits)

const { $e } = useNuxtApp()

const { isMobileMode } = useGlobal()

const { showRecordPlanLimitExceededModal, isEEFeatureBlocked } = useEeConfig()

async function openAirtableImportDialog(baseId?: string, sourceId?: string) {
  if (!baseId || !sourceId) return

  $e('a:actions:import-airtable')

  const isOpen = ref(true)

  await nextTick()
  visible.value = false

  const { close } = useDialog(resolveComponent('DlgAirtableImport'), {
    'modelValue': isOpen,
    'baseId': baseId,
    'sourceId': sourceId,
    'onUpdate:modelValue': closeDialog,
    'showBackBtn': true,
    'onBack': () => {
      visible.value = true
    },
  })

  function closeDialog() {
    isOpen.value = false

    close(1000)
  }
}

async function openNocoDbImportDialog(baseId?: string) {
  if (!baseId) return

  // $e('a:actions:import-nocodb')

  const isOpen = ref(true)

  await nextTick()
  visible.value = false

  const { close } = useDialog(resolveComponent('DlgNocoDbImport'), {
    'modelValue': isOpen,
    'baseId': baseId,
    'onUpdate:modelValue': closeDialog,
    'showBackBtn': true,
    'onBack': () => {
      visible.value = true
    },
  })

  function closeDialog() {
    isOpen.value = false

    close(1000)
  }
}

async function openQuickImportDialog(type: 'csv' | 'excel' | 'json') {
  if (!source.value.id || !source.value.base_id) return

  $e(`a:actions:import-${type}`)

  const isOpen = ref(true)

  await nextTick()
  visible.value = false

  const { close } = useDialog(resolveComponent('DlgQuickImport'), {
    'modelValue': isOpen,
    'importType': type,
    'baseId': source.value.base_id,
    'sourceId': source.value.id,
    'onUpdate:modelValue': closeDialog,
    'showBackBtn': true,
    'onBack': () => {
      visible.value = true
    },
  })

  function closeDialog() {
    isOpen.value = false

    close(1000)
  }
}

const onClick = (type: 'airtable' | 'csv' | 'excel' | 'json' | 'nocodb') => {
  if (showRecordPlanLimitExceededModal()) return

  if (type === 'airtable') {
    openAirtableImportDialog(source.value.base_id, source.value.id)
  } else if (type === 'nocodb') {
    openNocoDbImportDialog(source.value.base_id)
  } else {
    openQuickImportDialog(type)
  }
}
</script>

<template>
  <GeneralModal v-model:visible="visible" width="448px" class="!top-[25vh]">
    <div class="flex flex-col p-4 md:px-6 md:pt-6 md:pb-9">
      <div class="flex items-center gap-3 mb-4 md:mb-6">
        <div class="text-subHeading2 text-nc-content-gray-emphasis">{{ $t('labels.importDataFrom') }}</div>
      </div>
      <NcMenu class="border-1 divide-y-1 nc-import-items-menu overflow-clip">
        <NcMenuItem @click="onClick('airtable')">
          <GeneralIcon icon="importAirtable" class="w-5 h-5" />
          <span class="ml-1 text-[13px] font-bold"> {{ $t('labels.airtable') }} </span>
          <GeneralIcon icon="chevronRight" class="ml-auto text-[18px]" />
        </NcMenuItem>
        <ProjectImportNotion @select="visible = false" />
        <NcMenuItem @click="onClick('csv')">
          <GeneralIcon icon="importCsv" class="w-5 h-5" />
          <span class="ml-1 text-[13px] font-bold"> {{ $t('labels.csv') }} </span>
          <GeneralIcon icon="chevronRight" class="ml-auto text-[18px]" />
        </NcMenuItem>
        <NcMenuItem @click="onClick('json')">
          <GeneralIcon icon="importJson" class="w-5 h-5" />
          <span class="ml-1 text-[13px] font-bold"> {{ $t('labels.jsonCapitalized') }} </span>
          <GeneralIcon icon="chevronRight" class="ml-auto text-[18px]" />
        </NcMenuItem>
        <NcMenuItem @click="onClick('excel')">
          <GeneralIcon icon="importExcel" class="w-5 h-5" />
          <span class="ml-1 text-[13px] font-bold"> {{ $t('labels.excel') }} </span>
          <GeneralIcon icon="chevronRight" class="ml-auto text-[18px]" />
        </NcMenuItem>
        <NcMenuItem v-if="isEeUI && !isEEFeatureBlocked && !isMobileMode" @click="onClick('nocodb')">
          <GeneralIcon icon="nocodb1" class="w-5 h-5" />
          <span class="ml-1 text-[13px] font-bold"> {{ $t('objects.syncData.nocodb') }} </span>
          <GeneralIcon icon="chevronRight" class="ml-auto text-[18px]" />
        </NcMenuItem>
        <!-- <NcMenuItem disabled>
          <GeneralIcon icon="importSheets" class="w-5 h-5 opacity-50" />
          <span class="ml-1 text-[13px] font-bold text-nc-content-gray-muted">
            Sheet
          </span>
          <span class="ml-auto text-primary bg-nc-bg-brand px-1 rounded-md mr-2 font-normal text-[13px]">
            {{ $t('title.comingSoon') }}
          </span>
          <GeneralIcon icon="chevronRight" class="text-[18px]" />
        </NcMenuItem> -->
        <!-- <NcMenuItem disabled>
          <GeneralIcon icon="importSalesforce" class="w-5 h-5 text-white" />
          <span class="ml-1 text-[13px] font-bold text-nc-content-gray-muted">
            Salesforce
          </span>
          <span class="ml-auto text-primary bg-nc-bg-brand px-1 rounded-md mr-2 font-normal text-[13px]">
            {{ $t('title.comingSoon') }}
          </span>
          <GeneralIcon icon="chevronRight" class="text-[18px]" />
        </NcMenuItem> -->
        <!-- <NcMenuItem disabled>
          <GeneralIcon icon="importMonday" class="w-5 h-5" />
          <span class="ml-1 text-[13px] font-bold text-nc-content-gray-muted">
            Monday.com
          </span>
          <span class="ml-auto text-primary bg-nc-bg-brand px-1 rounded-md mr-2 font-normal text-[13px]">
            {{ $t('title.comingSoon') }}
          </span>
          <GeneralIcon icon="chevronRight" class="text-[18px]" />
        </NcMenuItem> -->
      </NcMenu>
    </div>
  </GeneralModal>
</template>

<style lang="scss" scoped>
.nc-import-items-menu {
  padding: 0 !important;
  border-radius: 8px !important;
  & :deep(.nc-menu-item) {
    border: 0px !important;
    &:hover {
      @apply bg-nc-bg-gray-extralight text-nc-content-gray-extreme;
    }
    margin: 0 !important;
    &.ant-menu-item-disabled {
      @apply bg-nc-bg-gray-extralight;
    }
    & .ant-menu-title-content {
      width: 100%;
      display: flex;
      align-items: center;
      & .nc-menu-item-inner {
        width: 100%;
      }
    }
  }
}

.ant-menu-inline,
.ant-menu-vertical,
.ant-menu-vertical-left {
  @apply border-r-nc-border-gray-medium;
}
</style>
