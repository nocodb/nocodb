import { createHmac } from 'crypto';
import CryptoJS from 'crypto-js';
import Noco from '~/Noco';
import { publishedJwtSecretForms } from '~/helpers/publishedJwtSecrets';

/** A key for one use, derived from the auth secret. */
export function derivedSecret(
  purpose: string,
  secret = Noco.getConfig().auth.jwt.secret,
): Buffer {
  return createHmac('sha256', secret).update(purpose).digest();
}

// Stored JSON is always an object or a string; wrong-key garbage at most parses as a bare number.
const isJson = (text: string) => {
  try {
    const value = JSON.parse(text);
    return (
      typeof value === 'string' || (typeof value === 'object' && value !== null)
    );
  } catch {
    return false;
  }
};

/** Keys derived from the published example secrets, which an instance may have stored values under. */
function publishedDerivedSecrets(purpose: string): string[] {
  return publishedJwtSecretForms().map((secret) =>
    derivedSecret(purpose, secret).toString('hex'),
  );
}

/**
 * Encrypts stored credentials: CryptoJS AES under a passphrase. nc-secret-mgr
 * re-encrypts these columns on key rotation, so the format must not change.
 * Tokens that need authenticated encryption (refresh tokens, push handles) use
 * aes-256-gcm on their own.
 */
export class CredentialCipher {
  /** The first key encrypts; every key is tried on decrypt. */
  private constructor(private readonly keys: string[]) {}

  /** NC_CONNECTION_ENCRYPT_KEY (or `secret`). Without one, values pass through as plain text. */
  static configured(secret = process.env.NC_CONNECTION_ENCRYPT_KEY) {
    return new CredentialCipher(secret ? [secret] : []);
  }

  /** A key derived from the auth secret, for values that never leave this install. */
  static derived(purpose: string) {
    return new CredentialCipher([derivedSecret(purpose).toString('hex')]);
  }

  /** Always encrypts: the configured key, else one derived for `purpose`. Reads either. */
  static withFallback(purpose: string) {
    const derived = derivedSecret(purpose).toString('hex');
    const configured = process.env.NC_CONNECTION_ENCRYPT_KEY;
    return new CredentialCipher([
      ...(configured ? [configured] : []),
      derived,
      ...publishedDerivedSecrets(purpose),
    ]);
  }

  get enabled(): boolean {
    return this.keys.length > 0;
  }

  encrypt(text: string): string {
    return this.enabled
      ? CryptoJS.AES.encrypt(text, this.keys[0]).toString()
      : text;
  }

  /**
   * The plain text, or undefined when no key opens it. Passes through with no key.
   * A wrong key can yield garbage rather than fail, so `accept` checks each result.
   */
  decrypt(
    stored: string,
    accept: (text: string) => boolean = () => true,
  ): string | undefined {
    if (!this.enabled) return stored;
    // CryptoJS output starts with base64 "Salted__"; anything else was never encrypted.
    if (!stored?.startsWith('U2FsdGVkX1')) return undefined;
    for (const key of this.keys) {
      try {
        const text = CryptoJS.AES.decrypt(stored, key).toString(
          CryptoJS.enc.Utf8,
        );
        if (text && accept(text)) return text;
      } catch {
        // Not this key.
      }
    }
    return undefined;
  }

  /** A JSON config column. A string is taken as JSON text already; nothing for null. */
  encryptConfig(value: unknown): string | undefined {
    if (value === null || value === undefined) return undefined;
    return this.encrypt(
      typeof value === 'string' ? value : JSON.stringify(value),
    );
  }

  /** Parses a config column; one already parsed passes through. Throws when no key opens it. */
  decryptConfig<T = Record<string, any>>(stored: unknown): T | undefined {
    if (stored === null || stored === undefined) return undefined;
    if (typeof stored !== 'string') return stored as T;
    const text = this.decrypt(stored, isJson);
    if (text === undefined) throw new Error('Config decryption failed');
    return JSON.parse(text) as T;
  }

  encryptJson(value: unknown): string {
    return this.encrypt(JSON.stringify(value));
  }

  /**
   * Undefined when no key opens it. `legacyPlain` reads a row written as plain
   * JSON before it was encrypted.
   */
  decryptJson<T>(stored: string, { legacyPlain = false } = {}): T | undefined {
    const text = this.decrypt(stored, isJson);
    if (text !== undefined) return JSON.parse(text) as T;
    return legacyPlain ? (JSON.parse(stored) as T) : undefined;
  }
}
