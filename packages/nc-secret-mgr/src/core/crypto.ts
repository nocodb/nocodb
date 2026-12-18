import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

// The format CryptoJS.AES writes in the backend: base64 of "Salted__", an 8-byte
// salt and the AES-256-CBC text. Works on text, so a value that isn't JSON (a 2FA
// secret, a variable) comes back exactly as it was stored.
const MAGIC = Buffer.from('Salted__');

/** How every encrypted value starts. */
export const ENCRYPTED_PREFIX = 'U2FsdGVkX1';

const keyAndIv = (secret: string, salt: Buffer) => {
  let derived = Buffer.alloc(0);
  let block = Buffer.alloc(0);
  while (derived.length < 48) {
    block = createHash('md5')
      .update(Buffer.concat([block, Buffer.from(secret), salt]))
      .digest();
    derived = Buffer.concat([derived, block]);
  }
  return [derived.subarray(0, 32), derived.subarray(32, 48)];
};

export const encryptText = (text: string, secret: string): string => {
  const salt = randomBytes(8);
  const [key, iv] = keyAndIv(secret, salt);
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  return Buffer.concat([
    MAGIC,
    salt,
    cipher.update(text, 'utf8'),
    cipher.final(),
  ]).toString('base64');
};

/** The text, or null when `secret` isn't the key it was encrypted with. */
export const decryptText = (value: string, secret: string): string | null => {
  try {
    const data = Buffer.from(value, 'base64');
    const [key, iv] = keyAndIv(secret, data.subarray(8, 16));
    const decipher = createDecipheriv('aes-256-cbc', key, iv);
    const text = Buffer.concat([
      decipher.update(data.subarray(16)),
      decipher.final(),
    ]);
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      text,
    );
  } catch {
    return null;
  }
};
