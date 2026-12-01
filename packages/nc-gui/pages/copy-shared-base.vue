<script lang="ts" setup>
const route = useRoute()

const { sharedBaseId, isUseThisTemplate, options, sourceUrl } = useCopySharedBase()

const { forcedProjectId } = storeToRefs(useBase())

// `route.query.base` may be a bare uuid or a full shared-base URL
// (e.g. https://app.nocodb.com/base/<uuid>). An explicit `?source=<origin>` wins.
const parseBaseParam = (raw: string) => {
  try {
    const url = new URL(raw)
    const match = url.pathname.match(/\/base\/([^/?#]+)/)
    return { uuid: match?.[1] ?? raw, origin: url.origin as string | null }
  } catch {
    return { uuid: raw, origin: null as string | null }
  }
}

onMounted(() => {
  isUseThisTemplate.value = false

  options.value.includeData = true
  options.value.includeViews = true

  const { uuid, origin } = parseBaseParam(route.query.base as string)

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
