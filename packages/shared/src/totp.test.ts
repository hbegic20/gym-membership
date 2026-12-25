import { describe, expect, it } from 'vitest';
import {
  QR_ACCEPTED_STEPS,
  QR_DIGITS,
  QR_STEP_SECONDS,
  base32Decode,
  base32Encode,
  totpAt,
  totpStep,
  verifyTotp,
} from './totp';

const bytesOf = (text: string): Uint8Array =>
  Uint8Array.from(text, (character) => character.charCodeAt(0));
const rfcSecret = bytesOf('12345678901234567890');

describe('QR settings', () => {
  it('uses 8 digits, 30 second steps and one step of drift', () => {
    expect([QR_DIGITS, QR_STEP_SECONDS, QR_ACCEPTED_STEPS]).toEqual([8, 30, 1]);
  });
});

describe('totpStep', () => {
  it.each([
    [0, 0],
    [29_999, 0],
    [30_000, 1],
    [59_999, 1],
    [60_000, 2],
    [1_111_111_109_000, 37_037_036],
  ])('at %i ms is step %i', (epochMs, step) => {
    expect(totpStep(epochMs)).toBe(step);
  });

  it('takes another step length', () => {
    expect(totpStep(119_999, 60)).toBe(1);
  });
});

describe('totpAt', () => {
  it.each([
    [59, '94287082'],
    [1_111_111_109, '07081804'],
    [1_111_111_111, '14050471'],
    [1_234_567_890, '89005924'],
    [2_000_000_000, '69279037'],
    [20_000_000_000, '65353130'],
  ])('matches the RFC 6238 SHA-1 vector at T=%i', async (seconds, code) => {
    expect(await totpAt(rfcSecret, totpStep(seconds * 1000))).toBe(code);
  });

  it('changes the code exactly at the step boundary', async () => {
    const before = await totpAt(rfcSecret, totpStep(29_999));
    const after = await totpAt(rfcSecret, totpStep(30_000));
    expect(before).toBe(await totpAt(rfcSecret, 0));
    expect(after).toBe(await totpAt(rfcSecret, 1));
    expect(before).not.toBe(after);
  });

  it('zero-pads to the requested length', async () => {
    expect(await totpAt(rfcSecret, totpStep(1_111_111_109_000), 6)).toBe('081804');
  });
});

describe('verifyTotp', () => {
  const now = 1_111_111_111_000;
  const current = totpStep(now);

  it.each([-1, 0, 1])('accepts the code %i steps away', async (offset) => {
    const code = await totpAt(rfcSecret, current + offset);
    expect(await verifyTotp(rfcSecret, code, now)).toEqual({
      valid: true,
      step: current + offset,
    });
  });

  it.each([-2, 2])('refuses the code %i steps away', async (offset) => {
    const code = await totpAt(rfcSecret, current + offset);
    expect(await verifyTotp(rfcSecret, code, now)).toEqual({ valid: false, step: null });
  });

  it('accepts a wider window when asked', async () => {
    const code = await totpAt(rfcSecret, current - 2);
    expect(await verifyTotp(rfcSecret, code, now, { acceptedSteps: 2 })).toEqual({
      valid: true,
      step: current - 2,
    });
  });

  it.each(['1405047', '140504710', '1405047a', '', '1405 471'])(
    'refuses the malformed code "%s"',
    async (code) => {
      expect(await verifyTotp(rfcSecret, code, now)).toEqual({ valid: false, step: null });
    },
  );

  it('refuses the right code for another secret', async () => {
    const code = await totpAt(rfcSecret, current);
    expect(await verifyTotp(bytesOf('another-secret-bytes'), code, now)).toEqual({
      valid: false,
      step: null,
    });
  });
});

describe('base32Encode', () => {
  it.each([
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ])('encodes "%s" as "%s"', (text, encoded) => {
    expect(base32Encode(bytesOf(text))).toBe(encoded);
  });
});

describe('base32Decode', () => {
  it.each([
    ['', ''],
    ['MY', 'f'],
    ['MY======', 'f'],
    ['mzxq', 'fo'],
    ['MZXQ====', 'fo'],
    ['MZXW6', 'foo'],
    ['mzxw6yq', 'foob'],
    ['MZXW6YTB', 'fooba'],
    ['MZXW6YTBOI======', 'foobar'],
  ])('decodes "%s" as "%s"', (encoded, text) => {
    expect(base32Decode(encoded)).toEqual(bytesOf(text));
  });

  it('round-trips random bytes', () => {
    for (let length = 0; length < 64; length += 1) {
      const bytes = Uint8Array.from({ length }, () => Math.floor(Math.random() * 256));
      expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    }
  });

  it.each(['MZ1Q', 'MZ8Q', 'MZ XQ', 'MZ-Q', 'ČZXQ', 'MY=A'])('refuses "%s"', (text) => {
    expect(() => base32Decode(text)).toThrow(RangeError);
  });
});
