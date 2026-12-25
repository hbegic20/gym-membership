import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from './cursor';

const positionSchema = z.strictObject({ name: z.string(), id: z.uuid() });
const position = { name: 'Alex Adams', id: '019b1a2c-3d4e-7f00-8a00-000000000001' };

describe('page cursors', () => {
  it('reads back the position it wrote', () => {
    expect(decodeCursor(encodeCursor(position), positionSchema)).toEqual(position);
  });

  it('writes only URL-safe characters', () => {
    expect(encodeCursor({ ...position, name: 'Ćiro Šarić ??//++' })).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ['text that is not base64 JSON', 'not a cursor'],
    ['JSON of the wrong shape', encodeCursor({ name: 'Alex Adams' })],
    ['extra fields', encodeCursor({ ...position, orgId: position.id })],
    ['a JSON string', encodeCursor('Alex Adams' as unknown as object)],
  ])('answers VALIDATION_FAILED for %s', (_case, cursor) => {
    expect(() => decodeCursor(cursor, positionSchema)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_FAILED', status: 400 }),
    );
  });
});
