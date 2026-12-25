import type { z } from 'zod';
import { AppError } from '../errors/app-error';

export function encodeCursor(position: object): string {
  return Buffer.from(JSON.stringify(position)).toString('base64url');
}

export function decodeCursor<Schema extends z.ZodType>(
  cursor: string,
  schema: Schema,
): z.output<Schema> {
  const result = schema.safeParse(readJson(cursor));
  if (!result.success) {
    throw new AppError('VALIDATION_FAILED', 400, 'The page cursor is not valid.', {
      issues: [{ path: ['cursor'], code: 'invalid_cursor', message: 'Unknown page cursor' }],
    });
  }
  return result.data;
}

function readJson(cursor: string): unknown {
  try {
    return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
}
