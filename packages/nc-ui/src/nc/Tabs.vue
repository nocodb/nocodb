<script lang="ts">
import { Comment, Fragment, cloneVNode, computed, defineComponent, h, onMounted, onUpdated, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import type { PropType, VNode } from 'vue'
import NcTabPane from './TabPane.vue'

type TabKey = string | number

const isRtl = (el: HTMLElement) => getComputedStyle(el).direction === 'rtl'

const findPanes = (nodes?: VNode[]): VNode[] =>
  (nodes ?? []).flatMap((node) => {
    if (node.type === Comment) return []
    if (node.type === Fragment) return findPanes(node.children as VNode[])
    return node.type === NcTabPane ? [node] : []
  })

export default defineComponent({
  name: 'NcTabs',
  props: {
    activeKey: { type: [String, Number] as PropType<TabKey>, default: undefined },
    centered: Boolean,
    theme: { type: String as PropType<'default' | 'ai'>, default: undefined },
    destroyInactiveTabPane: Boolean,
  },
  emits: ['update:activeKey', 'change'],
  setup(props, { slots, emit }) {
    const localKey = ref<TabKey>()

    const visited = new Set<TabKey>()

    const wrapRef = ref<HTMLElement>()

    const listRef = ref<HTMLElement>()

    const inkStyle = ref({ left: '0px', width: '0px' })

    const canScroll = ref({ left: false, right: false })

    const measure = () => {
      const tab = listRef.value?.querySelector<HTMLElement>(':scope > .ant-tabs-tab-active')
      const wrap = wrapRef.value

      const left = `${tab?.offsetLeft ?? 0}px`
      const width = `${tab?.offsetWidth ?? 0}px`
      if (inkStyle.value.left !== left || inkStyle.value.width !== width) inkStyle.value = { left, width }

      if (!wrap) return

      const position = Math.abs(wrap.scrollLeft)
      const before = position > 1
      const after = position + wrap.clientWidth < wrap.scrollWidth - 1
      const more = isRtl(wrap) ? { left: after, right: before } : { left: before, right: after }
      if (more.left !== canScroll.value.left || more.right !== canScroll.value.right) canScroll.value = more
    }

    const activeKey = computed(() => props.activeKey ?? localKey.value)

    useResizeObserver([wrapRef, listRef], measure)

    onMounted(measure)
    onUpdated(measure)

    watch(
      activeKey,
      () => {
        const wrap = wrapRef.value
        const tab = listRef.value?.querySelector<HTMLElement>(':scope > .ant-tabs-tab-active')
        if (!wrap || !tab || wrap.scrollWidth <= wrap.clientWidth) return

        const { left, right } = tab.getBoundingClientRect()
        const box = wrap.getBoundingClientRect()
        if (left < box.left) wrap.scrollLeft -= box.left - left + 24
        else if (right > box.right) wrap.scrollLeft += right - box.right + 24
      },
      { flush: 'post' },
    )

    const select = (key: TabKey) => {
      if (key === activeKey.value) return

      localKey.value = key
      emit('update:activeKey', key)
      emit('change', key)
    }

    const onKeydown = (e: KeyboardEvent, key: TabKey) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        select(key)
        return
      }

      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return

      const tabs = [...(listRef.value?.querySelectorAll<HTMLElement>('.ant-tabs-tab-btn[tabindex="0"]') ?? [])]
      const step = (e.key === 'ArrowRight') === !isRtl(listRef.value!) ? 1 : -1
      tabs[(tabs.indexOf(e.currentTarget as HTMLElement) + step + tabs.length) % tabs.length]?.focus()
    }

    const onWheel = (e: WheelEvent) => {
      const wrap = wrapRef.value
      if (!wrap || wrap.scrollWidth <= wrap.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return

      e.preventDefault()
      wrap.scrollLeft += isRtl(wrap) ? -e.deltaY : e.deltaY
    }

    const renderTab = (pane: VNode, current?: TabKey) => {
      const key = pane.key as TabKey
      const { tab, disabled } = (pane.props ?? {}) as { tab?: string; disabled?: boolean | '' }
      const isDisabled = disabled === '' || !!disabled
      const isActive = key === current

      return h(
        'div',
        {
          key,
          'class': ['ant-tabs-tab', { 'ant-tabs-tab-active': isActive, 'ant-tabs-tab-disabled': isDisabled }],
          'data-node-key': key,
          'onClick': () => !isDisabled && select(key),
        },
        [
          h(
            'div',
            {
              'role': 'tab',
              'class': 'ant-tabs-tab-btn',
              'aria-selected': isActive,
              'aria-disabled': isDisabled || undefined,
              'tabindex': isDisabled ? undefined : 0,
              'onKeydown': (e: KeyboardEvent) => onKeydown(e, key),
            },
            (pane.children as any)?.tab?.() ?? tab,
          ),
        ],
      )
    }

    return () => {
      const panes = findPanes(slots.default?.())
      const current = activeKey.value ?? (panes.find((pane) => !pane.props?.disabled)?.key as TabKey | undefined)

      if (current !== undefined) visited.add(current)

      return h(
        'div',
        { class: ['nc-tabs ant-tabs ant-tabs-top', { 'centered': props.centered, 'theme-ai': props.theme === 'ai' }] },
        [
          h('div', { role: 'tablist', class: 'ant-tabs-nav' }, [
            slots.leftExtra && h('div', { class: 'ant-tabs-extra-content' }, slots.leftExtra()),
            h(
              'div',
              {
                ref: wrapRef,
                class: [
                  'ant-tabs-nav-wrap',
                  {
                    'ant-tabs-nav-wrap-ping-left': canScroll.value.left,
                    'ant-tabs-nav-wrap-ping-right': canScroll.value.right,
                  },
                ],
                onScrollPassive: measure,
                onWheel,
              },
              [
                h('div', { ref: listRef, class: 'ant-tabs-nav-list' }, [
                  ...panes.map((pane) => renderTab(pane, current)),
                  h('div', { key: 'nc-ink', class: 'ant-tabs-ink-bar ant-tabs-ink-bar-animated', style: inkStyle.value }),
                ]),
              ],
            ),
            slots.rightExtra && h('div', { class: 'ant-tabs-extra-content' }, slots.rightExtra()),
          ]),
          h('div', { class: 'ant-tabs-content-holder' }, [
            h(
              'div',
              { class: 'ant-tabs-content ant-tabs-content-top' },
              panes.map((pane) => {
                const key = pane.key as TabKey
                const active = key === current

                return cloneVNode(pane, {
                  active,
                  rendered:
                    active ||
                    pane.props?.['force-render'] ||
                    pane.props?.forceRender ||
                    (!props.destroyInactiveTabPane && visited.has(key)),
                })
              }),
            ),
          ]),
        ],
      )
    }
  },
})
</script>

<style lang="scss">
@layer nc-components {
  :where(.ant-tabs) {
    @apply flex flex-col overflow-hidden text-nc-content-gray text-sm;
  }

  :where(.ant-tabs-nav) {
    @apply relative flex flex-none items-center mb-4;

    &::before {
      @apply absolute left-0 right-0 bottom-0 border-b-1 border-nc-border-gray-medium;
      content: '';
    }
  }

  :where(.ant-tabs-nav-wrap) {
    @apply relative flex flex-auto self-stretch whitespace-nowrap overflow-x-auto overflow-y-hidden;
    scrollbar-width: none;
  }
}

.ant-tabs-nav-wrap::-webkit-scrollbar {
  @apply hidden;
}

.ant-tabs-nav-wrap-ping-right {
  mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent);
}

.ant-tabs-nav-wrap-ping-left {
  mask-image: linear-gradient(to left, #000 calc(100% - 24px), transparent);
}

.ant-tabs-nav-wrap-ping-left.ant-tabs-nav-wrap-ping-right {
  mask-image: linear-gradient(to right, transparent, #000 24px, #000 calc(100% - 24px), transparent);
}
@layer nc-components {
  :where(.ant-tabs-nav-list) {
    @apply relative flex;
  }

  :where(.ant-tabs-extra-content) {
    @apply flex-none;
  }

  :where(.ant-tabs-ink-bar) {
    @apply absolute bottom-0 pointer-events-none;
    height: 2px;
    transition: left 0.2s ease-out, width 0.2s ease-out;
  }

  :where(.ant-tabs-tab) {
    @apply relative inline-flex items-center cursor-pointer text-sm;
    padding: 12px 0;
  }

  :where(.ant-tabs-tab-btn) {
    @apply outline-none transition-colors;
  }
}

.ant-tabs-tab-btn:focus-visible {
  @apply rounded shadow-focus;
}
@layer nc-components {
  :where(.ant-tabs-tab-disabled) {
    @apply cursor-not-allowed text-nc-content-gray-disabled;
  }

  :where(.ant-tabs-content) {
    @apply flex w-full;
  }

  :where(.ant-tabs-content-holder) {
    @apply flex-auto min-w-0 min-h-0;
  }

  :where(.ant-tabs-tabpane) {
    @apply flex-none w-full outline-none;
  }
}

.nc-tabs.centered {
  > .ant-tabs-nav {
    @apply justify-center mb-0;

    .ant-tabs-nav-wrap {
      @apply w-full flex flex-row justify-center;
    }
  }
}

.ant-tabs-tab + .ant-tabs-tab {
  @apply mt-0 me-0 mb-0 ms-4;
}

.nc-tabs {
  .ant-tabs-tab {
    @apply px-2 text-nc-content-gray-subtle2 hover:!text-nc-content-gray;
  }
  .ant-tabs-tab.ant-tabs-tab-disabled {
    @apply !text-nc-content-gray-disabled;
  }
  .ant-tabs-tab .ant-tabs-tab-btn {
    @apply font-normal;
  }
  .ant-tabs-tab.ant-tabs-tab-active .ant-tabs-tab-btn {
    @apply font-medium text-nc-content-brand;
    // Offsets the wider medium weight, so the next tabs stay in place
    letter-spacing: -0.007em;
  }
  .ant-tabs-tab.ant-tabs-tab-active:hover .ant-tabs-tab-btn {
    @apply text-nc-content-brand-disabled;
  }

  .ant-tabs-nav {
    @apply ps-2.5 mb-0;
  }

  .ant-tabs-ink-bar {
    @apply bg-nc-content-brand !rounded-t-xl;
  }

  &.theme-ai {
    .ant-tabs-tab.ant-tabs-tab-active .ant-tabs-tab-btn {
      @apply text-nc-purple-600 dark:text-nc-content-purple-medium;
    }
    .ant-tabs-tab.ant-tabs-tab-active:hover .ant-tabs-tab-btn {
      @apply text-nc-content-purple-dark dark:text-nc-content-purple-medium;
    }
    .ant-tabs-ink-bar {
      @apply bg-nc-fill-purple-medium;
    }
  }
}
</style>
