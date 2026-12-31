import {
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { NcRequest } from '~/interface/config';
import { NcError } from '~/helpers/catchError';
import { getApiTokenFromHeader } from '~/helpers/apiHelpers';
import { UsersService } from '~/services/users/users.service';
import { isInstallId } from '~/models/UserRefreshToken';
import { GlobalGuard } from '~/guards/global/global.guard';
import { MetaApiLimiterGuard } from '~/guards/meta-api-limiter.guard';
import { PublicApiLimiterGuard } from '~/guards/public-api-limiter.guard';

/**
 * Hands a signed-in web session to the mobile app. The app opens `/mobile-auth`
 * in a browser sheet with a PKCE challenge; once the user approves, the page
 * mints a code here and returns it to the app's verified link (or, where the
 * domain can't be verified, `nocodb://auth`); the app trades code + verifier
 * + that redirect_uri for a session.
 */
@Controller()
export class MobileAuthController {
  constructor(protected readonly usersService: UsersService) {}

  @Post('/api/v2/auth/mobile/code')
  @UseGuards(MetaApiLimiterGuard, GlobalGuard)
  @HttpCode(200)
  async createCode(
    @Req() req: NcRequest,
    @Body()
    body: { code_challenge?: string; redirect_uri?: string; touch?: boolean },
  ) {
    // GlobalGuard admits anonymous guests; API and OAuth tokens must not become
    // a session, nor a phone's session a second one. Only a web sign-in hands off.
    if (
      !req.user?.id ||
      getApiTokenFromHeader(req) ||
      !req.user.sid ||
      req.user.client !== 'web'
    ) {
      NcError.get(req.context).forbidden('A signed-in session is required');
    }
    // The browser always names where the code goes.
    if (typeof body?.redirect_uri !== 'string') {
      NcError.get(req.context).badRequest('Invalid redirect_uri');
    }

    // Always a code here: a missing challenge fails validation.
    return await this.usersService.mobileHandoff(req.user, req, {
      challenge: body.code_challenge ?? '',
      redirectUri: body.redirect_uri,
      touch: body.touch === true,
    });
  }

  @Post('/api/v2/auth/mobile/token')
  @UseGuards(PublicApiLimiterGuard)
  @HttpCode(200)
  async exchangeCode(
    @Req() req: NcRequest,
    @Res() res: Response,
    @Body()
    body: {
      code?: string;
      code_verifier?: string;
      redirect_uri?: string;
      device_id?: string;
    },
  ) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');

    req.user = await this.usersService.redeemMobileHandoff(
      req.context,
      body?.code,
      body?.code_verifier,
      // The one the code was minted for; none for a code answered directly.
      body?.redirect_uri,
    );

    // The only place a mobile session starts.
    await this.usersService.setRefreshToken({
      req,
      res,
      client: 'mobile',
      installId: isInstallId(body?.device_id) ? body.device_id : undefined,
    });
    const result = await this.usersService.login(req.user, req);
    res.json(result);
  }
}
