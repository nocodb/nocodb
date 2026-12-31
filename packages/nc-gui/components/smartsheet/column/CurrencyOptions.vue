<script setup lang="ts">
import { ColumnHelper, UITypes, formatCurrencyValue } from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const { t } = useI18n()

const vModel = useVModel(props, 'value', emit)

const precisionFormatsDisplay = makePrecisionFormatsDiplay(t)

const validators = {
  'meta.currency_locale': [
    {
      validator: (_: any, locale: any) => {
        return new Promise<void>((resolve, reject) => {
          if (!validateCurrencyLocale(locale)) {
            return reject(new Error(t('msg.invalidLocale')))
          }
          resolve()
        })
      },
    },
  ],
  'meta.currency_code': [
    {
      validator: (_: any, currencyCode: any) => {
        return new Promise<void>((resolve, reject) => {
          if (!validateCurrencyCode(currencyCode)) {
            return reject(new Error(t('msg.invalidCurrencyCode')))
          }
          resolve()
        })
      },
    },
  ],
}

const { setAdditionalValidations, setAvoidShowingToastMsgForValidations, validateInfos, isPg, isEdit, column } =
  useColumnCreateStoreOrThrow()

setAdditionalValidations({
  ...validators,
})

setAvoidShowingToastMsgForValidations({
  'meta.currency_locale': true,
  'meta.currency_code': true,
})

const currencyList = currencyCodes || []

const currencyLocaleList = ref<{ text: string; value: string }[]>([])

const isMoney = computed(() => vModel.value.dt === 'money')

const message = computed(() => {
  if (isMoney.value && isPg.value) return t('msg.postgresHasItsOwnCurrencySettings')
  return ''
})

function filterOption(input: string, option: { value: string; key: string }) {
  return searchCompare([option.value, option.key], input)
}

const { defaultCurrency } = useDefaultCurrency()

// A field that was already a currency keeps its saved settings; only a new one starts from the user's default.
const wasCurrency =
  isEdit.value && (column.value?.uidt === UITypes.Currency || parseProp(column.value?.meta)?.display_type === UITypes.Currency)

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.Currency),
  ...(wasCurrency ? {} : defaultCurrency.value),
  ...(vModel.value.meta || {}),
}

currencyLocales().then((locales) => {
  currencyLocaleList.value.push(...locales)
})

// update datatype precision when precision is less than the new value
// avoid downgrading precision if the new value is less than the current precision
// to avoid fractional part data loss(eg. 1.2345 -> 1.23)
const onPrecisionChange = (value: number) => {
  vModel.value.dtxs = Math.max(value, vModel.value.dtxs)
}

const previewValue = computed(() => {
  try {
    return formatCurrencyValue(12345.6, vModel.value.meta)
  } catch {
    return ''
  }
})
</script>

<template>
  <div class="grid grid-cols-3 gap-3">
    <NcFormItem v-bind="validateInfos['meta.currency_code']" :label="$t('labels.fieldEditor.currency')">
      <NcSelectBase
        v-model:value="vModel.meta.currency_code"
        class="w-full"
        show-search
        :filter-option="filterOption"
        :disabled="isMoney && isPg"
        dropdown-class-name="nc-dropdown-currency-cell-code nc-field-editor-menu"
        :dropdown-match-select-width="false"
      >
        <template #suffixIcon> <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" /> </template>

        <NcSelectOption v-for="(currencyCode, i) of currencyList" :key="i" :value="currencyCode">
          <div class="flex gap-2 w-full min-w-[100px] justify-between items-center">
            {{ currencyCode }}
            <component
              :is="iconMap.check"
              v-if="vModel.meta.currency_code === currencyCode"
              id="nc-selected-item-icon"
              class="text-nc-content-brand w-4 h-4"
            />
          </div>
        </NcSelectOption>
      </NcSelectBase>
    </NcFormItem>

    <NcFormItem :label="$t('placeholder.precision')">
      <NcSelectBase
        v-if="vModel.meta?.precision || vModel.meta?.precision === 0"
        v-model:value="vModel.meta.precision"
        class="w-full"
        :disabled="isMoney && isPg"
        dropdown-class-name="nc-dropdown-currency-precision-format nc-field-editor-menu"
        :dropdown-match-select-width="false"
        @change="onPrecisionChange"
      >
        <template #suffixIcon>
          <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
        </template>
        <NcSelectOption v-for="(format, i) of precisionFormats" :key="i" :value="format">
          <div class="flex gap-2 w-full min-w-[100px] justify-between items-center">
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
    </NcFormItem>

    <SmartsheetColumnAbbreviationSelect
      v-model:value="vModel.meta.abbreviate"
      compact
      :disabled="isMoney && isPg"
      dropdown-class-name="nc-dropdown-currency-abbreviation-format"
    />
  </div>

  <NcFormItem v-bind="validateInfos['meta.currency_locale']" :label="$t('labels.fieldEditor.locale')">
    <NcSelectBase
      v-model:value="vModel.meta.currency_locale"
      class="w-full"
      show-search
      :filter-option="filterOption"
      :disabled="isMoney && isPg"
      dropdown-class-name="nc-dropdown-currency-cell-locale nc-field-editor-menu"
    >
      <template #suffixIcon> <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" /> </template>

      <NcSelectOption v-for="currencyLocale of currencyLocaleList" :key="currencyLocale.text" :value="currencyLocale.value">
        <div class="flex gap-2 w-full truncate items-center">
          <NcTooltip show-on-truncate-only class="flex-1 truncate">
            <template #title>{{ currencyLocale.text }}</template>
            {{ currencyLocale.text }}
          </NcTooltip>

          <component
            :is="iconMap.check"
            v-if="vModel.meta.currency_locale === currencyLocale.value"
            id="nc-selected-item-icon"
            class="text-nc-content-brand w-4 h-4"
          />
        </div>
      </NcSelectOption>
    </NcSelectBase>
  </NcFormItem>

  <SmartsheetColumnOptionPreview v-if="previewValue">{{ previewValue }}</SmartsheetColumnOptionPreview>

  <div v-if="isMoney && isPg" class="text-bodySm text-nc-content-orange-dark">{{ message }}</div>
</template>
