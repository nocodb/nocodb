<script lang="ts" setup>
import { computed, provide } from 'vue'
import { RowGutterInj } from './lib/context'

/** A row of `NcCol`, on a 24 column grid. */
const props = withDefaults(
  defineProps<{
    /** Space between columns, or `[columns, lines]` */
    gutter?: number | [number, number]
  }>(),
  { gutter: 0 },
)

const gutter = computed<[number, number]>(() => (Array.isArray(props.gutter) ? props.gutter : [props.gutter, 0]))

provide(RowGutterInj, gutter)

const style = computed(() => {
  const [x, y] = gutter.value
  return { ...(x ? { marginInline: `${x / -2}px` } : {}), ...(y ? { rowGap: `${y}px` } : {}) }
})
</script>

<template>
  <div class="ant-row" :style="style">
    <slot />
  </div>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-row) {
    display: flex;
    flex-flow: row wrap;
  }
}
</style>
