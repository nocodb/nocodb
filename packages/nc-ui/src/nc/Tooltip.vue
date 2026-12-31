<script lang="ts" setup>
import { computed, inject, onBeforeUnmount, ref, toRefs, watch } from 'vue'
import { controlledRef, onKeyStroke, useElementHover, useEventListener, useMediaQuery, watchDebounced } from '@vueuse/core'
import type { CSSProperties } from '@vue/runtime-dom'
import { arrow as arrowMiddleware, autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/vue'
import type { Placement } from '@floating-ui/vue'
import { useNcUiApp } from './lib/app'
import { PopupContextInj, TooltipProviderInj } from './lib/context'
import { isLineClamped } from './lib/dom'
import type { NcDropdownPlacement } from './lib/types'

/**
 * NcTooltip Component
 *
 * A customizable tooltip component with optional modifiers, styles, and placement.
 *
 * @example
 * ### Single line `truncate`
 *
 * ```vue
 *  <NcTooltip
 *    :title="text"
 *    show-on-truncate-only
 *    class="truncate"
 *  >
 *    {{ text }}
 *  </NcTooltip>
 * ```
 *
 * ## Multi-line `line-clamp`
 * ```vue
 *  <NcTooltip
 *    :title="text"
 *    show-on-truncate-only
 *    :line-clamp="2"
 *    class="line-clamp-2"
 *  >
 *    {{ text }}
 *  </NcTooltip>
 * ```
 *
 * ## Grouped delay
 * Inside an `NcTooltipProvider`, the provider's `delay` replaces `mouseEnterDelay` and drops
 * to zero while a neighbouring tooltip is open or has just closed, so a toolbar's names show
 * instantly once the first one is up.
 */
type TooltipPlacement = NcDropdownPlacement | 'top' | 'bottom' | 'leftTop' | 'leftBottom' | 'rightTop' | 'rightBottom'

interface NcTooltipProps {
  /**
   * Key to be pressed on hover to trigger the tooltip
   */
  modifierKey?: string
  /**
   * Tooltip text. When omitted (and no `#title` slot is provided), the default slot content
   * is reused as the tooltip — handy for `show-on-truncate-only` cases where the trigger and
   * the tooltip share the same string.
   */
  title?: string
  /** `true` keeps it open; otherwise it opens on hover */
  visible?: boolean
  tooltipStyle?: CSSProperties
  attrs?: Record<string, unknown>
  color?: 'dark' | 'light'
  // force disable tooltip
  disabled?: boolean
  disableInMobile?: boolean
  placement?: TooltipPlacement | undefined
  showOnTruncateOnly?: boolean
  /**
   * Used with `showOnTruncateOnly`. A CSS selector for a descendant (queried within the tooltip's
   * own wrapper) to measure for truncation instead of the wrapper itself. Use when the text clips
   * inside a nested element rather than directly in the wrapper — e.g. a smartsheet cell's
   * `.nc-cell-field`.
   */
  truncateSelector?: string
  hideOnClick?: boolean
  overlayClassName?: string
  wrapChild?: keyof HTMLElementTagNameMap
  mouseLeaveDelay?: number
  mouseEnterDelay?: number
  overlayInnerStyle?: object
  /**
   * Whether to show the arrow or not
   */
  arrow?: boolean
  /**
   * **Note:**
   * Under the hood, we use the `Range#getBoundingClientRect()` technique to check if the text is truncated.
   * This technique works best when text is not deeply nested.
   * This method has performance overhead — avoid using it on large lists.
   */
  lineClamp?: number
}

const props = withDefaults(defineProps<NcTooltipProps>(), {
  arrow: true,
  placement: 'top',
  wrapChild: 'div',
  color: 'dark',
})

const {
  modifierKey,
  tooltipStyle,
  disabled,
  showOnTruncateOnly,
  hideOnClick,
  disableInMobile,
  placement,
  wrapChild,
  attrs: attributes,
  color,
  mouseEnterDelay,
} = toRefs(props)

const { isMobileMode } = useNcUiApp()

// Touch has no hover-out, so a tap-simulated hover would leave the tooltip stuck open
const isHoverless = useMediaQuery('(any-hover: none)')

const group = inject(TooltipProviderInj, null)

// Drawn in the body, so a press in the tooltip has to tell the dropdown around it that it is inside
const parentPopup = inject(PopupContextInj, null)

const el = ref()

const element = ref()

const showTooltip = controlledRef(false, {
  onBeforeChange: (shouldShow) => {
    if (shouldShow && (disabled.value || isHoverless.value || (disableInMobile.value && isMobileMode.value))) return false
  },
})

const isShown = computed(() => showTooltip.value || (!!props.visible && !disabled.value))

const isElementHovering = useElementHover(() => el.value)

// Hover with the open delay applied: the tooltip's own `mouseEnterDelay` (seconds), or
// the provider's, which is zero while a neighbour is open or has just closed.
const isHovering = ref(false)

let hoverTimer: ReturnType<typeof setTimeout> | undefined

watch(isElementHovering, (hovering) => {
  clearTimeout(hoverTimer)
  const own = mouseEnterDelay.value ? mouseEnterDelay.value * 1000 : 0
  const delay = hovering ? group?.enterDelay(own) ?? own : group?.closeDelay ?? 0
  if (!delay) {
    isHovering.value = hovering
    return
  }
  hoverTimer = setTimeout(() => {
    isHovering.value = hovering
  }, delay)
})

onBeforeUnmount(() => {
  clearTimeout(hoverTimer)
  if (showTooltip.value) group?.onClose()
})

// The group counts open tooltips and remembers the last close, which is what turns
// the delay off for the next one.
watch(showTooltip, (open, wasOpen) => {
  if (!group || open === wasOpen) return
  if (open) group.onOpen()
  else group.onClose()
})

const isOverlayHovering = useElementHover(() => element.value)

const isKeyPressed = ref(false)

onKeyStroke(
  (e) => e.key === modifierKey.value,
  (e) => {
    e.preventDefault()

    if (isHovering.value) {
      showTooltip.value = true
    }

    isKeyPressed.value = true
  },
  { eventName: 'keydown' },
)

onKeyStroke(
  (e) => e.key === modifierKey.value,
  (e) => {
    e.preventDefault()

    showTooltip.value = false
    isKeyPressed.value = false
  },
  { eventName: 'keyup' },
)

let leaveTimer: ReturnType<typeof setTimeout> | undefined

onBeforeUnmount(() => clearTimeout(leaveTimer))

watchDebounced(
  [isOverlayHovering, isHovering, () => modifierKey.value, () => disabled.value],
  ([overlayHovering, hovering, key, isDisabled]) => {
    clearTimeout(leaveTimer)

    if (showOnTruncateOnly?.value) {
      // When `truncateSelector` is set, measure that descendant instead of the wrapper itself —
      // for cases where the text clips inside a nested element (e.g. a cell's `.nc-cell-field`).
      const targetElement = (props.truncateSelector ? el?.value?.querySelector(props.truncateSelector) : el?.value) as
        | HTMLElement
        | null
        | undefined

      let isElementTruncated = false

      if (props.lineClamp) {
        // Multi-line `line-clamp`
        isElementTruncated = !!targetElement && isLineClamped(targetElement)
      } else {
        // Single line `truncate`
        isElementTruncated = !!targetElement && targetElement.scrollWidth > targetElement.clientWidth
      }

      if (!isElementTruncated) {
        if (overlayHovering) {
          showTooltip.value = true
          return
        }
        showTooltip.value = false
        return
      }
    }

    if (overlayHovering) {
      showTooltip.value = true
      return
    }
    if (!hovering || isDisabled) {
      if (props.mouseLeaveDelay && !isDisabled) {
        leaveTimer = setTimeout(() => {
          showTooltip.value = false
        }, props.mouseLeaveDelay * 1000)
      } else {
        showTooltip.value = false
      }
      return
    }

    // Show tooltip on mouseover if no modifier key is provided
    if (hovering && !key) {
      showTooltip.value = true
      return
    }

    // While hovering if the modifier key was changed and the key is not pressed, hide tooltip
    if (hovering && key && !isKeyPressed.value) {
      showTooltip.value = false
      return
    }

    // When mouse leaves the element, then re-enters the element while key stays pressed, show the tooltip
    if (!showTooltip.value && hovering && key && isKeyPressed.value) {
      showTooltip.value = true
    }
  },
  {
    debounce: 100,
  },
)

// For a trigger that went away from under the pointer, which gets no mouseleave (Safari, a Teleport).
const forgetHover = () => {
  isElementHovering.value = false
  // The overlay hides without a mouseleave too.
  isOverlayHovering.value = false
  isHovering.value = false
  showTooltip.value = false
}

// Escape dismisses an open or opening tooltip.
useEventListener(
  () => (showTooltip.value || isElementHovering.value ? window : undefined),
  'keydown',
  (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    forgetHover()
  },
)

const popupRef = ref<HTMLElement>()

const arrowRef = ref<HTMLElement>()

/** `topLeft` lines the popup up with the trigger's left edge, which floating-ui calls `top-start`. */
const floatingPlacement = computed<Placement>(() => {
  const [, side, edge] = placement.value?.match(/^(top|bottom|left|right)(\w*)$/) ?? []
  if (!side) return 'top'
  if (!edge || edge === 'Center') return side as Placement

  return `${side}-${edge === 'Left' || edge === 'Top' ? 'start' : 'end'}` as Placement
})

const {
  floatingStyles,
  middlewareData,
  placement: resolvedPlacement,
} = useFloating(el, popupRef, {
  open: isShown,
  placement: floatingPlacement,
  strategy: 'fixed',
  middleware: computed(() => [
    offset(props.arrow ? 8 : 4),
    flip({ padding: 8 }),
    shift({ padding: 8 }),
    ...(props.arrow ? [arrowMiddleware({ element: arrowRef, padding: 8 })] : []),
  ]),
  whileElementsMounted: (reference, floating, update) =>
    autoUpdate(reference, floating, () => {
      if ((reference as Element).getClientRects().length) update()
      else forgetHover()
    }),
})

const arrowStyle = computed(() => {
  const { x, y } = middlewareData.value.arrow ?? {}
  const side = resolvedPlacement.value.split('-')[0] as 'top' | 'bottom' | 'left' | 'right'
  const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[side]

  return { left: x != null ? `${x}px` : '', top: y != null ? `${y}px` : '', [opposite]: '-3px' }
})

const onClick = () => {
  if (hideOnClick.value && showTooltip.value) {
    showTooltip.value = false
  }
}
</script>

<template>
  <component :is="wrapChild" ref="el" v-bind="attributes" @mousedown="onClick">
    <slot />
    <Teleport v-if="isShown" to="body">
      <div
        ref="popupRef"
        class="nc-tooltip ant-tooltip"
        :class="[`nc-tooltip-${color}`, overlayClassName]"
        :style="[floatingStyles, tooltipStyle]"
        :data-placement="resolvedPlacement"
        @mousedown="parentPopup?.onMousedown()"
        @touchstart.passive="parentPopup?.onMousedown()"
      >
        <div class="ant-tooltip-inner" role="tooltip" :style="(overlayInnerStyle as any)">
          <div ref="element">
            <!-- Priority: #title slot → title prop → default slot -->
            <slot name="title">
              <template v-if="title">{{ title }}</template>
              <slot v-else />
            </slot>
          </div>
        </div>
        <div v-if="arrow" ref="arrowRef" class="nc-tooltip-arrow" :style="arrowStyle" />
      </div>
    </Teleport>
  </component>
</template>

<style lang="scss">
.nc-tooltip.ant-tooltip {
  --nc-tooltip-bg: #1f293a;

  @apply p-0 w-max text-white;
  z-index: 1070;
  max-width: 250px;
  animation: nc-tooltip-in 0.12s cubic-bezier(0.16, 1, 0.3, 1);

  .ant-tooltip-inner {
    @apply !px-2 !py-1 !rounded-lg !text-xs !text-white !text-left !break-words;
    background-color: var(--nc-tooltip-bg);
  }
}

.nc-tooltip-arrow {
  @apply absolute h-2 w-2 rounded-sm rotate-45;
  background-color: var(--nc-tooltip-bg);
}

[theme='dark'] .nc-tooltip.nc-tooltip-dark {
  --nc-tooltip-bg: var(--nc-bg-tooltip);
}

.nc-tooltip.nc-tooltip-light {
  --nc-tooltip-bg: var(--nc-bg-gray-medium);

  .ant-tooltip-inner {
    @apply !text-nc-content-gray;
  }
}

.nc-tooltip-scrollable .ant-tooltip-inner {
  max-height: 60vh;
  overflow-y: auto;
  overscroll-behavior: contain;
}

// Opacity only: floating-ui positions with `transform`.
@keyframes nc-tooltip-in {
  from {
    opacity: 0;
  }
}
</style>
