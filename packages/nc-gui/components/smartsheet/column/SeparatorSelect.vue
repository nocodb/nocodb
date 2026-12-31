<script setup lang="ts">
import { SeparatorType } from 'nocodb-sdk'

interface Props {
  value: SeparatorType
  disabled?: boolean
  integer?: boolean
  dropdownClassName?: string
  /** Narrow column: the closed select shows only the example, the menu keeps the names */
  compact?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  disabled: false,
  integer: false,
  dropdownClassName: 'nc-dropdown-separator-format',
  compact: false,
})

const emit = defineEmits(['update:value'])

const { t } = useI18n()

const vModel = useVModel(props, 'value', emit)

const separatorOptions = computed(() => {
  const decimalSuffix = props.integer ? '' : '.00'
  const altDecimalSuffix = props.integer ? '' : ',00'

  const all = [
    { value: SeparatorType.Locale, label: t('labels.separatorLocale'), preview: `1,000,000${decimalSuffix}` },
    { value: SeparatorType.NonePeriod, label: t('labels.separatorNonePeriod'), preview: `1000000${decimalSuffix}` },
    { value: SeparatorType.NoneComma, label: t('labels.separatorNoneComma'), preview: `1000000${altDecimalSuffix}` },
    { value: SeparatorType.CommaPeriod, label: t('labels.separatorCommaPeriod'), preview: `1,000,000${decimalSuffix}` },
    { value: SeparatorType.PeriodComma, label: t('labels.separatorPeriodComma'), preview: `1.000.000${altDecimalSuffix}` },
    { value: SeparatorType.SpacePeriod, label: t('labels.separatorSpacePeriod'), preview: `1 000 000${decimalSuffix}` },
    { value: SeparatorType.SpaceComma, label: t('labels.separatorSpaceComma'), preview: `1 000 000${altDecimalSuffix}` },
  ]

  // Integer columns have no fractional part, so *Comma options would render
  // identically to their *Period counterparts — drop them to avoid duplicates.
  if (props.integer) {
    return all.filter((option) => option.value !== SeparatorType.NoneComma && option.value !== SeparatorType.SpaceComma)
  }

  return all
})

// 1,000,000.00 → 1,000.00: still shows both marks, fits a narrow column
function compactLabel(option: { value: SeparatorType; label: string; preview: string }) {
  if (option.value === SeparatorType.Locale) return option.label
  return option.preview.replace(/^1(\D?)000(?:\1)000/, (_, sep: string) => `1${sep}000`)
}
</script>

<template>
  <NcFormItem :label="$t('labels.separator')">
    <NcSelectBase
      v-model:value="vModel"
      :disabled="disabled"
      option-label-prop="label"
      :dropdown-class-name="`${dropdownClassName} nc-field-editor-menu`"
      :dropdown-match-select-width="!compact"
      :class="{ 'nc-separator-select-compact': compact }"
    >
      <template #suffixIcon>
        <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
      </template>
      <NcSelectOption
        v-for="option of separatorOptions"
        :key="option.value"
        :value="option.value"
        :label="compact ? compactLabel(option) : `${option.label} (${option.preview})`"
      >
        <div class="flex w-full gap-2 items-center" :class="{ 'min-w-[240px]': compact }">
          <span class="flex-1">{{ option.label }}</span>
          <span class="text-nc-content-gray-muted">{{ option.preview }}</span>
          <component
            :is="iconMap.check"
            v-if="vModel === option.value"
            id="nc-selected-item-icon"
            class="flex-none text-nc-content-brand w-4 h-4"
          />
        </div>
      </NcSelectOption>
    </NcSelectBase>
  </NcFormItem>
</template>

<style lang="scss" scoped>
// Keep the example clear of the chevron in narrow columns
.nc-separator-select-compact :deep(.ant-select-selection-item) {
  @apply block truncate !pr-4.5;
}
</style>
