<!-- File not in use for now -->

<script setup lang="ts">
const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

if (!vModel.value.meta) vModel.value.meta = {}
if (!vModel.value.meta?.negative) vModel.value.meta.negative = false
if (!vModel.value.meta?.default) vModel.value.meta.default = null
if (!vModel.value.meta?.precision) vModel.value.meta.precision = precisions[0].id
</script>

<template>
  <div class="flex flex-col mt-2 gap-2">
    <div class="flex flex-row space-x-2">
      <NcFormItem class="flex w-1/2" :label="$t('placeholder.precision')">
        <NcSelectBase v-model:value="vModel.meta.precision" dropdown-class-name="nc-dropdown-precision nc-field-editor-menu">
          <NcSelectOption v-for="(precision, i) of precisions" :key="i" :value="precision.id">
            <div class="flex flex-row items-center">
              <div class="text-xs">
                {{ precision.title }}
              </div>
            </div>
          </NcSelectOption>
        </NcSelectBase>
      </NcFormItem>
      <NcFormItem :label="$t('labels.defaultNumberPercent')">
        <NcInput class="nc-input-shadow" v-model:value="vModel.meta.default" :name="$t('labels.default')" type="number" />
      </NcFormItem>
    </div>
    <div class="flex flex-row mt-2">
      <NcFormItem>
        <div class="flex flex-row space-x-2 items-center">
          <NcSwitch v-model:checked="vModel.meta.negative" size="xsmall" :name="$t('labels.negative')" />
          <div class="text-xs">{{ $t('placeholder.allowNegativeNumbers') }}</div>
        </div>
      </NcFormItem>
    </div>
  </div>
</template>
