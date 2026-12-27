import {
  entryResultSchema,
  errorResponseSchema,
  scanCheckinSchema,
  type EntryResult,
  type ScanCheckinInput,
} from '@gym/shared';
import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DeviceToken } from '../../auth/access';
import { ApiZodBody, ApiZodResponse, zodPipe } from '../../validation/zod';
import { ScanService } from './scan.service';

@ApiTags('checkins')
@Controller('checkins')
export class CheckinsController {
  constructor(@Inject(ScanService) private readonly scans: ScanService) {}

  @DeviceToken('reception_pc', 'tablet')
  @Post('scan')
  @HttpCode(200)
  @ApiZodBody(scanCheckinSchema)
  @ApiZodResponse(
    200,
    entryResultSchema,
    'Who may enter; an unknown code is denied with no member and nothing stored',
  )
  @ApiZodResponse(409, errorResponseSchema, 'IDEMPOTENCY_KEY_REUSED')
  scan(@Body(zodPipe(scanCheckinSchema)) input: ScanCheckinInput): Promise<EntryResult> {
    return this.scans.scan(input);
  }
}
