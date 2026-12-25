import { QR_DIGITS } from './totp';

export const QR_PREFIX = 'Q';
export const QR_HANDLE_LENGTH = 11;
export const STATIC_CODE_PATTERN = /^[0-9A-Z-]{4,32}$/;

export type ScanCode =
  | { kind: 'qr'; handle: string; code: string }
  | { kind: 'static'; code: string }
  | { kind: 'invalid' };

const QR_PATTERN = new RegExp(`^${QR_PREFIX}(\\d{${QR_HANDLE_LENGTH}})(\\d{${QR_DIGITS}})$`);
const QR_LOOKALIKE_PATTERN = new RegExp(`^${QR_PREFIX}\\d+$`);
const WHITESPACE = /\s+/g;

export function buildQrPayload(handle: string, code: string): string {
  return `${QR_PREFIX}${handle}${code}`;
}

export function normalizeScanCode(raw: string): string {
  return raw.trim().replace(WHITESPACE, '').toUpperCase();
}

export function parseScanCode(raw: string): ScanCode {
  const normalized = normalizeScanCode(raw);
  const qr = QR_PATTERN.exec(normalized);
  if (qr) {
    const [, handle = '', code = ''] = qr;
    return { kind: 'qr', handle, code };
  }
  if (QR_LOOKALIKE_PATTERN.test(normalized) || !STATIC_CODE_PATTERN.test(normalized)) {
    return { kind: 'invalid' };
  }
  return { kind: 'static', code: normalized };
}
