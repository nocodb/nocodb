<script lang="ts" setup>
import { computed, inject } from 'vue'
import { RowGutterInj } from './lib/context'

const props = defineProps<{
  /** Width out of 24 */
  span?: number
  /** Moves the column left by this many of the 24 */
  pull?: number
}>()

const gutter = inject(
  RowGutterInj,
  computed<[number, number]>(() => [0, 0]),
)

const percent = (columns: number) => `${(columns / 24) * 100}%`

const style = computed(() => ({
  ...(props.span ? { flex: `0 0 ${percent(props.span)}`, maxWidth: percent(props.span) } : {}),
  ...(props.pull ? { right: percent(props.pull) } : {}),
  ...(gutter.value[0] ? { paddingInline: `${gutter.value[0] / 2}px` } : {}),
}))
</script>

<template>
  <div class="ant-col" :class="span ? `ant-col-${span}` : ''" :style="style">
    <slot />
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-col) {
    position: relative;
    max-width: 100%;
    min-height: 1px;
  }
}
</style>
