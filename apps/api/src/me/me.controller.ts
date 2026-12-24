import { meSchema, type Me } from '@gym/shared';
import { Controller, Get, Inject, Module } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SignedIn } from '../auth/access';
import { AppError } from '../errors/app-error';
import { ApiZodResponse } from '../validation/zod';
import { MeRepository } from './me.repository';

@ApiTags('me')
@Controller('me')
export class MeController {
  constructor(@Inject(MeRepository) private readonly me: MeRepository) {}

  @SignedIn()
  @Get()
  @ApiZodResponse(200, meSchema, 'The signed-in user and their gym')
  async get(): Promise<Me> {
    const me = await this.me.find();
    if (!me) {
      throw new AppError('UNAUTHENTICATED', 401, 'Sign in first.');
    }
    return me;
  }
}

@Module({ controllers: [MeController], providers: [MeRepository] })
export class MeModule {}
