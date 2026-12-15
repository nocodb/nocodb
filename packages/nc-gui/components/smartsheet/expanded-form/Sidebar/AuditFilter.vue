<script setup lang="ts">
const { auditFilter, visibleAudits, filteredAudits, isFiltered, fieldOptions, personOptions, canFilter, setFilter, clearFilter } =
  useRecordAuditFilter()

const isOpen = ref(false)

// A list is offered when there is something to choose between; a pick that is already set keeps its list.
const showFields = computed(() => fieldOptions.value.length > 1 || auditFilter.value.fields.length > 0)

const showPeople = computed(() => personOptions.value.length > 1 || auditFilter.value.people.length > 0)

const filterOption = (input: string, option: { label?: string }) => !!option.label?.toLowerCase().includes(input.toLowerCase())
</script>

<template>
  <NcDropdown v-if="canFilter" v-model:visible="isOpen" placement="bottomRight">
    <NcTooltip :title="$t('activity.filter')" placement="top" :arrow="false" :disabled="isOpen" class="flex">
      <NcButton
        type="text"
        size="small"
        icon-only
        :class="{ '!bg-nc-bg-brand': isFiltered || isOpen, '!border-1 !border-nc-border-brand': isFiltered }"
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
      <div class="w-83 max-w-[calc(100vw-1rem)] flex flex-col gap-3 p-3 bg-nc-bg-default" data-testid="nc-audit-filter-popover">
        <div class="flex items-center justify-between">
          <span class="text-bodyDefaultSm font-semibold text-nc-content-gray">{{ $t('activity.filter') }}</span>
          <NcButton type="text" size="xsmall" :disabled="!isFiltered" data-testid="nc-audit-filter-clear" @click="clearFilter">
            {{ $t('labels.clearAll') }}
          </NcButton>
        </div>

        <div v-if="showFields" class="flex flex-col gap-1.5">
          <span class="text-bodySm font-medium text-nc-content-gray-subtle">{{ $t('objects.field') }}</span>
          <NcSelect
            :value="auditFilter.fields"
            mode="multiple"
            show-search
            class="nc-audit-filter-select w-full"
            :placeholder="$t('labels.allFields')"
            :filter-option="filterOption"
            option-label-prop="label"
            dropdown-class-name="nc-audit-filter-select-dropdown"
            data-testid="nc-audit-filter-fields"
            @change="(fields: string[]) => setFilter({ fields })"
          >
            <a-select-option v-for="option of fieldOptions" :key="option.value" :value="option.value" :label="option.label">
              <div class="flex items-center gap-2 w-full" :data-testid="`nc-audit-filter-field-${option.value}`">
                <SmartsheetHeaderIcon
                  v-if="option.column"
                  :column="option.column"
                  class="!mx-0 !w-3.5 !h-3.5 flex-none"
                  color="text-nc-content-gray-muted"
                />
                <span class="flex-1 truncate">{{ option.label }}</span>
                <span class="nc-audit-filter-count">{{ option.count }}</span>
              </div>
            </a-select-option>
          </NcSelect>
        </div>

        <div v-if="showPeople" class="flex flex-col gap-1.5">
          <span class="text-bodySm font-medium text-nc-content-gray-subtle">{{ $t('labels.people') }}</span>
          <NcSelect
            :value="auditFilter.people"
            mode="multiple"
            show-search
            class="nc-audit-filter-select w-full"
            :placeholder="$t('labels.anyone')"
            :filter-option="filterOption"
            option-label-prop="label"
            dropdown-class-name="nc-audit-filter-select-dropdown"
            data-testid="nc-audit-filter-people"
            @change="(people: string[]) => setFilter({ people })"
          >
            <a-select-option v-for="option of personOptions" :key="option.value" :value="option.value" :label="option.label">
              <div class="flex items-center gap-2 w-full" :data-testid="`nc-audit-filter-person-${option.value}`">
                <GeneralUserIcon :user="option.user" size="small" class="flex-none" />
                <span class="flex-1 truncate">{{ option.label }}</span>
                <span class="nc-audit-filter-count">{{ option.count }}</span>
              </div>
            </a-select-option>
          </NcSelect>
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

<style lang="scss">
// A pick reads as "on": blue tags and blue selected rows. The select box itself is blue only while focused.
.nc-audit-filter-select.ant-select {
  .ant-select-selection-item {
    @apply !bg-nc-bg-brand !text-nc-content-brand border-1 border-nc-border-brand;
  }

  .ant-select-selection-item-remove {
    @apply !text-nc-content-brand;
  }
}

.nc-audit-filter-select-dropdown {
  .ant-select-item-option-selected:not(.ant-select-item-option-disabled) {
    @apply !bg-nc-bg-brand;

    .ant-select-item-option-content {
      @apply !text-nc-content-brand;
    }
  }

  // antd draws the selected check right after the count, so give them room.
  .ant-select-item-option-state {
    @apply ml-2 !text-nc-content-brand;
  }
}

.nc-audit-filter-count {
  @apply flex-none min-w-5 px-1.5 rounded-full bg-nc-bg-gray-light text-center text-xs font-medium text-nc-content-gray-subtle;
}
</style>
