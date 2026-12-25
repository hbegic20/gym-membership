import request from 'supertest';
import type { App } from 'supertest/types';
import { APP_URL } from './test-app';

export function requestCode(server: App, email: string, headers: Record<string, string> = {}) {
  return request(server)
    .post('/api/auth/email-otp/send-verification-otp')
    .set('Origin', APP_URL)
    .set(headers)
    .send({ email, type: 'sign-in' });
}

export function signIn(server: App, email: string, otp: string) {
  return request(server)
    .post('/api/auth/sign-in/email-otp')
    .set('Origin', APP_URL)
    .send({ email, otp });
}

export function sessionCookie(response: { headers: Record<string, unknown> }): string {
  const cookies = response.headers['set-cookie'];
  const list = Array.isArray(cookies) ? (cookies as string[]) : [];
  const session = list.find((cookie) => cookie.startsWith('gym.session_token='));
  if (!session) {
    throw new Error('Sign-in did not set a session cookie');
  }
  return session.split(';')[0] ?? '';
}
