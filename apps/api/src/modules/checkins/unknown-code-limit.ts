import { Injectable } from '@nestjs/common';
import { SlidingWindowLimit } from '../../auth/email-throttle';

const UNKNOWN_CODES_PER_DEVICE = 20;
const UNKNOWN_CODE_WINDOW_MS = 10 * 60 * 1000;

@Injectable()
export class UnknownCodeLimit {
  private readonly limit = new SlidingWindowLimit(UNKNOWN_CODES_PER_DEVICE, UNKNOWN_CODE_WINDOW_MS);

  mayScan(deviceId: string): boolean {
    return this.limit.canTake(deviceId);
  }

  recordUnknown(deviceId: string): void {
    this.limit.take(deviceId);
  }
}
