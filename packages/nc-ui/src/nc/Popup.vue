<script lang="ts">
import {
  Comment,
  Fragment,
  Teleport,
  Text,
  cloneVNode,
  computed,
  defineComponent,
  h,
  inject,
  isVNode,
  mergeProps,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  provide,
  ref,
  watch,
} from 'vue'
import { autoUpdate } from '@floating-ui/vue'
import type { CSSProperties, ComponentPublicInstance, PropType, VNode } from 'vue'
import { DialogZIndexInj, PopupContainerInj, PopupContextInj } from './lib/context'
import type { NcPopupContext } from './lib/context'
import { computePopupPosition } from './lib/popupPosition'
import type { PopupAlign, PopupPlacement } from './lib/popupPosition'

export type PopupTrigger = 'click' | 'hover' | 'contextmenu'

const firstNode = (nodes?: VNode[]): VNode | undefined => {
  for (const node of nodes ?? []) {
    if (node.type === Comment) continue
    if (node.type === Text && !String(node.children ?? '').trim()) continue

    if (node.type === Fragment) {
      const inner = firstNode(node.children as VNode[])
      if (inner) return inner
      continue
    }

    return node
  }
}

/** Listens on the content's own root: a menu reports item clicks, any other element reports every click. */
const withClick = (node: VNode, onClick: () => void): VNode => {
  if (node.type === Comment || node.type === Text) return node
  if (node.type !== Fragment) return cloneVNode(node, { onClick })
  if (!Array.isArray(node.children)) return node

  return h(
    Fragment,
    { key: node.key ?? undefined },
    node.children.map((child) => (isVNode(child) ? withClick(child, onClick) : child)),
  )
}

const elementOf = (target: Element | ComponentPublicInstance | null) => {
  let el = (target && '$el' in target ? target.$el : target) as Node | null

  // A component with several roots starts with an empty text node
  while (el && el.nodeType !== Node.ELEMENT_NODE) el = el.nextSibling

  return el as HTMLElement | null
}

/** Renders on its own: a change inside the popup must not redraw the trigger, or typed text in it is lost. */
const PopupLayer = defineComponent({
  name: 'NcPopupLayer',
  setup(_, { slots }) {
    return () => slots.default?.()
  },
})

/** Base of every popup that hangs off a trigger. Use `NcDropdown`, `NcSelect` and so on in screens. */
export default defineComponent({
  name: 'NcPopup',
  inheritAttrs: false,
  props: {
    visible: { type: Boolean, default: undefined },
    trigger: { type: Array as PropType<PopupTrigger[]>, default: () => ['click'] },
    placement: { type: String as PropType<PopupPlacement>, default: 'bottomLeft' },
    align: { type: Object as PropType<PopupAlign>, default: undefined },
    disabled: Boolean,
    /** Class prefix, such as `ant-dropdown`. State classes are built from it. */
    prefix: { type: String, required: true },
    popupClass: { type: [String, Array, Object] as PropType<any>, default: undefined },
    popupStyle: { type: Object as PropType<CSSProperties>, default: undefined },
    /** Makes the popup at least as wide as the trigger, or exactly as wide. */
    matchWidth: { type: [String, Number] as PropType<'min' | 'exact' | 'none' | number>, default: 'min' },
    destroyOnHide: Boolean,
    /** Puts the content in a `<prefix>-content` element, which screens style. */
    wrapContent: Boolean,
    /** Renders inside the popup it was opened from, and closes with it. */
    nested: Boolean,
    openDelay: { type: Number, default: 0.15 },
    closeDelay: { type: Number, default: 0.1 },
  },
  emits: ['update:visible', 'placed', 'contentClick', 'press'],
  setup(props, { slots, attrs, emit, expose }) {
    const parent = inject(PopupContextInj, null)

    const container = inject(PopupContainerInj, null)

    const dialogZIndex = inject(DialogZIndexInj, null)

    // 1050 is the popups' own layer, set in CSS
    const layerStyle = computed(() => ((dialogZIndex?.value ?? 0) > 1050 ? { zIndex: dialogZIndex!.value } : undefined))

    const localVisible = ref(!!props.visible)

    const isOpen = computed(() => (props.visible === undefined ? localVisible.value : props.visible))

    const isMounted = ref(isOpen.value)

    // Kept-alive screens leave their popups in the body
    const isActive = ref(true)

    const isShown = computed(() => isOpen.value && isActive.value)

    const popupRef = ref<HTMLElement | null>(null)

    const placedAt = ref<PopupPlacement>(props.placement)

    let triggerEl: HTMLElement | null = null

    let point: { x: number; y: number } | null = null

    let timer: ReturnType<typeof setTimeout> | undefined

    let pressedInside = false

    let stopTracking: (() => void) | undefined

    const has = (action: PopupTrigger) => !props.disabled && props.trigger.includes(action)

    const setVisible = (value: boolean) => {
      clearTimeout(timer)
      if (value === isOpen.value) return

      localVisible.value = value
      emit('update:visible', value)
    }

    const setVisibleLater = (value: boolean, delay: number) => {
      clearTimeout(timer)
      if (!delay) return setVisible(value)

      timer = setTimeout(() => setVisible(value), delay * 1000)
    }

    const update = () => {
      const popup = popupRef.value
      if (!popup || !isShown.value) return

      let target

      if (point) {
        target = { left: point.x, top: point.y, width: 0, height: 0 }
      } else {
        // The trigger can go away, or hide once its row isn't hovered, while its menu is open; the menu stays where it was
        if (!triggerEl?.isConnected || (popup.style.left && !triggerEl.getClientRects().length)) return

        const { left, top, width, height } = triggerEl.getBoundingClientRect()
        target = { left, top, width, height }

        if (props.matchWidth === 'exact') popup.style.width = `${width}px`
        else if (props.matchWidth === 'min') popup.style.minWidth = `max(${width}px, var(--nc-popup-min-width, 0px))`
        else if (typeof props.matchWidth === 'number') popup.style.width = `${props.matchWidth}px`
      }

      const position = computePopupPosition(
        target,
        { width: popup.offsetWidth, height: popup.offsetHeight },
        { width: document.documentElement.clientWidth, height: window.innerHeight },
        props.placement,
        props.align,
      )

      popup.style.left = `${position.left}px`
      popup.style.top = `${position.top}px`
      placedAt.value = position.placement
      emit('placed', position.placement)
    }

    watch(
      [isShown, popupRef],
      ([shown, popup]) => {
        stopTracking?.()
        stopTracking = undefined

        if (!shown || !popup) return

        update()

        // autoUpdate skips a frame while the content grows, which would paint the popup in the wrong place
        const NativeResizeObserver: typeof ResizeObserver = (window as any).__ncNativeResizeObserver ?? ResizeObserver
        const sizeObserver = new NativeResizeObserver(update)
        sizeObserver.observe(popup)
        if (triggerEl) sizeObserver.observe(triggerEl)

        const stop = triggerEl ? autoUpdate(triggerEl, popup, update, { elementResize: false }) : undefined

        stopTracking = () => {
          sizeObserver.disconnect()
          stop?.()
        }
      },
      { flush: 'post' },
    )

    watch(isShown, (shown) => shown && (isMounted.value = true), { immediate: true, flush: 'sync' })

    watch([() => props.placement, () => props.align], update, { flush: 'post', deep: true })

    if (parent) {
      watch(parent.isShown, (shown) => {
        // Triggers of the parent also inject it, so check that this popup was opened from inside
        if (!shown && (props.nested || parent.popupRef.value?.contains(triggerEl))) setVisible(false)
      })
    }

    /* Closing from outside */

    const isInside = (target: EventTarget | null) =>
      !!target && (!!triggerEl?.contains(target as Node) || !!popupRef.value?.contains(target as Node))

    const onDocumentPress = (e: Event) => {
      if (pressedInside) return

      const onlyContextMenu = has('contextmenu') && !has('click')
      const inTrigger = triggerEl?.contains(e.target as Node)

      if (!isInside(e.target) || (onlyContextMenu && inTrigger)) setVisibleLater(false, 0.1)
    }

    const closeNow = () => setVisible(false)

    const onScroll = (e: Event) => {
      if (!popupRef.value?.contains(e.target as Node)) closeNow()
    }

    let removeListeners: (() => void) | undefined

    watch(
      [isShown, () => has('click') || has('contextmenu')],
      ([shown, listens]) => {
        removeListeners?.()
        removeListeners = undefined
        if (!shown) return

        // For every trigger: a tap opens a hover popup, and touch has no mouseleave to close it
        document.addEventListener('touchstart', onDocumentPress)
        if (listens) document.addEventListener('mousedown', onDocumentPress)

        if (has('contextmenu')) {
          document.addEventListener('scroll', onScroll)
          window.addEventListener('blur', closeNow)
        }

        removeListeners = () => {
          document.removeEventListener('mousedown', onDocumentPress)
          document.removeEventListener('touchstart', onDocumentPress)
          document.removeEventListener('scroll', onScroll)
          window.removeEventListener('blur', closeNow)
        }
      },
      { immediate: true },
    )

    /* Popups opened from inside this one report here */

    let pressTimer: ReturnType<typeof setTimeout> | undefined

    const context: NcPopupContext = {
      popupRef,
      isShown,
      onMousedown() {
        pressedInside = true
        clearTimeout(pressTimer)
        pressTimer = setTimeout(() => (pressedInside = false))
        emit('press')
        parent?.onMousedown()
      },
      onMouseenter() {
        // Passing over a click popup must not keep it from closing
        if (has('hover')) clearTimeout(timer)
        parent?.onMouseenter()
      },
      onMouseleave(e) {
        if (popupRef.value?.contains(e.relatedTarget as Node)) return

        if (has('hover')) setVisibleLater(false, props.closeDelay)
        parent?.onMouseleave(e)
      },
    }

    provide(PopupContextInj, context)

    /* Trigger */

    const onClick = (e: MouseEvent) => {
      if (!has('click') && !(has('contextmenu') && isOpen.value)) return

      e.preventDefault?.()
      point = null
      setVisible(!isOpen.value)
    }

    const onContextmenu = (e: MouseEvent) => {
      if (!has('contextmenu')) return

      e.preventDefault()
      point = { x: e.clientX, y: e.clientY }
      if (isOpen.value) update()
      setVisible(true)
    }

    const onMouseenter = () => setVisibleLater(true, props.openDelay)

    const onMouseleave = () => setVisibleLater(false, props.closeDelay)

    const setTriggerRef = (target: any) => {
      triggerEl = elementOf(target) ?? triggerEl
    }

    onActivated(() => (isActive.value = true))
    onDeactivated(() => (isActive.value = false))

    onBeforeUnmount(() => {
      clearTimeout(timer)
      clearTimeout(pressTimer)
      stopTracking?.()
      removeListeners?.()
    })

    expose({ popupRef, update, close: closeNow, getTriggerElement: () => triggerEl })

    const renderTrigger = () => {
      const child = firstNode(slots.default?.())
      if (!child) return null

      const listeners: Record<string, any> = {}

      for (const key in attrs) if (/^on[A-Z]/.test(key)) listeners[key] = attrs[key]

      // Always attached: Vue skips a listener added while its own event is still bubbling
      const own: Record<string, any> = { onClick, onContextmenu }

      if (has('hover')) {
        own.onMouseenter = onMouseenter
        own.onMouseleave = onMouseleave
      }

      return cloneVNode(
        child.type === Text ? h('span', [child]) : child,
        mergeProps(listeners, own, {
          ref: setTriggerRef,
          class: [`${props.prefix}-trigger`, attrs.class, { [`${props.prefix}-open`]: isOpen.value }],
          ...(props.disabled ? { disabled: true } : {}),
        }),
        true,
      )
    }

    const onContentClick = () => emit('contentClick')

    const renderPopup = () => {
      if (!isMounted.value || (props.destroyOnHide && !isOpen.value)) return null

      const nodes: VNode[] = slots.popup?.({ visible: isOpen.value }) ?? []
      const content = nodes.map((node) => withClick(node, onContentClick))

      return h(Teleport, { to: (props.nested && parent?.popupRef.value) || container?.value || 'body' }, [
        h(
          'div',
          {
            ref: popupRef,
            class: [
              'nc-popup-motion',
              props.prefix,
              props.popupClass,
              `${props.prefix}-placement-${placedAt.value}`,
              { [`${props.prefix}-hidden`]: !isShown.value },
            ],
            style: [{ position: 'fixed' }, layerStyle.value, props.popupStyle, isShown.value ? undefined : { display: 'none' }],
            onMousedown: context.onMousedown,
            onTouchstartPassive: context.onMousedown,
            onMouseenter: context.onMouseenter,
            onMouseleave: context.onMouseleave,
          },
          props.wrapContent ? [h('div', { class: `${props.prefix}-content` }, content)] : content,
        ),
      ])
    }

    return () => [renderTrigger(), h(PopupLayer, null, { default: renderPopup })]
  },
})
</script>

<style lang="scss">
.nc-popup-motion {
  transform-origin: top;
  animation: nc-popup-in 0.07s cubic-bezier(0.16, 1, 0.3, 1);

  &[class*='-placement-top'] {
    transform-origin: bottom;
  }

  &[class*='-placement-right'] {
    transform-origin: top left;
  }

  &[class*='-placement-left'] {
    transform-origin: top right;
  }

  @media (prefers-reduced-motion: reduce) {
    animation: none;
  }

  // Content that loads on first open: stay unseen, then open with the content in place
  &:empty,
  &:has(> .ant-dropdown-content:only-child:empty) {
    opacity: 0;
    animation: none;
  }
}

@keyframes nc-popup-in {
  from {
    opacity: 0;
    transform: scale(0.97);
  }
}
</style>
