// Values that appeared in NocoDB's own docs or examples. Anyone can sign
// tokens with them, so an instance never uses one as its auth secret.
const PUBLISHED_JWT_SECRETS = ['569a1821-0a93-45e8-87ab-eb857f20a010'];

// docker-compose list syntax keeps the quotes in the value.
const unquote = (value: string) => value.trim().replace(/^(['"])(.*)\1$/, '$2');

export function isPublishedJwtSecret(secret: unknown): secret is string {
  return (
    typeof secret === 'string' &&
    PUBLISHED_JWT_SECRETS.includes(unquote(secret))
  );
}

/** Every form an instance may have run with, to read values stored under them. */
export function publishedJwtSecretForms(): string[] {
  return PUBLISHED_JWT_SECRETS.flatMap((s) =>
    [s, `"${s}"`, `'${s}'`].flatMap((v) => [v, `${v} `, ` ${v}`]),
  );
}
