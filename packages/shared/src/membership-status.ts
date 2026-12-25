import { daysBetween } from './calendar';
import { EXPIRING_WITHIN_DAYS, type MemberStatus } from './domain';

export interface StatusMembership {
  startsOn: string;
  endsOn: string;
  visitsLeft: number | null;
  frozenUntil: string | null;
}

export interface MemberStatusInput {
  today: string;
  graceDays: number;
  latest: StatusMembership | null;
}

export function memberStatusOn({ today, graceDays, latest }: MemberStatusInput): MemberStatus {
  if (!latest) {
    return 'pending';
  }
  if (latest.frozenUntil !== null && latest.frozenUntil >= today) {
    return 'frozen';
  }
  const daysOverdue = daysBetween(latest.endsOn, today);
  if (daysOverdue > graceDays) {
    return 'unpaid';
  }
  if (daysOverdue > 0) {
    return 'expiring';
  }
  if (latest.startsOn <= today && latest.visitsLeft === 0) {
    return 'unpaid';
  }
  return daysBetween(today, latest.endsOn) < EXPIRING_WITHIN_DAYS ? 'expiring' : 'active';
}
