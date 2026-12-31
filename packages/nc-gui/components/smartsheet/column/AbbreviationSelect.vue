<script setup lang="ts">
import { NumberAbbreviationType, resolveNumberAbbreviation } from 'nocodb-sdk'

interface Props {
  value?: NumberAbbreviationType | boolean
  disabled?: boolean
  dropdownClassName?: string
  // Narrow column: the closed select shows the name only
  compact?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  value: NumberAbbreviationType.None,
  disabled: false,
  compact: false,
  dropdownClassName: 'nc-dropdown-abbreviation-format',
})

const emit = defineEmits(['update:value'])

const { t } = useI18n()

// legacy metas stored `abbreviate` as a boolean — normalize for display
const vModel = computed<NumberAbbreviationType>({
  get: () => resolveNumberAbbreviation({ abbreviate: props.value }),
  set: (value) => emit('update:value', value),
})

const abbreviationOptions = computed(() => [
  { value: NumberAbbreviationType.None, label: t('general.none'), example: '' },
  { value: NumberAbbreviationType.Auto, label: t('labels.abbreviationAuto'), example: 'K, M, B, T' },
  { value: NumberAbbreviationType.Thousand, label: t('labels.abbreviationThousand'), example: '12.3K' },
  { value: NumberAbbreviationType.Million, label: t('labels.abbreviationMillion'), example: '12.3M' },
  { value: NumberAbbreviationType.Billion, label: t('labels.abbreviationBillion'), example: '12.3B' },
  { value: NumberAbbreviationType.Trillion, label: t('labels.abbreviationTrillion'), example: '12.3T' },
])
</script>

<template>
  <NcFormItem :label="$t('labels.largeNumberAbbreviation')">
    <NcSelectBase
      v-model:value="vModel"
      v-e="['c:column:abbreviation:change']"
      :disabled="disabled"
      option-label-prop="label"
      :dropdown-class-name="`${dropdownClassName} nc-field-editor-menu`"
      :dropdown-match-select-width="!compact"
      data-testid="nc-abbreviation-select"
    >
      <template #suffixIcon>
        <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
      </template>
      <NcSelectOption
        v-for="option of abbreviationOptions"
        :key="option.value"
        :value="option.value"
        :label="option.example && !compact ? `${option.label} (${option.example})` : option.label"
      >
        <div class="flex w-full gap-2 items-center" :class="{ 'min-w-[160px]': compact }">
          <span class="flex-1">{{ option.label }}</span>
          <span class="text-nc-content-gray-muted">{{ option.example }}</span>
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
