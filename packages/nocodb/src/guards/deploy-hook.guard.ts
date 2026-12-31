import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

// Its own credential (DeployHookBasicStrategy), so the one CI holds can't call operator routes.
@Injectable()
export class DeployHookGuard extends AuthGuard('deploy-basic') {}
