import type { CheckinReason, CheckinResult, EntryResult } from '@gym/shared';

export type EntryTone = 'ok' | 'warn' | 'denied' | 'pending' | 'repeat' | 'unknown';

export function toneOf(result: CheckinResult | 'repeat', reason: CheckinReason | null): EntryTone {
  return result === 'denied' && reason === 'member_pending' ? 'pending' : result;
}

export function entryTone({ decision, member }: EntryResult): EntryTone {
  return member === null ? 'unknown' : toneOf(decision.result, decision.reason);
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
