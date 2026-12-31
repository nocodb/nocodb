<script setup lang="ts">
import type { VNodeRef } from '@vue/runtime-core'
import type { RuleObject } from '~/utils/formRules'

const props = defineProps<{
  modelValue: boolean
  isCreateNewActionMenu?: boolean
  /** Prefills the name, e.g. from Cmd+K's "Create base “…”". */
  title?: string
}>()

const emit = defineEmits(['update:modelValue'])

const dialogShow = useVModel(props, 'modelValue', emit)

const { t } = useI18n()

const basesStore = useBases()

const { createProject: _createProject } = basesStore

const { navigateToProject } = useGlobal()

const { refreshCommandPalette } = useCommandPalette()

const wsBaseListActions = useWsBaseListActions()

const nameValidationRules = [
  {
    required: true,
    message: t('msg.info.dbNameRequired'),
  },
  baseTitleValidator(),
] as RuleObject[]

const form = ref<any>()

const formState = ref({
  title: '',
  meta: {
    iconColor: baseIconColors[Math.floor(Math.random() * 1000) % baseIconColors.length],
  },
})

const creating = ref(false)

const input: VNodeRef = ref<any>()

const createProject = async () => {
  if (formState.value.title) {
    formState.value.title = formState.value.title.trim()
  }

  creating.value = true
  try {
    const base = await _createProject({
      title: formState.value.title,
      meta: formState.value.meta,
    })

    navigateToProject({
      baseId: base.id!,
      workspaceId: 'nc',
    })

    if (wsBaseListActions) {
      wsBaseListActions.closeModal()
    }

    dialogShow.value = false
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    setTimeout(() => {
      creating.value = false
    }, 500)
    refreshCommandPalette()
  }
}

const onInit = () => {
  // Clear errors
  setTimeout(async () => {
    form.value?.resetFields()

    formState.value = {
      title: props.title || t('objects.project'),
      meta: {
        iconColor: baseIconColors[Math.floor(Math.random() * 1000) % baseIconColors.length],
      },
    }

    await nextTick()

    input.value?.$el?.focus()
    input.value?.$el?.select()
  }, 5)
}

watch(dialogShow, (n) => {
  if (n) {
    onInit()
  }
})

// Opened already visible (useDialog), so the watcher above never fires.
onMounted(() => {
  if (dialogShow.value) onInit()
})
</script>

<template>
  <NcModal v-model:visible="dialogShow" size="small" :show-separator="false" wrap-class-name="nc-modal-wrapper">
    <template #header>
      <!-- Create A New Base -->
      <div class="text-subHeading2 flex flex-row items-center text-nc-content-gray-emphasis">
        <GeneralProjectIcon :color="formState.meta.iconColor" :icon="formState.meta.icon" class="me-2.5" />
        {{
          $t('general.createEntity', {
            entity: $t('objects.project'),
          })
        }}
      </div>
    </template>

    <div class="mt-1">
      <NcForm
        ref="form"
        :model="formState"
        name="basic"
        layout="vertical"
        class="w-full !mx-auto"
        no-style
        autocomplete="off"
        @finish="createProject"
      >
        <NcFormItem name="title" :rules="nameValidationRules" class="!mb-0">
          <NcInput
            ref="input"
            v-model:value="formState.title"
            name="title"
            class="nc-metadb-base-name nc-input-sm nc-input-shadow"
            :placeholder="$t('general.title')"
          />
        </NcFormItem>
      </NcForm>

      <div class="flex flex-row justify-end mt-5 gap-x-2">
        <NcButton type="secondary" size="small" :disabled="creating" @click="dialogShow = false">{{
          $t('general.cancel')
        }}</NcButton>
        <NcButton
          v-e="['a:base:create']"
          data-testid="docs-create-proj-dlg-create-btn"
          :loading="creating"
          type="primary"
          size="small"
          :disabled="creating"
          :label="`${$t('general.create')} ${toMidSentence($t('objects.project'))}`"
          :loading-label="`${$t('general.creating')} ${toMidSentence($t('objects.project'))}`"
          @click="createProject"
        >
          {{
            $t('general.createEntity', {
              entity: $t('objects.project'),
            })
          }}
          <template #loading>
            {{
              $t('general.creatingEntity', {
                entity: $t('objects.project'),
              })
            }}
          </template>
        </NcButton>
      </div>
    </div>
  </NcModal>
</template>
