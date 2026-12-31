<script lang="ts" setup>
import type { ComponentPublicInstance } from '@vue/runtime-core'
import {
  type CalendarType,
  type ColumnType,
  type FormType,
  FormulaDataTypes,
  type GalleryType,
  type GridType,
  type KanbanType,
  type LinkToAnotherRecordType,
  type LookupType,
  type MapType,
  PlanFeatureTypes,
  type SerializedAiViewType,
  type TableType,
  type TimelineType,
  type ViewType,
  stringToViewTypeMap,
  viewTypeToStringMap,
} from 'nocodb-sdk'
import { UITypes, ViewLockType, ViewTypes, isLinkInverseSide, isLinksOrLTAR } from 'nocodb-sdk'
import type { NcSelectOptionType } from '~/utils/selectOptions'
import { AiWizardTabsType } from '#imports'

const props = withDefaults(defineProps<Props>(), {
  selectedViewId: undefined,
  groupingFieldColumnId: undefined,
  geoDataFieldColumnId: undefined,
  calendarRange: undefined,
  coverImageColumnId: undefined,
})

const emits = defineEmits<Emits>()

const maxSelectionCount = 100

interface Props {
  modelValue: boolean
  type: ViewTypes | 'AI'
  baseId: string
  tableId: string
  title?: string
  selectedViewId?: string
  groupingFieldColumnId?: string
  geoDataFieldColumnId?: string
  description?: string
  calendarRange?: Array<{
    fk_from_column_id: string
    fk_to_column_id: string | null // for ee only
  }>
  coverImageColumnId?: string
  sourceId?: string
  /** EE: view folder the new view(s) land in */
  viewSectionId?: string
}

interface Emits {
  (event: 'update:modelValue', value: boolean): void

  (event: 'created', value: GridType | KanbanType | GalleryType | FormType | MapType | CalendarType | TimelineType): void
}

interface Form {
  title: string
  type: ViewTypes | 'AI'
  description?: string
  copy_from_id: string | null
  // for kanban view only
  fk_grp_col_id: string | null
  fk_geo_data_col_id: string | null

  // for calendar view only
  calendar_range: Array<{
    fk_from_column_id: string
    fk_to_column_id: string | null // for ee only
  }>

  // for timeline view only
  timeline_range: Array<{
    fk_from_column_id: string
    fk_to_column_id: string | null
  }>

  // for gantt view only — view-owned DateDependency rule, sent atomically
  // with the view-create payload so each Gantt has independent schedule config
  dependency?: {
    fk_start_date_field_id?: string | null
    fk_end_date_field_id?: string | null
    fk_dependency_linkrow_field_id?: string | null
    dependency_linkrow_role?: 'predecessors' | 'successors'
    dependency_connection_type?: 'end-to-start' | 'end-to-end' | 'start-to-end' | 'start-to-start'
    dependency_buffer_type?: 'flexible' | 'fixed' | 'none'
    dependency_buffer_days?: number
    include_weekends?: boolean
    is_active?: boolean
  }

  fk_cover_image_col_id: string | null | undefined

  fk_view_section_id?: string

  // Applied after view creation via a follow-up updateView call. Defaults
  // to Collaborative. Editors can pick Collaborative or Personal; only
  // creator+ can pick Locked. Optional so the destructured payload sent
  // to createView (which omits lock_type) matches the type.
  lock_type?: ViewLockType
}

type AiSuggestedViewType = SerializedAiViewType & {
  selected?: boolean
  tab?: AiWizardTabsType
}

const { $e, $api } = useNuxtApp()

const { isMobileMode, appInfo } = useGlobal()

const { getMeta, getMetaByKey } = useMetas()

const { newStackFieldOptions, isCreatingStackField, suggestStackFieldTitle, createStackField, showStackFieldInView } =
  useKanbanStackField()

const workspaceStore = useWorkspace()

const baseStore = useBase()
const { baseId: activeBaseId } = storeToRefs(baseStore)

const basesStore = useBases()

const hasLaneInstances = computed(() => !!basesStore.bases.get(props.baseId)?.has_lane_instances)

const isLaneInstance = computed(() => !!basesStore.bases.get(props.baseId)?.is_lane_instance)

const { blockCalendarRange, showEEFeatures, getFeature, getMinPlanTitleForFeature } = useEeConfig()

const isPersonalViewFeatureEnabled = computed(() => getFeature(PlanFeatureTypes.FEATURE_PERSONAL_VIEWS))

const { isUIAllowed } = useRoles()

const viewStore = useViewsStore()

const { updateView: updateViewInStore } = viewStore

const { viewsByTable } = storeToRefs(viewStore)

const { refreshCommandPalette } = useCommandPalette()

const { selectedViewId, groupingFieldColumnId, geoDataFieldColumnId, tableId, coverImageColumnId, baseId } = toRefs(props)

const meta = ref<TableType | undefined>()

const inputEl = ref<ComponentPublicInstance>()

const descriptionInputEl = ref<ComponentPublicInstance>()

const formValidator = ref<any>()

const vModel = useVModel(props, 'modelValue', emits)

const { t } = useI18n()

const isViewCreating = ref(false)

const views = computed(() => {
  if (!tableId.value || !baseId.value) return []

  const key = `${baseId.value}:${tableId.value}`
  return viewsByTable.value.get(key) ?? []
})

const isNecessaryColumnsPresent = ref(true)

const errorMessages = {
  [ViewTypes.KANBAN]: t('msg.warning.kanbanNoFields'),
  [ViewTypes.MAP]: t('msg.warning.mapNoFields'),
  [ViewTypes.CALENDAR]: t('msg.warning.calendarNoFields'),
  [ViewTypes.TIMELINE]: t('msg.warning.timelineNoFields'),
  [ViewTypes.GANTT]: t('msg.warning.ganttNoFields'),
}

const form = reactive<Form>({
  title: props.title || '',
  type: props.type,
  copy_from_id: null,
  fk_grp_col_id: null,
  fk_geo_data_col_id: null,
  calendar_range: props.calendarRange || [],
  timeline_range: [],
  fk_cover_image_col_id: undefined,
  description: props.description || '',
  lock_type: ViewLockType.Collaborative,
  fk_view_section_id: props.viewSectionId,
})

const viewSelectFieldOptions = ref<NcSelectOptionType[]>([])

const viewNameRules = [
  // name is required
  { required: true, whitespace: true, message: `${t('labels.viewName')} ${t('general.required').toLowerCase()}` },
  // name is unique
  {
    validator: (_: unknown, v: string) =>
      new Promise((resolve, reject) => {
        !isViewTitleTaken(views.value, v) ? resolve(true) : reject(new Error(`View name should be unique`))
      }),
    message: 'View name should be unique',
  },
]

const geoDataFieldColumnRules = [{ required: true, message: `${t('general.geoDataField')} ${t('general.required')}` }]

const typeAlias = computed(
  () =>
    ({
      [ViewTypes.GRID]: 'grid',
      [ViewTypes.GALLERY]: 'gallery',
      [ViewTypes.FORM]: 'form',
      [ViewTypes.KANBAN]: 'kanban',
      [ViewTypes.MAP]: 'map',
      [ViewTypes.CALENDAR]: 'calendar',
      [ViewTypes.LIST]: 'list',
      [ViewTypes.TIMELINE]: 'timeline',
      [ViewTypes.GANTT]: 'gantt',
      // Todo: add ai view docs route
      AI: '',
    }[props.type]),
)

const { isAiFeaturesEnabled, aiIntegrationAvailable, aiLoading, aiError, predictViews: _predictViews, createViews } = useNocoAi()

const aiMode = ref(false)

// Kanban creates in one step with a suggested stacking field; "Change" opens the picker (and naming a new
// field). A duplicate keeps its source's field.
const kanbanStep = ref<'details' | 'stack' | 'newField'>('details')

// The suggested or picked stacking field is a new one, named on the newField step
const kanbanUseNewField = ref(false)

const isKanbanStepped = computed(() => form.type === ViewTypes.KANBAN && !form.copy_from_id && !aiMode.value)

const kanbanNewField = reactive({
  kind: null as KanbanNewStackFieldValue | null,
  title: '',
  notify: true,
})

const kanbanHideEmptyStack = ref(false)

// Field added by a submit whose view create then failed: reused on retry rather than added twice
const kanbanCreatedField = ref<{ id: string; kind: KanbanNewStackFieldValue; title: string }>()

const reusableKanbanCreatedField = computed(() => {
  const created = kanbanCreatedField.value
  if (!created || created.kind !== kanbanNewField.kind) return undefined
  if (created.title.toLowerCase() !== kanbanNewField.title.trim().toLowerCase()) return undefined
  return meta.value?.columns?.some((c) => c.id === created.id) ? created : undefined
})

const kanbanCreateOptions = computed(() =>
  newStackFieldOptions.value.map((o) => ({ value: o.value as KanbanNewStackFieldValue, label: o.label })),
)

const kanbanStackFieldOptions = computed(() =>
  (viewSelectFieldOptions.value ?? []).map((o) => ({
    value: String(o.value),
    label: o.label as string | undefined,
    col: o.col as ColumnType | undefined,
    disabled: o.disabled as boolean | undefined,
  })),
)

const kanbanNewFieldTitleError = computed(() => {
  const title = kanbanNewField.title.trim()
  if (!title) return t('msg.error.columnNameRequired')
  if (
    (meta.value?.columns ?? []).some(
      (c) => c.id !== reusableKanbanCreatedField.value?.id && c.title?.toLowerCase() === title.toLowerCase(),
    )
  ) {
    return t('msg.error.duplicateColumnName')
  }
  return undefined
})

watch(
  () => kanbanNewField.kind,
  (kind) => {
    if (!kind) return
    // Back to the kind of a field already added by a failed create: offer that field again
    const created = kanbanCreatedField.value
    kanbanNewField.title = created?.kind === kind ? created.title : suggestStackFieldTitle(meta.value, kind)
  },
)

// Whether a submit now adds a new stacking field first
const isKanbanNewFieldChosen = computed(
  () =>
    isKanbanStepped.value &&
    !!kanbanNewField.kind &&
    (kanbanStep.value === 'newField' || (kanbanStep.value === 'details' && kanbanUseNewField.value)),
)

const isCreateDisabled = computed(() => {
  if (!isKanbanStepped.value) return false
  // On step 1 a clashing suggested name doesn't block Create: submit opens the naming step with the error
  if (isKanbanNewFieldChosen.value) return kanbanStep.value === 'newField' && !!kanbanNewFieldTitleError.value
  return !form.fk_grp_col_id
})

watch(kanbanStep, (step) => {
  if (step === 'newField') kanbanUseNewField.value = true
})

// Picking an existing field in the picker replaces a suggested new one
watch(
  () => form.fk_grp_col_id,
  () => {
    if (kanbanStep.value === 'stack') kanbanUseNewField.value = false
  },
)

const onKanbanStepBack = () => {
  kanbanStep.value = kanbanStep.value === 'newField' ? 'stack' : 'details'
}

const kanbanStackSummary = computed(() => {
  if (kanbanUseNewField.value && kanbanNewField.kind) {
    return {
      label: kanbanNewField.title.trim(),
      column: (kanbanNewField.kind === KANBAN_NEW_SINGLE_SELECT_FIELD
        ? { uidt: UITypes.SingleSelect }
        : { uidt: UITypes.User, meta: { is_multi: false } }) as ColumnType,
      isNew: true,
    }
  }
  const option = kanbanStackFieldOptions.value.find((o) => o.value === form.fk_grp_col_id)
  return option ? { label: option.label, column: option.col, isNew: false } : undefined
})

async function saveKanbanHideEmptyStack(view: ViewType) {
  const tableMeta = meta.value as TableWithWorkspace | undefined
  if (!view.id || !tableMeta?.fk_workspace_id || !tableMeta.base_id) return

  const kanbanMeta = { ...parseProp((view.view as KanbanType | undefined)?.meta), hide_empty_stack: true }
  try {
    // kanbanViewUpdate replaces meta as a whole
    await $api.internal.postOperation(
      tableMeta.fk_workspace_id,
      tableMeta.base_id,
      { operation: 'kanbanViewUpdate', viewId: view.id },
      { meta: kanbanMeta },
    )
    if (view.view) (view.view as KanbanType).meta = kanbanMeta
  } catch (e: any) {
    message.toast(await extractSdkResponseErrorMsg(e))
  }
}

enum AiStep {
  init = 'init',
  pick = 'pick',
}

const aiModeStep = ref<AiStep | null>(null)

const isAIViewCreateMode = computed(() => props.type === 'AI')

const calledFunction = ref<string>()

const activeAiTabLocal = ref<AiWizardTabsType>(AiWizardTabsType.AUTO_SUGGESTIONS)

const isAiSaving = computed(() => aiLoading.value && calledFunction.value === 'createViews')

// Only creator+ (proxied by `fieldAdd`) can create a Locked view.
// Editors can create Collaborative or Personal views.
const canLockView = computed(() => isUIAllowed('fieldAdd'))

// Personal views are an EE-only concept — CE has only Collaborative
// and the legacy Locked lock_types.
// Locked views cannot be created on a locked production base — make the change in the environment copy.
// Personal views cannot be created in an environment copy — they belong to the production base.
const lockTypeOptions = computed(() => {
  const options: Array<{ value: ViewLockType; disabled?: boolean }> = [{ value: ViewLockType.Collaborative }]
  if (showEEFeatures.value) options.push({ value: ViewLockType.Personal, disabled: isLaneInstance.value })
  if (canLockView.value) options.push({ value: ViewLockType.Locked, disabled: hasLaneInstances.value })
  return options
})

const activeAiTab = computed({
  get: () => {
    return activeAiTabLocal.value
  },
  set: (value: AiWizardTabsType) => {
    activeAiTabLocal.value = value

    aiError.value = ''

    if (aiMode.value) {
      $e(`c:view:ai:tab-change:${value}`)
    }
  },
})

const predictedViews = ref<AiSuggestedViewType[]>([])

const activeTabPredictedViews = computed(() => predictedViews.value.filter((t) => t.tab === activeAiTab.value))

const predictHistory = ref<AiSuggestedViewType[]>([])

const activeTabPredictHistory = computed(() => predictHistory.value.filter((t) => t.tab === activeAiTab.value))

const activeTabSelectedViews = computed(() => {
  return predictedViews.value.filter((v) => !!v.selected && v.tab === activeAiTab.value)
})

onBeforeMount(init)

watch(
  () => props.type,
  (newType) => {
    form.type = newType
  },
)

const onAiEnter = async () => {
  calledFunction.value = 'createViews'

  $e('a:view:ai:create')

  if (activeTabSelectedViews.value.length) {
    try {
      const data = await createViews(activeTabSelectedViews.value, baseId.value, props.sourceId)

      // The store learns of AI-created views from the socket; without one, load them.
      if (!isRealtimeEnabled(appInfo.value)) {
        await viewStore.loadViews({ tableId: tableId.value, baseId: baseId.value, force: true })
      }

      // AI create has no folder param — move the new views in afterwards
      if (props.viewSectionId && ncIsArray(data)) {
        await Promise.all(
          (data as ViewType[])
            .filter((v) => v?.id)
            .map((v) => updateViewInStore(v.id!, { fk_view_section_id: props.viewSectionId } as Partial<ViewType>)),
        )
      }

      emits('created', ncIsArray(data) && data.length ? data[0] : undefined)
    } catch (e: any) {
      message.error(await extractSdkResponseErrorMsg(e))
    } finally {
      await refreshCommandPalette()
    }

    vModel.value = false
  }
}

async function onSubmit(e?: Event) {
  // Enter that confirms an input method's suggestion
  if (isViewCreating.value || (e instanceof KeyboardEvent && (e.isComposing || e.keyCode === 229))) return

  if (aiMode.value) {
    return onAiEnter()
  }

  let isValid = null

  try {
    isValid = await formValidator.value?.validateFields()
  } catch (e) {
    console.error(e)
  }

  if (form.title) {
    form.title = form.title.trim()
  }

  if (isValid && form.type) {
    if (!tableId.value) return

    // A new stacking field whose name clashes: show the naming step with its error
    if (isKanbanNewFieldChosen.value && kanbanNewFieldTitleError.value) {
      kanbanStep.value = 'newField'
      return
    }

    if (isCreateDisabled.value) return

    let keepOpen = false

    try {
      isViewCreating.value = true

      // Destructure lock_type out so it doesn't get sent in the POST body
      // (ViewCreateReqType doesn't declare it — backend's extractProps
      // strips it silently, which is confusing for anyone debugging).
      const { lock_type: selectedLockType, ...createPayload } = form

      // "Create a new … field" step: add the stacking field to the table first
      let createdStackFieldId: string | undefined
      if (isKanbanNewFieldChosen.value && kanbanNewField.kind) {
        const reusable = reusableKanbanCreatedField.value
        const column = reusable
          ? { id: reusable.id }
          : await createStackField(meta.value, kanbanNewField.kind, {
              title: kanbanNewField.title,
              notify: kanbanNewField.notify,
            })
        if (!column?.id) return
        // createStackField refreshed the store; the dialog's copy must see the new field to reuse it
        if (!reusable) meta.value = (await getMeta({ baseId: baseId.value, tableIdOrTitle: tableId.value })) ?? meta.value
        createPayload.fk_grp_col_id = createdStackFieldId = column.id
        kanbanCreatedField.value = { id: column.id, kind: kanbanNewField.kind, title: kanbanNewField.title.trim() }
      }

      let data: ViewType | null
      try {
        data = await viewStore.createView(tableId.value, createPayload)
      } catch (e) {
        keepOpen = true
        throw e
      }

      if (data) {
        // The new field is last in column order, past the cards' visible-field limit
        if (createdStackFieldId) await showStackFieldInView(meta.value, data.id, createdStackFieldId)

        if (isKanbanStepped.value && kanbanHideEmptyStack.value) await saveKanbanHideEmptyStack(data)

        // Apply selected view mode (Personal / Locked). Views are created
        // as Collaborative by default; a follow-up updateView sets the
        // lock_type. Backend enforces ACL + ownership rules.
        if (data.id && selectedLockType && selectedLockType !== ViewLockType.Collaborative) {
          try {
            await updateViewInStore(data.id, { lock_type: selectedLockType })
            data.lock_type = selectedLockType
          } catch (e: any) {
            console.error('Failed to apply view mode after create', e)
            message.toast(await extractSdkResponseErrorMsg(e))
          }
        }

        emits('created', data)
      }
    } catch (e: any) {
      message.error(await extractSdkResponseErrorMsg(e))
    } finally {
      setTimeout(() => {
        isViewCreating.value = false
      }, 500)
    }

    if (keepOpen) return

    vModel.value = false
  }
}

/*
const addCalendarRange = async () => {
  form.calendar_range.push({
    fk_from_column_id: viewSelectFieldOptions.value[0].value as string,
    fk_to_column_id: null,
  })
}
*/

const enableDescription = ref(false)

const removeDescription = () => {
  form.description = ''
  enableDescription.value = false
}

const toggleDescription = () => {
  if (enableDescription.value) {
    enableDescription.value = false
  } else {
    enableDescription.value = true
    setTimeout(() => {
      descriptionInputEl.value?.focus()
    }, 100)
  }
}

const isMetaLoading = ref(false)

onMounted(async () => {
  if (form.copy_from_id) {
    enableDescription.value = true
  }

  if (
    [ViewTypes.GALLERY, ViewTypes.KANBAN, ViewTypes.MAP, ViewTypes.CALENDAR, ViewTypes.TIMELINE, ViewTypes.GANTT].includes(
      props.type,
    ) ||
    aiIntegrationAvailable.value
  ) {
    isMetaLoading.value = true
    try {
      meta.value = (await getMeta({ baseId: baseId.value, tableIdOrTitle: tableId.value }))!

      if (props.type === ViewTypes.MAP) {
        viewSelectFieldOptions.value = meta
          .value!.columns!.filter((el) => el.uidt === UITypes.GeoData)
          .map((field) => {
            return {
              value: field.id,
              label: field.title,
              uidt: field.uidt,
              col: field,
            }
          })

        if (geoDataFieldColumnId.value) {
          // take from the one from copy view
          form.fk_geo_data_col_id = geoDataFieldColumnId.value
        } else if (viewSelectFieldOptions.value?.length) {
          // if there is geo data column take the first option
          form.fk_geo_data_col_id = viewSelectFieldOptions.value?.[0]?.value as string
        } else {
          // if there is no geo data column, disable the create button
          isNecessaryColumnsPresent.value = false
        }
      }

      // preset the cover image field
      if (props.type === ViewTypes.GALLERY) {
        viewSelectFieldOptions.value = [
          { value: null, label: t('labels.noImage') },
          ...(meta.value.columns || [])
            .filter((el) => el.uidt === UITypes.Attachment)
            .map((field) => {
              return {
                value: field.id,
                label: field.title,
                uidt: field.uidt,
                col: field,
              }
            }),
        ]
        const lookupColumns = (meta.value.columns || [])?.filter((c) => c.uidt === UITypes.Lookup)

        const attLookupColumnIds: Set<string> = new Set()

        const loadLookupMeta = async (
          originalCol: ColumnType,
          column: ColumnType,
          metaId?: string,
          metaBaseId?: string,
        ): Promise<void> => {
          const currentBaseId = metaBaseId || baseId.value
          const relationColumn =
            metaId || meta.value?.id
              ? getMetaByKey(currentBaseId, metaId || meta.value?.id)?.columns?.find(
                  (c: ColumnType) => c.id === (column?.colOptions as LookupType)?.fk_relation_column_id,
                )
              : undefined

          const relationColOptions = relationColumn?.colOptions as LinkToAnotherRecordType | undefined
          const relatedModelId = relationColOptions?.fk_related_model_id
          if (relatedModelId) {
            // Cross-base links resolve the next hop under the related base
            const relatedBaseId = relationColOptions?.fk_related_base_id || currentBaseId
            await getMeta({ baseId: relatedBaseId, tableIdOrTitle: relatedModelId, disableError: true })

            const lookupColumn = getMetaByKey(relatedBaseId, relatedModelId)?.columns?.find(
              (c: any) => c.id === (column?.colOptions as LookupType)?.fk_lookup_column_id,
            ) as ColumnType | undefined

            if (lookupColumn && isAttachment(lookupColumn)) {
              attLookupColumnIds.add(originalCol.id)
            } else if (lookupColumn && lookupColumn?.uidt === UITypes.Lookup) {
              await loadLookupMeta(originalCol, lookupColumn, relatedModelId, relatedBaseId)
            }
          }
        }

        await Promise.allSettled(lookupColumns.map((col) => loadLookupMeta(col, col)))

        const lookupAttColumns = lookupColumns
          .filter((column) => attLookupColumnIds.has(column?.id))
          .map((c) => {
            return {
              value: c.id,
              label: c.title,
              uidt: c.uidt,
              col: c,
            }
          })

        viewSelectFieldOptions.value = [...viewSelectFieldOptions.value, ...lookupAttColumns]

        if (coverImageColumnId.value) {
          form.fk_cover_image_col_id = coverImageColumnId.value
        } else if (viewSelectFieldOptions.value.length > 1 && !form.copy_from_id) {
          form.fk_cover_image_col_id = viewSelectFieldOptions.value[1].value as string
        } else {
          form.fk_cover_image_col_id = undefined
        }
      }

      // preset the grouping field column
      if (props.type === ViewTypes.KANBAN) {
        // Links kept in a junction table stack only on Postgres
        const stackFieldOptions = getKanbanStackableColumns(meta.value.columns, {
          junctionLinks: baseStore.isPg(meta.value.source_id),
        }).map((field) => {
          return {
            value: field.id,
            label: field.title,
            uidt: field.uidt,
            col: field,
          }
        })

        // Listed disabled, with the reason, where these links can't stack (not on Postgres)
        const unsupportedLinkOptions = getKanbanUnsupportedLinkColumns(meta.value.columns, {
          junctionLinks: baseStore.isPg(meta.value.source_id),
        }).map((field) => ({ value: field.id, label: field.title, uidt: field.uidt, col: field, disabled: true }))

        viewSelectFieldOptions.value = [...stackFieldOptions, ...unsupportedLinkOptions]

        if (groupingFieldColumnId.value) {
          // take from the one from copy view
          form.fk_grp_col_id = groupingFieldColumnId.value
        } else if (stackFieldOptions.length) {
          form.fk_grp_col_id = stackFieldOptions[0].value as string
        } else if (!newStackFieldOptions.value.length) {
          // no stackable field and no permission to create one: disable the create button
          isNecessaryColumnsPresent.value = false
        } else {
          kanbanNewField.kind = KANBAN_NEW_SINGLE_SELECT_FIELD
          kanbanUseNewField.value = true
        }

        if (coverImageColumnId.value) {
          form.fk_cover_image_col_id = coverImageColumnId.value
        } else {
          // left unset, the backend maps the first attachment field
          form.fk_cover_image_col_id = undefined
        }
      }

      if (props.type === ViewTypes.CALENDAR) {
        viewSelectFieldOptions.value = meta
          .value!.columns!.filter(
            (el) =>
              [UITypes.DateTime, UITypes.Date, UITypes.CreatedTime, UITypes.LastModifiedTime].includes(el.uidt) ||
              (el.uidt === UITypes.Formula && (el.colOptions as any)?.parsed_tree?.dataType === FormulaDataTypes.DATE),
          )
          .map((field) => {
            return {
              value: field.id,
              label: field.title,
              uidt: field.uidt,
              col: field,
            }
          })
          .sort((a, b) => {
            const priority = {
              [UITypes.DateTime]: 1,
              [UITypes.Date]: 2,
              [UITypes.Formula]: 3,
              [UITypes.CreatedTime]: 4,
              [UITypes.LastModifiedTime]: 5,
            }

            return (priority[a.uidt] || 6) - (priority[b.uidt] || 6)
          })

        if (viewSelectFieldOptions.value?.length) {
          // take the first option
          if (form.calendar_range.length === 0) {
            form.calendar_range = [
              {
                fk_from_column_id: viewSelectFieldOptions.value[0].value as string,
                fk_to_column_id: null, // for ee only
              },
            ]
          }
        } else {
          // if there is no grouping field column, disable the create button
          isNecessaryColumnsPresent.value = false
        }
      }

      if (props.type === ViewTypes.TIMELINE) {
        viewSelectFieldOptions.value = meta
          .value!.columns!.filter(
            (el) =>
              [UITypes.DateTime, UITypes.Date, UITypes.CreatedTime, UITypes.LastModifiedTime].includes(el.uidt) ||
              (el.uidt === UITypes.Formula && (el.colOptions as any)?.parsed_tree?.dataType === FormulaDataTypes.DATE),
          )
          .map((field) => {
            return {
              value: field.id,
              label: field.title,
              uidt: field.uidt,
              col: field,
            }
          })
          .sort((a, b) => {
            const priority = {
              [UITypes.DateTime]: 1,
              [UITypes.Date]: 2,
              [UITypes.Formula]: 3,
              [UITypes.CreatedTime]: 4,
              [UITypes.LastModifiedTime]: 5,
            }

            return (priority[a.uidt] || 6) - (priority[b.uidt] || 6)
          })

        if (viewSelectFieldOptions.value?.length) {
          // take the first option
          if (form.timeline_range.length === 0) {
            form.timeline_range = [
              {
                fk_from_column_id: viewSelectFieldOptions.value[0].value as string,
                fk_to_column_id: null,
              },
            ]
          }
        } else {
          // if there is no date field column, disable the create button
          isNecessaryColumnsPresent.value = false
        }
      }

      if (props.type === ViewTypes.GANTT) {
        // Auto-pick the per-view DateDependency config (Airtable-style: each
        // Gantt owns its own rule, decoupled from the table-level rule).
        // Priority:
        //   1. If the table has an existing DateDependency rule, use those fields.
        //   2. Else pick the first two date columns (start, end) + first self-link Links field.
        //   3. Else pick just the first date column (milestone-only Gantt).
        const tableDep = (meta.value as any)?.date_dependency
        const cols = meta.value!.columns ?? []
        const dateCols = cols.filter((c: ColumnType) => c.uidt === UITypes.Date || c.uidt === UITypes.DateTime)
        // Auto-pick a self-referencing HM/OM/OO link column as the default
        // dep field. Skip the inverse side (`isLinkInverseSide`) — writes via
        // the inverse store the junction with flipped
        // mm_parent/mm_child relative to the user-facing column, which makes
        // the cell appear on the wrong row in any grid view that displays the
        // canonical column.
        const selfLink = cols.find((c: ColumnType) => {
          if (!isLinksOrLTAR(c)) return false
          if (isLinkInverseSide(c)) return false
          const opts = (c.colOptions as any) ?? {}
          return ['hm', 'om', 'oo'].includes(opts.type) && opts.fk_related_model_id === meta.value!.id
        })

        if (tableDep?.fk_start_date_field_id) {
          form.dependency = {
            fk_start_date_field_id: tableDep.fk_start_date_field_id,
            fk_end_date_field_id: tableDep.fk_end_date_field_id ?? null,
            fk_dependency_linkrow_field_id: tableDep.fk_dependency_linkrow_field_id ?? null,
            dependency_linkrow_role: tableDep.dependency_linkrow_role ?? 'successors',
            dependency_connection_type: tableDep.dependency_connection_type ?? 'end-to-start',
            dependency_buffer_type: tableDep.dependency_buffer_type ?? 'flexible',
            dependency_buffer_days: tableDep.dependency_buffer_days ?? 0,
            include_weekends: tableDep.include_weekends ?? true,
            is_active: true,
          }
        } else if (dateCols.length >= 1) {
          form.dependency = {
            fk_start_date_field_id: dateCols[0].id,
            fk_end_date_field_id: dateCols[1]?.id ?? null,
            fk_dependency_linkrow_field_id: selfLink?.id ?? null,
            dependency_linkrow_role: 'successors',
            dependency_connection_type: 'end-to-start',
            dependency_buffer_type: selfLink ? 'flexible' : 'none',
            dependency_buffer_days: 0,
            include_weekends: true,
            is_active: true,
          }
        } else {
          // No date columns — can't render Gantt. Same disabling pattern as Timeline.
          isNecessaryColumnsPresent.value = false
        }
      }
    } catch (e) {
      console.error(e)
    } finally {
      isMetaLoading.value = false
    }
  }
})

const isCalendarReadonly = (calendarRange?: Array<{ fk_from_column_id: string; fk_to_column_id: string | null }>) => {
  if (!calendarRange) return false
  return calendarRange.some((range) => {
    const column = viewSelectFieldOptions.value?.find((c) => c.value === range?.fk_from_column_id)
    return !column || ![UITypes.DateTime, UITypes.Date].includes(column.uidt)
  })
}

const onValueChange = async () => {
  form.calendar_range = form.calendar_range.map((range, i) => {
    if (i === 0) {
      return {
        fk_from_column_id: range.fk_from_column_id,
        fk_to_column_id: null,
      }
    }
    return range
  })
}

const predictViews = async (): Promise<AiSuggestedViewType[]> => {
  const viewType =
    !isAIViewCreateMode.value && form.type && viewTypeToStringMap[form.type] ? viewTypeToStringMap[form.type] : undefined

  return (await _predictViews(tableId.value, activeTabPredictHistory.value, baseId.value, undefined, viewType, props.sourceId))
    .filter((v: AiSuggestedViewType) => !ncIsArrayIncludes(activeTabPredictedViews.value, v.title, 'title'))
    .map((v: AiSuggestedViewType) => {
      return {
        ...v,
        tab: activeAiTab.value,
        selected: false,
      }
    })
}

const predictMore = async () => {
  calledFunction.value = 'predictMore'

  const predictions = await predictViews()

  if (predictions.length) {
    predictedViews.value.push(...predictions)
    predictHistory.value.push(...predictions)
  } else if (!aiError.value) {
    message.info(`No more auto suggestions were found for ${meta.value?.title || 'the current table'}`)
  }
}

const predictRefresh = async () => {
  calledFunction.value = 'predictRefresh'

  const predictions = await predictViews()

  if (predictions.length) {
    predictedViews.value = [...predictedViews.value.filter((t) => t.tab !== activeAiTab.value), ...predictions]
    predictHistory.value.push(...predictions)
  } else if (!aiError.value) {
    message.info(`No auto suggestions were found for ${meta.value?.title || 'the current table'}`)
  }
  aiModeStep.value = AiStep.pick
}

const onToggleTag = (view: AiSuggestedViewType) => {
  if (
    isAiSaving.value ||
    (!view.selected &&
      (activeTabSelectedViews.value.length >= maxSelectionCount ||
        ncIsArrayIncludes(activeTabSelectedViews.value, view.title, 'title')))
  ) {
    return
  }

  predictedViews.value = predictedViews.value.map((v) => {
    if (v.title === view.title && v.tab === activeAiTab.value) {
      v.selected = !view.selected
    }
    return v
  })
}

const onSelectAll = () => {
  if (activeTabSelectedViews.value.length >= maxSelectionCount) return

  let count = activeTabSelectedViews.value.length

  predictedViews.value = predictedViews.value.map((view) => {
    // Check if the item can be selected
    if (view.tab === activeAiTab.value && !view.selected && count < maxSelectionCount) {
      view.selected = true
      count++
    }
    return view
  })
}

const toggleAiMode = async (from = false) => {
  if (aiMode.value) return

  if (from) {
    $e('c:view:ai:toggle:true')
  }

  formValidator.value?.clearValidate()
  aiError.value = ''

  aiMode.value = true
  aiModeStep.value = AiStep.init
  predictedViews.value = []
  predictHistory.value = []

  if (aiIntegrationAvailable.value) {
    await predictRefresh()
  }
}

const disableAiMode = () => {
  if (isAIViewCreateMode.value) return

  $e('c:view:ai:toggle:false')

  aiMode.value = false
  aiModeStep.value = null
  predictedViews.value = []
  predictHistory.value = []
  activeAiTab.value = AiWizardTabsType.AUTO_SUGGESTIONS

  nextTick(() => {
    inputEl.value?.focus()
    inputEl.value?.select()
  })
}

const fullAuto = async (e) => {
  // Disable full auto mode in mobile mode to avoid unexpected behavior
  if (isMobileMode.value) return

  const target = e.target as HTMLElement
  if (
    !aiIntegrationAvailable.value ||
    !isNecessaryColumnsPresent.value ||
    aiLoading.value ||
    aiError.value ||
    target.closest('button, input, .nc-button, textarea')
  ) {
    return
  }

  if (!aiModeStep.value) {
    await toggleAiMode(true)
  } else if (aiModeStep.value === AiStep.pick && activeTabSelectedViews.value.length === 0) {
    await onSelectAll()
  } else if (aiModeStep.value === AiStep.pick && activeTabSelectedViews.value.length > 0) {
    await onAiEnter()
  }
}

const handleNavigateToIntegrations = () => {
  vModel.value = false

  workspaceStore.navigateToIntegrations(undefined, undefined, {
    categories: 'ai',
  })
}

const handleRefreshOnError = () => {
  switch (calledFunction.value) {
    case 'predictMore':
      return predictMore()
    case 'predictRefresh':
      return predictRefresh()

    default:
  }
}

onBeforeMount(init)

watch(
  () => props.type,
  (newType) => {
    form.type = newType
  },
)

function init() {
  if (props.type === 'AI') {
    toggleAiMode()
  } else {
    form.title = t(`objects.viewType.${typeAlias.value}`)

    if (selectedViewId.value) {
      form.copy_from_id = selectedViewId?.value
      const selectedViewName = views.value.find((v) => v.id === selectedViewId.value)?.title || form.title

      let copyTitle = `${selectedViewName} copy`
      for (let n = 1; isViewTitleTaken(views.value, copyTitle); n++) copyTitle = `${selectedViewName} copy_${n}`
      form.title = copyTitle
    } else {
      const baseTitle = form.title
      for (let n = 1; isViewTitleTaken(views.value, form.title); n++) form.title = `${baseTitle}-${n}`
    }

    nextTick(() => {
      const el = inputEl.value?.$el as HTMLInputElement

      if (el) {
        el.focus()
        el.select()
      }
    })
  }
}

const getPluralName = (name: string) => {
  if (aiMode.value) {
    return `${name}Plural`
  }
  return name
}

watch(activeBaseId, () => {
  if (activeBaseId.value !== props.baseId) {
    vModel.value = false
  }
})
</script>

<template>
  <NcModal
    v-model:visible="vModel"
    class="nc-view-create-modal !top-[22vh]"
    :show-separator="false"
    size="xs"
    height="auto"
    :centered="false"
    nc-modal-class-name="!p-0"
    wrap-class-name="nc-modal-view-create-wrapper"
  >
    <div class="py-5 flex flex-col gap-5" @dblclick.stop="fullAuto">
      <div class="px-5 flex w-full flex-row justify-between items-center">
        <div class="text-subHeading2 flex gap-x-2 items-center text-nc-content-gray-emphasis">
          <GeneralIcon v-if="isAIViewCreateMode" icon="ncAutoAwesome" class="text-nc-content-purple-dark h-5 w-5" />
          <GeneralViewIcon v-else :meta="{ type: form.type }" class="nc-view-icon !text-[20px] !leading-5 max-h-5 max-w-5" />
          <template v-if="form.type === ViewTypes.GRID">
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateGridView') }}
            </template>
            <template v-else>
              {{ $t(`labels.${getPluralName('createGridView')}`) }}
            </template>
          </template>
          <template v-else-if="form.type === ViewTypes.GALLERY">
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateGalleryView') }}
            </template>
            <template v-else>
              {{ $t(`labels.${getPluralName('createGalleryView')}`) }}
            </template>
          </template>
          <template v-else-if="form.type === ViewTypes.FORM">
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateFormView') }}
            </template>
            <template v-else>
              {{ $t(`labels.${getPluralName('createFormView')}`) }}
            </template>
          </template>
          <template v-else-if="form.type === ViewTypes.KANBAN">
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateKanbanView') }}
            </template>
            <template v-else>
              {{ $t(`labels.${getPluralName('createKanbanView')}`) }}
            </template>
          </template>
          <template v-else-if="form.type === ViewTypes.CALENDAR">
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateCalendarView') }}
            </template>
            <template v-else>
              {{ $t(`labels.${getPluralName('createCalendarView')}`) }}
            </template>
          </template>
          <template v-else-if="form.type === ViewTypes.LIST">
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateListView') }}
            </template>
            <template v-else>
              {{ $t(`labels.${getPluralName('createListView')}`) }}
            </template>
          </template>
          <template v-else-if="form.type === ViewTypes.MAP">
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateMapView') }}
            </template>
            <template v-else>
              {{ $t(`labels.${getPluralName('createMapView')}`) }}
            </template>
          </template>
          <template v-else-if="form.type === ViewTypes.TIMELINE">
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateTimelineView') }}
            </template>
            <template v-else>
              {{ $t(`labels.${getPluralName('createTimelineView')}`) }}
            </template>
          </template>
          <template v-else-if="form.type === ViewTypes.GANTT">
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateGanttView') }}
            </template>
            <template v-else>
              {{ $t(`labels.${getPluralName('createGanttView')}`) }}
            </template>
          </template>
          <template v-else-if="form.type === 'AI'">
            {{ $t('labels.createViewUsingAi') }}
          </template>
          <template v-else>
            <template v-if="form.copy_from_id">
              {{ $t('labels.duplicateView') }}
            </template>
            <template v-else>
              {{ $t('labels.createView') }}
            </template>
          </template>
        </div>
        <AiToggleButton
          v-if="!isAIViewCreateMode && isNecessaryColumnsPresent && isAiFeaturesEnabled && kanbanStep === 'details'"
          :ai-mode="aiMode"
          :ai-loading="aiLoading"
          :off-tooltip="`Auto suggest views for ${meta?.title || 'the current table'}`"
          @click="aiMode ? disableAiMode() : toggleAiMode(true)"
        />
      </div>
      <NcForm
        v-if="isNecessaryColumnsPresent"
        ref="formValidator"
        :model="form"
        layout="vertical"
        class="flex flex-col gap-y-5"
        :class="{
          '!px-5': !aiMode,
        }"
      >
        <template v-if="!aiMode && kanbanStep === 'details'">
          <NcFormItem :rules="viewNameRules" name="title" class="relative">
            <NcInput
              ref="inputEl"
              v-model:value="form.title"
              :placeholder="$t('labels.viewName')"
              :maxlength="255"
              autofocus
              class="nc-view-input nc-input-sm nc-input-shadow"
              @keydown.enter="onSubmit"
            />
          </NcFormItem>

          <!-- Personal radio is excluded from lockTypeOptions in CE
               (EE-only concept); Collaborative + Locked remain available
               in both CE and EE. -->
          <div class="flex flex-col gap-1.5 nc-create-view-lock-type">
            <div class="text-[13px] text-nc-content-gray-subtle">{{ $t('labels.whoCanEdit') }}</div>
            <NcRadioGroup
              v-model:value="form.lock_type"
              class="nc-create-view-lock-radio-group !flex flex-wrap gap-y-1.5 items-center justify-between"
            >
              <template v-for="option in lockTypeOptions" :key="option.value">
                <!-- Personal is payment-gated: on unlicensed on-prem / non-Plus cloud,
                     the radio shows an upgrade badge and clicks open the upgrade
                     modal instead of setting lock_type. On a lane base, personal
                     views are disabled — they must be created on the master base. -->
                <NcTooltip
                  v-if="option.value === ViewLockType.Personal && showEEFeatures"
                  :disabled="!option.disabled"
                  :title="$t('tooltip.personalViewDisabledOnEnvironment')"
                >
                  <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_PERSONAL_VIEWS">
                    <template #default="{ click }">
                      <NcRadio
                        :value="option.value"
                        :disabled="option.disabled"
                        :data-testid="`nc-create-view-lock-type-${option.value}`"
                        @click.capture="
                          (e) => {
                            if (!isPersonalViewFeatureEnabled) {
                              e.preventDefault()
                              e.stopPropagation()
                              click(PlanFeatureTypes.FEATURE_PERSONAL_VIEWS)
                            }
                          }
                        "
                      >
                        <span class="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]">
                          <component :is="viewLockIcons[option.value].icon" class="w-3.5 h-3.5 flex-none" />
                          {{ $t(viewLockIcons[option.value].title) }}
                          <!-- show-as-lock renders a compact lock icon when gated
                               and auto-hides when the feature is enabled -->
                          <PaymentUpgradeBadge
                            :feature="PlanFeatureTypes.FEATURE_PERSONAL_VIEWS"
                            :content="
                              $t('upgrade.upgradeToAccessPersonalViewSubtitle', {
                                plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_PERSONAL_VIEWS),
                              })
                            "
                            show-as-lock
                          />
                        </span>
                      </NcRadio>
                    </template>
                  </PaymentUpgradeBadgeProvider>
                </NcTooltip>
                <NcTooltip
                  v-else
                  :disabled="!option.disabled || option.value !== ViewLockType.Locked"
                  :title="$t('tooltip.lockedViewDisabledOnProduction')"
                >
                  <NcRadio
                    :value="option.value"
                    :disabled="option.disabled"
                    :data-testid="`nc-create-view-lock-type-${option.value}`"
                  >
                    <span class="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]">
                      <component :is="viewLockIcons[option.value].icon" class="w-3.5 h-3.5 flex-none" />
                      {{ $t(viewLockIcons[option.value].title) }}
                    </span>
                  </NcRadio>
                </NcTooltip>
              </template>
            </NcRadioGroup>
            <div class="text-[12px] text-nc-content-gray-subtle2 leading-[16px]">
              {{ $t(viewLockIcons[form.lock_type].subtitle) }}
            </div>
          </div>

          <div v-if="isKanbanStepped && kanbanStackSummary" class="flex flex-col gap-1.5 nc-view-create-kanban-stack">
            <div class="text-[13px] text-nc-content-gray-subtle">{{ $t('general.groupingField') }}</div>
            <div class="flex items-center gap-2 pl-3 pr-1 py-1 rounded-lg border-1 border-nc-border-gray-medium">
              <SmartsheetHeaderIcon
                v-if="kanbanStackSummary.column"
                :column="kanbanStackSummary.column"
                class="!mx-0 !w-3.5 !h-3.5 flex-none"
                color="text-nc-content-gray-muted"
              />
              <NcTooltip class="truncate text-sm text-nc-content-gray" show-on-truncate-only>
                <template #title>{{ kanbanStackSummary.label }}</template>
                {{ kanbanStackSummary.label }}
              </NcTooltip>
              <span
                v-if="kanbanStackSummary.isNew"
                class="flex-none text-xs px-1.5 rounded-md bg-nc-bg-brand text-nc-content-brand"
              >
                {{ $t('labels.multiField.newField') }}
              </span>
              <div class="flex-1"></div>
              <NcButton
                size="xsmall"
                type="text"
                class="nc-view-create-kanban-stack-change !text-nc-content-brand"
                @click="kanbanStep = 'stack'"
              >
                {{ $t('general.change') }}
              </NcButton>
            </div>
          </div>

          <NcFormItem
            v-if="form.type === ViewTypes.GALLERY && !form.copy_from_id"
            :label="`${$t('labels.coverImageField')}`"
            name="fk_cover_image_col_id"
          >
            <NcSelect
              v-model:value="form.fk_cover_image_col_id"
              :disabled="isMetaLoading"
              :loading="isMetaLoading"
              dropdown-match-select-width
              show-search
              :not-found-content="$t('placeholder.selectGroupFieldNotFound')"
              :placeholder="$t('placeholder.selectCoverImageField')"
              class="nc-select-shadow w-full nc-gallery-cover-image-field-select"
            >
              <NcSelectOption v-for="option of viewSelectFieldOptions" :key="option.value" :value="option.value">
                <div class="w-full flex gap-2 items-center justify-between" :title="option.label">
                  <div class="flex-1 flex items-center gap-2 max-w-[calc(100%_-_24px)]">
                    <SmartsheetHeaderIcon v-if="option.col" :column="option.col" />

                    <NcTooltip class="flex-1 truncate" show-on-truncate-only>
                      <template #title>
                        {{ option.label }}
                      </template>
                      <template #default>{{ option.label }}</template>
                    </NcTooltip>
                  </div>
                  <GeneralIcon
                    v-if="form.fk_cover_image_col_id === option.value"
                    id="nc-selected-item-icon"
                    icon="check"
                    class="flex-none text-primary w-4 h-4"
                  />
                </div>
              </NcSelectOption>
            </NcSelect>
          </NcFormItem>
          <NcFormItem
            v-if="form.type === ViewTypes.MAP"
            :label="$t('general.geoDataField')"
            :rules="geoDataFieldColumnRules"
            name="fk_geo_data_col_id"
          >
            <NcSelect
              v-model:value="form.fk_geo_data_col_id"
              :disabled="isMetaLoading"
              :loading="isMetaLoading"
              :not-found-content="$t('placeholder.selectGeoFieldNotFound')"
              :options="viewSelectFieldOptions"
              :placeholder="$t('placeholder.selectGeoField')"
              class="nc-select-shadow w-full"
            />
          </NcFormItem>
          <template v-if="form.type === ViewTypes.CALENDAR && !form.copy_from_id">
            <div
              v-for="(range, index) in form.calendar_range"
              :key="`range-${index}`"
              :class="{
                '!gap-2': range.fk_to_column_id === null,
              }"
              class="flex flex-col w-full gap-6"
            >
              <div class="w-full space-y-2">
                <div class="text-[13px] text-nc-content-gray-subtle">
                  {{ $t('labels.organiseBy') }}
                </div>

                <NcSelectBase
                  v-model:value="range.fk_from_column_id"
                  class="nc-select-shadow w-full nc-from-select !rounded-lg"
                  dropdown-class-name="!rounded-lg"
                  show-search
                  :placeholder="$t('placeholder.notSelected')"
                  data-testid="nc-calendar-range-from-field-select"
                  @click.stop
                  @change="onValueChange"
                >
                  <template #suffixIcon><GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" /></template>
                  <NcSelectOption
                    v-for="(option, id) in [...viewSelectFieldOptions!].filter((f) => {
                  // If the fk_from_column_id of first range is Date, then all the other ranges should be Date
                  // If the fk_from_column_id of first range is DateTime, then all the other ranges should be DateTime
                  if (index === 0) return true
                  const firstRange = viewSelectFieldOptions!.find((f) => f.value === form.calendar_range[0].fk_from_column_id)
                  return firstRange?.uidt === f.uidt
                })"
                    :key="id"
                    :value="option.value"
                  >
                    <div class="w-full flex gap-2 items-center justify-between" :title="option.label">
                      <div class="flex items-center gap-2 max-w-[calc(100%_-_20px)]">
                        <SmartsheetHeaderIcon v-if="option.col" :column="option.col" />

                        <NcTooltip class="flex-1 truncate" show-on-truncate-only>
                          <template #title>
                            {{ option.label }}
                          </template>
                          <template #default>{{ option.label }}</template>
                        </NcTooltip>
                      </div>
                      <GeneralIcon
                        v-if="option.value === range.fk_from_column_id"
                        id="nc-selected-item-icon"
                        icon="check"
                        class="flex-none text-primary w-4 h-4"
                      />
                    </div>
                  </NcSelectOption>
                </NcSelectBase>
              </div>
              <PaymentUpgradeBadgeProvider v-if="showEEFeatures" :feature="PlanFeatureTypes.FEATURE_CALENDAR_RANGE">
                <template #default="{ click }">
                  <div class="w-full space-y-2">
                    <NcButton
                      v-if="range.fk_to_column_id === null"
                      size="small"
                      type="text"
                      class="-ml-1.75"
                      @click="click(PlanFeatureTypes.FEATURE_CALENDAR_RANGE, () => (range.fk_to_column_id = undefined))"
                    >
                      <div class="flex items-center gap-2">
                        <component :is="iconMap.plus" class="h-4 w-4" />
                        {{ $t('activity.endDate') }}
                      </div>
                      <PaymentUpgradeBadge
                        class="ml-2"
                        :limit-or-feature="PlanFeatureTypes.FEATURE_CALENDAR_RANGE"
                        :content="
                          $t('upgrade.upgradeToUseCalendarRangeSubtitle', {
                            plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_CALENDAR_RANGE),
                          })
                        "
                        :feature="PlanFeatureTypes.FEATURE_CALENDAR_RANGE"
                      />
                    </NcButton>

                    <template v-else>
                      <div class="flex gap-2 items-center text-nc-content-gray-subtle">
                        {{ $t('activity.withEndDate') }}
                        <PaymentUpgradeBadge
                          :limit-or-feature="PlanFeatureTypes.FEATURE_CALENDAR_RANGE"
                          :content="
                            $t('upgrade.upgradeToUseCalendarRangeSubtitle', {
                              plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_CALENDAR_RANGE),
                            })
                          "
                          :feature="PlanFeatureTypes.FEATURE_CALENDAR_RANGE"
                        />
                      </div>

                      <div class="flex">
                        <NcSelectBase
                          v-model:value="range.fk_to_column_id"
                          class="nc-select-shadow w-full flex-1"
                          allow-clear
                          show-search
                          :disabled="isMetaLoading || blockCalendarRange"
                          :loading="isMetaLoading"
                          :placeholder="$t('placeholder.notSelected')"
                          data-testid="nc-calendar-range-to-field-select"
                          dropdown-class-name="!rounded-lg"
                          @click.stop
                        >
                          <template #suffixIcon><GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" /></template>

                          <NcSelectOption
                            v-for="(option, id) in [...viewSelectFieldOptions].filter((f) => {
                              // If the fk_from_column_id of first range is Date, then all the other ranges should be Date
                              // If the fk_from_column_id of first range is DateTime, then all the other ranges should be DateTime
                              const firstRange = viewSelectFieldOptions.find(
                                (f) => f.value === form.calendar_range[0].fk_from_column_id,
                              )
                              // First ensure the data type matches
                              const dataTypeMatches = firstRange?.uidt === f.uidt && f.value !== range.fk_from_column_id

                              // If no match in data type, return false
                              if (!dataTypeMatches) return false

                              // If first range has a timezone configured, ensure this option has the same timezone
                              const firstRangeColumn = meta?.columns?.find(
                                (c) => c.id === form.calendar_range[0].fk_from_column_id,
                              )
                              const optionColumn = meta?.columns?.find((c) => c.id === f.value)
                              return optionColumn?.meta?.timezone === firstRangeColumn.meta.timezone
                            })"
                            :key="id"
                            :value="option.value"
                          >
                            <div class="w-full flex gap-2 items-center justify-between" :title="option.label">
                              <div class="flex items-center gap-2 max-w-[calc(100%_-_20px)]">
                                <SmartsheetHeaderIcon v-if="option.col" :column="option.col" />

                                <NcTooltip class="flex-1 truncate" show-on-truncate-only>
                                  <template #title>
                                    {{ option.label }}
                                  </template>
                                  <template #default>{{ option.label }}</template>
                                </NcTooltip>
                              </div>
                              <GeneralIcon
                                v-if="option.value === range.fk_from_column_id"
                                id="nc-selected-item-icon"
                                icon="check"
                                class="flex-none text-primary w-4 h-4"
                              />
                            </div>
                          </NcSelectOption>
                        </NcSelectBase>
                      </div>
                      <NcButton
                        v-if="index !== 0"
                        size="small"
                        type="secondary"
                        @click="
                          () => {
                            form.calendar_range = form.calendar_range.filter((_, i) => i !== index)
                          }
                        "
                      >
                        <component :is="iconMap.close" />
                      </NcButton>
                    </template>
                  </div>
                </template>
              </PaymentUpgradeBadgeProvider>
            </div>

            <!--          <NcButton class="mt-2" size="small" type="secondary" @click="addCalendarRange">
            <component :is="iconMap.plus" />
            Add another date field
          </NcButton> -->

            <div
              v-if="isCalendarReadonly(form.calendar_range)"
              class="flex flex-row p-4 border-nc-border-gray-medium border-1 gap-x-4 rounded-lg w-full"
            >
              <div class="text-nc-content-gray-muted flex gap-4">
                <GeneralIcon class="min-w-6 h-6 !text-nc-content-orange-medium" icon="info" />
                <div class="flex flex-col gap-1">
                  <h2 class="font-semibold text-sm mb-0 text-nc-content-gray">{{ $t('labels.calendarIsReadonly') }}</h2>
                  <span class="text-nc-content-gray-muted font-normal text-sm"> {{ $t('msg.info.calendarReadOnly') }}</span>
                </div>
              </div>
            </div>
          </template>
          <template v-if="form.type === ViewTypes.TIMELINE && !form.copy_from_id">
            <div
              v-for="(range, index) in form.timeline_range"
              :key="`timeline-range-${index}`"
              :class="{
                '!gap-2': range.fk_to_column_id === null,
              }"
              class="flex flex-col w-full gap-6"
            >
              <div class="w-full space-y-2">
                <div class="text-[13px] text-nc-content-gray-subtle">
                  {{ $t('labels.organiseBy') }}
                </div>

                <NcSelectBase
                  v-model:value="range.fk_from_column_id"
                  class="nc-select-shadow w-full nc-from-select !rounded-lg"
                  dropdown-class-name="!rounded-lg"
                  show-search
                  :placeholder="$t('placeholder.notSelected')"
                  data-testid="nc-timeline-range-from-field-select"
                  @click.stop
                  @change="onValueChange"
                >
                  <template #suffixIcon><GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" /></template>
                  <NcSelectOption
                    v-for="(option, id) in [...viewSelectFieldOptions!].filter((f) => {
                  // If the fk_from_column_id of first range is Date, then all the other ranges should be Date
                  // If the fk_from_column_id of first range is DateTime, then all the other ranges should be DateTime
                  if (index === 0) return true
                  const firstRange = viewSelectFieldOptions!.find((f) => f.value === form.timeline_range[0].fk_from_column_id)
                  return firstRange?.uidt === f.uidt
                })"
                    :key="id"
                    :value="option.value"
                  >
                    <div class="w-full flex gap-2 items-center justify-between" :title="option.label">
                      <div class="flex items-center gap-2 max-w-[calc(100%_-_20px)]">
                        <SmartsheetHeaderIcon v-if="option.col" :column="option.col" />

                        <NcTooltip class="flex-1 truncate" show-on-truncate-only>
                          <template #title>
                            {{ option.label }}
                          </template>
                          <template #default>{{ option.label }}</template>
                        </NcTooltip>
                      </div>
                      <GeneralIcon
                        v-if="option.value === range.fk_from_column_id"
                        id="nc-selected-item-icon"
                        icon="check"
                        class="flex-none text-primary w-4 h-4"
                      />
                    </div>
                  </NcSelectOption>
                </NcSelectBase>
              </div>
              <div class="w-full space-y-2">
                <NcButton
                  v-if="range.fk_to_column_id === null"
                  size="small"
                  type="text"
                  class="-ml-1.75"
                  @click="range.fk_to_column_id = undefined"
                >
                  <div class="flex items-center gap-2">
                    <component :is="iconMap.plus" class="h-4 w-4" />
                    {{ $t('activity.endDate') }}
                  </div>
                </NcButton>

                <template v-else>
                  <div class="flex gap-2 items-center text-nc-content-gray-subtle">
                    {{ $t('activity.withEndDate') }}
                  </div>

                  <div class="flex">
                    <NcSelectBase
                      v-model:value="range.fk_to_column_id"
                      class="nc-select-shadow w-full flex-1"
                      allow-clear
                      show-search
                      :disabled="isMetaLoading"
                      :loading="isMetaLoading"
                      :placeholder="$t('placeholder.notSelected')"
                      data-testid="nc-timeline-range-to-field-select"
                      dropdown-class-name="!rounded-lg"
                      @click.stop
                    >
                      <template #suffixIcon><GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle" /></template>

                      <NcSelectOption
                        v-for="(option, id) in [...viewSelectFieldOptions].filter((f) => {
                          // If the fk_from_column_id of first range is Date, then all the other ranges should be Date
                          // If the fk_from_column_id of first range is DateTime, then all the other ranges should be DateTime
                          const firstRange = viewSelectFieldOptions.find(
                            (f) => f.value === form.timeline_range[0].fk_from_column_id,
                          )
                          // First ensure the data type matches
                          const dataTypeMatches = firstRange?.uidt === f.uidt && f.value !== range.fk_from_column_id

                          // If no match in data type, return false
                          if (!dataTypeMatches) return false

                          // If first range has a timezone configured, ensure this option has the same timezone
                          const firstRangeColumn = meta?.columns?.find((c) => c.id === form.timeline_range[0].fk_from_column_id)
                          const optionColumn = meta?.columns?.find((c) => c.id === f.value)
                          return optionColumn?.meta?.timezone === firstRangeColumn.meta.timezone
                        })"
                        :key="id"
                        :value="option.value"
                      >
                        <div class="w-full flex gap-2 items-center justify-between" :title="option.label">
                          <div class="flex items-center gap-2 max-w-[calc(100%_-_20px)]">
                            <SmartsheetHeaderIcon v-if="option.col" :column="option.col" />

                            <NcTooltip class="flex-1 truncate" show-on-truncate-only>
                              <template #title>
                                {{ option.label }}
                              </template>
                              <template #default>{{ option.label }}</template>
                            </NcTooltip>
                          </div>
                          <GeneralIcon
                            v-if="option.value === range.fk_from_column_id"
                            id="nc-selected-item-icon"
                            icon="check"
                            class="flex-none text-primary w-4 h-4"
                          />
                        </div>
                      </NcSelectOption>
                    </NcSelectBase>
                  </div>
                  <NcButton
                    v-if="index !== 0"
                    size="small"
                    type="secondary"
                    @click="
                      () => {
                        form.timeline_range = form.timeline_range.filter((_, i) => i !== index)
                      }
                    "
                  >
                    <component :is="iconMap.close" />
                  </NcButton>
                </template>
              </div>
            </div>
          </template>
        </template>
        <DlgViewKanbanStackField
          v-else-if="!aiMode && kanbanStep !== 'details'"
          v-model:step="kanbanStep"
          v-model:field-id="form.fk_grp_col_id"
          v-model:new-field-kind="kanbanNewField.kind"
          v-model:new-field-title="kanbanNewField.title"
          v-model:notify="kanbanNewField.notify"
          v-model:hide-empty-stack="kanbanHideEmptyStack"
          :options="kanbanStackFieldOptions"
          :create-options="kanbanCreateOptions"
          :new-field-title-error="kanbanNewFieldTitleError"
          @back="onKanbanStepBack"
          @submit="onSubmit"
        />
        <template v-else>
          <!-- Ai view wizard  -->
          <div v-if="!aiIntegrationAvailable" class="flex items-center gap-3 px-5 pt-2.5 pb-4.5">
            <GeneralIcon icon="alertTriangleSolid" class="!text-nc-content-orange-medium w-4 h-4" />
            <div class="text-sm text-nc-content-gray-subtle flex-1">{{ $t('title.noAiIntegrationAvailable') }}</div>
          </div>
          <AiWizardTabs v-else v-model:active-tab="activeAiTab">
            <template #AutoSuggestedContent>
              <div class="px-5 pt-5 pb-2 w-full">
                <div v-if="aiError" class="w-full flex items-center gap-3">
                  <GeneralIcon icon="ncInfoSolid" class="flex-none !text-red-700 w-4 h-4" />

                  <NcTooltip class="truncate flex-1 text-sm text-nc-content-gray-subtle" show-on-truncate-only>
                    <template #title>
                      {{ aiError }}
                    </template>
                    {{ aiError }}
                  </NcTooltip>

                  <NcButton size="small" type="text" class="!text-nc-content-brand" @click.stop="handleRefreshOnError">
                    {{ $t('general.refresh') }}
                  </NcButton>
                </div>

                <div v-else-if="aiModeStep === 'init'">
                  <div class="text-nc-content-purple-light text-sm h-7 flex items-center gap-2">
                    <GeneralLoader size="regular" class="!text-nc-content-purple-dark" />

                    <div class="nc-animate-dots">Auto suggesting views for {{ meta?.title }}</div>
                  </div>
                </div>
                <div v-else-if="aiModeStep === 'pick'" class="flex gap-3 items-start w-full">
                  <div class="flex-1 flex gap-2 flex-wrap w-[calc(100%_-_68px)]">
                    <template v-if="activeTabPredictedViews.length">
                      <template v-for="v of activeTabPredictedViews" :key="v.title">
                        <NcTooltip
                          :disabled="!(activeTabSelectedViews.length >= maxSelectionCount || !!v?.description)"
                          class="truncate max-w-full"
                        >
                          <template #title>
                            <div v-if="activeTabSelectedViews.length >= maxSelectionCount" class="w-[150px]">
                              You can only select {{ maxSelectionCount }} views to create at a time.
                            </div>
                            <div v-else>{{ v?.description }}</div>
                          </template>

                          <NcTag
                            class="nc-ai-suggested-tag truncate max-w-full"
                            :class="{
                              'nc-disabled': isAiSaving || (!v.selected && activeTabSelectedViews.length >= maxSelectionCount),
                              'nc-selected': v.selected,
                            }"
                            :disabled="activeTabSelectedViews.length >= maxSelectionCount"
                            @click="onToggleTag(v)"
                          >
                            <div class="flex flex-row items-center gap-2 py-[3px] text-small leading-[18px]">
                              <NcCheckbox
                                :checked="v.selected"
                                theme="ai"
                                class="!-mr-0.5"
                                :disabled="isAiSaving || (!v.selected && activeTabSelectedViews.length >= maxSelectionCount)"
                              />

                              <GeneralViewIcon
                                :meta="{ type: stringToViewTypeMap[v.type] }"
                                :class="{
                                  'opacity-60': isAiSaving || (!v.selected && activeTabSelectedViews.length >= maxSelectionCount),
                                }"
                              />

                              <div class="truncate">{{ v.title }}</div>
                            </div>
                          </NcTag>
                        </NcTooltip>
                      </template>
                    </template>
                    <div v-else class="text-nc-content-gray-subtle2">{{ $t('labels.noData') }}</div>
                  </div>
                  <div class="flex items-center gap-1">
                    <NcTooltip
                      v-if="
                        activeTabPredictHistory.length < activeTabSelectedViews.length
                          ? activeTabPredictHistory.length + activeTabSelectedViews.length < 10
                          : activeTabPredictHistory.length < 10
                      "
                      :title="$t('tooltip.suggestMore')"
                      placement="top"
                    >
                      <NcButton
                        v-e="['a:view:ai:predict-more']"
                        size="xs"
                        class="!px-1"
                        type="text"
                        mobile-size="small"
                        theme="ai"
                        :disabled="isAiSaving"
                        :loading="aiLoading && calledFunction === 'predictMore'"
                        icon-only
                        @click="predictMore"
                      >
                        <template #icon>
                          <GeneralIcon icon="ncPlusAi" class="!text-current" />
                        </template>
                      </NcButton>
                    </NcTooltip>
                    <NcTooltip :title="$t('tooltip.clearAllAndResuggest')" placement="top">
                      <NcButton
                        v-e="['a:view:ai:predict-refresh']"
                        size="xs"
                        mobile-size="small"
                        class="!px-1"
                        type="text"
                        theme="ai"
                        :disabled="isAiSaving"
                        :loading="aiLoading && calledFunction === 'predictRefresh'"
                        @click="predictRefresh"
                      >
                        <template #loadingIcon>
                          <!-- eslint-disable vue/no-lone-template -->
                          <template></template>
                        </template>
                        <GeneralIcon
                          icon="refresh"
                          class="!text-current"
                          :class="{
                            'animate-infinite animate-spin': aiLoading && calledFunction === 'predictRefresh',
                          }"
                        />
                      </NcButton>
                    </NcTooltip>
                  </div>
                </div>
              </div>
            </template>
          </AiWizardTabs>
        </template>
      </NcForm>
      <div v-else-if="!isNecessaryColumnsPresent" class="px-5">
        <div class="flex flex-row p-4 border-nc-border-gray-medium border-1 gap-x-4 rounded-lg w-full">
          <div class="text-nc-content-gray-subtle flex gap-4">
            <GeneralIcon class="min-w-6 h-6 text-nc-content-orange-medium" icon="alertTriangle" />
            <div class="flex flex-col gap-1">
              <h2 class="font-semibold text-sm mb-0 text-nc-content-gray">{{ $t('labels.suitableFieldsNotPresent') }}</h2>
              <span class="text-nc-content-gray-muted font-normal text-sm"> {{ errorMessages[form.type] }}</span>
            </div>
          </div>
        </div>
      </div>

      <NcFormItem v-if="enableDescription && !aiMode && kanbanStep === 'details'" class="!px-5">
        <div class="flex gap-3 text-nc-content-gray h-7 mt-4 mb-1 items-center justify-between">
          <span class="text-[13px]">
            {{ $t('labels.description') }}
          </span>

          <NcButton type="text" class="!h-6 !w-5" size="xsmall" @click="removeDescription">
            <GeneralIcon icon="delete" class="text-nc-content-gray-subtle w-3.5 h-3.5" />
          </NcButton>
        </div>

        <NcTextarea
          ref="descriptionInputEl"
          v-model:value="form.description"
          class="nc-input-sm nc-input-text-area nc-input-shadow px-3 !text-nc-content-gray max-h-[150px] min-h-[100px]"
          hide-details
          data-testid="create-table-title-input"
          :placeholder="$t('msg.info.enterViewDescription')"
        />
      </NcFormItem>

      <div
        class="flex flex-row w-full justify-between gap-x-2 px-5"
        :class="{
          '-mt-2': aiMode,
        }"
      >
        <NcButton
          v-if="!enableDescription && !aiMode && isNecessaryColumnsPresent && kanbanStep === 'details'"
          size="small"
          type="text"
          class="-ml-1.75"
          @click.stop="toggleDescription"
        >
          <div class="flex !text-nc-content-gray-subtle items-center gap-2">
            <GeneralIcon icon="plus" class="h-4 w-4" />

            <span class="first-letter:capitalize hidden sm:inline">
              {{ $t('labels.addDescription') }}
            </span>
            <span class="first-letter:capitalize sm:hidden">
              {{ $t('labels.description') }}
            </span>
          </div>
        </NcButton>
        <div v-else></div>
        <div class="flex gap-2 items-center">
          <NcButton type="secondary" size="small" :disabled="isAiSaving" @click="vModel = false">
            {{ $t('general.cancel') }}
          </NcButton>

          <NcButton
            v-if="!aiMode"
            v-e="[form.copy_from_id ? 'a:view:duplicate' : 'a:view:create']"
            :disabled="!isNecessaryColumnsPresent || isViewCreating || isCreatingStackField || isCreateDisabled"
            :loading="isViewCreating || isCreatingStackField"
            type="primary"
            size="small"
            @click="onSubmit"
          >
            {{ $t('labels.createView') }}
            <template #loading> {{ $t('labels.creatingView') }}</template>
          </NcButton>
          <NcButton
            v-else-if="aiIntegrationAvailable"
            type="primary"
            size="small"
            theme="ai"
            :disabled="activeTabSelectedViews.length === 0 || isAiSaving"
            :loading="isAiSaving"
            @click="onSubmit"
          >
            <div class="flex items-center gap-2 h-5">
              {{
                activeTabSelectedViews.length
                  ? activeTabSelectedViews.length > 1
                    ? $t('labels.createViews_plural', {
                        count: activeTabSelectedViews.length,
                      })
                    : $t('labels.createViews', {
                        count: activeTabSelectedViews.length,
                      })
                  : $t('labels.createView')
              }}
            </div>
            <template #loading> {{ $t('labels.creatingView') }} </template>
          </NcButton>
          <NcTooltip v-else :disabled="!isMobileMode">
            <template #title> {{ $t('tooltip.aiIntegrationNotAvailableOnMobile') }} </template>
            <NcButton type="primary" size="small" :disabled="!!isMobileMode" @click="handleNavigateToIntegrations">
              {{ $t('labels.addAiIntegration') }}
            </NcButton>
          </NcTooltip>
        </div>
      </div>
    </div>
  </NcModal>
</template>

<style lang="scss" scoped>
.nc-input-text-area {
  padding-block: 8px !important;
}
.ant-form-item-required {
  @apply !text-nc-content-gray font-medium;
  &:before {
    @apply !content-[''];
  }
}

.ant-form-item {
  @apply !mb-0;
}

.nc-input-sm {
  @apply !mb-0;
}

// xs (448px) is a touch tight for the Who-can-edit row — bump the cap to
// 512px so three radios fit on one line without the dialog feeling stretched.
.nc-view-create-modal {
  :deep(.nc-modal) {
    width: min(calc(100vw - 32px), 512px) !important;
  }
}

// Who-can-edit radios — all three options on one line where they fit, with compact
// spacing that visually groups icon + label.
.nc-create-view-lock-radio-group {
  :deep(.ant-radio-wrapper) {
    @apply !mr-0 !text-nc-content-gray items-center;
  }
  // centre the radio on its label, not on the text baseline
  :deep(.ant-radio) {
    @apply top-0;
  }
  :deep(.ant-radio-wrapper .ant-radio + span) {
    @apply flex !pl-1.5 xs:!px-1;
  }
}

:deep(.ant-form-item-label > label) {
  @apply !text-sm text-nc-content-gray-subtle flex;

  &.ant-form-item-required:not(.ant-form-item-required-mark-optional)::before {
    @apply content-[''] m-0;
  }
}

.nc-nocoai-footer {
  @apply px-6 py-1 flex items-center gap-2 text-nc-content-purple-dark border-t-1 border-nc-purple-100;

  .nc-nocoai-settings {
    &:not(:disabled) {
      @apply hover:!bg-nc-bg-purple-light;
    }
    &.nc-ai-loading {
      @apply !cursor-wait;
    }
  }
}
.nc-view-ai-mode {
  .nc-view-input {
    &:not(:focus) {
      @apply !rounded-r-none !border-r-0;

      & ~ .nc-view-ai-toggle-btn {
        button {
          @apply !pl-[7px] !z-11 !border-l-1;
        }
      }
    }
  }
}
</style>

<style lang="scss">
.nc-modal-wrapper.nc-modal-view-create-wrapper {
  .ant-modal-content {
    @apply !rounded-xl;
  }
}
:deep(.ant-select) {
  .ant-select-selector {
    @apply !rounded-lg;
  }
}
</style>
