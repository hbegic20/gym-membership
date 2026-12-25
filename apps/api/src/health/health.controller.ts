import type { Database } from '@gym/db';
import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import { Public } from '../auth/access';
import { DATABASE } from '../database/database.module';
import { AppError } from '../errors/app-error';

const READY_TIMEOUT_MS = 2000;
const READY_CACHE_MS = 3000;

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  private lastCheck: { at: number; reachable: Promise<boolean> } | null = null;

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @SkipThrottle()
  @Get()
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready(): Promise<{ status: 'ok'; database: 'up' }> {
    if (!(await this.databaseReachable())) {
      throw new AppError('SERVICE_UNAVAILABLE', 503, 'The database is not reachable.');
    }
    return { status: 'ok', database: 'up' };
  }

  private databaseReachable(): Promise<boolean> {
    const now = Date.now();
    if (this.lastCheck && now - this.lastCheck.at < READY_CACHE_MS) {
      return this.lastCheck.reachable;
    }
    const reachable = Promise.race([
      this.db.execute(sql`select 1`).then(
        () => true,
        () => false,
      ),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), READY_TIMEOUT_MS).unref()),
    ]);
    this.lastCheck = { at: now, reachable };
    return reachable;
  }
}
