import { z } from 'zod';
import { LIMITS, PAYMENT_METHODS } from '../domain';
import {
  calendarDateSchema,
  feningaSchema,
  idempotencyKeySchema,
  idSchema,
  instantSchema,
  pageQuerySchema,
  positiveFeningaSchema,
} from './primitives';

export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export const recordPaymentSchema = z.strictObject({
  memberId: idSchema,
  planId: idSchema,
  amountFeninga: positiveFeningaSchema,
  method: paymentMethodSchema,
  startsOn: calendarDateSchema.optional(),
  idempotencyKey: idempotencyKeySchema,
});

export const stornoPaymentSchema = z.strictObject({
  reason: z.string().trim().min(LIMITS.stornoReasonMin).max(LIMITS.stornoReasonMax),
  idempotencyKey: idempotencyKeySchema,
});

export const paymentListQuerySchema = pageQuerySchema.extend({
  date: calendarDateSchema.optional(),
  memberId: idSchema.optional(),
});

export const paymentSchema = z.object({
  id: idSchema,
  memberId: idSchema,
  membershipId: idSchema.nullable(),
  amountFeninga: feningaSchema,
  method: paymentMethodSchema,
  takenBy: idSchema,
  shiftId: idSchema.nullable(),
  stornoOf: idSchema.nullable(),
  stornoReason: z.string().nullable(),
  createdAt: instantSchema,
});

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type StornoPaymentInput = z.infer<typeof stornoPaymentSchema>;
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;
export type Payment = z.infer<typeof paymentSchema>;
