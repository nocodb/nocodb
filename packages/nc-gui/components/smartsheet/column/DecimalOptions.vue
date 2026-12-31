<script setup lang="ts">
import { ColumnHelper, UITypes, partialUpdateAllowedTypes, resolveColumnSeparator } from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const { t } = useI18n()

const vModel = useVModel(props, 'value', emit)

const precisionFormatsDisplay = makePrecisionFormatsDiplay(t)

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.Decimal),
  ...(vModel.value.meta || {}),
}

const { isMetaReadOnly } = useRoles()

// update datatype precision when precision is less than the new value
// avoid downgrading precision if the new value is less than the current precision
// to avoid fractional part data loss(eg. 1.2345 -> 1.23)
// skipped on a read-only schema: the column's scale can't change there, so keep dtxs as it is
const onPrecisionChange = (value: number) => {
  if (isMetaReadOnly.value) return
  vModel.value.dtxs = Math.max(value, vModel.value.dtxs)
}

const { formState } = useColumnCreateStoreOrThrow()

const disableConfiguration = computed(
  () => Boolean(isMetaReadOnly.value) && !partialUpdateAllowedTypes.includes(formState.value.uidt),
)

// Backward compat: resolve isLocaleString to separator if separator is not yet set
if (!vModel.value.meta.separator) {
  vModel.value.meta.separator = resolveColumnSeparator(vModel.value.meta)
}
</script>

<template>
  <div class="grid grid-cols-3 gap-3">
    <NcFormItem :label="$t('placeholder.precision')">
      <NcTooltip :disabled="!disableConfiguration" placement="right" class="w-full">
        <template #title>{{ $t('msg.info.schemaReadOnly') }}</template>
        <NcSelectBase
          v-if="vModel.meta?.precision || vModel.meta?.precision === 0"
          v-model:value="vModel.meta.precision"
          :disabled="disableConfiguration"
          dropdown-class-name="nc-dropdown-decimal-precision-format nc-field-editor-menu"
          @change="onPrecisionChange"
        >
          <template #suffixIcon>
            <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
          </template>
          <NcSelectOption v-for="(format, i) of precisionFormats" :key="i" :value="format">
            <div class="flex gap-2 w-full justify-between items-center">
              {{ (precisionFormatsDisplay as any)[format] }}
              <component
                :is="iconMap.check"
                v-if="vModel.meta.precision === format"
                id="nc-selected-item-icon"
                class="text-nc-content-brand w-4 h-4"
              />
            </div>
          </NcSelectOption>
        </NcSelectBase>
      </NcTooltip>
    </NcFormItem>

    <NcTooltip :disabled="!disableConfiguration" placement="right" class="w-full">
      <template #title>{{ $t('msg.info.schemaReadOnly') }}</template>
      <SmartsheetColumnAbbreviationSelect
        v-model:value="vModel.meta.abbreviate"
        :disabled="disableConfiguration"
        compact
        dropdown-class-name="nc-dropdown-decimal-abbreviation-format"
      />
    </NcTooltip>

    <NcTooltip :disabled="!disableConfiguration" placement="right" class="w-full">
      <template #title>{{ $t('msg.info.schemaReadOnly') }}</template>
      <SmartsheetColumnSeparatorSelect
        v-model:value="vModel.meta.separator"
        :disabled="disableConfiguration"
        compact
        dropdown-class-name="nc-dropdown-decimal-separator-format"
      />
    </NcTooltip>
  </div>
</template>
