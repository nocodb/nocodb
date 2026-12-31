import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';

import { NocoModule } from '~/modules/noco.module';

import {
  BasicStrategy,
  DeployHookBasicStrategy,
} from '~/strategies/basic.strategy/basic.strategy';
import { LocalStrategy } from '~/strategies/local.strategy';
import { AuthTokenStrategy } from '~/strategies/authtoken.strategy/authtoken.strategy';
import { OAuthTokenStrategy } from '~/strategies/oauth-token.strategy';
import { BaseViewStrategy } from '~/strategies/base-view.strategy/base-view.strategy';
import { GoogleStrategyProvider } from '~/strategies/google.strategy/google.strategy';
import { AuthService } from '~/modules/auth/auth.service';
import { AuthController } from '~/modules/auth/auth.controller';
import { MobileAuthController } from '~/modules/auth/mobile-auth.controller';

export const authModuleMetadata = {
  imports: [PassportModule, NocoModule],
  controllers: [
    ...(process.env.NC_WORKER_CONTAINER !== 'true'
      ? [AuthController, MobileAuthController]
      : []),
  ],
  providers: [
    AuthService,
    LocalStrategy,
    AuthTokenStrategy,
    OAuthTokenStrategy,
    BaseViewStrategy,
    BasicStrategy,
    DeployHookBasicStrategy,
    GoogleStrategyProvider,
  ],
  exports: [],
};

@Module(authModuleMetadata)
export class AuthModule {}
