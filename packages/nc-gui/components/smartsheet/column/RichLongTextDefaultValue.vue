<script lang="ts" setup>
const props = defineProps<{
  value: any
  isVisibleDefaultValueInput: boolean
}>()
const emits = defineEmits(['update:value', 'update:isVisibleDefaultValueInput'])

provide(EditColumnInj, ref(true))

const vModel = useVModel(props, 'value', emits)

const isVisibleDefaultValueInput = useVModel(props, 'isVisibleDefaultValueInput', emits)

const { isAiModeFieldModal } = usePredictFields()

const { isSyncedField } = useColumnCreateStoreOrThrow()

const defaultValueWrapperRef = ref<HTMLDivElement>()

const cdfValue = computed({
  get: () => vModel.value.cdf,
  set: (value) => {
    if (value === '<br />' || value === '<br>') {
      vModel.value.cdf = null
    } else {
      vModel.value.cdf = value
    }
  },
})

const handleShowInput = () => {
  isVisibleDefaultValueInput.value = true

  // In playwright testing we first enable this default input and then start filling all fields
  // So it's imp to not to focus input
  if (ncIsPlaywright()) return

  nextTick(() => {
    ncDelay(300).then(() => {
      if (defaultValueWrapperRef.value) {
        focusInputEl('.nc-cell', defaultValueWrapperRef.value)
      }
    })
  })
}
</script>

<template>
  <div v-if="!isVisibleDefaultValueInput">
    <NcTooltip :disabled="!vModel.unique" placement="right">
      <template #title>
        <div class="max-w-xs">
          {{ $t('tooltip.cannotSetDefaultValueWithUnique') }}
        </div>
      </template>
      <NcButton
        size="small"
        type="text"
        :disabled="isSyncedField || vModel.unique"
        class="text-nc-content-gray-subtle -ml-1.75"
        data-testid="nc-show-default-value-btn"
        @click.stop="handleShowInput"
      >
        <div class="flex items-center gap-2">
          <GeneralIcon icon="plus" class="flex-none h-4 w-4" />
          <span>{{ $t('general.set') }} {{ $t('placeholder.defaultValue').toLowerCase() }}</span>
        </div>
      </NcButton>
    </NcTooltip>
  </div>

  <div v-else>
    <div class="w-full flex items-center gap-2 mb-2">
      <div class="text-small leading-[18px] flex-1 text-nc-content-gray-subtle">{{ $t('placeholder.defaultValue') }}</div>
    </div>
    <div class="flex flex-row gap-2">
      <div
        ref="defaultValueWrapperRef"
        class="nc-default-value-wrapper nc-rich-long-text-default-value border-1 relative flex items-center w-full px-0 border-nc-border-gray-medium shadow-input not-focus-within:hover:border-nc-border-gray-dark not-focus-within:hover:shadow-input-hover rounded-lg max-h-40 py-1 focus-within:border-nc-border-brand focus-within:shadow-selected transition-all duration-300"
        :class="{
          'bg-nc-bg-default': isAiModeFieldModal,
          'bg-nc-bg-gray-light opacity-60 pointer-events-none': vModel.unique,
        }"
      >
        <LazyCellRichText
          v-model:value="cdfValue"
          class="!max-h-38 !min-h-16 text-nc-content-gray-subtle2"
          :class="{
            'pointer-events-none': vModel.unique,
          }"
          :disabled="vModel.unique"
        />
      </div>
    </div>
  </div>
</template>
