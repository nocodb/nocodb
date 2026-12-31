<script lang="ts" setup>
definePageMeta({
  hideHeader: true,
})

const $route = useRoute()

const { signedIn, signOut, isMobileMode } = useGlobal()

const selectedKeys = computed(() => [$route.params.nestedPage ?? $route.params.page])

// Phones show either the menu or the page, never both side by side
const isMobileMenuOpen = ref(false)

const backRoute = computed(() => ncBackRoute().get())

const logout = async () => {
  await signOut({
    redirectToSignin: true,
  })
}

watch(
  () => $route.fullPath,
  () => {
    isMobileMenuOpen.value = false
  },
)
</script>

<template>
  <div>
    <NuxtLayout name="empty">
      <div class="mx-auto h-full">
        <div class="h-full flex">
          <!-- Side tabs -->

          <div
            v-show="!isMobileMode || isMobileMenuOpen"
            class="h-full bg-nc-bg-gray-sidebar nc-user-sidebar overflow-y-auto nc-scrollbar-thin min-w-[312px] border-r-1 border-nc-border-gray-medium xs:min-w-0 xs:w-full xs:border-r-0"
          >
            <NcMenu
              v-model:selected-keys="selectedKeys"
              :inline-indent="16"
              class="tabs-menu h-full"
              mode="inline"
              @click="isMobileMenuOpen = false"
            >
              <div class="h-[var(--topbar-height)] flex items-center *:flex-none">
                <NcButton
                  v-if="!$route.params.baseType"
                  v-e="['c:navbar:home']"
                  type="text"
                  size="small"
                  class="transition-all duration-200 mx-2 cursor-pointer transform hover:bg-nc-bg-gray-light nc-noco-brand-icon"
                  data-testid="nc-noco-brand-icon"
                  @click="navigateTo(backRoute)"
                >
                  <div class="flex flex-row gap-x-2 items-center">
                    <GeneralIcon icon="ncArrowLeft" class="rtl:rotate-180" />
                    <div class="flex text-small leading-[18px] font-semibold">{{ $t('labels.back') }}</div>
                  </div>
                </NcButton>
              </div>
              <NcDivider class="!mt-0" />

              <div class="text-sm text-nc-content-gray-muted font-semibold ms-4 py-1.5 mt-2">{{ $t('labels.account') }}</div>

              <NcMenuItem
                key="profile"
                class="item"
                :class="{
                  active: $route.params.page === 'profile',
                }"
                @click="navigateTo('/account/profile')"
              >
                <div class="flex items-center space-x-2">
                  <GeneralIcon icon="ncUser" class="!h-4 !w-4" />

                  <div class="select-none">{{ $t('labels.profile') }}</div>
                </div>
              </NcMenuItem>
              <NcMenuItem
                key="preferences"
                class="item"
                :class="{
                  active: $route.params.page === 'preferences',
                }"
                data-testid="nc-account-sidebar-preferences"
                @click="navigateTo('/account/preferences')"
              >
                <div class="flex items-center space-x-2">
                  <GeneralIcon icon="ncSlidersHorizontal" class="!h-4 !w-4" />

                  <div class="select-none">{{ $t('labels.preferences') }}</div>
                </div>
              </NcMenuItem>
              <NcMenuItem
                key="tokens"
                class="item"
                :class="{
                  active: $route.params.page === 'tokens' || $route.path.startsWith('/account/tokens'),
                }"
                @click="navigateTo('/account/tokens')"
              >
                <div class="flex items-center space-x-2">
                  <GeneralIcon icon="ncKey2" class="h-4 w-4 flex-none" />

                  <div class="select-none">{{ $t('title.apiTokens') }}</div>
                </div>
              </NcMenuItem>
              <NcMenuItem
                key="mcp"
                :class="{
                  active: $route.params.page === 'mcp',
                }"
                class="item"
                @click="navigateTo('/account/mcp')"
              >
                <div class="flex items-center space-x-2">
                  <GeneralIcon icon="mcp" class="h-4 w-4 flex-none" />

                  <div class="select-none">{{ $t('labels.baseNav.nocodbMcp') }}</div>
                </div>
              </NcMenuItem>
              <NcMenuItem
                key="password-reset"
                class="item"
                :class="{
                  active: $route.params.nestedPage === 'password-reset',
                }"
                @click="navigateTo('/account/users/password-reset')"
              >
                <div class="flex items-center space-x-2">
                  <GeneralIcon icon="ncLock" class="!h-4 !w-4" />
                  <div class="select-none">{{ $t('title.resetPasswordMenu') }}</div>
                </div>
              </NcMenuItem>
            </NcMenu>
          </div>

          <!-- Sub Tabs -->

          <div
            v-show="!isMobileMode || !isMobileMenuOpen"
            class="h-full flex-1 flex flex-col overflow-y-auto nc-scrollbar-thin min-w-0"
          >
            <div class="flex flex-row pt-2 px-2 items-center">
              <NcButton
                v-if="isMobileMode"
                class="nc-account-mobile-menu-btn w-8 mr-1 !text-nc-content-gray-subtle2 hover:!text-nc-content-gray"
                type="secondary"
                size="medium"
                @click="isMobileMenuOpen = true"
              >
                <GeneralIcon icon="menu" class="!w-4.5 !h-4.5" />
              </NcButton>
              <div class="nc-account-breadcrumb flex-1 min-w-0 overflow-hidden">
                <AccountBreadcrumb />
              </div>

              <GeneralReleaseInfo />

              <template v-if="signedIn">
                <NcDropdown :trigger="['click']" overlay-class-name="nc-dropdown-user-accounts-menu">
                  <NcButton type="text" size="small">
                    <component
                      :is="iconMap.threeDotVertical"
                      data-testid="nc-menu-accounts"
                      class="md:text-[18px] cursor-pointer hover:text-nc-content-gray nc-menu-accounts"
                      @click.prevent
                    />
                  </NcButton>

                  <template #overlay>
                    <NcMenu variant="medium">
                      <NcMenuItem data-testid="nc-menu-accounts__sign-out" class="group" @click="logout">
                        <component :is="iconMap.signout" class="group-hover:text-accent" />
                        <span class="group-hover:text-primary">
                          {{ $t('general.signOut') }}
                        </span>
                      </NcMenuItem>
                    </NcMenu>
                  </template>
                </NcDropdown>
              </template>
            </div>
            <div
              class="flex flex-col w-full"
              :style="{
                height: 'calc(100vh - 3.5rem)',
              }"
            >
              <div class="h-full">
                <NuxtPage />
              </div>
            </div>
          </div>
        </div>
      </div>
    </NuxtLayout>
  </div>
</template>

<style lang="scss" scoped>
:deep(.nc-user-sidebar .ant-menu-sub.ant-menu-inline) {
  @apply bg-transparent;
}

:deep(.nc-user-sidebar .ant-menu-item-only-child),
:deep(.ant-menu-submenu-title) {
  @apply !h-[28px] !leading-[28px];
}

:deep(.ant-menu-submenu-arrow) {
  @apply !text-nc-content-gray-disabled;
}

:deep(.ant-menu-submenu-selected .ant-menu-submenu-arrow) {
  @apply !text-inherit;
}
.tabs-menu {
  @apply bg-nc-bg-gray-sidebar;

  :deep(.item) {
    @apply !select-none !mx-2 !px-3 !text-bodyDefaultSm !font-medium !rounded-md !mb-0.5 !text-nc-content-gray-subtle hover:!bg-nc-bg-gray-medium hover:!text-nc-content-gray-subtle;

    width: calc(100% - 1rem);
  }

  :deep(.nc-menu-item-inner),
  :deep(.nc-submenu-title) {
    @apply !text-bodyDefaultSm !font-medium;
  }
}

:deep(.ant-menu-submenu-title) {
  @apply !select-none !mx-2 !pl-3 !pr-1 !text-bodyDefaultSm !font-medium !rounded-md !mb-0.5 hover:!bg-nc-bg-gray-medium hover:!text-nc-content-gray-subtle;
  width: calc(100% - 1rem);

  & + ul {
    @apply !-mt-1;
  }
}

:deep(.ant-menu) {
  @apply !pt-0 !rounded-none !border-nc-border-gray-medium;
}

.nc-account-dropdown-item {
  @apply flex flex-row px-4 items-center py-2 gap-x-2 hover:bg-nc-bg-gray-light cursor-pointer;
}
</style>

<style lang="scss">
// Phones: only the current page's crumb, so the header controls keep their room
.mobile .nc-account-breadcrumb {
  .nc-breadcrumb-item:not(:last-of-type),
  .nc-breadcrumb-divider {
    @apply !hidden;
  }

  .nc-breadcrumb-item {
    @apply !block !truncate !leading-8;
  }
}

.nc-user-sidebar {
  .tabs-menu .active {
    @apply !bg-nc-bg-brand !text-nc-content-brand-disabled hover:!bg-nc-bg-brand hover:!text-nc-content-brand-disabled dark:!bg-nc-bg-gray-medium dark:hover:!bg-nc-bg-gray-medium !font-semibold;
  }
}
</style>
