import type { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios'

export type NcPerfKind = 'api' | 'nav' | 'load' | 'canvas' | 'loaf' | 'vital'

export interface NcPerfEntry {
  /** epoch ms when recorded */
  t: number
  kind: NcPerfKind
  name: string
  /** ms for durations, the metric value for vitals (CLS is unitless) */
  v: number
  status?: number
  traceId?: string
  /** route pattern (never the URL with ids) */
  page?: string
  /** long animation frame blockingDuration */
  blocking?: number
}

export interface NcPerfSummary {
  count: number
  p50: number
  p95: number
  max: number
}

export interface NcPerfApi {
  entries: (kind?: NcPerfKind) => NcPerfEntry[]
  clear: () => void
  summary: (kind?: NcPerfKind) => Record<string, NcPerfSummary>
  /** console.table of summary(), on demand only */
  table: (kind?: NcPerfKind) => void
}

declare global {
  interface Window {
    __ncPerf?: NcPerfApi
  }
}

declare module 'axios' {
  interface InternalAxiosRequestConfig {
    ncPerf?: { t0: number; name: string; traceId: string }
  }
}

const RING_SIZE = 2000

/** `?ncPerf=1|0` wins, then `localStorage['nc-perf']`. Off by default, dev included. */
function readEnabled(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const q = new URLSearchParams(window.location.search).get('ncPerf')
    if (q === '1') return true
    if (q === '0') return false
    const s = window.localStorage.getItem('nc-perf')
    if (s === '1') return true
    if (s === '0') return false
  } catch {}
  return false
}

/** Read once per page load. Every hook checks this first, so off costs one boolean. */
export const ncPerfOn = readEnabled()

const ring: NcPerfEntry[] = []

export function ncPerfRecord(e: Omit<NcPerfEntry, 't'>) {
  if (!ncPerfOn) return
  if (ring.length >= RING_SIZE) ring.shift()
  ring.push({ t: Date.now(), ...e })
}

/** 0 when off; `ncPerfEnd` ignores 0. */
export function ncPerfStart(): number {
  return ncPerfOn ? performance.now() : 0
}

export function ncPerfEnd(kind: NcPerfKind, name: string, t0: number, page?: string) {
  if (!t0) return
  const t1 = performance.now()
  ncPerfRecord({ kind, name, v: t1 - t0, page })
  // Chrome traces user timing when created; clearing keeps the timeline buffer bounded
  const measure = `nc:${kind}:${name}`
  performance.measure(measure, { start: t0, end: t1 })
  performance.clearMeasures(measure)
}

function randomHex(bytes: number): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes))
  if (!b.some(Boolean)) b[0] = 1
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

const OP_SAFE = /^[\w.-]{1,80}$/

function isIdLike(seg: string): boolean {
  if (seg.includes('@')) return true
  if (/^\d+$/.test(seg)) return true
  return seg.length >= 8 && /\d/.test(seg) && /^[\w-]+$/.test(seg)
}

/** The internal `operation` name, else `METHOD /route/:id`. No query string, no host. */
function apiName(config: InternalAxiosRequestConfig): string {
  let op: unknown = config.params?.operation
  let path = config.url || ''
  try {
    const u = new URL(path, 'http://nc.local')
    path = u.pathname
    op ??= u.searchParams.get('operation')
  } catch {}
  if (typeof op === 'string' && OP_SAFE.test(op)) return op
  const method = (config.method || 'get').toUpperCase()
  return `${method} ${path
    .split('/')
    .map((seg) => (isIdLike(seg) ? ':id' : seg))
    .join('/')}`
}

/** Sends a traceparent per request and records client latency. No-op when off. */
export function attachNcPerfInterceptors<T extends { instance: AxiosInstance }>(api: T): T {
  if (!ncPerfOn) return api

  api.instance.interceptors.request.use((config) => {
    const traceId = randomHex(16)
    config.headers.set('traceparent', `00-${traceId}-${randomHex(8)}-01`)
    config.ncPerf = { t0: performance.now(), name: apiName(config), traceId }
    return config
  })

  const done = (config: InternalAxiosRequestConfig | undefined, status: number) => {
    const p = config?.ncPerf
    if (!p) return
    ncPerfRecord({ kind: 'api', name: p.name, v: performance.now() - p.t0, status, traceId: p.traceId })
  }

  api.instance.interceptors.response.use(
    (res) => {
      done(res.config, res.status)
      return res
    },
    (err: AxiosError) => {
      done(err.config, err.response?.status ?? 0)
      return Promise.reject(err)
    },
  )

  return api
}

function quantile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0
}

const round = (n: number) => Math.round(n * 100) / 100

function summarize(list: NcPerfEntry[]): Record<string, NcPerfSummary> {
  const groups: Record<string, number[]> = {}
  for (const e of list) {
    for (const k of [`${e.kind}:${e.name}`, `${e.kind}:*`]) (groups[k] ||= []).push(e.v)
  }
  const out: Record<string, NcPerfSummary> = {}
  for (const [k, vs] of Object.entries(groups)) {
    vs.sort((a, b) => a - b)
    out[k] = {
      count: vs.length,
      p50: round(quantile(vs, 0.5)),
      p95: round(quantile(vs, 0.95)),
      max: round(vs[vs.length - 1] ?? 0),
    }
  }
  return out
}

/** Exposes `window.__ncPerf`; only when enabled. */
export function installNcPerfApi() {
  if (!ncPerfOn || typeof window === 'undefined') return
  const pick = (kind?: NcPerfKind) => (kind ? ring.filter((e) => e.kind === kind) : ring.slice())
  window.__ncPerf = {
    entries: pick,
    clear: () => {
      ring.length = 0
    },
    summary: (kind) => summarize(pick(kind)),
    table: (kind) => console.table(summarize(pick(kind))),
  }
}
