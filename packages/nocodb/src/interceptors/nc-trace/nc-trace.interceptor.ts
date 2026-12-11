import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { finalize, tap } from 'rxjs/operators';
import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
} from '@nestjs/common';
import { ncTrace, traceName } from '~/helpers/ncTrace';
import { claimOpProfile, opProfileArmed } from '~/helpers/perf/opProfile';

const INTERNAL_ROUTE = '/api/v2/internal/';

// Handler span under the request's root span: `op <operation>` for the
// internal API (CE and EE dispatch), `handler <Controller.method>` otherwise.
@Injectable()
export class NcTraceInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if ((!ncTrace.enabled && !opProfileArmed()) || ctx.getType() !== 'http')
      return next.handle();

    const req = ctx.switchToHttp().getRequest();
    const op = traceName(req.query?.operation) ?? 'invalid';
    const isOp =
      typeof req.query?.operation === 'string' &&
      req.route?.path?.startsWith(INTERNAL_ROUTE);
    const span = ncTrace.startSpan(
      isOp
        ? `op ${op}`
        : `handler ${ctx.getClass().name}.${ctx.getHandler().name}`,
      isOp ? { 'nc.op': op, 'http.method': req.method } : undefined,
    );
    const profile = isOp ? claimOpProfile(op) : undefined;
    if (!span && !profile) return next.handle();

    // Nest binds the handler to the async context current at `handle()`,
    // so both the call and the subscription happen inside the span.
    return new Observable((subscriber) => {
      // Before handle(): the handler runs inside it.
      const stopProfile = profile?.start();
      return ncTrace.withSpan(span ?? null, () =>
        next
          .handle()
          .pipe(
            tap({ error: (e) => span && ncTrace.recordError(span, e) }),
            finalize(() => {
              span?.end();
              stopProfile?.();
            }),
          )
          .subscribe(subscriber),
      );
    });
  }
}
