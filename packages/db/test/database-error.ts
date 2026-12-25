export interface DatabaseError {
  code: string;
  constraint?: string;
  message: string;
}

export const PG = {
  foreignKeyViolation: '23503',
  uniqueViolation: '23505',
  notNullViolation: '23502',
  checkViolation: '23514',
  appendOnly: 'GY001',
  invalidStorno: 'GY002',
  invalidOverride: 'GY003',
  credentialLocked: 'GY004',
  deviceLocked: 'GY005',
  insufficientPrivilege: '42501',
} as const;

function isDatabaseError(value: unknown): value is DatabaseError {
  return value instanceof Error && typeof (value as { code?: unknown }).code === 'string';
}

export async function rejectionOf(action: PromiseLike<unknown>): Promise<DatabaseError> {
  try {
    await action;
  } catch (error) {
    const cause = error instanceof Error && isDatabaseError(error.cause) ? error.cause : error;
    if (isDatabaseError(cause)) {
      return cause;
    }
    throw error;
  }
  throw new Error('Expected the database to reject the statement, but it succeeded');
}
