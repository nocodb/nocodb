<script setup lang="ts">
import { isSelectTypeCol } from 'nocodb-sdk'

const { formState, activeField, updateColMeta, isRequired } = useFormViewStoreOrThrow()

const updateSelectFieldLayout = (value: boolean) => {
  if (!activeField.value) return

  activeField.value.meta.isList = value
  updateColMeta(activeField.value)
}
</script>

<template>
  <!-- Field Settings -->
  <template v-if="activeField">
    <div class="nc-form-field-settings p-4 flex flex-col gap-4 border-b border-nc-border-gray-medium">
      <div class="text-sm font-bold text-nc-content-gray">
        {{ $t('objects.field') }} {{ $t('activity.validations').toLowerCase() }}
      </div>
      <div class="flex flex-col gap-6">
        <div class="flex items-center justify-between gap-3">
          <div
            class="nc-form-input-required text-nc-content-gray font-medium"
            @click="
              () => {
                activeField.required = !activeField.required
                updateColMeta(activeField)
              }
            "
          >
            {{ $t('general.required') }} {{ $t('objects.field').toLowerCase() }}
          </div>

          <NcSwitch
            v-model:checked="activeField.required"
            v-e="['a:form-view:field:mark-required']"
            size="small"
            data-testid="nc-form-input-required"
            @change="updateColMeta(activeField)"
          />
        </div>

        <SmartsheetFormFieldSettingsVisibility />

        <!-- Limit options -->
        <div v-if="isSelectTypeCol(activeField.uidt)" class="w-full flex items-start justify-between gap-3">
          <div class="flex-1 max-w-[calc(100%_-_40px)]">
            <div class="font-medium text-nc-content-gray">{{ $t('labels.limitOptions') }}</div>
            <div class="text-nc-content-gray-muted mt-1">{{ $t('labels.limitOptionsSubtext') }}.</div>
            <div v-if="activeField.meta.isLimitOption" class="mt-3">
              <SmartsheetFormLimitOptions
                v-model:model-value="activeField.meta.limitOptions"
                :form-field-state="formState[activeField.title] || ''"
                :column="activeField"
                :is-required="isRequired(activeField, activeField.required)"
                @update:model-value="updateColMeta(activeField)"
                @update:form-field-state="(value)=>{
                                  formState[activeField!.title] = value
                                }"
              ></SmartsheetFormLimitOptions>
            </div>
          </div>

          <NcSwitch
            v-model:checked="activeField.meta.isLimitOption"
            v-e="['a:form-view:field:limit-options']"
            size="small"
            class="flex-none mt-0.5 nc-form-switch-focus"
            @change="updateColMeta(activeField)"
          />
        </div>

        <SmartsheetFormFieldSettingsLinkRecordDropdownExtraFieldVisibility />
      </div>
    </div>

    <!-- Browser Autofill Settings -->
    <SmartsheetFormFieldSettingsAutocomplete />

    <!-- Field Appearance Settings -->
    <div
      v-if="isSelectTypeCol(activeField.uidt)"
      class="nc-form-field-appearance-settings p-4 flex flex-col gap-4 border-b border-nc-border-gray-medium"
    >
      <div class="text-sm font-bold text-nc-content-gray">{{ $t('general.appearance') }}</div>
      <div class="flex flex-col gap-6">
        <!-- Select type field Options Layout  -->
        <div>
          <div class="text-nc-content-gray font-medium">{{ $t('labels.optionsLayout') }}</div>

          <NcRadioGroup
            :value="!!activeField.meta.isList"
            class="nc-form-field-layout !mt-3 max-w-[calc(100%_-_40px)]"
            @update:value="updateSelectFieldLayout"
          >
            <NcRadio :value="false">{{ $t('general.dropdown') }}</NcRadio>
            <NcRadio :value="true">{{ $t('general.list') }}</NcRadio>
          </NcRadioGroup>
        </div>
      </div>
    </div>
  </template>
</template>
