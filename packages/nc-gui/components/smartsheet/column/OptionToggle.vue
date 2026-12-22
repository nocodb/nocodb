<script lang="ts" setup>
// The one toggle row used by every field option: xsmall switch, 14px label, helper text in an info tooltip.
const props = defineProps<{
  checked?: boolean
  disabled?: boolean
  label?: string
  helper?: string
  // Why the toggle is disabled, shown on hover
  disabledReason?: string
}>()

const emit = defineEmits(['update:checked', 'change'])

defineOptions({ inheritAttrs: false })

const vModel = useVModel(props, 'checked', emit)

// Hovering the info icon shows its own tooltip, not the disabled reason as well
const isInfoHovered = ref(false)

const rowRef = ref<HTMLElement>()

function getScrollParent(el: HTMLElement | null) {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node
  }
  return null
}

// Bring the options a toggle reveals into view, keeping the toggle itself on screen
function revealOptions() {
  const toggle = rowRef.value?.closest('.nc-field-option-toggle') as HTMLElement | null
  const options = toggle?.nextElementSibling as HTMLElement | null
  const scroller = getScrollParent(toggle ?? null)
  if (!toggle || !options?.offsetHeight || !scroller) return

  const box = scroller.getBoundingClientRect()
  // Sticky header and footer cover the ends of the scroll area
  const stickies = [...scroller.querySelectorAll<HTMLElement>('.sticky')]
  const footer = stickies.find((el) => getComputedStyle(el).bottom === '0px')
  const header = stickies.find((el) => el !== footer && el.getBoundingClientRect().top <= box.top + 1)
  const visibleTop = box.top + (header?.offsetHeight ?? 0) + 8
  const visibleBottom = box.bottom - (footer?.offsetHeight ?? 0) - 8
  const overflow = options.getBoundingClientRect().bottom - visibleBottom
  if (overflow <= 0) return

  const room = toggle.getBoundingClientRect().top - visibleTop
  scroller.scrollBy({ top: Math.min(overflow, Math.max(room, 0)), behavior: 'smooth' })
}

let stopWatching: (() => void) | undefined

function onChange(checked: boolean) {
  emit('change', checked)
  stopWatching?.()
  if (!checked) return

  // Options can render late and keep growing (lazy panels, a first filter added on load):
  // follow their size for a moment
  // Anything in the editor can still be settling, above the toggle too
  const toggle = rowRef.value?.closest('.nc-field-option-toggle')
  const container = toggle?.closest('form') ?? toggle?.parentElement
  if (!container) return
  const observer = new ResizeObserver(() => props.checked !== false && revealOptions())
  observer.observe(container)
  const timer = setTimeout(() => stopWatching?.(), 1500)
  stopWatching = () => {
    observer.disconnect()
    clearTimeout(timer)
    stopWatching = undefined
  }
  nextTick(revealOptions)
}

onBeforeUnmount(() => stopWatching?.())
</script>

<template>
  <NcTooltip
    :disabled="!disabled || !disabledReason || isInfoHovered"
    placement="right"
    class="nc-field-option-toggle flex w-fit max-w-full"
  >
    <template #title>
      <div class="max-w-xs">{{ disabledReason }}</div>
    </template>
    <div ref="rowRef" class="flex items-start">
      <NcSwitch
        v-model:checked="vModel"
        :disabled="disabled"
        size="xsmall"
        class="flex-none !mt-[3px]"
        content-wrapper-class="flex !pl-3"
        v-bind="$attrs"
        @change="onChange"
      >
        <span
          class="nc-field-option-toggle-label text-sm leading-5 min-h-5 text-nc-content-gray inline-flex items-center gap-1.5 select-none"
        >
          <slot>{{ label }}</slot>
          <!-- The icon sits in the switch's label: stop its click from toggling -->
          <NcTooltip
            v-if="helper || $slots.helper"
            placement="top"
            class="flex"
            @click.stop.prevent
            @mouseenter="isInfoHovered = true"
            @mouseleave="isInfoHovered = false"
          >
            <template #title>
              <div class="max-w-xs">
                <slot name="helper">{{ helper }}</slot>
              </div>
            </template>
            <GeneralIcon icon="ncInfo" class="nc-field-option-toggle-info h-3.5 w-3.5 text-nc-content-gray-muted cursor-help" />
          </NcTooltip>
        </span>
      </NcSwitch>
    </div>
  </NcTooltip>
</template>

<style scoped lang="scss">
// A plan badge is taller than the 20px label line: let it overflow evenly so the
// line, and the switch beside it, stay put.
.nc-field-option-toggle-label :deep(.nc-upgrade-badge) {
  @apply -my-1;
}
</style>

<style lang="scss">
// 24x14 instead of xsmall's 26x14: same 10px knob, shorter travel
.nc-field-option-toggle .ant-switch.size-xsmall {
  min-width: 24px !important;
  width: 24px !important;

  .ant-switch-inner {
    margin: 0 !important;
  }

  .ant-switch-handle {
    left: 2px !important;
  }

  &.ant-switch-checked .ant-switch-handle {
    left: 12px !important;
  }
}
</style>
