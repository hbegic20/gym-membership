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
import { memberSchema } from './member';

export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export const recordPaymentSchema = z.strictObject({
  memberId: idSchema,
  planId: idSchema,
  amountFeninga: positiveFeningaSchema,
  method: paymentMethodSchema,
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

export const paymentListItemSchema = paymentSchema.extend({
  planName: z.string().nullable(),
});

export const paymentListSchema = z.object({
  items: z.array(paymentListItemSchema),
  nextCursor: z.string().nullable(),
});

export const membershipSchema = z.object({
  id: idSchema,
  memberId: idSchema,
  planId: idSchema,
  startsOn: calendarDateSchema,
  endsOn: calendarDateSchema,
  visitsLeft: z.int().min(0).nullable(),
  frozenUntil: calendarDateSchema.nullable(),
  cancelledAt: instantSchema.nullable(),
});

export const recordedPaymentSchema = z.object({
  payment: paymentSchema,
  membership: membershipSchema,
  member: memberSchema,
});

export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type StornoPaymentInput = z.infer<typeof stornoPaymentSchema>;
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;
export type Payment = z.infer<typeof paymentSchema>;
export type PaymentListItem = z.infer<typeof paymentListItemSchema>;
export type PaymentList = z.infer<typeof paymentListSchema>;
export type Membership = z.infer<typeof membershipSchema>;
export type RecordedPayment = z.infer<typeof recordedPaymentSchema>;
