<script setup lang="ts">
import { ColumnHelper, UITypes, resolveColumnSeparator } from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.Number),
  ...(vModel.value.meta || {}),
}

const { isSystem } = useColumnCreateStoreOrThrow()

// Backward compat: resolve isLocaleString to separator if separator is not yet set
if (!vModel.value.meta.separator) {
  vModel.value.meta.separator = resolveColumnSeparator(vModel.value.meta)
}
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <NcTooltip :disabled="!isSystem" placement="right" class="w-full">
      <template #title>{{ $t('labels.fieldEditor.systemFieldLocked') }}</template>
      <SmartsheetColumnAbbreviationSelect
        v-model:value="vModel.meta.abbreviate"
        :disabled="isSystem"
        compact
        dropdown-class-name="nc-dropdown-number-abbreviation-format"
      />
    </NcTooltip>

    <NcTooltip :disabled="!isSystem" placement="right" class="w-full">
      <template #title>{{ $t('labels.fieldEditor.systemFieldLocked') }}</template>
      <SmartsheetColumnSeparatorSelect
        v-model:value="vModel.meta.separator"
        :disabled="isSystem"
        integer
        compact
        dropdown-class-name="nc-dropdown-number-separator-format"
      />
    </NcTooltip>
  </div>
</template>
