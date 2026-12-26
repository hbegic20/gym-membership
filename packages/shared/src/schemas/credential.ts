import { z } from 'zod';
import { CREDENTIAL_TYPES, LIMITS } from '../domain';
import { parseScanCode } from '../scan-code';
import { idSchema, instantSchema } from './primitives';

export const credentialTypeSchema = z.enum(CREDENTIAL_TYPES);

export const staticCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(LIMITS.staticCodeMin)
  .max(LIMITS.staticCodeMax)
  .regex(/^[0-9A-Z-]+$/, { message: 'Expected digits, letters A-Z or -' })
  .refine((code) => parseScanCode(code).kind === 'static', {
    message: 'A scanner would read Q followed by digits as a QR code',
  });

export const credentialSchema = z.object({
  id: idSchema,
  memberId: idSchema,
  type: credentialTypeSchema,
  code: z.string().nullable(),
  blockedAt: instantSchema.nullable(),
  blockReason: z.string().nullable(),
  createdAt: instantSchema,
});

export const credentialListSchema = z.object({
  items: z.array(credentialSchema),
});

export const issueCredentialSchema = z.strictObject({
  type: credentialTypeSchema.exclude(['qr']),
  code: staticCodeSchema,
});

export const blockCredentialSchema = z.strictObject({
  reason: z.string().trim().min(LIMITS.blockReasonMin).max(LIMITS.blockReasonMax),
});

export const memberQrSecretSchema = z.object({
  handle: z.string().regex(/^\d{11}$/, { message: 'Expected 11 digits' }),
  secret: z.string().regex(/^[A-Z2-7]+=*$/, { message: 'Expected a base32 string' }),
  digits: z.literal(8),
  period: z.literal(30),
  serverTime: instantSchema,
});

export type IssueCredentialInput = z.infer<typeof issueCredentialSchema>;
export type BlockCredentialInput = z.infer<typeof blockCredentialSchema>;
export type Credential = z.infer<typeof credentialSchema>;
export type CredentialList = z.infer<typeof credentialListSchema>;
export type MemberQrSecret = z.infer<typeof memberQrSecretSchema>;
