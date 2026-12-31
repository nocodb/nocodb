<script lang="ts" setup>
import { CURRENT_USER_TOKEN, type UserFieldRecordType } from 'nocodb-sdk'
import NcCheckbox from 'nc-ui/Checkbox.vue'
import NcCheckboxGroup from 'nc-ui/CheckboxGroup.vue'
import NcRadio from 'nc-ui/Radio.vue'
import NcRadioGroup from 'nc-ui/RadioGroup.vue'
import { addInvitedUsersToValue, extractUserKeys, getOptions, getSelectedUsers, getSystemUserFilterOptions } from './utils'
import MdiCloseCircle from '~icons/mdi/close-circle'

interface Props {
  modelValue?: UserFieldRecordType[] | UserFieldRecordType | string | null
  rowIndex?: number
  location?: 'cell' | 'filter'
  forceMulti?: boolean
  options?: UserFieldRecordType[]
}

const { modelValue, forceMulti, options: userOptions, location } = defineProps<Props>()

const emit = defineEmits(['update:modelValue'])

const { isMobileMode } = useGlobal()

const { t } = useI18n()

const { getColor } = useTheme()

const meta = inject(MetaInj)!

const isInFilter = inject(IsInFilterInj, ref(false))

const column = inject(ColumnInj)!

const readOnly = inject(ReadonlyInj)!

const isEditable = inject(EditModeInj, ref(false))

const activeCell = inject(ActiveCellInj, ref(false))

const basesStore = useBases()

const { basesUser } = storeToRefs(basesStore)

const baseUsers = computed(() => (meta.value.base_id ? basesUser.value.get(meta.value.base_id) || [] : []))

const idUserMap = computed(() => {
  return baseUsers.value.reduce((acc, user) => {
    acc[user.id] = user
    acc[user.email] = user
    return acc
  }, {} as Record<string, any>)
})

const { resolvedUsers, resolveUsers } = useResolveUsers()

// Stored users outside the collaborator list: shown, never offered in the picker
const unresolvedKeys = computed(() =>
  isInFilter.value ? [] : extractUserKeys(modelValue).filter((key) => key !== CURRENT_USER_TOKEN && !idUserMap.value[key]),
)

watch(
  [unresolvedKeys, () => meta.value?.base_id, () => meta.value?.id],
  ([keys, baseId, tableId]) => {
    if (keys.length && baseId && tableId) resolveUsers(baseId, tableId, keys)
  },
  { immediate: true },
)

const resolvedOptions = computed<UserFieldRecordType[]>(() =>
  unresolvedKeys.value
    .map((key) => resolvedUsers.value.get(key))
    .filter((u): u is UserFieldRecordType => !!u)
    .map((u) => ({
      id: u.id,
      email: u.email,
      display_name: u.display_name,
      meta: u.meta,
      deleted: true,
    })),
)

// use both ActiveCellInj or EditModeInj to determine the active state
// since active will be false in case of form view
const active = computed(() => activeCell.value || isEditable.value)

const isForm = inject(IsFormInj, ref(false))

const isEditColumn = inject(EditColumnInj, ref(false))

const isPublic = inject(IsPublicInj, ref(false))

const isInterfaceUi = useIsInterfaceUi()

const isMultiple = computed(() => forceMulti || (column.value.meta as { is_multi: boolean; notify: boolean })?.is_multi)

const rowHeight = inject(RowHeightInj, ref(undefined))

const isSurveyForm = inject(IsSurveyFormInj, ref(false))

const aselect = ref<any>()

const isOpen = ref(false)

const isFocusing = ref(false)

const isKanban = inject(IsKanbanInj, ref(false))

const canvasSelectCell = inject(CanvasSelectCellInj, null)

const searchVal = ref<string | null>()

const { isUIAllowed } = useRoles()

const { showEEFeatures, showUpgradeToUseCurrentUserFilter } = useEeConfig()

const isFormListView = computed(() => !isEditColumn.value && isForm.value && parseProp(column.value.meta)?.isList)

const options = computed(() => {
  const currentUserField: any[] = []
  if (isEeUI && (isInFilter.value || isEditColumn.value) && showEEFeatures.value) {
    currentUserField.push({
      id: CURRENT_USER_TOKEN,
      display_name: t('title.currentUser'),
      email: CURRENT_USER_TOKEN,
    })
  }
  const systemUsers = isInFilter.value ? getSystemUserFilterOptions(column.value) : []

  return [
    ...currentUserField,
    ...(userOptions ?? getOptions(column.value, false, isForm.value, baseUsers.value)),
    ...resolvedOptions.value,
    ...systemUsers,
  ]
})

const nonDeletedOptions = computed(() => {
  return options.value.filter((op) => !op.deleted)
})

const filteredOptions = computed(() => {
  return nonDeletedOptions.value.filter((op) => {
    return searchVal.value ? searchCompare([op.display_name, op.email], searchVal.value) : true
  })
})

const optionsMap = computed(() => {
  return options.value.reduce((acc, op) => {
    if (op.id) {
      acc[op.id] = op
    }
    if (op.email) {
      acc[op.email.trim()] = op
    }
    return acc
  }, {} as Record<string, (typeof options.value)[number]>)
})

const hasEditRoles = computed(() => isUIAllowed('dataEdit'))

const editAllowed = computed(() => (hasEditRoles.value || isForm.value) && active.value)

// Inviting is a collaborator action: never from forms, filters, field settings, public or interface pages.
const canInvite = computed(
  () =>
    !!meta.value?.base_id &&
    hasEditRoles.value &&
    !readOnly.value &&
    !isForm.value &&
    !isInFilter.value &&
    !isEditColumn.value &&
    !isPublic.value &&
    !isInterfaceUi.value &&
    isUIAllowed('userInvite'),
)

// Mounted at app level: the cell editor can unmount while the dialog is open.
const InviteDlg = resolveComponent('CellUserInviteDlg')

// Bumped to remount (close) the hover card once its invite dialog opens.
const noAccessCardKey = ref(0)

const searchedEmail = computed(() => {
  const value = searchVal.value?.trim() ?? ''
  return validateEmail(value) ? value : ''
})

const vModel = computed({
  get: () => {
    return getSelectedUsers(optionsMap.value, modelValue)
  },
  set: (val) => {
    // @ts-expect-error antd select returns string[] instead of { label: string, value: string }[]
    if (
      isEeUI &&
      val.includes(CURRENT_USER_TOKEN) &&
      showUpgradeToUseCurrentUserFilter({ triggerSource: 'cell-user-current-user-filter' })
    )
      return

    // Clear search query after selection is made
    searchVal.value = ''

    const value: string[] = []
    if (val && val.length) {
      val.forEach((item) => {
        // @ts-expect-error antd select returns string[] instead of { label: string, value: string }[]
        const user = options.value.find((u) => u.id === item)
        if (user) {
          value.push(user.id)
        }
      })
    }
    if (isMultiple.value) {
      emit('update:modelValue', val?.length ? value.join(',') : null)
    } else {
      emit('update:modelValue', val?.length ? value[value.length - 1] : null)
      isOpen.value = false
    }
  },
})

// Match by id: public form metas send every user with `email: ''`
const selectedIds = computed(() => new Set(vModel.value.map((item) => item.value)))

const vModelListLayout = computed(() => {
  if (isMultiple.value) {
    return (vModel.value || []).map((item) => item.value)
  } else {
    return (vModel.value || [])?.[0]?.value || ''
  }
})

// Same name as the read-only cell and the grid (display name, else the name from the email).
function tagLabel(val: string, label: string) {
  if (val === CURRENT_USER_TOKEN) return label

  const selected = vModel.value.find((u) => u.value === val)

  return selected ? extractUserDisplayNameOrEmail(selected) || label : label
}

watch(isOpen, (n, _o) => {
  // If it is form list view then we don't need to do anything here
  if (isFormListView.value) return

  if (!n) searchVal.value = ''

  if (editAllowed.value) {
    if (!n) {
      aselect.value?.$el?.querySelector('input')?.blur()
    } else {
      aselect.value?.$el?.querySelector('input')?.focus({ preventScroll: true })
    }
  }
})

// set isOpen to false when active cell is changed
watch(active, (n, _o) => {
  if (!n) isOpen.value = false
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
          e.stopPropagation()
          toggleMenu()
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

// The press that closed the list, so the select's own handler still stops it
let escapeThatClosed: KeyboardEvent | undefined

// close dropdown list on escape
useSelectedCellKeydownListener(
  isOpen,
  (e) => {
    if (e.key === 'Escape') {
      isOpen.value = false
      escapeThatClosed = e
      canvasSelectCell?.trigger()
      // The menu or dialog around it takes the next press
      if (isForm.value) e.stopPropagation()
    }
  },
  {
    isGridCell: false,
    immediate: true,
  },
)

const search = (text: string) => {
  searchVal.value = text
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

function toggleMenu() {
  if (isFocusing.value) return

  isOpen.value = editAllowed.value && !isOpen.value
}

const handleClose = (e: MouseEvent) => {
  // close dropdown if clicked outside of dropdown
  if (
    isOpen.value &&
    aselect.value &&
    !aselect.value.$el.contains(e.target) &&
    !document.querySelector('.nc-dropdown-user-select-cell.active')?.contains(e.target as Node)
  ) {
    // loose focus when clicked outside
    isEditable.value = false
    isOpen.value = false
  }
}

useEventListener(document, 'click', handleClose, true)

// search with email or display_name
const filterOption = (input: string, option: any): boolean => {
  const opt = options.value.find((o) => o.id === option.value)
  if (!opt) return false

  return searchCompare([opt.display_name, opt.email], input)
}

function openInviteDlg(email = '', addToRecord = false) {
  const baseId = meta.value?.base_id
  if (!baseId) return

  isOpen.value = false
  noAccessCardKey.value++

  const isDlgOpen = ref(true)

  const { close } = useDialog(InviteDlg, {
    'modelValue': isDlgOpen,
    'onUpdate:modelValue': () => {
      isDlgOpen.value = false
      close(1000)
    },
    baseId,
    email,
    addToRecord,
    'onInvited': async (emails: string[]) => {
      // Refresh first: it turns invited chips active and resolves new emails to ids.
      await basesStore.getBaseUsers({ baseId, force: true })
      if (addToRecord) addUsersToRecord(baseId, emails)
    },
  })
}

function addUsersToRecord(baseId: string, emails: string[]) {
  const value = addInvitedUsersToValue({
    value: modelValue,
    emails,
    baseUsers: basesUser.value.get(baseId) || [],
    isMultiple: isMultiple.value,
  })
  if (value !== undefined) emit('update:modelValue', value)
}

// check if user is part of the base
const isCollaborator = (userIdOrEmail) => {
  const baseUser = idUserMap.value?.[userIdOrEmail]
  if (baseUser) return !baseUser.deleted

  return !resolvedUsers.value.has(userIdOrEmail)
}

const onKeyDown = (e: KeyboardEvent) => {
  // Tab
  if (e.key === 'Tab') {
    isOpen.value = false
    return
  } else if (e.key === 'Escape') {
    if ((isOpen.value || escapeThatClosed === e) && !isForm.value) e.stopPropagation()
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
const isExpandedForm = inject(IsExpandedFormOpenInj, ref(false))
const isCanvasInjected = inject(IsCanvasInjectionInj, false)
const isGrid = inject(IsGridInj, ref(false))
const isUnderLookup = inject(IsUnderLookupInj, ref(false))
const canvasCellEventData = inject(CanvasCellEventDataInj, reactive<CanvasCellEventDataInjType>({}))
onMounted(() => {
  if (isGrid.value && isCanvasInjected && !isExpandedForm.value && !isEditColumn.value && !isUnderLookup.value) {
    forcedNextTick(() => {
      onFocus()
      const key = canvasCellEventData.keyboardKey
      if (key && isSinglePrintableKey(key)) {
        searchVal.value = key
      }
    })
  }
})
</script>

<template>
  <div
    class="nc-cell-field nc-user-select h-full w-full flex items-center"
    :class="{ 'read-only': readOnly }"
    @click="toggleMenu"
  >
    <div v-if="isFormListView" class="w-full max-w-full">
      <div class="rounded-lg border-1 border-nc-border-gray-medium w-full max-w-full">
        <div v-if="nonDeletedOptions.length > 6" class="border-b-1 border-nc-border-gray-medium pl-1 group" @click.stop>
          <NcInput
            ref="inputRef"
            v-model:value="searchVal"
            :placeholder="$t('general.search')"
            class="nc-user-select-search-field-input !pl-2 !pr-1.5 flex-1 !py-2"
            allow-clear
            autocomplete="off"
            :bordered="false"
          >
            <template #prefix>
              <GeneralIcon icon="search" class="nc-search-icon text-nc-content-gray-muted opacity-50 h-4 w-4 mr-1.5" /> </template
          ></NcInput>
        </div>
        <div class="w-full max-w-full max-h-[328px] nc-scrollbar-thin p-1">
          <component
            :is="isMultiple ? NcCheckboxGroup : NcRadioGroup"
            :value="vModelListLayout"
            :disabled="readOnly || !editAllowed"
            class="nc-field-layout-list nc-user-select-list"
            @update:value="
              (value) => {
                vModel = isMultiple ? value : [value]
              }
            "
          >
            <!-- If we have not rendered all options then update value will not work properly so we have to use display: hidden on option which is not visible -->
            <template v-for="op of options" :key="op.id || op.email">
              <component
                :is="isMultiple ? NcCheckbox : NcRadio"
                v-if="!op.deleted"
                :key="op.id || op.email"
                :value="op.id"
                :data-testid="`select-option-${column.title}-${location === 'filter' ? 'filter' : rowIndex}`"
                :class="[
                  `nc-select-option-${toSafeClassName(column.title)}-${op.email}`,
                  {
                    '!hidden nc-hidden-option': !searchCompare([op.display_name, op.email], searchVal ?? ''),
                  },
                ]"
              >
                <div class="w-full flex gap-2 items-center py-1.5">
                  <GeneralUserIcon :user="op" size="base" class="flex-none" :disabled="!isCollaborator(op.id || op.email)" />

                  <div class="flex flex-col w-[calc(100%_-_40px)]">
                    <div class="w-full flex gap-3">
                      <NcTooltip
                        class="text-small !leading-5 font-row capitalize truncate max-w-full text-nc-content-gray"
                        :class="{
                          '!text-nc-content-gray-muted': !isCollaborator(op.id || op.email),
                        }"
                        show-on-truncate-only
                        placement="bottom"
                      >
                        <template #title>
                          {{ extractUserDisplayNameOrEmail(op) }}
                        </template>
                        {{ extractUserDisplayNameOrEmail(op) }}
                      </NcTooltip>
                    </div>
                    <NcTooltip
                      class="text-xs !leading-4 text-nc-content-gray-muted truncate max-w-full"
                      show-on-truncate-only
                      placement="bottom"
                    >
                      <template #title>
                        {{
                          op.email === CURRENT_USER_TOKEN
                            ? $t(isEditColumn ? 'title.defaultToLoggedInUser' : 'title.filteredByLoggedInUser')
                            : op.email
                        }}
                      </template>

                      {{
                        op.email === CURRENT_USER_TOKEN
                          ? $t(isEditColumn ? 'title.defaultToLoggedInUser' : 'title.filteredByLoggedInUser')
                          : op.email
                      }}
                    </NcTooltip>
                  </div>
                </div>
              </component>
            </template>
          </component>

          <div
            v-if="nonDeletedOptions.length && searchVal && !filteredOptions.length"
            class="h-full text-center flex items-center justify-center gap-3 mt-4"
          >
            <NcEmpty :description="$t('labels.noUsersFound')" class="!my-0" />
          </div>
        </div>
      </div>
      <div
        v-if="!readOnly && !isMultiple && vModel.length"
        class="inline-block px-2 pt-2 cursor-pointer text-xs text-nc-content-gray-muted hover:text-nc-content-gray"
        @click="vModel = []"
      >
        {{ $t('labels.clearSelection') }}
      </div>
    </div>

    <NcSelectBase
      v-else
      ref="aselect"
      v-model:value="vModel"
      mode="multiple"
      class="w-full overflow-hidden"
      :placeholder="isEditColumn ? $t('labels.optional') : ''"
      :bordered="false"
      clear-icon
      :show-search="!isMobileMode"
      :show-arrow="editAllowed && !readOnly"
      :open="isOpen && editAllowed"
      :disabled="readOnly || !editAllowed"
      :class="{ 'caret-transparent': !hasEditRoles }"
      :item-size="isInFilter ? 'medium' : 'relaxed'"
      :dropdown-class-name="`nc-dropdown-user-select-cell !min-w-[256px] ${isInFilter ? '!min-w-[256px]' : '!min-w-[180px]'}  ${
        isOpen ? 'active' : ''
      }`"
      :filter-option="filterOption"
      :search-value="searchVal ?? ''"
      @search="search"
      @focus="onFocus"
      @blur="isOpen = false"
      @keydown="onKeyDown"
    >
      <template #suffixIcon>
        <GeneralIcon icon="arrowDown" class="text-nc-content-gray-subtle nc-select-expand-btn" />
      </template>
      <template #notFoundContent>
        <NcEmpty :description="$t('labels.noUsersFound')" class="!my-0" />
      </template>
      <template v-if="canInvite" #dropdownRender="{ menuNode: menu }">
        <component :is="menu" />
        <NcDivider class="!my-1" />
        <!-- mousedown.prevent keeps the select open until the click lands -->
        <div
          v-e="['c:base:invite:cell:open', { source: 'picker' }]"
          class="nc-user-select-invite-btn mx-1.5 px-2 min-h-8 xs:min-h-13 flex items-center gap-2 rounded-md cursor-pointer text-small font-row text-nc-content-gray hover:bg-nc-bg-gray-light"
          data-testid="nc-user-cell-invite-new-user"
          @mousedown.prevent
          @click.stop="openInviteDlg(searchedEmail, true)"
        >
          <GeneralIcon icon="ncUserPlus" class="flex-none h-3.5 w-3.5 text-nc-content-gray-muted" />
          <span class="truncate">{{ $t('activity.inviteNewUser') }}</span>
        </div>
      </template>
      <template v-for="op of options" :key="op.id || op.email">
        <NcSelectOption
          v-if="!op.deleted"
          :value="op.id"
          :data-testid="`select-option-${column.title}-${location === 'filter' ? 'filter' : rowIndex}`"
          :class="[
            `nc-select-option-${toSafeClassName(column.title)}-${op.email}`,
            {
              'nc-select-option-current-user mb-2': op.email === CURRENT_USER_TOKEN,
            },
          ]"
          @click.stop
        >
          <div
            v-if="op.email === CURRENT_USER_TOKEN"
            class="absolute -bottom-1 w-[calc(100%_+_16px)] border-b-1 border-nc-border-gray-medium -ml-4"
          ></div>
          <div class="w-full flex gap-2 items-center">
            <GeneralUserIcon :user="op" size="base" class="flex-none" :show-placeholder-icon="op.email === CURRENT_USER_TOKEN" />

            <div
              class="flex flex-col"
              :class="{
                'w-[calc(100%_-_32px)]': !selectedIds.has(op.id),
                'w-[calc(100%_-_68px)]': selectedIds.has(op.id),
              }"
            >
              <div class="w-full flex gap-3">
                <NcTooltip
                  class="text-small !leading-5 font-row capitalize truncate max-w-full"
                  :class="{
                    'text-nc-content-brand': op.email === CURRENT_USER_TOKEN,
                    'text-nc-content-gray': op.email !== CURRENT_USER_TOKEN,
                  }"
                  show-on-truncate-only
                  placement="bottom"
                >
                  <template #title>
                    {{ extractUserDisplayNameOrEmail(op) }}
                  </template>
                  {{ extractUserDisplayNameOrEmail(op) }}
                </NcTooltip>
              </div>
              <NcTooltip
                class="text-xs !leading-4 text-nc-content-gray-muted truncate max-w-full"
                show-on-truncate-only
                placement="bottom"
              >
                <template #title>
                  {{
                    op.email === CURRENT_USER_TOKEN
                      ? $t(isEditColumn ? 'title.defaultToLoggedInUser' : 'title.filteredByLoggedInUser')
                      : op.email
                  }}
                </template>

                {{
                  op.email === CURRENT_USER_TOKEN
                    ? $t(isEditColumn ? 'title.defaultToLoggedInUser' : 'title.filteredByLoggedInUser')
                    : op.email
                }}
              </NcTooltip>
            </div>
            <GeneralIcon
              v-if="selectedIds.has(op.id)"
              id="nc-selected-item-icon"
              icon="check"
              class="flex-none text-primary w-4 h-4"
            />
          </div>
        </NcSelectOption>
      </template>

      <template #tagRender="{ label, value: val, onClose }">
        <NcTooltip
          v-if="options.find((el) => el.id === val)"
          :key="`${val}-${noAccessCardKey}`"
          :disabled="isCollaborator(val) || val === CURRENT_USER_TOKEN || isInFilter || isEditColumn || isPublic"
          color="light"
          placement="top"
          :arrow="false"
          overlay-class-name="nc-user-no-access-tooltip"
          class="flex"
        >
          <template #title>
            <CellUserNoAccessCard
              :user="optionsMap[val] ?? { email: label }"
              :can-invite="canInvite"
              @invite="openInviteDlg(optionsMap[val]?.email ?? '', false)"
            />
          </template>
          <NcTag
            class="rounded-tag nc-selected-option !pl-0"
            :class="{
              '!my-0': !rowHeight || rowHeight === 1,
            }"
            :style="{ display: 'flex', alignItems: 'center' }"
            :color="
              val === CURRENT_USER_TOKEN
                ? themeV4Colors.brand[50]
                : getColor('var(--nc-bg-gray-medium)', 'var(--nc-bg-gray-light)')
            "
            :closable="editAllowed && ((vModel?.length ?? 0) > 1 || !column?.rqd)"
            :close-icon="h(MdiCloseCircle, { class: ['ms-close-icon'] })"
            @click="onTagClick($event, onClose)"
            @close="onClose"
          >
            <span
              :style="{
                color: getSelectTypeOptionTextColor(getColor('var(--nc-bg-gray-medium)', 'var(--nc-bg-gray-light)'), getColor),
              }"
              class="flex items-stretch gap-2"
              :class="{ 'text-sm': isKanban, 'text-small': !isKanban }"
            >
              <div>
                <GeneralUserIcon
                  size="auto"
                  :user="{
                    display_name: !label?.includes('@') ? label.trim() : '',
                    email: label,
                    meta: options.find((el) => el.id === val)?.meta,
                  }"
                  class="!text-[0.5rem] !h-[16.8px]"
                  :class="{
                    '!bg-nc-bg-default': val === CURRENT_USER_TOKEN,
                  }"
                  :is-deleted="!isCollaborator(val)"
                  :disabled="!isCollaborator(val)"
                  :show-placeholder-icon="val === CURRENT_USER_TOKEN"
                />
              </div>
              <span
                :class="{
                  'text-nc-content-gray-muted': !isCollaborator(val) && val !== CURRENT_USER_TOKEN,
                  'text-nc-content-brand': val === CURRENT_USER_TOKEN,
                  'font-medium': isInFilter || isEditColumn,
                }"
              >
                {{ tagLabel(val, label) }}
              </span>
            </span>
          </NcTag>
        </NcTooltip>
      </template>
    </NcSelectBase>
  </div>
</template>

<style scoped lang="scss">
.ms-close-icon {
  color: rgba(var(--rgb-base), 0.25);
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
  margin-inline-end: -6px;
  margin-inline-start: 3px;
}

.ms-close-icon:before {
  display: block;
}

.ms-close-icon:hover {
  color: rgba(var(--rgb-base), 0.45);
}

.read-only {
  .ms-close-icon {
    display: none;
  }
}

.rounded-tag {
  @apply bg-nc-bg-gray-medium px-2 rounded-xl;
}

:deep(.ant-tag) {
  /* keep in sync with .rounded-tag above */
  @apply bg-nc-bg-gray-medium px-2 rounded-xl my-[1px];
}

:deep(.ant-select-selection-overflow-item) {
  @apply flex overflow-hidden;
}

:deep(.ant-select-selection-overflow) {
  @apply flex-nowrap overflow-hidden max-w-[fit-content];
}

.nc-user-select:not(.read-only) {
  :deep(.ant-select-selector),
  :deep(.ant-select-selector input) {
    @apply !cursor-pointer;
  }
}

:deep(.ant-select-selector) {
  @apply !ps-0 flex-nowrap;
}

:deep(.ant-select-selection-search-input) {
  @apply !text-small;
}

:deep(.nc-user-avatar) {
  @apply min-h-[16.8px];
}

:deep(.nc-select-option-current-user) {
  @apply relative;
}
</style>

<style lang="scss">
.nc-user-no-access-tooltip {
  // Ant caps tooltips at 250px; the card sets its own width.
  @apply !max-w-none;

  .ant-tooltip-inner {
    @apply !p-0 !rounded-lg !overflow-hidden !bg-nc-bg-default !border-1 !border-nc-border-gray-medium !shadow-overlay;
  }
}

.ant-select-dropdown.nc-dropdown-user-select-cell {
  .ant-select-item-option-content {
    @apply w-full;
  }

  .ant-select-item-option-state {
    @apply !hidden;
  }
}
</style>
