import { ERROR_CODES, type ErrorCode } from '@gym/shared';

const KNOWN_CODES: ReadonlySet<string> = new Set(ERROR_CODES);

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
  ) {
    super(`API answered ${status} ${code}`);
    this.name = 'ApiError';
  }
}

function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && KNOWN_CODES.has(value);
}

export function toApiError(body: unknown, status: number): ApiError {
  const code = (body as { code?: unknown } | undefined)?.code;
  return new ApiError(isErrorCode(code) ? code : 'INTERNAL_ERROR', status);
}

export function errorMessageKey(error: unknown): `errors.${ErrorCode}` {
  return `errors.${error instanceof ApiError ? error.code : 'INTERNAL_ERROR'}`;
}
