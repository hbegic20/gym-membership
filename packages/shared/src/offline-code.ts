export type OfflineCode = { kind: 'static'; code: string } | { kind: 'qr'; handle: string };

interface DigestCrypto {
  subtle?: { digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer> };
}

interface Utf8Encoder {
  encode(input: string): Uint8Array;
}

function utf8(text: string): Uint8Array {
  const Encoder = (globalThis as { TextEncoder?: new () => Utf8Encoder }).TextEncoder;
  if (!Encoder) {
    throw new Error('TextEncoder is not available in this environment');
  }
  return new Encoder().encode(text);
}

function subtleDigest(data: Uint8Array): Promise<ArrayBuffer> {
  const subtle = (globalThis as { crypto?: DigestCrypto }).crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto is not available in this environment');
  }
  return subtle.digest('SHA-256', data);
}

export async function offlineCodeHash(gymId: string, code: OfflineCode): Promise<string> {
  const value = code.kind === 'static' ? `static:${code.code}` : `qr:${code.handle}`;
  const digest = await subtleDigest(utf8(`${gymId}:${value}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
