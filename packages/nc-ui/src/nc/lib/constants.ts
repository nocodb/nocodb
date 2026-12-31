const isPlaywright = () => !!(window as any)?.isPlaywright

export const ANT_MESSAGE_DURATION = +(process.env.ANT_MESSAGE_DURATION ?? (isPlaywright() ? 1 : 6))

/** Errors take longer to read than a confirmation. */
export const ANT_MESSAGE_ERROR_DURATION = Math.max(ANT_MESSAGE_DURATION, isPlaywright() ? 1 : 8)

// Cap the number of toasts shown at once. Without this, a burst of errors (e.g.
// a config mismatch failing many dependent fields) stacks unbounded and sweeps
// the screen. Ant removes the oldest once the cap is exceeded.
export const ANT_MESSAGE_MAX_COUNT = +(process.env.ANT_MESSAGE_MAX_COUNT ?? 5)
