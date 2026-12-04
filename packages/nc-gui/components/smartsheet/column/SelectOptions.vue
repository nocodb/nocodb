<script setup lang="ts">
import { v4 as uuidv4 } from 'uuid'
import Draggable from 'vuedraggable'
import { type SelectOptionsType, UITypes } from 'nocodb-sdk'

interface Option {
  color: string
  title: string
  description?: string | null
  id?: string
  fk_colum_id?: string
  order?: number
  status?: 'remove' | 'new'
  index?: number
}

const props = defineProps<{
  value: any
  fromTableExplorer?: boolean
  isKanbanStack?: boolean
  optionId?: string
  isNewStack?: boolean
  // Options of a formula's Single select display format: no column validations, default value or AI suggest
  isDisplayFormat?: boolean
}>()

const emit = defineEmits(['update:value', 'saveChanges'])

const SELECT_OPTION_DESCRIPTION_MAX_LENGTH = 255

const vModel = useVModel(props, 'value', emit)

const { isKanbanStack, optionId, isNewStack, isDisplayFormat } = toRefs(props)

const { $e } = useNuxtApp()

const { isDark, getColor } = useTheme()

const {
  setAdditionalValidations,
  validateInfos: columnValidateInfos,
  column,
  isSyncedField: isColumnSynced,
} = useColumnCreateStoreOrThrow()

const isSyncedField = computed(() => !isDisplayFormat.value && isColumnSynced.value)

const { isMetaReadOnly } = useRoles()

// Titles map to the data source; color and order are NocoDB metadata and stay editable.
const isTitleLocked = computed(
  () => isSyncedField.value || (!isDisplayFormat.value && isMetaReadOnly.value && !!column.value?.id),
)

const validateInfos = computed(() => (isDisplayFormat.value ? {} : columnValidateInfos))

// const { base } = storeToRefs(useBase())

const { isAiFeaturesEnabled, aiIntegrationAvailable, predictSelectOptions } = useNocoAi()

const { isAiModeFieldModal } = usePredictFields()

// Interface pages get the redesigned colour panel (NcColorPanel); the classic
// data app keeps the legacy picker.
const isInterfaceContext = useIsInterfaceUi()

const meta = inject(MetaInj, ref())

const optionsWrapperDomRef = ref<HTMLElement>()

const options = ref<Option[]>([])

const isAddingOption = ref(false)

const OPTIONS_PAGE_SIZE = 20
const loadedCount = ref(OPTIONS_PAGE_SIZE)

const renderedOptions = ref<Option[]>([])
const savedDefaultOption = ref<Option[]>([])

const colorMenus = ref<any>({})

// Rows whose description box was opened; an empty one closes once another option takes focus
const openDescriptions = ref(new Set<Option>())

const focusedDescription = ref<Option | null>(null)

const colors = ref(enumColor.light)

const defaultOption = ref<Option[]>([])

const isColorCodeEnabled = computed({
  get: () => {
    const metaObj = parseProp(vModel.value.meta)
    return metaObj.isColorCodeEnabled !== false
  },
  set: (val: boolean) => {
    const metaObj = parseProp(vModel.value.meta)
    vModel.value.meta = { ...metaObj, isColorCodeEnabled: val }
  },
})

const isAlphabetized = computed({
  get: () => {
    // a display format has no cell picker, so option order only drives the fallback
    // dropdown: the toggle is hidden there, and stale saved state must not lock dragging
    if (isDisplayFormat.value) return false

    const metaObj = parseProp(vModel.value.meta)
    return metaObj.isAlphabetized === true
  },
  set: (val: boolean) => {
    const metaObj = parseProp(vModel.value.meta)
    vModel.value.meta = { ...metaObj, isAlphabetized: val }
  },
})

const isKanban = inject(IsKanbanInj, ref(false))

const canDescribeOptions = computed(() => !isDisplayFormat.value && !isKanbanStack.value)

const { t } = useI18n()

const isLoadingPredictOptions = ref<boolean>(false)

const validators = {
  colOptions: [
    {
      type: 'object',
      fields: {
        options: {
          validator: (_: any, _opt: any) => {
            return new Promise<void>((resolve, reject) => {
              for (const opt of options.value) {
                if ((opt as any).status === 'remove' || (opt as any).status === 'new') continue

                if (!opt.title.length) {
                  return reject(new Error(t('msg.selectOption.cantBeNull')))
                }
                if (vModel.value.uidt === UITypes.MultiSelect && opt.title.includes(',')) {
                  return reject(new Error(t('msg.selectOption.multiSelectCantHaveCommas')))
                }
                if (
                  options.value.filter((el) => el.title?.trim() === opt.title?.trim() && (el as any).status !== 'remove').length >
                  1
                ) {
                  return reject(new Error(t('msg.selectOption.cantHaveDuplicates')))
                }
              }
              resolve()
            })
          },
        },
      },
    },
  ],
}

// we use a correct syntax from async-validator but causes a type mismatch on antdv so we cast any
if (!isDisplayFormat.value) {
  setAdditionalValidations({
    ...validators,
  } as any)
}

// Display-format options skip the form validators; flag duplicates inline instead
const displayFormatError = computed(() => {
  if (!isDisplayFormat.value) return ''

  const titles = options.value.filter((op) => op.status !== 'remove' && op.title?.trim()).map((op) => op.title.trim())

  return new Set(titles).size !== titles.length ? t('msg.selectOption.cantHaveDuplicates') : ''
})

const kanbanStackOption = computed(() => {
  if (isNewStack.value) {
    return renderedOptions.value[renderedOptions.value.length - 1]
  } else if (optionId.value) {
    return renderedOptions.value.find((o) => o.id === optionId.value)
  }
  return null
})

const getNextColor = () => {
  let tempColor = colors.value[0]
  if (options.value.length && options.value[options.value.length - 1].color) {
    const lastColor = colors.value.indexOf(options.value[options.value.length - 1].color)
    tempColor = colors.value[(lastColor + 1) % colors.value.length]
  }
  return tempColor
}

const updateOptionsWrapperScrollHeight = (increment = 0) => {
  if (!optionsWrapperDomRef.value) return

  optionsWrapperDomRef.value.scrollTop = optionsWrapperDomRef.value.scrollHeight + increment
}

const addNewOption = () => {
  isAddingOption.value = true

  const tempOption = {
    title: '',
    color: getNextColor(),
    index: options.value.length,
    ...(isKanbanStack.value ? { status: 'new' } : {}),
  }
  options.value.push(tempOption as Option)

  if (isKanbanStack.value) {
    renderedOptions.value = options.value
  } else {
    loadedCount.value = options.value.length
    renderedOptions.value = [...options.value]
  }

  updateOptionsWrapperScrollHeight()

  nextTick(() => {
    // Last child doesnt work for query selector
    setTimeout(() => {
      const doms = document.querySelectorAll(`.nc-col-option-select-option .nc-select-col-option-select-option`)
      const dom = doms[doms.length - 1] as HTMLInputElement

      if (dom) {
        dom.focus()
      }
    }, 150)

    updateOptionsWrapperScrollHeight()

    isAddingOption.value = false
  })
}

const syncOptions = (saveChanges = false, submit = false, payload?: Option) => {
  // set initial colOptions if not set
  vModel.value.colOptions = vModel.value.colOptions || {}
  vModel.value.colOptions.options = options.value
    .filter((op) => op.status !== 'remove')
    .sort((a, b) => {
      // On submit (e.g. saving a kanban stack) respect the Alphabetize toggle so the
      // persisted option order is alphabetical rather than the current rendered order.
      if (submit && isAlphabetized.value) {
        return (a.title ?? '').localeCompare(b.title ?? '')
      }

      const renderA = renderedOptions.value.findIndex((el) => a.index !== undefined && el.index === a.index)
      const renderB = renderedOptions.value.findIndex((el) => a.index !== undefined && el.index === b.index)
      if (renderA === -1 || renderB === -1) return 0
      return renderA - renderB
    })
    .map((op) => {
      const { status: _s, ...rest } = op
      // Display-format options live in column meta, so they carry no server id. Mint one
      // and keep it on the source option: the fallback is stored by id, so it survives a
      // rename, a reorder and an edit to any other option.
      if (isDisplayFormat.value) {
        if (!op.id) op.id = uuidv4()
        return { id: op.id, title: rest.title, color: rest.color }
      }
      return rest
    })

  if (saveChanges) {
    emit('saveChanges', submit, true, payload)
  }
}

const removeRenderedOption = (index: number) => {
  const renderedOption = renderedOptions.value[index]

  if (renderedOption.index === undefined || isNaN(renderedOption.index)) return

  const option = options.value[renderedOption.index]

  renderedOption.status = 'remove'
  option.status = 'remove'

  syncOptions()

  const optionId = renderedOptions.value[index]?.id

  const removedDefaultOption = defaultOption.value.find((o) => o.id === optionId)

  if (removedDefaultOption) {
    if (vModel.value.uidt === UITypes.SingleSelect) {
      savedDefaultOption.value = [removedDefaultOption]
      defaultOption.value = []
      vModel.value.cdf = null
    } else {
      savedDefaultOption.value = [...savedDefaultOption.value, removedDefaultOption]
      defaultOption.value = defaultOption.value.filter((o) => o.id !== optionId)
      vModel.value.cdf = defaultOption.value.map((o) => o.title).join(',')
    }
  }
}

/** Enter saves the stack, Escape cancels the edit - single handler so a-input's onKeydown prop stays a function. */
function onKanbanStackInputKeydown(e: KeyboardEvent) {
  if (e.key !== 'Enter' && e.key !== 'Escape') return

  e.preventDefault()
  e.stopPropagation()

  if (e.key === 'Enter') {
    syncOptions(true, true, kanbanStackOption.value ?? undefined)
  } else {
    emit('saveChanges', true, false)
  }
}

const optionChanged = (changedElement: Option, saveChanges = false) => {
  const changedDefaultOptionIndex = defaultOption.value.findIndex((o) => {
    if (o.id !== undefined && changedElement.id !== undefined) {
      return o.id === changedElement.id
    } else {
      return o.index === changedElement.index
    }
  })

  if (changedDefaultOptionIndex !== -1) {
    if (vModel.value.uidt === UITypes.SingleSelect) {
      defaultOption.value[changedDefaultOptionIndex].title = changedElement.title
      vModel.value.cdf = changedElement.title
    } else {
      defaultOption.value[changedDefaultOptionIndex].title = changedElement.title
      vModel.value.cdf = defaultOption.value.map((o) => o.title).join(',')
    }
  }
  syncOptions(saveChanges)
}

function isDescriptionShown(option: Option) {
  return !!option.description || openDescriptions.value.has(option)
}

function collapseOtherEmptyDescriptions(option: Option) {
  for (const open of openDescriptions.value) {
    if (open !== option && !open.description) openDescriptions.value.delete(open)
  }
}

function openDescription(option: Option, index: number) {
  collapseOtherEmptyDescriptions(option)
  openDescriptions.value.add(option)

  nextTick(() => {
    const textarea = document.querySelector<HTMLTextAreaElement>(`[data-testid="select-column-option-description-${index}"]`)
    textarea?.focus()
  })
}

function onDescriptionBlur(option: Option) {
  focusedDescription.value = null

  const text = option.description?.trim() || null
  if ((option.description ?? null) !== text) {
    option.description = text
    optionChanged(option)
  }
}

const undoRemoveRenderedOption = (index: number) => {
  const renderedOption = renderedOptions.value[index]

  if (renderedOption.index === undefined || isNaN(renderedOption.index)) return

  const option = options.value[renderedOption.index]

  renderedOption.status = undefined
  option.status = undefined

  syncOptions()

  const optionId = renderedOptions.value[index]?.id

  const addedDefaultOption = savedDefaultOption.value.find((o) => o.id === optionId)

  if (addedDefaultOption) {
    if (vModel.value.uidt === UITypes.SingleSelect) {
      defaultOption.value = [addedDefaultOption]
      vModel.value.cdf = addedDefaultOption.title
      savedDefaultOption.value = []
    } else {
      defaultOption.value = [...defaultOption.value, addedDefaultOption]
      vModel.value.cdf = defaultOption.value.map((o) => o.title).join(',')
      savedDefaultOption.value = savedDefaultOption.value.filter((o) => o.id !== optionId)
    }
  }
}

const refreshRenderedOptions = () => {
  if (isKanbanStack.value) {
    renderedOptions.value = options.value
  } else {
    renderedOptions.value = options.value.slice(0, loadedCount.value)
  }
}

const loadMoreOptions = () => {
  if (isAddingOption.value || loadedCount.value >= options.value.length) return

  loadedCount.value = Math.min(loadedCount.value + OPTIONS_PAGE_SIZE, options.value.length)
  refreshRenderedOptions()
}

useInfiniteScroll(optionsWrapperDomRef, loadMoreOptions, { distance: 50, interval: 300 })

const onDragReorder = () => {
  if (loadedCount.value >= options.value.length) {
    options.value = [...renderedOptions.value]
  } else {
    const renderedSet = new Set(renderedOptions.value)
    const unrendered = options.value.filter((opt) => !renderedSet.has(opt))
    options.value = [...renderedOptions.value, ...unrendered]
  }

  options.value.forEach((opt, i) => {
    opt.index = i
  })
  syncOptions()
}

// Removes the Select Option from cdf if the option is removed
watch(vModel, (next) => {
  if (isDisplayFormat.value) return

  const cdfs = (next.cdf ?? '').toString().split(',')

  const valuesMap = (next.colOptions?.options ?? []).reduce((acc, c) => {
    acc[c.title.replace(/^'|'$/g, '')] = c
    return acc
  }, {})

  defaultOption.value = []

  const newCdf = cdfs
    .filter((c: string) => {
      if (valuesMap[c]) {
        defaultOption.value.push(valuesMap[c])
        return true
      }
      return false
    })
    .join(',')

  next.cdf = newCdf.length === 0 ? null : newCdf
})

const predictOptions = async () => {
  if (!vModel.value?.title || !meta.value?.id) return

  $e('a:column:ai:select:predict-options')

  isLoadingPredictOptions.value = true

  const history = options.value.map((o) => o.title).filter((o) => !!o.trim())

  const predictedOptions = await predictSelectOptions(vModel.value?.title, meta.value?.id, history, meta.value?.base_id)

  isLoadingPredictOptions.value = false

  if (predictedOptions) {
    for (const option of predictedOptions) {
      // skip if option already exists
      if (!option?.trim() || options.value.find((el) => el.title === option)) continue

      if (isKanbanStack.value) {
        const oldOption = options.value.find((el) => el.status === 'new')
        if (oldOption) {
          oldOption.title = option
        } else {
          options.value.push({
            title: option,
            color: getNextColor(),
            index: options.value.length,
            ...(isKanbanStack.value ? { status: 'new' } : {}),
          })
        }
        break
      } else {
        options.value.push({
          title: option,
          color: getNextColor(),
          index: options.value.length,
          ...(isKanbanStack.value ? { status: 'new' } : {}),
        })
      }
    }

    if (isKanbanStack.value) {
      renderedOptions.value = options.value
    } else {
      loadedCount.value = options.value.length
      renderedOptions.value = [...options.value]
      syncOptions()
    }

    updateOptionsWrapperScrollHeight()
  }
}

const sortOptionsInPlace = () => {
  const activeOptions = options.value.filter((op) => op.status !== 'remove')

  const alreadySorted = activeOptions.every(
    (op, i, arr) => i === 0 || (arr[i - 1].title ?? '').localeCompare(op.title ?? '') <= 0,
  )
  if (alreadySorted) return

  const removed = options.value.filter((op) => op.status === 'remove')
  const sorted = [...activeOptions].sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''))

  let idx = 0
  sorted.forEach((op) => {
    op.index = idx++
  })
  removed.forEach((op) => {
    op.index = idx++
  })

  options.value = [...sorted, ...removed]
  loadedCount.value = Math.min(OPTIONS_PAGE_SIZE, options.value.length)
  refreshRenderedOptions()

  syncOptions()
}

// Seed the local `options` list from the bound model. Runs on mount and again whenever
// the underlying field changes while this component stays mounted (AI auto-suggest field
// switch, where `colOptions` is swapped under us). Without re-seeding, the previously
// selected field's options would stay on screen even though every other prop updated.
function seedOptionsFromModel() {
  if (!vModel.value.colOptions?.options) {
    vModel.value.colOptions = {
      options: [],
    }
  }

  options.value = [...vModel.value.colOptions.options]

  let indexCounter = 0
  options.value = options.value.map((el) => {
    el.index = indexCounter++
    return { ...el }
  })

  if (isKanbanStack.value) {
    renderedOptions.value = options.value
  } else {
    loadedCount.value = Math.min(OPTIONS_PAGE_SIZE, options.value.length)
    renderedOptions.value = options.value.slice(0, loadedCount.value)
  }

  // Support for older options
  for (const op of options.value.filter((el) => el.order === null)) {
    op.title = op.title.replace(/^'/, '').replace(/'$/, '')
  }

  if (vModel.value.cdf && typeof vModel.value.cdf === 'string') {
    const fndDefaultOption = options.value.filter((el) => el.title === vModel.value.cdf)
    if (!fndDefaultOption.length) {
      vModel.value.cdf = vModel.value.cdf.replace(/^'/, '').replace(/'$/, '')
    }
  }

  const fndDefaultOption = options.value.filter((el) => el.title === vModel.value.cdf)
  defaultOption.value = fndDefaultOption.length
    ? vModel.value.uidt === UITypes.SingleSelect
      ? [fndDefaultOption[0]]
      : fndDefaultOption
    : []
}

// Re-seed when the bound field switches in place (identity changes), e.g. toggling
// between AI auto-suggested select fields. Local edits never change the identity key,
// so this never fires mid-edit.
watch(
  () => vModel.value.ai_temp_id ?? vModel.value.id ?? vModel.value.temp_id,
  () => {
    seedOptionsFromModel()
  },
)

onMounted(() => {
  seedOptionsFromModel()

  // seeding tags the bound options with `index`; rewrite them clean
  if (isDisplayFormat.value) syncOptions()

  if (isKanbanStack.value && isNewStack.value) {
    addNewOption()
  } else if (isKanbanStack.value) {
    nextTick(() => {
      setTimeout(() => {
        const doms = document.querySelectorAll(`.nc-col-option-select-option .nc-select-col-option-select-option`)
        const dom = doms[doms.length - 1] as HTMLInputElement

        if (dom) {
          dom.focus()
        }
      }, 150)
    })
  }
})

if (isKanbanStack.value) {
  onClickOutside(optionsWrapperDomRef, (e) => {
    const option = (column.value?.colOptions as SelectOptionsType)?.options?.find(
      (o) => o?.id && o.id === kanbanStackOption.value?.id,
    )

    if (
      (e.target as HTMLElement)?.closest(
        `.nc-select-option-color-picker, .nc-add-select-option-auto-suggest, .nc-kanban-stack-header-${
          option?.id || 'new-stack'
        }`,
      )
    ) {
      return
    }

    if (
      kanbanStackOption.value?.title &&
      (option?.title !== kanbanStackOption.value?.title || option?.color !== kanbanStackOption.value?.color)
    ) {
      syncOptions(true, true, kanbanStackOption.value)
    } else {
      emit('saveChanges', true, false)
    }
  })
}

if (!isKanbanStack.value) {
  watch(isLoadingPredictOptions, (newValue) => {
    if (!newValue) return
    nextTick(() => {
      updateOptionsWrapperScrollHeight()
    })
  })
}

defineExpose({
  flushSort: () => {
    if (isAlphabetized.value) sortOptionsInPlace()
  },
})
</script>

<template>
  <div class="w-full">
    <div v-if="!isKanbanStack" class="flex items-center justify-between mb-2">
      <div class="flex items-center select-none">
        <NcSwitch v-model:checked="isColorCodeEnabled" v-e="['c:field:select:color-code:toggle']" size="xsmall">
          {{ $t('labels.colorCodeOptions') }}
        </NcSwitch>
      </div>

      <div class="flex items-center">
        <NcSwitch
          v-if="!isDisplayFormat"
          v-model:checked="isAlphabetized"
          size="xsmall"
          @change="(v) => $e('c:field:select:alphabetize:toggle', { enabled: v })"
        >
          {{ $t('labels.alphabetize') }}
        </NcSwitch>
      </div>
    </div>

    <div
      ref="optionsWrapperDomRef"
      class="nc-col-option-select-option"
      :class="{
        'overflow-x-auto scrollbar-thin-dull rounded-lg': !isKanbanStack,
        'border-1 border-nc-border-gray-medium': renderedOptions.length && !isKanbanStack,
        'bg-nc-bg-default': isAiModeFieldModal,
      }"
      :style="{
        maxHeight: props.fromTableExplorer ? 'calc(100vh - (var(--topbar-height) * 3.6) - 320px)' : 'calc(min(30vh, 250px))',
      }"
    >
      <template v-if="isKanbanStack">
        <div v-if="kanbanStackOption" class="flex items-center nc-select-option">
          <div class="flex items-center w-full">
            <NcDropdown
              v-if="isColorCodeEnabled"
              v-model:visible="colorMenus[kanbanStackOption.index!]"
              :auto-close="false"
              overlay-class-name="nc-select-option-color-picker"
              :disabled="isLoadingPredictOptions"
              use-backdrop
            >
              <div class="flex-none h-6 w-6 flex cursor-pointer mx-1">
                <div
                  class="h-6 w-6 rounded flex items-center"
                  :class="{
                    'justify-center': isLoadingPredictOptions,
                  }"
                  :style="{
                    backgroundColor: getSelectTypeFieldOptionBgColor({ color: kanbanStackOption.color || '#ccc', isDark }),
                    color: getSelectTypeFieldOptionTextColor({ color: kanbanStackOption.color || '#ccc', isDark, getColor }),
                  }"
                >
                  <GeneralLoader v-if="isLoadingPredictOptions" size="regular" class="!text-current" />
                  <GeneralIcon v-else icon="arrowDown" class="flex-none h-4 w-4 m-auto !text-current" />
                </div>
              </div>

              <template #overlay>
                <div>
                  <LazyNcColorPanel
                    v-if="isInterfaceContext"
                    :model-value="kanbanStackOption.color"
                    :preview-label="kanbanStackOption.title"
                    @escape="colorMenus[kanbanStackOption.index!] = false"
                    @update:model-value="(el: string) => {
                      kanbanStackOption!.color = el
                      optionChanged(kanbanStackOption!)
                    }"
                  />
                  <LazyGeneralAdvanceColorPicker
                    v-else
                    v-model="kanbanStackOption.color"
                    :is-open="colorMenus[kanbanStackOption.index!]"
                    palette="chip"
                    :preview-label="kanbanStackOption.title"
                    invert-in-dark-mode
                    show-text-icon
                    @input="(el:string) => {
                      kanbanStackOption!.color = el
                      optionChanged(kanbanStackOption!)
                    }"
                  ></LazyGeneralAdvanceColorPicker>
                </div>
              </template>
            </NcDropdown>

            <a-input
              v-model:value="kanbanStackOption.title"
              :placeholder="$t('placeholder.enterOptionName')"
              class="caption !rounded-lg nc-select-col-option-select-option nc-kanban-stack-input !bg-transparent"
              data-testid="nc-kanban-stack-title-input"
              :disabled="isLoadingPredictOptions || isTitleLocked"
              @keydown="onKanbanStackInputKeydown"
              @change="() => {
                  kanbanStackOption!.status = undefined
                  optionChanged(kanbanStackOption!)
              }"
            />
          </div>

          <div
            v-if="isNewStack"
            class="ml-1 hover:!text-nc-content-gray-subtle text-nc-content-gray-muted cursor-pointer hover:bg-nc-bg-gray-medium py-1 px-1.5 rounded-md h-7 flex items-center"
            @click="emit('saveChanges', true, false)"
          >
            <component :is="iconMap.close" class="-mt-0.25 w-4 h-4" />
          </div>
        </div>
      </template>
      <template v-else>
        <Draggable
          v-bind="getDraggableAutoScrollOptions({ scrollSensitivity: 45 })"
          :list="renderedOptions"
          item-key="id"
          handle=".nc-child-draggable-icon"
          :disabled="isAlphabetized"
          @change="onDragReorder"
        >
          <template #item="{ element, index }">
            <div class="flex py-1 items-start nc-select-option hover:bg-nc-bg-gray-light group">
              <div
                class="flex items-start w-full"
                :data-testid="`select-column-option-${index}`"
                :class="{ removed: element.status === 'remove' }"
              >
                <div
                  v-if="!isKanban"
                  class="nc-child-draggable-icon p-2 flex text-nc-content-gray-subtle"
                  :class="isAlphabetized ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'"
                  :data-testid="`select-option-column-handle-icon-${element.title}`"
                >
                  <component :is="iconMap.dragVertical" small class="handle" />
                </div>

                <NcDropdown v-if="isColorCodeEnabled" v-model:visible="colorMenus[index]" :auto-close="false" use-backdrop>
                  <div class="flex-none h-6 w-6 flex cursor-pointer mx-1 mt-1">
                    <div
                      class="h-6 w-6 rounded flex items-center"
                      :style="{
                        backgroundColor: getSelectTypeFieldOptionBgColor({ color: element.color, isDark }),
                        color: getSelectTypeFieldOptionTextColor({ color: element.color, isDark, getColor }),
                      }"
                    >
                      <GeneralIcon icon="arrowDown" class="flex-none h-4 w-4 m-auto !text-current" />
                    </div>
                  </div>

                  <template #overlay>
                    <div>
                      <LazyNcColorPanel
                        v-if="isInterfaceContext"
                        :model-value="element.color"
                        :preview-label="element.title"
                        @escape="colorMenus[index] = false"
                        @update:model-value="(el: string) => {
                          element.color = el
                          optionChanged(element)
                        }"
                      />
                      <LazyGeneralAdvanceColorPicker
                        v-else
                        v-model="element.color"
                        :is-open="colorMenus[index]"
                        palette="chip"
                        :preview-label="element.title"
                        invert-in-dark-mode
                        show-text-icon
                        @input="(el:string) => {
                          element.color = el
                          optionChanged(element)
                        }"
                      ></LazyGeneralAdvanceColorPicker>
                    </div>
                  </template>
                </NcDropdown>

                <div class="flex-1 min-w-0 flex flex-col">
                  <a-input
                    v-model:value="element.title"
                    class="caption !rounded-lg nc-select-col-option-select-option !bg-transparent"
                    :data-testid="`select-column-option-input-${index}`"
                    :disabled="element.status === 'remove' || isTitleLocked"
                    @focus="collapseOtherEmptyDescriptions(element)"
                    @keydown.enter.prevent="element.title?.trim() && addNewOption()"
                    @change="optionChanged(element)"
                  />
                  <template v-if="canDescribeOptions && element.status !== 'remove' && isDescriptionShown(element)">
                    <a-textarea
                      v-model:value="element.description"
                      class="nc-select-col-option-description nc-scrollbar-thin !rounded-lg !bg-transparent -mt-1"
                      :data-testid="`select-column-option-description-${index}`"
                      :auto-size="{ minRows: 1, maxRows: 4 }"
                      :maxlength="SELECT_OPTION_DESCRIPTION_MAX_LENGTH"
                      :placeholder="$t('placeholder.selectOptionDescription')"
                      @focus="
                        () => {
                          focusedDescription = element
                          collapseOtherEmptyDescriptions(element)
                        }
                      "
                      @blur="onDescriptionBlur(element)"
                      @keydown.enter.exact.prevent="(e: KeyboardEvent) => (e.target as HTMLTextAreaElement).blur()"
                      @keydown.esc.stop="(e: KeyboardEvent) => (e.target as HTMLTextAreaElement).blur()"
                      @change="optionChanged(element)"
                    />
                    <div
                      v-if="focusedDescription === element"
                      class="text-[11px] leading-4 text-nc-content-gray-muted text-right pr-1"
                    >
                      {{ element.description?.length ?? 0 }} / {{ SELECT_OPTION_DESCRIPTION_MAX_LENGTH }}
                    </div>
                  </template>
                </div>
              </div>

              <NcTooltip
                v-if="canDescribeOptions && element.status !== 'remove' && !isDescriptionShown(element)"
                :title="$t('labels.addDescription')"
                placement="top"
                class="flex mt-0.5"
              >
                <div
                  :data-testid="`select-column-option-description-btn-${index}`"
                  class="ml-1 hover:!text-nc-content-gray-extreme-500 text-nc-content-gray-muted cursor-pointer hover:bg-nc-bg-gray-medium py-1 px-1.5 rounded-md h-7 flex items-center invisible group-hover:visible"
                  @click="openDescription(element, index)"
                >
                  <GeneralIcon icon="ncAlignLeft" class="w-4 h-4" />
                </div>
              </NcTooltip>

              <div
                v-if="element.status !== 'remove' && !isTitleLocked"
                :data-testid="`select-column-option-remove-${index}`"
                class="mx-1 mt-0.5 hover:!text-nc-content-gray-extreme-500 text-nc-content-gray-muted cursor-pointer hover:bg-nc-bg-gray-medium py-1 px-1.5 rounded-md h-7 flex items-center invisible group-hover:visible"
                @click="removeRenderedOption(index)"
              >
                <component :is="iconMap.close" class="-mt-0.25 w-4 h-4" />
              </div>
              <div
                v-else-if="element.status === 'remove' && !isTitleLocked"
                :data-testid="`select-column-option-remove-undo-${index}`"
                class="mx-1 mt-0.5 hover:!text-nc-content-gray-extreme-500 text-nc-content-gray-muted cursor-pointer hover:bg-nc-bg-gray-medium py-1 px-1.5 rounded-md h-7 flex items-center invisible group-hover:visible"
                @click="undoRemoveRenderedOption(index)"
              >
                <MdiArrowULeftBottom
                  class="hover:!text-nc-content-gray-extreme-500 text-nc-content-gray-muted cursor-pointer w-4 h-4"
                  @click="undoRemoveRenderedOption(index)"
                />
              </div>
            </div>
          </template>
          <template v-if="isLoadingPredictOptions" #footer>
            <div class="flex py-1 items-center nc-select-option hover:bg-nc-bg-gray-light group">
              <div class="flex items-center w-full">
                <div class="p-2 flex !cursor-disabled">
                  <component :is="iconMap.dragVertical" small class="handle opacity-75" />
                </div>
                <div class="flex-none h-6 w-6 flex cursor-pointer mx-1">
                  <div
                    class="h-6 w-6 rounded flex items-center justify-center"
                    :style="{
                      backgroundColor: getSelectTypeFieldOptionBgColor({ color: getNextColor(), isDark }),
                      color: getSelectTypeFieldOptionTextColor({ color: getNextColor(), isDark, getColor }),
                    }"
                  >
                    <GeneralLoader size="regular" class="!text-current" />
                  </div>
                </div>

                <div class="caption px-3">...</div>
              </div>
            </div>
          </template>
        </Draggable>
      </template>
    </div>

    <div
      v-if="validateInfos?.colOptions?.help?.[0]?.[0] || displayFormatError"
      class="text-error text-[10px] mb-1 mt-2"
      :class="{
        'pl-1': isKanbanStack,
      }"
    >
      {{ displayFormatError || validateInfos.colOptions.help[0][0] }}
    </div>
    <div
      v-if="!isKanbanStack && !isTitleLocked"
      class="nc-add-select-option-btn-wrapper flex shadow-sm"
      :class="{
        'mt-2': renderedOptions.length,
        'bg-nc-bg-default': isAiModeFieldModal,
      }"
    >
      <NcButton
        type="text"
        class="nc-add-select-option-btn flex-1 caption"
        size="small"
        data-testid="nc-add-select-option-btn"
        @click.stop="addNewOption()"
      >
        <template #icon>
          <component :is="iconMap.plus" />
        </template>

        {{ $t('labels.addOption') }}
      </NcButton>
      <NcTooltip v-if="isAiFeaturesEnabled && aiIntegrationAvailable && !isDisplayFormat" class="w-1/2">
        <template #title>
          {{
            !vModel.title?.trim() ? $t('tooltip.fieldNameIsRequriedToAutoSuggestOptions') : $t('tooltip.autoSuggestSelectOptions')
          }}
        </template>

        <NcButton
          type="secondary"
          theme="ai"
          class="nc-add-select-option-auto-suggest w-full caption"
          size="small"
          :bordered="false"
          :disabled="isLoadingPredictOptions || !vModel.title?.trim()"
          :loading="isLoadingPredictOptions"
          @click.stop="predictOptions()"
        >
          <template #icon>
            <GeneralIcon icon="ncAutoAwesome" class="h-4 w-4" />
          </template>
          <template #loading> {{ $t('labels.suggesting') }} </template>
          {{ $t('labels.autoSuggest') }}
        </NcButton>
      </NcTooltip>
    </div>
    <div v-else-if="!kanbanStackOption?.id && !isTitleLocked" class="mt-2 pl-1">
      <NcTooltip v-if="isAiFeaturesEnabled && aiIntegrationAvailable" class="w-full" placement="bottom">
        <template #title>
          {{ $t('tooltip.autoSuggestSelectOptions') }}
        </template>

        <NcButton
          type="secondary"
          theme="ai"
          class="nc-add-select-option-auto-suggest caption w-full"
          size="small"
          :disabled="isLoadingPredictOptions"
          :loading="isLoadingPredictOptions"
          @click.stop="predictOptions()"
        >
          <template #icon>
            <GeneralIcon icon="ncAutoAwesome" class="h-4 w-4" />
          </template>
          <template #loading> {{ $t('labels.suggesting') }} </template>
          {{ $t('labels.autoSuggest') }}
        </NcButton>
      </NcTooltip>
    </div>
  </div>
</template>

<style scoped>
.removed {
  position: relative;
}
.removed:after {
  position: absolute;
  left: 0;
  top: 50%;
  height: 1px;
  background: var(--color-gray-300);
  content: '';
  width: calc(100% + 5px);
  display: block;
}

:deep(.nc-select-col-option-select-option) {
  @apply !truncate;

  &:not(.nc-kanban-stack-input):not(:focus):hover {
    @apply !border-transparent;
  }

  &:not(.nc-kanban-stack-input):not(:focus) {
    @apply !border-transparent;
  }

  &:focus,
  &:focus-visible {
    @apply !border-[var(--ant-primary-color-hover)];
  }
}

:deep(.nc-select-col-option-description) {
  @apply !text-small !leading-5 !text-nc-content-gray-muted !py-0.5 !resize-none;
  transition-duration: 0.1s !important;

  &:not(:focus) {
    @apply !border-transparent !shadow-none;
  }

  &:focus,
  &:focus-visible {
    @apply !text-nc-content-gray !bg-nc-bg-default !border-[var(--ant-primary-color-hover)];
    min-height: 46px !important;
  }
}

.nc-add-select-option-btn-wrapper {
  @apply border-1 border-nc-border-gray-medium rounded-lg overflow-hidden;

  .nc-add-select-option-btn {
    @apply rounded-none;
  }
  .nc-add-select-option-auto-suggest {
    @apply -my-[1px] h-[34px] rounded-none !border-l-1 !border-l-nc-border-gray-medium;
  }
}
</style>
