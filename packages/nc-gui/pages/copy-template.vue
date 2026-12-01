<script lang="ts" setup>
const route = useRoute()

const { $api } = useNuxtApp()

const { sharedBaseId, isUseThisTemplate, options, templateName, sourceUrl } = useCopySharedBase()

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

const getSharedBaseTitle = async (uuid: string, origin: string | null) => {
  if (!uuid) return

  try {
    // When the template is hosted on another domain, read its title from that
    // host directly (the public meta endpoint is open / CORS-enabled); otherwise
    // use the local API client.
    const sharedBaseMeta = origin
      ? await $fetch<{ base_title?: string }>(`${origin}/api/v2/public/shared-base/${uuid}/meta`)
      : await $api.public.sharedBaseGet(uuid)

    templateName.value = ((sharedBaseMeta as any)?.base_title as string) ?? ''
  } catch (e: any) {
    console.error(e)
  }
}

onMounted(async () => {
  isUseThisTemplate.value = true

  options.value.includeData = true
  options.value.includeViews = true

  const { uuid, origin } = parseBaseParam(route.query.base as string)

  sharedBaseId.value = uuid

  sourceUrl.value = (route.query.source as string) || origin || null

  if (forcedProjectId?.value) forcedProjectId.value = undefined

  await getSharedBaseTitle(uuid, sourceUrl.value)

  navigateTo(`/`)
})
</script>

<template>
  <div></div>
</template>

<style scoped></style>
