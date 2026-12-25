import { createCipheriv, createDecipheriv, randomBytes, type KeyObject } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface QrSecretBinding {
  orgId: string;
  credentialId: string;
}

export class UnreadableQrSecretError extends Error {
  constructor(credentialId: string) {
    super(`The QR secret of credential ${credentialId} can't be decrypted with QR_SECRET_KEY.`);
    this.name = 'UnreadableQrSecretError';
  }
}

export class QrSecretCipher {
  readonly #key: KeyObject;

  constructor(key: KeyObject) {
    if (key.type !== 'secret' || key.symmetricKeySize !== KEY_BYTES) {
      throw new RangeError(`QR_SECRET_KEY must be a secret key of ${KEY_BYTES} bytes`);
    }
    this.#key = key;
  }

  encrypt(secret: Uint8Array, binding: QrSecretBinding): string {
    if (secret.length === 0) {
      throw new RangeError('A QR secret cannot be empty');
    }
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.#key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(additionalData(binding));
    const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
    return [VERSION, iv, ciphertext, cipher.getAuthTag()]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');
  }

  decrypt(stored: string, binding: QrSecretBinding): Uint8Array {
    const parts = parseStored(stored);
    if (!parts) {
      throw new UnreadableQrSecretError(binding.credentialId);
    }
    try {
      const decipher = createDecipheriv(ALGORITHM, this.#key, parts.iv, {
        authTagLength: TAG_BYTES,
      });
      decipher.setAAD(additionalData(binding));
      decipher.setAuthTag(parts.tag);
      return Uint8Array.from(Buffer.concat([decipher.update(parts.ciphertext), decipher.final()]));
    } catch {
      throw new UnreadableQrSecretError(binding.credentialId);
    }
  }
}

function additionalData({ orgId, credentialId }: QrSecretBinding): Buffer {
  if (!UUID.test(orgId) || !UUID.test(credentialId)) {
    throw new RangeError(
      'A QR secret is bound to a gym id and a credential id in lowercase UUID form',
    );
  }
  return Buffer.from(`${orgId}:${credentialId}`, 'utf8');
}

function parseStored(stored: string): { iv: Buffer; ciphertext: Buffer; tag: Buffer } | null {
  const [version, iv, ciphertext, tag, ...extra] = stored.split('.');
  if (version !== VERSION || !iv || !ciphertext || !tag || extra.length > 0) {
    return null;
  }
  if (![iv, ciphertext, tag].every((part) => BASE64URL.test(part))) {
    return null;
  }
  const parts = {
    iv: Buffer.from(iv, 'base64url'),
    ciphertext: Buffer.from(ciphertext, 'base64url'),
    tag: Buffer.from(tag, 'base64url'),
  };
  if (
    parts.iv.length !== IV_BYTES ||
    parts.tag.length !== TAG_BYTES ||
    parts.ciphertext.length === 0
  ) {
    return null;
  }
  return parts;
}
