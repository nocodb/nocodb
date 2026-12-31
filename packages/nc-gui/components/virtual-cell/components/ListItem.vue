<script lang="ts" setup>
import { LINK_UTILIZATION_ROW_KEY, PermissionEntity, PermissionKey, isVirtualCol } from 'nocodb-sdk'

const props = withDefaults(
  defineProps<{
    row: any
    fields: any[]
    attachment: any
    displayValueColumn: any
    relatedTableDisplayValueProp: string
    displayValueTypeAndFormatProp: { type: string; format: string }
    isLoading: boolean
    isLinked: boolean
    isSelected?: boolean
    /** Grid interface: allow expanding this linked record (follows viz inline-edit toggle) */
    allowExpand?: boolean
  }>(),
  {
    isLoading: false,
    isSelected: false,
    allowExpand: true,
  },
)

const emits = defineEmits(['expand', 'linkOrUnlink', 'close'])

const { showExtraFields, relatedTableMeta, meta, isLinkedTableAccessible, relatedChipDisplay } = useLTARStoreOrThrow()!

provide(IsExpandedFormOpenInj, ref(true))

provide(RowHeightInj, ref(1 as const))

provide(IsUnderLookupInj, ref(true))

provide(IsLinkRecordDropdownInj, ref(true))

const isForm = inject(IsFormInj, ref(false))

const column = inject(ColumnInj)!

provide(IsFormInj, ref(false))

provide(MetaInj, relatedTableMeta)

const row = useVModel(props, 'row')

const { isLinked, isLoading, isSelected } = toRefs(props)

// leaf of the display value (a single-record link pv is followed to its leaf column)
const displayChip = computed(() => relatedChipDisplay(row.value))

const isPublic = inject(IsPublicInj, ref(false))

const readOnly = inject(ReadonlyInj, ref(false))

// Interface pages hide the expand icon (`isLinkedTableAccessible` is false
// there) — unless the column's "Click into record details" is configured, in
// which case expand opens the LINKED record's interface record-detail sheet
// instead of the classic expanded form.
const linkRecordExpand = inject(LinkRecordExpandInj, ref(null))

const interfaceExpandEnabled = computed(() => !!column?.value && !!linkRecordExpand.value?.isEnabled(column.value))

const showExpandButton = computed(
  () => (props.allowExpand && !isForm.value && !isPublic.value && isLinkedTableAccessible.value) || interfaceExpandEnabled.value,
)

function onExpandClick() {
  if (interfaceExpandEnabled.value) {
    // The record-detail sheet is an in-canvas layer; this list rides a
    // body-portaled dropdown and would cover it. Close before expanding —
    // same order the simple picker uses.
    emits('close')
    linkRecordExpand.value?.expand({ column: column.value, row: row.value, relatedTableMeta: relatedTableMeta.value })
    return
  }

  emits('expand', row.value)
}

const { getPossibleAttachmentSrc } = useAttachment()

const { isMounted } = useIsMounted()

interface Attachment {
  url: string
  title: string
  type: string
  mimetype: string
}

const attachments: ComputedRef<Attachment[]> = computed(() => {
  try {
    if (props.attachment && row.value[props.attachment.title]) {
      return typeof row.value[props.attachment.title] === 'string'
        ? JSON.parse(row.value[props.attachment.title])
        : row.value[props.attachment.title]
    }
    return []
  } catch (e) {
    return []
  }
})

const utilization = computed(() => props.row?.[LINK_UTILIZATION_ROW_KEY] ?? null)
</script>

<template>
  <div
    class="nc-list-item-wrapper group px-[1px] hover:bg-nc-bg-gray-extralight border-y-1 border-nc-border-gray-medium border-t-transparent"
  >
    <NcCard
      tabindex="0"
      class="nc-list-item !outline-none transition-all relative group-hover:!bg-nc-bg-gray-extralight cursor-auto !border-transparent"
      :class="{
        '!bg-nc-bg-default': isLoading,
        'hover:!bg-nc-bg-default': readOnly,
        'nc-is-selected': isSelected,
      }"
      :body-style="{ padding: '6px 10px !important', borderRadius: 0 }"
      :hoverable="false"
    >
      <div class="flex items-center gap-3">
        <template v-if="attachment">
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
          <div class="flex justify-start">
            <SmartsheetPlainCell
              v-if="displayChip.column"
              class="font-semibold text-nc-content-brand nc-display-value truncate leading-[20px]"
              :column="displayChip.column"
              :model-value="displayChip.value"
            />
          </div>

          <!-- Only show sub-fields if linked table is accessible -->
          <div
            v-if="(isLinkedTableAccessible && fields.length > 0 && showExtraFields) || utilization"
            class="flex ml-[-0.25rem] sm:flex-row xs:flex-col xs:mt-2 gap-4 min-h-5"
          >
            <!-- An interface element's "Preview utilization", attached by the server. -->
            <VirtualCellComponentsUtilizationPreview
              v-if="isEeUI && utilization"
              :value="utilization"
              class="flex-none ml-1 sm:max-w-1/3"
            />
            <template v-if="isLinkedTableAccessible && showExtraFields">
              <div v-for="field in fields" :key="field.id" class="sm:w-1/3 sm:max-w-1/3 sm:overflow-hidden">
                <div v-if="!isRowEmpty({ row }, field)" class="flex flex-col gap-[-1]">
                  <NcTooltip class="z-10 flex" placement="bottomLeft" :arrow-point-at-center="false">
                    <template #title>
                      <LazySmartsheetHeaderVirtualCell
                        v-if="isVirtualCol(field)"
                        class="!text-sm nc-link-record-cell-tooltip"
                        :column="field"
                        :hide-menu="true"
                        hide-icon-tooltip
                      />
                      <LazySmartsheetHeaderCell
                        v-else
                        class="!text-sm nc-link-record-cell-tooltip"
                        :column="field"
                        :hide-menu="true"
                        hide-icon-tooltip
                      />
                    </template>
                    <div class="nc-link-record-cell flex w-full max-w-full">
                      <LazySmartsheetVirtualCell
                        v-if="isVirtualCol(field)"
                        v-model="row[field.title]"
                        :row="row"
                        :column="field"
                        class="!h-auto"
                      />
                      <LazySmartsheetCell
                        v-else
                        v-model="row[field.title]"
                        :column="field"
                        :edit-enabled="false"
                        :read-only="true"
                        class="!h-auto"
                      />
                    </div>
                  </NcTooltip>
                </div>
                <div v-else class="flex flex-row w-full max-w-72 h-5 pl-1 items-center justify-start">-</div>
              </div>
            </template>
          </div>
        </div>
        <div v-if="showExpandButton" class="flex-none flex items-center w-7" @click.stop>
          <NcTooltip class="flex" hide-on-click>
            <template #title>{{ $t('title.expand') }}</template>

            <button
              v-e="['c:row-expand:open']"
              :tabindex="-1"
              class="z-10 flex items-center justify-center nc-expand-item group-hover:!visible !invisible !h-7 !w-7 transition-all hover:*:!w-4.5 hover:*:!h-4.5"
              @click="onExpandClick"
            >
              <GeneralIcon icon="maximize" class="flex-none w-4 h-4" />
            </button>
          </NcTooltip>
        </div>
        <template v-if="((!isPublic && !readOnly) || (isForm && !readOnly)) && !(meta?.synced && column?.readonly)">
          <PermissionsTooltip
            class="z-10 flex"
            :entity="PermissionEntity.FIELD"
            :entity-id="relatedTableMeta?.id"
            :permission="PermissionKey.RECORD_FIELD_EDIT"
            :default-tooltip="isLinked ? 'Unlink' : 'Link'"
          >
            <template #default="{ isAllowed }">
              <button
                tabindex="-1"
                class="nc-list-item-link-unlink-btn p-1.5 flex rounded-lg transition-all"
                :class="{
                  'bg-nc-bg-gray-medium text-nc-content-gray hover:bg-nc-bg-red-dark hover:text-nc-content-red-medium': isLinked,
                  'bg-nc-green-100 text-nc-content-green-dark hover:bg-nc-green-200': !isLinked,
                }"
                :disabled="!isAllowed"
                @click="$emit('linkOrUnlink')"
              >
                <div v-if="isLoading" class="flex">
                  <MdiLoading class="flex-none w-4 h-4 !text-nc-content-brand animate-spin" />
                </div>
                <GeneralIcon v-else :icon="isLinked ? 'minus' : 'plus'" class="flex-none w-4 h-4 !font-semibold" />
              </button>
            </template>
          </PermissionsTooltip>
        </template>
      </div>
    </NcCard>
  </div>
</template>

<style lang="scss" scoped>
:deep(.slick-list) {
  @apply rounded-lg;
}
.nc-list-item-link-unlink-btn {
  box-shadow: 0px 3px 1px -2px rgba(0, 0, 0, 0.06), 0px 5px 3px -2px rgba(0, 0, 0, 0.02);
}

.nc-link-record-cell {
  // The field-name tooltip covers the whole cell, so a cell's own tooltip would stack on it —
  // links stay clickable, they carry no tooltip of their own
  & > * {
    @apply pointer-events-none;
  }

  :deep(a) {
    @apply pointer-events-auto;
  }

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
.nc-link-record-cell-tooltip {
  @apply !bg-transparent hover:!bg-transparent !text-nc-content-inverted-primary;

  :deep(.nc-cell-icon),
  :deep(.name) {
    @apply !text-nc-content-inverted-primary;
  }

  :deep(.nc-cell-icon) {
    @apply !ml-0 !w-3.5 !h-3.5;
  }
  :deep(.name) {
    @apply !text-xs !font-normal;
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
    box-shadow: 0 0 0 1px var(--nc-border-brand);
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
