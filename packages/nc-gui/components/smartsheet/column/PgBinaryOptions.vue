<script setup lang="ts">
const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const { validateInfos, setAdditionalValidations } = useColumnCreateStoreOrThrow()

setAdditionalValidations({})

// set default value
vModel.value.meta = {
  format: 'escape',
  ...(vModel.value.meta || {}),
}
</script>

<template>
  <NcRow class="my-2" :gutter="8">
    <NcCol :span="24">
      <NcFormItem v-bind="validateInfos['meta.format']" :label="$t('labels.binaryEncodingFormat')">
        <NcSelectBase
          v-model:value="vModel.meta.format"
          dropdown-class-name="nc-field-editor-menu"
          :placeholder="$t('labels.binaryEncodingFormat')"
          class="!w-full nc-link-singular"
        >
          <NcSelectOption value="escape">{{ $t('general.escape') }}</NcSelectOption>
          <NcSelectOption value="hex">{{ $t('general.hex') }}</NcSelectOption>
        </NcSelectBase>
      </NcFormItem>
    </NcCol>
  </NcRow>
</template>
