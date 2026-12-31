<script setup lang="ts">
import { ColumnHelper, UITypes } from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const { t } = useI18n()

// Set default meta values from column helper
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.Colour),
  ...(vModel.value.meta || {}),
}

const displayFormatOptions = [
  { value: 'swatch_hex', label: t('labels.swatchAndHex') },
  { value: 'swatch_only', label: t('labels.swatchOnly') },
  { value: 'hex_only', label: t('labels.hexOnly') },
]

const swatchStyleOptions = [
  { value: 'circle', label: t('labels.progressShapeCircle') },
  { value: 'square', label: t('labels.square') },
]
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <NcFormItem :label="$t('labels.displayFormat')">
      <NcSelectBase
        v-model:value="vModel.meta.displayFormat"
        class="w-full"
        dropdown-class-name="nc-dropdown-colour-display-format nc-field-editor-menu"
      >
        <template #suffixIcon>
          <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
        </template>

        <NcSelectOption v-for="option of displayFormatOptions" :key="option.value" :value="option.value">
          <div class="flex gap-2 w-full justify-between items-center">
            {{ option.label }}
            <component
              :is="iconMap.check"
              v-if="vModel.meta.displayFormat === option.value"
              id="nc-selected-item-icon"
              class="text-nc-content-brand w-4 h-4"
            />
          </div>
        </NcSelectOption>
      </NcSelectBase>
    </NcFormItem>

    <NcFormItem :label="$t('labels.swatchStyle')">
      <NcSelectBase
        v-model:value="vModel.meta.swatchStyle"
        class="w-full"
        dropdown-class-name="nc-dropdown-colour-swatch-style nc-field-editor-menu"
      >
        <template #suffixIcon>
          <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
        </template>

        <NcSelectOption v-for="option of swatchStyleOptions" :key="option.value" :value="option.value">
          <div class="flex gap-2 w-full justify-between items-center">
            {{ option.label }}
            <component
              :is="iconMap.check"
              v-if="vModel.meta.swatchStyle === option.value"
              id="nc-selected-item-icon"
              class="text-nc-content-brand w-4 h-4"
            />
          </div>
        </NcSelectOption>
      </NcSelectBase>
    </NcFormItem>
  </div>
</template>
