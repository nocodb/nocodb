<script lang="ts" setup>
const route = useRoute()

const { sharedBaseId, isUseThisTemplate, options, sourceUrl } = useCopySharedBase()

const { forcedProjectId } = storeToRefs(useBase())

onMounted(() => {
  isUseThisTemplate.value = false

  options.value.includeData = true
  options.value.includeViews = true
  options.value.includeInterfaces = true

  // An explicit `?source=<origin>` wins over the origin of a full URL in `base`.
  const { uuid, origin } = parseSharedBaseParam(route.query.base as string)

  sharedBaseId.value = uuid

  sourceUrl.value = (route.query.source as string) || origin || null

  if (forcedProjectId?.value) forcedProjectId.value = undefined

  navigateTo(`/`)
})
</script>

<template>
  <div></div>
</template>

<style scoped></style>
