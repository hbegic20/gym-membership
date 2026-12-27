import { totpAt, totpStep } from '@gym/shared';
import { describe, expect, it, vi } from 'vitest';
import { checkCode } from './code-check';

const SECRET = new Uint8Array(20).fill(9);
const AT = new Date('2026-12-27T10:00:15.000Z');
const STEP_MS = 30_000;

async function codeAt(offsetSteps: number): Promise<string> {
  return totpAt(SECRET, totpStep(AT.getTime()) + offsetSteps);
}

describe('checkCode', () => {
  it.each([-1, 0, 1])('accepts the QR code of step t%+d', async (offset) => {
    const code = await codeAt(offset);

    await expect(
      checkCode({ blocked: false, readSecret: () => SECRET }, { kind: 'qr', code }, AT),
    ).resolves.toBe('valid');
  });

  it.each([-6, -2, 2])(
    'calls the QR code of step t%+d expired, like a screenshot',
    async (offset) => {
      const code = await codeAt(offset);

      await expect(
        checkCode({ blocked: false, readSecret: () => SECRET }, { kind: 'qr', code }, AT),
      ).resolves.toBe('expired');
    },
  );

  it('calls a wrong QR code expired', async () => {
    await expect(
      checkCode(
        { blocked: false, readSecret: () => SECRET },
        { kind: 'qr', code: '00000000' },
        new Date(AT.getTime() + 10 * STEP_MS),
      ),
    ).resolves.toBe('expired');
  });

  it('says blocked before checking the code, and never reads the secret', async () => {
    const readSecret = vi.fn(() => SECRET);

    await expect(
      checkCode({ blocked: true, readSecret }, { kind: 'qr', code: await codeAt(0) }, AT),
    ).resolves.toBe('blocked');
    expect(readSecret).not.toHaveBeenCalled();
  });

  it.each([
    [false, 'valid'],
    [true, 'blocked'],
  ] as const)('a card or tag blocked %s is %s', async (blocked, expected) => {
    const readSecret = vi.fn(() => SECRET);

    await expect(checkCode({ blocked, readSecret }, { kind: 'static' }, AT)).resolves.toBe(
      expected,
    );
    expect(readSecret).not.toHaveBeenCalled();
  });
});
