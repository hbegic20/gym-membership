import request from 'supertest';
import type { App } from 'supertest/types';
import type { FakeEmailSender } from './fake-email-sender';
import { APP_URL } from './test-app';
import type { TestGym } from './test-gym';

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

export async function signInAs(
  server: App,
  inbox: FakeEmailSender,
  gym: TestGym,
  role: Parameters<TestGym['login']>[0],
) {
  const login = await gym.login(role);
  await requestCode(server, login.email).expect(200);
  const response = await signIn(server, login.email, await inbox.codeFor(login.email)).expect(200);
  return { ...login, cookie: sessionCookie(response) };
}
