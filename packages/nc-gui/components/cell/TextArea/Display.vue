<script lang="ts" setup>
import { isSmartText } from 'nocodb-sdk'

// Read-only Long Text for display surfaces: the same markup CellTextArea shows when it can't be edited.
interface Props {
  modelValue?: string | number | null
}

defineProps<Props>()

const column = inject(ColumnInj, ref())

const { rowHeight, isExpandedFormOpen, isForm, isFullHeight } = useLongTextLayout()

const isRichMode = computed(() => !!parseProp(column.value?.meta)?.richMode)

const isRichPreview = computed(() => isRichMode.value || (isSmartText(column.value) && !isForm.value))
</script>

<template>
  <div :class="{ 'nc-expanded-form-open': isExpandedFormOpen }">
    <div
      class="flex flex-row w-full long-text-wrapper items-center"
      :class="{
        'min-h-10': rowHeight !== 1 || isExpandedFormOpen,
        'min-h-5.5': rowHeight === 1 && !isExpandedFormOpen,
        'h-full w-full': isFullHeight,
      }"
    >
      <CellTextAreaPreview v-if="isRichPreview" rich :value="modelValue" />
      <CellTextAreaPreview v-else :value="modelValue" />
    </div>
  </div>
</template>
