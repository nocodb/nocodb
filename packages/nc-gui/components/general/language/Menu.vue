<script lang="ts" setup>
import { setI18nLanguage } from '~/plugins/a.i18n'
import { Language } from '#imports'

const { $e } = useNuxtApp()

const { lang: currentLang } = useGlobal()

const { locale } = useI18n()

const languages = computed(() => Object.entries(Language).sort() as [keyof typeof Language, Language][])

async function changeLanguage(lang: string) {
  const nextLang = lang as keyof typeof Language

  await setI18nLanguage(nextLang)
  currentLang.value = nextLang

  $e('c:navbar:lang', { lang })
}
</script>

<template>
  <!-- The caveat belongs with the list it applies to, not stapled to the menu
       item that opens it. -->
  <div class="nc-lang-note">
    <GeneralIcon icon="ncAutoAwesome" class="w-3.5 h-3.5 flex-none" />
    {{ $t('labels.community.communityTranslated') }}
  </div>

  <NcMenuItem class="group rounded-md min-h-8 !py-1">
    <a
      href="https://nocodb.com/docs/product-docs/engineering/translation#how-to-contribute--for-community-members"
      target="_blank"
      class="text-nc-content-gray-subtle underline hover:!text-primary"
      rel="noopener"
    >
      {{ $t('activity.translate') }}
    </a>
  </NcMenuItem>

  <NcMenuItem
    v-for="[key, lang] of languages"
    :key="key"
    :m-key="key"
    class="group rounded-md min-h-8 !py-1"
    :value="key"
    inner-class="w-full justify-between"
    @click="changeLanguage(key)"
  >
    <span class="capitalize">{{ Language[key] || lang }}</span>
    <component :is="iconMap.check" v-if="key === locale" class="text-nc-content-brand w-4 h-4" />
  </NcMenuItem>
</template>

<style lang="scss" scoped>
.nc-lang-note {
  @apply flex items-center gap-1.5 px-3 pt-1 pb-2 select-none text-bodySmBold text-nc-content-gray-muted;
}
</style>
