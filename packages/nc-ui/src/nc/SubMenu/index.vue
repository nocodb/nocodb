<script lang="ts" setup>
import { computed, inject, onBeforeUnmount, provide, ref, shallowRef, watch } from 'vue'
import GeneralIcon from '../lib/Icon.vue'
import NcPopup from '../Popup.vue'
import { useNcUiApp } from '../lib/app'
import { MenuInj } from '../lib/context'

const props = withDefaults(
  defineProps<{
    popupOffset?: number[]
    popupClassName?: string
    variant?: 'default' | 'small' | 'medium' | 'large'
    titleClass?: string
    disabled?: boolean
    mKey?: string
  }>(),
  {
    variant: 'default',
    titleClass: '',
    popupClassName: '',
  },
)

const { isMobileMode } = useNcUiApp()

const { isRtl } = useNcUiApp()

const responsiveVariant = computed(() => {
  if (isMobileMode.value && ['small', 'medium'].includes(props.variant)) {
    return 'large'
  }

  return props.variant
})

defineOptions({ inheritAttrs: false })

const menu = inject(MenuInj, null)

const prefix = menu?.prefix ?? 'ant-dropdown-menu'

const isPopupOpen = ref(false)

const isActive = ref(false)

const isDisabled = computed(() => props.disabled || !!menu?.disabled.value)

const id = Symbol('sub-menu')

// Moving from one submenu to the next swaps them in place, without a gap or a second animation
const isSwap = ref(false)

if (menu) {
  const { openSubMenu } = menu

  watch(
    isPopupOpen,
    (open) => {
      if (open) {
        isSwap.value = !!openSubMenu.value
        openSubMenu.value = id
      } else if (openSubMenu.value === id) {
        openSubMenu.value = null
      }
    },
    { flush: 'sync' },
  )

  watch(
    openSubMenu,
    (current) => {
      if (current && current !== id) isPopupOpen.value = false
    },
    { flush: 'sync' },
  )

  onBeforeUnmount(() => {
    if (openSubMenu.value === id) openSubMenu.value = null
  })

  provide(MenuInj, {
    ...menu,
    parentKeys: props.mKey ? [...menu.parentKeys, props.mKey] : menu.parentKeys,
    openSubMenu: shallowRef(null),
    onItemClick(info) {
      isPopupOpen.value = false
      menu.onItemClick(info)
    },
  })
}

const chevronIcon = computed(() => (isRtl.value ? 'ncChevronLeft' : 'ncChevronRight'))
</script>

<template>
  <li
    role="none"
    v-bind="$attrs"
    class="nc-sub-menu"
    :class="[
      `${prefix}-submenu`,
      `${prefix}-submenu-vertical`,
      `nc-variant-${responsiveVariant}`,
      {
        [`${prefix}-submenu-open`]: isPopupOpen,
        [`${prefix}-submenu-active`]: isActive && !isDisabled,
        [`${prefix}-submenu-disabled`]: isDisabled,
      },
    ]"
    @mouseenter="isActive = true"
    @mouseleave="isActive = false"
  >
    <NcPopup
      v-model:visible="isPopupOpen"
      nested
      :prefix="`${prefix}-submenu`"
      :trigger="['hover']"
      :disabled="isDisabled"
      :placement="isRtl ? 'leftTop' : 'rightTop'"
      :align="{ offset: (popupOffset as [number, number]) ?? [isRtl ? -2 : 2, -5] }"
      match-width="none"
      :open-delay="0.1"
      :close-delay="0.2"
      :popup-class="[
        `${prefix}-submenu-popup`,
        `nc-variant-${responsiveVariant} nc-submenu-popup`,
        { 'nc-submenu-swap': isSwap },
        popupClassName,
      ]"
    >
      <div
        role="menuitem"
        :class="`${prefix}-submenu-title`"
        :tabindex="isDisabled ? undefined : -1"
        :data-menu-id="mKey"
        :aria-expanded="isPopupOpen"
        :aria-disabled="isDisabled ? true : undefined"
        aria-haspopup="true"
      >
        <span :class="`${prefix}-title-content`">
          <div class="nc-submenu-title flex flex-row items-center gap-x-1.5 py-1.75 justify-between group" :class="titleClass">
            <div class="flex flex-row flex-auto items-center gap-x-2">
              <slot name="title" />
            </div>

            <slot v-if="$slots.expandIcon" name="expandIcon" />
            <GeneralIcon v-else :icon="chevronIcon" class="nc-submenu-arrow w-3.5 h-3.5 text-nc-content-gray-muted" />
          </div>
        </span>
      </div>

      <template #popup>
        <ul role="menu" :class="[prefix, `${prefix}-sub`, `${prefix}-vertical`]">
          <div
            :class="
              responsiveVariant === 'default'
                ? 'py-1.5'
                : ['flex flex-col py-1', responsiveVariant === 'large' ? 'gap-0.5' : 'gap-px']
            "
          >
            <slot />
          </div>
        </ul>
      </template>
    </NcPopup>
  </li>
</template>

<style lang="scss">
.ant-dropdown-menu-submenu.nc-sub-menu {
  @apply flex-none flex mx-1.5 rounded-md overflow-hidden hover:!bg-nc-bg-gray-light;

  &.ant-dropdown-menu-submenu-open {
    @apply bg-nc-bg-gray-light;
  }

  &:not(.ant-dropdown-menu-submenu-disabled) {
    .nc-submenu-title {
      @apply hover:text-nc-content-gray;
    }
  }

  & > .ant-dropdown-menu-submenu-title {
    @apply pl-2 py-0 w-full xs:text-base xs:!px-3.5;
  }

  &:not(.nc-variant-default) {
    @apply text-small leading-5 font-row mx-1;

    & .nc-submenu-title {
      @apply py-0.5 text-small leading-5 font-row;
    }

    &.nc-variant-small {
      .nc-submenu-title {
        @apply min-h-8;
      }

      &.nc-sub-menu-item-icon-only {
        .nc-submenu-title {
          @apply !min-h-6;
        }
      }
    }

    &.nc-variant-medium {
      .nc-submenu-title {
        @apply min-h-8;
      }

      &.nc-sub-menu-item-icon-only {
        .nc-submenu-title {
          @apply !min-h-7;
        }
      }
    }

    &.nc-variant-large {
      .nc-submenu-title {
        @apply !min-h-9 !font-medium;
      }

      &.nc-sub-menu-item-icon-only {
        .nc-submenu-title {
          @apply !min-h-8;
        }
      }
    }

    &:not(.ant-dropdown-menu-submenu-disabled) {
      @apply hover:text-nc-content-gray-extreme text-nc-content-gray;

      & .nc-submenu-title {
        @apply hover:text-nc-content-gray-extreme text-nc-content-gray;
      }
    }
  }
}

// Only the hovered row is highlighted while the next submenu is about to open
.nc-menu:has(.nc-menu-item:hover, .nc-sub-menu:hover) .nc-sub-menu.ant-dropdown-menu-submenu-open:not(:hover),
.ant-dropdown-menu-sub:has(.nc-menu-item:hover, .nc-sub-menu:hover) .nc-sub-menu.ant-dropdown-menu-submenu-open:not(:hover) {
  @apply bg-transparent;
}

.ant-dropdown-menu-submenu .ant-dropdown-menu-submenu-title:hover {
  @apply !bg-nc-bg-gray-light;
}

.nc-submenu-popup {
  &.nc-submenu-swap {
    animation: none;
  }

  @apply !rounded-lg border-1 border-nc-border-gray-medium shadow-overlay min-w-[144px];

  // The popup has the shadow; on the inner list it would darken the border
  .ant-dropdown-menu.ant-dropdown-menu-sub {
    @apply !rounded-lg !shadow-none;
  }

  &:not(.nc-variant-default) {
    .ant-dropdown-menu-item {
      @apply !py-1 !text-small !leading-5 font-row mx-1;

      .nc-menu-item-inner {
        @apply !text-small !leading-5 font-row;
      }
    }

    &.nc-variant-small {
      .ant-dropdown-menu-item,
      .nc-ant-dropdown-menu-item-label {
        @apply min-h-8;
      }

      .nc-divider {
        @apply my-1;
      }
    }

    &.nc-variant-medium {
      .ant-dropdown-menu-item,
      .nc-ant-dropdown-menu-item-label {
        @apply min-h-8;
      }

      .nc-divider {
        @apply my-1;
      }
    }

    &.nc-variant-large {
      .ant-dropdown-menu-item,
      .nc-ant-dropdown-menu-item-label {
        @apply min-h-9;
      }

      .nc-menu-item-inner {
        @apply !font-medium;
      }
    }

    .nc-ant-dropdown-menu-item-label {
      @apply py-0 mx-1;
    }

    .nc-divider {
      @apply my-0.5;
    }
  }

  &.nc-variant-default {
    .nc-ant-dropdown-menu-item-label {
      @apply py-2.5;
    }
  }
}

.nc-menu-item::after {
  background: none;
}
</style>
