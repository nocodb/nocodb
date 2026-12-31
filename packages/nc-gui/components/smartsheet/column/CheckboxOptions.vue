<script setup lang="ts">
import { ColumnHelper, UITypes } from 'nocodb-sdk'

const props = defineProps<{
  value: any
}>()

const emit = defineEmits(['update:value'])

const vModel = useVModel(props, 'value', emit)

// cater existing v1 cases
const iconList = checkboxIconList

const { isDark, getColor } = useTheme()

const picked = computed({
  get: () => vModel.value.meta.color,
  set: (val) => {
    vModel.value.meta.color = val
  },
})

const isOpenColorPicker = ref(false)

// Interface pages get the redesigned colour panel (NcColorPanel); the classic
// data app keeps the legacy picker.
const isInterfaceContext = useIsInterfaceUi()

// set default value
vModel.value.meta = {
  ...ColumnHelper.getColumnDefaultMeta(UITypes.Checkbox),
  ...(vModel.value.meta || {}),
  icon: extractCheckboxIcon(vModel.value.meta || {}),
}

const iconColor = computed(() => {
  if (!isDark.value) return vModel.value.meta.color

  if (vModel.value.meta.color === '#777') {
    return getColor(themeV4Colors.gray['600'])
  }

  return getOppositeColorOfBackground(getColor('var(--nc-bg-default)'), vModel.value.meta.color, ['#4a5268', '#d5dce8'])
})

// antdv doesn't support object as value
// use iconIdx as value and update back in watch
const iconIdx = iconList.findIndex(
  (ele) => ele.checked === vModel.value.meta.icon.checked && ele.unchecked === vModel.value.meta.icon.unchecked,
)

vModel.value.meta.iconIdx = iconIdx === -1 ? 0 : iconIdx

watch(
  () => vModel.value.meta.iconIdx,
  (v) => {
    vModel.value.meta.icon = iconList[v]
  },
)
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <NcFormItem :label="$t('labels.icon')">
      <NcSelectBase
        v-model:value="vModel.meta.iconIdx"
        class="w-full"
        dropdown-class-name="nc-dropdown-checkbox-icon nc-field-editor-menu"
      >
        <template #suffixIcon>
          <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" />
        </template>

        <NcSelectOption v-for="(icon, i) of iconList" :key="i" :value="i">
          <div class="flex gap-2 w-full truncate items-center">
            <div class="flex-1 flex items-center text-nc-content-gray-subtle gap-2 *:h-3.5 *:w-3.5">
              <component :is="getMdiIcon(icon.checked)" />
              <component :is="getMdiIcon(icon.unchecked)" />
            </div>

            <component
              :is="iconMap.check"
              v-if="vModel.meta.iconIdx === i"
              id="nc-selected-item-icon"
              class="text-nc-content-brand w-4 h-4"
            />
          </div>
        </NcSelectOption>
      </NcSelectBase>
    </NcFormItem>
    <NcFormItem :label="$t('general.color')">
      <NcDropdown
        v-model:visible="isOpenColorPicker"
        placement="bottomRight"
        :auto-close="false"
        use-backdrop
        class="nc-color-picker-dropdown-trigger"
      >
        <div
          class="flex-1 border-1 rounded-lg h-8 pl-[11px] pr-[9px] rtl:pl-[9px] rtl:pr-[11px] flex items-center justify-between transition-all cursor-pointer"
          :class="isOpenColorPicker ? 'border-nc-border-brand shadow-selected' : 'border-nc-border-gray-medium'"
        >
          <div class="flex-1 flex items-center gap-2 *:h-3.5 *:w-3.5">
            <component
              :is="getMdiIcon(iconList[vModel.meta.iconIdx].checked)"
              :style="{
                color: iconColor,
              }"
            />
            <component
              :is="getMdiIcon(iconList[vModel.meta.iconIdx].unchecked)"
              :style="{
                color: iconColor,
              }"
            />
          </div>

          <GeneralIcon icon="arrowDown" class="nc-select-arrow" />
        </div>
        <template #overlay>
          <div>
            <LazyNcColorPanel
              v-if="isInterfaceContext"
              :model-value="picked"
              @escape="isOpenColorPicker = false"
              @update:model-value="(el: string) => (picked = el)"
            />
            <LazyGeneralAdvanceColorPicker
              v-else
              v-model="picked"
              :is-open="isOpenColorPicker"
              @input="(el:string)=>vModel.meta.color=el"
            ></LazyGeneralAdvanceColorPicker>
          </div>
        </template>
      </NcDropdown>
    </NcFormItem>
  </div>
</template>

<style scoped lang="scss">
.color-selector:hover {
  @apply brightness-90;
}

.color-selector.selected {
  @apply py-[5px] px-[10px] brightness-90;
}
</style>
