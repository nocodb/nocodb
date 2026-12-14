<script setup lang="ts">
import {
  MOBILE_HANDOFF_EVENT,
  clearMobileHandoff,
  heldMobileHandoffCode,
  heldMobileHandoffEmail,
  rememberMobileHandoff,
} from '~/lib/mobileHandoff'

// Public: a sign-in made for the app leaves a code here instead of a web session, so being signed out is no reason to leave.
definePageMeta({
  title: 'title.headLogin',
  public: true,
})

const route = useRoute()

const { $api } = useNuxtApp()

const { productName } = useBranding()

const { user, signedIn, refreshToken, signOut } = useGlobal()

const { t } = useI18n()

const challenge = route.query.code_challenge

const state = route.query.state

const server = window.location.host

const CUSTOM_SCHEME_CALLBACK = 'nocodb://auth'

// The app's verified App Link / Universal Link on this same site.
const verifiedCallback = `${window.location.origin}${window.location.pathname.replace(
  /\/mobile-auth\/?$/,
  '',
)}/mobile-auth/callback`

const redirectUri = route.query.redirect_uri

const isVerifiedReturn = redirectUri === verifiedCallback

// Said by the app, so shown as its claim; the return link is what's enforced.
const device = ncIsString(route.query.device) ? route.query.device.replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 40) : ''

const appUrl = ref('')

const approving = ref(false)

const isValidRequest = ncIsString(challenge) && ncIsString(state) && (isVerifiedReturn || redirectUri === CUSTOM_SCHEME_CALLBACK)

const error = ref(isValidRequest ? '' : t('msg.error.somethingWentWrong'))

// The code a sign-in made for this request left behind, when there is no web session to ask for one.
const heldCode = ref<string | null>(null)

const heldEmail = ref<string | null>(null)

// The account a sign-in made for this request left a code for; otherwise the browser's.
const account = computed(() => (heldEmail.value ? { email: heldEmail.value } : user.value?.email ? user.value : null))

// The provider the app's button named: its sign-in runs, not whichever account this browser still holds.
// Auto-imported: an explicit `~/utils` import pins the CE helper, which knows only Google.
const providerHint = isValidRequest ? mobileAuthProviderHint(route.fullPath) : undefined

// Once per hand-off, so a provider sign-in that comes back without a code can't loop.
const RESTARTED_KEY = 'nc-mobile-auth-provider-restart'

function claimProviderRestart() {
  try {
    if (window.sessionStorage.getItem(RESTARTED_KEY) === challenge) return false
    window.sessionStorage.setItem(RESTARTED_KEY, challenge as string)
  } catch {}
  return true
}

const ready = ref((signedIn.value && !providerHint) || !isValidRequest)

// Only a code minted for this page's return link: the server binds it to that link.
function readHeldCode() {
  heldCode.value = isValidRequest ? heldMobileHandoffCode(challenge as string, redirectUri as string) : null
  heldEmail.value = isValidRequest ? heldMobileHandoffEmail(challenge as string, redirectUri as string) : null
  if (heldCode.value) ready.value = true
}

onMounted(async () => {
  window.addEventListener(MOBILE_HANDOFF_EVENT, readHeldCode)
  readHeldCode()

  if (providerHint && !heldCode.value && claimProviderRestart()) {
    rememberMobileHandoff(route.fullPath)
    try {
      window.localStorage.setItem('continueAfterSignIn', route.fullPath)
    } catch {
      // storage unavailable: the query below still carries it
    }
    // Ends this browser's session, Cognito's included, so /signin starts the provider afresh.
    return signOut({
      redirectToSignin: true,
      signinUrl: `/signin?continueAfterSignIn=${encodeURIComponent(route.fullPath)}`,
      skipApiCall: !signedIn.value,
    })
  }

  if (!signedIn.value && !heldCode.value && isValidRequest) {
    // Like the auth middleware: a cookie session restores itself; a Cognito one hands over a code.
    await refreshToken({}).catch(() => {})
    readHeldCode()
  }

  if (!signedIn.value && !heldCode.value && isValidRequest) {
    // The path carries the challenge into every sign-in on the way.
    rememberMobileHandoff(route.fullPath)
    try {
      window.localStorage.setItem('continueAfterSignIn', route.fullPath)
    } catch {
      // storage unavailable: the query below still carries it
    }
    return navigateTo({ path: '/signin', query: { continueAfterSignIn: route.fullPath } })
  }

  ready.value = true
})

onBeforeUnmount(() => window.removeEventListener(MOBILE_HANDOFF_EVENT, readHeldCode))

// Android browsers may block the automatic redirect; a tap always works.
function openApp() {
  if (appUrl.value) window.location.href = appUrl.value
}

function appCallback(params: Record<string, string>) {
  const url = new URL(redirectUri as string)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  url.searchParams.set('state', state as string)
  return url.toString()
}

// The code is a session for whoever opened this page, so it needs the user's say-so.
async function approve() {
  if (approving.value || !isValidRequest) return
  approving.value = true
  error.value = ''
  try {
    // A code a sign-in made for this request (SSO, 2FA) carries that sign-in's identity, which the
    // browser's older session lacks; without one, a signed-in browser asks for a code.
    const held = heldMobileHandoffCode(challenge as string, redirectUri as string)
    // An expired held code starts over, so the browser's account never replaces the one shown.
    if (held === null && (heldCode.value !== null || !signedIn.value)) {
      clearMobileHandoff()
      window.location.reload()
      return
    }
    const code =
      held ??
      (
        await $api.instance.post('/api/v2/auth/mobile/code', {
          code_challenge: challenge,
          redirect_uri: redirectUri,
          // iPad's desktop user agent is a Mac's; Macs have no touch screen.
          ...(navigator.maxTouchPoints > 1 && { touch: true }),
        })
      ).data.code
    clearMobileHandoff()
    appUrl.value = appCallback({ code })
    openApp()
  } catch (e: any) {
    error.value = await extractSdkResponseErrorMsg(e)
  } finally {
    approving.value = false
  }
}

function deny() {
  clearMobileHandoff()
  if (isValidRequest) window.location.href = appCallback({ error: 'access_denied' })
}
</script>

<template>
  <NuxtLayout>
    <AuthShell
      v-if="appUrl"
      data-testid="nc-mobile-auth"
      :title="t('labels.auth.mobileHandoffTitle')"
      :subtitle="t('labels.auth.mobileHandoffSubtitle', { product: productName })"
    >
      <AuthSubmitButton data-testid="nc-mobile-auth-open" @click="openApp">
        {{ t('labels.auth.mobileHandoffOpenApp') }}
      </AuthSubmitButton>
    </AuthShell>
    <AuthShell
      v-else-if="ready"
      data-testid="nc-mobile-auth"
      :title="t('labels.auth.mobileHandoffConfirmTitle', { product: productName })"
      :subtitle="t('labels.auth.mobileHandoffConfirmSubtitle', { product: productName })"
    >
      <div class="flex flex-col gap-3">
        <div
          v-if="account?.email"
          class="flex items-center gap-2 text-nc-content-gray text-bodyDefaultSm"
          data-testid="nc-mobile-auth-account"
        >
          <GeneralUserIcon :user="account" size="medium" />
          <span class="truncate">{{ account?.email }}</span>
        </div>
        <div class="text-nc-content-gray-subtle text-bodyDefaultSm truncate" data-testid="nc-mobile-auth-server">
          {{ server }}
        </div>
        <div v-if="device" class="text-nc-content-gray-subtle text-bodyDefaultSm truncate" data-testid="nc-mobile-auth-device">
          <!-- Any app can claim a custom-scheme return, so only a verified one is named as ours. -->
          {{
            isVerifiedReturn
              ? t('labels.auth.mobileHandoffRequestedBy', { product: productName, device })
              : t('labels.auth.mobileHandoffRequestedByUnverified', { device })
          }}
        </div>
        <div
          v-if="isValidRequest && isVerifiedReturn"
          class="text-nc-content-gray-subtle text-bodyDefaultSm"
          data-testid="nc-mobile-auth-return"
        >
          {{ t('labels.auth.mobileHandoffVerifiedReturn', { product: productName, host: server }) }}
        </div>
        <NcAlert
          v-else-if="isValidRequest"
          type="warning"
          data-testid="nc-mobile-auth-unverified"
          :message="t('labels.auth.mobileHandoffUnverifiedTitle')"
          :description="t('labels.auth.mobileHandoffUnverifiedReturn', { product: productName })"
        />
      </div>
      <AuthSubmitButton
        data-testid="nc-mobile-auth-approve"
        :error="error"
        error-testid="nc-mobile-auth-error"
        :loading="approving"
        :disabled="!isValidRequest"
        class="mt-4"
        @click="approve"
      >
        {{ t('labels.auth.mobileHandoffApprove') }}
      </AuthSubmitButton>
      <NcButton data-testid="nc-mobile-auth-deny" type="secondary" :disabled="approving" class="w-full mt-3" @click="deny">
        {{ t('general.cancel') }}
      </NcButton>
    </AuthShell>
  </NuxtLayout>
</template>
