import { z } from 'zod';
import { LIMITS, PLAN_TYPES } from '../domain';
import { idSchema, instantSchema, priceFeningaSchema } from './primitives';

export const planTypeSchema = z.enum(PLAN_TYPES);

const planNameSchema = z.string().trim().min(1).max(LIMITS.planNameLength);

const MAX_LENGTH_BY_TYPE = {
  days: LIMITS.maxPlanDays,
  visits: LIMITS.maxPlanVisits,
} as const satisfies Record<z.infer<typeof planTypeSchema>, number>;

export const createPlanSchema = z
  .strictObject({
    name: planNameSchema,
    priceFeninga: priceFeningaSchema,
    type: planTypeSchema,
    length: z.int().min(1),
    validDays: z.int().min(1).max(LIMITS.maxVisitValidDays).optional(),
  })
  .refine((plan) => plan.length <= MAX_LENGTH_BY_TYPE[plan.type], {
    message: 'Plan is too long for its type',
    path: ['length'],
  })
  .refine((plan) => (plan.type === 'visits') === (plan.validDays !== undefined), {
    message: 'Visit plans need validDays, day plans must not have it',
    path: ['validDays'],
  });

export const updatePlanSchema = z
  .strictObject({
    name: planNameSchema,
    priceFeninga: priceFeningaSchema,
  })
  .partial()
  .refine((input) => Object.keys(input).length > 0, { message: 'Nothing to update' });

export const planSchema = z.object({
  id: idSchema,
  name: z.string(),
  priceFeninga: z.int().min(0),
  type: planTypeSchema,
  length: z.int().min(1),
  validDays: z.int().min(1).nullable(),
  archivedAt: instantSchema.nullable(),
});

export const planListQuerySchema = z.strictObject({
  includeArchived: z.stringbool().default(false),
});

export const planListSchema = z.object({
  items: z.array(planSchema),
});

export type CreatePlanInput = z.infer<typeof createPlanSchema>;
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;
export type Plan = z.infer<typeof planSchema>;
export type PlanListQuery = z.infer<typeof planListQuerySchema>;
export type PlanList = z.infer<typeof planListSchema>;
