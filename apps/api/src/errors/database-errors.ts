import type { ErrorCode } from '@gym/shared';
import { AppError } from './app-error';

interface PostgresError {
  code: string;
  constraint?: string;
}

const PUBLIC_CONSTRAINT_FIELDS: Record<string, string> = {
  members_org_id_member_number_unique: 'memberNumber',
  memberships_ends_after_start: 'endsOn',
  plans_price_not_negative: 'priceFeninga',
  plans_length_positive: 'length',
  payments_storno_reason_length: 'reason',
  plans_org_id_active_name_unique: 'name',
  credentials_org_id_code_unique: 'code',
};

const CONSTRAINT_ERRORS: Record<string, { code: ErrorCode; status: number; message: string }> = {
  plans_org_id_active_name_unique: {
    code: 'PLAN_NAME_TAKEN',
    status: 409,
    message: 'An active plan with this name already exists.',
  },
  payments_one_storno_per_payment: {
    code: 'PAYMENT_ALREADY_STORNOED',
    status: 409,
    message: 'This payment already has a storno.',
  },
  credentials_org_id_code_unique: {
    code: 'CREDENTIAL_CODE_TAKEN',
    status: 409,
    message: 'This code was already used in this gym.',
  },
  credentials_one_active_per_type: {
    code: 'CREDENTIAL_TYPE_ACTIVE',
    status: 409,
    message: 'The member already has an active credential of this type.',
  },
  payments_org_id_idempotency_key_unique: {
    code: 'IDEMPOTENCY_KEY_REUSED',
    status: 409,
    message: 'This idempotency key was already used.',
  },
  checkins_org_id_idempotency_key_unique: {
    code: 'IDEMPOTENCY_KEY_REUSED',
    status: 409,
    message: 'This idempotency key was already used.',
  },
  checkins_one_override_per_checkin: {
    code: 'CHECKIN_ALREADY_OVERRIDDEN',
    status: 409,
    message: 'This check-in has already been let in.',
  },
};

function postgresErrorOf(error: unknown): PostgresError | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof candidate.code === 'string' && /^[0-9A-Z]{5}$/.test(candidate.code)) {
      return {
        code: candidate.code,
        ...(typeof candidate.constraint === 'string' ? { constraint: candidate.constraint } : {}),
      };
    }
    current = candidate.cause;
  }
  return null;
}

export function violatesConstraint(error: unknown, constraint: string): boolean {
  return postgresErrorOf(error)?.constraint === constraint;
}

export function fromDatabaseError(error: unknown): AppError | null {
  const postgres = postgresErrorOf(error);
  if (!postgres) {
    return null;
  }
  const field = postgres.constraint ? PUBLIC_CONSTRAINT_FIELDS[postgres.constraint] : undefined;
  const details = field ? { field } : undefined;
  const known = postgres.constraint ? CONSTRAINT_ERRORS[postgres.constraint] : undefined;
  if (known) {
    return new AppError(known.code, known.status, known.message, details);
  }
  switch (postgres.code) {
    case '23505':
      return new AppError('CONFLICT', 409, 'A record with these values already exists.', details);
    case '23503':
      return new AppError('REFERENCE_NOT_FOUND', 422, 'A referenced record does not exist.');
    case '23514':
      return new AppError('VALIDATION_FAILED', 422, 'The values break a database rule.', details);
    case '22P02':
    case '22007':
    case '22008':
      return new AppError('VALIDATION_FAILED', 400, 'A value has the wrong format.');
    case 'GY002':
      return new AppError(
        'INVALID_STORNO',
        422,
        'A storno must reverse an existing payment exactly.',
      );
    default:
      return null;
  }
}
