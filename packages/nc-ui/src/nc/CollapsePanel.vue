<script lang="ts" setup>
import { computed, getCurrentInstance, inject, ref, watch } from 'vue'
import GeneralIcon from './lib/Icon.vue'
import { CollapseInj } from './lib/context'

const props = withDefaults(
  defineProps<{
    header?: string
    /** `header` opens from the title only, `disabled` never opens */
    collapsible?: 'header' | 'icon' | 'disabled'
    showArrow?: boolean
    forceRender?: boolean
  }>(),
  { showArrow: true, header: undefined, collapsible: undefined },
)

const collapse = inject(CollapseInj, null)

const instance = getCurrentInstance()

const key = computed(() => instance?.vnode.key as string | number)

const isActive = computed(() => !!collapse?.openKeys.value.includes(String(key.value)))

const wasOpened = ref(isActive.value)

watch(isActive, (active) => active && (wasOpened.value = true), { flush: 'sync' })

const ExpandIcon = () => collapse?.expandIcon?.({ isActive: isActive.value, panelKey: key.value })

const toggle = (from: 'header' | 'text') => {
  if (props.collapsible === 'disabled' || (props.collapsible === 'header' && from !== 'text')) return

  collapse?.toggle(key.value)
}

/** Reading the height makes the browser apply the start size before animating */
const flush = (el: Element) => (el as HTMLElement).offsetHeight

const setHeight = (el: Element, height: string, opacity = '') => {
  ;(el as HTMLElement).style.height = height
  ;(el as HTMLElement).style.opacity = opacity
}

const onEnter = (el: Element) => {
  setHeight(el, '0px', '0')
  flush(el)
  setHeight(el, `${el.scrollHeight}px`, '1')
}

const onLeave = (el: Element) => {
  setHeight(el, `${(el as HTMLElement).offsetHeight}px`, '1')
  flush(el)
  setHeight(el, '0px', '0')
}
</script>

<template>
  <div
    class="ant-collapse-item"
    :class="{
      'ant-collapse-item-active': isActive,
      'ant-collapse-item-disabled': collapsible === 'disabled',
      'ant-collapse-no-arrow': !showArrow,
    }"
  >
    <div
      class="ant-collapse-header"
      :class="{ 'ant-collapse-header-collapsible-only': collapsible === 'header' }"
      role="button"
      :tabindex="collapsible === 'disabled' ? -1 : 0"
      :aria-expanded="isActive"
      @click="toggle('header')"
      @keydown.enter.self="toggle('text')"
    >
      <template v-if="showArrow">
        <ExpandIcon v-if="collapse?.expandIcon" />
        <div v-else class="ant-collapse-arrow">
          <GeneralIcon icon="ncChevronRight" class="h-4 w-4 transition-transform" :class="{ 'rotate-90': isActive }" />
        </div>
      </template>

      <span v-if="collapsible === 'header'" class="ant-collapse-header-text" @click="toggle('text')">
        <slot name="header">{{ header }}</slot>
      </span>
      <slot v-else name="header">{{ header }}</slot>

      <div v-if="$slots.extra" class="ant-collapse-extra"><slot name="extra" /></div>
    </div>

    <Transition
      name="nc-collapse"
      enter-active-class="nc-collapse-panel nc-collapse-panel-moving"
      leave-active-class="nc-collapse-panel nc-collapse-panel-moving"
      @enter="onEnter"
      @after-enter="setHeight($event, '')"
      @leave="onLeave"
      @after-leave="setHeight($event, '')"
    >
      <div
        v-if="wasOpened || forceRender"
        v-show="isActive"
        class="ant-collapse-content"
        :class="isActive ? 'ant-collapse-content-active' : 'ant-collapse-content-inactive'"
        role="tabpanel"
      >
        <div class="ant-collapse-content-box">
          <slot />
        </div>
      </div>
    </Transition>
  </div>
</template>
