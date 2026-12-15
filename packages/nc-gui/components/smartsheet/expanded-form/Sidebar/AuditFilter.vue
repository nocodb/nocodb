<script setup lang="ts">
const { auditFilter, visibleAudits, filteredAudits, isFiltered, fieldOptions, personOptions, canFilter, setFilter, clearFilter } =
  useRecordAuditFilter()

const isOpen = ref(false)

const isFieldsOpen = ref(false)

const isPeopleOpen = ref(false)

// The button unmounts while a record's changes reload; don't come back open.
watch(canFilter, (can) => {
  if (!can) isOpen.value = isFieldsOpen.value = isPeopleOpen.value = false
})

// A list is offered when there is something to choose between; a pick that is already set keeps its list.
const showFields = computed(() => fieldOptions.value.length > 1 || auditFilter.value.fields.length > 0)

const showPeople = computed(() => personOptions.value.length > 1 || auditFilter.value.people.length > 0)

// What the boxes show: the picks, named as the lists name them.
const pickedFields = computed(() =>
  auditFilter.value.fields.map((value) => fieldOptions.value.find((option) => option.value === value) ?? { value, label: value }),
)

const pickedPeople = computed(() =>
  auditFilter.value.people.map(
    (value) => personOptions.value.find((option) => option.value === value) ?? { value, label: value },
  ),
)

function removePick(key: 'fields' | 'people', value: string) {
  setFilter({ [key]: auditFilter.value[key].filter((picked) => picked !== value) })
}
</script>

<template>
  <!-- Escape closes the open list first, then the popover. -->
  <NcDropdown v-if="canFilter" v-model:visible="isOpen" placement="bottomRight" :auto-close="!isFieldsOpen && !isPeopleOpen">
    <NcTooltip :title="$t('activity.filter')" placement="top" :arrow="false" :disabled="isOpen" class="flex">
      <NcButton
        type="text"
        size="small"
        icon-only
        :class="{ '!bg-nc-bg-brand': isFiltered || isOpen }"
        :aria-label="$t('activity.filter')"
        :aria-expanded="isOpen"
        data-testid="nc-audit-filter-btn"
      >
        <template #icon>
          <span class="relative flex">
            <GeneralIcon
              icon="filter"
              class="w-4 h-4"
              :class="isFiltered || isOpen ? 'text-nc-content-brand' : 'text-nc-content-gray-muted'"
            />
            <span
              v-if="isFiltered"
              class="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-nc-fill-primary border-1 border-nc-bg-default"
              data-testid="nc-audit-filter-active-dot"
            />
          </span>
        </template>
      </NcButton>
    </NcTooltip>

    <template #overlay>
      <div
        class="w-83 max-w-[calc(100vw-1rem)] flex flex-col gap-3 p-3 rounded-lg bg-nc-bg-default"
        data-testid="nc-audit-filter-popover"
      >
        <div class="flex items-center justify-between">
          <span class="text-bodyDefaultSm font-semibold text-nc-content-gray">{{ $t('activity.filter') }}</span>
          <NcButton type="text" size="xsmall" :disabled="!isFiltered" data-testid="nc-audit-filter-clear" @click="clearFilter">
            {{ $t('labels.clearAll') }}
          </NcButton>
        </div>

        <div v-if="showFields" class="flex flex-col gap-1.5">
          <span class="text-bodySm font-medium text-nc-content-gray-subtle">{{ $t('objects.field') }}</span>
          <NcListDropdown v-model:is-open="isFieldsOpen" default-slot-wrapper-class="w-full">
            <SmartsheetExpandedFormSidebarAuditFilterPicks
              :picks="pickedFields"
              :placeholder="$t('labels.allFields')"
              data-testid="nc-audit-filter-fields"
              @remove="removePick('fields', $event)"
            />
            <GeneralIcon
              icon="chevronDown"
              class="flex-none h-4 w-4 text-nc-content-gray-muted transition-transform"
              :class="{ 'transform rotate-180': isFieldsOpen }"
            />

            <template #overlay="{ onEsc }">
              <NcList
                v-model:open="isFieldsOpen"
                :value="auditFilter.fields"
                :list="fieldOptions"
                is-multi-select
                :close-on-select="false"
                :search-input-placeholder="$t('placeholder.searchFields')"
                variant="medium"
                class="!w-auto min-w-72"
                wrapper-class-name="!h-auto"
                @update:value="setFilter({ fields: $event as string[] })"
                @escape="onEsc"
              >
                <template #listItemExtraLeft="{ option }">
                  <SmartsheetHeaderIcon v-if="option.column" :column="option.column" color="text-nc-content-gray-muted" />
                </template>
                <template #listItemExtraRight="{ option }">
                  <span class="flex-none text-captionSm text-nc-content-gray-muted" data-testid="nc-audit-filter-field-count">
                    {{ option.count }}
                  </span>
                </template>
              </NcList>
            </template>
          </NcListDropdown>
        </div>

        <div v-if="showPeople" class="flex flex-col gap-1.5">
          <span class="text-bodySm font-medium text-nc-content-gray-subtle">{{ $t('objects.users') }}</span>
          <NcListDropdown v-model:is-open="isPeopleOpen" default-slot-wrapper-class="w-full">
            <SmartsheetExpandedFormSidebarAuditFilterPicks
              :picks="pickedPeople"
              :placeholder="$t('labels.allUsers')"
              data-testid="nc-audit-filter-people"
              @remove="removePick('people', $event)"
            />
            <GeneralIcon
              icon="chevronDown"
              class="flex-none h-4 w-4 text-nc-content-gray-muted transition-transform"
              :class="{ 'transform rotate-180': isPeopleOpen }"
            />

            <template #overlay="{ onEsc }">
              <NcList
                v-model:open="isPeopleOpen"
                :value="auditFilter.people"
                :list="personOptions"
                is-multi-select
                :close-on-select="false"
                :search-input-placeholder="$t('placeholder.searchUsers')"
                variant="medium"
                class="!w-auto min-w-72"
                wrapper-class-name="!h-auto"
                @update:value="setFilter({ people: $event as string[] })"
                @escape="onEsc"
              >
                <template #listItemExtraLeft="{ option }">
                  <GeneralUserIcon :user="option.user" size="small" class="flex-none" />
                </template>
                <template #listItemExtraRight="{ option }">
                  <span class="flex-none text-captionSm text-nc-content-gray-muted" data-testid="nc-audit-filter-person-count">
                    {{ option.count }}
                  </span>
                </template>
              </NcList>
            </template>
          </NcListDropdown>
        </div>

        <div class="pt-2.5 border-t-1 border-nc-border-gray-light text-bodySm text-nc-content-gray-muted">
          {{
            $t('labels.audit.filterShowing', { shown: filteredAudits.length, total: visibleAudits.length }, visibleAudits.length)
          }}
        </div>
      </div>
    </template>
  </NcDropdown>
</template>
