import { describe, expect, it } from 'vitest';
import { fromDatabaseError } from './database-errors';

const pg = (code: string, constraint?: string) =>
  Object.assign(new Error('raw database message with SQL'), { code, constraint });

const wrapped = (cause: Error) =>
  Object.assign(new Error('Failed query: insert into …'), { cause });

describe('fromDatabaseError', () => {
  it.each([
    [pg('23505', 'payments_one_storno_per_payment'), 'PAYMENT_ALREADY_STORNOED', 409],
    [pg('23505', 'payments_org_id_idempotency_key_unique'), 'IDEMPOTENCY_KEY_REUSED', 409],
    [pg('23505', 'members_org_id_member_number_unique'), 'CONFLICT', 409],
    [pg('23505', 'plans_org_id_active_name_unique'), 'PLAN_NAME_TAKEN', 409],
    [pg('23503', 'payments_member_same_org_fk'), 'REFERENCE_NOT_FOUND', 422],
    [pg('23514', 'memberships_ends_after_start'), 'VALIDATION_FAILED', 422],
    [pg('22P02'), 'VALIDATION_FAILED', 400],
    [pg('GY002'), 'INVALID_STORNO', 422],
  ])('maps %s to %s', (error, code, status) => {
    expect(fromDatabaseError(error)).toMatchObject({ code, status });
  });

  it('finds the Postgres error inside the error Drizzle wraps it in', () => {
    expect(fromDatabaseError(wrapped(pg('GY002')))).toMatchObject({ code: 'INVALID_STORNO' });
  });

  it('names the field of an allowlisted constraint, never the constraint itself', () => {
    const error = fromDatabaseError(wrapped(pg('23505', 'members_org_id_member_number_unique')));

    expect(error?.details).toEqual({ field: 'memberNumber' });
    expect(error?.message).not.toMatch(/SQL|insert/);
  });

  it.each(['users_email_unique', 'organizations_slug_unique', 'members_user_id_unique'])(
    'reveals nothing about the cross-gym constraint %s',
    (constraint) => {
      const error = fromDatabaseError(pg('23505', constraint));

      expect(error).toMatchObject({ code: 'CONFLICT' });
      expect(error?.details).toBeUndefined();
    },
  );

  it('reveals nothing about which reference was missing', () => {
    expect(fromDatabaseError(pg('23503', 'payments_member_same_org_fk'))?.details).toBeUndefined();
  });

  it.each([
    ['an append-only violation (a bug, not user input)', pg('GY001')],
    ['a missing privilege (a bug in the deploy)', pg('42501')],
    ['a connection failure', pg('08006')],
    ['an error without a code', new Error('boom')],
    ['something that is not an error', 'boom'],
  ])('leaves %s to become an internal error', (_case, error) => {
    expect(fromDatabaseError(error)).toBeNull();
  });
});
