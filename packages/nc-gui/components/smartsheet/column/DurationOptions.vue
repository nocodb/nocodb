<script setup lang="ts">
import { ColumnHelper, UITypes, convertMS2Duration, durationOptions } from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

// One sample (1 day 2:30:45.678) rendered in each format, so options compare at a glance
const SAMPLE_SECONDS = 95445.678

const durationOptionList = durationOptions.map((o) => ({
  id: o.id,
  token: o.title,
  example: convertMS2Duration(SAMPLE_SECONDS, o.id),
}))

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.Duration),
  ...(vModel.value.meta || {}),
}
</script>

<template>
  <NcFormItem :label="$t('general.format')">
    <NcSelectBase
      v-model:value="vModel.meta.duration"
      class="w-full"
      dropdown-class-name="nc-dropdown-duration-option nc-field-editor-menu"
    >
      <template #suffixIcon> <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" /> </template>

      <NcSelectOption v-for="duration of durationOptionList" :key="duration.id" :value="duration.id">
        <div class="flex gap-2 w-full items-center" :data-testid="duration.token">
          <span class="flex-1 truncate">{{ duration.example }}</span>
          <span class="flex-none text-nc-content-gray-muted">{{ duration.token }}</span>
          <component
            :is="iconMap.check"
            v-if="vModel.meta.duration === duration.id"
            id="nc-selected-item-icon"
            class="flex-none text-nc-content-brand w-4 h-4"
          />
        </div>
      </NcSelectOption>
    </NcSelectBase>
  </NcFormItem>
</template>
