import { createHash, timingSafeEqual } from 'crypto';
import { BasicStrategy as Strategy } from 'passport-http';
import { Injectable, Logger } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { ThrottlerException } from '@nestjs/throttler';
import type { AppConfig } from '~/interface/config';
import { NcError } from '~/helpers/ncError';
import NocoCache from '~/cache/NocoCache';
import { isCloud } from '~/utils';

// Failed attempts per username and client IP before that pair gets 429.
// Keyed on both so a caller sharing an IP (e.g. behind a proxy without
// NC_TRUST_PROXY) with the wrong username can't lock out the others.
const FAILURE_LIMIT = 10;
const FAILURE_WINDOW_SECONDS = 15 * 60;

interface BasicCredentials {
  username?: string;
  password?: string;
}

/**
 * Constant-time string comparison. Guards the length first (unequal lengths
 * short-circuit) and compares equal-length buffers with `timingSafeEqual` to
 * avoid leaking the credential via response timing.
 */
function safeEqual(a: string | undefined, b: string | undefined): boolean {
  const bufA = Buffer.from(String(a ?? ''));
  const bufB = Buffer.from(String(b ?? ''));

  if (bufA.length !== bufB.length) return false;

  return timingSafeEqual(bufA, bufB);
}

function isConfigured(
  credentials: BasicCredentials | undefined,
): credentials is Required<BasicCredentials> {
  return !!credentials?.username && !!credentials?.password;
}

type Plane = 'operator' | 'deploy';

// The window is fixed: its start is in the key, because `incrbyExpiring`
// re-arms the TTL on every write. Counted per plane, so failures on deploy
// hooks can't lock a caller out of operator routes.
// Counts per process when there is no Redis; a cache error never blocks auth.
function failureCacheKey(plane: Plane, key: string): string {
  const windowStart = Math.floor(Date.now() / (FAILURE_WINDOW_SECONDS * 1000));
  return `basicAuthFailures:${plane}:${key}:${windowStart}`;
}

async function addFailures(
  cacheKey: string | undefined,
  by: number,
): Promise<number> {
  if (!cacheKey) return 0;
  try {
    return await NocoCache.incrbyExpiring(
      'root',
      cacheKey,
      by,
      FAILURE_WINDOW_SECONDS,
    );
  } catch {
    return 0;
  }
}

async function checkBasicAuth(
  plane: Plane,
  req,
  username: string,
  password: string,
  credentials: BasicCredentials | undefined,
  onUnconfigured: () => void,
): Promise<true> {
  const ip: string | undefined = req?.clientIp ?? req?.ip;
  // Computed once: a give-back in the next window would leave it at -1.
  const cacheKey = ip
    ? failureCacheKey(
        plane,
        `${createHash('sha256')
          .update(String(username ?? ''))
          .digest('hex')
          .slice(0, 16)}:${ip}`,
      )
    : undefined;

  // Count the attempt before checking it, so a burst of parallel requests
  // can't all read a count below the limit. A success gives it back. The
  // trade-off: more than FAILURE_LIMIT concurrent correct requests for one
  // username and IP also get 429, so callers must stay under that.
  if ((await addFailures(cacheKey, 1)) > FAILURE_LIMIT) {
    throw new ThrottlerException();
  }

  // Fail closed: with no credential configured, reject every request instead
  // of falling back to well-known defaults.
  if (!isConfigured(credentials)) {
    onUnconfigured();
  } else if (
    safeEqual(credentials.username, username) &&
    safeEqual(credentials.password, password)
  ) {
    await addFailures(cacheKey, -1);
    return true;
  }

  NcError.unauthorized('UnAuthorized');
}

/** Operator routes (`@OperatorApi()`): NC_HTTP_BASIC_USER / NC_HTTP_BASIC_PASS. */
@Injectable()
export class BasicStrategy extends PassportStrategy(Strategy) {
  private readonly logger = new Logger(BasicStrategy.name);

  // Log the misconfiguration once per process rather than on every request.
  private unconfiguredWarningLogged = false;

  constructor(private readonly configService: ConfigService<AppConfig>) {
    super({
      passReqToCallback: true,
    });
  }

  public validate = async (req, username, password): Promise<boolean> =>
    checkBasicAuth(
      'operator',
      req,
      username,
      password,
      this.configService.get('basicAuth', { infer: true }),
      () => {
        // Without this the failure is an indistinguishable 401 — an operator
        // upgrading from a build that had baked-in defaults would see internal
        // endpoints (payment, worker, clean-up cron) start failing with no clue why.
        if (this.unconfiguredWarningLogged) return;
        this.unconfiguredWarningLogged = true;
        this.logger.error(
          'Basic auth is not configured — rejecting all internal-endpoint requests. ' +
            'Set NC_HTTP_BASIC_USER and NC_HTTP_BASIC_PASS to enable them.',
        );
      },
    );
}

/**
 * Deploy hooks (`@DeployHook()`): NC_DEPLOY_HOOK_USER / NC_DEPLOY_HOOK_PASS,
 * so the credential CI holds can't call operator routes. Falls back to the
 * operator credential while the pair is unset.
 */
@Injectable()
export class DeployHookBasicStrategy extends PassportStrategy(
  Strategy,
  'deploy-basic',
) {
  private readonly logger = new Logger(DeployHookBasicStrategy.name);

  private fallbackWarningLogged = false;

  constructor(private readonly configService: ConfigService<AppConfig>) {
    super({
      passReqToCallback: true,
    });
  }

  private credentials(): BasicCredentials | undefined {
    const deployHook = this.configService.get('deployHookAuth', {
      infer: true,
    });
    if (isConfigured(deployHook)) return deployHook;

    if (isCloud && !this.fallbackWarningLogged) {
      this.fallbackWarningLogged = true;
      this.logger.warn(
        'NC_DEPLOY_HOOK_USER / NC_DEPLOY_HOOK_PASS are not set — deploy hooks accept the operator credential.',
      );
    }
    return this.configService.get('basicAuth', { infer: true });
  }

  public validate = async (req, username, password): Promise<boolean> =>
    checkBasicAuth(
      'deploy',
      req,
      username,
      password,
      this.credentials(),
      () => {
        // The operator strategy logs the unconfigured case.
      },
    );
}
