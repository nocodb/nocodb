<script lang="ts" setup>
import { computed, onBeforeUnmount, provide, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'
import GeneralIcon from './lib/Icon.vue'
import NcButton from './Button.vue'
import { IsDropdownMenuInj, MenuInj, PopupContextInj } from './lib/context'
import { trackPopupsOpenedSince } from './lib/dom'
import { lockPageScroll } from './lib/scrollLock'

/** A panel that slides in from an edge. `NcDrawer` builds the mobile bottom sheet on it. */
const props = withDefaults(
  defineProps<{
    visible?: boolean
    title?: string
    placement?: 'left' | 'right' | 'top' | 'bottom'
    /** Used by left and right panels */
    width?: string | number
    /** Used by top and bottom panels */
    height?: string | number
    closable?: boolean
    mask?: boolean
    maskClosable?: boolean
    maskStyle?: CSSProperties
    bodyStyle?: CSSProperties
    zIndex?: number
    keyboard?: boolean
    destroyOnClose?: boolean
  }>(),
  {
    placement: 'right',
    width: 378,
    height: 378,
    closable: true,
    mask: true,
    maskClosable: true,
    keyboard: true,
  },
)

const emits = defineEmits<{
  (e: 'update:visible', value: boolean): void
  (e: 'close', event: Event): void
}>()

defineOptions({ inheritAttrs: false })

// Popups inside answer to this drawer, not to a dropdown it was opened from
provide(PopupContextInj, null)
provide(MenuInj, null)
provide(IsDropdownMenuInj, false)

const startRef = ref<HTMLElement>()

const endRef = ref<HTMLElement>()

const rootRef = ref<HTMLElement>()

// Stays true through the closing animation
const isShown = ref(!!props.visible)

const isRendered = ref(!!props.visible)

const px = (value: string | number) => (typeof value === 'number' ? `${value}px` : value)

const size = computed<CSSProperties>(() =>
  props.placement === 'left' || props.placement === 'right' ? { width: px(props.width) } : { height: px(props.height) },
)

let returnFocusTo: HTMLElement | null = null

let isOwnPopupOpen = trackPopupsOpenedSince()

let releaseScroll: (() => void) | undefined

const close = (e: Event) => {
  emits('update:visible', false)
  emits('close', e)
}

const onAfterEnter = () => {
  if (rootRef.value?.contains(document.activeElement)) return

  returnFocusTo = document.activeElement as HTMLElement | null
  startRef.value?.focus({ preventScroll: true })
}

const onAfterLeave = () => {
  isShown.value = false
  if (props.destroyOnClose) isRendered.value = false

  if (props.mask) returnFocusTo?.focus?.({ preventScroll: true })
  returnFocusTo = null
}

const onEscape = (e: KeyboardEvent) => {
  // The popup closes itself on this press; the drawer takes the next one
  if (!props.keyboard || isOwnPopupOpen()) return

  e.stopPropagation()
  close(e)
}

// Keeps Tab inside; without a mask the page behind stays usable, so focus may leave
const onTab = (e: KeyboardEvent) => {
  if (!props.mask) return

  if (!e.shiftKey && document.activeElement === endRef.value) startRef.value?.focus()
  else if (e.shiftKey && document.activeElement === startRef.value) endRef.value?.focus()
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return

    isOwnPopupOpen = trackPopupsOpenedSince()
    isRendered.value = true
    isShown.value = true
  },
)

watch(
  isShown,
  (shown) => {
    releaseScroll?.()
    releaseScroll = shown && props.mask ? lockPageScroll() : undefined
  },
  { immediate: true },
)

onBeforeUnmount(() => releaseScroll?.())
</script>

<template>
  <Teleport v-if="isRendered" to="body">
    <div
      v-show="isShown"
      ref="rootRef"
      tabindex="-1"
      role="dialog"
      :aria-modal="mask"
      class="ant-drawer"
      :class="[`ant-drawer-${placement}`, { 'ant-drawer-open': visible, 'no-mask': !mask }]"
      :style="{ zIndex }"
      v-bind="$attrs"
      @keydown.esc="onEscape"
      @keydown.tab="onTab"
    >
      <div ref="startRef" tabindex="0" aria-hidden="true" class="nc-drawer-focus-edge" />

      <Transition name="nc-drawer-mask" appear>
        <div v-if="mask" v-show="visible" class="ant-drawer-mask" :style="maskStyle" @click="maskClosable && close($event)" />
      </Transition>

      <Transition :name="`nc-drawer-${placement}`" appear @after-enter="onAfterEnter" @after-leave="onAfterLeave">
        <div v-show="visible" class="ant-drawer-content-wrapper" :style="size">
          <div class="ant-drawer-content">
            <div class="ant-drawer-wrapper-body">
              <div v-if="title || $slots.title || closable" class="ant-drawer-header">
                <div class="ant-drawer-title">
                  <slot name="title">{{ title }}</slot>
                </div>
                <NcButton v-if="closable" type="text" size="small" icon-only :aria-label="$t('general.close')" @click="close">
                  <template #icon><GeneralIcon icon="close" /></template>
                </NcButton>
              </div>
              <div class="ant-drawer-body" :style="bodyStyle"><slot /></div>
              <div v-if="$slots.footer" class="ant-drawer-footer"><slot name="footer" /></div>
            </div>
          </div>
        </div>
      </Transition>

      <div v-if="mask" ref="endRef" tabindex="0" aria-hidden="true" class="nc-drawer-focus-edge" />
    </div>
  </Teleport>
</template>

<style lang="scss">
// Written against the element so the default open/close rules can't apply
.ant-drawer.ant-drawer-left,
.ant-drawer.ant-drawer-right,
.ant-drawer.ant-drawer-top,
.ant-drawer.ant-drawer-bottom {
  @apply fixed inset-0 w-full h-full outline-none;
  transform: none;
  transition: none;
}
@layer nc-components {
  :where(.ant-drawer) {
    @apply text-nc-content-gray;
    z-index: 1000;
  }
}

.ant-drawer.no-mask {
  pointer-events: none;

  .ant-drawer-content-wrapper {
    pointer-events: auto;
  }
}

.ant-drawer .ant-drawer-mask.ant-drawer-mask {
  @apply absolute inset-0 h-full opacity-100;
  animation: none;
  pointer-events: auto;
}
@layer nc-components {
  :where(.ant-drawer-mask) {
    background-color: rgba(0, 0, 0, 0.45);
  }

  :where(.ant-drawer-content-wrapper) {
    @apply absolute max-w-full max-h-full;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
  }

  :where(.ant-drawer-left, .ant-drawer-right) > .ant-drawer-content-wrapper {
    @apply top-0 bottom-0;
  }

  :where(.ant-drawer-top, .ant-drawer-bottom) > .ant-drawer-content-wrapper {
    @apply left-0 right-0;
  }

  :where(.ant-drawer-left) > .ant-drawer-content-wrapper {
    left: 0;
  }

  :where(.ant-drawer-right) > .ant-drawer-content-wrapper {
    right: 0;
  }

  :where(.ant-drawer-top) > .ant-drawer-content-wrapper {
    top: 0;
  }

  :where(.ant-drawer-bottom) > .ant-drawer-content-wrapper {
    bottom: 0;
  }

  :where(.ant-drawer-content) {
    @apply relative w-full h-full overflow-auto bg-nc-bg-default;
  }

  :where(.ant-drawer-wrapper-body) {
    @apply flex flex-col w-full h-full;
  }

  :where(.ant-drawer-header) {
    @apply flex items-center justify-between px-6 py-4 border-b-1 border-nc-border-gray-medium;
  }

  :where(.ant-drawer-title) {
    @apply flex-1 text-base font-bold text-nc-content-gray;
  }

  :where(.ant-drawer-body) {
    @apply flex-1 p-6 overflow-auto text-sm;
  }

  :where(.ant-drawer-footer) {
    @apply flex-none px-4 py-2.5 border-t-1 border-nc-border-gray-medium;
  }
}

.nc-drawer-focus-edge {
  @apply absolute w-0 h-0 overflow-hidden outline-none;
}

@each $side, $away in (left: translateX(-100%), right: translateX(100%), top: translateY(-100%), bottom: translateY(100%)) {
  .nc-drawer-#{$side}-enter-active.ant-drawer-content-wrapper {
    transition: transform 0.25s cubic-bezier(0.32, 0.72, 0, 1);
  }

  .nc-drawer-#{$side}-leave-active.ant-drawer-content-wrapper {
    transition: transform 0.18s ease-in;
  }

  .nc-drawer-#{$side}-enter-from.ant-drawer-content-wrapper,
  .nc-drawer-#{$side}-leave-to.ant-drawer-content-wrapper {
    transform: $away;
  }
}

.nc-drawer-mask-enter-active,
.nc-drawer-mask-leave-active {
  transition: opacity 0.18s ease-out !important;
}

.ant-drawer .ant-drawer-mask.nc-drawer-mask-enter-from,
.ant-drawer .ant-drawer-mask.nc-drawer-mask-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .ant-drawer-content-wrapper {
    transition: none !important;
  }
}
</style>
