import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

// On Cloud the WAF keeps /api/internal on the tailnet.
@Injectable()
export class OperatorGuard extends AuthGuard('basic') {}
