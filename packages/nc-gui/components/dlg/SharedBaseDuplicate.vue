<script setup lang="ts">
import { WorkspaceUserRoles } from 'nocodb-sdk'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits(['update:modelValue'])

const { workspacesList } = storeToRefs(useWorkspace())

const { appInfo } = useGlobal()

const isEeActive = computed(() => !!appInfo.value?.ee)

const { duplicateSharedBase, isLoading, options, selectedWorkspace, isUseThisTemplate, templateName } = useCopySharedBase()

const dialogShow = useVModel(props, 'modelValue', emit)

const _duplicate = async () => {
  if (!selectedWorkspace.value && isEeUI) return

  await duplicateSharedBase({
    workspaceId: selectedWorkspace.value ?? 'nc',
    onComplete: () => {
      dialogShow.value = false
    },
  })
}

const filterWorkspace = (workspace: NcWorkspace) => {
  if (!workspace) return false

  return [WorkspaceUserRoles.OWNER, WorkspaceUserRoles.CREATOR].includes(workspace.roles as WorkspaceUserRoles)
}
</script>

<template>
  <GeneralModal
    v-model:visible="dialogShow"
    :mask-closable="!isLoading"
    :keyboard="!isLoading"
    class="!w-[30rem]"
    wrap-class-name="nc-modal-project-duplicate"
  >
    <div>
      <div class="text-subHeading2 self-center text-nc-content-gray-emphasis">
        <template v-if="isUseThisTemplate">
          {{ templateName || $t('labels.useThisTemplate') }}
        </template>
        <template v-else> {{ $t('general.duplicate') }} {{ toMidSentence($t('labels.sharedBase')) }} </template>
      </div>

      <template v-if="isEeUI">
        <div class="mt-4 mb-2">
          {{
            isUseThisTemplate ? $t('labels.chooseWorkspaceToApplyTemplate') : $t('labels.selectWorkspaceToDuplicateSharedBaseTo')
          }}
        </div>

        <NcListWorkspaceSelector
          v-model:value="selectedWorkspace"
          :placeholder="$t('placeholder.selectWorkspace')"
          force-layout="vertical"
          disable-label
          :workspace-list="workspacesList"
          :filter-workspace="filterWorkspace"
        />
      </template>

      <template v-if="!isUseThisTemplate">
        <div class="self-center text-nc-content-gray-muted mt-4">{{ $t('title.advancedSettings') }}</div>

        <NcDivider class="!m-0 !p-0 !my-2" />

        <div class="flex flex-col items-start gap-2 pt-2">
          <NcCheckbox v-model:checked="options.includeData">{{ $t('labels.includeData') }}</NcCheckbox>
          <NcCheckbox v-model:checked="options.includeViews">{{ $t('labels.includeView') }}</NcCheckbox>
        </div>
      </template>

      <div
        v-if="isEeActive"
        class="mt-4 flex gap-3 cursor-pointer leading-5 text-nc-content-gray font-medium items-center"
        @click="options.includeInterfaces = !options.includeInterfaces"
      >
        <NcSwitch :checked="options.includeInterfaces" />
        {{ $t('labels.includeInterfaces') }}
      </div>
    </div>
    <div
      class="flex flex-row gap-x-2 pt-2.5 justify-end"
      :class="{
        'mt-2.5': !isUseThisTemplate,
        'mt-4.5': isUseThisTemplate,
      }"
    >
      <NcButton key="back" type="secondary" size="small" :disabled="isLoading" @click="dialogShow = false">{{
        $t('general.cancel')
      }}</NcButton>
      <NcButton
        key="submit"
        v-e="['a:shared-base:duplicate']"
        size="small"
        :loading="isLoading"
        :disabled="!selectedWorkspace && isEeUI"
        @click="_duplicate"
      >
        {{ isUseThisTemplate ? $t('general.apply') : $t('general.confirm') }}
      </NcButton>
    </div>
  </GeneralModal>
</template>
