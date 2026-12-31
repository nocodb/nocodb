<script setup lang="ts">
const props = defineProps<{
  modelValue: any[]
  disabled?: boolean
}>()

const emits = defineEmits(['update:modelValue'])

interface Option {
  value: string
}

const vModel = useVModel(props, 'modelValue', emits)

const headerList = ref<Option[]>([
  { value: 'A-IM' },
  { value: 'Accept' },
  { value: 'Accept-Charset' },
  { value: 'Accept-Encoding' },
  { value: 'Accept-Language' },
  { value: 'Accept-Datetime' },
  { value: 'Access-Control-Request-Method' },
  { value: 'Access-Control-Request-Headers' },
  { value: 'Authorization' },
  { value: 'Cache-Control' },
  { value: 'Connection' },
  { value: 'Content-Length' },
  { value: 'Content-Type' },
  { value: 'Cookie' },
  { value: 'Date' },
  { value: 'Expect' },
  { value: 'Forwarded' },
  { value: 'From' },
  { value: 'Host' },
  { value: 'If-Match' },
  { value: 'If-Modified-Since' },
  { value: 'If-None-Match' },
  { value: 'If-Range' },
  { value: 'If-Unmodified-Since' },
  { value: 'Max-Forwards' },
  { value: 'Origin' },
  { value: 'Pragma' },
  { value: 'Proxy-Authorization' },
  { value: 'Range' },
  { value: 'Referer' },
  { value: 'TE' },
  { value: 'User-Agent' },
  { value: 'Upgrade' },
  { value: 'Via' },
  { value: 'Warning' },
  { value: 'Non-standard headers' },
  { value: 'Dnt' },
  { value: 'X-Requested-With' },
  { value: 'X-CSRF-Token' },
])

const addHeaderRow = () =>
  vModel.value.push({
    enabled: true,
    name: '',
    value: '',
  })

const deleteHeaderRow = (i: number) => vModel.value.splice(i, 1)

const filterOption = (input: string, option: Option) => option.value.toUpperCase().includes(input.toUpperCase())
</script>

<template>
  <div class="flex flex-col py-3 gap-1.5 w-full">
    <div v-for="(headerRow, idx) in vModel" :key="idx" class="flex relative items-center w-full">
      <NcFormItem class="form-item w-8">
        <NcCheckbox v-model:checked="headerRow.enabled" :disabled="disabled" size="large" class="nc-hook-header-checkbox" />
      </NcFormItem>
      <NcFormItem class="form-item w-3/6">
        <NcSelectBase
          v-model:value="headerRow.name"
          mode="combobox"
          class="!rounded-l-lg !rounded-r-none nc-input-hook-header-key"
          :options="headerList"
          :disabled="disabled"
          :placeholder="$t('placeholder.key')"
          :filter-option="filterOption"
          dropdown-class-name="border-1 border-nc-border-gray-medium"
        />
      </NcFormItem>
      <NcFormItem class="form-item w-3/6">
        <NcInput
          v-model:value="headerRow.value"
          data-openreplay-hidden
          :disabled="disabled"
          :placeholder="$t('placeholder.value')"
          class="nc-webhook-header-value-input !border-x-0 focus:z-1 !rounded-none"
        />
      </NcFormItem>

      <NcButton
        class="nc-row-action !rounded-l-none delete-btn !border-nc-border-gray-medium !shadow-none"
        type="secondary"
        size="small"
        :disabled="vModel.length === 1 || disabled"
        @click="deleteHeaderRow(idx)"
      >
        <component :is="iconMap.deleteListItem" />
      </NcButton>
    </div>

    <div class="mt-1.5">
      <NcButton size="small" type="secondary" class="nc-btn-focus" :disabled="disabled" @click="addHeaderRow">
        <div class="flex flex-row items-center gap-x-2">
          <component :is="iconMap.plus" class="flex-none" />
          <div data-rec="true">{{ $t('general.add') }}</div>
        </div>
      </NcButton>
    </div>
  </div>
</template>

<style scoped lang="scss">
.ant-input {
  &:not(:focus) {
    box-shadow: none !important;
  }

  &:focus {
    @apply relative z-1;
  }

  &:hover:not(:disabled) {
    @apply hover:!bg-nc-bg-gray-extralight;
  }
}

.delete-btn:not([disabled]) {
  @apply !text-nc-content-gray-muted;
}

:deep(.ant-input) {
  @apply !placeholder-nc-content-gray-muted;
}

:deep(.ant-input.nc-webhook-header-value-input) {
  @apply !border-x-0;

  // Side borders belong to the neighbours, so draw them inside while focused
  &:focus {
    box-shadow: inset 1px 0 var(--nc-border-brand), inset -1px 0 var(--nc-border-brand),
      0 0 0 2px rgba(var(--rgb-color-brand-500), 0.24) !important;
  }
}

.ant-input-affix-wrapper {
  @apply px-4 rounded-lg py-2 w-84 border-1 focus:border-nc-border-brand border-nc-border-gray-medium !ring-0;
}

.nc-btn-focus:focus {
  @apply !text-nc-content-brand !shadow-none;
}

:deep(.nc-input-hook-header-key.ant-select.ant-select-auto-complete) {
  @apply !text-sm;

  &.ant-select-focused {
    @apply z-1;
  }
  :deep(.ant-select-selector) {
    @apply !rounded-l-lg !rounded-r-none;
    .ant-select-selection-search .ant-select-selection-search-input::placeholder {
      @apply !text-nc-content-gray-muted !text-sm;
    }
  }
  .ant-select-selector {
    @apply !rounded-l-lg !rounded-r-none;
    .ant-select-selection-search-input {
      @apply !text-sm;
    }
    .ant-select-selection-placeholder {
      @apply !text-nc-content-gray-muted;
    }
  }
}
</style>
