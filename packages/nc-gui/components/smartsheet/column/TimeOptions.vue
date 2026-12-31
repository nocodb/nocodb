<script setup lang="ts">
import dayjs from 'dayjs'
import { ColumnHelper, UITypes } from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const { isSystem } = useColumnCreateStoreOrThrow()

// Time fields store hours and minutes only, so the list is the two clocks
const timeFormatOptions = [
  { is12hr: false, token: 'HH:mm' },
  { is12hr: true, token: 'hh:mm A' },
]

const now = dayjs()

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.Time),
  ...(vModel.value.meta ?? {}),
}
</script>

<template>
  <NcFormItem v-if="vModel.meta" :label="$t('labels.timeFormat')">
    <NcTooltip :disabled="!isSystem" placement="right" class="w-full">
      <template #title>{{ $t('labels.fieldEditor.systemFieldLocked') }}</template>
      <NcSelectBase
        v-model:value="vModel.meta.is12hrFormat"
        :disabled="isSystem"
        class="nc-time-select"
        dropdown-class-name="nc-dropdown-time-format nc-field-editor-menu"
      >
        <template #suffixIcon>
          <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
        </template>

        <NcSelectOption v-for="option of timeFormatOptions" :key="option.token" :value="option.is12hr">
          <div class="w-full flex items-center gap-2" :data-testid="`nc-time-${option.token}`">
            <span class="nc-check-gutter flex-none w-4 h-4 flex items-center justify-center">
              <component
                :is="iconMap.check"
                v-if="!!vModel.meta.is12hrFormat === option.is12hr"
                id="nc-selected-item-icon"
                class="text-nc-content-brand w-4 h-4"
              />
            </span>
            <span class="flex-1 min-w-0 truncate text-nc-content-gray">{{ now.format(option.token) }}</span>
            <span class="nc-format-token flex-none">{{ option.token }}</span>
          </div>
        </NcSelectOption>
      </NcSelectBase>
    </NcTooltip>
  </NcFormItem>
</template>

<style lang="scss" scoped>
.nc-format-token {
  @apply text-nc-content-gray-muted text-captionSm font-mono;
}

// Closed select shows the example only; the token lives in the dropdown rows
:deep(.ant-select-selection-item) {
  .nc-check-gutter,
  .nc-format-token {
    display: none;
  }
}
</style>
