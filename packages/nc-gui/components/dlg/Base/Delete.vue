<script lang="ts" setup>
const props = defineProps<{
  visible: boolean
  baseId: string
  base?: NcProject
}>()

const emits = defineEmits(['update:visible'])

const visible = useVModel(props, 'visible', emits)

const basesStore = useBases()
const { deleteProject, navigateToFirstProjectOrHome } = basesStore
const { bases } = storeToRefs(basesStore)

const { removeFromRecentViews } = useViewsStore()

const { refreshCommandPalette } = useCommandPalette()

const { dropBaseApps } = useAppsEntry()

// props.base is provided when the base lives in a different workspace (not in bases.value)
const base = computed(() => props.base ?? bases.value.get(props.baseId))

const isLoading = ref(false)

const onDelete = async () => {
  if (!base.value) return

  const toBeDeletedProject = JSON.parse(JSON.stringify(base.value))

  isLoading.value = true
  try {
    await deleteProject(toBeDeletedProject.id!)

    dropBaseApps(toBeDeletedProject.id!)

    refreshCommandPalette()

    visible.value = false

    if (toBeDeletedProject.id === basesStore.activeProjectId) {
      await navigateToFirstProjectOrHome()
    }
  } catch (e: any) {
    message.error(await extractSdkResponseErrorMsg(e))
  } finally {
    isLoading.value = false
    removeFromRecentViews({ baseId: toBeDeletedProject.id! })
  }
}
</script>

<template>
  <GeneralDeleteModal v-model:visible="visible" :entity-name="$t('objects.project')" :on-delete="onDelete">
    <template #entity-preview>
      <div
        v-if="base"
        class="flex flex-row items-center py-2.25 px-2.5 bg-nc-bg-gray-extralight rounded-lg text-nc-content-gray-subtle"
      >
        <GeneralProjectIcon
          :color="parseProp(base.meta).iconColor"
          :icon="parseProp(base.meta).icon"
          :type="base.type"
          :managed-app="{
            managed_app_master: base.managed_app_master,
            managed_app_id: base.managed_app_id,
          }"
          class="flex-none nc-view-icon w-5 h-5 -m-0.5"
        />
        <div
          class="text-ellipsis overflow-hidden select-none w-full pl-1.75"
          :style="{ wordBreak: 'keep-all', whiteSpace: 'nowrap', display: 'inline' }"
        >
          {{ base.title }}
        </div>
      </div>
      <DlgBaseDeleteCrossBaseLinks v-if="isEeUI && base" :base="base" />
    </template>
  </GeneralDeleteModal>
</template>
