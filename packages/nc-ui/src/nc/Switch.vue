<script lang="ts" setup>
import { toRefs } from 'vue'
import { useVModel } from '@vueuse/core'
import NcSwitchControl from './SwitchControl.vue'

const props = withDefaults(
  defineProps<{
    checked?: boolean
    disabled?: boolean
    size?: 'default' | 'large' | 'medium' | 'small' | 'xsmall' | 'xxsmall'
    placement?: 'left' | 'right'
    loading?: boolean
    contentWrapperClass?: string
  }>(),
  {
    size: 'small',
    placement: 'left',
    loading: false,
    contentWrapperClass: '',
  },
)

const emit = defineEmits(['change', 'update:checked'])

// Without a label the control is the only root, so directives such as v-e reach it
defineOptions({ inheritAttrs: false })

const checked = useVModel(props, 'checked', emit)

const { loading, disabled } = toRefs(props)

const onChange = (e: boolean, updateValue = false) => {
  if (loading.value || disabled.value) return

  if (updateValue) {
    checked.value = e
  }

  emit('change', e)
}
</script>

<template>
  <NcSwitchControl
    v-if="!$slots.default"
    v-bind="$attrs"
    :checked="checked"
    :disabled="disabled"
    :loading="loading"
    :size="size"
    @click="onChange(!checked, true)"
  />
  <template v-else>
    <span
      v-if="placement === 'right'"
      class="pe-2"
      :class="[
        contentWrapperClass,
        {
          'cursor-not-allowed opacity-60': disabled,
          'cursor-pointer': !disabled,
        },
      ]"
      @click="onChange(!checked, true)"
    >
      <slot />
    </span>
    <NcSwitchControl
      v-bind="$attrs"
      :checked="checked"
      :disabled="disabled"
      :loading="loading"
      :size="size"
      @click="onChange(!checked, true)"
    />
    <span
      v-if="placement === 'left'"
      class="ps-2"
      :class="[
        contentWrapperClass,
        {
          'cursor-not-allowed opacity-60': disabled,
          'cursor-pointer': !disabled,
        },
      ]"
      @click="onChange(!checked, true)"
    >
      <slot />
    </span>
  </template>
</template>
