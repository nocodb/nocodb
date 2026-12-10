<script lang="ts" setup>
import { type BaseType, PlanFeatureTypes, PresencePageType, TABLE_META_HIDE_NEW_FIELDS, type TableType } from 'nocodb-sdk'
import type { SidebarTableNode, ViewPageType } from '~/lib/types'

const props = withDefaults(
  defineProps<{
    base: BaseType
    table: SidebarTableNode
    sourceIndex: number
    /** Rendered under a source node rather than at the base root. */
    nested?: boolean
    /** Extra indent when this row sits inside a base-level section, so the
     *  table's view rows step in with it (EE; 0 everywhere else). */
    sectionIndentPx?: number
  }>(),
  { sourceIndex: 0, nested: false, sectionIndentPx: 0 },
)

const { base, table, sourceIndex, nested } = toRefs(props)

const { openTable: _openTable } = useTableNew({
  baseId: base.value.id!,
})

const route = useRoute()

const { isUIAllowed, environmentRestrictionReason } = useRoles()

const { isMobileMode } = useGlobal()

const { isFeatureEnabled } = useBetaFeatureToggle()

const { $e, $api } = useNuxtApp()

const { isMysql, isPg } = useBase()

useTableNew({
  baseId: base.value.id!,
})

const { meta: metaKey, control } = useMagicKeys()

const baseRole = inject(ProjectRoleInj)
provide(SidebarTableInj, table)

// Reaches this table's view rows (Views/Node) so they keep their one-step
// offset from the table when the whole row is nested inside a section.
provide(
  SidebarSectionIndentInj,
  computed(() => props.sectionIndentPx),
)

const { isBookmarkAllowed } = useBookmarks()

const {
  setMenuContext,
  handleTableRename,
  openTableDescriptionDialog: _openTableDescriptionDialog,
  duplicateTable: _duplicateTable,
  tableRenameId,
} = inject(TreeViewInj)!

const { loadViews: _loadViews, onViewsTabChange } = useViewsStore()
const { activeView } = storeToRefs(useViewsStore())
const { isLeftSidebarOpen } = storeToRefs(useSidebarStore())

const { showEEFeatures, showRecordPlanLimitExceededModal, getMinPlanTitleForFeature } = useEeConfig()

// todo: temp
const { baseTables } = storeToRefs(useTablesStore())
const tables = computed(() => baseTables.value.get(base.value.id!) ?? [])

const openedTableId = computed(() => route.params.viewId)

// Resolve from the table itself: inside a section the node renders outside its
// source group, so `sourceIndex` is not the table's source — fall back to it only
// when the table carries no `source_id`.
const source = computed(() => {
  return base.value?.sources?.find((s) => s.id === table.value?.source_id) ?? base.value?.sources?.[sourceIndex.value]
})

/** Root-DB sections are stored with a null source — normalise so the menu asks
 *  for the right group. Keyed on the root source, not index 0 (`baseRootSourceId`). */
const isDefaultSourceTable = computed(() => table.value?.source_id === baseRootSourceId(base.value?.sources))

const isTableDeleteDialogVisible = ref(false)
const isTablePermissionsDialogVisible = ref(false)

const isOptionsOpen = ref(false)

const isCreateViewMenuOpen = ref(false)

const showTableNodeTooltip = ref(true)

const emojiPickerRef = ref<HTMLElement>()

const onChangeIcon = () => {
  isOptionsOpen.value = false
  nextTick(() => {
    emojiPickerRef.value?.querySelector<HTMLElement>('.nc-emoji')?.click()
  })
}

const input = ref<HTMLInputElement>()

/** Is editing the table name enabled */
const isEditing = ref(false)

/** Helper to check if editing was disabled before the view navigation timeout triggers */
const isStopped = ref(false)

const useForm = Form.useForm

const formState = reactive({
  title: '',
})

const validators = computed(() => {
  return {
    title: [
      validateTableName,
      {
        validator: (rule: any, value: any) => {
          return new Promise<void>((resolve, reject) => {
            let tableNameLengthLimit = 255
            if (isMysql(source.value?.id)) {
              tableNameLengthLimit = 64
            } else if (isPg(source.value?.id)) {
              tableNameLengthLimit = 63
            }
            const basePrefix = base?.value?.prefix || ''
            const error = getTableNameLengthError(basePrefix + value, tableNameLengthLimit, isPg(source.value?.id))
            if (error) {
              return reject(new Error(error))
            }
            resolve()
          })
        },
      },
      {
        validator: (rule: any, value: any) => {
          return new Promise<void>((resolve, reject) => {
            if (
              !(tables?.value || []).every(
                (t) => t.id === table.value.id || t.title?.trim().toLowerCase() !== (value?.trim() || '').toLowerCase(),
              )
            ) {
              return reject(new Error('Duplicate table alias'))
            }
            resolve()
          })
        },
      },
    ],
  }
})

const { validate } = useForm(formState, validators)

const setIcon = async (icon: string, table: TableType) => {
  try {
    table.meta = {
      ...((table.meta as object) || {}),
      icon,
    }
    const index = tables.value.findIndex((t) => t.id === table.id)

    if (index !== -1) {
      tables.value[index] = { ...table }
    }

    await $api.internal.postOperation(
      table.fk_workspace_id!,
      table.base_id!,
      {
        operation: 'tableUpdate',
        tableId: table.id as string,
      },
      {
        meta: table.meta,
      },
    )

    $e('a:table:icon:navdraw', { icon })
  } catch (e) {
    message.error(await extractSdkResponseErrorMsg(e))
  }
}

const hideNewFieldsOverride = ref<boolean>()

const isHideNewFieldsOn = computed(
  () => hideNewFieldsOverride.value ?? !!parseProp(table.value?.meta)?.[TABLE_META_HIDE_NEW_FIELDS],
)

const isSavingHideNewFields = ref(false)

async function onToggleHideNewFields() {
  if (!table.value?.id || isSavingHideNewFields.value) return

  const tableId = table.value.id
  const baseId = table.value.base_id!
  const isOn = !isHideNewFieldsOn.value
  const meta = { ...parseProp(table.value.meta), [TABLE_META_HIDE_NEW_FIELDS]: isOn }

  isSavingHideNewFields.value = true
  hideNewFieldsOverride.value = isOn
  try {
    await $api.internal.postOperation(table.value.fk_workspace_id!, baseId, { operation: 'tableUpdate', tableId }, { meta })
    baseTables.value.set(
      baseId,
      (baseTables.value.get(baseId) ?? []).map((t) => (t.id === tableId ? { ...t, meta } : t)),
    )
    $e('c:table:hide-new-fields:toggle', { enabled: isOn })
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    hideNewFieldsOverride.value = undefined
    isSavingHideNewFields.value = false
  }
}

// Todo: temp

const { isSharedBase } = useBase()
// const isMultiBase = computed(() => base.sources && base.sources.length > 1)

const canUserEditEmote = computed(() => {
  return isUIAllowed('tableIconEdit', { roles: baseRole?.value })
})

const isExpanded = ref(false)
const isLoading = ref(false)

const onExpand = async () => {
  if (isExpanded.value) {
    isExpanded.value = false
    return
  }

  isLoading.value = true
  try {
    await _loadViews({ tableId: table.value?.id as string, baseId: base.value.id!, ignoreLoading: true })
  } catch (e) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    isLoading.value = false
    isExpanded.value = true
  }
}

const onOpenTable = async (e?: MouseEvent) => {
  if (isEditing.value || isStopped.value) return

  if (isNewTabClick(e) || (isMac() ? metaKey.value : control.value)) {
    try {
      await _openTable(table.value, true)
    } catch (e: any) {
      message.error(await extractSdkResponseErrorMsg(e))
    }
    return
  }

  isLoading.value = true
  try {
    await _openTable(table.value)

    if (isMobileMode.value || isPhoneLandscapeViewport()) {
      isLeftSidebarOpen.value = false
    }
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    isLoading.value = false
    isExpanded.value = true
  }
}

watch(
  () => activeView.value?.id,
  () => {
    if (!activeView.value) return

    if (activeView.value?.fk_model_id === table.value?.id) {
      isExpanded.value = true
    }
  },
  {
    immediate: true,
  },
)

const duplicateTable = (table: SidebarTableNode) => {
  isOptionsOpen.value = false

  if (showRecordPlanLimitExceededModal()) return

  _duplicateTable(table)
}

const focusInput = () => {
  setTimeout(() => {
    input.value?.focus()
    input.value?.select()
  })
}

const onRenameMenuClick = (table: SidebarTableNode) => {
  if (isMobileMode.value || !isUIAllowed('tableRename', { roles: baseRole?.value, source: source.value })) return

  isOptionsOpen.value = false

  if (!isEditing.value) {
    isEditing.value = true
    formState.title = table.title

    nextTick(() => {
      focusInput()
    })
  }
}

watch(
  tableRenameId,
  (n, o) => {
    if (n === o) return

    if (n && `${table.value.id}:${source.value?.id}` === tableRenameId.value) {
      onRenameMenuClick(table.value)
    } else {
      isEditing.value = false
      onCancel()
    }
  },
  { immediate: true },
)

const openTableDescriptionDialog = (table: SidebarTableNode) => {
  isOptionsOpen.value = false
  _openTableDescriptionDialog(table)
}

const deleteTable = () => {
  isOptionsOpen.value = false
  isTableDeleteDialogVisible.value = true
}

async function onPermissions(_table: SidebarTableNode) {
  isOptionsOpen.value = false

  isTablePermissionsDialogVisible.value = true
}

// RLS / Date Dependencies open in the table Tools shell. The shell is
// route-driven, so land on this table's default view first when it isn't the
// active one, then switch the slug.
async function openTableTool(slug: ViewPageType) {
  isOptionsOpen.value = false

  if (activeView.value?.fk_model_id !== table.value.id) {
    // openTable(table, cmdOrCtrl, navigate) — the second arg is the new-tab flag, keep it false.
    await _openTable(table.value)
    // The slug is pushed off activeView; wait until it is this table's view, not the previous one.
    await until(() => activeView.value?.fk_model_id === table.value.id).toBeTruthy({ timeout: 10000 })

    // `toBeTruthy` resolves rather than throws on timeout, so re-check instead
    // of opening the shell for whichever table is still active.
    if (activeView.value?.fk_model_id !== table.value.id) return
  }

  await onViewsTabChange(slug)
}

// Fire-and-forget from the menu; surface failures instead of an unhandled rejection.
async function onRowLevelSecurity() {
  try {
    await openTableTool('rls')
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  }
}

async function onDateDependency() {
  try {
    await openTableTool('dates')
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  }
}

/** Cancel renaming view */
function onCancel() {
  if (!isEditing.value) return

  onStopEdit()
}

/** Stop editing view name, timeout makes sure that view navigation (click trigger) does not pick up before stop is done */
function onStopEdit() {
  isStopped.value = true
  isEditing.value = false
  formState.title = ''
  tableRenameId.value = ''

  setTimeout(() => {
    isStopped.value = false
  }, 250)
}

/** Handle keydown on input field */
function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    onKeyEsc(event)
  } else if (event.key === 'Enter') {
    onKeyEnter(event)
  }
}

/** Rename view when enter is pressed */
function onKeyEnter(event: KeyboardEvent) {
  // Ignore the Enter that confirms an IME (Chinese/Japanese/Korean etc.) candidate --
  // it must not be treated as "confirm rename" while the user is still composing input.
  if (isComposingKeyEvent(event)) return

  event.stopImmediatePropagation()
  event.preventDefault()

  onRename()
}

/** Disable renaming view when escape is pressed */
function onKeyEsc(event: KeyboardEvent) {
  event.stopImmediatePropagation()
  event.preventDefault()

  onCancel()
}

onKeyStroke('Enter', (event) => {
  if (isEditing.value) {
    onKeyEnter(event)
  }
})

const validateTitle = async () => {
  try {
    await validate()
    return true
  } catch (e: any) {
    console.log('e', e)
    const errMsg = e.errorFields?.[0]?.errors?.[0]

    if (errMsg) {
      message.error(errMsg)
    }
  }
}

/** Rename a table */
async function onRename() {
  if (!isEditing.value) return

  if (!formState.title?.trim() || table.value.title === formState.title) {
    onCancel()
    return
  }

  const isValid = await validateTitle()

  if (!isValid) {
    onCancel()
    return
  }

  const originalTitle = table.value.title

  table.value.title = formState.title.trim() || ''

  const updateTitle = (title: string) => {
    table.value.title = title
  }

  handleTableRename(table.value, formState.title, originalTitle, updateTitle)

  onStopEdit()

  onCancel()
}

const restrictionReasons = computed(() => {
  return {
    tableRename: environmentRestrictionReason('tableRename', { roles: baseRole?.value, source: source.value }),
    tableDescriptionEdit: environmentRestrictionReason('tableDescriptionEdit', { roles: baseRole?.value, source: source.value }),
    tableDuplicate:
      source.value?.is_meta || source.value?.is_local
        ? environmentRestrictionReason('tableDuplicate', { source: source.value })
        : null,
    tablePermission:
      isEeUI && table.value?.type === 'table' && showEEFeatures.value
        ? environmentRestrictionReason('tablePermission', { roles: baseRole?.value, source: source.value })
        : null,
    tableRowLevelSecurity:
      isEeUI && table.value?.type === 'table' && showEEFeatures.value
        ? environmentRestrictionReason('rlsManage', { roles: baseRole?.value, source: source.value })
        : null,
    tableDelete: environmentRestrictionReason('tableDelete', { roles: baseRole?.value, source: source.value }),
  }
})

const tableIconEditReason = computed(() =>
  environmentRestrictionReason('tableIconEdit', { roles: baseRole?.value, source: source.value }),
)

const enabledOptions = computed(() => {
  return {
    tableRename:
      isUIAllowed('tableRename', { roles: baseRole?.value, source: source.value }) || !!restrictionReasons.value.tableRename,
    tableDescriptionEdit:
      isUIAllowed('tableDescriptionEdit', { roles: baseRole?.value, source: source.value }) ||
      !!restrictionReasons.value.tableDescriptionEdit,
    tableDuplicate:
      (isUIAllowed('tableDuplicate', {
        source: source.value,
      }) &&
        (source.value?.is_meta || source.value?.is_local)) ||
      !!restrictionReasons.value.tableDuplicate,
    tablePermission:
      (isEeUI &&
        table.value?.type === 'table' &&
        isUIAllowed('tablePermission', { roles: baseRole?.value, source: source.value }) &&
        showEEFeatures.value) ||
      !!restrictionReasons.value.tablePermission,
    tableRowLevelSecurity:
      (isEeUI &&
        table.value?.type === 'table' &&
        isUIAllowed('rlsManage', { roles: baseRole?.value, source: source.value }) &&
        showEEFeatures.value) ||
      !!restrictionReasons.value.tableRowLevelSecurity,
    tableDateDependency:
      isEeUI &&
      table.value?.type === 'table' &&
      isUIAllowed('dateDependencyManage', { roles: baseRole?.value, source: source.value }) &&
      showEEFeatures.value,
    tableDelete:
      isUIAllowed('tableDelete', { roles: baseRole?.value, source: source.value }) || !!restrictionReasons.value.tableDelete,
  }
})

const isMmTable = computed(() => !!table.value?.mm)
</script>

<template>
  <div
    class="nc-tree-item nc-table-node-wrapper text-sm select-none w-full bg-inherit"
    :data-order="table.order"
    :data-id="table.id"
    :data-table-id="table.id"
    :class="[`nc-base-tree-tbl nc-base-tree-tbl-${toSafeClassName(table.title)}`]"
    :data-active="openedTableId === table.id"
  >
    <div class="flex items-center py-0.5">
      <NcTooltip
        :tooltip-style="{ width: '260px', zIndex: '1049' }"
        :overlay-inner-style="{ width: '260px' }"
        :mouse-enter-delay="0.5"
        class="w-full"
        trigger="hover"
        placement="right"
        :disabled="!table?.synced || isEditing || isOptionsOpen || isCreateViewMenuOpen || !showTableNodeTooltip || isMobileMode"
      >
        <template #title>
          <DashboardTreeViewTableSyncStatusBadge :table="table" />
        </template>
        <div
          v-e="['a:table:open']"
          class="flex-none flex-1 table-context flex items-center gap-1 h-full nc-tree-item-inner nc-sidebar-node pr-0.75 mb-0.25 rounded-md h-7 w-full group cursor-pointer hover:bg-nc-bg-gray-medium text-bodyDefaultSm font-medium"
          :class="{
            'hover:bg-nc-bg-gray-medium': openedTableId !== table.id,
            'pl-8 rtl:(pr-8 pl-0.75)': nested,
            'pl-2 xs:(pl-2) rtl:(pr-2 pl-0.75) rtl:xs:(pr-2 pl-0.75)': !nested,
          }"
          :data-testid="`nc-tbl-side-node-${table.title}`"
          @contextmenu="setMenuContext('table', table)"
          @click="onOpenTable"
          @auxclick.middle="onOpenTable"
        >
          <div class="flex flex-row h-full items-center">
            <div class="flex w-auto" :data-testid="`tree-view-table-draggable-handle-${table.title}`">
              <GeneralLoader v-if="table.isViewsLoading" class="flex items-center w-6 h-full !text-nc-content-gray-subtle2" />
              <!-- Mobile: plain chevron before icon -->
              <div
                v-if="!table.isViewsLoading"
                class="hidden !xs:(flex items-center justify-center) -ml-1 w-6 h-6 flex-none cursor-pointer"
                @click.stop="onExpand"
              >
                <GeneralIcon
                  icon="chevronRight"
                  class="transform transition-transform duration-200 !text-nc-content-gray-subtle2 text-[16px]"
                  :class="{ '!rotate-90': isExpanded }"
                />
              </div>
              <div v-if="!table.isViewsLoading" class="flex items-center nc-table-icon-wrapper min-w-6 h-6 relative" @click.stop>
                <!-- Desktop: combo chevron overlay -->
                <NcButton
                  v-e="['c:table:toggle-expand']"
                  type="text"
                  size="xxsmall"
                  class="nc-table-chevron-btn !absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 z-10 text-nc-content-gray-subtle2 hover:text-nc-content-gray !rounded-md !xs:hidden"
                  :aria-label="isExpanded ? $t('general.collapse') : $t('general.expand')"
                  @click.stop="onExpand"
                >
                  <GeneralIcon
                    icon="chevronRight"
                    class="cursor-pointer transform transition-transform duration-200 !text-current text-[16px]"
                    :class="{ '!rotate-90': isExpanded }"
                  />
                </NcButton>

                <!-- Table icon/emoji (hidden on hover, replaced by chevron).
                   pointer-events-none is intentional — icon changes are triggered via the
                   "Change Icon" context menu item which programmatically opens the picker. -->
                <div
                  ref="emojiPickerRef"
                  v-e="['c:table:emoji-picker']"
                  class="flex items-center group-hover:opacity-0 xs:group-hover:opacity-100 transition-opacity duration-150 pointer-events-none"
                >
                  <LazyGeneralEmojiPicker
                    :key="table.meta?.icon"
                    :emoji="table.meta?.icon"
                    size="small"
                    :readonly="!canUserEditEmote || isMobileMode"
                    @emoji-selected="setIcon($event, table)"
                  >
                    <template #default>
                      <component
                        :is="iconMap.ncZap"
                        v-if="table?.synced"
                        class="nc-table-icon w-4 text-sm !text-nc-content-gray-muted"
                      />

                      <component
                        :is="iconMap.table"
                        v-else-if="table.type === 'table'"
                        class="nc-table-icon w-4 text-sm !text-nc-content-gray-muted"
                      />

                      <MdiEye v-else class="nc-table-iconflex w-5 text-sm !text-nc-content-gray-muted" />
                    </template>
                  </LazyGeneralEmojiPicker>
                </div>
              </div>
            </div>
          </div>
          <a-form v-if="isEditing" :model="formState" name="rename-table-form" class="w-full" @finish.prevent>
            <a-input
              ref="input"
              v-model:value="formState.title"
              class="!bg-transparent !pr-1.5 !flex-1 mr-4 !rounded-md !h-6 animate-sidebar-node-input-padding"
              :style="{
                fontWeight: 'inherit',
              }"
              @blur="onRename"
              @keydown.stop="onKeyDown($event)"
            />
          </a-form>
          <NcTooltip
            v-else
            class="nc-tbl-title nc-sidebar-node-title text-ellipsis overflow-hidden select-none !flex-1"
            show-on-truncate-only
          >
            <template #title>{{ table.title }}</template>
            <span
              :class="openedTableId === table.id ? 'text-nc-content-gray' : 'text-nc-content-gray-subtle'"
              :data-testid="`nc-tbl-title-${table.title}`"
              :style="{ wordBreak: 'keep-all', whiteSpace: 'nowrap', display: 'inline' }"
              @dblclick.stop="onRenameMenuClick(table)"
            >
              {{ table.title }}
            </span>
          </NcTooltip>
          <DashboardTreeViewPresenceAvatars
            v-if="isEeUI && !isEditing"
            :resource-id="table.id"
            :page-type="PresencePageType.TABLE"
          />
          <div
            v-if="!isEditing"
            class="flex items-center"
            @mouseenter="showTableNodeTooltip = false"
            @mouseleave="showTableNodeTooltip = true"
          >
            <NcTooltip v-if="table.description?.length" overlay-class-name="nc-tooltip-scrollable" placement="bottom">
              <template #title>
                <div class="whitespace-pre-wrap break-words">{{ table.description }}</div>
              </template>

              <NcButton type="text" class="!hover:bg-transparent" size="xsmall">
                <GeneralIcon
                  icon="info"
                  class="!w-3.5 !h-3.5 nc-info-icon group-hover:opacity-100 text-nc-content-gray-subtle2 opacity-0"
                />
              </NcButton>
            </NcTooltip>

            <NcDropdown v-model:visible="isOptionsOpen" :trigger="['click']" @click.stop>
              <NcButton
                v-e="['c:table:option']"
                class="nc-sidebar-node-btn nc-tbl-context-menu text-nc-content-gray-subtle hover:text-nc-content-gray"
                :class="{
                  '!opacity-100 !inline-block': isOptionsOpen || isCreateViewMenuOpen,
                }"
                data-testid="nc-sidebar-table-context-menu"
                type="text"
                size="xxsmall"
                @click.stop
              >
                <MdiDotsHorizontal class="!text-current" />
              </NcButton>

              <template #overlay>
                <NcMenu class="!min-w-62.5" :data-testid="`sidebar-table-context-menu-list-${table.title}`" variant="small">
                  <NcMenuItemCopyId
                    v-if="table"
                    :id="table.id"
                    :tooltip="$t('labels.clickToCopyTableID')"
                    :label="
                      $t('labels.tableIdColon', {
                        tableId: table.id,
                      })
                    "
                    :data-testid="`sidebar-table-copy-id-${table.title}`"
                  />

                  <template
                    v-if="
                      !isSharedBase &&
                      (enabledOptions.tableRename ||
                        enabledOptions.tableDescriptionEdit ||
                        enabledOptions.tableDuplicate ||
                        enabledOptions.tablePermission)
                    "
                  >
                    <NcDivider v-if="enabledOptions.tableRename || enabledOptions.tableDuplicate" />
                    <NcTooltip
                      v-if="enabledOptions.tableRename"
                      :title="restrictionReasons.tableRename ? $t(restrictionReasons.tableRename) : ''"
                      :disabled="!restrictionReasons.tableRename"
                    >
                      <NcMenuItem
                        :data-testid="`sidebar-table-rename-${table.title}`"
                        class="nc-table-rename"
                        :disabled="!!restrictionReasons.tableRename"
                        @click="onRenameMenuClick(table)"
                      >
                        <div v-e="['c:table:rename']" class="flex gap-2 items-center">
                          <GeneralIcon icon="rename" class="opacity-80" />
                          {{ $t('general.rename') }} {{ $t('objects.table').toLowerCase() }}
                        </div>
                      </NcMenuItem>
                    </NcTooltip>

                    <NcTooltip :title="tableIconEditReason ? $t(tableIconEditReason) : ''" :disabled="!tableIconEditReason">
                      <NcMenuItemChangeIcon
                        v-e="['c:table:change-icon']"
                        :disabled="!!(!canUserEditEmote || isMobileMode || tableIconEditReason)"
                        :data-testid="`sidebar-table-change-icon-${table.title}`"
                        @change-icon="onChangeIcon"
                      />
                    </NcTooltip>

                    <NcTooltip
                      v-if="enabledOptions.tableDuplicate"
                      :title="restrictionReasons.tableDuplicate ? $t(restrictionReasons.tableDuplicate) : ''"
                      :disabled="!restrictionReasons.tableDuplicate"
                    >
                      <NcMenuItem
                        :data-testid="`sidebar-table-duplicate-${table.title}`"
                        :disabled="!!restrictionReasons.tableDuplicate"
                        @click="duplicateTable(table)"
                      >
                        <div v-e="['c:table:duplicate']" class="flex-1 flex gap-2 items-center">
                          <GeneralIcon icon="duplicate" class="opacity-80" />
                          {{ $t('general.duplicate') }} {{ $t('objects.table').toLowerCase() }}
                        </div>
                      </NcMenuItem>
                    </NcTooltip>

                    <!-- Move to a section of this table's own source (EE) -->
                    <DashboardTreeViewDataMoveToSectionMenu
                      v-if="isEeUI && table.id && base.id"
                      :entity-id="table.id"
                      entity-type="table"
                      :base-id="base.id"
                      :source-id="isDefaultSourceTable ? null : table.source_id"
                      :current-section-id="table.fk_base_section_id ?? null"
                      :order="table.order"
                      @close-modal="isOptionsOpen = false"
                    />
                    <template v-if="canUserEditEmote && table.type === 'table' && isFeatureEnabled(FEATURE_FLAG.HIDE_NEW_FIELDS)">
                      <NcDivider />
                      <NcTooltip :title="tableIconEditReason ? $t(tableIconEditReason) : ''" :disabled="!tableIconEditReason">
                        <NcMenuItem
                          :data-testid="`sidebar-table-hide-new-fields-${table.title}`"
                          class="nc-table-hide-new-fields !h-auto !py-2"
                          :disabled="!!(isSavingHideNewFields || isMobileMode || tableIconEditReason)"
                          @click="onToggleHideNewFields"
                        >
                          <div class="flex gap-2 items-start w-full">
                            <GeneralIcon icon="eyeSlash" class="opacity-80 mt-0.5" />
                            <div class="flex-1 flex flex-col gap-0.5">
                              <span>{{ $t('title.hideNewFieldsInAllViews') }}</span>
                              <span class="max-w-52 text-bodySm text-nc-content-gray-subtle2 !whitespace-normal !leading-4">
                                {{ $t('tooltip.hideNewFields') }}
                              </span>
                            </div>
                            <NcSwitch :checked="isHideNewFieldsOn" size="xsmall" class="pointer-events-none mt-0.5" />
                          </div>
                        </NcMenuItem>
                      </NcTooltip>
                    </template>
                    <NcDivider />

                    <NcTooltip
                      v-if="enabledOptions.tableDescriptionEdit"
                      :title="restrictionReasons.tableDescriptionEdit ? $t(restrictionReasons.tableDescriptionEdit) : ''"
                      :disabled="!restrictionReasons.tableDescriptionEdit"
                    >
                      <NcMenuItem
                        :data-testid="`sidebar-table-description-${table.title}`"
                        class="nc-table-description"
                        :disabled="!!restrictionReasons.tableDescriptionEdit"
                        @click="openTableDescriptionDialog(table)"
                      >
                        <div v-e="['c:table:update-description']" class="flex gap-2 items-center">
                          <GeneralIcon icon="ncAlignLeft" class="opacity-80" />
                          {{ $t('labels.editTableDescription') }}
                        </div>
                      </NcMenuItem>
                    </NcTooltip>
                    <NcTooltip
                      v-if="enabledOptions.tablePermission"
                      :title="restrictionReasons.tablePermission ? $t(restrictionReasons.tablePermission) : ''"
                      :disabled="!restrictionReasons.tablePermission"
                    >
                      <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_TABLE_AND_FIELD_PERMISSIONS">
                        <template #default="{ click }">
                          <NcMenuItem
                            :data-testid="`sidebar-table-permissions-${table.title}`"
                            class="nc-table-permissions"
                            :disabled="!!restrictionReasons.tablePermission"
                            @click="
                              click(PlanFeatureTypes.FEATURE_TABLE_AND_FIELD_PERMISSIONS, () => {
                                onPermissions(table)
                              })
                            "
                          >
                            <div v-e="['c:table:permissions']" class="flex gap-2 items-center w-full">
                              <GeneralIcon icon="ncLock" class="opacity-80" />
                              <div class="flex-1">
                                {{ $t('title.editTablePermissions') }}
                              </div>

                              <LazyPaymentUpgradeBadge
                                :feature="PlanFeatureTypes.FEATURE_TABLE_AND_FIELD_PERMISSIONS"
                                :title="$t('upgrade.upgradeToUseTableAndFieldPermissions')"
                                :content="
                                  $t('upgrade.upgradeToUseTableAndFieldPermissionsSubtitle', {
                                    plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_TABLE_AND_FIELD_PERMISSIONS),
                                  })
                                "
                                :on-click-callback="() => (isOptionsOpen = false)"
                                show-as-lock
                              />
                            </div>
                          </NcMenuItem>
                        </template>
                      </PaymentUpgradeBadgeProvider>
                    </NcTooltip>
                    <NcTooltip
                      v-if="enabledOptions.tableRowLevelSecurity"
                      :title="restrictionReasons.tableRowLevelSecurity ? $t(restrictionReasons.tableRowLevelSecurity) : ''"
                      :disabled="!restrictionReasons.tableRowLevelSecurity"
                    >
                      <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_RLS">
                        <template #default="{ click }">
                          <NcMenuItem
                            :data-testid="`sidebar-table-rls-${table.title}`"
                            class="nc-table-rls"
                            :disabled="!!restrictionReasons.tableRowLevelSecurity"
                            @click="click(PlanFeatureTypes.FEATURE_RLS, onRowLevelSecurity)"
                          >
                            <div v-e="['c:table:rls']" class="flex gap-2 items-center w-full">
                              <GeneralIcon icon="ncShield" class="opacity-80" />
                              <div class="flex-1">{{ $t('objects.permissions.rlsPolicy.rowLevelSecurity') }}</div>

                              <LazyPaymentUpgradeBadge
                                :feature="PlanFeatureTypes.FEATURE_RLS"
                                remove-click
                                show-as-lock
                                :title="$t('upgrade.upgradeToUseRls')"
                                :content="
                                  $t('upgrade.upgradeToUseRlsSubtitle', {
                                    plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_RLS),
                                  })
                                "
                                :on-click-callback="() => (isOptionsOpen = false)"
                              />
                            </div>
                          </NcMenuItem>
                        </template>
                      </PaymentUpgradeBadgeProvider>
                    </NcTooltip>
                    <PaymentUpgradeBadgeProvider
                      v-if="enabledOptions.tableDateDependency"
                      :feature="PlanFeatureTypes.FEATURE_DATE_DEPENDENCY"
                    >
                      <template #default="{ click }">
                        <NcMenuItem
                          :data-testid="`sidebar-table-date-dependency-${table.title}`"
                          class="nc-table-date-dependency"
                          @click="click(PlanFeatureTypes.FEATURE_DATE_DEPENDENCY, onDateDependency)"
                        >
                          <div v-e="['c:table:date-dependency']" class="flex gap-2 items-center w-full">
                            <GeneralIcon icon="ncCalendar" class="opacity-80" />
                            <div class="flex-1">{{ $t('labels.dateDependency.title') }}</div>
                            <LazyPaymentUpgradeBadge
                              :feature="PlanFeatureTypes.FEATURE_DATE_DEPENDENCY"
                              :title="$t('upgrade.upgradeToUseDateDependency')"
                              :content="$t('upgrade.upgradeToUseDateDependencySubtitle')"
                              show-as-lock
                              :on-click-callback="() => (isOptionsOpen = false)"
                            />
                          </div>
                        </NcMenuItem>
                      </template>
                    </PaymentUpgradeBadgeProvider>
                  </template>
                  <NcDivider v-else-if="isEeUI && isBookmarkAllowed" />

                  <BookmarksMenuAction
                    v-if="isEeUI"
                    target-type="table"
                    :target-id="table.id!"
                    :meta="{ workspace_id: table.fk_workspace_id, base_id: table.base_id }"
                    @close="isOptionsOpen = false"
                  />

                  <DashboardTreeViewTableSyncMenuOptions
                    v-if="isEeUI && table.synced"
                    :base-id="table.base_id!"
                    :table="table"
                    @close="isOptionsOpen = false"
                  />
                  <template v-if="enabledOptions.tableDelete && !table.synced">
                    <NcDivider />
                    <NcTooltip
                      :disabled="!restrictionReasons.tableDelete && !isMmTable"
                      :title="
                        restrictionReasons.tableDelete
                          ? $t(restrictionReasons.tableDelete)
                          : $t('tooltip.deleteNotSupportedOnJunctionTable')
                      "
                      placement="right"
                    >
                      <NcMenuItem
                        :data-testid="`sidebar-table-delete-${table.title}`"
                        class="nc-table-delete"
                        danger
                        :disabled="!!restrictionReasons.tableDelete || isMmTable"
                        @click="deleteTable"
                      >
                        <div v-e="['c:table:delete']" class="flex gap-2 items-center">
                          <GeneralIcon icon="delete" />
                          {{ $t('general.delete') }} {{ $t('objects.table').toLowerCase() }}
                        </div>
                      </NcMenuItem>
                    </NcTooltip>
                  </template>
                </NcMenu>
              </template>
            </NcDropdown>

            <DashboardTreeViewCreateViewBtn
              v-if="!isSharedBase && isUIAllowed('viewCreateOrEdit')"
              :align-left-level="undefined"
              :source="source"
              placement="bottomRight"
              @visible-change="isCreateViewMenuOpen = $event"
            >
              <NcButton
                v-e="['c:table:create-view']"
                type="text"
                size="xxsmall"
                class="nc-sidebar-node-btn nc-sidebar-expand text-nc-content-gray-subtle2 hover:text-nc-content-gray"
                :class="{
                  '!opacity-100 !visible': isOptionsOpen || isCreateViewMenuOpen,
                }"
                data-testid="nc-sidebar-table-create-view-btn"
                :aria-label="$t('labels.createView')"
                @click.stop
              >
                <NcTooltip :title="$t('activity.createView')" hide-on-click :placement="isMobileMode ? 'topRight' : undefined">
                  <GeneralIcon icon="plus" class="!text-current text-[16px]" />
                </NcTooltip>
              </NcButton>
            </DashboardTreeViewCreateViewBtn>
          </div>
        </div>
      </NcTooltip>
    </div>
    <DlgTableDelete
      v-if="table.id && base?.id"
      v-model:visible="isTableDeleteDialogVisible"
      :table-id="table.id"
      :base-id="base.id"
    />
    <DlgTablePermissions
      v-if="table.id && isEeUI"
      v-model:visible="isTablePermissionsDialogVisible"
      :table-id="table.id"
      :title="table.title"
    />
    <DashboardTreeViewViews v-if="isExpanded" />
  </div>
</template>

<style scoped lang="scss">
.nc-tree-item {
  @apply relative after:(pointer-events-none content-[''] rounded absolute top-0 left-0  w-full h-full right-0 !bg-current transition duration-100 opacity-0);
}

.nc-tree-item svg {
  &:not(.nc-info-icon):not(.nc-table-icon):not(.nc-view-icon):not(.nc-script-icon):not(.nc-dashboard-icon):not(
      .nc-workflow-icon
    ) {
    @apply text-primary/60;
  }
}

:deep(.nc-menu-item-inner) {
  @apply !w-full;
}
</style>
