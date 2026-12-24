import type { Database } from '@gym/db';
import { createPlanSchema, type CreatePlanInput } from '@gym/shared';
import { Body, Controller, Get, Inject, Module, Post } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { RequestContext } from '../src/context/request-context';
import { DATABASE } from '../src/database/database.module';
import { zodPipe } from '../src/validation/zod';

@Controller('test')
class TestController {
  constructor(
    @Inject(RequestContext) private readonly context: RequestContext,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  @Post('plans')
  createPlan(@Body(zodPipe(createPlanSchema)) plan: CreatePlanInput): CreatePlanInput {
    return plan;
  }

  @Get('context')
  readContext(): { orgId: string } {
    return { orgId: this.context.orgId };
  }

  @Get('bad-uuid')
  async badUuid(): Promise<void> {
    await this.db.execute(sql`select ${'not-a-uuid'}::uuid`);
  }

  @Get('delete-payments')
  async deletePayments(): Promise<void> {
    await this.db.execute(sql`delete from payments`);
  }
}

@Module({ controllers: [TestController] })
export class TestRoutesModule {}
