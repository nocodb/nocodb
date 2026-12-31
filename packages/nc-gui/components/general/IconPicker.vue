<script setup lang="ts">
import { searchIcons } from '~/utils/iconUtils'

interface Props {
  modelValue?: string | null
  readonly?: boolean
  /** When false, clicking the trigger slot does nothing — the picker only opens programmatically (via expose.open). */
  openOnTriggerClick?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: null,
  readonly: false,
  openOnTriggerClick: true,
})

const emits = defineEmits<{
  'update:modelValue': [icon: string | null]
}>()

const vModel = useVModel(props, 'modelValue', emits)

const isDropdownOpen = ref(false)

const iconSearchQuery = ref('')

const icons = computed(() => {
  return searchIcons(iconSearchQuery.value)
})

function removeIcon() {
  vModel.value = null
  isDropdownOpen.value = false
}

function selectIcon(icon: string) {
  vModel.value = icon
  isDropdownOpen.value = false
}

defineExpose({
  open: () => {
    if (props.readonly) return
    isDropdownOpen.value = true
  },
})
</script>

<template>
  <NcDropdown
    v-model:visible="isDropdownOpen"
    :disabled="readonly"
    :trigger="openOnTriggerClick ? ['click'] : []"
    class="nc-icon-picker-dropdown-trigger"
  >
    <slot :is-open="isDropdownOpen" :icon="vModel" />

    <template #overlay>
      <div class="bg-nc-bg-default w-80 h-70 overflow-y-auto rounded-lg">
        <NcPopupSearch
          v-model:value="iconSearchQuery"
          :placeholder="$t('placeholder.searchIcons')"
          class="sticky top-0 z-10 bg-nc-bg-default"
        >
          <template #extra>
            <NcButton size="small" class="!px-2" type="text" @click="removeIcon">
              {{ $t('general.remove') }}
            </NcButton>
          </template>
        </NcPopupSearch>

        <div class="grid px-3 auto-rows-max pt-1 pb-2 nc-scrollbar-md gap-y-3 grid-cols-[repeat(10,24px)] justify-between">
          <component
            :is="icon"
            v-for="({ icon, name }, i) in icons"
            :key="i"
            :icon="icon"
            class="w-6 hover:bg-nc-bg-gray-light cursor-pointer rounded p-1 text-nc-content-gray-subtle h-6"
            @click="selectIcon(name)"
          />
        </div>
      </div>
    </template>
  </NcDropdown>
</template>
