import { idSchema, type CheckinList, type CheckinListQuery } from '@gym/shared';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { decodeCursor, encodeCursor } from '../../validation/cursor';
import { CheckinsRepository } from './checkins.repository';

const checkinCursorSchema = z.strictObject({ afterId: idSchema });

@Injectable()
export class CheckinListService {
  constructor(@Inject(CheckinsRepository) private readonly checkins: CheckinsRepository) {}

  async list({ cursor, ...filters }: CheckinListQuery): Promise<CheckinList> {
    const afterId = cursor ? decodeCursor(cursor, checkinCursorSchema).afterId : undefined;
    const page = await this.checkins.list({ ...filters, afterId });
    return {
      items: page.items,
      nextCursor: page.nextAfterId ? encodeCursor({ afterId: page.nextAfterId }) : null,
    };
  }
}
