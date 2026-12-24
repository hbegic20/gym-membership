import { describe, expect, it } from 'vitest';
import { isLocalDatabaseUrl } from './local-env';

describe('isLocalDatabaseUrl', () => {
  it.each([
    'postgresql://gym:gym@localhost:5432/gym_membership',
    'postgresql://gym:gym@127.0.0.1:5432/gym_membership',
    'postgresql://gym:gym@[::1]:5432/gym_membership',
    'postgresql://gym:gym@localhost:5432/gym_membership?sslmode=disable',
  ])('accepts %s', (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(true);
  });

  it.each([
    'postgresql://gym:gym@ep-cool-name.eu-central-1.aws.neon.tech/gym_membership',
    'postgresql://gym:gym@db.internal:5432/gym_membership',
    'postgresql://gym:gym@localhost.evil.example:5432/db',
    'postgresql://gym:gym@localhost:5432/gym_membership?host=prod.example.com',
    'postgresql://gym:gym@localhost:5432/gym_membership?hostaddr=10.0.0.5',
    'postgresql://gym:gym@127.0.0.1:5432/db?host=/var/run/postgresql',
    'postgresql://gym:gym@LOCALHOST:5432/db',
    'postgresql://gym:gym@localhost./db',
    'not a url',
    '',
  ])('rejects %s', (url) => {
    expect(isLocalDatabaseUrl(url)).toBe(false);
  });
});
