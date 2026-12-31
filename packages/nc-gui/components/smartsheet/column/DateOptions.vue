<script setup lang="ts">
import dayjs from 'dayjs'
import { ColumnHelper, UITypes, dateFormats, dateMonthFormats, jalaliDateFormats, jalaliDateMonthFormats } from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.Date),
  ...(vModel.value.meta || {}),
}

const { isSystem } = useColumnCreateStoreOrThrow()

const allDateFormats = [...dateFormats, ...dateMonthFormats, ...jalaliDateFormats, ...jalaliDateMonthFormats]

// Examples are rendered against today's date so users see what each format produces
const today = dayjs()

function formatExample(format: string) {
  return today.format(format)
}
</script>

<template>
  <NcFormItem :label="$t('labels.dateFormat')">
    <NcTooltip :disabled="!isSystem" placement="right" class="w-full">
      <template #title>{{ $t('labels.fieldEditor.systemFieldLocked') }}</template>
      <NcSelectBase
        v-model:value="vModel.meta.date_format"
        :disabled="isSystem"
        show-search
        class="nc-date-select"
        dropdown-class-name="nc-dropdown-date-format nc-field-editor-menu"
      >
        <template #suffixIcon>
          <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
        </template>
        <NcSelectOption v-for="(format, i) of allDateFormats" :key="i" :value="format">
          <div class="w-full flex items-center gap-2">
            <span class="nc-check-gutter flex-none w-4 h-4 flex items-center justify-center">
              <component
                :is="iconMap.check"
                v-if="vModel.meta.date_format === format"
                id="nc-selected-item-icon"
                class="text-nc-content-brand w-4 h-4"
              />
            </span>
            <span class="nc-date-example flex-1 min-w-0 truncate text-nc-content-gray">{{ formatExample(format) }}</span>
            <span class="nc-format-token flex-none">{{ format }}</span>
          </div>
        </NcSelectOption>
        <template #dropdownRender="{ menuNode: menu }">
          <div class="px-3 pt-2 pb-1 text-nc-content-gray-muted text-captionSm">
            {{ $t('labels.pickDateFormat') }}
          </div>
          <component :is="menu" />
        </template>
      </NcSelectBase>
    </NcTooltip>
  </NcFormItem>
</template>

<style lang="scss" scoped>
// In the dropdown list the format token is plain muted text alongside the example
.nc-format-token {
  @apply text-nc-content-gray-muted text-captionSm font-mono;
}

// The closed selector reuses the selected option's markup: show the example only.
// The token stays in the dropdown rows, where there is room for it.
:deep(.ant-select-selection-item) {
  .nc-check-gutter,
  .nc-format-token {
    display: none;
  }
}
</style>
