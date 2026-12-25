import {
  createMemberSchema,
  errorResponseSchema,
  idSchema,
  memberListQuerySchema,
  memberListSchema,
  memberSchema,
  updateMemberSchema,
  type CreateMemberInput,
  type Member,
  type MemberList,
  type MemberListQuery,
  type UpdateMemberInput,
} from '@gym/shared';
import { Body, Controller, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '../../auth/access';
import {
  ApiZodBody,
  ApiZodParam,
  ApiZodQuery,
  ApiZodResponse,
  zodPipe,
} from '../../validation/zod';
import { MembersService } from './members.service';

const listQuery = memberListQuerySchema.shape;

@ApiTags('members')
@Controller('members')
export class MembersController {
  constructor(@Inject(MembersService) private readonly members: MembersService) {}

  @Roles('owner', 'reception')
  @Get()
  @ApiZodQuery('q', listQuery.q)
  @ApiZodQuery('status', listQuery.status)
  @ApiZodQuery('cursor', listQuery.cursor)
  @ApiZodQuery('limit', listQuery.limit)
  @ApiZodResponse(200, memberListSchema, 'Members sorted by name, one page at a time')
  @ApiZodResponse(400, errorResponseSchema, 'VALIDATION_FAILED, also for a malformed cursor')
  list(@Query(zodPipe(memberListQuerySchema)) query: MemberListQuery): Promise<MemberList> {
    return this.members.list(query);
  }

  @Roles('owner', 'reception')
  @Get(':id')
  @ApiZodParam('id', idSchema)
  @ApiZodResponse(200, memberSchema, 'The member')
  @ApiZodResponse(404, errorResponseSchema, 'MEMBER_NOT_FOUND')
  get(@Param('id', zodPipe(idSchema)) id: string): Promise<Member> {
    return this.members.get(id);
  }

  @Roles('owner', 'reception')
  @Post()
  @ApiZodBody(createMemberSchema)
  @ApiZodResponse(201, memberSchema, 'The new member, pending until the first payment')
  create(@Body(zodPipe(createMemberSchema)) input: CreateMemberInput): Promise<Member> {
    return this.members.create(input);
  }

  @Roles('owner', 'reception')
  @Patch(':id')
  @ApiZodParam('id', idSchema)
  @ApiZodBody(updateMemberSchema)
  @ApiZodResponse(200, memberSchema, 'The changed member')
  @ApiZodResponse(404, errorResponseSchema, 'MEMBER_NOT_FOUND')
  update(
    @Param('id', zodPipe(idSchema)) id: string,
    @Body(zodPipe(updateMemberSchema)) changes: UpdateMemberInput,
  ): Promise<Member> {
    return this.members.update(id, changes);
  }
}
