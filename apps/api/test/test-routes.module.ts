import type { Database } from '@gym/db';
import { createPlanSchema, type CreatePlanInput } from '@gym/shared';
import { Body, Controller, Get, Inject, Module, Post } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AnyStaff, DeviceToken, MemberOnly, Public, Roles, SignedIn } from '../src/auth/access';
import { RequestContext } from '../src/context/request-context';
import { DATABASE } from '../src/database/database.module';
import { zodPipe } from '../src/validation/zod';

@Public()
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

@Controller('test/access')
class AccessTestController {
  constructor(@Inject(RequestContext) private readonly context: RequestContext) {}

  @SignedIn()
  @Get('signed-in')
  signedIn(): { orgId: string; role: string | undefined } {
    return { orgId: this.context.orgId, role: this.context.role };
  }

  @Roles('owner')
  @Get('owner')
  owner(): { ok: true } {
    return { ok: true };
  }

  @AnyStaff()
  @Get('staff')
  staff(): { ok: true } {
    return { ok: true };
  }

  @MemberOnly()
  @Get('member')
  member(): { ok: true } {
    return { ok: true };
  }

  @DeviceToken()
  @Get('device')
  device(): { orgId: string; deviceId: string | undefined; userId: string | undefined } {
    return {
      orgId: this.context.orgId,
      deviceId: this.context.deviceId,
      userId: this.context.userId,
    };
  }

  @DeviceToken('entrance_screen')
  @Get('screen')
  screen(): { ok: true } {
    return { ok: true };
  }

  @Get('undeclared')
  undeclared(): { ok: true } {
    return { ok: true };
  }

  @Roles('owner', 'reception')
  @Post('change')
  change(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [TestController, AccessTestController] })
export class TestRoutesModule {}
