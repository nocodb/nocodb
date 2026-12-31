<script setup lang="ts">
import type { RuleObject } from '~/utils/formRules'
import { dropStaleMobileHandoff, mobileHandoffReturn } from '~/lib/mobileHandoff'

definePageMeta({
  requiresAuth: false,
  title: 'title.headLogin',
})

const route = useRoute()

const { signIn: _signIn, appInfo, signedIn } = useGlobal()

const { productName } = useBranding()

const { isLastUsed, selectMethod } = useAuthLastMethod()

const { $e } = useNuxtApp()

const { api, isLoading, error } = useApi({ useGlobalInstance: true })

const { t } = useI18n()

useSidebar('nc-left-sidebar', { hasSidebar: false })

const formValidator = ref()

const form = reactive({
  email: '',
  password: '',
})

const formRules: Record<string, RuleObject[]> = {
  email: [
    // E-mail is required
    { required: true, message: t('msg.error.signUpRules.emailRequired') },
    // E-mail must be valid format
    {
      validator: (_: unknown, v: string) => {
        return new Promise((resolve, reject) => {
          if (!v?.length || validateEmail(v.trim())) return resolve()

          reject(new Error(t('msg.error.signUpRules.emailInvalid')))
        })
      },
      message: t('msg.error.signUpRules.emailInvalid'),
    },
  ],
  password: [
    // Password is required
    { required: true, message: t('msg.error.signUpRules.passwdRequired') },
  ],
}

async function signIn() {
  if (!formValidator.value.validate()) return

  resetError()

  const wasLastUsed = isLastUsed('email')

  api.auth.signin(form).then(
    async (response) => {
      // Signed in for the mobile app: no session, the response goes to the approve page.
      if (mobileHandoffReturn(response)) return

      const { token } = response
      commitAuthMethod('email')
      _signIn(token!)

      $e('a:auth:sign-in:success', { method: 'email', twoFactor: false, lastUsed: wasLastUsed })

      await navigateTo({
        path: '/',
        query: route.query,
      })
    },
    () => $e('a:auth:sign-in:error', { method: 'email' }),
  )
}

function resetError() {
  if (error.value) error.value = null
}

function signInWithProvider(method: 'google' | 'oidc', url: string) {
  selectMethod(method, 'signin')
  window.location.href = url
}

const hasProviders = computed(() => !!appInfo.value.googleAuthEnabled || !!appInfo.value.oidcAuthEnabled)

onBeforeMount(() => dropStaleMobileHandoff(route.query.continueAfterSignIn))

// the mobile app's "Continue with Google" lands here; start Google instead of asking again.
const isGoogleAutoStarting = ref(!signedIn.value && canClaimMobileAuthGoogleStart(route.query))

const isGoogleAutoStartShown = computed(() => isGoogleAutoStarting.value && !!appInfo.value.googleAuthEnabled)

// the auto-start has handed off to Google; the browser may still be on this page
let isGoogleRedirecting = false

onMounted(() => {
  if (!isGoogleAutoStarting.value) return

  if (!appInfo.value.googleAuthEnabled || signedIn.value || !claimMobileAuthGoogleStart(route.query)) {
    isGoogleAutoStarting.value = false
    return
  }

  isGoogleRedirecting = true
  signInWithProvider('google', `${appInfo.value.ncSiteUrl}/auth/google`)
})

function cancelGoogleAutoStart() {
  cancelMobileAuthGoogleStart(route.query, isGoogleRedirecting)
  isGoogleRedirecting = false
  isGoogleAutoStarting.value = false
}

// back from Google into a page restored from the bfcache
useEventListener(window, 'pageshow', (e: PageTransitionEvent) => {
  if (e.persisted) isGoogleAutoStarting.value = false
})
</script>

<template>
  <NuxtLayout>
    <AuthShell
      v-if="isGoogleAutoStartShown"
      data-testid="nc-auth-google-auto-start"
      class="nc-form-signin"
      :title="$t('labels.auth.signInTitle', { product: productName })"
      loading
    >
      <div class="flex flex-col items-center lg:items-start gap-6">
        <div
          class="w-full flex items-center justify-center lg:justify-start gap-3 rounded-lg border-1 border-nc-border-gray-medium bg-nc-bg-default px-4 py-3.5 text-body text-nc-content-gray"
        >
          <GeneralLoader size="large" class="text-nc-content-brand" />
          {{ $t('labels.auth.continuingWithGoogle') }}
        </div>
        <button
          type="button"
          class="nc-auth-link text-body"
          data-testid="nc-auth-google-auto-start-cancel"
          @click="cancelGoogleAutoStart"
        >
          {{ $t('labels.auth.useAnotherMethod') }}
        </button>
      </div>
    </AuthShell>

    <AuthShell
      v-else
      data-testid="nc-form-signin"
      class="signin nc-form-signin"
      :title="$t('labels.auth.signInTitle', { product: productName })"
      :subtitle="$t('labels.auth.signInSubtitle')"
      :loading="isLoading"
    >
      <div v-if="hasProviders" class="flex flex-col gap-2">
        <div v-if="appInfo.googleAuthEnabled" class="nc-auth-provider">
          <NcButton type="secondary" class="w-full" @click="signInWithProvider('google', `${appInfo.ncSiteUrl}/auth/google`)">
            <template #icon>
              <LogosGoogleIcon class="w-4 h-4" />
            </template>
            {{ $t('labels.continueWithProvider', { provider: 'Google' }) }}
          </NcButton>
          <AuthLastUsedBadge method="google" class="nc-auth-provider-badge" />
        </div>

        <div v-if="appInfo.oidcAuthEnabled" class="nc-auth-provider">
          <NcButton type="secondary" class="w-full" @click="signInWithProvider('oidc', `${appInfo.ncSiteUrl}/auth/oidc`)">
            <template #icon>
              <MdiLogin />
            </template>
            <template v-if="!appInfo.disableEmailAuth">
              {{ $t('labels.continueWithProvider', { provider: appInfo.oidcProviderName || 'OpenID Connect' }) }}
            </template>
            <template v-else>{{ $t('labels.auth.signIn') }}</template>
          </NcButton>
          <AuthLastUsedBadge method="oidc" class="nc-auth-provider-badge" />
        </div>
      </div>

      <div
        v-if="hasProviders && !appInfo.disableEmailAuth"
        class="flex items-center gap-3 my-6 text-captionSm text-nc-content-gray-muted"
      >
        <span class="flex-1 h-px bg-nc-border-gray-medium" />
        {{ $t('labels.auth.or') }}
        <span class="flex-1 h-px bg-nc-border-gray-medium" />
      </div>

      <NcForm v-if="!appInfo.disableEmailAuth" ref="formValidator" :model="form" layout="vertical" no-style @finish="signIn">
        <NcFormItem name="email" :rules="formRules.email">
          <template #label>
            <span class="flex items-center gap-2">
              {{ $t('labels.auth.email') }}
              <AuthLastUsedBadge method="email" />
            </span>
          </template>
          <NcInput
            v-model:value="form.email"
            type="email"
            autocomplete="email"
            data-testid="nc-form-signin__email"
            :placeholder="$t('labels.auth.emailPlaceholder')"
            @focus="resetError"
          />
        </NcFormItem>

        <NcFormItem name="password" :rules="formRules.password">
          <template #label>{{ $t('labels.auth.password') }}</template>
          <!-- The link sits in the label row but comes after the input, so Tab reaches the input first -->
          <div class="relative">
            <NcInputPassword
              v-model:value="form.password"
              autocomplete="current-password"
              data-testid="nc-form-signin__password"
              :placeholder="$t('labels.auth.passwordPlaceholder')"
              @focus="resetError"
            />
            <NuxtLink
              class="nc-auth-link !text-caption absolute bottom-full end-0 mb-1.5"
              :to="{ path: '/forgot-password', query: route.query }"
            >
              {{ $t('labels.auth.forgotPassword') }}
            </NuxtLink>
          </div>
        </NcFormItem>

        <AuthSubmitButton
          data-testid="nc-form-signin__submit"
          html-type="submit"
          :error="error"
          error-testid="nc-signin-error"
          :loading="isLoading"
        >
          {{ $t('labels.auth.signIn') }}
        </AuthSubmitButton>
      </NcForm>

      <template v-if="!appInfo.inviteOnlySignup" #footer>
        {{ $t('labels.auth.noAccount') }}
        <NuxtLink class="nc-auth-link" :to="{ path: '/signup', query: route.query }">{{ $t('labels.auth.signUp') }}</NuxtLink>
      </template>
    </AuthShell>
  </NuxtLayout>
</template>

<style lang="scss" scoped>
// the label row hosts the forgot-password link, so it must span the field
:deep(.ant-form-item-label > label) {
  @apply w-full;
}
</style>
