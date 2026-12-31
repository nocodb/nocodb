import { type NcUiApp, setNcUiApp } from 'nc-ui/lib/app'
import { registerIcons } from 'nc-ui/lib/icons'
import { getI18n } from '~/plugins/a.i18n'

/** Gives the nc-ui components the app's icons, language, screen mode and user settings. */
export default defineNuxtPlugin((nuxtApp) => {
  registerIcons(iconMap)

  setNcUiApp({
    t: ((key, params) => getI18n().global.t(key, params ?? {})) as NcUiApp['t'],
    isRtl: computed(() => isRtlLang(getI18n().global.locale.value as keyof typeof Language)),
    withTimezone,
    useActiveKeydownListener: useSelectedCellKeydownListener,
    copy: (text) => nuxtApp.runWithContext(() => useCopy().copy(text)),
  })

  // useGlobal needs every other plugin to be ready
  nuxtApp.hook('app:created', () =>
    nuxtApp.runWithContext(() => {
      const { isMobileMode, gridViewPageSize, setGridViewPageSize } = useGlobal()
      const { isMondayFirst } = useWeekStart()

      setNcUiApp({ isMobileMode, gridViewPageSize, setGridViewPageSize, isMondayFirst })
    }),
  )
})
