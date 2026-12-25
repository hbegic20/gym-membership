import { z } from 'zod';
import { MEMBER_STATUSES } from '../domain';
import {
  calendarDateSchema,
  emailSchema,
  idSchema,
  instantSchema,
  pageQuerySchema,
  personNameSchema,
  phoneSchema,
  searchTextSchema,
} from './primitives';

export const memberStatusSchema = z.enum(MEMBER_STATUSES);

export const createMemberSchema = z.strictObject({
  name: personNameSchema,
  phone: phoneSchema.optional(),
});

export const updateMemberSchema = z
  .strictObject({
    name: personNameSchema,
    phone: phoneSchema.nullable(),
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, { message: 'Nothing to update' });

export const registerMemberSchema = z.strictObject({
  name: personNameSchema,
  email: emailSchema,
  phone: phoneSchema.optional(),
  rulesVersion: z.int().min(1),
  acceptsRules: z.literal(true),
});

export const memberListQuerySchema = pageQuerySchema.extend({
  status: memberStatusSchema.optional(),
  q: searchTextSchema.optional(),
});

export const memberSchema = z.object({
  id: idSchema,
  memberNumber: z.int().min(1),
  name: z.string(),
  phone: z.string().nullable(),
  photoUrl: z.string().nullable(),
  status: memberStatusSchema,
  paidUntil: calendarDateSchema.nullable(),
  hasLogin: z.boolean(),
  createdAt: instantSchema,
});

export const memberListSchema = z.object({
  items: z.array(memberSchema),
  nextCursor: z.string().nullable(),
});

export type CreateMemberInput = z.infer<typeof createMemberSchema>;
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
export type RegisterMemberInput = z.infer<typeof registerMemberSchema>;
export type MemberListQuery = z.infer<typeof memberListQuerySchema>;
export type Member = z.infer<typeof memberSchema>;
export type MemberList = z.infer<typeof memberListSchema>;
