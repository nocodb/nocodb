<script lang="ts" setup>
const props = defineProps<{
  title: string
}>()

const emit = defineEmits<{
  (event: 'rename', value: string): void
  (event: 'cancel'): void
}>()

const { t } = useI18n()

const inputEl = ref()

const visible = ref(true)

const form = reactive({
  title: props.title,
})

let isRenamed = false

function renameFile(fileName: string) {
  isRenamed = true
  visible.value = false
  emit('rename', fileName)
}

// generate random name for file
// async function useRandomName() {
//   form.title = await generateUniqueName()
// }

const rules = {
  title: [{ required: true, whitespace: true, message: t('labels.titleRequired') }],
}

function onCancel() {
  visible.value = false
}

onKeyStroke('Escape', onCancel)

// The modal also closes itself (Escape on its wrapper, mask click) without calling onCancel.
watch(visible, (isVisible) => {
  if (!isVisible && !isRenamed) emit('cancel')
})

onMounted(() => {
  inputEl.value.select()
  inputEl.value.focus()
})
</script>

<template>
  <GeneralModal v-model:visible="visible" class="nc-attachment-rename-modal" size="small">
    <div class="flex flex-col items-center justify-center h-full p-4 md:p-6">
      <div class="text-subHeading2 self-start mb-5 text-nc-content-gray-emphasis">{{ $t('title.renameFile') }}</div>

      <NcForm class="w-full h-full" no-style :model="form" @finish="renameFile(form.title)">
        <NcFormItem class="w-full !mb-0" name="title" :rules="rules.title">
          <NcInput
            ref="inputEl"
            v-model:value="form.title"
            class="w-full nc-input-sm nc-input-shadow"
            :placeholder="$t('general.rename')"
          />
        </NcFormItem>
        <div class="flex flex-row gap-x-2 mt-2.5 pt-2.5 justify-end">
          <NcButton key="back" html-type="button" size="small" type="secondary" @click="onCancel">
            {{ $t('general.cancel') }}
          </NcButton>
          <NcButton key="submit" html-type="submit" size="small" type="primary">{{ $t('general.confirm') }}</NcButton>
        </div>
      </NcForm>
    </div>
  </GeneralModal>
</template>
