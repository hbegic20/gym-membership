import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module';
import { CheckinListService } from './checkin-list.service';
import { CheckinsController } from './checkins.controller';
import { CheckinsRepository } from './checkins.repository';
import { CheckinService } from './checkins.service';
import { EntryRecorder } from './entry-recorder';
import { OfflineSnapshotService } from './offline-snapshot.service';
import { OfflineSyncService } from './offline-sync.service';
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
    CheckinListService,
    OfflineSnapshotService,
    OfflineSyncService,
    CheckinsRepository,
    UnknownCodeLimit,
    { provide: CheckinService, useValue: new CheckinService() },
  ],
})
export class CheckinsModule {}
