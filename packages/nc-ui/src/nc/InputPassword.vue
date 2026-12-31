<script lang="ts" setup>
import { computed, ref } from 'vue'
import GeneralIcon from './lib/Icon.vue'
import NcInput from './Input.vue'

/** Password input with a button that shows what is typed. */
withDefaults(
  defineProps<{
    disabled?: boolean
    visibilityToggle?: boolean
  }>(),
  { visibilityToggle: true },
)

defineOptions({ inheritAttrs: false })

const inputRef = ref()

const isVisible = ref(false)

defineExpose({
  focus: (options?: any) => inputRef.value?.focus(options),
  blur: () => inputRef.value?.blur(),
  select: () => inputRef.value?.select(),
  input: computed<HTMLInputElement | undefined>(() => inputRef.value?.input),
})
</script>

<template>
  <!-- `type` comes last, so a caller's `type="password"` doesn't stop the eye -->
  <NcInput ref="inputRef" v-bind="$attrs" class="ant-input-password" :type="isVisible ? 'text' : 'password'" :disabled="disabled">
    <template v-if="$slots.prefix" #prefix><slot name="prefix" /></template>
    <template v-if="visibilityToggle" #suffix>
      <span class="ant-input-password-icon" @mousedown.prevent @click="!disabled && (isVisible = !isVisible)">
        <slot name="iconRender" v-bind="{ isVisible }">
          <GeneralIcon :icon="isVisible ? 'eye' : 'eyeSlash'" />
        </slot>
      </span>
    </template>
  </NcInput>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-input-password-icon) {
    display: inline-flex;
    color: var(--nc-content-gray-muted);
    cursor: pointer;
  }

  :where(.ant-input-password-icon:hover) {
    color: var(--nc-content-gray);
  }
}
</style>
