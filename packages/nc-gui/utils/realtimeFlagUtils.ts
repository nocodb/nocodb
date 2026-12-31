import type { AppInfo } from '~/composables/useGlobal/types'

/** False only when the server reports NC_DISABLE_REALTIME; a server that sends no flag has realtime. */
export const isRealtimeEnabled = (appInfo?: Pick<AppInfo, 'realtimeEnabled'> | null) => appInfo?.realtimeEnabled !== false

/** App info has answered (or failed), so `isRealtimeEnabled` is final. */
export const isAppInfoSettled = (status: 'idle' | 'loading' | 'loaded' | 'error') => status === 'loaded' || status === 'error'
