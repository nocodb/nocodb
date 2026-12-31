<script setup lang="ts">
import type { AuditType } from 'nocodb-sdk'
import { timeAgo } from 'nocodb-sdk'
import NcTooltip from 'nc-ui/Tooltip.vue'

interface Props {
  sourceId: string
}

const props = defineProps<Props>()

const baseStore = useBase()

const { base } = storeToRefs(baseStore)

const { $api } = useNuxtApp()

const { t } = useI18n()

const isLoading = ref(false)

const audits = ref<null | Array<AuditType>>(null)

const totalRows = ref(0)

const currentPage = ref(1)

const currentLimit = ref(25)

const { appInfo } = useGlobal()

async function loadAudits(page = currentPage.value, limit = currentLimit.value) {
  try {
    if (!props.sourceId) return

    isLoading.value = true

    const { list, pageInfo } = await $api.base.auditList(base.value.id!, {
      offset: limit * (page - 1),
      limit,
      sourceId: props.sourceId,
    })

    audits.value = list
    totalRows.value = pageInfo.totalRows ?? 0
  } catch (e) {
    console.error(e)
  } finally {
    isLoading.value = false
  }
}

onMounted(async () => {
  if (audits.value === null) {
    await loadAudits(currentPage.value, currentLimit.value)
  }
})

const tableHeaderRenderer = (label: string) => () => h('div', { class: 'text-nc-content-gray-muted' }, label)

const columns = [
  {
    // Operation Type
    title: tableHeaderRenderer(t('labels.operationType')),
    dataIndex: 'op_type',
    key: 'op_type',
    width: 120,
  },
  {
    // Operation sub-type
    title: tableHeaderRenderer(t('labels.operationSubType')),
    dataIndex: 'op_sub_type',
    key: 'op_sub_type',
    width: 160,
  },
  {
    // Description
    title: tableHeaderRenderer(t('labels.description')),
    dataIndex: 'description',
    key: 'description',
    customRender: (value: { text: string }) => h('pre', {}, value.text),
    width: 350,
  },
  {
    // User
    title: tableHeaderRenderer(t('objects.user')),
    dataIndex: 'user',
    key: 'user',
    customRender: (value: { text: string }) => h('div', {}, value.text || 'Shared project'),
    width: 200,
  },
  {
    // Created
    title: tableHeaderRenderer(t('labels.created')),
    dataIndex: 'created_at',
    key: 'created_at',
    sort: 'desc',
    customRender: (value: { text: string }) =>
      h(NcTooltip, { placement: 'bottom' }, { default: () => timeAgo(value.text), title: () => value.text }),
    width: '13%',
  },
]
</script>

<template>
  <div class="h-full flex flex-col gap-4 w-full">
    <div v-if="!appInfo.auditEnabled" class="text-nc-content-red-medium">
      {{ $t('msg.info.auditLogsDisabled') }}
    </div>
    <div class="flex flex-row justify-between items-center">
      <h6 class="mb-4 first-letter:capital font-bold">Audit : {{ base.title }}</h6>
      <NcButton type="secondary" size="small" class="self-start" @click="() => loadAudits()">
        <!-- Reload -->
        <div class="flex items-center gap-2 text-nc-content-gray-subtle2 font-normal">
          <component :is="iconMap.reload" :class="{ 'animate-infinite animate-spin !text-success': isLoading }" />
          {{ $t('general.reload') }}
        </div>
      </NcButton>
    </div>

    <div class="h-[calc(100%_-_102px)] overflow-y-auto nc-scrollbar-thin">
      <div class="nc-audit-table relative w-full" data-testid="audit-tab-table">
        <table class="w-full table-fixed border-collapse text-bodyDefaultSm">
          <thead class="sticky top-0 z-1 bg-nc-bg-gray-extralight">
            <tr>
              <th
                v-for="column of columns"
                :key="column.key"
                class="border-1 border-nc-border-gray-medium p-2 text-left font-medium"
                :style="{ width: typeof column.width === 'number' ? `${column.width}px` : column.width }"
              >
                <component :is="column.title()" />
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="audit of audits ?? []" :key="audit.id" class="ant-table-row">
              <td
                v-for="column of columns"
                :key="column.key"
                class="ant-table-cell border-1 border-nc-border-gray-medium p-2 break-words"
              >
                <component :is="column.customRender({ text: audit[column.dataIndex] })" v-if="column.customRender" />
                <template v-else>{{ audit[column.dataIndex] }}</template>
              </td>
            </tr>
          </tbody>
        </table>
        <NcEmpty v-if="!isLoading && !audits?.length" :description="$t('labels.noData')" />
        <div v-if="isLoading" class="absolute inset-0 flex items-center justify-center bg-nc-bg-default opacity-60">
          <GeneralLoader size="large" />
        </div>
      </div>
    </div>
    <div v-if="+totalRows > currentLimit" class="flex flex-row justify-center items-center">
      <NcPagination
        v-model:current="currentPage"
        :page-size="currentLimit"
        :total="+totalRows"
        entity-name="audit"
        @update:current="(page: number) => loadAudits(page, currentLimit)"
      />
    </div>
  </div>
</template>

<style lang="scss" scoped>
.nc-audit-table pre {
  display: table;
  table-layout: fixed;
  width: 100%;
  white-space: break-spaces;
  font-size: unset;
  font-family: unset;
}

.pagination {
  .ant-select-dropdown {
    @apply !border-1 !border-nc-border-gray-medium;
  }
}
</style>
