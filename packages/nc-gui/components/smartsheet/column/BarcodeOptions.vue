<script setup lang="ts">
import { ColumnHelper, type ColumnType, UITypes } from 'nocodb-sdk'
import { AllowedColumnTypesForQrAndBarcodes } from 'nocodb-sdk'
import { supportedBarcodeFormats } from '~/helpers/columnDefaultMeta'

const props = defineProps<{
  modelValue: any
}>()

const emit = defineEmits(['update:modelValue'])

const { fields, metaColumnById } = useViewColumnsOrThrow()

const vModel = useVModel(props, 'modelValue', emit)

const { setAdditionalValidations, setAvoidShowingToastMsgForValidations, validateInfos, column, isEdit } =
  useColumnCreateStoreOrThrow()

const { t } = useI18n()

const columnsAllowedAsBarcodeValue = computed<ColumnType[]>(() => {
  return (
    fields.value
      ?.filter(
        (el) =>
          el.fk_column_id && AllowedColumnTypesForQrAndBarcodes.includes(metaColumnById.value[el.fk_column_id].uidt as UITypes),
      )
      .map((field) => {
        return metaColumnById.value[field.fk_column_id!]
      }) || []
  )
})

onMounted(() => {
  // set default value
  vModel.value.meta = {
    ...ColumnHelper.getColumnDefaultMeta(UITypes.Barcode),
    ...(vModel.value.meta || {}),
  }
  vModel.value.fk_barcode_value_column_id =
    (column?.value?.colOptions as Record<string, any>)?.fk_barcode_value_column_id ||
    (!isEdit.value ? columnsAllowedAsBarcodeValue.value?.[0]?.id : null)
})

watch(columnsAllowedAsBarcodeValue, (newColumnsAllowedAsBarcodeValue) => {
  if (vModel.value.fk_barcode_value_column_id === null) {
    vModel.value.fk_barcode_value_column_id = newColumnsAllowedAsBarcodeValue?.[0]?.id
  }
})

setAdditionalValidations({
  fk_barcode_value_column_id: [{ required: true, message: t('general.required') }],
  barcode_format: [{ required: true, message: t('general.required') }],
})

setAvoidShowingToastMsgForValidations({
  fk_barcode_value_column_id: true,
  barcode_format: true,
})

const showBarcodeValueColumnInfoIcon = computed(() => !columnsAllowedAsBarcodeValue.value?.length)
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <NcFormItem
      class="nc-barcode-value-column-select"
      :label="`${$t('placeholder.value')} ${t('objects.field').toLowerCase()}`"
      v-bind="validateInfos.fk_barcode_value_column_id"
    >
      <div class="flex flex-row items-center">
        <NcSelectBase
          v-model:value="vModel.fk_barcode_value_column_id"
          class="flex-1 min-w-0"
          dropdown-class-name="nc-field-editor-menu"
          :placeholder="$t('labels.fieldEditor.selectAField')"
          :not-found-content="$t('placeholder.notFoundContent')"
          @click.stop
        >
          <template #suffixIcon> <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" /> </template>

          <NcSelectOption v-for="(option, index) of columnsAllowedAsBarcodeValue" :key="index" :value="option.id">
            <div class="w-full flex gap-2 truncate items-center justify-between" :data-testid="`nc-barcode-${option.title}`">
              <div class="inline-flex items-center gap-2 flex-1 truncate">
                <SmartsheetHeaderIcon :column="option" />

                <div class="truncate flex-1">{{ option.title }}</div>
              </div>

              <component
                :is="iconMap.check"
                v-if="vModel.fk_barcode_value_column_id === option.id"
                id="nc-selected-item-icon"
                class="text-nc-content-brand w-4 h-4"
              />
            </div>
          </NcSelectOption>
        </NcSelectBase>
        <div v-if="showBarcodeValueColumnInfoIcon" class="pl-2">
          <NcTooltip placement="bottom">
            <template #title>
              <span>
                {{ $t('msg.validColumnsForBarCode') }}
              </span>
            </template>
            <component :is="iconMap.info" class="cursor-pointer" />
          </NcTooltip>
        </div>
      </div>
    </NcFormItem>
    <NcFormItem class="nc-barcode-format-select" :label="$t('general.format')" v-bind="validateInfos.barcode_format">
      <NcSelectBase
        v-model:value="vModel.meta.barcodeFormat"
        dropdown-class-name="nc-field-editor-menu"
        :placeholder="$t('labels.fieldEditor.selectAFormat')"
        @click.stop
      >
        <template #suffixIcon> <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" /> </template>

        <NcSelectOption v-for="format of supportedBarcodeFormats" :key="format.value" :value="format.value">
          <div class="w-full flex gap-2 items-center">
            <span class="flex-1 truncate">{{ format.label }}</span>
            <component
              :is="iconMap.check"
              v-if="vModel.meta.barcodeFormat === format.value"
              id="nc-selected-item-icon"
              class="flex-none text-nc-content-brand w-4 h-4"
            />
          </div>
        </NcSelectOption>
      </NcSelectBase>
    </NcFormItem>
  </div>
</template>
