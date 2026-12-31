<script lang="ts" setup>
import { computed, provide, toRef, useId } from 'vue'
import { RadioGroupInj } from './lib/context'

const props = defineProps<{
  value?: any
  disabled?: boolean
  name?: string
}>()

const emits = defineEmits<{
  (e: 'update:value', value: any): void
  (e: 'change', event: any): void
}>()

const id = useId()

provide(RadioGroupInj, {
  value: toRef(props, 'value'),
  disabled: computed(() => !!props.disabled),
  name: props.name ?? id,
  select(value, event) {
    if (value === props.value) return

    emits('update:value', value)
    emits('change', event)
  },
})
</script>

<template>
  <div class="ant-radio-group ant-radio-group-outline" role="radiogroup">
    <slot />
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-radio-group) {
    @apply inline-block text-nc-content-gray;
    font-size: 0;
  }
}
</style>
