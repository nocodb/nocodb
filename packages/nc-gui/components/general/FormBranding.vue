<script lang="ts" setup>
import { withUtm } from 'nocodb-sdk'

const { isWhiteLabelled, faviconUrl, productName, config } = useBranding()

const isPublic = inject(IsPublicInj, ref(false))

// When white-labelled, clicking the footer goes to the configured footer URL
// (if any) instead of nocodb.com — most on-prem deployments will leave this
// blank and the wordmark becomes a static decoration.
const onClick = () => {
  if (isWhiteLabelled.value) {
    const url = config.value?.email?.footerUrl
    if (url) openLink(url)
    return
  }

  // The form builder shows this footer too: there it is the owner's click, not a referral.
  if (!isPublic.value) {
    openLink(selfHostedLink('https://www.nocodb.com', 'powered_by', 'form_builder'))
    return
  }

  openLink(
    withUtm('https://www.nocodb.com', {
      source: 'shared_form',
      medium: 'referral',
      campaign: 'powered_by',
    }),
  )
}
</script>

<template>
  <div
    v-if="isWhiteLabelled"
    class="flex items-center gap-3 text-gray-700 dark:text-slate-300"
    :class="{ 'cursor-pointer': !!config?.email?.footerUrl }"
    @click="onClick"
  >
    <!-- Square slot — match NocoDB's square footer icon: use the favicon, not the wide logo. -->
    <img v-if="faviconUrl" :src="faviconUrl" :alt="productName" class="w-7 h-7 object-contain -my-0.5" />
    <div class="text-sm">{{ productName }} Forms</div>
  </div>
  <div v-else class="flex items-center gap-3 cursor-pointer text-gray-700 dark:text-slate-300" @click="onClick">
    <GeneralIcon icon="nocodb1" class="w-7 h-7 -my-0.5" />

    <div class="text-sm">NocoDB Forms</div>
  </div>
</template>
