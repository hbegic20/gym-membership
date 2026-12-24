import { describe, expect, it } from 'vitest';
import { toLoggableError } from './loggable-error';

describe('toLoggableError', () => {
  it('keeps the SQLSTATE and constraint of a failed query but none of its values', () => {
    const postgres = Object.assign(new Error('null value in column "name" violates not-null'), {
      code: '23502',
      table: 'members',
      column: 'name',
      detail: 'Failing row contains (ana@example.com, +387 61 123 456).',
    });
    const drizzle = Object.assign(
      new Error('Failed query: insert into users values ($1)\nparams: ana@example.com'),
      {
        name: 'DrizzleQueryError',
        query: 'insert into users values ($1)',
        params: ['ana@example.com'],
        cause: postgres,
      },
    );

    const logged = toLoggableError(drizzle);

    expect(logged).toMatchObject({
      name: 'DrizzleQueryError',
      sqlState: '23502',
      table: 'members',
      column: 'name',
    });
    expect(JSON.stringify(logged)).not.toMatch(/ana@example\.com|\+387|Failing row|insert into/);
  });

  it('keeps the message of an ordinary error', () => {
    expect(toLoggableError(new Error('Plan cache is empty'))).toMatchObject({
      name: 'Error',
      message: 'Plan cache is empty',
    });
  });

  it('describes something that is not an error by its type only', () => {
    expect(toLoggableError({ email: 'ana@example.com' })).toEqual({ name: 'object' });
  });
});
