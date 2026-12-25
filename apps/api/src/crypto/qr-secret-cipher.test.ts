import { inspect } from 'node:util';
import { createCipheriv, createSecretKey, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { QrSecretCipher, UnreadableQrSecretError } from './qr-secret-cipher';

const KEY_BYTES = randomBytes(32);
const KEY = createSecretKey(KEY_BYTES);
const OTHER_KEY = createSecretKey(randomBytes(32));
const SECRET = Uint8Array.from(randomBytes(20));
const BINDING = {
  orgId: '0193f0a0-0000-7000-8000-000000000001',
  credentialId: '0193f0a0-0000-7000-8000-0000000000c1',
};
const STORED_FORMAT = /^v[0-9]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$/;

const cipher = new QrSecretCipher(KEY);

function replacePart(stored: string, index: number, replace: (part: string) => string): string {
  const parts = stored.split('.');
  parts[index] = replace(parts[index] ?? '');
  return parts.join('.');
}

function flipFirstCharacter(part: string): string {
  return `${part.startsWith('A') ? 'B' : 'A'}${part.slice(1)}`;
}

describe('QrSecretCipher', () => {
  it('decrypts what it encrypted', () => {
    const stored = cipher.encrypt(SECRET, BINDING);

    expect(cipher.decrypt(stored, BINDING)).toEqual(SECRET);
  });

  it('writes v1 and three base64url parts, the format the database accepts', () => {
    const stored = cipher.encrypt(SECRET, BINDING);

    expect(stored).toMatch(STORED_FORMAT);
    expect(stored.startsWith('v1.')).toBe(true);
  });

  it('never stores the secret itself', () => {
    const stored = cipher.encrypt(SECRET, BINDING);

    expect(stored).not.toContain(Buffer.from(SECRET).toString('base64url'));
  });

  it('uses a fresh IV every time, so the same secret never looks the same twice', () => {
    expect(cipher.encrypt(SECRET, BINDING)).not.toBe(cipher.encrypt(SECRET, BINDING));
  });

  it('reads a value written by plain AES-256-GCM, so the stored format stays stable', () => {
    const iv = randomBytes(12);
    const gcm = createCipheriv('aes-256-gcm', KEY_BYTES, iv);
    gcm.setAAD(Buffer.from(`${BINDING.orgId}:${BINDING.credentialId}`, 'utf8'));
    const ciphertext = Buffer.concat([gcm.update(SECRET), gcm.final()]);
    const stored = ['v1', iv, ciphertext, gcm.getAuthTag()]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');

    expect(cipher.decrypt(stored, BINDING)).toEqual(SECRET);
  });

  it.each([
    ['another credential', { ...BINDING, credentialId: '0193f0a0-0000-7000-8000-0000000000c2' }],
    ['another gym', { ...BINDING, orgId: '0193f0a0-0000-7000-8000-000000000002' }],
  ])('refuses a secret copied to %s', (_case, binding) => {
    const stored = cipher.encrypt(SECRET, BINDING);

    expect(() => cipher.decrypt(stored, binding)).toThrow(UnreadableQrSecretError);
  });

  it('refuses a secret encrypted with another key', () => {
    const stored = new QrSecretCipher(OTHER_KEY).encrypt(SECRET, BINDING);

    expect(() => cipher.decrypt(stored, BINDING)).toThrow(UnreadableQrSecretError);
  });

  it.each([
    ['the IV', 1],
    ['the ciphertext', 2],
    ['the tag', 3],
  ])('refuses a secret whose %s was changed', (_part, index) => {
    const stored = replacePart(cipher.encrypt(SECRET, BINDING), index, flipFirstCharacter);

    expect(() => cipher.decrypt(stored, BINDING)).toThrow(UnreadableQrSecretError);
  });

  it.each([
    ['an unknown version', (stored: string) => replacePart(stored, 0, () => 'v2')],
    ['a missing part', (stored: string) => stored.split('.').slice(0, 3).join('.')],
    ['an extra part', (stored: string) => `${stored}.AAAA`],
    ['an empty part', (stored: string) => replacePart(stored, 2, () => '')],
    ['a short IV', (stored: string) => replacePart(stored, 1, () => 'AAAA')],
    ['a short tag', (stored: string) => replacePart(stored, 3, () => 'AAAA')],
    ['an empty ciphertext', (stored: string) => replacePart(stored, 2, () => 'A')],
    ['characters outside base64url', (stored: string) => replacePart(stored, 2, () => 'a+b/c')],
    ['plain text', () => 'JBSWY3DPEHPK3PXP'],
  ])('refuses %s', (_case, corrupt) => {
    const stored = corrupt(cipher.encrypt(SECRET, BINDING));

    expect(() => cipher.decrypt(stored, BINDING)).toThrow(UnreadableQrSecretError);
  });

  it('names only the credential when it refuses, never the secret or the stored value', () => {
    const stored = cipher.encrypt(SECRET, BINDING);
    const otherCredential = { ...BINDING, credentialId: '0193f0a0-0000-7000-8000-0000000000c2' };

    const error = (() => {
      try {
        cipher.decrypt(stored, otherCredential);
      } catch (caught) {
        return caught as Error;
      }
      throw new Error('Expected decrypt to throw');
    })();

    expect(error.message).toContain(otherCredential.credentialId);
    expect(error.message).not.toContain(stored);
    expect(error.message).not.toContain(Buffer.from(SECRET).toString('base64url'));
  });

  it.each([1, 16, 31, 33])('refuses a key of %i bytes', (length) => {
    expect(() => new QrSecretCipher(createSecretKey(randomBytes(length)))).toThrow('32 bytes');
  });

  it('never shows the key when the cipher is printed or serialised', () => {
    const printed = `${inspect(cipher, { showHidden: true, depth: 5 })}${JSON.stringify(cipher)}`;

    expect(printed).not.toContain(KEY_BYTES.toString('hex'));
    expect(printed).not.toContain(KEY_BYTES.toString('base64'));
    expect(printed).not.toMatch(/<Buffer/);
  });

  it.each([
    ['an empty gym id', { ...BINDING, orgId: '' }],
    [
      'a credential id in capitals',
      { ...BINDING, credentialId: BINDING.credentialId.toUpperCase() },
    ],
    ['an id with a colon', { ...BINDING, orgId: `${BINDING.orgId}:x` }],
  ])('refuses to bind a secret to %s', (_case, binding) => {
    expect(() => cipher.encrypt(SECRET, binding)).toThrow('UUID');
  });

  it('refuses to encrypt an empty secret', () => {
    expect(() => cipher.encrypt(new Uint8Array(), BINDING)).toThrow('empty');
  });
});
