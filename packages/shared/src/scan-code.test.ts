import { describe, expect, it } from 'vitest';
import {
  QR_HANDLE_LENGTH,
  STATIC_CODE_PATTERN,
  buildQrPayload,
  normalizeScanCode,
  parseScanCode,
} from './scan-code';

const handle = '12345678901';
const code = '94287082';
const payload = `Q${handle}${code}`;

describe('buildQrPayload', () => {
  it('joins Q, the handle and the code', () => {
    expect(handle).toHaveLength(QR_HANDLE_LENGTH);
    expect(buildQrPayload(handle, code)).toBe(payload);
  });

  it('builds a payload that parses back', () => {
    expect(parseScanCode(buildQrPayload(handle, code))).toEqual({ kind: 'qr', handle, code });
  });
});

describe('normalizeScanCode', () => {
  it.each([
    ['  ab-12 \r\n', 'AB-12'],
    ['q 1234\t5678', 'Q12345678'],
    ['', ''],
  ])('turns %j into %j', (raw, normalized) => {
    expect(normalizeScanCode(raw)).toBe(normalized);
  });
});

describe('parseScanCode', () => {
  it.each([
    ['a valid QR', payload, { kind: 'qr', handle, code }],
    ['a lowercase q', `q${handle}${code}`, { kind: 'qr', handle, code }],
    ['a QR with spaces and Enter', `  ${payload}\r\n`, { kind: 'qr', handle, code }],
    ['a vendor tag', '0004521837', { kind: 'static', code: '0004521837' }],
    ['a tag with a dash', 'AB-12', { kind: 'static', code: 'AB-12' }],
    ['a lowercase tag with Enter', 'ab-12\n', { kind: 'static', code: 'AB-12' }],
    ['the shortest tag', 'ABCD', { kind: 'static', code: 'ABCD' }],
    ['the longest tag', 'A'.repeat(32), { kind: 'static', code: 'A'.repeat(32) }],
    ['a tag starting with Q and a letter', 'QA123', { kind: 'static', code: 'QA123' }],
    ['a too short tag', 'ABC', { kind: 'invalid' }],
    ['a too long tag', 'A'.repeat(33), { kind: 'invalid' }],
    ['an underscore', 'AB_12', { kind: 'invalid' }],
    ['a Bosnian letter', 'Č12', { kind: 'invalid' }],
    ['an empty string', '', { kind: 'invalid' }],
    ['only whitespace', ' \n', { kind: 'invalid' }],
    ['Q and 18 digits', `Q${'1'.repeat(18)}`, { kind: 'invalid' }],
    ['Q and 20 digits', `Q${'1'.repeat(20)}`, { kind: 'invalid' }],
    ['Q and 4 digits', 'Q1234', { kind: 'invalid' }],
  ])('reads %s', (_label, raw, parsed) => {
    expect(parseScanCode(raw)).toEqual(parsed);
  });
});

describe('STATIC_CODE_PATTERN', () => {
  it.each([
    ['0004521837', true],
    ['AB-12', true],
    ['ab-12', false],
    ['AB_12', false],
  ])('matches %j: %s', (text, matches) => {
    expect(STATIC_CODE_PATTERN.test(text)).toBe(matches);
  });
});
