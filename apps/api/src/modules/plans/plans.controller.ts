import {
  createPlanSchema,
  errorResponseSchema,
  idSchema,
  planListQuerySchema,
  planListSchema,
  planSchema,
  updatePlanSchema,
  type CreatePlanInput,
  type Plan,
  type PlanList,
  type PlanListQuery,
  type UpdatePlanInput,
} from '@gym/shared';
import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/access';
import {
  ApiZodBody,
  ApiZodParam,
  ApiZodQuery,
  ApiZodResponse,
  zodPipe,
} from '../../validation/zod';
import { PlansService } from './plans.service';

@ApiTags('plans')
@Controller('plans')
export class PlansController {
  constructor(@Inject(PlansService) private readonly plans: PlansService) {}

  @Roles('owner', 'reception')
  @Get()
  @ApiZodQuery('includeArchived', planListQuerySchema.shape.includeArchived)
  @ApiZodResponse(200, planListSchema, 'The gym plans, active ones unless asked otherwise')
  list(@Query(zodPipe(planListQuerySchema)) query: PlanListQuery): Promise<PlanList> {
    return this.plans.list(query);
  }

  @Roles('owner', 'reception')
  @Get(':id')
  @ApiZodParam('id', idSchema)
  @ApiZodResponse(200, planSchema, 'The plan')
  @ApiZodResponse(404, errorResponseSchema, 'PLAN_NOT_FOUND')
  get(@Param('id', zodPipe(idSchema)) id: string): Promise<Plan> {
    return this.plans.get(id);
  }

  @Roles('owner')
  @Post()
  @ApiZodBody(createPlanSchema)
  @ApiZodResponse(201, planSchema, 'The new plan')
  @ApiZodResponse(409, errorResponseSchema, 'PLAN_NAME_TAKEN')
  create(@Body(zodPipe(createPlanSchema)) input: CreatePlanInput): Promise<Plan> {
    return this.plans.create(input);
  }

  @Roles('owner')
  @Patch(':id')
  @ApiZodParam('id', idSchema)
  @ApiZodBody(updatePlanSchema)
  @ApiZodResponse(200, planSchema, 'The changed plan')
  @ApiZodResponse(409, errorResponseSchema, 'PLAN_NAME_TAKEN or PLAN_ARCHIVED')
  update(
    @Param('id', zodPipe(idSchema)) id: string,
    @Body(zodPipe(updatePlanSchema)) changes: UpdatePlanInput,
  ): Promise<Plan> {
    return this.plans.update(id, changes);
  }

  @Roles('owner')
  @Post(':id/archive')
  @ApiZodParam('id', idSchema)
  @HttpCode(200)
  @ApiZodResponse(200, planSchema, 'The archived plan; archiving twice changes nothing')
  archive(@Param('id', zodPipe(idSchema)) id: string): Promise<Plan> {
    return this.plans.archive(id);
  }

  @Roles('owner')
  @Post(':id/restore')
  @ApiZodParam('id', idSchema)
  @HttpCode(200)
  @ApiZodResponse(200, planSchema, 'The restored plan; restoring twice changes nothing')
  @ApiZodResponse(409, errorResponseSchema, 'PLAN_NAME_TAKEN')
  restore(@Param('id', zodPipe(idSchema)) id: string): Promise<Plan> {
    return this.plans.restore(id);
  }
}
