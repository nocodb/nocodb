<script lang="ts" setup>
import { NcMarkdownParser } from '~/helpers/tiptap'

interface Props {
  value?: string | number | null
  rich?: boolean
  interfaceSmartPreview?: boolean
}

const props = defineProps<Props>()

const emit = defineEmits(['textClick'])

const { showNull, user } = useGlobal()

const { basesUser } = storeToRefs(useBases())

const meta = inject(MetaInj, ref())

const { rowHeight, isExpandedFormOpen, isForm, height, localRowHeight, isPageDesignerPreviewPanel, isFullHeight, clampedLines } =
  useLongTextLayout()

const baseUsers = computed(() => (meta.value?.base_id ? basesUser.value.get(meta.value.base_id) || [] : []))

// The field editor's default value shows every block, not a grid row's worth
const isEditColumn = inject(EditColumnInj, ref(false))

const richTextContent = computedAsync(async () => {
  if (props.rich && props.value) {
    return Promise.resolve(
      NcMarkdownParser.parse(
        unref(props.value),
        {
          enableMention: true,
          users: unref(baseUsers.value),
          currentUser: unref(user.value),
          ...(isExpandedFormOpen.value || isPageDesignerPreviewPanel.value || props.interfaceSmartPreview || isEditColumn.value
            ? { maxBlockTokens: undefined }
            : { maxBlockTokens: rowHeight.value }),
        },
        true,
      ),
    )
  }
  return Promise.resolve('')
})
</script>

<template>
  <div
    v-if="rich"
    class="w-full cursor-pointer nc-readonly-rich-text-wrapper"
    :class="[
      isExpandedFormOpen ? 'nc-scrollbar-thin' : 'overflow-hidden',
      {
        'nc-readonly-rich-text-grid ': !isExpandedFormOpen && !isForm,
        'nc-readonly-rich-text-sort-height':
          localRowHeight === 1 && !isExpandedFormOpen && !isForm && !isPageDesignerPreviewPanel,
      },
    ]"
    :style="{
      maxHeight: isFullHeight
        ? undefined
        : isExpandedFormOpen
        ? `${height}px`
        : `${16.6 * rowHeightTruncateLines(localRowHeight)}px`,
      minHeight: isFullHeight
        ? undefined
        : isExpandedFormOpen
        ? `${height}px`
        : `${16.5 * rowHeightTruncateLines(localRowHeight)}px`,
    }"
  >
    <div
      v-dompurify-html="richTextContent"
      class="nc-cell-field nc-rich-text-content nc-rich-text-content-grid"
      :class="
        interfaceSmartPreview
          ? 'py-1'
          : !isExpandedFormOpen && !isPageDesignerPreviewPanel
          ? `line-clamp-${rowHeightTruncateLines(localRowHeight, true)}`
          : 'py-2'
      "
      @click="handleDompurifyLinkClick"
    ></div>
  </div>

  <span v-else-if="value === null && showNull" class="nc-null uppercase">{{ $t('general.null') }}</span>

  <CellClampedText
    v-else-if="rowHeight"
    :value="value"
    :lines="clampedLines"
    class="nc-text-area-clamped-text"
    :style="{
      'word-break': 'break-word',
      'max-height': `${25 * rowHeightTruncateLines(localRowHeight)}px`,
      'my-auto': rowHeightTruncateLines(localRowHeight) === 1,
    }"
    @click="emit('textClick')"
  />

  <span v-else>{{ value }}</span>
</template>

<style lang="scss" scoped>
.nc-readonly-rich-text-wrapper {
  &.nc-readonly-rich-text-grid {
    :deep(.ProseMirror) {
      @apply !pt-0;
    }
  }
}
</style>
