<script lang="ts" setup>
import { UITypes } from 'nocodb-sdk'

const props = defineProps<{
  value: any
  isVisibleDefaultValueInput: boolean
}>()
const emits = defineEmits(['update:value', 'update:isVisibleDefaultValueInput'])

provide(EditColumnInj, ref(true))

const vModel = useVModel(props, 'value', emits)

const meta = inject(MetaInj, ref())

const isVisibleDefaultValueInput = useVModel(props, 'isVisibleDefaultValueInput', emits)

const rowRef = ref({
  row: {},
  oldRow: {},
  rowMeta: {
    isUpdatedFromCopyNPaste: [vModel.value?.title],
  },
})

useProvideSmartsheetRowStore(rowRef)

const { isAiModeFieldModal } = usePredictFields()

const cdfValue = ref<string | null>(null)

const editEnabled = ref(false)

const defaultValueWrapperRef = ref<HTMLDivElement>()

const updateCdfValue = (cdf: string | null) => {
  vModel.value = { ...vModel.value, cdf }
  cdfValue.value = cdf
}

onMounted(() => {
  updateCdfValue(vModel.value?.cdf ?? null)
})

watch(
  () => vModel.value.cdf,
  (newValue) => {
    cdfValue.value = newValue
  },
)

const { sqlUis } = storeToRefs(useBase())
const sqlUi = computed(() =>
  meta.value?.source_id && sqlUis.value[meta.value?.source_id]
    ? sqlUis.value[meta.value?.source_id]
    : Object.values(sqlUis.value)[0],
)

const showCurrentDateOption = computed(() => {
  return [UITypes.Date, UITypes.DateTime].includes(vModel.value?.uidt) && sqlUi.value?.getCurrentDateDefault?.(vModel.value)
})

const isCurrentDate = computed(() => {
  return showCurrentDateOption.value && cdfValue.value?.toUpperCase?.() === sqlUi.value?.getCurrentDateDefault?.(vModel.value)
})

const { isSystem, isSyncedField } = useColumnCreateStoreOrThrow()

const { t } = useI18n()

const isLocked = computed(() => !!vModel.value.unique || isSystem.value || isSyncedField.value)

const lockedReason = computed(() => {
  if (isSyncedField.value) return t('msg.info.defaultValSyncedCol')
  if (isSystem.value) return t('labels.fieldEditor.systemFieldLocked')
  if (vModel.value.unique) return t('msg.info.defaultValueNotAllowedForUniqueFields')
  return ''
})

// Plain and smart text share the rich text box: same size, no expand or clear buttons
const isLongText = computed(() => isTextArea(vModel.value))

const showClearIcon = computed(
  () =>
    (!isLongText.value &&
      ![UITypes.Year, UITypes.Date, UITypes.Time, UITypes.DateTime, UITypes.SingleSelect, UITypes.MultiSelect].includes(
        vModel.value.uidt,
      )) ||
    isCurrentDate.value,
)

const validationError = computed(() => {
  return getColumnValidationError(vModel.value)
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
    <NcTooltip :disabled="!lockedReason" placement="right">
      <template #title>
        <div class="max-w-xs">{{ lockedReason }}</div>
      </template>
      <NcButton
        size="small"
        type="text"
        class="!text-nc-content-gray-subtle -ml-1.75"
        data-testid="nc-show-default-value-btn"
        :disabled="isLocked"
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
    <div class="flex flex-row gap-2 relative">
      <div
        class="nc-default-value-wrapper border-1 flex items-center w-full px-3 border-nc-border-gray-dark rounded-lg sm:min-h-[32px] xs:min-h-13 focus-within:(border-nc-border-brand shadow-selected ring-0) transition-all duration-0.3s"
        :class="{
          'bg-nc-bg-default': isAiModeFieldModal,
          'bg-nc-bg-gray-light opacity-60': isLocked,
          'nc-long-text-default-value': isLongText,
          // Lines the clear icon up with the select chevrons above
          '!pr-2': showClearIcon,
        }"
      >
        <div ref="defaultValueWrapperRef" class="relative flex-grow max-w-full">
          <div
            v-if="isCurrentDate"
            class="absolute pointer-events-none h-full w-full bg-nc-bg-default z-2 top-0 left-0 rounded-full items-center flex bg-nc-bg-default"
          >
            <div class="-ml-2">
              <NcBadge>{{ $t('labels.currentDate') }}</NcBadge>
            </div>
          </div>
          <LazySmartsheetCell
            :edit-enabled="!isLocked"
            :model-value="cdfValue"
            :column="vModel"
            class="!border-none h-auto my-auto"
            :class="{
              'pointer-events-none': isLocked,
            }"
            @update:cdf="updateCdfValue"
            @update:edit-enabled="editEnabled = $event"
            @click="editEnabled = !isLocked"
          />
        </div>
        <NcTooltip :title="$t('general.clear')" class="flex">
          <component
            :is="iconMap.close"
            v-if="showClearIcon"
            :class="{
              'w-4 h-4 cursor-pointer rounded-full z-3 text-nc-content-gray-muted hover:bg-nc-bg-gray-extralight dark:hover:bg-nc-bg-gray-medium default-value-clear':
                !isLocked,
              'w-4 h-4 rounded-full z-3 text-nc-content-gray-muted opacity-50 pointer-events-none': isLocked,
            }"
            @click.stop="!isLocked && updateCdfValue(null)"
          />
        </NcTooltip>
      </div>
    </div>
    <div v-if="validationError" class="text-nc-content-red-medium text-small leading-[18px] mt-1">{{ $t(validationError) }}</div>
  </div>
</template>

<style lang="scss" scoped>
.nc-default-value-wrapper.nc-long-text-default-value {
  @apply px-0 py-1 rounded-md;

  :deep(.nc-text-area-expand-btn) {
    @apply !hidden;
  }

  :deep(textarea.nc-inline-textarea) {
    @apply block resize-none px-2 pt-1.5 pb-0;
    line-height: 22px !important;
    // Grows with content between these bounds, like the rich text box
    field-sizing: content;
    height: 64px !important;
    min-height: 64px !important;
    max-height: 152px !important;
  }

  // Smart text preview: click opens the Smart text modal
  :deep(.nc-readonly-rich-text-wrapper) {
    @apply px-2 py-1 nc-scrollbar-thin;
    min-height: 64px !important;
    max-height: 152px !important;
    overflow-y: auto !important;

    .nc-rich-text-content {
      -webkit-line-clamp: unset !important;
      display: block !important;
    }
  }
}
</style>
