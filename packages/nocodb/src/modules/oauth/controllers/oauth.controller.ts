import {
  Body,
  Controller,
  Get,
  Headers,
  Logger,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { NcBaseError, NcBaseErrorv2, NcRequest } from 'nocodb-sdk';
import { PublicApiLimiterGuard } from '~/guards/public-api-limiter.guard';
import { OAuthClient } from '~/models';
import { NcError } from '~/helpers/ncError';
import { GlobalGuard } from '~/guards/global/global.guard';
import { MetaApiLimiterGuard } from '~/guards/meta-api-limiter.guard';
import { OauthAuthorizationService } from '~/modules/oauth/services/oauth-authorization.service';
import { OauthTokenService } from '~/modules/oauth/services/oauth-token.service';
import { toPublicOAuthClient } from '~/modules/oauth/helpers/sanitizeOAuthClient';
import { OAuthInvalidScopeError } from '~/modules/oauth/helpers/consentScopeError';
import {
  assertFirstPartySession,
  isVerifiedOAuthClient,
} from '~/modules/oauth/helpers/clientTrust';

const logger = new Logger('OAuthController');

@Controller()
export class OAuthController {
  constructor(
    protected readonly oauthAuthorizationService: OauthAuthorizationService,
    protected readonly oauthTokenService: OauthTokenService,
  ) {}

  @UseGuards(PublicApiLimiterGuard)
  @Get(['/api/v2/public/oauth/client/:clientId'])
  async getOAuthClient(@Param('clientId') clientId: string) {
    const client = await OAuthClient.getByClientId(clientId);

    if (!client) {
      NcError.notFound('Oauth Client');
    }

    const verified = await isVerifiedOAuthClient(client);

    return {
      ...toPublicOAuthClient(client),
      // Any logo, NocoDB's included, is shown only for a verified client.
      ...(!verified && { logo_uri: undefined }),
      verified,
    };
  }

  @Get('/api/v2/oauth/authorize')
  @UseGuards(MetaApiLimiterGuard)
  async authorizeRedirect(@Req() req: NcRequest, @Res() res: Response) {
    const queryParams = new URLSearchParams(req.query).toString();
    const redirectUrl = `${req.ncSiteUrl}/oauth/authorize${
      queryParams ? '?' + queryParams : ''
    }`;

    return res.redirect(redirectUrl);
  }

  @Post('/api/v2/oauth/authorize')
  @UseGuards(MetaApiLimiterGuard, GlobalGuard)
  async authorize(@Body() body, @Req() req: NcRequest) {
    // GlobalGuard is authentication-optional and this route has no @Acl.
    assertFirstPartySession(req.context, req);

    const {
      client_id,
      redirect_uri,
      state,
      approved,
      code_challenge,
      code_challenge_method,
      scope,
      workspace_id,
      base_id,
      resource,
      scopes,
      tools,
      opt_in_tools,
    } = body;

    if (!client_id || !redirect_uri) {
      NcError.badRequest(
        'Missing required parameters: client_id, redirect_uri',
      );
    }

    // Per RFC 6749 §4.1.2.1 an invalid redirect_uri must NOT be redirected to —
    // and "invalid" covers unregistered, not just a bad scheme. Validate before
    // building ANY redirect (deny and server_error included) and surface the
    // error on-site. Deliberately outside the try below, which would otherwise
    // turn the rejection into the very redirect we are refusing to make.
    await this.oauthAuthorizationService.assertRegisteredRedirectUri(
      client_id,
      redirect_uri,
    );

    try {
      if (!approved) {
        const errorRedirectUrl =
          this.oauthAuthorizationService.buildRedirectUrl(redirect_uri, {
            error: 'access_denied',
            error_description: 'User denied the request',
            ...(state && { state }),
          });
        return { redirect_url: errorRedirectUrl };
      }

      const authCode =
        await this.oauthAuthorizationService.createAuthorizationCode({
          clientId: client_id,
          userId: req.user.id,
          redirectUri: redirect_uri,
          state,
          codeChallenge: code_challenge,
          codeChallengeMethod: code_challenge_method,
          scope,
          workspaceId: workspace_id,
          baseId: base_id,
          resource,
          scopes,
          tools,
          optInTools: opt_in_tools,
        });

      const successRedirectUrl =
        this.oauthAuthorizationService.buildRedirectUrl(redirect_uri, {
          code: authCode.code,
          ...(state && { state }),
        });
      return { redirect_url: successRedirectUrl };
    } catch (e) {
      logger.error(e?.message, e);

      // Surface client errors instead of masking them as server_error; the
      // redirect URI was already validated above, so redirecting is safe.
      let error = 'server_error';
      let error_description = 'Authorization server encountered an error';
      if (e instanceof NcBaseError) {
        // RFC 6749 §4.1.2.1 wants invalid_scope when the *requested* scope is
        // the problem; the consent path tags those rather than leaving the
        // code to be inferred from message wording.
        if (e instanceof OAuthInvalidScopeError) {
          error = 'invalid_scope';
        } else {
          error =
            e instanceof NcBaseErrorv2 && e.code === 403
              ? 'access_denied'
              : 'invalid_request';
        }
        error_description = e.message;
      }

      const errorRedirectUrl = this.oauthAuthorizationService.buildRedirectUrl(
        redirect_uri,
        {
          error,
          error_description,
          ...(state && { state }),
        },
      );

      return { redirect_url: errorRedirectUrl };
    }
  }

  @UseGuards(PublicApiLimiterGuard)
  @Post(['/api/v2/oauth/token'])
  async token(
    @Body() body,
    @Headers('content-type') contentType: string,
    @Res() res: Response,
  ) {
    // RFC 6749 §5.1: responses carrying tokens must not be stored by any cache.
    // Set up front so error responses are covered too.
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');

    if (
      !contentType ||
      !contentType.includes('application/x-www-form-urlencoded')
    ) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description:
          'Content-Type must be application/x-www-form-urlencoded',
      });
    }

    const {
      grant_type,
      code,
      redirect_uri,
      code_verifier,
      refresh_token,
      resource,
      client_id: clientId,
      client_secret: clientSecret,
    } = body;

    if (!grant_type) {
      return res.status(400).json({
        error: 'invalid_request',
        error_description: 'Missing required parameter: grant_type',
      });
    }

    try {
      let result;
      switch (grant_type) {
        case 'authorization_code':
          if (!code || !redirect_uri) {
            return res.status(400).json({
              error: 'invalid_request',
              error_description:
                'Missing required parameters: code, redirect_uri',
            });
          }

          if (!code_verifier) {
            return res.status(400).json({
              error: 'invalid_request',
              error_description: 'Missing required parameter: code_verifier',
            });
          }

          result = await this.oauthTokenService.exchangeCodeForTokens({
            code,
            redirectUri: redirect_uri,
            codeVerifier: code_verifier,
            clientSecret,
            resource,
          });
          return res.status(200).json(result);

        case 'refresh_token':
          if (!refresh_token) {
            return res.status(400).json({
              error: 'invalid_request',
              error_description: 'Missing required parameter: refresh_token',
            });
          }

          if (!clientId && !clientSecret) {
            return res.status(400).json({
              error: 'invalid_request',
              error_description: 'Missing required parameter: client_id',
            });
          }

          result = await this.oauthTokenService.refreshAccessToken({
            refreshToken: refresh_token,
            clientId,
            clientSecret,
            resource,
          });
          return res.status(200).json(result);

        default:
          return res.status(400).json({
            error: 'unsupported_grant_type',
            error_description: `Unsupported grant_type: ${grant_type}`,
          });
      }
    } catch (error) {
      if (error.message?.startsWith('invalid_client:')) {
        return res.status(401).json({
          error: 'invalid_client',
          error_description: error.message.replace('invalid_client: ', ''),
        });
      }
      if (error.message?.startsWith('invalid_grant:')) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: error.message.replace('invalid_grant: ', ''),
        });
      }
      if (error.message?.startsWith('invalid_request:')) {
        return res.status(400).json({
          error: 'invalid_request',
          error_description: error.message.replace('invalid_request: ', ''),
        });
      }
      if (error.message === 'invalid_client') {
        return res.status(401).json({
          error: 'invalid_client',
          error_description: 'Client authentication failed',
        });
      }
      if (error.message === 'invalid_grant') {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description: 'The provided authorization grant is invalid',
        });
      }
      if (
        error.message?.includes('revoked') ||
        error.message?.includes('expired') ||
        error.message?.includes('Invalid refresh token') ||
        error.message?.includes('Invalid authorization code') ||
        error.message?.includes('PKCE')
      ) {
        return res.status(400).json({
          error: 'invalid_grant',
          error_description:
            error.message || 'The provided authorization grant is invalid',
        });
      }
      if (
        error.message?.includes('client_id') ||
        error.message?.includes('redirect_uri')
      ) {
        return res.status(400).json({
          error: 'invalid_request',
          error_description: error.message || 'Invalid request parameters',
        });
      }

      logger.error('oauth_token_error', error);
      return res.status(500).json({
        error: 'server_error',
        error_description: 'An unexpected error occurred',
      });
    }
  }

  @UseGuards(PublicApiLimiterGuard)
  @Post(['/api/v2/oauth/revoke'])
  async revoke(@Body() body, @Headers('content-type') contentType: string) {
    if (
      !contentType ||
      !contentType.includes('application/x-www-form-urlencoded')
    ) {
      return {
        error: 'invalid_request',
        error_description:
          'Content-Type must be application/x-www-form-urlencoded',
      };
    }

    const { token, token_type_hint } = body;

    const { client_id: clientId, client_secret: clientSecret } = body;

    if (!token || !clientId) {
      return {
        error: 'invalid_request',
        error_description: 'Missing required parameters: token, client_id',
      };
    }

    try {
      await this.oauthTokenService.revokeToken({
        token,
        clientId,
        clientSecret,
        tokenTypeHint: token_type_hint,
      });

      return { success: true };
    } catch (error) {
      if (error.message === 'invalid_client') {
        return {
          error: 'invalid_client',
          error_description: 'Client authentication failed',
        };
      }
      return {
        error: 'invalid_request',
        error_description: error.message || 'Token revocation failed',
      };
    }
  }
}
