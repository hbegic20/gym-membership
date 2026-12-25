import { z } from 'zod';
import { USER_ROLES } from '../domain';
import { idSchema, localeSchema } from './primitives';

export const meSchema = z.object({
  user: z.object({
    id: idSchema,
    name: z.string(),
    email: z.string(),
    role: z.enum(USER_ROLES),
    locale: localeSchema,
  }),
  gym: z.object({
    id: idSchema,
    name: z.string(),
    slug: z.string(),
  }),
});

export type Me = z.infer<typeof meSchema>;

export const updateMeSchema = z.strictObject({
  locale: localeSchema,
});

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
