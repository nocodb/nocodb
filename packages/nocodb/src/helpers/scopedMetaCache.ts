import type { NcContext } from 'nocodb-sdk';

/**
 * `context` with a fresh in-memory meta cache, for one unit of work (an event,
 * a tool call, a node run). Never the caller's map: it may predate a meta write
 * the work must see, and a request's map must not outlive the request.
 * Don't use it across a meta write the same unit then reads back.
 */
export function withScopedMetaCache<T extends NcContext>(context: T): T {
  return { ...context, cache: true, cacheMap: new Map() };
}

/**
 * `service` whose `methods` each run with a fresh meta cache on their context
 * (first argument), for callers that build bare contexts per call.
 */
export function withPerCallMetaCache<T extends object>(
  service: T,
  methods: readonly string[],
): T {
  const cached = new Set(methods);
  return new Proxy(service, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function' || !cached.has(prop as string)) {
        return value;
      }
      return (context: NcContext, ...rest: unknown[]) =>
        value.call(
          target,
          context ? withScopedMetaCache(context) : context,
          ...rest,
        );
    },
  });
}
