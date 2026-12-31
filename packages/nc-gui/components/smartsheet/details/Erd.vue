<script lang="ts" setup>
// When rendered inside a modal (from the view 3-dot menu) we fill the modal body
// instead of the full viewport.
defineProps<{ inModal?: boolean }>()

const { activeTable, baseTables } = storeToRefs(useTablesStore())

const { openedProject } = storeToRefs(useBases())

const isDataLoaded = computed(() => {
  return openedProject.value && baseTables.value.get(openedProject.value.id!)
})
</script>

<template>
  <div
    class="flex flex-col py-4"
    :class="{ 'h-full': inModal }"
    :style="inModal ? undefined : 'height: calc(100vh - (var(--topbar-height) * 2))'"
  >
    <div v-if="!isDataLoaded" class="h-full w-full flex flex-col justify-center items-center">
      <GeneralLoader size="xlarge" />
    </div>

    <Suspense v-else>
      <LazyErdView :table="activeTable" :source-id="activeTable?.source_id" :show-all-columns="false" />
      <template #fallback>
        <div class="h-full w-full flex flex-col justify-center items-center mt-28">
          <GeneralLoader size="xlarge" />
        </div>
      </template>
    </Suspense>
  </div>
</template>
