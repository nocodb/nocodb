import { Injectable } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import { reenterPerfScope } from '~/helpers/perf/perfTripwires';

// After the body parsers: they resume the request outside its perf scope.
@Injectable()
export class PerfScopeMiddleware implements NestMiddleware {
  use(req: any, _res: any, next: () => void) {
    reenterPerfScope(req, next);
  }
}
