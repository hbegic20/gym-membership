export const QR_STEP_SECONDS = 30;
export const QR_DIGITS = 8;
export const QR_ACCEPTED_STEPS = 1;

export interface TotpVerification {
  valid: boolean;
  step: number | null;
}

export interface VerifyTotpOptions {
  acceptedSteps?: number;
}

interface HmacKeyAlgorithm {
  name: 'HMAC';
  hash: 'SHA-1';
}

interface HmacSubtleCrypto {
  importKey(
    format: 'raw',
    keyData: Uint8Array,
    algorithm: HmacKeyAlgorithm,
    extractable: false,
    usages: ['sign'],
  ): Promise<unknown>;
  sign(algorithm: 'HMAC', key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
}

interface WebCryptoGlobal {
  crypto?: { subtle?: HmacSubtleCrypto };
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_BITS_PER_CHAR = 5;
const BITS_PER_BYTE = 8;
const COUNTER_BYTES = 8;
const MAX_DIGITS = 10;
const TRAILING_PADDING = /=+$/;

export function totpStep(epochMs: number, stepSeconds: number = QR_STEP_SECONDS): number {
  return Math.floor(epochMs / 1000 / stepSeconds);
}

export async function totpAt(
  secret: Uint8Array,
  step: number,
  digits: number = QR_DIGITS,
): Promise<string> {
  return codeFromKey(await importHmacKey(secret), step, digits);
}

export async function verifyTotp(
  secret: Uint8Array,
  code: string,
  epochMs: number,
  { acceptedSteps = QR_ACCEPTED_STEPS }: VerifyTotpOptions = {},
): Promise<TotpVerification> {
  assertAcceptedSteps(acceptedSteps);
  if (!isWellFormedCode(code)) {
    return { valid: false, step: null };
  }
  const key = await importHmacKey(secret);
  const steps = candidateSteps(totpStep(epochMs), acceptedSteps);
  const candidates = await Promise.all(steps.map((step) => codeFromKey(key, step, QR_DIGITS)));
  const matches = candidates.map((candidate) => constantTimeEqual(candidate, code));
  const matchIndex = matches.indexOf(true);
  const step = matchIndex === -1 ? null : (steps[matchIndex] ?? null);
  return { valid: step !== null, step };
}

export function base32Encode(bytes: Uint8Array): string {
  let output = '';
  let buffer = 0;
  let bufferedBits = 0;
  for (const byte of bytes) {
    buffer = ((buffer << BITS_PER_BYTE) | byte) & 0xffff;
    bufferedBits += BITS_PER_BYTE;
    while (bufferedBits >= BASE32_BITS_PER_CHAR) {
      bufferedBits -= BASE32_BITS_PER_CHAR;
      output += base32CharAt((buffer >> bufferedBits) & 0b11111);
    }
  }
  if (bufferedBits > 0) {
    output += base32CharAt((buffer << (BASE32_BITS_PER_CHAR - bufferedBits)) & 0b11111);
  }
  return output;
}

export function base32Decode(text: string): Uint8Array {
  const characters = text.toUpperCase().replace(TRAILING_PADDING, '');
  const bytes: number[] = [];
  let buffer = 0;
  let bufferedBits = 0;
  for (const character of characters) {
    buffer = ((buffer << BASE32_BITS_PER_CHAR) | base32ValueOf(character)) & 0xffff;
    bufferedBits += BASE32_BITS_PER_CHAR;
    if (bufferedBits >= BITS_PER_BYTE) {
      bufferedBits -= BITS_PER_BYTE;
      bytes.push((buffer >> bufferedBits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

async function codeFromKey(key: unknown, step: number, digits: number): Promise<string> {
  assertStep(step);
  assertDigits(digits);
  const mac = new Uint8Array(await subtleCrypto().sign('HMAC', key, counterBytes(step)));
  return String(truncate(mac) % 10 ** digits).padStart(digits, '0');
}

function importHmacKey(secret: Uint8Array): Promise<unknown> {
  return subtleCrypto().importKey('raw', secret, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
}

function subtleCrypto(): HmacSubtleCrypto {
  const subtle = (globalThis as WebCryptoGlobal).crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto is not available in this environment');
  }
  return subtle;
}

function counterBytes(step: number): Uint8Array {
  const counter = new Uint8Array(COUNTER_BYTES);
  new DataView(counter.buffer).setBigUint64(0, BigInt(step));
  return counter;
}

function truncate(mac: Uint8Array): number {
  const offset = byteAt(mac, mac.length - 1) & 0x0f;
  return (
    ((byteAt(mac, offset) & 0x7f) << 24) |
    (byteAt(mac, offset + 1) << 16) |
    (byteAt(mac, offset + 2) << 8) |
    byteAt(mac, offset + 3)
  );
}

function byteAt(bytes: Uint8Array, index: number): number {
  const byte = bytes[index];
  if (byte === undefined) {
    throw new RangeError(`No byte at index ${index}`);
  }
  return byte;
}

function candidateSteps(currentStep: number, acceptedSteps: number): number[] {
  return Array.from(
    { length: acceptedSteps * 2 + 1 },
    (_, index) => currentStep - acceptedSteps + index,
  ).filter((step) => step >= 0);
}

function isWellFormedCode(code: string): boolean {
  return code.length === QR_DIGITS && /^\d+$/.test(code);
}

function constantTimeEqual(expected: string, actual: string): boolean {
  if (expected.length !== actual.length) {
    return false;
  }
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ actual.charCodeAt(index);
  }
  return difference === 0;
}

function base32CharAt(value: number): string {
  return BASE32_ALPHABET.charAt(value);
}

function base32ValueOf(character: string): number {
  const value = BASE32_ALPHABET.indexOf(character);
  if (value === -1) {
    throw new RangeError(`Invalid base32 character: ${character}`);
  }
  return value;
}

function assertStep(step: number): void {
  if (!Number.isSafeInteger(step) || step < 0) {
    throw new RangeError(`A TOTP step is a whole number from 0, got ${step}`);
  }
}

function assertDigits(digits: number): void {
  if (!Number.isInteger(digits) || digits < 1 || digits > MAX_DIGITS) {
    throw new RangeError(`A TOTP code has 1 to ${MAX_DIGITS} digits, got ${digits}`);
  }
}

function assertAcceptedSteps(acceptedSteps: number): void {
  if (!Number.isSafeInteger(acceptedSteps) || acceptedSteps < 0) {
    throw new RangeError(`Accepted steps is a whole number from 0, got ${acceptedSteps}`);
  }
}
