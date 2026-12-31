<script lang="ts" setup>
import { computed, nextTick, onMounted, onUpdated, ref, shallowRef } from 'vue'
import type { FunctionalComponent, VNodeChild } from 'vue'
import GeneralIcon from './lib/Icon.vue'
import { textOfNodes } from './lib/selectOptions'
import type { NcSelectEntry } from './lib/selectOptions'

/** The rows of an open select. Long lists only render the rows in view. */
const props = defineProps<{
  id: string
  rows: NcSelectEntry[]
  activeIndex: number
  isSelected: (value: any) => boolean
  multiple?: boolean
  height: number
}>()

const emits = defineEmits<{
  (e: 'pick', row: NcSelectEntry, event: MouseEvent): void
  (e: 'hover', index: number): void
}>()

const WINDOWED_FROM = 50

/** Space between two rows, set in SelectBase.vue */
const ROW_GAP = 1

const OVERSCAN = 6

const WIDEST_COUNT = 5

const EntryContent: FunctionalComponent<{ render: () => VNodeChild }> = (p) => p.render() as any
EntryContent.props = ['render']

const holderRef = ref<HTMLElement>()

const innerRef = ref<HTMLElement>()

const sizerRef = ref<HTMLElement>()

const scrollTop = ref(0)

const heights = shallowRef(new Map<string | number, number>())

/** Where the pointer was at the last wheel turn. Unset while the keyboard scrolls the list. */
let wheelPoint: { x: number; y: number } | undefined

const isWindowed = computed(() => props.rows.length > WINDOWED_FROM)

/** Rows not measured yet count as an average row */
const rowHeight = computed(() => {
  if (!heights.value.size) return 32 + ROW_GAP
  let sum = 0
  for (const height of heights.value.values()) sum += height
  return sum / heights.value.size
})

const offsets = computed(() => {
  const list = [0]
  for (const row of props.rows) list.push(list[list.length - 1]! + (heights.value.get(row.key) ?? rowHeight.value))
  return list
})

const range = computed(() => {
  const count = props.rows.length
  if (!isWindowed.value) return { start: 0, end: count }

  let start = 0
  while (start < count && offsets.value[start + 1]! < scrollTop.value) start++
  let end = start
  while (end < count && offsets.value[end]! < scrollTop.value + props.height) end++

  return { start: Math.max(0, start - OVERSCAN), end: Math.min(count, end + OVERSCAN) }
})

const visibleRows = computed(() => props.rows.slice(range.value.start, range.value.end))

const spacer = computed(() =>
  isWindowed.value
    ? {
        paddingTop: `${offsets.value[range.value.start]}px`,
        paddingBottom: `${offsets.value[props.rows.length]! - offsets.value[range.value.end]!}px`,
      }
    : undefined,
)

const textWidths = new Map<string, number>()

let textContext: CanvasRenderingContext2D | null | undefined

const textWidth = (text: string) => {
  const known = textWidths.get(text)
  if (known !== undefined) return known

  if (textContext === undefined) {
    textContext = document.createElement('canvas').getContext('2d')
    if (textContext) textContext.font = `13px ${getComputedStyle(document.body).fontFamily}`
  }

  const width = textContext?.measureText(text).width ?? text.length
  textWidths.set(text, width)
  return width
}

const rowTexts = new Map<string, string>()

/** What the row shows. Kept, because reading it means rendering the row. */
const rowText = (row: NcSelectEntry) => {
  const key = `${row.key}:${row.data.label ?? ''}`
  const known = rowTexts.get(key)
  if (known !== undefined) return known

  const text = textOfNodes(row.render()) || String(row.data.label ?? row.title ?? row.value ?? '')
  rowTexts.set(key, text)
  return text
}

/** The options that can be the widest: the widest texts, and the selected one with its check mark */
const widestRows = computed(() => {
  if (!isWindowed.value) return []

  const width = (row: NcSelectEntry) => textWidth(rowText(row))
  const options = props.rows.filter((row) => !row.isGroup)

  return [...options]
    .sort((a, b) => width(b) - width(a))
    .slice(0, WIDEST_COUNT)
    .concat(options.filter((row) => props.isSelected(row.value)).slice(0, 1))
})

const widestKey = computed(() => widestRows.value.map((row) => `${row.key}:${rowText(row)}`).join('|'))

/** Width of the widest option, so the dropdown doesn't resize as rows scroll in and out */
const widest = ref<{ key: string; width: number }>()

const isSizing = computed(() => !!widestRows.value.length && widest.value?.key !== widestKey.value)

const measure = () => {
  if (!isWindowed.value || !innerRef.value?.offsetParent) return

  // Not the bounding box, which the opening animation scales
  if (sizerRef.value) widest.value = { key: widestKey.value, width: sizerRef.value.offsetWidth + 1 }

  let next: Map<string | number, number> | undefined

  Array.from(innerRef.value.children).forEach((el, i) => {
    const row = visibleRows.value[i]
    const height = (el as HTMLElement).offsetHeight + ROW_GAP
    if (!row || heights.value.get(row.key) === height) return

    next ??= new Map(heights.value)
    next.set(row.key, height)
  })

  if (next) heights.value = next
}

onMounted(measure)

onUpdated(measure)

const scrollToIndex = (index: number) => {
  const holder = holderRef.value
  if (!holder || index < 0) return

  wheelPoint = undefined

  const el = isWindowed.value ? undefined : (innerRef.value?.children[index] as HTMLElement | undefined)
  const top = el ? el.offsetTop - innerRef.value!.offsetTop : offsets.value[index] ?? 0
  const height = el ? el.offsetHeight : heights.value.get(props.rows[index]!.key) ?? rowHeight.value

  if (top < holder.scrollTop) holder.scrollTop = top
  else if (top + height > holder.scrollTop + holder.clientHeight) holder.scrollTop = top + height - holder.clientHeight

  scrollTop.value = holder.scrollTop
}

const onWheel = (e: WheelEvent) => (wheelPoint = { x: e.clientX, y: e.clientY })

const onScroll = async () => {
  scrollTop.value = holderRef.value?.scrollTop ?? 0
  if (!wheelPoint) return

  // The row that scrolled under a still pointer becomes the active one
  const { x, y } = wheelPoint
  await nextTick()
  const row = document.elementFromPoint(x, y)?.closest('.ant-select-item-option')
  if (row && innerRef.value?.contains(row)) emits('hover', Number(row.id.slice(`${props.id}_list_`.length)))
}

defineExpose({ scrollToIndex })
</script>

<template>
  <!-- Pressing the list keeps the focus in the search input -->
  <div
    ref="holderRef"
    class="rc-virtual-list-holder"
    :style="{ maxHeight: `${height}px`, overflowY: 'auto' }"
    @scroll.passive="onScroll"
    @wheel.passive="onWheel"
    @mousedown.prevent
  >
    <div
      :id="`${id}_list`"
      ref="innerRef"
      class="rc-virtual-list-holder-inner"
      role="listbox"
      :aria-multiselectable="multiple || undefined"
      :style="spacer"
    >
      <template v-for="(row, i) of visibleRows" :key="row.key">
        <div v-if="row.isGroup" v-bind="row.attrs" class="ant-select-item ant-select-item-group" :title="row.title">
          <EntryContent :render="row.render" />
        </div>
        <div
          v-else
          :id="`${id}_list_${range.start + i}`"
          v-bind="row.attrs"
          class="ant-select-item ant-select-item-option"
          :class="{
            'ant-select-item-option-grouped': row.isInGroup,
            'ant-select-item-option-active': range.start + i === activeIndex && !row.disabled,
            'ant-select-item-option-selected': isSelected(row.value),
            'ant-select-item-option-disabled': row.disabled,
          }"
          :title="row.title"
          role="option"
          :aria-selected="isSelected(row.value)"
          :aria-disabled="row.disabled || undefined"
          @mousemove="emits('hover', range.start + i)"
          @click="emits('pick', row, $event)"
        >
          <div class="ant-select-item-option-content">
            <EntryContent :render="row.render" />
          </div>
          <span v-if="multiple" class="ant-select-item-option-state" aria-hidden="true">
            <GeneralIcon v-if="isSelected(row.value)" icon="check" class="ant-select-item-option-state-icon" />
          </span>
        </div>
      </template>
      <div v-if="isWindowed && widest" class="h-0 max-w-full" :style="{ width: `${widest.width}px` }" />
      <!-- Drawn only until it is measured -->
      <div v-if="isSizing" ref="sizerRef" class="absolute top-0 left-0 w-max invisible" aria-hidden="true">
        <div
          v-for="row of widestRows"
          :key="row.key"
          class="ant-select-item ant-select-item-option"
          :class="[row.attrs.class, { 'ant-select-item-option-grouped': row.isInGroup }]"
        >
          <div class="ant-select-item-option-content"><EntryContent :render="row.render" /></div>
        </div>
      </div>
    </div>
  </div>
</template>
