import {
  checkinListQuerySchema,
  checkinListSchema,
  entryResultSchema,
  errorResponseSchema,
  idSchema,
  offlineSnapshotSchema,
  overrideCheckinSchema,
  scanCheckinSchema,
  syncCheckinsResultSchema,
  syncCheckinsSchema,
  type CheckinList,
  type CheckinListQuery,
  type EntryResult,
  type OfflineSnapshot,
  type OverrideCheckinInput,
  type ScanCheckinInput,
  type SyncCheckinsInput,
  type SyncCheckinsResult,
} from '@gym/shared';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DeviceToken, Roles } from '../../auth/access';
import {
  ApiZodBody,
  ApiZodParam,
  ApiZodQuery,
  ApiZodResponse,
  zodPipe,
} from '../../validation/zod';
import { CheckinListService } from './checkin-list.service';
import { OfflineSnapshotService } from './offline-snapshot.service';
import { OfflineSyncService } from './offline-sync.service';
import { OverrideService } from './override.service';
import { ScanService } from './scan.service';

const listQuery = checkinListQuerySchema.shape;

@ApiTags('checkins')
@Controller('checkins')
export class CheckinsController {
  constructor(
    @Inject(ScanService) private readonly scans: ScanService,
    @Inject(OverrideService) private readonly overrides: OverrideService,
    @Inject(CheckinListService) private readonly lists: CheckinListService,
    @Inject(OfflineSnapshotService) private readonly snapshots: OfflineSnapshotService,
    @Inject(OfflineSyncService) private readonly syncs: OfflineSyncService,
  ) {}

  @DeviceToken('reception_pc')
  @Post('sync')
  @HttpCode(200)
  @ApiZodBody(syncCheckinsSchema)
  @ApiZodResponse(
    200,
    syncCheckinsResultSchema,
    'Per scan: what the server decided at the scan time and whether the PC showed otherwise, or an error code',
  )
  @ApiZodResponse(401, errorResponseSchema, 'DEVICE_NOT_PAIRED')
  sync(@Body(zodPipe(syncCheckinsSchema)) input: SyncCheckinsInput): Promise<SyncCheckinsResult> {
    return this.syncs.sync(input);
  }

  @DeviceToken('reception_pc')
  @Get('offline-snapshot')
  @Header('Cache-Control', 'no-store')
  @ApiZodResponse(
    200,
    offlineSnapshotSchema,
    'What a scan would answer now for every member with an active card or QR; codes as hashes',
  )
  @ApiZodResponse(401, errorResponseSchema, 'DEVICE_NOT_PAIRED')
  snapshot(): Promise<OfflineSnapshot> {
    return this.snapshots.snapshot();
  }

  @Roles('owner', 'reception')
  @Get()
  @ApiZodQuery('date', listQuery.date)
  @ApiZodQuery('memberId', listQuery.memberId)
  @ApiZodQuery('result', listQuery.result)
  @ApiZodQuery('cursor', listQuery.cursor)
  @ApiZodQuery('limit', listQuery.limit)
  @ApiZodResponse(200, checkinListSchema, 'Check-ins newest first, with the member name and number')
  @ApiZodResponse(400, errorResponseSchema, 'VALIDATION_FAILED, also for a malformed cursor')
  list(@Query(zodPipe(checkinListQuerySchema)) query: CheckinListQuery): Promise<CheckinList> {
    return this.lists.list(query);
  }

  @DeviceToken('reception_pc', 'tablet')
  @Post('scan')
  @HttpCode(200)
  @ApiZodBody(scanCheckinSchema)
  @ApiZodResponse(
    200,
    entryResultSchema,
    'Who may enter; an unknown code is denied with no member and nothing stored',
  )
  @ApiZodResponse(409, errorResponseSchema, 'IDEMPOTENCY_KEY_REUSED or QR_UNREADABLE')
  @ApiZodResponse(429, errorResponseSchema, 'RATE_LIMITED: too many unknown codes from this device')
  scan(@Body(zodPipe(scanCheckinSchema)) input: ScanCheckinInput): Promise<EntryResult> {
    return this.scans.scan(input);
  }

  @Roles('owner', 'reception')
  @Post(':id/override')
  @HttpCode(200)
  @ApiZodParam('id', idSchema)
  @ApiZodBody(overrideCheckinSchema)
  @ApiZodResponse(
    200,
    entryResultSchema,
    'The override entry, or repeat when the member was let in within 2 minutes; a retry with the same key answers the first result',
  )
  @ApiZodResponse(404, errorResponseSchema, 'CHECKIN_NOT_FOUND')
  @ApiZodResponse(
    409,
    errorResponseSchema,
    'CHECKIN_NOT_OVERRIDABLE (not denied, or not denied today), CHECKIN_ALREADY_OVERRIDDEN or IDEMPOTENCY_KEY_REUSED',
  )
  override(
    @Param('id', zodPipe(idSchema)) id: string,
    @Body(zodPipe(overrideCheckinSchema)) input: OverrideCheckinInput,
  ): Promise<EntryResult> {
    return this.overrides.override(id, input);
  }
}
