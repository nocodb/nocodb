<script setup lang="ts">
import { type ColumnType, isVirtualCol } from 'nocodb-sdk'

const props = withDefaults(
  defineProps<{
    row: Row
    fields: ColumnType[]
    fieldsToDisplay: ColumnType[]
    isLoading: boolean
    displayField: ColumnType
  }>(),
  {
    isLoading: true,
  },
)

provide(IsExpandedFormOpenInj, ref(true))

provide(RowHeightInj, ref(1 as const))

provide(IsUnderLookupInj, ref(true))

provide(IsLinkRecordDropdownInj, ref(true))

provide(IsFormInj, ref(false))

const row = useVModel(props, 'row')

const { fields, fieldsToDisplay, displayField } = toRefs(props)

const { getPossibleAttachmentSrc } = useAttachment()

const { isMounted } = useIsMounted()

interface Attachment {
  url: string
  title: string
  type: string
  mimetype: string
}

const attachmentField = computed(() => {
  return fields.value.filter((f) => isAttachment(f))?.[0]
})

const attachments: ComputedRef<Attachment[]> = computed(() => {
  if (!attachmentField.value?.title) return []
  try {
    if (attachmentField.value && row.value.row[attachmentField.value.title]) {
      return typeof row.value.row[attachmentField.value.title] === 'string'
        ? JSON.parse(row.value.row[attachmentField.value.title])
        : row.value.row[attachmentField.value.title]
    }
    return []
  } catch (e) {
    return []
  }
})

useProvideSmartsheetRowStore(row)
</script>

<template>
  <div
    class="nc-list-item-wrapper hover:bg-nc-bg-gray-extralight group px-[1px] border-y-1 border-nc-border-gray-medium border-t-transparent"
  >
    <NcCard
      tabindex="0"
      class="nc-list-item !outline-none transition-all relative group-hover:!bg-nc-bg-gray-extralight cursor-pointer !border-transparent"
      :body-style="{ padding: '6px 10px !important', borderRadius: 0 }"
      :hoverable="false"
    >
      <div class="flex items-center gap-3">
        <template v-if="attachmentField">
          <div v-if="isMounted && attachments && attachments.length">
            <NcSlideshow autoplay class="!w-11 !h-11 !max-h-11 !max-w-11">
              <template #customPaging> </template>
              <template v-for="(attachmentObj, index) in attachments">
                <LazyCellAttachmentPreviewImage
                  v-if="isImage(attachmentObj.title, attachmentObj.mimetype ?? attachmentObj.type)"
                  :key="`carousel-${attachmentObj.title}-${index}`"
                  class="!w-11 !h-11 !max-h-11 !max-w-11 object-cover !rounded-l-xl"
                  :srcs="getPossibleAttachmentSrc(attachmentObj, 'tiny')"
                />
              </template>
            </NcSlideshow>
          </div>
          <div
            v-else
            class="h-11 w-11 !min-h-11 !min-w-11 !max-h-11 !max-w-11 !flex flex-row items-center !rounded-l-xl justify-center"
          >
            <GeneralIcon class="w-full h-full !text-6xl !leading-10 !text-transparent rounded-lg" icon="fileImage" />
          </div>
        </template>

        <div class="flex-1 flex flex-col gap-1 justify-center overflow-hidden">
          <SmartsheetPlainCell
            :model-value="row.row[displayField.title]"
            :column="displayField"
            class="font-semibold text-nc-content-brand nc-display-value leading-[20px]"
          />

          <div v-if="fieldsToDisplay.length > 0" class="flex ml-[-0.25rem] sm:flex-row xs:flex-col xs:mt-2 gap-4 min-h-5">
            <div v-for="field in fieldsToDisplay" :key="field.id" class="sm:w-1/3 sm:max-w-1/3 sm:overflow-hidden">
              <div v-if="!isRowEmpty(row, field)" class="flex flex-col gap-[-1]">
                <NcTooltip class="z-10 flex" placement="bottomLeft" :arrow-point-at-center="false">
                  <template #title>
                    <LazySmartsheetHeaderVirtualCell
                      v-if="isVirtualCol(field)"
                      class="!text-sm nc-picker-record-cell-tooltip"
                      :column="field"
                      :hide-menu="true"
                      hide-icon-tooltip
                    />
                    <LazySmartsheetHeaderCell
                      v-else
                      class="!text-sm nc-picker-record-cell-tooltip"
                      :column="field"
                      :hide-menu="true"
                      hide-icon-tooltip
                    />
                  </template>
                  <div class="nc-picker-record-cell flex w-full max-w-full">
                    <LazySmartsheetVirtualCell
                      v-if="isVirtualCol(field)"
                      v-model="row.row[field.title]"
                      :row="row"
                      :column="field"
                    />
                    <LazySmartsheetCell
                      v-else
                      v-model="row.row[field.title]"
                      :column="field"
                      :edit-enabled="false"
                      :read-only="true"
                    />
                  </div>
                </NcTooltip>
              </div>
              <div v-else class="flex flex-row w-full max-w-72 h-5 pl-1 items-center justify-start">-</div>
            </div>
          </div>
        </div>
      </div>
    </NcCard>
  </div>
</template>

<style lang="scss" scoped>
:deep(.slick-list) {
  @apply rounded-lg;
}

.nc-picker-record-cell {
  :deep(.nc-cell),
  :deep(.nc-virtual-cell) {
    @apply !text-small !text-nc-content-gray-subtle2 !ml-1;

    .nc-cell-field,
    .nc-cell-field-link,
    input,
    textarea {
      @apply !text-small !p-0 !m-0;
    }

    &:not(.nc-display-value-cell) {
      @apply text-nc-content-gray-subtle2;
      font-weight: 400;

      .nc-cell-field,
      input,
      textarea {
        @apply text-nc-content-gray-subtle2;
        font-weight: 400;
      }
    }

    .nc-cell-field,
    a.nc-cell-field-link,
    input,
    textarea {
      @apply !p-0 m-0;
    }

    &.nc-cell-longtext {
      @apply leading-[18px];

      textarea {
        @apply pr-2;
      }

      .long-text-wrapper {
        @apply !min-h-4;

        .nc-rich-text-grid {
          @apply pl-0 -ml-1;
        }
      }
    }

    .ant-picker-input {
      @apply text-small leading-4;
      font-weight: 400;

      input {
        @apply text-small leading-4;
        font-weight: 400;
      }
    }

    .ant-select:not(.ant-select-customize-input) {
      .ant-select-selector {
        @apply !border-none !flex-nowrap !pe-4.5;
      }
      .ant-select-arrow,
      .ant-select-clear {
        @apply end-[3px];
      }
    }
  }
}
.nc-picker-record-cell-tooltip {
  @apply !bg-transparent hover:!bg-transparent;

  :deep(.nc-cell-icon) {
    @apply !ml-0;
  }
  :deep(.name) {
    @apply !text-small;
  }
  :deep(.nc-cell-name-wrapper) {
    max-width: 100% !important;
  }
}
</style>

<style lang="scss">
// Only the record cards, not every NcList row
:where(.nc-list-item-wrapper) .nc-list-item {
  @apply border-1 border-transparent rounded-md;

  &:focus-visible,
  &.nc-is-selected {
    @apply border-nc-border-brand;
    box-shadow: 0 0 0 1px rgba(var(--rgb-color-brand-500), 1);
  }
  &:hover {
    .nc-text-area-expand-btn {
      @apply !hidden;
    }
  }
  .long-text-wrapper {
    @apply select-none pointer-events-none;
    .nc-readonly-rich-text-wrapper {
      @apply !min-h-5 !max-h-5;
    }
    .nc-rich-text-embed {
      @apply -mt-0.5;
      .nc-textarea-rich-editor {
        @apply !overflow-hidden;
        .ProseMirror {
          @apply !overflow-hidden line-clamp-1 h-[18px] pt-[1.6px];
        }
      }
    }
  }
}
</style>
