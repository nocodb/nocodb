<script lang="ts" setup>
import { useTitle } from '@vueuse/core'

const route = useRoute()

const { te, t } = useI18n()

const { productName } = useBranding()

const { hasSidebar } = useSidebar('nc-left-sidebar')

const refreshSidebar = ref(false)

const sidebarReady = ref(false)

// Reactive so the fallback title follows the product name (incl. live-apply on
// a white-labelled instance); page-specific route titles still take precedence.
// Not restored on unmount (a page nesting this layout, or a layout switch): the next page owns the title.
useTitle(
  computed(() => (route.meta?.title && te(route.meta.title) ? `${t(route.meta.title)}` : productName.value)),
  { restoreOnUnmount: false },
)

watch(hasSidebar, (val) => {
  if (!val) {
    refreshSidebar.value = true
    nextTick(() => {
      refreshSidebar.value = false
    })
  }
})

onMounted(() => {
  until(() => document.querySelector('#nc-sidebar-left'))
    .toBeTruthy()
    .then(() => {
      sidebarReady.value = true
    })
})
</script>

<script lang="ts">
export default {
  name: 'DefaultLayout',
}
</script>

<template>
  <div class="w-full h-full">
    <Teleport v-if="sidebarReady" :to="hasSidebar ? '#nc-sidebar-left' : null" :disabled="!hasSidebar">
      <slot v-if="!refreshSidebar" name="sidebar" />
    </Teleport>

    <main class="ant-layout-content">
      <slot />
    </main>
  </div>
</template>
