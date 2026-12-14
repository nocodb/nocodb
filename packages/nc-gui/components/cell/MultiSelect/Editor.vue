<script lang="ts" setup>
import type { Select as AntSelect } from 'ant-design-vue'
import { getMaxSelections } from 'nocodb-sdk'
import { getFilterSelectDropdownWidth } from '../SingleSelect/utils'
import { type LocalSelectOptionType, type SelectInputOptionType, getOptions, getSelectedTitles } from './utils'
import MdiCloseCircle from '~icons/mdi/close-circle'

interface Props {
  modelValue?: string | string[]
  rowIndex?: number
  disableOptionCreation?: boolean
  location?: 'cell' | 'filter'
  options?: LocalSelectOptionType[]
}

const { modelValue, disableOptionCreation, options: selectOptions, location } = defineProps<Props>()

const emit = defineEmits(['update:modelValue'])

const { isMobileMode } = useGlobal()

const column = inject(ColumnInj)!

const meta = inject(MetaInj)!

const readOnly = inject(ReadonlyInj)!

const isEditable = inject(EditModeInj, ref(false))

const activeCell = inject(ActiveCellInj, ref(false))

const isForm = inject(IsFormInj, ref(false))

const isInterfaceExistingRecord = inject(IsInterfaceExistingRecordInj, ref(false))

const { isDark, getColor } = useTheme()

// use both ActiveCellInj or EditModeInj to determine the active state
// since active will be false in case of form view
const active = computed(() => activeCell.value || isEditable.value || isForm.value)

const isPublic = inject(IsPublicInj, ref(false))

const isEditColumn = inject(EditColumnInj, ref(false))

const rowHeight = inject(RowHeightInj, ref(undefined))

const isSurveyForm = inject(IsSurveyFormInj, ref(false))

const aselect = ref<typeof AntSelect>()

const cellAriaLabel = useCellAriaLabel()

// antd Select puts aria-label on its wrapper, not the search input, so name the input directly.
watch(
  [aselect, cellAriaLabel],
  ([select, label]) => {
    const input = (select as { $el?: HTMLElement } | undefined)?.$el?.querySelector?.('input')
    if (!input) return
    if (label) input.setAttribute('aria-label', label)
    else input.removeAttribute('aria-label')
  },
  { flush: 'post' },
)

const isOpen = ref(false)
const canvasSelectCell = inject(CanvasSelectCellInj, null)

const isFocusing = ref(false)

const isKanban = inject(IsKanbanInj, ref(false))

const searchVal = ref<string | null>()

const { $api } = useNuxtApp()

const { isUIAllowed, isMetaReadOnly } = useRoles()

const { isPg, isMysql } = useBase()

// a variable to keep newly created options value
// temporary until it's add the option to column meta
const tempSelectedOptsState = reactive<SelectInputOptionType[]>([])

const isNewOptionCreateEnabled = computed(
  () =>
    !isPublic.value &&
    !disableOptionCreation &&
    isUIAllowed('fieldEdit') &&
    !isMetaReadOnly.value &&
    !isForm.value &&
    !column.value?.readonly,
)

const options = computed(() => {
  return selectOptions ?? getOptions(column.value, isEditColumn.value, isForm.value, isDark.value, getColor)
})

// Filter value inputs are narrow; matching their width cuts option titles to one prefix.
const dropdownMatchSelectWidth = computed<boolean | number>(() =>
  location === 'filter'
    ? getFilterSelectDropdownWidth(
        options.value.map((op) => op.title),
        24,
      )
    : true,
)

const optionsMap = computed(() => {
  return options.value.reduce((acc, op) => {
    if (op.title) {
      acc[ncIsString(op.title) ? op.title.trim() : `${op.title}`] = op
    }
    return acc
  }, {} as Record<string, (typeof options.value)[number]>)
})

const isOptionMissing = computed(() => {
  return searchVal.value ? !optionsMap.value[searchVal.value] : false
})

const hasEditRoles = computed(() => isUIAllowed('dataEdit'))

const editAllowed = computed(() => (hasEditRoles.value || isForm.value) && active.value)

// A filter value is not a cell, so the cap does not apply to it.
const maxSelections = computed(() => (location === 'filter' ? null : getMaxSelections(column.value)))

const vModel = computed({
  get: () => {
    let selected: SelectInputOptionType[] = []

    selected = getSelectedTitles(column.value, optionsMap.value, isMysql, modelValue).reduce((acc, el) => {
      const item = optionsMap.value[el?.trim()]

      if (item?.id || item?.title) {
        acc.push({
          ...item,
          value: item.value!,
          label: item.title || item.value || '',
        })
      }

      return acc
    }, [] as SelectInputOptionType[])

    if (tempSelectedOptsState.length) selected.push(...tempSelectedOptsState)

    return selected
  },
  set: (val) => {
    // Refuse a pick that grows the cell past the cap. Shrinking an over-limit cell stays allowed.
    if (maxSelections.value !== null && val.length > maxSelections.value && val.length > vModel.value.length) return

    if (isNewOptionCreateEnabled.value && isOptionMissing.value && val.length && val[val.length - 1] === searchVal.value) {
      return addIfMissingAndSave()
    }

    searchVal.value = ''
    emit('update:modelValue', val.length === 0 ? null : val.join(','))
  },
})

const vModelListLayout = computed(() => {
  return (vModel.value || []).map((item) => item.value)
})

const isAtMaxSelections = computed(() => maxSelections.value !== null && vModel.value.length >= maxSelections.value)

const selectedValues = computed(() => new Set(vModelListLayout.value))

// At the cap only the selected options stay clickable, so they can be removed.
function isOptionDisabledByLimit(op: { title?: string; value?: string }) {
  return isAtMaxSelections.value && !selectedValues.value.has(op.value ?? op.title)
}

// Titles selected when the dropdown opened. Taken once per opening, so options
// don't jump to the top while the user is still ticking them.
const selectedTitlesOnOpen = ref<string[]>([])

// Forms keep the option order their creator configured; filters have no row selection.
const pinSelectedOptions = computed(() => (!isForm.value || isInterfaceExistingRecord.value) && location !== 'filter')

// With hundreds of options the selected ones are otherwise scattered through the list.
const dropdownOptions = computed(() => {
  if (!pinSelectedOptions.value || !selectedTitlesOnOpen.value.length) return options.value

  const selected = selectedTitlesOnOpen.value
    .map((title) => optionsMap.value[title])
    .filter((op): op is (typeof options.value)[number] => !!op)
  const selectedSet = new Set(selected)

  return [...selected, ...options.value.filter((op) => !selectedSet.has(op))]
})

watch(isOpen, (n, _o) => {
  if (!n) searchVal.value = ''

  selectedTitlesOnOpen.value = n ? vModel.value.map((op) => `${op.title}`.trim()) : []

  if (editAllowed.value) {
    if (!n) {
      aselect.value?.$el?.querySelector('input')?.blur()
    } else {
      aselect.value?.$el?.querySelector('input')?.focus()
    }
  }
})

useSelectedCellKeydownListener(
  activeCell,
  (e) => {
    switch (e.key) {
      case 'Escape':
        if (canvasSelectCell) {
          canvasSelectCell.trigger()
          return
        }
        isOpen.value = false
        break
      case 'Enter':
        if (editAllowed.value && active.value && !isOpen.value) {
          isOpen.value = true
        }
        break
      // skip space bar key press since it's used for expand row
      case ' ':
        break
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowRight':
      case 'ArrowLeft':
      case 'Delete':
        // skip
        break
      default:
        if (!editAllowed.value) {
          e.preventDefault()
          break
        }
        // toggle only if char key pressed
        if (!(e.metaKey || e.ctrlKey || e.altKey) && e.key?.length === 1 && !isDrawerOrModalExist()) {
          e.stopPropagation()
          isOpen.value = true
        }
        break
    }
  },
  {
    immediate: true,
    isGridCell: true,
  },
)

// close dropdown list on escape
useSelectedCellKeydownListener(
  isOpen,
  (e) => {
    if (e.key === 'Escape') isOpen.value = false
  },
  {
    isGridCell: false,
  },
)

const activeOptCreateInProgress = ref(0)

async function addIfMissingAndSave() {
  if (!searchVal.value || isPublic.value) return false

  try {
    const newOptPayload: SelectInputOptionType = {
      label: searchVal.value,
      title: searchVal.value,
      value: searchVal.value,
      color: enumColor.light[(options.value.length + 1) % enumColor.light.length],
    }
    tempSelectedOptsState.push(newOptPayload)
    searchVal.value = ''
    activeOptCreateInProgress.value++
    if (newOptPayload.value && !optionsMap.value[newOptPayload.value]) {
      const newOptions = [...options.value]
      newOptions.push(newOptPayload)
      column.value.colOptions = { options: newOptions.map(({ value: _, ...rest }) => rest) }

      const updatedColMeta = { ...column.value }

      // todo: refactor and avoid repetition
      if (updatedColMeta.cdf) {
        // Postgres returns default value wrapped with single quotes & casted with type so we have to get value between single quotes to keep it unified for all databases
        if (isPg(column.value.source_id)) {
          updatedColMeta.cdf = updatedColMeta.cdf.substring(
            updatedColMeta.cdf.indexOf(`'`) + 1,
            updatedColMeta.cdf.lastIndexOf(`'`),
          )
        }

        // Mysql escapes single quotes with backslash so we keep quotes but others have to unescaped
        if (!isMysql(column.value.source_id) && !isPg(column.value.source_id)) {
          updatedColMeta.cdf = updatedColMeta.cdf.replace(/''/g, "'")
        }
      }

      const data = await $api.internal.postOperation(
        meta.value!.fk_workspace_id!,
        meta.value!.base_id!,
        {
          operation: 'columnUpdate',
          columnId: (column.value as { fk_column_id?: string })?.fk_column_id || (column.value?.id as string),
        },
        updatedColMeta,
      )

      column.value.colOptions = data.columns.find((c) => c.id === column.value.id).colOptions

      activeOptCreateInProgress.value--
      if (!activeOptCreateInProgress.value) {
        tempSelectedOptsState.splice(0, tempSelectedOptsState.length)
        vModel.value = [...vModel.value.map((op) => op.title), newOptPayload.title!]
      }
    } else {
      activeOptCreateInProgress.value--
    }
  } catch (e: any) {
    console.log(e)
    activeOptCreateInProgress.value--
    message.error(await extractSdkResponseErrorMsg(e))
  }
}

const search = () => {
  searchVal.value = aselect.value?.$el?.querySelector('.ant-select-selection-search-input')?.value
}

const onTagClick = (e: Event, onClose: Function) => {
  // check clicked element is remove icon
  if (
    (e.target as HTMLElement)?.classList.contains('ant-tag-close-icon') ||
    (e.target as HTMLElement)?.closest('.ant-tag-close-icon')
  ) {
    e.stopPropagation()
    onClose()
  }
}

const toggleMenu = () => {
  if (isFocusing.value) return

  isOpen.value = editAllowed.value && !isOpen.value
}

const handleClose = (e: MouseEvent) => {
  // close dropdown if clicked outside of dropdown
  if (
    isOpen.value &&
    aselect.value &&
    !aselect.value.$el.contains(e.target) &&
    !document.querySelector('.nc-dropdown-multi-select-cell.active')?.contains(e.target as Node)
  ) {
    // loose focus when clicked outside
    isEditable.value = false
    isOpen.value = false
  }
}

useEventListener(document, 'click', handleClose, true)

const onKeyDown = (e: KeyboardEvent) => {
  // Tab
  if (e.key === 'Tab') {
    isOpen.value = false
    return
  } else if (e.key === 'Escape' && isForm.value) {
    isOpen.value = false
    return
  }

  e.stopPropagation()
}

const onFocus = () => {
  isFocusing.value = true

  setTimeout(() => {
    isFocusing.value = false
  }, 250)

  if (isSurveyForm.value && vModel.value?.length) return

  isOpen.value = true
}

watch(
  () => active.value,
  (newValue) => {
    if (newValue) return

    searchVal.value = ''
    isOpen.value = false
  },
)

const canvasCellEventData = inject(CanvasCellEventDataInj, reactive<CanvasCellEventDataInjType>({}))
const isUnderLookup = inject(IsUnderLookupInj, ref(false))
const isCanvasInjected = inject(IsCanvasInjectionInj, false)
const isExpandedForm = inject(IsExpandedFormOpenInj, ref(false))

const showAllSelected = computed(() => isExpandedForm.value || isInterfaceExistingRecord.value)
const isGrid = inject(IsGridInj, ref(false))
onMounted(() => {
  if (!isUnderLookup.value && isCanvasInjected && !isExpandedForm.value && isGrid.value && !isEditColumn.value) {
    forcedNextTick(() => {
      const key = canvasCellEventData.keyboardKey
      if (key && isSinglePrintableKey(key)) {
        searchVal.value = key
      }

      onFocus()
    })
  }
})
</script>

<template>
  <div
    class="nc-cell-field nc-multi-select h-full w-full flex items-center"
    :class="{ 'read-only': readOnly, 'max-w-full': isForm, 'nc-multi-select-wrap': showAllSelected }"
    @click="toggleMenu"
  >
    <div v-if="!isEditColumn && isForm && parseProp(column.meta)?.isList" class="w-full max-w-full">
      <CellMultiSelectLayoutList
        :options="options"
        :selected-options="vModelListLayout"
        :max-selections="maxSelections"
        :disabled="readOnly || !editAllowed"
        :location="location"
        :row-index="rowIndex"
        @update:selected-options="vModel = $event"
      />
    </div>

    <a-select
      v-else
      ref="aselect"
      v-model:value="vModel"
      mode="multiple"
      class="w-full overflow-hidden"
      :bordered="false"
      clear-icon
      :show-search="!isMobileMode"
      :show-arrow="editAllowed && !readOnly && !searchVal"
      :open="isOpen && editAllowed"
      :disabled="readOnly || !editAllowed"
      :class="{ 'caret-transparent': !hasEditRoles }"
      :dropdown-class-name="`nc-dropdown-multi-select-cell ${location === 'filter' ? '' : '!min-w-156px'} ${
        isOpen ? 'active' : ''
      }`"
      :dropdown-match-select-width="dropdownMatchSelectWidth"
      :search-value="searchVal ?? ''"
      @search="search"
      @keydown="onKeyDown"
      @focus="onFocus"
      @blur="isOpen = false"
    >
      <template #suffixIcon>
        <GeneralIcon icon="arrowDown" class="text-gray-700 nc-select-expand-btn" />
      </template>
      <a-select-option
        v-for="op of dropdownOptions"
        :key="op.id || op.title"
        :value="op.title"
        class="gap-2"
        :disabled="isOptionDisabledByLimit(op)"
        :data-testid="`select-option-${column.title}-${location === 'filter' ? 'filter' : rowIndex}`"
        :class="`nc-select-option-${column.title}-${op.title}`"
        @click.stop
      >
        <a-tag class="rounded-tag max-w-full" :color="op.bgColor">
          <span
            :style="{
              color: op.textColor,
            }"
            :class="{ 'text-sm': isKanban, 'text-small': !isKanban }"
          >
            <NcTooltip class="truncate max-w-full" show-on-truncate-only>
              <template #title>
                {{ op.title }}
              </template>
              <span
                class="text-ellipsis overflow-hidden"
                :style="{
                  wordBreak: 'keep-all',
                  whiteSpace: 'nowrap',
                  display: 'inline',
                }"
              >
                {{ op.title }}
              </span>
            </NcTooltip>
          </span>
        </a-tag>
      </a-select-option>

      <a-select-option
        v-if="!isMetaReadOnly && searchVal && isOptionMissing && isNewOptionCreateEnabled && !isAtMaxSelections"
        :key="searchVal"
        :value="searchVal"
      >
        <div class="flex gap-2 text-nc-content-gray-muted dark:text-nc-content-gray-subtle2 items-center h-full">
          <component :is="iconMap.plusThick" class="min-w-4" />
          <div class="text-xs whitespace-normal">
            {{ $t('msg.selectOption.createNewOptionNamed') }} <strong>{{ searchVal }}</strong>
          </div>
        </div>
      </a-select-option>

      <template v-if="maxSelections !== null" #dropdownRender="{ menuNode: menu }">
        <component :is="menu" />
        <div
          class="nc-max-selections-hint flex items-center gap-1.5 px-3 py-2 border-t-1 border-nc-border-gray-medium text-xs text-nc-content-gray-muted"
          data-testid="nc-max-selections-hint"
        >
          <GeneralIcon icon="info" class="flex-none h-4 w-4" />
          {{ $t('labels.maxSelectionsHint', { count: maxSelections }, maxSelections) }}
        </div>
      </template>

      <template #tagRender="{ value: val, onClose }">
        <a-tag
          v-if="options.find((el) => el.title === val)"
          class="rounded-tag nc-selected-option"
          :class="{
            '!my-0': !rowHeight || rowHeight === 1,
          }"
          :style="{ display: 'flex', alignItems: 'center' }"
          :color="options.find((el) => el.title === val)?.bgColor"
          :closable="editAllowed && (vModel.length > 1 || !column?.rqd)"
          :close-icon="
            h(MdiCloseCircle, { class: ['ms-close-icon'], style: { color: options.find((el) => el.title === val)?.textColor } })
          "
          @click="onTagClick($event, onClose)"
          @close="onClose"
        >
          <span
            :style="{
              color: options.find((el) => el.title === val)?.textColor,
            }"
            :class="{ 'text-sm': isKanban, 'text-small': !isKanban }"
          >
            {{ val }}
          </span>
        </a-tag>
      </template>
    </a-select>
  </div>
</template>

<style scoped lang="scss">
.ms-close-icon {
  color: rgb(var(--rgb-base));
  opacity: 0.3;
  cursor: pointer;
  display: flex;
  font-size: 12px;
  font-style: normal;
  height: 12px;
  line-height: 1;
  text-align: center;
  text-transform: none;
  transition: color 0.3s ease, opacity 0.15s ease;
  width: 12px;
  z-index: 1;
  margin-right: -6px;
  margin-left: 3px;
}

.ms-close-icon:before {
  display: block;
}

.ms-close-icon:hover {
  opacity: 0.55;
}

.read-only {
  .ms-close-icon {
    display: none;
  }
}

.rounded-tag {
  @apply py-[0.5px] px-2 rounded-[12px];
}

:deep(.ant-tag) {
  /* keep in sync with .rounded-tag above */
  @apply py-[0.5px] px-2 rounded-[12px] my-[1px];
}

:deep(.ant-select-selection-overflow-item) {
  @apply "flex overflow-hidden";
}

:deep(.ant-select-selection-overflow) {
  @apply flex-nowrap overflow-hidden max-w-[fit-content];
}

.nc-multi-select:not(.read-only) {
  :deep(.ant-select-selector),
  :deep(.ant-select-selector input) {
    @apply "!cursor-pointer";
  }
}

:deep(.ant-select-selector) {
  @apply !pl-0 flex-nowrap;
}

:deep(.ant-select-selection-search-input) {
  @apply !text-small;
}

// The expanded form has room to grow, so show every selected option instead of one clipped row.
.nc-multi-select-wrap {
  :deep(.ant-select-selector),
  :deep(.ant-select-selection-overflow) {
    @apply flex-wrap max-w-full;
  }

  :deep(.ant-select-selection-overflow) {
    @apply gap-y-1 py-1 overflow-visible;
  }

  // Scroll the selector, not the tag list, so the bar sits at the field's edge after the chevron.
  // Same always-visible bar as `nc-scrollbar-visible` (a class can't reach this Ant node).
  :deep(.ant-select-selector) {
    @apply max-h-[252px] overflow-y-auto;
    scrollbar-gutter: stable;

    &::-webkit-scrollbar {
      @apply w-[6px];
    }

    &::-webkit-scrollbar-track {
      @apply bg-transparent;
    }

    &::-webkit-scrollbar-thumb {
      @apply rounded-full;
      background-color: rgba(156, 163, 175, 0.7);
    }

    &::-webkit-scrollbar-thumb:hover {
      background-color: rgba(107, 114, 128, 0.9);
    }
  }
}
</style>

<style lang="scss">
.ant-select-item-option-content,
.ant-select-item-option-state {
  @apply !flex !items-center;
}

// Options blocked by the selection cap
.nc-dropdown-multi-select-cell .ant-select-item-option-disabled {
  @apply cursor-not-allowed;

  .ant-tag {
    @apply opacity-45 grayscale;
  }
}
</style>
