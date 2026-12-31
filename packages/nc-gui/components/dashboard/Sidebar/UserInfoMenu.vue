<script lang="ts" setup>
/**
 * Reusable user menu content — logout, dock mode, feature preview,
 * keyboard shortcuts, API tokens, language, theme, account settings.
 *
 * Used by both the mini-sidebar UserInfo and the HomeSidebar.
 * Expects to be placed inside an NcDropdown overlay slot.
 */

const emits = defineEmits<{
  (e: 'closeMenu'): void
}>()

const { user, signOut, isMobileMode } = useGlobal()

const { toggleTheme, isThemeEnabled, selectedTheme } = useTheme()

const { isAvailable: isHolidayDecorAvailable, isHidden: isHolidayDecorHidden, toggle: toggleHolidayDecor } = useHolidayDecor()

const { availableTours } = useTours()

const { isExperimentalFeatureModalOpen, isFeatureEnabled } = useBetaFeatureToggle()

const themeLabel = computed(
  () =>
    ({
      light: 'Light',
      dark: 'Dark',
      system: 'System',
    }[selectedTheme.value]),
)

const themeIcon = computed(
  () =>
    ({
      light: 'ncSun',
      dark: 'ncMoon',
      system: 'ncSunMoon',
    }[selectedTheme.value] as IconMapKey),
)

const showTourMenu = computed(() => isFeatureEnabled(FEATURE_FLAG.PRODUCT_TOURS_MENU) && availableTours.value.length > 0)

const auditsStore = useAuditsStore()

const isLoggingOut = ref(false)

const copyBtnRef = ref()

const { $e } = useNuxtApp()

const logout = async () => {
  isLoggingOut.value = true
  try {
    const isSsoUser = !!(user?.value as any)?.sso_client_id
    await signOut({
      redirectToSignin: true,
      signinUrl: isSsoUser ? '/sso' : '/signin',
    })
  } catch (e) {
    console.error(e)
  } finally {
    isLoggingOut.value = false
  }
}

const openExperimentationMenu = () => {
  emits('closeMenu')
  isExperimentalFeatureModalOpen.value = true
}

const route = useRoute()

const accountUrl = computed(() => '/account/profile')

const saveBackRoute = () => {
  ncBackRoute().set(route.fullPath)
}

const copyEmail = () => {
  if (!user?.value?.email) return
  copyBtnRef.value?.copyContent?.(user.value?.email)
}

const openKeyboardShortcutDialog = () => {
  emits('closeMenu')
  $e('a:actions:keyboard-shortcut')

  const isOpen = ref(true)

  const { close } = useDialog(resolveComponent('DlgKeyboardShortcuts'), {
    'modelValue': isOpen,
    'onUpdate:modelValue': closeDialog,
  })

  function closeDialog() {
    isOpen.value = false
    close(300)
  }
}
</script>

<template>
  <NcMenu variant="medium">
    <!-- Desktop menu: account, connect, preferences, then log out -->
    <template v-if="!isMobileMode">
      <!-- Account Settings -->
      <nuxt-link
        v-e="['c:user:settings']"
        class="!no-underline"
        :to="accountUrl"
        @click="
          () => {
            saveBackRoute()
            auditsStore.handleReset()
          }
        "
      >
        <NcMenuItem>
          <GeneralIcon icon="ncSettings" class="menu-icon" />
          <div class="flex-1 flex flex-col">
            <div>{{ $t('title.accountSettings') }}</div>
            <NcTooltip show-on-truncate-only class="truncate text-bodySm text-nc-content-gray-muted max-w-68">
              <template #title>{{ user?.email }}</template>
              {{ user?.email }}
            </NcTooltip>
          </div>
        </NcMenuItem>
      </nuxt-link>

      <!-- Admin Panel (EE) -->
      <DashboardSidebarEEMenuOption v-if="isEeUI" />

      <NcDivider />

      <!-- Use NocoDB from AI tools -->
      <DashboardSidebarConnectAiMenuOption @close-menu="emits('closeMenu')" />

      <!-- API Tokens -->
      <nuxt-link v-e="['c:user:api-tokens']" class="!no-underline" to="/account/tokens" @click="saveBackRoute">
        <NcMenuItem>
          <GeneralIcon icon="ncKey2" class="menu-icon mt-0.5" />
          <span class="menu-btn">{{ $t('title.apiTokens') }}</span>
        </NcMenuItem>
      </nuxt-link>

      <NcDivider />

      <!-- Theme -->
      <NcMenuItem
        v-if="isThemeEnabled"
        v-e="['c:nocodb:theme']"
        inner-class="w-full"
        data-testid="nc-sidebar-user-theme"
        @click="toggleTheme"
      >
        <GeneralIcon :icon="themeIcon" class="menu-icon" />
        <span class="menu-btn">{{ $t('general.appearance') }}</span>
        <span class="text-nc-content-gray-muted text-xs ms-auto">{{ themeLabel }}</span>
      </NcMenuItem>

      <!-- Holiday lights and snow, in season and where they can show -->
      <NcMenuItem
        v-if="isHolidayDecorAvailable"
        inner-class="w-full"
        data-testid="nc-sidebar-user-holiday-decor"
        @click="toggleHolidayDecor"
      >
        <GeneralIcon icon="ncSnowflake" class="menu-icon" />
        <span class="menu-btn">{{ $t('labels.holidayDecorations') }}</span>
        <span class="text-nc-content-gray-muted text-xs ms-auto">
          {{ isHolidayDecorHidden ? $t('general.off') : $t('general.on') }}
        </span>
      </NcMenuItem>

      <!-- Language -->
      <NcPopup
        key="language"
        prefix="ant-popover"
        class="lang-menu !py-1.5"
        placement="rightBottom"
        :trigger="['hover']"
        popup-class="nc-lang-menu-overlay z-1050 rounded-lg border-1 border-nc-border-gray-medium shadow-overlay bg-nc-bg-default text-nc-content-gray"
        match-width="none"
      >
        <NcMenuItem inner-class="w-full">
          <div v-e="['c:translate:open']" class="flex gap-2 items-center w-full">
            <GeneralIcon icon="translate" class="nc-language menu-icon !w-3.5 !h-3.5 text-nc-content-gray-muted" />
            {{ $t('labels.changeLanguage') }}
            <div class="flex-1" />
            <GeneralIcon icon="ncChevronRight" class="rtl:rotate-180 flex-none !text-nc-content-gray-muted" />
          </div>
        </NcMenuItem>
        <template #popup>
          <div class="max-h-[50vh] min-w-64 py-1.5 nc-scrollbar-thin">
            <LazyGeneralLanguageMenu />
          </div>
        </template>
      </NcPopup>

      <!-- Language, week start, dark colours -->
      <nuxt-link v-e="['c:user:preferences:open']" class="!no-underline" to="/account/preferences" @click="saveBackRoute">
        <!-- test id on the item, not the link: a-menu renders a hidden copy of the link for key measuring -->
        <NcMenuItem data-testid="nc-sidebar-user-preferences">
          <GeneralIcon icon="ncSlidersHorizontal" class="menu-icon" />
          <span class="menu-btn">{{ $t('labels.preferences') }}</span>
        </NcMenuItem>
      </nuxt-link>

      <!-- Keyboard Shortcuts -->
      <NcMenuItem
        v-e="['c:user:keyboard-shortcuts']"
        data-testid="nc-sidebar-keyboard-shortcuts"
        @click="openKeyboardShortcutDialog"
      >
        <GeneralIcon icon="ncKeyboard" class="menu-icon" />
        <div class="flex items-center justify-between flex-1">
          <span class="menu-btn">{{ $t('title.keyboardShortcut') }}</span>
          <span class="flex items-center gap-0.5 text-nc-content-gray-muted ms-1">
            <kbd class="nc-user-menu-kbd">{{ renderCmdOrCtrlKey() }}</kbd>
            <kbd class="nc-user-menu-kbd">/</kbd>
          </span>
        </div>
      </NcMenuItem>
      <NcSubMenu v-if="showTourMenu" variant="small" title-class="flex-1" data-testid="nc-sidebar-product-tours">
        <template #title>
          <!-- v-e must sit on an element — on NcSubMenu it silently never fires -->
          <span v-e="['c:tour:menu-open']" class="flex items-center gap-2">
            <GeneralIcon icon="ncCompass" class="menu-icon" />
            {{ $t('title.productTours') }}
          </span>
        </template>
        <TourLauncherMenu @close-menu="emits('closeMenu')" />
      </NcSubMenu>

      <!-- Experimental Features -->
      <NcMenuItem @click="openExperimentationMenu">
        <GeneralIcon icon="bulb" class="menu-icon mt-0.5" />
        <span class="menu-btn">{{ $t('general.featurePreview') }}</span>
      </NcMenuItem>

      <NcDivider />

      <!-- Log Out -->
      <NcMenuItem data-testid="nc-sidebar-user-logout" @click="logout">
        <div v-e="['c:user:logout']" class="flex gap-2 items-center min-w-40 md:min-w-70">
          <GeneralLoader v-if="isLoggingOut" class="!ml-0.5 !mr-0.5 !max-h-4.5 !-mt-0.5" />
          <GeneralIcon v-else icon="signout" class="menu-icon !w-3.5 !h-3.5 text-nc-content-gray-muted" />
          <span class="menu-btn">{{ $t('general.logout') }}</span>
        </div>
      </NcMenuItem>
    </template>

    <!-- Mobile menu (mini-sidebar) -->
    <template v-else>
      <NcMenuItemLabel>
        <span class="normal-case">{{ $t('labels.accountEmailID') }}</span>
      </NcMenuItemLabel>
      <NcMenuItem inner-class="w-full" @click="copyEmail">
        <GeneralIcon icon="ncMail" />
        <NcTooltip show-on-truncate-only class="flex-1 truncate max-w-68">
          <template #title>{{ user?.email }}</template>
          {{ user?.email }}
        </NcTooltip>
        <GeneralCopyButton v-if="user?.email" ref="copyBtnRef" type="secondary" :content="user?.email" :show-toast="false" />
      </NcMenuItem>

      <NcDivider />

      <template v-if="isThemeEnabled">
        <NcMenuItem v-e="['c:nocodb:theme']" inner-class="w-full" data-testid="nc-sidebar-user-theme" @click="toggleTheme">
          <GeneralIcon :icon="themeIcon" class="menu-icon" />
          <span class="menu-btn">{{ $t('general.appearance') }}</span>
          <span class="text-nc-content-gray-muted text-xs ms-auto">{{ themeLabel }}</span>
        </NcMenuItem>
      </template>

      <NcMenuItem
        v-if="isHolidayDecorAvailable"
        inner-class="w-full"
        data-testid="nc-sidebar-user-holiday-decor"
        @click="toggleHolidayDecor"
      >
        <GeneralIcon icon="ncSnowflake" class="menu-icon" />
        <span class="menu-btn">{{ $t('labels.holidayDecorations') }}</span>
        <span class="text-nc-content-gray-muted text-xs ms-auto">
          {{ isHolidayDecorHidden ? $t('general.off') : $t('general.on') }}
        </span>
      </NcMenuItem>

      <NcMenuItem @click="openExperimentationMenu">
        <GeneralIcon icon="bulb" class="menu-icon mt-0.5" />
        <span class="menu-btn">{{ $t('general.featurePreview') }}</span>
      </NcMenuItem>

      <NcDivider />

      <NcMenuItem data-testid="nc-sidebar-user-logout" @click="logout">
        <div v-e="['c:user:logout']" class="flex gap-2 items-center min-w-40">
          <GeneralLoader v-if="isLoggingOut" class="!ml-0.5 !mr-0.5 !max-h-4.5 !-mt-0.5" />
          <GeneralIcon v-else icon="signout" class="menu-icon !w-3.5 !h-3.5 text-nc-content-gray-muted" />
          <span class="menu-btn">{{ $t('general.logout') }}</span>
        </div>
      </NcMenuItem>
    </template>
  </NcMenu>
</template>

<style lang="scss" scoped>
.menu-btn {
  line-height: 1.5;
}

.nc-user-menu-kbd {
  @apply inline-flex items-center justify-center
    min-w-4.5 h-4.5 px-1
    text-[11px] font-medium leading-none
    text-nc-content-gray-muted
    bg-nc-bg-gray-light
    border-1 border-nc-border-gray-medium
    rounded;
}
</style>
