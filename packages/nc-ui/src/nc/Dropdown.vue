<script lang="ts">
import { computed, inject, onBeforeUnmount, provide, ref, toRef, watch } from 'vue'
import { onKeyStroke, useEventListener, useVModel } from '@vueuse/core'
import { ncIsUndefined } from 'nocodb-sdk'
import NcPopup from './Popup.vue'
import { DialogZIndexInj, IsDropdownMenuInj, MenuInj } from './lib/context'
import { isEscapeHandledByModal } from './lib/dom'
import type { PopupAlign } from './lib/popupPosition'
import type { NcDropdownPlacement } from './lib/types'

interface OpenDropdown {
  isOpen: () => boolean
  isOnScreen: () => boolean
  closesOnEscape: () => boolean
}

/** Every open dropdown, the innermost last. */
const openDropdowns: OpenDropdown[] = []

/** The same list as it was when Escape went down: a list inside a dropdown can close before its parent hears the key. */
let openOnEscape: OpenDropdown[] = []

window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Escape') openOnEscape = openDropdowns.filter((dropdown) => dropdown.isOnScreen())
  },
  { capture: true },
)
</script>

<script lang="ts" setup>
const props = withDefaults(
  defineProps<{
    trigger?: Array<'click' | 'hover' | 'contextmenu'>
    visible?: boolean | undefined
    overlayClassName?: string | undefined
    overlayStyle?: Record<string, any>
    disabled?: boolean
    placement?: NcDropdownPlacement
    align?: PopupAlign
    destroyPopupOnHide?: boolean
    /** Leaves out the frame and Escape handling, for overlays that bring their own. */
    bare?: boolean
    autoClose?: boolean
    // if true, the dropdown will not have the nc-dropdown class (used for blocking keyboard events)
    nonNcDropdown?: boolean
    // if true, renders a transparent backdrop behind the dropdown that stops click propagation.
    // Use when this dropdown is nested inside another dropdown to prevent the parent from closing.
    useBackdrop?: boolean
    onVisibleChange?: (val: boolean) => void
  }>(),
  {
    trigger: () => ['click'],
    visible: undefined,
    placement: 'bottomLeft',
    disabled: false,
    overlayClassName: undefined,
    autoClose: true,
    overlayStyle: () => ({}),
    nonNcDropdown: false,
    useBackdrop: false,
  },
)

const emits = defineEmits(['update:visible'])

defineOptions({ inheritAttrs: false })

// Global z-index counter for backdrop dropdowns — each nested level gets a higher z-index
const backdropBaseZIndex = 1050
const activeBackdropCount = ref(0)

const trigger = toRef(props, 'trigger')

const overlayClassName = toRef(props, 'overlayClassName')

const placement = toRef(props, 'placement')

const overlayStyle = toRef(props, 'overlayStyle')

const autoClose = computed(() => props.autoClose)

const visible = useVModel(props, 'visible', emits)

const localIsVisible = ref<boolean | undefined>(props.visible)

/**
 * What the dropdown is bound to, and what every close path reads.
 *
 * Controlled call sites own their state, so the prop wins — reading the mirror
 * there would strand `:visible="x"` bindings with no `v-model` to write back to.
 * Uncontrolled, the prop is undefined and ant would keep the state to itself,
 * leaving nothing here able to close it — hence the mirror.
 */
const isOpen = computed(() => (ncIsUndefined(props.visible) ? !!localIsVisible.value : !!visible.value))

const overlayClassNameComputed = computed(() => {
  if (props.bare) return overlayClassName.value

  let className = `${props.nonNcDropdown ? '' : 'nc-dropdown '} rounded-lg border-1 border-nc-border-gray-medium shadow-overlay`
  if (overlayClassName.value) {
    className += ` ${overlayClassName.value}`
  }
  className += visible.value ? ' active' : ' '
  return className
})

const popup = ref<{ popupRef: HTMLElement | null }>()

const self: OpenDropdown = {
  isOpen: () => isOpen.value,
  isOnScreen: () => !!popup.value?.popupRef?.getClientRects().length,
  closesOnEscape: () => (autoClose.value || props.useBackdrop) && !props.bare,
}

const forget = () => {
  const index = openDropdowns.indexOf(self)
  if (index >= 0) openDropdowns.splice(index, 1)
}

watch(
  isOpen,
  (open) => {
    forget()
    if (open) openDropdowns.push(self)
  },
  { immediate: true, flush: 'sync' },
)

onBeforeUnmount(forget)

onKeyStroke('Escape', (e) => {
  if (!isOpen.value || !self.closesOnEscape() || isEscapeHandledByModal(e)) return

  // One press closes one layer: the innermost, or a picker inside that has just closed itself
  const inside = openOnEscape.slice(openOnEscape.indexOf(self) + 1)
  if (inside.some((dropdown) => dropdown.closesOnEscape() || !dropdown.isOpen())) return

  onVisibleUpdate(false)
})

// A click inside an iframe (the app preview) never reaches this document, so focus moving into one counts as outside.
useEventListener(
  () => (isOpen.value && autoClose.value ? window : undefined),
  'blur',
  () => {
    setTimeout(() => {
      const target = document.activeElement
      if (target?.tagName !== 'IFRAME' || popup.value?.popupRef?.contains(target)) return

      onVisibleUpdate(false)
    })
  },
)

/**
 * The only writer of open state. `visible` is the prop (undefined unless the call
 * site binds one) and `localIsVisible` is the mirror; a close path that touches
 * just one of them leaves the two disagreeing.
 */
function onVisibleUpdate(event: boolean) {
  localIsVisible.value = event

  if (visible.value !== undefined) {
    visible.value = event
  } else {
    emits('update:visible', event)
  }
}

const onPopupVisibleUpdate = (value: boolean) => {
  onVisibleUpdate(value)
  props.onVisibleChange?.(value)
}

const onBackdropMouseDown = () => {
  onVisibleUpdate(false)
}

/** A click inside closes a dropdown that owns its state, so a menu goes away once an item is picked. */
const onOverlayClick = () => {
  if (ncIsUndefined(props.visible)) onVisibleUpdate(false)
}

// Menus inside take the dropdown look
provide(MenuInj, null)
provide(IsDropdownMenuInj, true)

// Track this dropdown's z-index level for backdrop stacking
const backdropLevel = ref(0)

const dialogZIndex = inject(DialogZIndexInj, null)

const backdropZIndex = computed(() => Math.max(backdropBaseZIndex, dialogZIndex?.value ?? 0) + backdropLevel.value * 2)

const overlayZIndex = computed(() => backdropZIndex.value + 1)

const overlayStyleComputed = computed(() => {
  if (!props.useBackdrop) return overlayStyle.value

  return {
    ...overlayStyle.value,
    zIndex: overlayZIndex.value,
  }
})

watch(
  visible,
  (newValue, oldValue) => {
    if (props.useBackdrop) {
      if (newValue && !oldValue) {
        backdropLevel.value = activeBackdropCount.value
        activeBackdropCount.value++
      } else if (!newValue && oldValue) {
        activeBackdropCount.value = Math.max(0, activeBackdropCount.value - 1)
      }
    }

    if (newValue === localIsVisible.value) return

    localIsVisible.value = visible.value
  },
  { immediate: true },
)
</script>

<template>
  <NcPopup
    ref="popup"
    v-bind="$attrs"
    prefix="ant-dropdown"
    wrap-content
    :disabled="disabled"
    :visible="isOpen"
    :placement="placement"
    :trigger="trigger"
    :popup-class="overlayClassNameComputed"
    :popup-style="overlayStyleComputed"
    :align="align"
    :match-width="trigger.includes('contextmenu') ? 'none' : 'min'"
    :destroy-on-hide="destroyPopupOnHide"
    @update:visible="onPopupVisibleUpdate"
    @content-click="onOverlayClick"
  >
    <slot :visible="localIsVisible" :on-change="onVisibleUpdate" />

    <template #popup>
      <slot name="overlay" :visible="localIsVisible" :on-change="onVisibleUpdate" />
    </template>
  </NcPopup>

  <Teleport to="body">
    <div
      v-if="useBackdrop && visible"
      class="fixed inset-0"
      :style="{ zIndex: backdropZIndex }"
      @mousedown.stop="onBackdropMouseDown"
    />
  </Teleport>
</template>
