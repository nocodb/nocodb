<script lang="ts" setup>
const route = useRoute()

const { $api } = useNuxtApp()

const { appInfo } = useGlobal()

const { sharedBaseId, isUseThisTemplate, options, templateName, sourceUrl } = useCopySharedBase()

const { forcedProjectId } = storeToRefs(useBase())

const getSharedBaseTitle = async (uuid: string, origin: string | null) => {
  if (!uuid) return

  // Only ask a host the backend would pull from; any other origin is rejected on install.
  if (origin && !(appInfo.value.templateSourceOrigins ?? []).includes(origin)) return

  try {
    // When the template is hosted on another domain, read its title from that
    // host directly (the public meta endpoint is open / CORS-enabled); otherwise
    // use the local API client.
    const sharedBaseMeta = origin
      ? await $fetch<{ base_title?: string }>(`${origin}/api/v2/public/shared-base/${uuid}/meta`)
      : await $api.public.sharedBaseGet(uuid)

    templateName.value = sharedBaseMeta?.base_title ?? ''
  } catch (e: any) {
    console.error(e)
  }
}

onMounted(async () => {
  isUseThisTemplate.value = true

  options.value.includeData = true
  options.value.includeViews = true
  options.value.includeInterfaces = true

  // An explicit `?source=<origin>` wins over the origin of a full URL in `base`.
  const { uuid, origin } = parseSharedBaseParam(route.query.base as string)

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
