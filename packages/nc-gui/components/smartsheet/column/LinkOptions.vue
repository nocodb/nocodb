<script setup lang="ts">
import { useColumnCreateStoreOrThrow, useVModel } from '#imports'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const { t } = useI18n()

const vModel = useVModel(props, 'value', emit)

const { validateInfos, setAdditionalValidations, setAvoidShowingToastMsgForValidations } = useColumnCreateStoreOrThrow()

setAdditionalValidations({
  'meta.singular': [
    {
      validator: (_, value: string) => {
        return new Promise((resolve, reject) => {
          if (value?.length > 59) {
            return reject(t('msg.length59Required'))
          }
          resolve(true)
        })
      },
    },
  ],
  'meta.plural': [
    {
      validator: (_, value: string) => {
        return new Promise((resolve, reject) => {
          if (value?.length > 59) {
            return reject(t('msg.length59Required'))
          }
          resolve(true)
        })
      },
    },
  ],
})

setAvoidShowingToastMsgForValidations({
  'meta.singular': true,
  'meta.plural': true,
})

// set default value
vModel.value.meta = {
  singular: '',
  plural: '',
  ...(vModel.value.meta || {}),
}
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <NcFormItem v-bind="validateInfos['meta.singular']" :label="$t('labels.singularLabel')">
      <NcInput
        v-model:value="vModel.meta.singular"
        :placeholder="$t('general.link')"
        class="!w-full nc-link-singular !rounded-lg nc-input-shadow"
      />
    </NcFormItem>

    <NcFormItem v-bind="validateInfos['meta.plural']" :label="$t('labels.pluralLabel')">
      <NcInput
        v-model:value="vModel.meta.plural"
        :placeholder="$t('general.links')"
        class="!w-full nc-link-plural !rounded-lg nc-input-shadow"
      />
    </NcFormItem>
  </div>
</template>
