<script setup lang="ts">
interface Props {
  modelValue?: number | null | undefined
}

const { modelValue } = defineProps<Props>()

const emits = defineEmits(['update:modelValue'])

const { isDark, getColor } = useTheme()

const column = inject(ColumnInj)!

const readOnly = inject(ReadonlyInj, ref(false))

const rowHeight = inject(RowHeightInj, ref(undefined))

const isExpandedFormOpen = inject(IsExpandedFormOpenInj, ref(false))!

const ratingMeta = computed(() => {
  const icon = extractRatingIcon(column?.value?.meta)
  const result = {
    color: '#fcb401',
    max: 5,
    ...parseProp(column.value?.meta),
    icon,
  }

  if (isDark.value) {
    result.color = getOppositeColorOfBackground(getColor('var(--nc-bg-default)'), result.color, ['#4a5268', '#d5dce8'])
  }

  return result
})

const vModel = computed({
  get: () => Number(modelValue),
  set: (val) => emits('update:modelValue', val),
})

useSelectedCellKeydownListener(
  inject(ActiveCellInj, ref(false)),
  (e: KeyboardEvent) => {
    if (/^\d$/.test(e.key)) {
      e.stopPropagation()
      vModel.value = +e.key === +vModel.value ? 0 : +e.key
    }
  },
  {
    immediate: true,
    isGridCell: true,
  },
)

const onKeyPress = (e: KeyboardEvent) => {
  if (/^\d$/.test(e.key)) {
    e.stopPropagation()
    vModel.value = +e.key === +vModel.value ? 0 : +e.key
  }
}

const { t } = useI18n()

const rateDomRef = ref()

// Remove tabindex from rate inputs set by antd, and name each star: antd renders one
// shared character for every star, so it can't be labelled through the slot.
watch(
  [rateDomRef, () => ratingMeta.value.max],
  () => {
    if (!rateDomRef.value) return

    const rateInputs = rateDomRef.value.$el.querySelectorAll('div[role="radio"]')
    if (!rateInputs) return

    for (let i = 0; i < rateInputs.length; i++) {
      rateInputs[i].setAttribute('tabindex', '-1')
      rateInputs[i].setAttribute('aria-label', t('labels.ratingOfMax', { value: i + 1, max: rateInputs.length }))
    }
  },
  { flush: 'post' },
)
</script>

<template>
  <NcRate
    ref="rateDomRef"
    :key="ratingMeta.icon.full"
    v-model:value="vModel"
    :disabled="readOnly"
    :count="ratingMeta.max"
    :class="readOnly ? 'pointer-events-none' : ''"
    :style="{
      'color': ratingMeta.color,
      'padding': isExpandedFormOpen ? '0px 8px' : '0px 2px',
      'display': '-webkit-box',
      'max-width': '100%',
      '-webkit-line-clamp': rowHeight === 6 ? 5 : rowHeightTruncateLines(rowHeight, true),
      '-webkit-box-orient': 'vertical',
      'overflow': 'hidden',
      'line-height': '16px',
    }"
    @keydown="onKeyPress"
  >
    <template #character>
      <MdiStar v-if="ratingMeta.icon.full === 'mdi-star'" class="text-[14px]" />
      <MdiHeart v-if="ratingMeta.icon.full === 'mdi-heart'" class="text-[14px]" />
      <MdiMoonFull v-if="ratingMeta.icon.full === 'mdi-moon-full'" class="text-[14px]" />
      <MdiThumbUp v-if="ratingMeta.icon.full === 'mdi-thumb-up'" class="text-[14px]" />
      <MdiFlag v-if="ratingMeta.icon.full === 'mdi-flag'" class="text-[14px]" />
    </template>
  </NcRate>
</template>

<style scoped lang="scss">
:deep(li:not(:last-child)) {
  @apply mr-[1.5px];
}
</style>

<style lang="scss">
.nc-canvas-table-editable-cell-wrapper .nc-cell-rating {
  @apply flex items-center;
}
</style>
