<script lang="ts" setup>
import {
  HigherPlan,
  OrderedWorkspaceRoles,
  OrgUserRoles,
  type PlanLimitExceededDetailsType,
  PlanLimitTypes,
  PlanTitles,
  RoleColors,
  RoleIcons,
  RoleLabels,
  type WorkspaceUserAppRef,
  WorkspaceUserRoles,
  type WorkspaceUserType,
} from 'nocodb-sdk'

const props = defineProps<{
  workspaceId?: string
  isActive?: boolean
}>()

const router = useRouter()
const route = router.currentRoute

const { $e } = useNuxtApp()

const { workspaceRoles, orgRoles } = useRoles()

const { user, isMobileMode, appInfo } = useGlobal()

const { showInfoModal } = useNcConfirmModal()

const ReservedSeatNotice = resolveComponent('PaymentReservedSeatNotice')

const workspaceStore = useWorkspace()

const {
  removeCollaborator: _removeCollaborator,
  updateCollaborator: _updateCollaborator,
  resendCollaboratorInvite,
} = workspaceStore

const {
  collaborators,
  activeWorkspace,
  workspacesList,
  isCollaboratorsLoading,
  removingCollaboratorMap,
  teamAiApps,
  isTeamsEnabled,
  teams,
  teamsMap,
  workspaceTeams,
} = storeToRefs(workspaceStore)

const {
  isPaymentEnabled,
  showUserPlanLimitExceededModal,
  activePlanTitle,
  getLimit,
  isWsOwner,
  navigateToPricing,
  isTopBannerVisible,
  showUpgradeToUseTeams,
  blockWorkspaceMembers,
  showUpgradeToManageWorkspaceMembers,
  showEEFeatures,
  isEEFeatureBlocked,
  seatModel,
  seatMonthlyPrices,
  loadSeatCounts,
  navigateToBilling,
} = useEeConfig()

const currentWorkspace = computedAsync(async () => {
  if (props.workspaceId) {
    const ws = workspacesList.value.find((workspace) => workspace.id === props.workspaceId)
    if (ws) {
      return ws
    }
  }
  return activeWorkspace.value ?? workspacesList.value[0]
})

const { sorts, sortDirection, loadSorts, handleGetSortedData, saveOrUpdate: saveOrUpdateUserSort } = useUserSorts('Workspace')

const userSearchText = ref('')

const isAdminPanel = inject(IsAdminPanelInj, ref(false))

const isSettingsSidebar = inject(IsSettingsSidebarInj, ref(false))

const isOnlyOneOwner = computed(() => {
  return collaborators.value?.filter((collab) => collab.roles === WorkspaceUserRoles.OWNER).length === 1
})

const { t } = useI18n()

const inviteDlg = ref(false)

const isInviteTeamDlg = ref(false)

const topSectionRef = ref<HTMLDivElement>()

const tableHeaderSectionRef = ref<HTMLDivElement>()

// Todo: @rameshmane7218 - toggle this when user clicks on listed team item
const isEditModalOpenUsingRouterPush = ref<boolean>(false)

const { height: toSectionHeight } = useElementSize(topSectionRef)

const { height: tableHeaderSectionHeight } = useElementSize(tableHeaderSectionRef)

const workspaceTeamsToCollaborators = computed(() => {
  return (workspaceTeams.value || []).map((wt) => ({
    ...wt,
    id: wt.team_id,
    isTeam: true,
    display_name: wt.team_title,
    roles: wt.workspace_role,
    email: wt.team_title, // just for sort table by email
    ai_apps: teamAiApps.value?.[wt.team_id],
  }))
})

const roleFilter = ref<string>('all')

const typeFilter = ref<'all' | 'members' | 'teams'>('all')

const appFilter = ref<string>('all')

const NOT_IN_AN_APP = 'none'

// INHERIT is where a role comes from, not a role to narrow by — rows are
// matched on the role they end up with.
const roleFilterOptions = computed(() => [
  { value: 'all', label: t('labels.allRoles') },
  ...OrderedWorkspaceRoles.filter((role) => role !== WorkspaceUserRoles.INHERIT).map((role) => ({
    value: role,
    label: t(`objects.roleType.${RoleLabels[role]}`),
    icon: RoleIcons[role],
    color: RoleColors[role],
  })),
])

const typeFilterOptions = computed(() => [
  { value: 'all', label: t('labels.wsNav.allTypes') },
  { value: 'members', label: t('labels.members') },
  { value: 'teams', label: t('labels.sourceTeams') },
])

// The sources the list serves apps on: each member, and each workspace team through `team_ai_apps`.
const hasAppsData = computed(
  () =>
    (collaborators.value ?? []).some((collab) => Array.isArray(collab.ai_apps)) || Object.keys(teamAiApps.value ?? {}).length > 0,
)

const showAppsColumn = computed(() => isEeUI && hasAppsData.value)

const appFilterOptions = computed(() => {
  const apps = new Map<string, string>()

  const sources = [...(collaborators.value ?? []).map((collab) => collab.ai_apps), ...Object.values(teamAiApps.value ?? {})]

  for (const source of sources) {
    for (const app of source ?? []) apps.set(app.app_id, app.title)
  }

  return [
    { value: 'all', label: t('labels.appAccess.anyApp') },
    ...[...apps].map(([value, label]) => ({ value, label })),
    { value: NOT_IN_AN_APP, label: t('labels.appAccess.notInAnApp') },
  ]
})

// Without a workspace role, a seat comes from a project or interface role.
const showMemberAccess = (record: any) =>
  !record.isTeam && (record.effective_role || record.roles) === WorkspaceUserRoles.NO_ACCESS

watch(appFilter, (value) => {
  if (value !== 'all') $e('c:ws:members:app:filter')
})

// The picked app can leave the list, say after its last member is removed.
watch(appFilterOptions, (options) => {
  if (!options.some((option) => option.value === appFilter.value)) appFilter.value = 'all'
})

const filterCollaborators = computed(() => {
  const list = (collaborators.value ?? [])
    .map((collab) => {
      const billable = !!parseProp(collab.meta).billable
      return { ...collab, billable, seat_type: memberSeatType({ ...collab, billable }) }
    })
    .concat(workspaceTeamsToCollaborators.value)

  return list.filter((collab: any) => {
    if (userSearchText.value) {
      if (!searchCompare([collab.display_name, collab.email], userSearchText.value)) return false
      if (removingCollaboratorMap.value[collab.id]) return false
    }

    if (roleFilter.value !== 'all' && (collab.effective_role || collab.roles) !== roleFilter.value) return false

    if (typeFilter.value === 'members' && collab.isTeam) return false
    if (typeFilter.value === 'teams' && !collab.isTeam) return false

    if (showAppsColumn.value && appFilter.value !== 'all') {
      const apps: WorkspaceUserAppRef[] = collab.ai_apps ?? []

      if (appFilter.value === NOT_IN_AN_APP ? apps.length : !apps.some((app) => app.app_id === appFilter.value)) return false
    }

    return true
  })
})

const selected = reactive<{
  [key: number]: boolean
}>({})

const toggleSelectAll = (value: boolean) => {
  filterCollaborators.value.forEach((_, i) => {
    selected[i] = value
  })
}

const sortedCollaborators = computed(() => {
  return handleGetSortedData(
    filterCollaborators.value,
    sorts.value,
    workspaceTeamsToCollaborators.value.length ? { field: 'created_at', direction: 'asc' } : undefined,
  )
})

const paidUsersCount = computed(() => (collaborators.value || []).filter((c) => !!parseProp(c?.meta).billable).length)

// Read-only users; an app seat on v2 is not one.
const nonPaidUsersCount = computed(() => {
  return (collaborators.value || []).filter((c) => memberSeatType({ ...c, billable: !!parseProp(c?.meta).billable }) === 'free')
    .length
})

const showBanner = false

const showUpgradeAlert = computed(() => {
  return (
    (showBanner && isPaymentEnabled.value && paidUsersCount.value > getLimit(PlanLimitTypes.LIMIT_EDITOR)) ||
    nonPaidUsersCount.value > getLimit(PlanLimitTypes.LIMIT_COMMENTER)
  )
})

const selectAll = computed({
  get: () =>
    Object.values(selected).every((v) => v) &&
    Object.keys(selected).length > 0 &&
    Object.values(selected).length === sortedCollaborators.value.length,
  set: (value) => {
    toggleSelectAll(value)
  },
})

const updateCollaborator = async (collab: any, roles: WorkspaceUserRoles, overrideBaseRole: boolean = false) => {
  if (!currentWorkspace.value || !currentWorkspace.value.id) return

  try {
    if (collab?.isTeam) {
      // INHERIT role can only be assigned to individual users, not teams
      if (roles === WorkspaceUserRoles.INHERIT) {
        message.error(t('msg.error.inheritRoleOnlyForUsers'))
        return
      }

      const res = await workspaceStore.workspaceTeamUpdate(currentWorkspace.value.id, {
        team_id: collab.id,
        workspace_role: roles,
      })

      if (!res) return

      message.success(t('msg.info.teamRoleUpdated'))
    } else {
      const res = await _updateCollaborator(collab.id, roles, currentWorkspace.value.id, overrideBaseRole)
      if (!res) return
      message.success(t('msg.info.userRoleUpdated'))

      collaborators.value?.forEach((collaborator) => {
        if (collaborator.id === collab.id) {
          collaborator.roles = roles
        }
      })
    }
  } catch (e: any) {
    const errorInfo = await extractSdkResponseErrorMsgv2(e)

    if (isPaymentEnabled.value && errorInfo.error === NcErrorType.ERR_PLAN_LIMIT_EXCEEDED) {
      const details = errorInfo.details as PlanLimitExceededDetailsType

      showUserPlanLimitExceededModal({
        details,
        role: roles,
        workspaceId: currentWorkspace.value.id,
        isAdminPanel: isAdminPanel.value,
        triggerSource: 'collaborators-members',
      })
    }
  }
}

// Todo: Enable this after we add support for overriding base role in backend
const showOverrideBaseRoleCheckbox = ref(false)

const userRoleUpdateInfo = ref<{
  collab?: WorkspaceUserType
  roles?: WorkspaceUserRoles
  showConfirmationModal: boolean
  overrideBaseRole: boolean
}>({
  showConfirmationModal: false,
  overrideBaseRole: false,
})

/**
 * If user is only owner in any base then we should restrict overriding base role
 */
const showRoleChangeConfirmationModal = async (collab: any, roles: WorkspaceUserRoles) => {
  if (!currentWorkspace.value || !currentWorkspace.value.id) return

  userRoleUpdateInfo.value.collab = collab
  userRoleUpdateInfo.value.roles = roles
  userRoleUpdateInfo.value.overrideBaseRole = false

  try {
    /**
     * Todo: API call to check if user has explicit base role assigned to any base or not
     * And whether user is only owner in any base or not
     */

    userRoleUpdateInfo.value.showConfirmationModal = true
  } catch (e: any) {
    console.error(e)
  }
}

const onCancelRoleChangeConfirmationModal = () => {
  userRoleUpdateInfo.value.showConfirmationModal = false
  userRoleUpdateInfo.value.overrideBaseRole = false
}

const onConfirmRoleChangeConfirmationModal = () => {
  userRoleUpdateInfo.value.showConfirmationModal = false

  updateCollaborator(userRoleUpdateInfo.value.collab, userRoleUpdateInfo.value.roles!, userRoleUpdateInfo.value.overrideBaseRole)
}

const isSuperAdmin = computed(() => orgRoles.value?.[OrgUserRoles.SUPER_ADMIN])

const showBillableColumn = computed(() => isPaymentEnabled.value || !!appInfo.value.isOnPrem)

const showSeatColumn = computed(() => seatModel.value === 'v2')

const isV2 = computed(() => isPaymentEnabled.value && seatModel.value === 'v2')

const seatCounts = ref<{ full: number; app: number; freeApp: number | null; appCap: number | null } | null>(null)

let seatCountsSeq = 0

// Reloaded with the list: a seat moves whenever someone joins or leaves an app.
watch(
  [isV2, () => currentWorkspace.value?.id, collaborators],
  async ([v2, workspaceId]) => {
    const seq = ++seatCountsSeq
    const counts = v2 && workspaceId ? await loadSeatCounts(workspaceId as string) : null
    // A slower, older load must not overwrite a newer one.
    if (seq === seatCountsSeq) seatCounts.value = counts
  },
  { immediate: true },
)

const appSeatsAtCap = computed(() => seatCounts.value?.appCap != null && seatCounts.value.app >= seatCounts.value.appCap)

const seatTooltip = (record: any) => {
  if (!isV2.value || record.isTeam) return ''

  if (record.seat_type === 'full') {
    return seatMonthlyPrices.value.editor ? t('payment.appSeat.seatTooltipEditor', { price: seatMonthlyPrices.value.editor }) : ''
  }

  if (record.seat_type === 'app') {
    return seatMonthlyPrices.value.guest && seatCounts.value?.freeApp != null
      ? t('payment.appSeat.seatTooltipGuest', {
          price: seatMonthlyPrices.value.guest,
          free: seatCounts.value.freeApp,
          plan: activePlanTitle.value,
        })
      : ''
  }

  return t('payment.appSeat.seatTooltipFree')
}

// Unlicensed on-prem has no billing — use seat wording and hide seat detail
const showBillableLabel = computed(() => !isEEFeatureBlocked.value)

// Billing detail is owner-only (matches backend `workspaceUserSeatDetail` ACL);
// `isWsOwner` is absent from the CE useEeConfig stub, hence the optional read.
const canOpenSeatDetail = computed(() => !!(isWsOwner?.value || isSuperAdmin.value))

const seatDetailUser = ref<WorkspaceUserType | null>(null)

const isSeatDetailModalOpen = ref(false)

function openSeatDetail(record: any) {
  if (!canOpenSeatDetail.value || record?.isTeam) return

  seatDetailUser.value = record
  isSeatDetailModalOpen.value = true
}

const isOwnerOrCreator = computed(() => {
  return (
    isSuperAdmin.value || workspaceRoles.value?.[WorkspaceUserRoles.OWNER] || workspaceRoles.value?.[WorkspaceUserRoles.CREATOR]
  )
})

const accessibleRoles = computed<WorkspaceUserRoles[]>(() => {
  // Super admin can assign all workspace roles (treated as owner)
  const currentRoleIndex = isSuperAdmin.value
    ? 0
    : OrderedWorkspaceRoles.findIndex((role) => workspaceRoles.value && Object.keys(workspaceRoles.value).includes(role))

  if (currentRoleIndex === -1) return []
  const roles = OrderedWorkspaceRoles.slice(currentRoleIndex).filter((r) => r)

  // move INHERIT role to the end of the list
  const inheritIndex = roles.indexOf(WorkspaceUserRoles.INHERIT)
  if (inheritIndex !== -1) {
    roles.push(...roles.splice(inheritIndex, 1))
  }

  return roles
})

const getTeamCompatibleAccessibleRoles = (roles: WorkspaceUserRoles[], record: any) => {
  if (!record?.isTeam || !isEeUI) return roles.filter((r) => r !== WorkspaceUserRoles.INHERIT || isTeamsEnabled.value)

  return roles.filter((r) => r !== WorkspaceUserRoles.OWNER && r !== WorkspaceUserRoles.INHERIT)
}

onMounted(async () => {
  loadSorts()
})

const orderBy = computed<Record<string, SordDirectionType>>({
  get: () => {
    return sortDirection.value
  },
  set: (value: Record<string, SordDirectionType>) => {
    // Check if value is an empty object
    if (Object.keys(value).length === 0) {
      saveOrUpdateUserSort({})
      return
    }

    const [field, direction] = Object.entries(value)[0]

    saveOrUpdateUserSort({
      field,
      direction,
    })
  },
})

const columns = computed<NcTableColumnProps[]>(() => [
  // // Enable this select row column once we introduce bulk action
  // {
  //   key: 'select',
  //   title: '',
  //   width: 70,
  //   minWidth: 70,
  // },
  {
    key: 'email',
    title: t('labels.members'),
    minWidth: 300,
    dataIndex: 'email',
    showOrderBy: true,
  },
  {
    key: 'role',
    title: t('labels.workspaceRole'),
    basis: '20%',
    minWidth: 240,
    dataIndex: 'roles',
    showOrderBy: true,
  },
  ...(showSeatColumn.value
    ? [
        {
          key: 'seat',
          title: t('payment.appSeat.seatColumn'),
          width: 148,
          minWidth: 148,
          dataIndex: 'seat_type',
          showOrderBy: true,
        } as NcTableColumnProps,
      ]
    : showBillableColumn.value
    ? [
        {
          key: 'billable',
          title: showBillableLabel.value ? t('general.billable') : t('labels.editorSeat'),
          width: showBillableLabel.value ? 110 : 150,
          minWidth: showBillableLabel.value ? 110 : 150,
          dataIndex: 'billable',
          showOrderBy: true,
        } as NcTableColumnProps,
      ]
    : []),
  ...(showAppsColumn.value
    ? [
        {
          key: 'apps',
          title: t('labels.appAccess.appsColumn'),
          basis: '15%',
          minWidth: 180,
        } as NcTableColumnProps,
      ]
    : []),
  {
    key: 'created_at',
    title: t('title.dateJoined'),
    basis: '15%',
    minWidth: 160,
  },
  {
    key: 'action',
    title: '',
    width: 110,
    minWidth: 110,
    justify: 'justify-end',
  },
])

const customRow = (_record: Record<string, any>, recordIndex: number) => ({
  class: `user-row ${selected[recordIndex] ? 'selected' : ''}`,
})

const isScimManaged = (record: any) => !!record?.scim_managed

// Org-billed workspaces carry the org's plan, whose billing owner is managed on the org.
const workspaceSubscription = computed(() => {
  const sub = currentWorkspace.value?.payment?.subscription
  return sub?.fk_workspace_id ? sub : undefined
})

const isBillingOwner = (record: any) =>
  !record?.isTeam && !!workspaceSubscription.value?.fk_user_id && record?.id === workspaceSubscription.value.fk_user_id

// A plan set to cancel no longer holds its billing owner.
const isBillingOwnerLocked = (record: any) => isBillingOwner(record) && !workspaceSubscription.value?.canceled_at

const isRoleUpdateAllowed = (user) => {
  // The server only refuses demoting the billing owner from owner.
  if (isBillingOwnerLocked(user) && user.roles === WorkspaceUserRoles.OWNER) return false
  return !(isOnlyOneOwner.value && user.roles === WorkspaceUserRoles.OWNER)
}

const isDeleteAllowed = (user) => {
  if (isScimManaged(user) || isBillingOwnerLocked(user)) return false
  return !(isOnlyOneOwner.value && user.roles === WorkspaceUserRoles.OWNER)
}

const topScroll = ref(0)

const tableHeight = computed(() => {
  return `calc(100% - ${
    tableHeaderSectionHeight.value + (isTopBannerVisible.value ? toSectionHeight.value - topScroll.value : 0) + 64
  }px)`
})

const handleScroll = (e) => {
  if (!isTopBannerVisible.value) return

  topScroll.value = e.target?.scrollTop
}

const removeCollaborator = (userId: string, workspaceId: string, record: any) => {
  if (record?.isTeam) {
    $e('c:workspace:team-remove')

    showInfoModal({
      title: t('objects.teams.confirmRemoveTeamFromWorkspaceTitle'),
      content: t('objects.teams.confirmRemoveTeamFromWorkspaceSubtitle'),
      showCancelBtn: true,
      showIcon: false,
      okProps: {
        type: 'danger',
      },
      okText: t('general.remove'),
      okCallback: async () => {
        workspaceStore.workspaceTeamRemove(workspaceId, [record.id])
      },
    })
  } else {
    showInfoModal({
      title: userId === user.value?.id ? t('title.confirmLeaveWorkspaceTitle') : t('title.confirmRemoveMemberFromWorkspaceTitle'),
      content:
        userId === user.value?.id ? t('title.confirmLeaveWorkspaceSubtile') : t('title.confirmRemoveMemberFromWorkspaceSubtitle'),
      showCancelBtn: true,
      showIcon: false,
      okProps: {
        type: 'danger',
      },
      okText: userId === user.value?.id ? t('activity.leaveWorkspace') : t('general.remove'),
      initialSlots:
        userId !== user.value?.id && (record?.billable || seatModel.value === 'v2')
          ? { extraContent: () => [h(ReservedSeatNotice, { workspaceId, ...(record?.billable ? {} : { userId }) })] }
          : undefined,
      okCallback: async () => {
        _removeCollaborator(userId, workspaceId)
      },
    })
  }
}

const handleEditTeam = (team: any) => {
  if (!team?.team_id) return

  router.push({ query: { ...route.value.query, teamId: team.team_id } })

  isEditModalOpenUsingRouterPush.value = true
}

/**
 * Reset search query on unmount
 */
watch(
  () => props.isActive,
  () => {
    userSearchText.value = ''
  },
)

watch(inviteDlg, (newVal) => {
  if (!newVal) {
    isInviteTeamDlg.value = false
  }
})
</script>

<template>
  <div
    class="nc-collaborator-table-container overflow-auto nc-scrollbar-thin relative"
    :class="{
      'nc-is-admin-panel': isAdminPanel,
      'nc-is-ws-members-list': !isAdminPanel && !isSettingsSidebar,
      'nc-is-settings-sidebar': isSettingsSidebar,
    }"
    @scroll.passive="handleScroll"
  >
    <div ref="topSectionRef">
      <PaymentBanner v-if="!isSettingsSidebar" />
      <!-- CE's stub is an empty div; skip it so the gutter padding adds no gap. -->
      <PaymentBanner v-else-if="isEeUI" rounded class="nc-shell-gutter pt-3" />
    </div>

    <div
      class="nc-collaborator-table-wrapper h-full flex flex-col gap-6 sticky top-0"
      :class="isSettingsSidebar ? 'nc-shell-gutter pt-3 pb-6' : 'nc-content-max-w mx-auto pt-4 pb-4 md:pb-6 px-4 md:px-6'"
    >
      <!-- Wraps rather than squeezes — a search box below its placeholder width is just an icon. -->
      <div class="w-full flex flex-wrap items-center justify-between gap-3">
        <NcInput
          v-model:value="userSearchText"
          allow-clear
          :disabled="isCollaboratorsLoading"
          class="nc-input-border-on-value flex-1 !min-w-60 !max-w-90 nc-input-sm"
          :placeholder="isTeamsEnabled && showEEFeatures ? $t('title.searchForMembersOrTeams') : $t('title.searchMembers')"
        >
          <template #prefix>
            <GeneralIcon icon="search" class="mr-2 h-4 w-4 text-nc-content-gray-muted" />
          </template>
        </NcInput>

        <div class="flex flex-wrap items-center gap-2">
          <NcSelect
            v-model:value="roleFilter"
            class="nc-ws-members-filter flex-none !w-36 nc-select-shadow"
            :disabled="isCollaboratorsLoading"
            data-testid="nc-ws-members-role-filter"
            dropdown-class-name="nc-ws-members-filter-dropdown"
          >
            <NcSelectOption v-for="option in roleFilterOptions" :key="option.value" :value="option.value">
              <div class="flex items-center gap-2">
                <GeneralIcon
                  v-if="'icon' in option"
                  :icon="option.icon"
                  class="flex-none"
                  :class="roleColorsMapping[option.color]?.content"
                />
                <span :class="'color' in option ? roleColorsMapping[option.color]?.content : ''">{{ option.label }}</span>
              </div>
            </NcSelectOption>
          </NcSelect>

          <NcSelect
            v-if="isTeamsEnabled && showEEFeatures"
            v-model:value="typeFilter"
            class="nc-ws-members-filter flex-none !w-36 nc-select-shadow"
            :disabled="isCollaboratorsLoading"
            data-testid="nc-ws-members-type-filter"
            dropdown-class-name="nc-ws-members-filter-dropdown"
          >
            <NcSelectOption v-for="option in typeFilterOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </NcSelectOption>
          </NcSelect>

          <NcSelect
            v-if="showAppsColumn"
            v-model:value="appFilter"
            class="nc-ws-members-filter flex-none !w-36 nc-select-shadow"
            :disabled="isCollaboratorsLoading"
            data-testid="nc-ws-members-app-filter"
            dropdown-class-name="nc-ws-members-filter-dropdown"
          >
            <NcSelectOption v-for="option in appFilterOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </NcSelectOption>
          </NcSelect>
        </div>
        <ShellActions>
          <div class="flex items-center gap-4">
            <template v-if="!isMobileMode && isV2 && seatCounts && showEEFeatures">
              <NcTooltip
                :disabled="!appSeatsAtCap"
                :title="$t('payment.appSeat.capReachedBody', { cap: seatCounts.appCap, plan: activePlanTitle })"
              >
                <button
                  class="flex items-center gap-1 border-none p-0 bg-transparent text-sm whitespace-nowrap cursor-pointer"
                  :class="appSeatsAtCap ? 'text-nc-content-orange-dark' : 'text-nc-content-gray'"
                  data-testid="nc-ws-members-seat-strip"
                  @click="navigateToBilling({ workspaceId: currentWorkspace?.id, triggerEvent: false })"
                >
                  <GeneralIcon icon="ncCrown" class="flex-none h-4 w-4" />
                  {{
                    appSeatsAtCap
                      ? $t('payment.appSeat.capUsage', { used: seatCounts.app, cap: seatCounts.appCap })
                      : $t('payment.appSeat.stripSummary', {
                          editors: $t('payment.appSeat.stripEditors', { count: seatCounts.full }, seatCounts.full),
                          guests: $t('payment.appSeat.stripGuests', { count: seatCounts.app }, seatCounts.app),
                          free: seatCounts.freeApp ?? 0,
                        })
                  }}
                </button>
              </NcTooltip>
              <div class="self-stretch border-r-1 border-nc-border-gray-medium"></div>
            </template>
            <template v-else-if="!isMobileMode && (isPaymentEnabled || appInfo.isOnPrem) && paidUsersCount && showEEFeatures">
              <NcTooltip
                v-if="activePlanTitle === PlanTitles.FREE && !appInfo.isOnPrem"
                :tooltip-style="{ width: '230px' }"
                :overlay-inner-style="{ width: '230px' }"
                :title="
                  $t('upgrade.freePlanEditorLimitTooltip', {
                    limit: getLimit(PlanLimitTypes.LIMIT_EDITOR),
                  })
                "
              >
                <div class="flex items-center text-nc-content-gray text-sm whitespace-nowrap">
                  <GeneralIcon icon="ncCrown" class="flex-none h-4 w-4 mr-1" />

                  {{ paidUsersCount }}
                  {{ paidUsersCount === 1 ? $t('labels.editorSeat').toLowerCase() : $t('labels.editorSeats').toLowerCase() }}
                </div>
              </NcTooltip>
              <div
                v-else-if="(appInfo.isOnPrem && !appInfo.ee) || seatModel === 'v2'"
                class="flex items-center text-nc-content-gray text-sm whitespace-nowrap"
              >
                <GeneralIcon icon="ncCrown" class="flex-none h-4 w-4 mr-1" />

                {{ paidUsersCount }}
                {{ paidUsersCount === 1 ? $t('labels.editorSeat').toLowerCase() : $t('labels.editorSeats').toLowerCase() }}
              </div>
              <div v-else class="flex items-center text-nc-content-gray text-sm whitespace-nowrap">
                <GeneralIcon icon="ncCrown" class="flex-none h-4 w-4 mr-1" />

                {{ paidUsersCount }} {{ $t('general.paid') }}
                {{ paidUsersCount === 1 ? $t('general.seat').toLowerCase() : $t('general.seats').toLowerCase() }}
              </div>
              <div class="self-stretch border-r-1 border-nc-border-gray-medium"></div>
            </template>

            <div class="flex items-center gap-2">
              <NcButton
                v-if="isTeamsEnabled && showEEFeatures"
                v-e="['c:workspace:team-add']"
                size="small"
                type="secondary"
                :disabled="isCollaboratorsLoading"
                data-testid="nc-add-teams-btn"
                text-color="primary"
                @click="
                  showUpgradeToUseTeams({
                    successCallback: () => {
                      isInviteTeamDlg = true
                      inviteDlg = true
                    },
                    triggerSource: 'collaborators-teams',
                  })
                "
              >
                <div class="flex items-center gap-2">
                  <GeneralIcon icon="ncBuilding" />
                  <span class="hidden sm:inline">{{ $t('labels.addTeams') }}</span>
                </div>
              </NcButton>

              <NcButton
                size="small"
                type="primary"
                :disabled="isCollaboratorsLoading"
                data-testid="nc-add-member-btn"
                @click="
                  blockWorkspaceMembers
                    ? showUpgradeToManageWorkspaceMembers({ triggerSource: 'collaborators-members' })
                    : (inviteDlg = true)
                "
              >
                <div class="flex items-center gap-2">
                  <GeneralIcon :icon="isTeamsEnabled ? 'ncUsers' : 'plus'" class="h-4 w-4" />
                  <span class="hidden sm:inline">{{ $t('activity.addMembers') }}</span>
                  <PaymentUpgradeBadge :feature-enabled-callback="() => !blockWorkspaceMembers" remove-click />
                </div>
              </NcButton>
            </div>
          </div>
        </ShellActions>
      </div>

      <NcAlert
        v-if="showUpgradeAlert"
        ref="tableHeaderSectionRef"
        type="warning"
        :message="$t('upgrade.adjustCollaboratorRoles')"
        :description="
          $t('upgrade.UpgradeToInviteMoreSubtitle', {
            activePlan: activePlanTitle,
            editors: getLimit(PlanLimitTypes.LIMIT_EDITOR),
            commenters: getLimit(PlanLimitTypes.LIMIT_COMMENTER),
            plan: HigherPlan[activePlanTitle],
          })
        "
      >
        <template #action>
          <NcButton
            type="text"
            size="small"
            class="!text-nc-content-brand !font-bold"
            @click="
              navigateToPricing({
                limitOrFeature:
                  paidUsersCount > getLimit(PlanLimitTypes.LIMIT_EDITOR)
                    ? PlanLimitTypes.LIMIT_EDITOR
                    : PlanLimitTypes.LIMIT_COMMENTER,
              })
            "
          >
            {{ isWsOwner ? 'Upgrade' : $t('general.requestUpgrade') }}
          </NcButton>
        </template>
      </NcAlert>

      <!-- In the shell the pane is a flex column, so the table takes what is left of it. -->
      <div
        class="flex"
        :class="{ 'flex-1 min-h-0': isSettingsSidebar }"
        :style="isSettingsSidebar ? undefined : { height: tableHeight }"
      >
        <NcTable
          v-model:order-by="orderBy"
          hide-on-empty
          :columns="columns"
          :data="sortedCollaborators"
          :is-data-loading="isCollaboratorsLoading"
          :custom-row="customRow"
          class="flex-1 nc-collaborators-list max-h-full min-h-0 max-w-full"
          body-row-class-name="!cursor-default"
          :pagination="true"
          :pagination-offset="25"
        >
          <template #emptyText>
            <ShellEmpty
              :title="
                userSearchText || roleFilter !== 'all' || typeFilter !== 'all' || appFilter !== 'all'
                  ? $t('title.noResultsMatchedYourSearch')
                  : $t('title.noMembersFound')
              "
            />
          </template>

          <template #headerCell="{ column }">
            <template v-if="column.key === 'select'">
              <NcCheckbox v-model:checked="selectAll" :disabled="!sortedCollaborators.length" />
            </template>
            <template v-else>
              {{ column.title }}
            </template>
          </template>

          <template #bodyCell="{ column, record, recordIndex }">
            <template v-if="column.key === 'select'">
              <NcCheckbox v-model:checked="selected[recordIndex]" />
            </template>

            <template v-if="column.key === 'email' && record.isTeam">
              <GeneralTeamInfo :team="transformToTeamObject(record, teamsMap[record.id])" />
              <NcBadge v-if="teamsMap[record.id]?.scope === 'org'" :border="false" color="blue" size="xs" class="flex-none">
                {{ $t('general.orgBadge') }}
              </NcBadge>
            </template>

            <div v-else-if="column.key === 'email'" class="w-full flex gap-3 items-center users-email-grid">
              <GeneralUserIcon size="base" :user="record" class="flex-none" />
              <div class="flex flex-col flex-1 max-w-[calc(100%_-_44px)]">
                <div class="flex items-center gap-1">
                  <NcTooltip class="truncate max-w-full text-captionMedium text-nc-content-gray" show-on-truncate-only>
                    <template #title>
                      {{ record.invite_pending ? record.email : extractUserDisplayNameOrEmail(record) }}
                    </template>
                    {{ record.invite_pending ? record.email : extractUserDisplayNameOrEmail(record) }}
                  </NcTooltip>
                  <NcTooltip v-if="record.invite_pending" :title="$t('tooltip.invitePending')" class="flex items-center">
                    <NcBadge
                      :border="false"
                      color="orange"
                      size="xs"
                      class="flex-none whitespace-nowrap text-bodySm"
                      data-testid="nc-workspace-member-invited-badge"
                    >
                      {{ $t('labels.invitedMember') }}
                    </NcBadge>
                  </NcTooltip>
                  <NcTooltip
                    v-if="isScimManaged(record)"
                    :title="$t('labels.scimManagedUserTooltip')"
                    class="flex items-center"
                    :tooltip-style="{ width: '230px' }"
                    :overlay-inner-style="{ width: '230px' }"
                  >
                    <NcBadge :border="false" color="blue" size="xs">
                      {{ $t('labels.scimManaged') }}
                    </NcBadge>
                  </NcTooltip>
                  <NcTooltip
                    v-if="isBillingOwner(record)"
                    :title="$t('labels.billingOwnerTooltip')"
                    class="flex items-center"
                    :tooltip-style="{ width: '260px' }"
                    :overlay-inner-style="{ width: '260px' }"
                  >
                    <NcBadge
                      :border="false"
                      color="blue"
                      size="xs"
                      class="flex-none whitespace-nowrap text-bodySm"
                      data-testid="nc-billing-owner-badge"
                    >
                      {{ $t('labels.billingOwner') }}
                    </NcBadge>
                  </NcTooltip>
                </div>
                <NcTooltip
                  v-if="!record.invite_pending"
                  class="truncate max-w-full text-bodySm text-nc-content-gray-subtle2 text-start"
                  show-on-truncate-only
                >
                  <template #title>
                    {{ record.email }}
                  </template>
                  {{ record.email }}
                </NcTooltip>
              </div>
            </div>
            <div v-if="column.key === 'role'">
              <template
                v-if="isRoleUpdateAllowed(record) && isOwnerOrCreator && getTeamCompatibleAccessibleRoles(accessibleRoles, record).includes(record.roles as WorkspaceUserRoles)"
              >
                <div class="flex flex-col" :class="showMemberAccess(record) ? 'gap-0' : 'gap-1'">
                  <RolesSelectorV2
                    plain
                    :on-role-change="(role) => showRoleChangeConfirmationModal(record, role as WorkspaceUserRoles)"
                    :role="record.roles"
                    :roles="getTeamCompatibleAccessibleRoles(accessibleRoles, record)"
                    :effective-role="record.effective_role"
                    class="cursor-pointer"
                  />
                  <WorkspaceMemberAccessLine
                    v-if="showMemberAccess(record)"
                    :access="record.access"
                    :in-apps="!!record.ai_apps?.length"
                    :clickable="canOpenSeatDetail && !!record.billable"
                    @open="openSeatDetail(record)"
                  />
                  <NcTooltip v-if="record.role_source?.length" placement="bottom">
                    <template #title>
                      <div class="text-xs">
                        <div v-for="src in record.role_source" :key="src.team_id">
                          {{ teamsMap[src.team_id]?.title || src.team_id }}
                          <span class="capitalize">({{ src.role?.replace('workspace-level-', '') }})</span>
                        </div>
                      </div>
                    </template>
                    <div class="flex items-center gap-1 text-xs text-nc-content-gray-muted cursor-help">
                      <GeneralIcon icon="ncBuilding" class="h-3 w-3 flex-none" />
                      <span>{{ $t('tooltip.roleInheritedFromTeam') }}</span>
                    </div>
                  </NcTooltip>
                </div>
              </template>
              <template v-else>
                <div class="flex flex-col" :class="showMemberAccess(record) ? 'gap-0' : 'gap-1'">
                  <RolesBadge plain :border="false" :role="record.effective_role || record.roles" class="cursor-default" />
                  <WorkspaceMemberAccessLine
                    v-if="showMemberAccess(record)"
                    :access="record.access"
                    :in-apps="!!record.ai_apps?.length"
                    :clickable="canOpenSeatDetail && !!record.billable"
                    @open="openSeatDetail(record)"
                  />
                  <NcTooltip v-if="record.role_source?.length" placement="bottom">
                    <template #title>
                      <div class="text-xs">
                        <div v-for="src in record.role_source" :key="src.team_id">
                          {{ teamsMap[src.team_id]?.title || src.team_id }}
                          <span class="capitalize">({{ src.role?.replace('workspace-level-', '') }})</span>
                        </div>
                      </div>
                    </template>
                    <div class="flex items-center gap-1 text-xs text-nc-content-gray-muted cursor-help">
                      <GeneralIcon icon="ncBuilding" class="h-3 w-3 flex-none" />
                      <span>{{ $t('tooltip.roleInheritedFromTeam') }}</span>
                    </div>
                  </NcTooltip>
                </div>
              </template>
            </div>
            <div v-if="column.key === 'billable'" class="flex items-center">
              <NcTooltip
                v-if="record.billable"
                class="flex items-center"
                :tooltip-style="{ width: '230px' }"
                :overlay-inner-style="{ width: '230px' }"
              >
                <template #title>
                  <div>{{ $t('tooltip.paidUserBadgeTooltip') }}</div>
                  <div v-if="canOpenSeatDetail && !record.isTeam" class="mt-2">{{ $t('tooltip.clickToSeeDetails') }}</div>
                </template>
                <component
                  :is="canOpenSeatDetail && !record.isTeam ? 'button' : 'div'"
                  v-e="['c:workspace:member:billable-detail']"
                  class="nc-billable-badge flex items-center border-none p-0 bg-transparent"
                  :class="{ 'cursor-pointer': canOpenSeatDetail && !record.isTeam }"
                  data-testid="nc-billable-badge"
                  @click="openSeatDetail(record)"
                >
                  <div v-if="activePlanTitle === PlanTitles.FREE && !appInfo.isOnPrem" class="text-nc-content-gray">
                    <GeneralIcon icon="ncCrown" class="flex-none mb-0.5" />
                  </div>
                  <NcBadge
                    v-else
                    :border="false"
                    color="green"
                    class="text-nc-content-green-dark dark:!bg-nc-bg-green-light text-[11px] leading-[14px] !h-[18px] font-semibold"
                  >
                    <GeneralIcon icon="ncCrown" class="flex-none mb-0.5" />
                  </NcBadge>
                </component>
              </NcTooltip>
            </div>
            <div v-if="column.key === 'seat' && !record.isTeam" class="flex items-center">
              <NcTooltip :disabled="!seatTooltip(record)" :title="seatTooltip(record)" class="flex items-center">
                <component
                  :is="canOpenSeatDetail ? 'button' : 'div'"
                  v-e="['c:workspace:member:billable-detail']"
                  class="nc-seat-type-badge flex items-center border-none p-0 bg-transparent"
                  :class="{ 'cursor-pointer': canOpenSeatDetail }"
                  data-testid="nc-seat-type-badge"
                  @click="openSeatDetail(record)"
                >
                  <WorkspaceSeatTypeBadge :seat-type="record.seat_type" />
                </component>
              </NcTooltip>
            </div>
            <WorkspaceAppsCell v-if="column.key === 'apps'" :apps="record.ai_apps ?? []" />
            <div v-if="column.key === 'created_at'">
              <NcTooltip class="max-w-full">
                <template #title>
                  {{ parseStringDateTime(record.created_at) }}
                </template>
                <span>
                  {{
                    record.invite_pending
                      ? $t('labels.invitedAgo', { time: timeAgo(record.created_at) })
                      : timeAgo(record.created_at)
                  }}
                </span>
              </NcTooltip>
            </div>

            <div v-if="column.key === 'action'">
              <NcDropdown placement="bottomRight">
                <NcButton size="small" type="secondary" class="nc-row-action">
                  <GeneralIcon icon="threeDotVertical" />
                </NcButton>
                <template #overlay>
                  <NcMenu variant="small">
                    <NcMenuItemCopyId
                      :id="record.id"
                      :tooltip="record.isTeam ? $t(`labels.clickToCopyTeamID`) : $t(`labels.clickToCopyUserID`)"
                      :label="
                        record.isTeam
                          ? $t(`labels.teamIdColon`, { teamId: record.id })
                          : $t(`labels.userIdColon`, { userId: record.id })
                      "
                    />

                    <template
                      v-if="
                        isEeUI &&
                        (isOwnerOrCreator || record.id === user?.id || (record.isTeam && teamsMap[record.id]?.is_member))
                      "
                    >
                      <NcDivider />

                      <NcMenuItem v-if="record.isTeam && teamsMap[record.id]?.is_member" @click="handleEditTeam(record)">
                        <GeneralIcon icon="ncEdit" />
                        {{ $t('general.edit') }}
                      </NcMenuItem>
                      <NcMenuItem
                        v-if="canOpenSeatDetail && !record.isTeam && (showSeatColumn || showAppsColumn)"
                        data-testid="nc-workspace-member-apps-and-seat"
                        @click="openSeatDetail(record)"
                      >
                        <GeneralIcon icon="ncApp" />
                        {{ $t('labels.appAccess.appsAndSeat') }}
                      </NcMenuItem>
                      <NcMenuItem
                        v-if="isOwnerOrCreator && record.invite_pending"
                        data-testid="nc-workspace-member-resend-invite"
                        @click="resendCollaboratorInvite(record.id, currentWorkspace?.id)"
                      >
                        <GeneralIcon icon="ncMail" />
                        {{ $t('activity.resendInvite') }}
                      </NcMenuItem>
                      <template v-if="isAdminPanel && !record.isTeam">
                        <NcMenuItem data-testid="nc-admin-org-user-delete">
                          <GeneralIcon icon="signout" />
                          <span>{{ $t('labels.signOutUser') }}</span>
                        </NcMenuItem>

                        <NcDivider />
                      </template>

                      <NcTooltip
                        :disabled="
                          (!isOnlyOneOwner || record.roles !== WorkspaceUserRoles.OWNER) &&
                          !isScimManaged(record) &&
                          !isBillingOwnerLocked(record)
                        "
                      >
                        <template #title>
                          {{
                            isBillingOwnerLocked(record)
                              ? $t('labels.billingOwnerTooltip')
                              : isScimManaged(record)
                              ? $t('labels.scimManagedRemovalTooltip')
                              : $t('tooltip.leaveWorkspace')
                          }}
                        </template>
                        <NcMenuItem
                          :disabled="!isDeleteAllowed(record) || (record.isTeam && !isOwnerOrCreator)"
                          danger
                          @click="removeCollaborator(record.id, currentWorkspace?.id, record)"
                        >
                          <div v-if="removingCollaboratorMap[record.id]" class="h-4 w-4 flex items-center justify-center">
                            <GeneralLoader class="!flex-none !text-current" />
                          </div>
                          <GeneralIcon v-else icon="delete" />
                          {{
                            record.isTeam
                              ? $t('objects.teams.removeTeam')
                              : record.id === user.id
                              ? t('activity.leaveWorkspace')
                              : t('activity.removeMember')
                          }}
                        </NcMenuItem>
                      </NcTooltip>
                    </template>
                  </NcMenu>
                </template>
              </NcDropdown>
            </div>
          </template>

          <template #extraRow>
            <!-- Sticky + capped on phones: the table scrolls sideways and would carry the panel off-screen -->
            <div
              v-if="collaborators?.length === 1"
              class="w-full pt-12 pb-4 px-2 flex flex-col items-center gap-6 text-center xs:sticky xs:left-0 xs:max-w-[calc(100vw-2.5rem)]"
            >
              <div class="text-2xl text-nc-content-gray font-bold">
                {{ $t('placeholder.inviteYourTeam') }}
              </div>
              <div class="text-sm text-nc-content-gray-subtle">
                {{ $t('placeholder.inviteYourTeamLabel') }}
              </div>
              <img
                src="~assets/img/placeholder/invite-team.png"
                :alt="$t('activity.inviteTeam')"
                class="!w-[30rem] max-w-full flex-none"
              />
            </div>
          </template>
        </NcTable>
      </div>
      <DlgInviteDlg
        v-if="currentWorkspace"
        v-model:model-value="inviteDlg"
        :workspace-id="currentWorkspace?.id"
        type="workspace"
        :is-team="isInviteTeamDlg"
        :users="sortedCollaborators"
        :teams="teams"
        :existing-team-ids="workspaceTeams?.map((team: any) => team.team_id) || []"
      />

      <WorkspaceTeamsEdit v-if="isTeamsEnabled" :is-open-using-router-push="isEditModalOpenUsingRouterPush" />

      <WorkspaceBillableDetailModal
        v-if="isEeUI && currentWorkspace?.id && seatDetailUser"
        v-model:visible="isSeatDetailModalOpen"
        :workspace-id="currentWorkspace.id"
        :user="seatDetailUser"
      />

      <NcModalConfirm
        v-if="currentWorkspace"
        v-model:visible="userRoleUpdateInfo.showConfirmationModal"
        ok-class="capitalize"
        :ok-text="$t('general.confirm')"
        :show-icon="false"
        :keyboard="true"
        :mask-closable="true"
        @cancel="onCancelRoleChangeConfirmationModal"
        @ok="onConfirmRoleChangeConfirmationModal"
      >
        <template #title>
          <div>
            <div class="inline-flex !align-top mr-2">
              {{ $t('title.changeWorkspaceRoleTo') }}
            </div>

            <RolesBadge :border="false" :role="userRoleUpdateInfo.roles" class="inline-flex text-body"> </RolesBadge>
          </div>
        </template>
        <template #extraContent>
          <div class="flex flex-col gap-5 text-caption text-nc-content-gray">
            <NcAlert
              type="info"
              :show-icon="false"
              class="!p-3 bg-nc-bg-yellow-light dark:bg-nc-yellow-20 !border-nc-fill-yellow-light"
              description-class="!line-clamp-none"
            >
              <template #description>
                <div class="text-nc-content-yellow-dark">
                  <b>{{ $t('general.notice') }}:</b>
                  {{
                    userRoleUpdateInfo.collab?.isTeam
                      ? $t('msg.info.workspaceTeamRoleUpdateNotice')
                      : $t('msg.info.workspaceRoleUpdateNotice')
                  }}
                </div>
              </template>
            </NcAlert>
            <div v-if="showOverrideBaseRoleCheckbox" class="flex items-start gap-3">
              <div class="flex items-center h-5">
                <NcCheckbox v-model:checked="userRoleUpdateInfo.overrideBaseRole" />
              </div>

              <div class="flex flex-col gap-2">
                <div class="font-semibold">{{ $t('labels.applyToAllBases') }}</div>
                <div class="text-nc-content-gray-subtle">
                  {{ $t('msg.info.applyRoleToAllBasesHint') }}
                </div>
              </div>
            </div>
          </div>
        </template>
      </NcModalConfirm>
    </div>
  </div>
</template>

<style scoped lang="scss">
.badge-text {
  @apply text-[13px] pt-1 text-center;
}

/* The role chip is a table cell, so it reads at the table's own size. */
:deep(.nc-role-badge .badge-text) {
  @apply text-bodyDefaultSm;
}

/* NcSelect renders its value semibold by default; a filter is not an emphasis. */
.nc-ws-members-filter {
  :deep(.ant-select-selection-item) {
    @apply !font-normal;
  }
}

.nc-collaborator-table-container {
  &.nc-is-admin-panel {
    @apply h-[calc(100vh-144px)];

    @supports (height: 100dvh) {
      @apply h-[calc(100dvh-144px)];
    }
  }

  // Workspace home: Members is not an Admin route, so no sub-tab bar is on screen
  // and there is nothing to subtract beyond the topbar.
  &.nc-is-ws-members-list {
    @apply h-[calc(100vh-var(--topbar-height))];

    @supports (height: 100dvh) {
      @apply h-[calc(100dvh-var(--topbar-height))];
    }
  }

  // Hosted in the settings shell, which bounds the height.
  &.nc-is-settings-sidebar {
    @apply h-full;
  }
}
</style>

<style lang="scss">
/* Dropdowns render in a portal — scoped styles can't reach them. */
.nc-ws-members-filter-dropdown {
  .ant-select-item-option-content {
    @apply text-bodyDefaultSm;
  }
}
</style>
