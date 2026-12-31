<script setup lang="ts">
import type { WatchHandle } from 'vue'

const { $e, $state } = useNuxtApp()

const { isPaginationLoading } = storeToRefs(useViewsStore())
const reloadHook = inject(ReloadViewDataHookInj)!

const isReloading = ref(false)

const onClick = () => {
  $e('a:table:reload:navbar')
  // watch first so a very fast reload is still tracked
  const stop: WatchHandle = watch($state.isLoading, (isLoading) => {
    if (!isLoading) {
      isReloading.value = false
      stop?.()
    }
  })
  isReloading.value = true
  reloadHook.trigger()
}

watch(isReloading, () => {
  isPaginationLoading.value = isReloading.value
})
</script>

<template>
  <NcTooltip placement="bottom">
    <template #title> {{ $t('general.reload') }} </template>

    <div
      class="flex ml-1 items-center justify-center select-none cursor-pointer text-nc-content-gray-muted w-5.5 h-5.5 hover:bg-nc-bg-gray-light hover:text-nc-content-gray-extreme rounded"
    >
      <component
        :is="iconMap.reload"
        class="group-hover:text-primary h-4 w-4 nc-icon-reload text-nc-content-gray-disabled"
        :class="isReloading ? 'animate-spin' : ''"
        @click="onClick"
      />
    </div>
  </NcTooltip>
</template>
