import type { EntryResult } from '@gym/shared';

export type EntryTone = 'ok' | 'warn' | 'denied' | 'pending' | 'repeat' | 'unknown';

export const RESULT_WORD: Record<EntryTone, 'ok' | 'warn' | 'denied' | 'repeat' | 'unknown'> = {
  ok: 'ok',
  warn: 'warn',
  denied: 'denied',
  pending: 'denied',
  repeat: 'repeat',
  unknown: 'unknown',
};

export function entryTone({ decision, member }: EntryResult): EntryTone {
  if (member === null) {
    return 'unknown';
  }
  if (decision.result === 'denied' && decision.reason === 'member_pending') {
    return 'pending';
  }
  return decision.result;
}

export function mayLetIn({ decision, checkin, member }: EntryResult): boolean {
  return decision.result === 'denied' && checkin !== null && member !== null;
}

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : '';
  return `${first}${last}`.toLocaleUpperCase();
}
