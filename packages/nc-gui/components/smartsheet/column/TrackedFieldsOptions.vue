<script setup lang="ts">
import { type ColumnType, UITypes, isAllowedLmtTrackedField } from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const { setAdditionalValidations } = useColumnCreateStoreOrThrow()

const { t } = useI18n()

const meta = inject(MetaInj, ref())

// tracking specific fields relies on the row-meta column, which only
// EE + PG internal tables have — render nothing elsewhere
const supportsFieldTracking = computed(() => (meta.value?.columns || []).some((c) => c.uidt === UITypes.Meta))

const trackableFields = computed<ColumnType[]>(() =>
  (meta.value?.columns || []).filter((c) => c.id && c.id !== vModel.value.id && isAllowedLmtTrackedField(c)),
)

// One multi-select: no fields picked tracks every editable field ('all'),
// any pick switches to 'specific'.
// persisted as junction rows on the backend and hydrated onto the column
// as a top-level property (like webhook trigger_fields) — not in meta
const trackedFieldIds = computed<string[]>({
  get: () => {
    if (vModel.value.meta?.fields_mode !== 'specific') return []
    // A field deleted or no longer trackable would show as a raw id
    const trackable = new Set(trackableFields.value.map((c) => c.id))
    return (vModel.value.tracked_field_ids || []).filter((id: string) => trackable.has(id))
  },
  set: (ids) => {
    if (!vModel.value.meta) vModel.value.meta = {}
    vModel.value.tracked_field_ids = ids
    vModel.value.meta.fields_mode = ids.length ? 'specific' : 'all'
  },
})

function filterOption(input: string, option: { label?: string }) {
  return searchCompare([option.label], input)
}

setAdditionalValidations({
  meta: [
    {
      validator: () => {
        if (
          supportsFieldTracking.value &&
          vModel.value.meta?.fields_mode === 'specific' &&
          !vModel.value.tracked_field_ids?.length
        ) {
          return Promise.reject(new Error(t('msg.error.selectAtLeastOneFieldToTrack')))
        }
        return Promise.resolve()
      },
    },
  ],
})
</script>

<template>
  <div v-if="supportsFieldTracking" class="nc-lmt-fields-options w-full">
    <div class="text-small leading-[18px] text-nc-content-gray-subtle mb-2">{{ $t('labels.fieldEditor.trackedFields') }}</div>
    <a-select
      v-model:value="trackedFieldIds"
      v-e="['c:field:lmt:select-tracked-fields']"
      mode="multiple"
      class="w-full nc-lmt-tracked-fields-select"
      :placeholder="$t('labels.allEditableFields')"
      :filter-option="filterOption"
      max-tag-count="responsive"
      show-search
      dropdown-class-name="nc-dropdown-lmt-tracked-fields nc-field-editor-menu"
      data-testid="nc-lmt-select-tracked-fields"
    >
      <template #suffixIcon>
        <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
      </template>

      <a-select-option v-for="col of trackableFields" :key="col.id" :value="col.id" :label="col.title">
        <div class="flex items-center gap-2 w-full min-w-0">
          <SmartsheetHeaderIcon :column="col" color="text-nc-content-gray-subtle2" class="!mx-0" />
          <span class="flex-1 truncate">{{ col.title }}</span>
        </div>
      </a-select-option>
    </a-select>
    <div class="text-bodySm text-nc-content-gray-muted mt-1.5">{{ $t('labels.fieldEditor.trackedFieldsHelper') }}</div>
  </div>
</template>

<style scoped lang="scss">
.nc-lmt-fields-options {
  :deep(.nc-cell-icon),
  :deep(.nc-virtual-cell-icon) {
    @apply w-3.5 h-3.5 mx-0 flex-none;
  }

  :deep(.ant-select-selection-item) {
    @apply rounded-md bg-nc-bg-gray-light border-0;
  }
}
</style>
