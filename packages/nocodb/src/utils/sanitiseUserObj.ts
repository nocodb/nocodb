const ignoreKeys = new Set([
  'password',
  'salt',
  'invite_token',
  'invite_token_expires',
  'reset_password_expires',
  'reset_password_token',
  'email_verification_token',
  'totp_secret',
  'totp_backup_codes',
  'internal_meta',
  'created_at',
  'updated_at',
]);

// remove password and other confidential details
export function sanitiseUserObj<T>(user: T): Partial<T> {
  return Object.entries(user).reduce((obj, [key, value]) => {
    if (ignoreKeys.has(key)) return obj;

    obj[key] = value;
    return obj;
  }, {});
}
