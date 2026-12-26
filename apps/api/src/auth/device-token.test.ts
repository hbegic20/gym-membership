import { describe, expect, it } from 'vitest';
import {
  DEVICE_COOKIE,
  deviceCookieName,
  deviceCookieOptions,
  hashDeviceToken,
  isDeviceToken,
  newDeviceToken,
  readCookie,
  readDeviceToken,
} from './device-token';

describe('device tokens', () => {
  it('creates a new 32-byte base64url token every time', () => {
    const tokens = new Set(Array.from({ length: 50 }, newDeviceToken));

    expect(tokens.size).toBe(50);
    for (const token of tokens) {
      expect(isDeviceToken(token)).toBe(true);
      expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    }
  });

  it('hashes a token to the SHA-256 hex the database accepts', () => {
    expect(hashDeviceToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(hashDeviceToken(newDeviceToken())).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each(['', 'short', `${'a'.repeat(42)}=`, `${'a'.repeat(42)}+`, 'a'.repeat(44)])(
    'refuses %j as a token',
    (value) => {
      expect(isDeviceToken(value)).toBe(false);
    },
  );
});

describe('readCookie', () => {
  it.each([
    [undefined, null],
    ['', null],
    ['gym.session_token=abc', null],
    [`${DEVICE_COOKIE}=token-1`, 'token-1'],
    [`gym.session_token=abc; ${DEVICE_COOKIE}=token-1; theme=dark`, 'token-1'],
    [`x${DEVICE_COOKIE}=token-1`, null],
    [`${DEVICE_COOKIE}x=token-1`, null],
    [`${DEVICE_COOKIE}=`, null],
  ])('reads %j as %j', (header, value) => {
    expect(readCookie(header, DEVICE_COOKIE)).toBe(value);
  });
});

describe('deviceCookieOptions', () => {
  it.each([
    [true, true],
    [false, false],
  ])('keeps the cookie away from scripts, secure in production %s', (production, secure) => {
    expect(deviceCookieOptions(production)).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: 400 * 24 * 60 * 60 * 1000,
    });
  });
});

describe('deviceCookieName', () => {
  it('uses the __Host- prefix in production, so no subdomain can plant the cookie', () => {
    expect(deviceCookieName(true)).toBe('__Host-gym_device');
    expect(deviceCookieName(false)).toBe('gym_device');
  });

  it('reads only the cookie of its own environment', () => {
    const header = 'gym_device=plain; __Host-gym_device=secure';

    expect(readDeviceToken(header, true)).toBe('secure');
    expect(readDeviceToken(header, false)).toBe('plain');
    expect(readDeviceToken('gym_device=plain', true)).toBeNull();
  });
});
