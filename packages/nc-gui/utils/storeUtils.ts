import type { ComputedRef } from 'vue'
import { computed } from 'vue'

// For a store function that only reads state. Returned as is, Pinia makes it an action and every
// call runs the store's $onAction subscribers; as a getter holding the function, a call is just a call.
export const storeGetter = <T extends (...args: any[]) => unknown>(fn: T): ComputedRef<T> => computed(() => fn)
