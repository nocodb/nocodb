import { isClient } from '@vueuse/core'
import type { Ref } from 'vue'

/** More than the menu itself: a list or picker opened inside it, which takes this Escape. */
const isPopupInsideOpen = () =>
  Array.from(document.querySelectorAll('.ant-dropdown, .ant-select-dropdown, .ant-picker-dropdown')).filter(
    (el) => el.getClientRects().length,
  ).length > 1

export function useMenuCloseOnEsc(open: Ref<boolean>) {
  const handler = (e: KeyboardEvent) => {
    if (cmdKActive()) return

    if (e.key === 'Escape' && !isPopupInsideOpen()) {
      e.preventDefault()
      e.stopPropagation()
      open.value = false
    }
  }
  if (isClient) {
    watch(open, (nextVal, _, cleanup) => {
      // bind listener when `open` is truthy
      if (nextVal) {
        document.addEventListener('keydown', handler, true)
        // if `open` is falsy then remove the event handler
      } else {
        document.removeEventListener('keydown', handler, true)
      }

      // cleanup is called whenever the watcher is re-evaluated or stopped
      cleanup(() => {
        document.removeEventListener('keydown', handler, true)
      })
    })
  }
}
