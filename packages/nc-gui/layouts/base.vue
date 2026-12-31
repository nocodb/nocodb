<script lang="ts" setup>
const { signOut, signedIn, isLoading, user, currentVersion, appInfo } = useGlobal()

useSidebar('nc-left-sidebar', { hasSidebar: false })

const route = useRoute()

const email = computed(() => user.value?.email ?? '---')

const hasSider = ref(false)

const sidebar = ref<HTMLDivElement>()

const logout = async () => {
  await signOut({
    redirectToSignin: true,
  })
}

const { hooks } = useNuxtApp()

const isDashboard = computed(() => !!route.params.typeOrId)

const { productName, logoUrl, faviconUrl, isWhiteLabelled } = useBranding()

const { isDragging: isLangBtnDragging, style: langBtnStyle, onPointerDown: onLangBtnPointerDown } = useDraggableFab()

// A drop must not also open the language menu.
function onLangBtnClickCapture(e: MouseEvent) {
  if (!isLangBtnDragging.value) return

  e.stopPropagation()
  e.preventDefault()
}

/** when page suspensions have finished, check if a sidebar element was teleported into the layout */
hooks.hook('page:finish', () => {
  if (sidebar.value) {
    hasSider.value = sidebar.value?.children.length > 0
  }
})
</script>

<template>
  <section id="nc-app" class="ant-layout ant-layout-has-sider nc-app">
    <Transition name="slide">
      <div v-show="hasSider" id="nc-sidebar-left" ref="sidebar" />
    </Transition>

    <section class="ant-layout !flex-col nc-h-screen">
      <header v-if="!route.meta.public && signedIn && !route.meta.hideHeader" class="ant-layout-header nc-navbar">
        <div
          v-if="!route.params.baseType"
          v-e="['c:navbar:home']"
          data-testid="nc-noco-brand-icon"
          class="transition-all duration-200 p-2 cursor-pointer transform hover:scale-105 nc-noco-brand-icon"
          @click="navigateTo('/')"
        >
          <NcTooltip placement="bottom">
            <template #title>
              {{ currentVersion }}
            </template>
            <div class="flex items-center gap-2">
              <template v-if="isWhiteLabelled && logoUrl">
                <img
                  :width="isDashboard ? 25 : 120"
                  :alt="productName"
                  :src="logoUrl"
                  :class="isDashboard ? 'h-6 object-contain' : 'max-h-10 object-contain'"
                />
              </template>
              <template v-else-if="isWhiteLabelled && isDashboard && faviconUrl">
                <img width="25" :alt="productName" :src="faviconUrl" class="object-contain" />
              </template>
              <template v-else>
                <img v-if="!isDashboard" width="120" alt="NocoDB" src="~/assets/img/brand/nocodb-full.png" />
                <img v-else width="25" alt="NocoDB" src="~/assets/img/icons/256x256.png" />
              </template>
            </div>
          </NcTooltip>
        </div>

        <div class="!text-nc-content-inverted-primary flex justify-center">
          <div v-show="isLoading" class="flex items-center gap-2 ml-3" data-testid="nc-loading">
            {{ $t('general.loading') }}

            <component :is="iconMap.reload" :class="{ 'animate-infinite animate-spin': isLoading }" />
          </div>
        </div>

        <div class="flex-1" />

        <DashboardMiniSidebarTheme placement="bottom" render-as-btn button-class="h-8 w-8" class="mr-3" />

        <GeneralReleaseInfo />

        <NcTooltip placement="bottom" :mouse-enter-delay="1" class="mr-4">
          <template #title>{{ $t('labels.community.communityTranslated') }}</template>

          <div class="flex items-center">
            <GeneralLanguage class="cursor-pointer text-2xl text-nc-content-gray hover:text-accent" />
          </div>
        </NcTooltip>

        <template v-if="signedIn">
          <NcDropdown :trigger="['click']" overlay-class-name="nc-dropdown-user-accounts-menu">
            <component
              :is="iconMap.threeDotVertical"
              data-testid="nc-menu-accounts"
              class="md:text-xl cursor-pointer text-nc-content-gray hover:text-accent nc-menu-accounts"
              @click.prevent
            />

            <template #overlay>
              <NcMenu variant="small">
                <nuxt-link
                  v-e="['c:navbar:user:email']"
                  class="!no-underline"
                  :to="appInfo.isCloud ? '/account/users' : '/admin?tab=users-list'"
                >
                  <NcMenuItem m-key="0" data-testid="nc-menu-accounts__user-settings">
                    <GeneralIcon icon="ncSettings" class="menu-icon" />
                    <div class="flex-1 flex flex-col">
                      <div>{{ $t('labels.account') }}</div>
                      <div class="text-bodySm text-nc-content-gray-muted">{{ email }}</div>
                    </div>
                  </NcMenuItem>
                </nuxt-link>

                <NcDivider />

                <NcMenuItem v-e="['a:navbar:user:sign-out']" m-key="1" data-testid="nc-menu-accounts__sign-out" @click="logout">
                  <GeneralIcon icon="ncLogOut" class="menu-icon" />
                  {{ $t('general.signOut') }}
                </NcMenuItem>
              </NcMenu>
            </template>
          </NcDropdown>
        </template>
      </header>

      <div
        v-if="!signedIn && !route.params.baseId && !route.params.erdUuid && !ncIsIframe()"
        class="nc-lang-btn-wrapper"
        :class="{ 'cursor-grabbing': isLangBtnDragging }"
        :style="langBtnStyle"
        @pointerdown="onLangBtnPointerDown"
        @click.capture="onLangBtnClickCapture"
      >
        <NcTooltip placement="left" class="w-full h-full" :disabled="isLangBtnDragging">
          <template #title>{{ $t('labels.community.communityTranslated') }}</template>

          <GeneralLanguage class="nc-lang-btn text-white" />
        </NcTooltip>
      </div>

      <div class="w-full h-full overflow-hidden nc-layout-base-inner">
        <slot />
      </div>
    </section>
  </section>
</template>

<style lang="scss">
.nc-lang-btn-wrapper {
  @apply fixed bottom-10 right-10 z-99 w-12 h-12 touch-none select-none;
}

.nc-lang-btn {
  @apply color-transition flex items-center justify-center w-full h-full rounded-full shadow-md shadow-nc-content-gray-muted p-2 !bg-primary text-white active:ring active:ring-accent hover:ring hover:ring-accent;

  &::after {
    @apply rounded-full absolute top-0 left-0 right-0 bottom-0 transition-all duration-150 ease-in-out bg-primary;
    content: '';
    z-index: -1;
  }

  &:hover::after {
    @apply transform scale-110 ring ring-accent;
  }

  &:active::after {
    @apply ring ring-accent;
  }
}

.nc-navbar {
  @apply !flex !bg-nc-bg-default !items-center !pl-2 !pr-5;
}

.nc-layout-base-inner > div {
  @apply h-full;
}
</style>
