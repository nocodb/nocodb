import type { StoreGeneric } from 'pinia'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { installNcPerfApi, ncPerfOn, ncPerfRecord } from '~/lib/ncPerf'

// Store action name -> metric name
const LOAD_ACTIONS: Record<string, Record<string, string>> = {
  baseStore: { loadTables: 'load.tables' },
  viewsStore: { loadViews: 'load.views' },
}

function observe(type: string, cb: (e: PerformanceEntry) => void, init: Record<string, unknown> = {}): boolean {
  try {
    if (!PerformanceObserver.supportedEntryTypes?.includes(type)) return false
    new PerformanceObserver((list) => list.getEntries().forEach(cb)).observe({
      type,
      buffered: true,
      ...init,
    } as PerformanceObserverInit)
    return true
  } catch {
    return false
  }
}

function routePattern(route?: RouteLocationNormalizedLoaded): string {
  const p = route?.matched.at(-1)?.path
  return p ? p.replace(/\(\.\*\)|\(\)/g, '') : 'unknown'
}

export default defineNuxtPlugin((nuxtApp) => {
  if (!ncPerfOn) return

  installNcPerfApi()

  let currentPage = 'unknown'
  let navStart = 0

  // Vitals since the last flush, labelled with the page they were measured on
  let lcp = 0
  let clsMax = 0
  let clsSum = 0
  let clsFirst = 0
  let clsLast = 0
  const inpById = new Map<number, number>()
  let dirty = false

  function flushVitals(page: string) {
    if (!dirty) return
    if (lcp) ncPerfRecord({ kind: 'vital', name: 'LCP', v: lcp, page })
    ncPerfRecord({ kind: 'vital', name: 'CLS', v: clsMax, page })
    if (inpById.size) {
      // web-vitals style: max below 50 interactions, else ~p98
      const d = [...inpById.values()].sort((a, b) => b - a)
      ncPerfRecord({ kind: 'vital', name: 'INP', v: d[Math.floor(d.length / 50)], page })
    }
    lcp = 0
    clsMax = 0
    clsSum = 0
    inpById.clear()
    dirty = false
  }

  observe('long-animation-frame', (e) => {
    const blocking = (e as PerformanceEntry & { blockingDuration?: number }).blockingDuration
    ncPerfRecord({ kind: 'loaf', name: 'frame', v: e.duration, blocking, page: currentPage })
  }) || observe('longtask', (e) => ncPerfRecord({ kind: 'loaf', name: 'longtask', v: e.duration, page: currentPage }))

  observe('largest-contentful-paint', (e) => {
    lcp = e.startTime
    dirty = true
  })

  observe('layout-shift', (e) => {
    dirty = true
    const shift = e as PerformanceEntry & { value: number; hadRecentInput: boolean }
    if (shift.hadRecentInput) return
    // session windows: 1s gap, 5s cap
    if (clsSum && (e.startTime - clsLast > 1000 || e.startTime - clsFirst > 5000)) clsSum = 0
    if (!clsSum) clsFirst = e.startTime
    clsSum += shift.value
    clsLast = e.startTime
    clsMax = Math.max(clsMax, clsSum)
  })

  observe(
    'event',
    (e) => {
      const id = (e as PerformanceEntry & { interactionId?: number }).interactionId
      if (!id) return
      inpById.set(id, Math.max(inpById.get(id) ?? 0, e.duration))
      dirty = true
    },
    { durationThreshold: 16 },
  )

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushVitals(currentPage)
  })

  nuxtApp.hook('page:start', () => {
    flushVitals(currentPage)
    navStart = performance.now()
  })

  nuxtApp.hook('page:finish', () => {
    currentPage = routePattern(nuxtApp.$router?.currentRoute.value)
    if (navStart) ncPerfRecord({ kind: 'nav', name: currentPage, v: performance.now() - navStart, page: currentPage })
    navStart = 0
  })

  function watchLoads(store: StoreGeneric) {
    const actions = LOAD_ACTIONS[store.$id]
    if (!actions) return
    store.$onAction(({ name, after }) => {
      const metric = actions[name]
      if (!metric) return
      const t0 = performance.now()
      after(() => ncPerfRecord({ kind: 'load', name: metric, v: performance.now() - t0, page: currentPage }))
    })
  }

  nuxtApp.hook('app:created', () => {
    const pinia = nuxtApp.$pinia
    if (!pinia) return
    pinia.use(({ store }) => watchLoads(store))
    for (const store of pinia._s.values()) watchLoads(store)
  })
})
