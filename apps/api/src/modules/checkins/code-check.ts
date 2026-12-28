import { verifyTotp } from '@gym/shared';
import type { CodeCheck } from './checkins.service';

export interface ScannedCredential {
  blocked: boolean;
  readSecret: () => Uint8Array;
}

export type ScannedCode = { kind: 'qr'; code: string } | { kind: 'static' };

export async function checkCode(
  credential: ScannedCredential,
  scanned: ScannedCode,
  at: Date,
): Promise<CodeCheck> {
  if (credential.blocked) {
    return 'blocked';
  }
  if (scanned.kind === 'static') {
    return 'valid';
  }
  const { valid } = await verifyTotp(credential.readSecret(), scanned.code, at.getTime());
  return valid ? 'valid' : 'expired';
}
