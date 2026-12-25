import { z } from 'zod';

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'REFERENCE_NOT_FOUND',
  'CONFLICT',
  'PAYMENT_ALREADY_STORNOED',
  'INVALID_STORNO',
  'STORNO_NOT_ALLOWED',
  'STORNO_NOT_LATEST',
  'PAYMENT_NOT_FOUND',
  'PAYMENT_AMOUNT_MISMATCH',
  'MEMBER_NOT_FOUND',
  'PLAN_NOT_FOUND',
  'PLAN_NAME_TAKEN',
  'PLAN_ARCHIVED',
  'IDEMPOTENCY_KEY_REUSED',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const validationIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  code: z.string(),
  message: z.string(),
});

export const errorResponseSchema = z.object({
  code: z.enum(ERROR_CODES),
  message: z.string(),
  details: z.unknown().optional(),
  requestId: z.string().optional(),
});

export type ValidationIssue = z.infer<typeof validationIssueSchema>;
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
