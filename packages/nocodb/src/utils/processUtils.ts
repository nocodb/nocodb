import { redactErrorStack } from '~/utils/errorRedaction';

export function handleUncaughtErrors(process: NodeJS.Process) {
  process.on('uncaughtException', (err) => {
    // ERR_STRING_TOO_LONG from pg-protocol cannot be caught, possibly because it has been
    // detached from process by setTimeout or setImmediate without promise
    const handled = (err as any)?.code === 'ERR_STRING_TOO_LONG';

    // Registering this listener replaces Node's default crash report, so print
    // it here or the process exits with nothing in the logs. Driver errors
    // inline query values, hence the redaction.
    console.error(
      handled
        ? 'Uncaught exception (ignored):'
        : 'Uncaught exception, shutting down:',
      redactErrorStack(err?.stack) ?? err,
    );

    if (!handled) {
      process.exit(1);
    }
  });
}
