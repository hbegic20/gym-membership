import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const VALID = {
  NODE_ENV: 'development',
  API_DATABASE_URL: 'postgresql://gym_api:secret-password@localhost:5432/gym_membership',
  APP_URL: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'a-local-secret-that-is-at-least-32-chars',
  BETTER_AUTH_URL: 'http://localhost:4000',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  EMAIL_FROM: 'Gym <no-reply@example.com>',
};

describe('loadConfig', () => {
  it('fills defaults for an otherwise minimal environment', () => {
    expect(loadConfig(VALID)).toEqual({
      nodeEnv: 'development',
      port: 4000,
      databaseUrl: VALID.API_DATABASE_URL,
      appOrigin: 'http://localhost:3000',
      logLevel: 'info',
      trustProxy: 0,
      rateLimitPerMinute: 300,
      authSecret: VALID.BETTER_AUTH_SECRET,
      authUrl: 'http://localhost:4000',
      smtp: { host: 'localhost', port: 1025, secure: false },
      emailFrom: 'Gym <no-reply@example.com>',
      authLimits: {
        codeRequestsPerIp: 5,
        signInsPerIp: 10,
        codesPerEmail: 10,
        codesPerEmailAndClient: 3,
      },
    });
  });

  it('reads numbers from strings', () => {
    expect(loadConfig({ ...VALID, PORT: '8080', TRUST_PROXY: '1' })).toMatchObject({
      port: 8080,
      trustProxy: 1,
    });
  });

  it('keeps only the origin of APP_URL, so CORS compares like the browser does', () => {
    expect(loadConfig({ ...VALID, APP_URL: 'http://localhost:3000/app/' }).appOrigin).toBe(
      'http://localhost:3000',
    );
  });

  it.each([
    [
      'an http auth URL in production',
      {
        ...VALID,
        NODE_ENV: 'production',
        APP_URL: 'https://app.gym.example',
        BETTER_AUTH_URL: 'http://api.gym.example',
      },
      'BETTER_AUTH_URL',
    ],
    ['an SMTP user without a password', { ...VALID, SMTP_USER: 'resend' }, 'together'],
    ['a short auth secret', { ...VALID, BETTER_AUTH_SECRET: 'too-short' }, 'BETTER_AUTH_SECRET'],
    ['no SMTP host', { ...VALID, SMTP_HOST: undefined }, 'SMTP_HOST'],
    ['no NODE_ENV', { ...VALID, NODE_ENV: undefined }, 'NODE_ENV'],
    ['a missing database URL', { ...VALID, API_DATABASE_URL: undefined }, 'API_DATABASE_URL'],
    ['a missing web app URL', { ...VALID, APP_URL: undefined }, 'APP_URL'],
    ['an invalid port', { ...VALID, PORT: '70000' }, 'PORT'],
    ['an unknown log level', { ...VALID, LOG_LEVEL: 'loud' }, 'LOG_LEVEL'],
    [
      'a non-Postgres URL',
      { ...VALID, API_DATABASE_URL: 'mysql://x@localhost/db' },
      'API_DATABASE_URL',
    ],
    [
      'plain http in production',
      { ...VALID, NODE_ENV: 'production', APP_URL: 'http://gym.example' },
      'https',
    ],
  ])('refuses to start with %s', (_case, environment, field) => {
    expect(() => loadConfig(environment)).toThrow(field);
  });

  it.each([
    ['the same URL', VALID.API_DATABASE_URL],
    ['another scheme', 'postgres://gym_api:secret-password@localhost:5432/gym_membership'],
    [
      '127.0.0.1 for localhost',
      'postgresql://gym_api:secret-password@127.0.0.1:5432/gym_membership',
    ],
    ['an extra query', `${VALID.API_DATABASE_URL}?sslmode=disable`],
    ['another password', 'postgresql://gym_api:other@localhost/gym_membership'],
  ])('refuses the owner login written as %s', (_case, ownerUrl) => {
    expect(() => loadConfig({ ...VALID, DATABASE_URL: ownerUrl })).toThrow('not the owner login');
  });

  it('accepts a different login on the same database', () => {
    expect(() =>
      loadConfig({ ...VALID, DATABASE_URL: 'postgresql://gym:gym@localhost:5432/gym_membership' }),
    ).not.toThrow();
  });

  it('never puts the auth secret in its error', () => {
    expect(() => loadConfig({ ...VALID, PORT: 'x' })).not.toThrow(VALID.BETTER_AUTH_SECRET);
  });

  it('never puts the database password in its error', () => {
    expect(() => loadConfig({ ...VALID, PORT: 'x' })).toThrow();
    expect(() => loadConfig({ ...VALID, PORT: 'x' })).not.toThrow('secret-password');
  });
});
