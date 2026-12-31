<script lang="ts" setup>
const props = withDefaults(
  defineProps<{
    visible: boolean
    entityName: string
    onDelete: () => Promise<void>
    deleteLabel?: string | undefined
    showDefaultDeleteMsg?: boolean
    disableDeleteBtn?: boolean
  }>(),
  {
    showDefaultDeleteMsg: true,
  },
)

const emits = defineEmits(['update:visible'])
const visible = useVModel(props, 'visible', emits)

const isLoading = ref(false)

const modalRef = ref<HTMLElement>()

const { t } = useI18n()

const deleteLabel = computed(() => props.deleteLabel ?? t('general.delete'))

const onDelete = async () => {
  isLoading.value = true
  try {
    await props.onDelete()

    visible.value = false
  } catch (e: any) {
    console.error(e)
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    isLoading.value = false
  }
}

onKeyStroke('Escape', () => {
  if (visible.value && !isLoading.value) visible.value = false
})

onKeyStroke('Enter', (e) => {
  if (!visible.value || isLoading.value || props.disableDeleteBtn || e.repeat) return

  const target = e.target as HTMLElement | null

  // Pressed outside: the key press that opened this dialog. A focused button acts on Enter by itself.
  if (!modalRef.value?.closest('.ant-modal-wrap')?.contains(target)) return
  if (isActiveInputElementExist(e) || isActiveButtonOrLinkElementExist(e)) return

  onDelete()
})

watch(visible, (value) => {
  if (value) {
    setTimeout(() => {
      modalRef.value?.focus()
    }, 100)
  }
})
</script>

<template>
  <GeneralModal v-model:visible="visible" size="small" centered :mask-closable="!isLoading" :keyboard="!isLoading">
    <div ref="modalRef" class="flex flex-col p-4 md:p-6">
      <div class="text-subHeading2 flex flex-row pb-2 mb-3 text-nc-content-gray-emphasis">
        {{ deleteLabel }} {{ toMidSentence(props.entityName) }}
      </div>

      <div v-if="showDefaultDeleteMsg" class="mb-3 text-nc-content-gray">
        {{
          $t('msg.areYouSureUWantToDeleteLabel', {
            deleteLabel: deleteLabel.toLowerCase(),
          })
        }}<span class="ms-1">{{ toMidSentence(props.entityName) }}?</span>
      </div>

      <slot name="entity-preview"></slot>
      <template v-if="$slots.warning">
        <NcInlineAlert type="warning" show-icon>
          <template #message>
            <slot name="warning"></slot>
          </template>
        </NcInlineAlert>
      </template>
      <div class="flex flex-row gap-x-2 mt-2.5 pt-2.5 justify-end">
        <NcButton type="secondary" size="small" :disabled="isLoading" @click="visible = false">
          {{ $t('general.cancel') }}
        </NcButton>

        <NcButton
          key="submit"
          type="danger"
          :disabled="disableDeleteBtn"
          size="small"
          html-type="submit"
          :loading="isLoading"
          data-testid="nc-delete-modal-delete-btn"
          @click="onDelete"
        >
          {{ `${deleteLabel} ${toMidSentence(props.entityName)}` }}
          <template #loading>
            {{ $t('general.deleting') }}
          </template>
        </NcButton>
      </div>
    </div>
  </GeneralModal>
</template>

<style lang="scss">
.nc-modal-wrapper {
  .ant-modal-content {
    @apply !p-0;
  }
}
</style>
