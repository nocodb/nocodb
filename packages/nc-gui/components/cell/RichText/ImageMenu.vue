<script lang="ts" setup>
import type { Editor } from '@tiptap/vue-3'
import type { PopupPlacement } from '~/utils/popupPosition'

interface Props {
  editor: Editor
  tabIndex?: number
  tooltipPlacement?: PopupPlacement
}

defineProps<Props>()
</script>

<template>
  <NcSpanHidden />
</template>
