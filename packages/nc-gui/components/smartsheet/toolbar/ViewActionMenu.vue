<script lang="ts" setup>
import type { GalleryType, KanbanType, TableType, ViewType } from 'nocodb-sdk'
import { PermissionEntity, PermissionKey, PlanFeatureTypes, ViewTypes, viewTypeAlias } from 'nocodb-sdk'
import { LockType } from '#imports'

const props = withDefaults(
  defineProps<{
    view: ViewType
    table: TableType
    inSidebar?: boolean
    showOnlyCopyId?: boolean
  }>(),
  {
    inSidebar: false,
  },
)

const emits = defineEmits(['rename', 'closeModal', 'delete', 'descriptionUpdate', 'changeIcon'])

const { isUIAllowed, isDataReadOnly } = useRoles()

const isPublicView = inject(IsPublicInj, ref(false))

const { $e } = useNuxtApp()

const { t } = useI18n()

const view = computed(() => props.view)

const table = computed(() => props.table)

const viewsStore = useViewsStore()

const {
  navigateToView,
  duplicateView,
  updateViewMeta,
  onOpenCopyViewConfigFromAnotherViewModal,
  getCopyViewConfigBtnAccessStatus,
} = viewsStore

const { base } = storeToRefs(useBase())

const { refreshCommandPalette } = useCommandPalette()

const { showEEFeatures, showRecordPlanLimitExceededModal, getMinPlanTitleForFeature } = useEeConfig()

const lockType = computed(() => (view.value?.lock_type as LockType) || LockType.Collaborative)

const currentSourceId = computed(() => table.value?.source_id)

const {
  blockViewOperations,
  disableLockTypeMenu,
  disablePersonalView,
  disableCollaborativeOption,
  changeLockType: switchLockType,
} = useViewLockType(view, table, { onDone: () => emits('closeModal') })

function changeLockType(type: LockType) {
  // Emitted only when the switch saves directly; changes into or out of Locked go through a dialog.
  const current = view.value?.lock_type
  const isBlockedPersonal = type === LockType.Personal && blockViewOperations.value
  if (view.value && current !== type && !isBlockedPersonal && type !== LockType.Locked && current !== LockType.Locked) {
    $e(`a:${viewTypeAlias[view.value.type] || 'view'}:lockmenu`, { lockType: type, sidebar: props.inSidebar })
  }

  return switchLockType(type)
}

const onRenameMenuClick = () => {
  emits('rename')
}

const onDescriptionUpdateClick = () => {
  emits('descriptionUpdate')
}

const quickImportDialogTypes: ImportType[] = [ImportType.CSV, ImportType.EXCEL]

const importAlias = {
  csv: {
    title: 'CSV',
    icon: iconMap.ncFileTypeCsvSmall,
  },
  excel: {
    title: t('labels.excel'),
    icon: iconMap.ncFileTypeExcel,
  },
}

const quickImportDialogs: Record<(typeof quickImportDialogTypes)[number], Ref<boolean>> = quickImportDialogTypes.reduce(
  (acc: any, curr) => {
    acc[curr] = ref(false)
    return acc
  },
  {},
) as Record<ImportType, Ref<boolean>>

const onImportClick = (dialog: any) => {
  emits('closeModal')

  if (showRecordPlanLimitExceededModal()) return

  dialog.value = true
}

const isOnDuplicateLoading = ref<boolean>(false)

/** Duplicate a view */
// todo: This is not really a duplication, maybe we need to implement a true duplication?
async function onDuplicate() {
  isOnDuplicateLoading.value = true
  const duplicatedView = await duplicateView(view.value)

  refreshCommandPalette()

  if (duplicatedView) {
    navigateToView({
      view: duplicatedView,
      tableId: table.value!.id!,
      tableTitle: table.value.title,
      baseId: base.value.id!,
      hardReload: duplicatedView.type === ViewTypes.FORM,
    })

    $e('a:view:create', { view: duplicatedView.type, sidebar: true })
  }

  isOnDuplicateLoading.value = false
  emits('closeModal')
}

const onDelete = async () => {
  emits('delete')
}

const openReAssignDlg = () => {
  const { close } = useDialog(resolveComponent('DlgReAssign'), {
    'modelValue': ref(true),
    'onUpdate:modelValue': () => {
      close()
    },
    view,
  })

  emits('closeModal')
}

const onClickCopyViewConfig = () => {
  emits('closeModal')

  onOpenCopyViewConfigFromAnotherViewModal({ destView: view.value })
}

const isFieldHeaderVisibilityOptionVisible = computed(() => {
  return (
    !props.inSidebar &&
    isUIAllowed('viewCreateOrEdit') &&
    [ViewTypes.GALLERY, ViewTypes.KANBAN].includes(view.value?.type) &&
    showEEFeatures.value
  )
})

const isFieldHeaderVisible = computed(() => {
  return parseProp((view.value?.view as GalleryType | KanbanType)?.meta)?.is_field_header_visible ?? true
})

const onToggleFieldHeaderVisibility = async () => {
  if (!view.value) {
    emits('closeModal')

    return
  }

  const payload = {
    ...parseProp((view.value?.view as GalleryType | KanbanType)?.meta),
    is_field_header_visible: !isFieldHeaderVisible.value,
  }

  view.value.meta = payload

  emits('closeModal')

  try {
    await updateViewMeta(view.value.id!, view.value.type, {
      meta: payload,
    })
  } catch (e: any) {
    // revert local changes on error
    view.value.meta = {
      ...payload,
      is_field_header_visible: !payload.is_field_header_visible,
    }

    const errorInfo = await extractSdkResponseErrorMsgv2(e)
    message.error(t('msg.error.fieldHeaderVisibilityUpdateFailed'), undefined, {
      copyText: errorInfo.message,
    })
  }
}

// View ownership, personal/locked state and derived permission checks all
// come from usePersonalViewPermissions to avoid drift with other components.
const { isPersonalView, isLockedView, isPersonalViewOwner, canModifyView, canDeleteView } = usePersonalViewPermissions(view)

// Tooltip shown when a modify-view action is disabled (rename, change icon, edit description).
const modifyViewDisabledReason = computed(() => {
  if (isLockedView.value) return t('msg.info.disabledAsViewLocked')
  if (isPersonalView.value && !isPersonalViewOwner.value) return t('tooltip.onlyViewOwnerCanModifyPersonalView')
  return ''
})

// Collaborative views cannot be deleted on a locked production base — backend guard mirrors this.
// Personal views (owned_by set) can still be deleted by their owner.
const isProductionLockedCollaborativeDelete = computed(() => {
  return !!base.value?.has_lane_instances && !view.value?.owned_by
})

// Tooltip shown when Delete is disabled.
const deleteDisabledReason = computed(() => {
  if (isLockedView.value) return t('msg.info.disabledAsViewLocked')
  if (isProductionLockedCollaborativeDelete.value) return t('msg.info.disabledAsProductionCollabDelete')
  if (blockViewOperations.value && !isPersonalView.value) return t('msg.info.cantDeleteLastGridView')
  if (isPersonalView.value && !isPersonalViewOwner.value) return t('tooltip.onlyViewOwnerCanDeletePersonalView')
  return ''
})

// Deletion blocked if user lacks permission, or the view is the last grid view
// (which is enforced for everyone, including creators+).
const isDeleteDisabled = computed(() => {
  if (!canDeleteView.value) return true
  if (isProductionLockedCollaborativeDelete.value) return true
  if (blockViewOperations.value && !isPersonalView.value) return true
  return false
})

// Tooltip shown when the whole view-mode submenu is disabled (so the user
// can hover the title and understand why it won't expand).
const lockTypeMenuDisabledReason = computed(() => {
  if (isPersonalView.value && !isPersonalViewOwner.value) return t('tooltip.onlyViewOwnerCanModifyPersonalView')
  if (isLockedView.value) return t('tooltip.onlyCreatorsCanUnlockView')
  return ''
})

// Tooltips shown on hover of each disabled view-mode option.
const collabOptionDisabledReason = computed(() => {
  if (isLockedView.value) return t('tooltip.onlyCreatorsCanUnlockView')
  if (isPersonalView.value && !isPersonalViewOwner.value) return t('tooltip.onlyOwnerOrCreatorCanReAssign')
  return ''
})

const personalOptionDisabledReason = computed(() => {
  if (blockViewOperations.value && !isPersonalView.value) return t('msg.toast.notAllowedToChangeGridView')
  if (isPersonalView.value && !isPersonalViewOwner.value) return t('tooltip.onlyViewOwnerCanModifyPersonalView')
  if (isLockedView.value && !isUIAllowed('fieldAdd')) return t('tooltip.onlyCreatorsCanUnlockView')
  return ''
})

const lockedOptionDisabledReason = computed(() => t('tooltip.onlyCreatorsCanLockView'))

// The "Assign as personal view" action (opens DlgReAssign to pick any user) is
// restricted to creator+. Editors can still convert a collab view to their own
// personal view via the View mode → Personal submenu option.
const disableAssignAsPersonalView = computed(() => {
  if (blockViewOperations.value) return true
  if (isLockedView.value && !isUIAllowed('fieldAdd')) return true
  if (!isUIAllowed('reAssignViewOwner')) return true
  return false
})

const isUploadAllowed = computed(() => {
  return (
    isUIAllowed('csvTableImport') && !isPublicView.value && !isDataReadOnly.value && table.value?.type !== 'view' // isSqlView
  )
})

const isUploadDisabledForMmTable = computed(() => !!table.value?.mm)

const { isAllowed: isPermissionAllowed } = usePermissions()

const isDownloadAllowed = computed(
  () =>
    isPublicView.value ||
    !table.value?.id ||
    isPermissionAllowed(PermissionEntity.TABLE, table.value.id, PermissionKey.TABLE_DATA_DOWNLOAD, { ignorePlanBlock: true }),
)

// Only the open grid's toolbar menu sits inside the smartsheet that provides print.
const viewPrint = useViewPrint()

const isPrintAllowed = computed(
  () => !!viewPrint && isDownloadAllowed.value && !isPublicView.value && view.value?.type === ViewTypes.GRID,
)

function onPrintClick() {
  emits('closeModal')
  viewPrint?.openSettings()
}

const copyViewConfigMenuItemStatus = computed(() => {
  return getCopyViewConfigBtnAccessStatus(view.value, 'view-action-menu')
})

defineOptions({
  inheritAttrs: false,
})

/**
 * ## Known Issue and Fix
 * - **Issue**: When conditionally rendering `NcMenuItem` using `v-if` without a corresponding `v-else` fallback,
 *   Vue may throw a
 * `NotFoundError: Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.`.
 *
 * - This issue occurs specifically when the `NcMenu` is open, and the condition changes dynamically (e.g., during runtime state changes)
 *
 * - **Fix**: Use `v-show` instead of `v-if` when no replacement (fallback) node is provided. This keeps the element
 *   in the DOM but toggles its visibility, preventing the DOM manipulation issue.
 */
</script>

<template>
  <NcMenu
    v-if="view"
    v-bind="$attrs"
    :data-testid="`view-sidebar-view-actions-${view!.alias || view!.title}`"
    class="!min-w-70"
    data-id="toolbar-actions"
    variant="small"
  >
    <NcMenuItemCopyId
      v-if="view && !isPublicView"
      :id="view.id"
      :tooltip="$t('labels.clickToCopyViewID')"
      :label="
        $t('labels.viewIdColon', {
          viewId: view?.id,
        })
      "
    />
    <template v-if="!showOnlyCopyId">
      <template v-if="isUIAllowed('viewCreateOrEdit')">
        <NcDivider />
        <template v-if="inSidebar">
          <NcMenuItem v-if="canModifyView" @click="onRenameMenuClick">
            <GeneralIcon icon="rename" class="opacity-80" />
            {{
              $t('general.renameEntity', {
                entity:
                  view.type !== ViewTypes.FORM ? $t('objects.view').toLowerCase() : $t('objects.viewType.form').toLowerCase(),
              })
            }}
          </NcMenuItem>
          <NcTooltip v-else>
            <template #title> {{ modifyViewDisabledReason }} </template>
            <NcMenuItem disabled>
              <GeneralIcon icon="rename" class="opacity-80" />
              {{
                $t('general.renameEntity', {
                  entity:
                    view.type !== ViewTypes.FORM ? $t('objects.view').toLowerCase() : $t('objects.viewType.form').toLowerCase(),
                })
              }}
            </NcMenuItem>
          </NcTooltip>
          <NcMenuItem v-if="canModifyView" @click="onDescriptionUpdateClick">
            <GeneralIcon icon="ncAlignLeft" class="opacity-80" />

            {{ $t('labels.editDescription') }}
          </NcMenuItem>
          <NcTooltip v-else>
            <template #title> {{ modifyViewDisabledReason }} </template>
            <NcMenuItem disabled>
              <GeneralIcon icon="ncAlignLeft" class="opacity-80" />
              {{ $t('labels.editDescription') }}
            </NcMenuItem>
          </NcTooltip>
          <NcMenuItemChangeIcon v-if="canModifyView" v-e="['c:view:change-icon']" @change-icon="emits('changeIcon')" />
          <NcTooltip v-else>
            <template #title> {{ modifyViewDisabledReason }} </template>
            <NcMenuItemChangeIcon disabled />
          </NcTooltip>
        </template>
        <NcMenuItem @click="onDuplicate">
          <GeneralLoader v-if="isOnDuplicateLoading" size="regular" />
          <GeneralIcon v-else class="nc-view-copy-icon opacity-80" icon="duplicate" />
          {{
            $t('general.duplicateEntity', {
              entity: view.type !== ViewTypes.FORM ? $t('objects.view').toLowerCase() : $t('objects.viewType.form').toLowerCase(),
            })
          }}
        </NcMenuItem>

        <SmartsheetToolbarViewActionMenuMoveToSection
          v-if="showEEFeatures"
          :view="view"
          :table="table"
          :in-sidebar="inSidebar"
          @close-modal="emits('closeModal')"
        />
      </template>

      <SmartsheetToolbarNotAllowedTooltip
        v-if="copyViewConfigMenuItemStatus.isVisible && showEEFeatures"
        :enabled="copyViewConfigMenuItemStatus.isDisabled"
      >
        <template #title>
          <div class="max-w-70">
            {{ copyViewConfigMenuItemStatus.tooltip }}
          </div>
        </template>
        <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_COPY_VIEW_SETTING_FROM_OTHER">
          <template #default="{ click }">
            <NcMenuItem
              inner-class="w-full"
              :disabled="copyViewConfigMenuItemStatus.isDisabled"
              @click="click(PlanFeatureTypes.FEATURE_COPY_VIEW_SETTING_FROM_OTHER, () => onClickCopyViewConfig())"
            >
              <div
                v-e="[
                  'c:navdraw:copy-view-config-from-another-view',
                  {
                    sidebar: props.inSidebar,
                  },
                ]"
                class="w-full flex flex-row items-center gap-x-2"
              >
                <GeneralIcon icon="ncSettings2" class="opacity-80" />
                <div>
                  {{ $t('objects.copyViewConfig.copyAnotherViewConfig') }}
                </div>
                <div class="flex-1 w-full mr-1" />
                <LazyPaymentUpgradeBadge
                  :feature="PlanFeatureTypes.FEATURE_COPY_VIEW_SETTING_FROM_OTHER"
                  :limit-or-feature="$t('upgrade.toAccessCopyViewConfigFromAnotherView') as PlanFeatureTypes"
                  :content="
                    $t('upgrade.upgradeToAccessCopyViewConfigFromAnotherViewSubtitle', {
                      plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_COPY_VIEW_SETTING_FROM_OTHER),
                    })
                  "
                  show-as-lock
                  :on-click-callback="() => emits('closeModal')"
                />
              </div>
            </NcMenuItem>
          </template>
        </PaymentUpgradeBadgeProvider>
      </SmartsheetToolbarNotAllowedTooltip>
      <template v-if="view.type !== ViewTypes.FORM && (isUploadAllowed || isDownloadAllowed)">
        <NcDivider />
        <template v-if="isUploadAllowed">
          <NcSubMenu key="upload" variant="small" :disabled="isUploadDisabledForMmTable">
            <template #title>
              <NcTooltip
                :disabled="!isUploadDisabledForMmTable"
                :title="$t('tooltip.uploadNotSupportedOnJunctionTable')"
                placement="right"
                class="w-full"
              >
                <div
                  v-e="[
                    'c:navdraw:preview-as',
                    {
                      sidebar: props.inSidebar,
                    },
                  ]"
                  class="nc-base-menu-item group"
                >
                  <GeneralIcon icon="upload" class="opacity-80" />
                  {{ $t('general.upload') }}
                </div>
              </NcTooltip>
            </template>

            <NcMenuItemLabel>
              {{ $t('activity.uploadData') }}
            </NcMenuItemLabel>

            <template v-for="(dialog, type) in quickImportDialogs">
              <PermissionsTooltip
                v-if="isUIAllowed(`${type}TableImport`) && !isPublicView"
                :key="type"
                :entity="PermissionEntity.TABLE"
                :entity-id="table.id"
                :permission="PermissionKey.TABLE_RECORD_ADD"
                placement="right"
                :description="$t('objects.permissions.uploadDataTooltip')"
              >
                <template #default="{ isAllowed }">
                  <NcMenuItem
                    :disabled="!isAllowed || !!table?.synced"
                    :title="!!table?.synced ? $t('tooltip.cantUploadDataInSyncedTable') : undefined"
                    @click="onImportClick(dialog)"
                  >
                    <div
                      v-e="[
                        `a:upload:${type}`,
                        {
                          sidebar: props.inSidebar,
                        },
                      ]"
                      :class="{ disabled: lockType === LockType.Locked || !!table?.synced }"
                      class="nc-base-menu-item"
                    >
                      <component
                        :is="importAlias[type].icon"
                        v-if="importAlias[type]?.icon"
                        :class="{ 'opacity-80': isAllowed && !table?.synced, '!opacity-50': !isAllowed || !!table?.synced }"
                      />
                      {{ importAlias[type]?.title }}
                    </div>
                  </NcMenuItem>
                </template>
              </PermissionsTooltip>
            </template>
          </NcSubMenu>
        </template>
        <NcSubMenu v-if="isDownloadAllowed" key="download" variant="small">
          <template #title>
            <div
              v-e="[
                'c:download',
                {
                  sidebar: props.inSidebar,
                },
              ]"
              class="nc-base-menu-item group nc-view-context-download-option"
            >
              <GeneralIcon icon="download" class="opacity-80" />
              {{ $t('general.download') }}
            </div>
          </template>

          <LazySmartsheetToolbarExportSubActions />
        </NcSubMenu>
        <NcMenuItem v-if="isPrintAllowed" data-testid="nc-view-action-print" @click="onPrintClick">
          <div v-e="['c:view:print:open', { sidebar: props.inSidebar }]" class="nc-base-menu-item">
            <GeneralIcon icon="ncPrinter" class="opacity-80" />
            {{ $t('labels.printSettings.printView') }}
          </div>
        </NcMenuItem>
      </template>

      <template v-if="isUIAllowed('viewCreateOrEdit')">
        <NcDivider />
        <NcSubMenu
          key="lock-type"
          variant="small"
          :disabled="disableLockTypeMenu"
          class="scrollbar-thin-dull max-h-90vh overflow-auto !py-0"
        >
          <template #title>
            <NcTooltip :disabled="!disableLockTypeMenu" :title="lockTypeMenuDisabledReason" placement="right" class="w-full">
              <div
                v-e="[
                  'c:navdraw:preview-as',
                  {
                    sidebar: props.inSidebar,
                  },
                ]"
                class="flex flex-row items-center gap-x-3"
              >
                <div>
                  {{ $t('labels.viewMode') }}
                </div>
                <div class="nc-base-menu-item flex !flex-shrink group !py-1 !px-1 rounded-md bg-nc-bg-brand">
                  <LazySmartsheetToolbarLockType
                    :type="lockType"
                    class="flex nc-view-actions-lock-type !text-nc-content-brand !flex-shrink !cursor-auto"
                    hide-tick
                  />
                </div>
                <div class="flex flex-grow"></div>
              </div>
            </NcTooltip>
          </template>

          <NcMenuItemLabel>
            {{ $t('labels.viewMode') }}
          </NcMenuItemLabel>
          <SmartsheetToolbarNotAllowedTooltip :enabled="disableCollaborativeOption">
            <template #title>
              <div class="max-w-80">{{ collabOptionDisabledReason }}</div>
            </template>
            <NcMenuItem
              class="!mx-1 !py-2 !rounded-md nc-view-action-lock-subaction max-w-[100px]"
              data-testid="nc-view-action-lock-subaction-Collaborative"
              :disabled="disableCollaborativeOption"
              @click="changeLockType(LockType.Collaborative)"
            >
              <SmartsheetToolbarLockType :type="LockType.Collaborative" :disabled="disableCollaborativeOption" />
            </NcMenuItem>
          </SmartsheetToolbarNotAllowedTooltip>
          <SmartsheetToolbarNotAllowedTooltip v-if="showEEFeatures" :enabled="disablePersonalView">
            <template #title>
              <div class="max-w-80">{{ personalOptionDisabledReason }}</div>
            </template>
            <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_PERSONAL_VIEWS">
              <template #default="{ click }">
                <NcMenuItem
                  data-testid="nc-view-action-lock-subaction-Personal"
                  :disabled="disablePersonalView"
                  class="!mx-1 !py-2 !rounded-md nc-view-action-lock-subaction max-w-[100px] children:w-full children:children:w-full group"
                  @click="click(PlanFeatureTypes.FEATURE_PERSONAL_VIEWS, () => changeLockType(LockType.Personal))"
                >
                  <SmartsheetToolbarLockType
                    :type="LockType.Personal"
                    :disabled="disablePersonalView"
                    @cancel="emits('closeModal')"
                  />
                </NcMenuItem>
              </template>
            </PaymentUpgradeBadgeProvider>
          </SmartsheetToolbarNotAllowedTooltip>
          <SmartsheetToolbarNotAllowedTooltip :enabled="!isUIAllowed('fieldAdd')">
            <template #title>
              <div class="max-w-80">{{ lockedOptionDisabledReason }}</div>
            </template>
            <NcMenuItem
              data-testid="nc-view-action-lock-subaction-Locked"
              class="!mx-1 !py-2 !rounded-md nc-view-action-lock-subaction"
              :disabled="!isUIAllowed('fieldAdd')"
              @click="changeLockType(LockType.Locked)"
            >
              <SmartsheetToolbarLockType :type="LockType.Locked" :disabled="!isUIAllowed('fieldAdd')" />
            </NcMenuItem>
          </SmartsheetToolbarNotAllowedTooltip>
        </NcSubMenu>
        <template v-if="showEEFeatures">
          <SmartsheetToolbarNotAllowedTooltip
            v-if="isPersonalView"
            :enabled="!isUIAllowed('reAssignViewOwner')"
            :message="$t('tooltip.onlyOwnerOrCreatorCanReAssign')"
          >
            <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_PERSONAL_VIEWS">
              <template #default="{ click }">
                <NcMenuItem
                  inner-class="w-full"
                  :disabled="!isUIAllowed('reAssignViewOwner')"
                  @click="click(PlanFeatureTypes.FEATURE_PERSONAL_VIEWS, () => openReAssignDlg())"
                >
                  <div
                    v-e="[
                      'c:navdraw:reassign-personal-view',
                      {
                        sidebar: props.inSidebar,
                      },
                    ]"
                    class="w-full flex flex-row items-center gap-x-3"
                  >
                    <div>
                      {{ $t('labels.reAssignView') }}
                    </div>
                    <div class="flex-1 w-full" />
                    <LazyPaymentUpgradeBadge
                      :feature="PlanFeatureTypes.FEATURE_PERSONAL_VIEWS"
                      :limit-or-feature="$t('upgrade.toAccessReassignPersonalView') as PlanFeatureTypes"
                      :content="
                        $t('upgrade.upgradeToAccessReassignViewSubtitle', {
                          plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_PERSONAL_VIEWS),
                        })
                      "
                      :on-click-callback="() => emits('closeModal')"
                    />
                  </div>
                </NcMenuItem>
              </template>
            </PaymentUpgradeBadgeProvider>
          </SmartsheetToolbarNotAllowedTooltip>
          <SmartsheetToolbarNotAllowedTooltip
            v-else
            :enabled="disableAssignAsPersonalView"
            :message="
              blockViewOperations
                ? $t('tooltip.cantAssignLastNonPersonalView')
                : isLockedView
                ? $t('msg.info.disabledAsViewLocked')
                : $t('tooltip.onlyOwnerOrCreatorCanReAssign')
            "
          >
            <PaymentUpgradeBadgeProvider :feature="PlanFeatureTypes.FEATURE_PERSONAL_VIEWS">
              <template #default="{ click }">
                <NcMenuItem
                  inner-class="w-full"
                  :disabled="disableAssignAsPersonalView"
                  @click="click(PlanFeatureTypes.FEATURE_PERSONAL_VIEWS, () => openReAssignDlg())"
                >
                  <div
                    v-e="[
                      'c:navdraw:assign-personal-view',
                      {
                        sidebar: props.inSidebar,
                      },
                    ]"
                    class="w-full flex flex-row items-center gap-x-2"
                  >
                    <GeneralIcon icon="ncUser" class="opacity-80" />
                    <div>
                      {{ $t('labels.assignAsPersonalView') }}
                    </div>
                    <div class="flex-1 w-full mr-1" />
                    <LazyPaymentUpgradeBadge
                      :feature="PlanFeatureTypes.FEATURE_PERSONAL_VIEWS"
                      :limit-or-feature="$t('upgrade.toAccessAssignAsPersonalView') as PlanFeatureTypes"
                      :content="
                        $t('upgrade.upgradeToAccessAssignAsPersonalViewSubtitle', {
                          plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_PERSONAL_VIEWS),
                        })
                      "
                      show-as-lock
                      :on-click-callback="() => emits('closeModal')"
                    />
                  </div>
                </NcMenuItem>
              </template>
            </PaymentUpgradeBadgeProvider>
          </SmartsheetToolbarNotAllowedTooltip>
        </template>
        <PaymentUpgradeBadgeProvider
          v-if="isFieldHeaderVisibilityOptionVisible"
          :feature="PlanFeatureTypes.FEATURE_CARD_FIELD_HEADER_VISIBILITY"
        >
          <template #default="{ click }">
            <NcMenuItem
              inner-class="w-full"
              @click="click(PlanFeatureTypes.FEATURE_CARD_FIELD_HEADER_VISIBILITY, () => onToggleFieldHeaderVisibility())"
            >
              <GeneralIcon :icon="isFieldHeaderVisible ? 'eye' : 'eyeSlash'" class="!w-4 !h-4 opacity-80" />

              {{ isFieldHeaderVisible ? $t('labels.hideFieldHeader') : $t('labels.showFieldHeader') }}

              <div class="flex-1 w-full" />
              <LazyPaymentUpgradeBadge
                :feature="PlanFeatureTypes.FEATURE_CARD_FIELD_HEADER_VISIBILITY"
                :limit-or-feature="$t('upgrade.toAccessCardFieldHeaderVisibility') as PlanFeatureTypes"
                :content="
                  $t('upgrade.upgradeToAccessCardFieldHeaderVisibilitySubtitle', {
                    plan: getMinPlanTitleForFeature(PlanFeatureTypes.FEATURE_CARD_FIELD_HEADER_VISIBILITY),
                  })
                "
                :on-click-callback="() => emits('closeModal')"
                show-as-lock
              />
            </NcMenuItem>
          </template>
        </PaymentUpgradeBadgeProvider>
      </template>

      <BookmarksMenuAction
        v-if="!isPublicView && view && table && base && showEEFeatures"
        target-type="view"
        :target-id="view.id!"
        :meta="{
          view_type: view.type,
          workspace_id: base.fk_workspace_id,
          base_id: table.base_id ?? base.id,
          table_id: table.id,
        }"
        @close="emits('closeModal')"
      />

      <template v-if="isUIAllowed('viewCreateOrEdit')">
        <NcDivider />
        <NcTooltip v-if="isDeleteDisabled" placement="right">
          <template #title>
            {{ deleteDisabledReason }}
          </template>
          <NcMenuItem disabled>
            <GeneralIcon class="nc-view-delete-icon opacity-80" icon="delete" />
            {{
              $t('general.deleteEntity', {
                entity:
                  view.type !== ViewTypes.FORM ? $t('objects.view').toLowerCase() : $t('objects.viewType.form').toLowerCase(),
              })
            }}
          </NcMenuItem>
        </NcTooltip>
        <NcMenuItem v-else danger @click="onDelete">
          <GeneralIcon class="nc-view-delete-icon opacity-80" icon="delete" />
          {{
            $t('general.deleteEntity', {
              entity: view.type !== ViewTypes.FORM ? $t('objects.view').toLowerCase() : $t('objects.viewType.form').toLowerCase(),
            })
          }}
        </NcMenuItem>
      </template>
    </template>
  </NcMenu>
  <span v-else v-bind="$attrs"></span>

  <template v-if="table?.base_id && currentSourceId && isUploadAllowed">
    <!-- Don't add this inside the NcMenu else it will show 2 modals at the same time -->
    <LazyDlgQuickImport
      v-for="tp in quickImportDialogTypes"
      :key="tp"
      v-model="quickImportDialogs[tp].value"
      :import-data-only="true"
      :import-type="tp"
      :base-id="table.base_id"
      :source-id="currentSourceId"
    />
  </template>
</template>

<style lang="scss" scoped>
.nc-base-menu-item {
  @apply !py-0;
}

.nc-view-actions-lock-type {
  @apply !min-w-0;
}
</style>

<style lang="scss">
.nc-view-actions-lock-type > div {
  @apply !py-0;
}

.nc-view-action-lock-subaction {
  @apply !min-w-82;
}
</style>
