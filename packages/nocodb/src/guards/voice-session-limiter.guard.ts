import { Injectable } from '@nestjs/common';
import type { CanActivate } from '@nestjs/common';

// Not limited here on purpose, like `MetaApiLimiterGuard`.
@Injectable()
export class VoiceSessionLimiterGuard implements CanActivate {
  async canActivate(): Promise<boolean> {
    return true;
  }
}
