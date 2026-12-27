import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module';
import { CheckinsController } from './checkins.controller';
import { CheckinsRepository } from './checkins.repository';
import { CheckinService } from './checkins.service';
import { ScanService } from './scan.service';

@Module({
  imports: [MembersModule],
  controllers: [CheckinsController],
  providers: [
    ScanService,
    CheckinsRepository,
    { provide: CheckinService, useValue: new CheckinService() },
  ],
})
export class CheckinsModule {}
