import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module';
import { CheckinsController } from './checkins.controller';
import { CheckinsRepository } from './checkins.repository';
import { CheckinService } from './checkins.service';
import { EntryRecorder } from './entry-recorder';
import { OverrideService } from './override.service';
import { ScanService } from './scan.service';
import { UnknownCodeLimit } from './unknown-code-limit';

@Module({
  imports: [MembersModule],
  controllers: [CheckinsController],
  providers: [
    ScanService,
    EntryRecorder,
    OverrideService,
    CheckinsRepository,
    UnknownCodeLimit,
    { provide: CheckinService, useValue: new CheckinService() },
  ],
})
export class CheckinsModule {}
