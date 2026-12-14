import { ncTrace } from '~/helpers/ncTrace';

type Listener = ((this: unknown, ...args: unknown[]) => unknown) & {
  listener?: Listener;
};

interface ListenerHost {
  on(event: string, listener: Listener): unknown;
}

// Runs every listener registered on this socket in its own root span,
// `socket <event>`, ended when the listener settles. `.listener` keeps
// Node's `once()` and `removeListener()` matching the original function.
export function traceSocketEvents(socket: ListenerHost) {
  if (!ncTrace.enabled) return;
  const on = socket.on.bind(socket);
  socket.on = (event: string, listener: Listener) => {
    const traced: Listener = function (...args) {
      return ncTrace.span(
        `socket ${event}`,
        { 'nc.socket_event': event },
        () => listener.apply(this, args),
        { root: true },
      );
    };
    traced.listener = listener;
    return on(event, traced);
  };
}
