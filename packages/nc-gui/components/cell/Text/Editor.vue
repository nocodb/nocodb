<script setup lang="ts">
import type { VNodeRef } from '@vue/runtime-core'

interface Props {
  modelValue?: string | number | null
}

const props = defineProps<Props>()

const emits = defineEmits(['update:modelValue'])

const editEnabled = inject(EditModeInj, ref(false))

const isEditColumn = inject(EditColumnInj, ref(false))

const isCanvasInjected = inject(IsCanvasInjectionInj, false)
const isUnderLookup = inject(IsUnderLookupInj, ref(false))

const vModel = useVModel(props, 'modelValue', emits)

const isExpandedFormOpen = inject(IsExpandedFormOpenInj, ref(false))!

const isForm = inject(IsFormInj, ref(false))

const inputRef = ref<HTMLInputElement | HTMLTextAreaElement>()

const focus: VNodeRef = (el) => {
  if (!isExpandedFormOpen.value && !isEditColumn.value && !isForm.value) {
    inputRef.value = el as HTMLInputElement
    inputRef.value?.focus()
  }
}

const textareaValue = computed({
  get: () => vModel.value ?? '',
  // Store an empty SingleLineText value as null rather than '' to keep cleared cells null
  set: (val) => (vModel.value = val || null),
})

onMounted(() => {
  if (isCanvasInjected && !isUnderLookup.value && !isExpandedFormOpen.value && !isEditColumn.value && !isForm.value) {
    inputRef.value?.focus()
  }
})

const formFieldAutocomplete = inject(FormFieldAutocompleteInj, ref(undefined))

const cellAriaLabel = useCellAriaLabel()

// This way special characters are updated immediately
// which does not occur in vanilla v-model
// See https://github.com/vuejs/vue/issues/9777
function updateInput(e: any) {
  // Store an empty SingleLineText value as null rather than '' to keep cleared cells null
  vModel.value = (e.target as HTMLInputElement)?.value || null
}
</script>

<template>
  <!-- eslint-disable vue/use-v-on-exact -->
  <input
    v-if="!isExpandedFormOpen"
    :ref="focus"
    :aria-label="cellAriaLabel"
    :value="vModel"
    :autocomplete="formFieldAutocomplete"
    class="nc-cell-field h-full w-full outline-none py-1 bg-transparent"
    @input="updateInput"
    @blur="editEnabled = false"
    @keydown.down.stop
    @keydown.left.stop
    @keydown.right.stop
    @keydown.up.stop
    @keydown.delete.stop
    @keydown.alt.stop
    @selectstart.capture.stop
    @mousedown.stop
  />
  <NcAutoSizeTextarea
    v-else
    :ref="focus"
    v-model:model-value="textareaValue"
    :hide-scrollbar="false"
    :bordered="false"
    class="!px-2 !py-1 !min-h-7 !max-h-[7.5rem] resize-none nc-scrollbar-thin"
    :aria-label="cellAriaLabel"
    style="color: inherit"
    @keydown.enter.prevent
  />
</template>
