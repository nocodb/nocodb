<script lang="ts">
import { Comment, Fragment, Text, defineComponent, h } from 'vue'
import type { VNode } from 'vue'

const flatten = (nodes: VNode[] = []): VNode[] =>
  nodes.flatMap((node) => {
    if (node.type === Fragment) return flatten(node.children as VNode[])
    if (node.type === Comment || node.type === Text) return []
    return [node]
  })

/** Shows one child at a time and wraps around. For a carousel with drag and thumbnails use `NcCarousel`. */
export default defineComponent({
  name: 'NcSlideshow',
  props: {
    autoplay: Boolean,
    /** Milliseconds between slides */
    interval: { type: Number, default: 3000 },
    arrows: Boolean,
    dots: { type: Boolean, default: true },
  },
  setup(props, { slots }) {
    const current = ref(0)

    const count = ref(0)

    const isHovered = ref(false)

    const go = (index: number) => {
      if (count.value) current.value = (index + count.value) % count.value
    }

    useIntervalFn(
      () => {
        if (props.autoplay && !isHovered.value && count.value > 1 && !document.hidden) go(current.value + 1)
      },
      () => props.interval,
    )

    let touchStart: Touch | undefined

    const onTouchend = (e: TouchEvent) => {
      const end = e.changedTouches[0]
      if (!touchStart || !end) return

      const x = end.clientX - touchStart.clientX
      const y = end.clientY - touchStart.clientY
      const el = e.currentTarget as HTMLElement
      touchStart = undefined

      // Same distance as the carousel before it: a fifth of the width
      if (count.value < 2 || Math.abs(x) < el.clientWidth / 5 || Math.abs(x) < Math.abs(y)) return

      go(current.value - Math.sign(x) * Number(getComputedStyle(el).getPropertyValue('--nc-slide-direction')))
    }

    const arrow = (side: 'prev' | 'next', step: number) =>
      h(
        'div',
        {
          class: `slick-arrow slick-${side}`,
          onClick: (e: MouseEvent) => {
            e.stopPropagation()
            go(current.value + step)
          },
        },
        slots[`${side}Arrow`]?.(),
      )

    return () => {
      const slides = flatten(slots.default?.())
      count.value = slides.length
      const active = Math.min(current.value, Math.max(0, slides.length - 1))
      const isMany = slides.length > 1

      return h(
        'div',
        {
          class: 'ant-carousel',
          onMouseenter: () => (isHovered.value = true),
          onMouseleave: () => (isHovered.value = false),
          onTouchstartPassive: (e: TouchEvent) => (touchStart = e.touches.length === 1 ? e.touches[0] : undefined),
          onTouchendPassive: onTouchend,
        },
        [
          h('div', { class: ['slick-slider', { 'slick-swipeable': isMany }] }, [
            isMany && props.arrows ? arrow('prev', -1) : null,
            h('div', { class: 'slick-list' }, [
              h(
                'div',
                { class: 'slick-track', style: { transform: `translateX(calc(${-100 * active}% * var(--nc-slide-direction)))` } },
                slides.map((slide, index) =>
                  h(
                    'div',
                    {
                      'key': slide.key ?? index,
                      'class': ['slick-slide', { 'slick-active': index === active }],
                      'aria-hidden': index !== active,
                    },
                    [slide],
                  ),
                ),
              ),
            ]),
            isMany && props.arrows ? arrow('next', 1) : null,
            isMany && props.dots
              ? h(
                  'ul',
                  { class: 'slick-dots' },
                  slides.map((_, index) =>
                    h(
                      'li',
                      {
                        key: index,
                        class: { 'slick-active': index === active },
                        onClick: (e: MouseEvent) => {
                          e.stopPropagation()
                          go(index)
                        },
                      },
                      slots.customPaging?.({ index }),
                    ),
                  ),
                )
              : null,
          ]),
        ],
      )
    }
  },
})
</script>

<style lang="scss">
.ant-carousel {
  --nc-slide-direction: 1;

  .rtl & {
    --nc-slide-direction: -1;
  }

  :where(.slick-slider) {
    @apply relative block select-none;
  }

  .slick-swipeable {
    touch-action: pan-y;
  }

  :where(.slick-list) {
    @apply relative block overflow-hidden m-0 p-0;
  }

  // Beats `.slick-track`, which is as wide as all slides together
  .slick-list .slick-track {
    @apply flex w-full;
    transition: transform 0.35s cubic-bezier(0.2, 0, 0, 1);
  }

  .slick-list .slick-track .slick-slide {
    @apply block flex-none w-full h-auto min-w-0;
  }

  .slick-slide[aria-hidden='true'] {
    @apply pointer-events-none;
  }

  :where(.slick-dots) {
    @apply !absolute !left-0 !right-0 !bottom-0 !flex !justify-center !m-0 !p-0 !list-none;
  }

  :where(.slick-dots li) {
    @apply flex-none mx-0.75 cursor-pointer;
  }

  .slick-arrow {
    @apply absolute z-1 block p-0 cursor-pointer;
    font-size: inherit;
    width: 20px;
    height: 20px;

    &::before {
      content: none;
    }
  }

  :where(.slick-arrow) {
    top: 50%;
  }

  :where(.slick-prev) {
    left: 0;
  }

  :where(.slick-next) {
    right: 0;
  }

  @media (prefers-reduced-motion: reduce) {
    .slick-track {
      transition: none !important;
    }
  }
}
</style>
