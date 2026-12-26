import { createHash, randomBytes } from 'node:crypto';
import type { CookieOptions, Response } from 'express';

export const DEVICE_COOKIE = 'gym_device';
const SECURE_DEVICE_COOKIE = `__Host-${DEVICE_COOKIE}`;

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const LONGEST_COOKIE_LIFETIME_MS = 400 * 24 * 60 * 60 * 1000;

export function newDeviceToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function isDeviceToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export function hashDeviceToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function readCookie(header: string | undefined, name: string): string | null {
  for (const pair of header?.split(';') ?? []) {
    const separator = pair.indexOf('=');
    if (separator !== -1 && pair.slice(0, separator).trim() === name) {
      return pair.slice(separator + 1).trim() || null;
    }
  }
  return null;
}

export function deviceCookieOptions(production: boolean): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: production,
    path: '/',
    maxAge: LONGEST_COOKIE_LIFETIME_MS,
  };
}

export function deviceCookieName(production: boolean): string {
  return production ? SECURE_DEVICE_COOKIE : DEVICE_COOKIE;
}

export function readDeviceToken(header: string | undefined, production: boolean): string | null {
  return readCookie(header, deviceCookieName(production));
}

export function setDeviceCookie(response: Response, token: string, production: boolean): void {
  response.cookie(deviceCookieName(production), token, deviceCookieOptions(production));
}

export function clearDeviceCookie(response: Response, production: boolean): void {
  const { maxAge: _maxAge, ...options } = deviceCookieOptions(production);
  response.clearCookie(deviceCookieName(production), options);
}
