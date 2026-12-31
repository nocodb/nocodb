<script setup lang="ts">
import { ColumnHelper, type ProgressBarShape, UITypes, partialUpdateAllowedTypes, progressBarShapes } from 'nocodb-sdk'

const props = defineProps<{
  value: any
  isEdit?: boolean
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const { t } = useI18n()

const validators = {}

const { setAdditionalValidations } = useColumnCreateStoreOrThrow()

setAdditionalValidations({
  ...validators,
})

const precisionFormatsDisplay = makePrecisionFormatsDiplay(t)

const progressShapeLabels: Record<ProgressBarShape, string> = {
  bar: t('labels.progressShapeBar'),
  circle: t('labels.progressShapeCircle'),
}

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.Percent),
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
</script>

<template>
  <NcFormItem :label="$t('placeholder.precision')">
    <NcTooltip :disabled="!disableConfiguration" placement="right" class="w-full">
      <template #title>{{ $t('msg.info.schemaReadOnly') }}</template>
      <NcSelectBase
        v-if="vModel.meta?.precision || vModel.meta?.precision === 0"
        v-model:value="vModel.meta.precision"
        :disabled="disableConfiguration"
        dropdown-class-name="nc-dropdown-percent-precision-format nc-field-editor-menu"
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

  <div v-if="vModel.meta" class="flex flex-col gap-3">
    <SmartsheetColumnOptionToggle v-model:checked="vModel.meta.is_progress" :label="$t('labels.displayAsProgress')" />

    <div v-if="vModel.meta.is_progress" class="pl-9 grid gap-3" :class="isEeUI ? 'grid-cols-2' : 'grid-cols-1'">
      <NcFormItem :label="$t('labels.progressBarShape')">
        <NcTooltip :disabled="!disableConfiguration" placement="right" class="w-full">
          <template #title>{{ $t('msg.info.schemaReadOnly') }}</template>
          <NcSelectBase
            v-model:value="vModel.meta.shape"
            :disabled="disableConfiguration"
            data-testid="nc-percent-progress-shape"
            dropdown-class-name="nc-dropdown-percent-progress-shape nc-field-editor-menu"
          >
            <template #suffixIcon>
              <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
            </template>
            <NcSelectOption
              v-for="shape of progressBarShapes"
              :key="shape"
              :value="shape"
              :data-testid="`nc-percent-progress-shape-${shape}`"
            >
              <div class="flex gap-2 w-full justify-between items-center">
                {{ progressShapeLabels[shape] }}
                <component
                  :is="iconMap.check"
                  v-if="vModel.meta.shape === shape"
                  id="nc-selected-item-icon"
                  class="text-nc-content-brand w-4 h-4"
                />
              </div>
            </NcSelectOption>
          </NcSelectBase>
        </NcTooltip>
      </NcFormItem>

      <NcFormItem v-if="isEeUI" :label="$t('general.color')">
        <NcTooltip :disabled="!disableConfiguration" placement="right" class="w-full">
          <template #title>{{ $t('msg.info.schemaReadOnly') }}</template>
          <SmartsheetColumnPercentColorOptions
            :meta="vModel.meta"
            :disabled="disableConfiguration"
            @update:meta="(meta) => (vModel.meta = meta)"
          />
        </NcTooltip>
      </NcFormItem>
    </div>
  </div>
</template>
