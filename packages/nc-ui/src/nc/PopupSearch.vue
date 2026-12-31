<script lang="ts" setup>
import { computed, ref } from 'vue'
import GeneralIcon from './lib/Icon.vue'
import NcInput from './Input.vue'

/** Search row at the top of a popup: no box, a line under it. On a page, use a bordered `NcInput`. */
defineProps<{
  value?: string
  placeholder?: string
}>()

const emits = defineEmits<{
  (e: 'update:value', value: string): void
}>()

defineOptions({ inheritAttrs: false })

const inputRef = ref()

defineExpose({
  focus: (options?: FocusOptions) => inputRef.value?.focus(options),
  select: () => inputRef.value?.select(),
  input: computed(() => inputRef.value?.input as HTMLInputElement | undefined),
})
</script>

<template>
  <div
    class="nc-popup-search flex-none flex items-center gap-2 px-2 pt-2 pb-1 mb-1 border-b-1 border-nc-border-gray-medium"
    :class="$attrs.class"
    @click.stop
  >
    <NcInput
      ref="inputRef"
      v-bind="{ ...$attrs, class: undefined }"
      :value="value"
      :placeholder="placeholder"
      class="nc-toolbar-dropdown-search-field-input !px-2 flex-1"
      :bordered="false"
      allow-clear
      autocomplete="off"
      @update:value="emits('update:value', $event)"
    >
      <template #prefix> <GeneralIcon icon="search" class="nc-search-icon h-3.5 w-3.5 mr-1" /> </template>
    </NcInput>
    <slot name="extra" />
  </div>
</template>
