import { meSchema, updateMeSchema, type Me, type UpdateMeInput } from '@gym/shared';
import { Body, Controller, Get, Inject, Patch } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SignedIn } from '../../auth/access';
import { ApiZodBody, ApiZodResponse, zodPipe } from '../../validation/zod';
import { MeService } from './me.service';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(@Inject(MeService) private readonly me: MeService) {}

  @SignedIn()
  @Get()
  @ApiZodResponse(200, meSchema, 'The signed-in user and their gym')
  get(): Promise<Me> {
    return this.me.get();
  }

  @SignedIn()
  @Patch()
  @ApiZodBody(updateMeSchema)
  @ApiZodResponse(
    200,
    meSchema,
    'The signed-in user after the change; the same language changes nothing',
  )
  update(@Body(zodPipe(updateMeSchema)) changes: UpdateMeInput): Promise<Me> {
    return this.me.update(changes);
  }
}
