<script setup lang="ts">
import { holdCognitoHandoff } from '~/lib/cognitoHandoffHold'
import { mobileSignoutNext } from '~/lib/mobileSignout'

// The mobile app signing out ends this browser's session too, so its next browser sign-in starts fresh.
definePageMeta({
  title: 'title.headLogin',
  public: true,
})

const { signOut, refreshToken, signedIn, appInfo, appInfoStatus } = useGlobal()

const { t } = useI18n()

holdCognitoHandoff()

onMounted(async () => {
  // A request the app did not make signs nothing out: any site could link here. A signed-in user sent to
  // /signin is sent back here, so they go home instead.
  if (!mobileSignoutNext(new URL(window.location.href))) return navigateTo(signedIn.value ? '/' : '/signin')

  // The server ends a session only for its access token: restore it from the cookie first. The hold
  // above keeps the refresh's Cognito fallback from signing in instead.
  if (!signedIn.value) await refreshToken({ skipSignOut: true }).catch(() => {})
  // Cognito's logout, when the app asks for it, is the next step's hop, to a link the app catches.
  await signOut({ skipRedirect: true, stayOnPage: true }).catch(() => {})

  // Cognito's hop needs its config; without it the app would wait for the wrong link.
  await until(appInfoStatus)
    .toMatch((s) => s === 'loaded' || s === 'error', { timeout: 10000 })
    .catch(() => {})
  const cognito = appInfo.value?.cognito
  const next = mobileSignoutNext(new URL(window.location.href), {
    domain: cognito?.oauth?.domain,
    clientId: cognito?.aws_user_pools_web_client_id,
    logoutUri: cognito?.oauth?.redirectSignOut,
  })

  if (next) window.location.replace(next)
  else await navigateTo('/signin')
})
</script>

<template>
  <NuxtLayout>
    <AuthShell data-testid="nc-mobile-signout" :title="t('labels.auth.signingOut')" />
  </NuxtLayout>
</template>
