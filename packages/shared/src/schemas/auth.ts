import { z } from 'zod';
import { emailSchema } from './primitives';

export const SIGN_IN_CODE_LENGTH = 6;

export const signInCodeSchema = z
  .string()
  .trim()
  .regex(new RegExp(`^\\d{${SIGN_IN_CODE_LENGTH}}$`), {
    message: `Expected ${SIGN_IN_CODE_LENGTH} digits`,
  });

export const requestSignInCodeSchema = z.strictObject({ email: emailSchema });

export const signInWithCodeSchema = z.strictObject({
  email: emailSchema,
  code: signInCodeSchema,
});

export type RequestSignInCodeInput = z.infer<typeof requestSignInCodeSchema>;
export type SignInWithCodeInput = z.infer<typeof signInWithCodeSchema>;
