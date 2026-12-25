import { describe, expect, it } from 'vitest';
import { isAllowedAuthRoute } from './auth-routes';

const BASE = '/api/auth';

describe('isAllowedAuthRoute', () => {
  it.each([
    ['POST', '/api/auth/email-otp/send-verification-otp'],
    ['POST', '/api/auth/sign-in/email-otp'],
    ['GET', '/api/auth/get-session'],
    ['GET', '/api/auth/get-session?disableCookieCache=true'],
    ['POST', '/api/auth/sign-out'],
    ['POST', '/api/auth/sign-out/'],
  ])('lets %s %s through', (method, url) => {
    expect(isAllowedAuthRoute(BASE, method, url)).toBe(true);
  });

  it.each([
    ['POST', '/api/auth/update-user'],
    ['POST', '/api/auth/email-otp/reset-password'],
    ['POST', '/api/auth/forget-password/email-otp'],
    ['POST', '/api/auth/email-otp/request-password-reset'],
    ['POST', '/api/auth/email-otp/check-verification-otp'],
    ['POST', '/api/auth/email-otp/verify-email'],
    ['POST', '/api/auth/delete-user'],
    ['POST', '/api/auth/change-email'],
    ['GET', '/api/auth/list-accounts'],
    ['POST', '/api/auth/revoke-sessions'],
    ['GET', '/api/auth/sign-in/email-otp'],
    ['POST', '/api/auth/get-session'],
    ['POST', '/api/auth/sign-in/email-otp/../../update-user'],
  ])('blocks %s %s', (method, url) => {
    expect(isAllowedAuthRoute(BASE, method, url)).toBe(false);
  });
});
