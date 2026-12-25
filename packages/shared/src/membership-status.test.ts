import { describe, expect, it } from 'vitest';
import type { MemberStatus } from './domain';
import { memberStatusOn, type StatusMembership } from './membership-status';

const TODAY = '2026-12-24';
const GRACE_DAYS = 3;

function period(overrides: Partial<StatusMembership>): StatusMembership {
  return {
    startsOn: '2026-12-01',
    endsOn: '2026-12-31',
    visitsLeft: null,
    frozenUntil: null,
    ...overrides,
  };
}

describe('memberStatusOn', () => {
  it.each<[string, StatusMembership | null, MemberStatus]>([
    ['nothing paid yet', null, 'pending'],
    ['more than 7 days left', period({ endsOn: '2027-01-01' }), 'active'],
    ['8 days left, today included', period({ endsOn: '2026-12-31' }), 'active'],
    ['7 days left, today included', period({ endsOn: '2026-12-30' }), 'expiring'],
    ['the last paid day', period({ endsOn: TODAY }), 'expiring'],
    ['the first grace day', period({ endsOn: '2026-12-23' }), 'expiring'],
    ['the last grace day', period({ endsOn: '2026-12-21' }), 'expiring'],
    ['the day after the grace days', period({ endsOn: '2026-12-20' }), 'unpaid'],
    ['long unpaid', period({ startsOn: '2026-10-01', endsOn: '2026-10-30' }), 'unpaid'],
    ['visits left', period({ visitsLeft: 4 }), 'active'],
    ['no visits left', period({ visitsLeft: 0 }), 'unpaid'],
    ['no visits left in the grace days', period({ endsOn: '2026-12-23', visitsLeft: 0 }), 'unpaid'],
    [
      'no visits left on a period that starts later',
      period({ startsOn: '2026-12-25', endsOn: '2027-02-22', visitsLeft: 0 }),
      'active',
    ],
    ['frozen until today', period({ frozenUntil: TODAY }), 'frozen'],
    ['frozen until yesterday', period({ frozenUntil: '2026-12-23' }), 'active'],
    [
      'frozen while the period ran out',
      period({ endsOn: '2026-12-10', frozenUntil: '2027-01-05' }),
      'frozen',
    ],
  ])('%s → %s', (_case, latest, status) => {
    expect(memberStatusOn({ today: TODAY, graceDays: GRACE_DAYS, latest })).toBe(status);
  });

  it('treats zero grace days as unpaid the day after the last paid day', () => {
    const latest = period({ endsOn: '2026-12-23' });

    expect(memberStatusOn({ today: TODAY, graceDays: 0, latest })).toBe('unpaid');
  });
});
