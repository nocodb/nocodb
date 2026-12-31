<script setup lang="ts">
import { UITypes } from 'nocodb-sdk'

const props = defineProps<{
  value: any
  advancedDbOptions: boolean
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const { onAlter, onDataTypeChange, validateInfos, sqlUi } = useColumnCreateStoreOrThrow()

// todo: 2nd argument of `getDataTypeListForUiType` is missing!
const dataTypes = computed(() => sqlUi.value.getDataTypeListForUiType(vModel.value as { uidt: UITypes }, '' as any))

const { isPg } = useBase()

const meta = inject(MetaInj, ref())

const hideLength = computed(() => {
  return [UITypes.SingleSelect, UITypes.MultiSelect].includes(vModel.value.uidt)
})

/* to avoid type error with checkbox
vModel.value.rqd = !!vModel.value.rqd
vModel.value.pk = !!vModel.value.pk
vModel.value.un = !!vModel.value.un
vModel.value.ai = !!vModel.value.ai
vModel.value.au = !!vModel.value.au */
</script>

<template>
  <div class="p-4 border-[0.1px] rounded-lg w-full flex flex-col gap-2">
    <template v-if="props.advancedDbOptions">
      <div class="flex justify-between w-full gap-1">
        <NcFormItem>
          <template #label>
            <span :title="$t('labels.notNull')">NN</span>
          </template>
          <NcCheckbox
            v-model:checked="vModel.rqd"
            :disabled="vModel.pk || !sqlUi.columnEditable(vModel)"
            class="nc-column-checkbox-NN"
            @change="onAlter"
          />
        </NcFormItem>

        <NcFormItem>
          <template #label>
            <span :title="$t('labels.primaryKey')">PK</span>
          </template>
          <NcCheckbox
            v-model:checked="vModel.pk"
            :disabled="!sqlUi.columnEditable(vModel)"
            class="nc-column-checkbox-PK"
            @change="onAlter"
          />
        </NcFormItem>

        <NcFormItem>
          <template #label>
            <span :title="$t('labels.autoIncrement')">AI</span>
          </template>
          <NcCheckbox
            v-model:checked="vModel.ai"
            :disabled="sqlUi.colPropUNDisabled(vModel) || !sqlUi.columnEditable(vModel)"
            class="nc-column-checkbox-AI"
            @change="onAlter"
          />
        </NcFormItem>

        <NcFormItem :disabled="sqlUi.colPropUNDisabled(vModel) || !sqlUi.columnEditable(vModel)" @change="onAlter">
          <template #label>
            <span :title="$t('labels.unsigned')">UN</span>
          </template>
          <NcCheckbox v-model:checked="vModel.un" class="nc-column-checkbox-UN" />
        </NcFormItem>

        <NcFormItem :disabled="sqlUi.colPropAuDisabled(vModel) || !sqlUi.columnEditable(vModel)" @change="onAlter">
          <template #label>
            <span :title="$t('labels.autoUpdate')">AU</span>
          </template>
          <NcCheckbox v-model:checked="vModel.au" class="nc-column-checkbox-AU" />
        </NcFormItem>
      </div>

      <NcFormItem :label="$t('labels.databaseType')" v-bind="validateInfos.dt">
        <NcSelectBase
          v-model:value="vModel.dt"
          dropdown-class-name="nc-dropdown-db-type nc-field-editor-menu"
          @change="onDataTypeChange"
        >
          <template #suffixIcon>
            <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
          </template>

          <NcSelectOption v-for="type in dataTypes" :key="type" :value="type">
            <div class="flex gap-2 w-full items-center justify-between">
              {{ type }}
              <component
                :is="iconMap.check"
                v-if="vModel.dt === type"
                id="nc-selected-item-icon"
                class="text-nc-content-brand w-4 h-4"
              />
            </div>
          </NcSelectOption>
        </NcSelectBase>
      </NcFormItem>

      <NcFormItem v-if="!hideLength" :label="$t('labels.lengthValue')">
        <NcInput
          v-model:value="vModel.dtxp"
          class="!rounded-lg nc-input-shadow"
          :disabled="sqlUi.getDefaultLengthIsDisabled(vModel.dt) || !sqlUi.columnEditable(vModel)"
          @input="onAlter"
        />
      </NcFormItem>

      <NcFormItem v-if="sqlUi.showScale(vModel)" :label="$t('labels.scale')">
        <NcInput
          v-model:value="vModel.dtxs"
          class="!rounded-lg nc-input-shadow"
          :disabled="!sqlUi.columnEditable(vModel)"
          @input="onAlter"
        />
      </NcFormItem>

      <LazySmartsheetColumnPgBinaryOptions v-if="isPg(meta?.source_id) && vModel.dt === 'bytea'" v-model:value="vModel" />
    </template>
  </div>
</template>
