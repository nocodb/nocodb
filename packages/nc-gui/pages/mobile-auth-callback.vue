<script setup lang="ts">
// The app's verified return link. The app's browser sheet catches it before it
// loads; the page shows only when the link didn't reach the app.
definePageMeta({
  path: '/mobile-auth/callback',
  title: 'title.headLogin',
  public: true,
})

const { productName } = useBranding()

const { t } = useI18n()
</script>

<template>
  <NuxtLayout>
    <AuthShell
      data-testid="nc-mobile-auth-callback"
      :title="t('labels.auth.mobileHandoffTitle')"
      :subtitle="t('labels.auth.mobileHandoffSubtitle', { product: productName })"
    />
  </NuxtLayout>
</template>
