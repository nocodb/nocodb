<script setup lang="ts">
import { ColumnHelper, PlanFeatureTypes, UITypes } from 'nocodb-sdk'

const props = defineProps<{
  value: any
  isEdit: boolean
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

const { getMinPlanTitleForFeature } = useEeConfig()

const initialIsMulti = ref()

const validators = {}

const { setAdditionalValidations, updateFieldName } = useColumnCreateStoreOrThrow()

setAdditionalValidations({
  ...validators,
})

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.User),
  ...(vModel.value.meta || {}),
}

onMounted(() => {
  initialIsMulti.value = vModel.value.meta.is_multi
})

const updateIsMulti = (isChecked: boolean) => {
  vModel.value.meta.is_multi = isChecked
  if (!vModel.value.meta.is_multi) {
    vModel.value.cdf = vModel.value.cdf?.split(',')[0] || null
  }
  updateFieldName()
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <SmartsheetColumnOptionToggle
      v-if="vModel.meta"
      :checked="vModel.meta.is_multi"
      :label="$t('labels.allowAddingMultipleUsers')"
      data-testid="user-column-allow-multiple"
      @change="updateIsMulti"
    />
    <PaymentUpgradeBadgeProvider v-if="isEeUI && vModel.meta" :feature="PlanFeatureTypes.FEATURE_USER_FIELD_NOTIFY">
      <template #default="{ click }">
        <SmartsheetColumnOptionToggle
          :checked="vModel.meta.notify"
          :helper="$t('labels.fieldEditor.notifyWhenAddedHelper')"
          data-testid="user-column-notify-user"
          @change="
            (value: boolean) => {
              if (value && click(PlanFeatureTypes.FEATURE_USER_FIELD_NOTIFY)) return

              vModel.meta.notify = value
            }
          "
        >
          {{ $t('labels.fieldEditor.notifyWhenAdded') }}
          <PaymentUpgradeBadge
            v-if="!vModel.meta.notify"
            class="flex-none"
            :feature="PlanFeatureTypes.FEATURE_USER_FIELD_NOTIFY"
            :content="
              $t('upgrade.upgradeToNotifyUserFieldAssignees', {
                plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_USER_FIELD_NOTIFY),
              })
            "
          />
        </SmartsheetColumnOptionToggle>
      </template>
    </PaymentUpgradeBadgeProvider>
    <NcInlineAlert v-if="initialIsMulti && isEdit && !vModel.meta.is_multi" type="warning" show-icon>
      <template #icon><GeneralIcon icon="alertTriangle" class="h-6 w-6" width="24" height="24" /></template>
      <template #message> {{ $t('objects.ncMessage.warning') }} </template>
      <template #description> {{ $t('msg.changingMultipleToSingleRetainsFirstUser') }} </template>
    </NcInlineAlert>
  </div>
</template>
