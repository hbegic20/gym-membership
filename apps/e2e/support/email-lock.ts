import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LOCK_TIMEOUT_MS = 60_000;

function lockPath(email: string): string {
  return join(tmpdir(), `gym-e2e-sign-in-${email.replace(/[^a-z0-9]/gi, '_')}`);
}

export async function oneSignInAtATime<T>(email: string, work: () => Promise<T>): Promise<T> {
  const path = lockPath(email);
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  for (;;) {
    try {
      mkdirSync(path);
      break;
    } catch {
      if (Date.now() > deadline) {
        throw new Error(`Another test kept the sign-in lock for ${email} too long.`);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  try {
    return await work();
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
}
