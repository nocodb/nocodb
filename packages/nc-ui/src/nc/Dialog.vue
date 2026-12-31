<script lang="ts" setup>
import { computed, inject, onBeforeUnmount, provide, ref, useAttrs, useId, watch } from 'vue'
import type { CSSProperties } from 'vue'
import GeneralIcon from './lib/Icon.vue'
import NcButton from './Button.vue'
import { DialogZIndexInj, IsDropdownMenuInj, MenuInj, PopupContextInj } from './lib/context'
import { trackPopupsOpenedSince } from './lib/dom'
import { lockPageScroll } from './lib/scrollLock'

/** Base of every dialog. Use `NcModal` in screens; this one only owns the layer, focus and closing. */
const props = withDefaults(
  defineProps<{
    visible?: boolean
    title?: string
    width?: string | number
    centered?: boolean
    closable?: boolean
    /** `null` hides it; without it the footer slot, or Cancel and OK buttons, are shown. */
    footer?: null
    mask?: boolean
    maskClosable?: boolean
    maskStyle?: CSSProperties
    bodyStyle?: CSSProperties
    wrapClassName?: string
    wrapProps?: Record<string, any>
    zIndex?: number
    /** For a dialog opened from inside a dropdown that stays open. */
    aboveDropdowns?: boolean
    keyboard?: boolean
    destroyOnClose?: boolean
    /** Pass an empty string to open without animation. */
    transitionName?: string
    /** Runs once the closing animation has ended. */
    afterClose?: () => void
  }>(),
  {
    visible: false,
    closable: true,
    footer: undefined,
    mask: true,
    maskClosable: true,
    keyboard: true,
    transitionName: undefined,
    afterClose: undefined,
  },
)

const emits = defineEmits<{
  (e: 'update:visible', value: boolean): void
  (e: 'cancel', event: Event): void
  (e: 'ok', event: Event): void
}>()

defineOptions({ inheritAttrs: false })

const attrs = useAttrs()

/** Test ids and labels. Listeners stay out: a caller's `@keydown.esc` would ignore `keyboard: false`. */
const dialogAttrs = () => Object.fromEntries(Object.entries(attrs).filter(([key]) => /^(id$|data-|aria-)/.test(key)))

// Popups inside answer to this dialog, not to a dropdown it was opened from
provide(PopupContextInj, null)
provide(MenuInj, null)
provide(IsDropdownMenuInj, false)

const parentZIndex = inject(DialogZIndexInj, null)

// Dropdowns sit at 1050
const layer = computed(() => props.zIndex ?? (props.aboveDropdowns ? 1051 : parentZIndex?.value))

provide(DialogZIndexInj, layer)

const titleId = useId()

const wrapRef = ref<HTMLElement>()

const startRef = ref<HTMLElement>()

const endRef = ref<HTMLElement>()

// Stays true through the closing animation
const isShown = ref(props.visible)

const isRendered = ref(props.visible)

const animated = computed(() => props.transitionName !== '')

const dialogWidth = computed(() => (typeof props.width === 'number' ? `${props.width}px` : props.width))

let returnFocusTo = props.visible ? (document.activeElement as HTMLElement | null) : null

let isOwnPopupOpen = trackPopupsOpenedSince()

let releaseScroll: (() => void) | undefined

const close = (e: Event) => {
  emits('update:visible', false)
  emits('cancel', e)
}

const onAfterEnter = () => {
  if (!wrapRef.value || wrapRef.value.contains(document.activeElement)) return

  startRef.value?.focus({ preventScroll: true })
}

const returnFocus = () => {
  // Leave focus alone if something outside took it meanwhile
  const active = document.activeElement
  const isFocusFree = !active || active === document.body || !!wrapRef.value?.contains(active)

  if (props.mask && isFocusFree) returnFocusTo?.focus?.({ preventScroll: true })
  returnFocusTo = null
}

const onAfterLeave = () => {
  isShown.value = false

  if (props.destroyOnClose) isRendered.value = false

  returnFocus()
  props.afterClose?.()
}

// A press that starts inside the dialog and ends on the backdrop, such as selecting text, must not close it
let pressStartedInside = false

const onPressEnd = () => setTimeout(() => (pressStartedInside = false))

const onWrapClick = (e: MouseEvent) => {
  if (!props.maskClosable) return

  if (pressStartedInside) {
    pressStartedInside = false
    return
  }

  if (e.target === wrapRef.value) close(e)
}

const onKeydown = (e: KeyboardEvent) => {
  if (props.keyboard && e.key === 'Escape') {
    // The popup closes itself on this press; the dialog takes the next one
    if (isOwnPopupOpen()) return

    e.stopPropagation()
    close(e)
    return
  }

  if (e.key !== 'Tab') return

  if (!e.shiftKey && document.activeElement === endRef.value) startRef.value?.focus()
  else if (e.shiftKey && document.activeElement === startRef.value) endRef.value?.focus()
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return

    // Read before the content renders: a field inside may focus itself
    if (!isShown.value) returnFocusTo = document.activeElement as HTMLElement | null

    isOwnPopupOpen = trackPopupsOpenedSince()

    isRendered.value = true
    isShown.value = true
  },
)

watch(
  isShown,
  (shown) => {
    releaseScroll?.()
    releaseScroll = shown ? lockPageScroll() : undefined
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  releaseScroll?.()
  // Removed with `v-if`, so the closing animation never ends here
  returnFocus()
})
</script>

<template>
  <Teleport v-if="isRendered" to="body">
    <div class="ant-modal-root">
      <Transition name="nc-dialog-mask" :css="animated" appear>
        <div v-if="mask" v-show="visible" class="ant-modal-mask" :style="{ zIndex: layer, ...maskStyle }" />
      </Transition>

      <div
        v-show="isShown"
        ref="wrapRef"
        tabindex="-1"
        role="dialog"
        :aria-labelledby="title || $slots.title ? titleId : undefined"
        class="ant-modal-wrap"
        :class="[wrapClassName, { 'ant-modal-centered': centered }]"
        :style="{ zIndex: layer }"
        v-bind="wrapProps"
        @click="onWrapClick"
        @keydown="onKeydown"
      >
        <Transition name="nc-dialog" :css="animated" appear @after-enter="onAfterEnter" @after-leave="onAfterLeave">
          <div
            v-show="visible"
            role="document"
            v-bind="dialogAttrs()"
            class="ant-modal"
            :class="$attrs.class"
            :style="[{ width: dialogWidth }, $attrs.style as CSSProperties]"
            @mousedown="pressStartedInside = true"
            @mouseup="onPressEnd"
          >
            <div ref="startRef" tabindex="0" aria-hidden="true" class="nc-dialog-focus-edge" />

            <div class="ant-modal-content">
              <button v-if="closable" type="button" class="ant-modal-close" :aria-label="$t('general.close')" @click="close">
                <span class="ant-modal-close-x">
                  <slot name="closeIcon"><GeneralIcon icon="close" class="ant-modal-close-icon" /></slot>
                </span>
              </button>

              <div v-if="title || $slots.title" class="ant-modal-header">
                <div :id="titleId" class="ant-modal-title">
                  <slot name="title">{{ title }}</slot>
                </div>
              </div>

              <div class="ant-modal-body" :style="bodyStyle">
                <slot />
              </div>

              <div v-if="footer !== null" class="ant-modal-footer">
                <!-- Not slot fallback content: Vue shows that when a footer slot is empty on purpose. -->
                <slot v-if="$slots.footer" name="footer" />
                <div v-else class="flex items-center justify-end gap-2">
                  <NcButton type="secondary" size="small" @click="close">{{ $t('general.cancel') }}</NcButton>
                  <NcButton size="small" @click="emits('ok', $event)">{{ $t('general.ok') }}</NcButton>
                </div>
              </div>
            </div>

            <div ref="endRef" tabindex="0" aria-hidden="true" class="nc-dialog-focus-edge" />
          </div>
        </Transition>
      </div>
    </div>
  </Teleport>
</template>

<style lang="scss">
.nc-scroll-locked {
  overflow: hidden;
  width: calc(100% - var(--nc-scrollbar-width, 0px));
}

.nc-dialog-focus-edge {
  width: 0;
  height: 0;
  overflow: hidden;
  outline: none;
}
@layer nc-components {
  // `:where` keeps these overridable by any screen's single-class rule
  :where(.ant-modal-mask) {
    @apply fixed inset-0;
    z-index: 1000;
    background-color: rgba(0, 0, 0, 0.45);
  }

  :where(.ant-modal-wrap) {
    @apply fixed inset-0 overflow-auto outline-none;
    z-index: 1000;
  }

  :where(.ant-modal) {
    @apply relative mx-auto pointer-events-none;
    top: 100px;
    width: 520px;
    max-width: calc(100vw - 32px);
    padding-bottom: 24px;
  }

  :where(.ant-modal-centered) {
    @apply text-center;
  }

  :where(.ant-modal-centered)::before {
    @apply inline-block h-full w-0 align-middle;
    content: '';
  }

  :where(.ant-modal-centered) > :where(.ant-modal) {
    @apply inline-block text-start align-middle;
    top: 0;
    padding-bottom: 0;
  }

  :where(.ant-modal-content) {
    @apply relative pointer-events-auto bg-nc-bg-default;
  }
}

.ant-modal-content {
  box-shadow: 0px 20px 24px -4px rgba(0, 0, 0, 0.1), 0px 8px 8px -4px rgba(0, 0, 0, 0.04);
}

.ant-modal-header {
  @apply px-0 pt-0 pb-3 mb-4 border-b-1 border-nc-border-gray-medium;
  border-radius: 0;
}

.ant-modal-title {
  @apply text-nc-content-gray text-base font-medium;
}

.ant-modal-footer {
  @apply px-0 pt-4 pb-0 border-t-0;
}

.ant-modal-footer .ant-btn + .ant-btn:not(.ant-dropdown-trigger) {
  @apply ml-0;
}
@layer nc-components {
  :where(.ant-modal-close) {
    @apply absolute top-0 end-0 z-10 p-0 border-0 bg-transparent cursor-pointer text-nc-content-gray-muted transition-colors;
  }
}

.ant-modal-close:focus-visible {
  @apply rounded-lg shadow-focus;
}
@layer nc-components {
  :where(.ant-modal-close-x) {
    @apply flex items-center justify-center w-14 h-14;
  }
}

.nc-dialog-enter-active {
  transition: opacity 0.15s ease-out, transform 0.15s ease-out;
}

.nc-dialog-leave-active {
  transition: opacity 0.1s ease-in, transform 0.1s ease-in;
}

.nc-dialog-enter-from,
.nc-dialog-leave-to {
  opacity: 0;
  transform: scale(0.98);
}

.nc-dialog-mask-enter-active {
  transition: opacity 0.15s ease-out;
}

.nc-dialog-mask-leave-active {
  transition: opacity 0.1s ease-in;
}

.nc-dialog-mask-enter-from,
.nc-dialog-mask-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .nc-dialog-enter-from,
  .nc-dialog-leave-to {
    transform: none;
  }
}
</style>
