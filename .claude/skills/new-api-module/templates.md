# Module templates

Replace `Plan` / `plan` / `plans` with the new module's names. Keep the structure; adapt fields and rules. Write the real code without comments.

## packages/db/src/schema/plans.ts
```ts
import { pgTable, uuid, text, integer, timestamp, index } from 'drizzle-orm/pg-core';
import { orgs } from './orgs';

export const plans = pgTable('plans', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  name: text('name').notNull(),
  priceFeninga: integer('price_feninga').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
}, (t) => [index('plans_org_idx').on(t.orgId)]);
```

## packages/shared/src/plans.ts
```ts
import { z } from 'zod';

export const createPlanSchema = z.object({
  name: z.string().trim().min(2).max(60),
  priceFeninga: z.number().int().min(0).max(1_000_000),
});
export const updatePlanSchema = createPlanSchema.partial();
export const planSchema = createPlanSchema.extend({ id: z.string().uuid(), archivedAt: z.string().datetime().nullable() });

export type CreatePlan = z.infer<typeof createPlanSchema>;
export type UpdatePlan = z.infer<typeof updatePlanSchema>;
export type Plan = z.infer<typeof planSchema>;
```

## apps/api/src/modules/plans/plans.repository.ts
```ts
import { Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { plans } from '@gym/db';
import { Db, InjectDb } from '../../db/db.provider';
import { RequestContext } from '../../context/request-context';
import type { CreatePlan, UpdatePlan } from '@gym/shared';

@Injectable()
export class PlansRepository {
  constructor(@InjectDb() private readonly db: Db, private readonly ctx: RequestContext) {}

  list() {
    return this.db.select().from(plans)
      .where(and(eq(plans.orgId, this.ctx.orgId), isNull(plans.archivedAt)));
  }

  findById(id: string) {
    return this.db.query.plans.findFirst({ where: and(eq(plans.id, id), eq(plans.orgId, this.ctx.orgId)) });
  }

  create(input: CreatePlan) {
    return this.db.insert(plans).values({ ...input, orgId: this.ctx.orgId }).returning();
  }

  update(id: string, input: UpdatePlan) {
    return this.db.update(plans).set({ ...input, updatedAt: new Date() })
      .where(and(eq(plans.id, id), eq(plans.orgId, this.ctx.orgId))).returning();
  }
}
```

## apps/api/src/modules/plans/plans.service.ts
```ts
import { Injectable } from '@nestjs/common';
import { PlansRepository } from './plans.repository';
import { AppError } from '../../errors/app-error';
import type { CreatePlan, UpdatePlan } from '@gym/shared';

@Injectable()
export class PlansService {
  constructor(private readonly repo: PlansRepository) {}

  list() { return this.repo.list(); }

  async get(id: string) {
    const plan = await this.repo.findById(id);
    if (!plan) throw new AppError('PLAN_NOT_FOUND', 404);
    return plan;
  }

  async create(input: CreatePlan) {
    const [plan] = await this.repo.create(input);
    return plan;
  }

  async update(id: string, input: UpdatePlan) {
    await this.get(id);
    const [plan] = await this.repo.update(id, input);
    return plan;
  }
}
```

## apps/api/src/modules/plans/plans.controller.ts
```ts
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { createPlanSchema, updatePlanSchema, type CreatePlan, type UpdatePlan } from '@gym/shared';
import { Roles } from '../../auth/roles.decorator';
import { ZodValidationPipe } from '../../validation/zod-validation.pipe';
import { PlansService } from './plans.service';

@Controller('plans')
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  @Get()
  @Roles('owner', 'reception')
  list() { return this.plans.list(); }

  @Post()
  @Roles('owner')
  create(@Body(new ZodValidationPipe(createPlanSchema)) body: CreatePlan) { return this.plans.create(body); }

  @Patch(':id')
  @Roles('owner')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(updatePlanSchema)) body: UpdatePlan) {
    return this.plans.update(id, body);
  }
}
```

## apps/api/src/modules/plans/plans.module.ts
```ts
import { Module } from '@nestjs/common';
import { PlansController } from './plans.controller';
import { PlansService } from './plans.service';
import { PlansRepository } from './plans.repository';

@Module({ controllers: [PlansController], providers: [PlansService, PlansRepository], exports: [PlansService] })
export class PlansModule {}
```

## apps/api/src/modules/plans/plans.int.spec.ts (shape)
```ts
describe('plans (integration)', () => {
  it('lets the owner create and list plans', async () => {});
  it('returns 403 when reception creates a plan', async () => {});
  it('never returns plans of another gym', async () => {});
  it('returns 400 for a price that is not an integer', async () => {});
});
```
