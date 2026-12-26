import {
  NcBaseError,
  NcBaseErrorv2,
  NcErrorBase,
  NcErrorType,
} from 'nocodb-sdk';
import type { ZodError } from 'zod';
import type { ErrorObject } from 'ajv';
import type { NcErrorArgs, SessionEndReason } from 'nocodb-sdk';
import { defaultLimitConfig } from '~/helpers/extractLimitAndOffset';
import { generateReadablePermissionErr } from '~/utils/acl';

export class AjvError extends NcBaseError {
  humanReadableError: boolean;
  constructor(param: {
    message: string;
    errors: ErrorObject[];
    humanReadableError?: boolean;
  }) {
    super(param.message);
    this.errors = param.errors;
    this.humanReadableError = param.humanReadableError || false;
  }

  errors: ErrorObject[];
}

export class NcZodError extends NcBaseErrorv2 {
  constructor(param: { message: string; errors: ZodError | ZodError[] }) {
    // A zod 4 ZodError serializes as `{name, message}`; keep the `issues` shape clients read.
    super(param.message, 400, NcErrorType.ERR_INVALID_REQUEST_BODY, {
      details: Array.isArray(param.errors)
        ? param.errors.map((err) => ({ issues: err.issues }))
        : { issues: param.errors.issues },
    });
    this.errors = Array.isArray(param.errors) ? param.errors : [param.errors];
  }

  errors: ZodError[];
}
const sessionEndedMessages: Record<SessionEndReason, string> = {
  signed_in_elsewhere:
    'You were signed out because your account was signed in on another device',
  password_changed: 'You were signed out because your password was changed',
  signed_out_others: 'You were signed out from another device',
  mfa_changed:
    'You were signed out because two-factor authentication was changed',
};

export class NcErrorV1 extends NcErrorBase {
  constructor() {
    super();
    this.errorCodex.setErrorCodex(NcErrorType.ERR_INVALID_LIMIT_VALUE, {
      message: `Limit value should be between ${defaultLimitConfig.limitMin} and ${defaultLimitConfig.limitMax}`,
      code: 422,
    });
  }

  // The one refresh failure that ends a session; clients match on the reason.
  invalidRefreshToken(message: string): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_INVALID_REQUEST_BODY, {
      params: message,
      details: { reason: 'invalid_refresh_token' },
    });
  }

  // A refresh token whose session a newer sign-in ended; clients must not
  // silently re-authenticate (Cognito would restart the sign-in loop).
  sessionSuperseded(endReason: SessionEndReason): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_SESSION_SUPERSEDED, {
      customMessage: sessionEndedMessages[endReason],
      details: { reason: 'invalid_refresh_token', endedBy: endReason },
    });
  }

  permissionDenied(
    permissionName: string,
    roles: Record<string, boolean>,
    extendedScopeRoles: any,
  ): never {
    throw this.errorCodex.generateError(NcErrorType.ERR_PERMISSION_DENIED, {
      customMessage: generateReadablePermissionErr(
        permissionName,
        roles,
        extendedScopeRoles,
      ),
      details: {
        permissionName,
        roles,
        extendedScopeRoles,
      },
    });
  }

  recordNotFound(
    id: string | string[] | Record<string, string> | Record<string, string>[],
    args?: NcErrorArgs,
  ): never {
    let formatedId: string | string[] = '';
    if (!id) {
      formatedId = 'unknown';
    } else if (typeof id === 'string') {
      formatedId = [id];
    } else if (typeof id === 'number') {
      formatedId = [(id as number).toString()];
    } else if (Array.isArray(id)) {
      if (id.every((i) => typeof i === 'string')) {
        formatedId = id as string[];
      } else {
        formatedId = id.map((val) => {
          const idsArr = Object.values(val);
          if (idsArr.length > 1) {
            return idsArr
              .map((idVal) => idVal?.toString?.().replaceAll('_', '\\_'))
              .join('___');
          } else if (idsArr.length) {
            return idsArr[0] as any;
          } else {
            return 'unknown';
          }
        });
      }
    } else {
      const idsArr = Object.values(id);
      if (idsArr.length > 1) {
        formatedId = idsArr
          .map((idVal) => idVal?.toString?.().replaceAll('_', '\\_'))
          .join('___');
      } else if (idsArr.length) {
        formatedId = idsArr[0] as any;
      } else {
        formatedId = 'unknown';
      }
    }

    throw this.errorCodex.generateError(NcErrorType.ERR_RECORD_NOT_FOUND, {
      params: formatedId,
      ...args,
    });
  }

  ajvValidationError(param: {
    message: string;
    errors: ErrorObject[];
    humanReadableError: boolean;
  }): never {
    throw new AjvError(param);
  }

  zodError(param: { message: string; errors: ZodError | ZodError[] }): never {
    throw new NcZodError(param);
  }

  override invalidRequestBody(message: string): never {
    // backward compatibility for v1 and v2 apis
    return this.badRequest(message);
  }

  sourceDataReadOnly(name?: string): never {
    return this.forbidden(
      name
        ? `Source '${name}' is read-only`
        : 'The default source is read-only',
    );
  }

  sourceMetaReadOnly(name?: string): never {
    return this.forbidden(
      name
        ? `Source '${name}' schema is read-only`
        : 'The default source schema is read-only',
    );
  }

  schemaLocked(message?: string): never {
    return this.forbidden(
      message || 'Schema modifications are not allowed on managed apps',
    );
  }
}
