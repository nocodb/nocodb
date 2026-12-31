<script lang="ts" setup>
import { computed, provide } from 'vue'
import NcCheckbox from './Checkbox.vue'
import { CheckboxGroupInj } from './lib/context'

const props = defineProps<{
  value?: any[]
  options?: (string | { label: string; value: any; disabled?: boolean })[]
  disabled?: boolean
}>()

const emits = defineEmits<{
  (e: 'update:value', value: any[]): void
  (e: 'change', value: any[]): void
}>()

const items = computed(() =>
  props.options?.map((option) => (typeof option === 'string' ? { label: option, value: option } : option)),
)

const toggle = (value: any, checked: boolean) => {
  const rest = (props.value ?? []).filter((v) => v !== value)
  const next = checked ? [...rest, value] : rest

  emits('update:value', next)
  emits('change', next)
}

provide(CheckboxGroupInj, {
  value: computed(() => props.value ?? []),
  disabled: computed(() => !!props.disabled),
  toggle,
})
</script>

<template>
  <div class="ant-checkbox-group" role="group">
    <NcCheckbox v-for="item in items" :key="String(item.value)" :value="item.value" :disabled="(item as any).disabled">
      {{ item.label }}
    </NcCheckbox>
    <slot />
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-checkbox-group) {
    @apply inline-flex flex-wrap text-sm text-nc-content-gray;
  }
}
</style>
