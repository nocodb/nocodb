import type {} from 'dayjs/plugin/isBetween'
import type {} from 'dayjs/plugin/timezone'
import type {} from 'dayjs/plugin/utc'
import { workerWithTimezone } from 'nocodb-sdk'
import { type Ref, onBeforeUnmount, ref, watch } from 'vue'

/** What the components need from the app they run in. */
export interface NcUiApp {
  isMobileMode: Ref<boolean | null | undefined>
  isRtl: Ref<boolean>
  isMondayFirst: Ref<boolean>
  gridViewPageSize: Ref<number>
  setGridViewPageSize: (size: number) => void
  t: (key: string, params?: Record<string, unknown>) => string
  copy: (text: string) => Promise<unknown>
  withTimezone: (timezone?: string) => ReturnType<typeof workerWithTimezone>
  /** Runs `handler` on every key press while `active` is true. */
  useActiveKeydownListener: (
    active: Ref<boolean | undefined>,
    handler: (e: KeyboardEvent) => void,
    options?: { immediate?: boolean; isGridCell?: boolean },
  ) => void
}

const gridViewPageSize = ref(25)

let app: NcUiApp = {
  isMobileMode: ref(false),
  isRtl: ref(false),
  isMondayFirst: ref(true),
  gridViewPageSize,
  setGridViewPageSize: (size) => (gridViewPageSize.value = size),
  t: (key) => key,
  copy: (text) => navigator.clipboard.writeText(text),
  withTimezone: (timezone) => workerWithTimezone(false, timezone),
  useActiveKeydownListener: (active, handler, { immediate = false } = {}) => {
    const stop = () => document.removeEventListener('keydown', handler, true)

    watch(
      active,
      (isActive) => {
        stop()
        if (isActive) document.addEventListener('keydown', handler, true)
      },
      { immediate },
    )
    onBeforeUnmount(stop)
  },
}

/** Connects the components to the app. Call it once, before mounting. */
export const setNcUiApp = (value: Partial<NcUiApp>) => {
  app = { ...app, ...value }
}

export const useNcUiApp = () => app
