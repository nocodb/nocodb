<script lang="ts" setup>
import { computed, toRefs, useSlots } from 'vue'
import { useVModel } from '@vueuse/core'
import GeneralLoader from '../general/Loader.vue'
import type { GeneralLoaderProps } from '../general/Loader.vue'
import { useNcUiApp } from './lib/app'
import type { NcButtonSize } from './lib/types'

/**
 * @description
 * Button component
 *
 * @example
 * <NcButton type="primary" size="medium" :loading="loading" @click="onClick">
 *  Save
 *  <template #loading> {{ $t('general.saving') }} </template>
 * </NcButton>
 */

export interface NcButtonProps {
  loading?: boolean
  disabled?: boolean
  showAsDisabled?: boolean
  type?: 'primary' | 'secondary' | 'text' | 'danger' | 'link' | 'ghost' | 'default' | 'dashed'
  size?: NcButtonSize
  mobileSize?: NcButtonSize
  loaderSize?: GeneralLoaderProps['size']
  centered?: boolean
  fullWidth?: boolean
  iconOnly?: boolean
  iconPosition?: 'left' | 'right'
  theme?: 'default' | 'ai' | 'orange'
  textColor?: 'primary'
  bordered?: boolean
  shadow?: boolean
  innerClass?: string
  hideFocus?: boolean
  htmlType?: 'button' | 'submit' | 'reset'
  href?: string
  /** Red text on a secondary or text button. */
  danger?: boolean
}

const props = withDefaults(defineProps<NcButtonProps>(), {
  disabled: false,
  showAsDisabled: false,
  size: 'medium',
  loaderSize: 'medium',
  type: 'primary',
  fullWidth: false,
  centered: true,
  iconPosition: 'left',
  theme: 'default',
  bordered: true,
  shadow: true,
  innerClass: '',
  hideFocus: false,
  htmlType: 'button',
})

const emits = defineEmits(['update:loading'])

const slots = useSlots()

const { isMobileMode } = useNcUiApp()

const { size, mobileSize, loaderSize, type, theme, bordered } = toRefs(props)

const loading = useVModel(props, 'loading', emits)

const buttonSize = computed(() => {
  if (isMobileMode.value && mobileSize.value) return mobileSize.value

  return size.value
})

// Runs before the caller's own click listener, so a loading button can't fire twice.
const onClickCapture = (e: MouseEvent) => {
  if (!loading.value && !(props.href && props.disabled)) return

  e.preventDefault()
  e.stopImmediatePropagation()
}
</script>

<template>
  <component
    :is="href ? 'a' : 'button'"
    class="nc-button ant-btn"
    :class="{
      // `default` looks like `secondary`
      [`ant-btn-${type === 'default' ? 'secondary' : type}`]: true,
      'ant-btn-dangerous': danger,
      'ant-btn-loading': loading,
      'nc-hide-focus': hideFocus,
      'small': buttonSize === 'small',
      'medium': buttonSize === 'medium',
      'xsmall': buttonSize === 'xsmall',
      'xxsmall': buttonSize === 'xxsmall',
      'size-xs': buttonSize === 'xs',
      'theme-default': theme === 'default',
      'theme-ai': theme === 'ai',
      'theme-orange': theme === 'orange',
      'bordered': bordered,
      'nc-btn-shadow': shadow,
      'nc-show-as-disabled': props.showAsDisabled,
      'nc-text-primary': textColor === 'primary',
    }"
    :href="href"
    :type="href ? undefined : htmlType"
    :disabled="disabled || undefined"
    :aria-busy="loading || undefined"
    :tabindex="disabled ? -1 : 0"
    @click.capture="onClickCapture"
  >
    <div
      :class="[
        {
          'justify-center': props.centered,
          'justify-start': !props.centered,
        },
        innerClass,
      ]"
      class="flex flex-row items-center gap-x-2.5 nc-btn-inner w-full"
    >
      <template v-if="iconPosition === 'left'">
        <slot v-if="loading" name="loadingIcon">
          <GeneralLoader class="flex !bg-inherit !text-inherit" :size="loaderSize" />
        </slot>

        <slot v-else name="icon" />
      </template>
      <div
        v-if="!(buttonSize === 'xxsmall' && loading) && !props.iconOnly"
        :class="{
          'font-medium': type === 'primary' || type === 'danger',
          'w-full': props.fullWidth,
        }"
        class="flex flex-row items-center"
      >
        <slot v-if="loading && slots.loading" name="loading" />

        <slot v-else />
      </div>
      <template v-if="iconPosition === 'right'">
        <slot v-if="loading" name="loadingIcon">
          <GeneralLoader class="flex !bg-inherit !text-inherit" :size="loaderSize" />
        </slot>

        <slot v-else name="icon" />
      </template>
    </div>
  </component>
</template>

<style lang="scss">
@layer nc-components {
  :where(.ant-btn) {
    @apply relative inline-block border-1 border-transparent text-sm text-center whitespace-nowrap cursor-pointer select-none transition-colors;
    touch-action: manipulation;
  }

  :where(.ant-btn-link) {
    @apply bg-transparent text-nc-content-brand;

    &:hover {
      @apply text-nc-content-brand-disabled;
    }
  }

  // Icon buttons inside a row of inputs (filter, sort, group by): the look of the row's other icons
  :where(.nc-button.nc-row-action svg.nc-icon) {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--nc-content-gray-muted);
  }

  :where(.nc-button.nc-row-action:is(:hover, :focus-visible):not(:disabled) svg.nc-icon) {
    color: var(--nc-content-gray);
  }

  :where(.nc-button.nc-row-action:disabled svg.nc-icon) {
    color: var(--nc-content-gray-disabled);
  }
}

.ant-btn:before {
  display: none !important;
}

.nc-button {
  // Not Icon
  :not(.nc-icon):not(.material-symbols) {
    line-height: 1.25;
  }
}

.nc-button {
  @apply xs:!outline-none;

  &.nc-btn-shadow {
    box-shadow: 0px 3px 1px -2px rgba(0, 0, 0, 0.06), 0px 5px 3px -2px rgba(0, 0, 0, 0.02);
  }
  outline: none;
}

.desktop {
  .nc-button.ant-btn:focus-visible:not(.nc-hide-focus) {
    &.theme-default {
      box-shadow: 0px 0px 0px 2px var(--nc-bg-default), 0px 0px 0px 4px var(--nc-brand-accent);
    }

    &.theme-ai {
      box-shadow: 0px 0px 0px 2px var(--nc-bg-default), 0px 0px 0px 4px #7d26cd;
    }
  }

  .nc-button.ant-btn-text:focus-visible:not(.nc-hide-focus) {
    &.theme-default {
      @apply text-nc-content-brand;
    }

    &.theme-ai {
      @apply text-nc-content-purple-dark;
    }
  }
}

// A dropdown's trigger while its dropdown is open: it keeps the focus look even
// after a mouse click (which never sets `focused`). Set by the dropdown's owner.
.nc-button.ant-btn.nc-dropdown-trigger-open {
  border-color: var(--nc-fill-primary) !important;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--nc-fill-primary) 15%, transparent) !important;
}

// Text buttons have no border of their own; an inset ring draws one without resizing them.
.nc-button.ant-btn-text.nc-dropdown-trigger-open {
  @apply !text-nc-content-brand;
  box-shadow: inset 0 0 0 1px var(--nc-fill-primary), 0 0 0 3px color-mix(in srgb, var(--nc-fill-primary) 15%, transparent) !important;
}

.nc-button.ant-btn {
  @apply rounded-lg font-medium;
}

a.nc-button.ant-btn {
  @apply inline-flex items-center !py-0 !no-underline;
}

.nc-button.ant-btn.small {
  @apply py-1 px-1.75 h-8 min-w-8;
}

.nc-button.ant-btn.medium {
  @apply py-2 px-4 h-10 min-w-10 xs:h-10.5 xs:max-h-10.5 xs:min-w-10.5 xs:!px-3;
}

.nc-button.ant-btn.size-xs {
  @apply px-2 py-0 h-7 min-w-7 rounded-lg text-small leading-[18px];

  & > div {
    @apply gap-x-2;
  }
}
.nc-button.ant-btn.xsmall {
  @apply py-0.25 px-0.75 h-6 min-w-6 rounded-md;
}

.nc-button.ant-btn.xxsmall {
  @apply py-0 px-0.75 h-6 min-w-6 rounded-md;
}

.nc-button.ant-btn[disabled],
.ant-btn-text.nc-button.ant-btn[disabled] {
  box-shadow: none !important;

  @apply border-0 !cursor-not-allowed;

  &.theme-default {
    @apply bg-nc-bg-gray-extralight text-nc-content-brand-hover md:hover:bg-nc-bg-gray-extralight;
  }

  &.theme-ai {
    @apply bg-nc-bg-purple-light text-nc-content-purple-light md:hover:bg-nc-bg-purple-light;
  }

  &.theme-orange {
    @apply bg-nc-bg-orange-light text-nc-content-orange-light md:hover:bg-nc-bg-orange-light;
  }
}

.nc-button.ant-btn.nc-show-as-disabled,
.ant-btn-text.nc-button.ant-btn.nc-show-as-disabled {
  box-shadow: none !important;

  @apply border-0;

  &.theme-default {
    @apply bg-nc-bg-gray-extralight text-nc-content-brand-hover md:hover:bg-nc-bg-gray-extralight;
  }

  &.theme-ai {
    @apply bg-nc-bg-purple-light text-nc-content-purple-light md:hover:bg-nc-bg-purple-light;
  }

  &.theme-orange {
    @apply bg-nc-bg-orange-light text-nc-content-orange-light md:hover:bg-nc-bg-orange-light;
  }
}
.nc-button.ant-btn.nc-text-primary {
  &:not(.nc-show-as-disabled):not(:disabled) {
    &.theme-default {
      @apply text-nc-content-brand md:hover:text-nc-content-brand;
    }
  }
}

.nc-button.ant-btn-text.ant-btn[disabled],
.nc-button.ant-btn-text.ant-btn.nc-show-as-disabled,
.nc-button.ant-btn-link.ant-btn[disabled],
.nc-button.ant-btn-link.ant-btn.nc-show-as-disabled {
  &.theme-default,
  &.theme-ai {
    @apply bg-transparent hover:bg-transparent;
  }
}

.nc-button.ant-btn-secondary[disabled],
.nc-button.ant-btn-secondary.nc-show-as-disabled {
  @apply border-1;

  &:not(.bordered) {
    @apply border-transparent;
  }

  &.theme-default {
    @apply bg-nc-bg-default hover:bg-nc-bg-default border-nc-border-gray-light text-nc-content-brand-hover;

    &.bordered {
      @apply border-nc-border-gray-light;
    }
  }

  &.theme-ai {
    @apply bg-nc-bg-purple-light hover:bg-nc-bg-purple-light text-nc-content-purple-light;

    &.bordered {
      @apply border-nc-border-purple-light;
    }
  }
}

.nc-button.ant-btn-primary {
  @apply border-0 xs:hover:border-0 text-white !text-shadow-none;

  &.theme-default {
    @apply bg-brand-500 md:hover:bg-brand-600;
  }

  &.theme-ai {
    @apply bg-purple-700 md:hover:bg-purple-800;
  }

  // Orange CTA accent (base #f97316 / hover #e25e0e). Solid fill, no shadow,
  // theme-independent by design (same in light/dark). Hover/active only when
  // interactive — disabled state is handled by the [disabled]/show-as-disabled blocks.
  &.theme-orange:not(:disabled):not(.nc-show-as-disabled) {
    background: #f97316;
    box-shadow: none;

    &:hover,
    &:active {
      background: #e25e0e;
    }
  }
}

.nc-button.ant-btn-secondary {
  @apply border-1;

  &:not(.bordered) {
    @apply border-transparent;
  }

  &.theme-default {
    @apply bg-nc-bg-default text-nc-content-inverted-secondary md:hover:bg-nc-bg-gray-light;

    &.bordered {
      @apply border-nc-border-gray-medium;
    }
  }

  &.theme-ai {
    @apply bg-nc-bg-purple-light text-nc-content-purple-dark md:hover:bg-nc-bg-purple-dark;

    &.bordered {
      @apply border-nc-border-purple-medium;
    }
  }
}

.nc-button.ant-btn-danger {
  @apply bg-red-700 text-white border-0 hover:border-0 md:hover:bg-red-800;
}

.nc-button.ant-btn-text {
  box-shadow: none;

  @apply bg-transparent border-0;

  &.theme-default {
    @apply text-nc-content-inverted-secondary hover:text-nc-content-gray-emphasis hover:bg-nc-bg-gray-light;
  }

  &.theme-ai {
    @apply text-nc-content-purple-dark hover:text-nc-content-purple-dark hover:bg-nc-bg-purple-dark;
  }

  &:focus {
    box-shadow: none;
  }
}

.nc-button.ant-btn-secondary.ant-btn-dangerous:not(:disabled):not(.nc-show-as-disabled),
.nc-button.ant-btn-text.ant-btn-dangerous:not(:disabled):not(.nc-show-as-disabled) {
  @apply text-nc-content-red-dark md:hover:bg-nc-bg-red-light;
}

.nc-button.ant-btn-link {
  box-shadow: none;
}

.ant-btn-ghost {
  @apply border-nc-border-gray-medium text-nc-content-inverted-secondary;
}
</style>
