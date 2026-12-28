import { describe, expect, it } from 'vitest';
import {
  CheckinService,
  memberStatusFrom,
  type EntryEvaluation,
  type EntryFacts,
  type EntryMembershipFacts,
} from './checkins.service';

const TODAY = '2026-12-24';
const AT = new Date('2026-12-24T10:00:00Z');
const GRACE_DAYS = 3;
const PACK_A = '019b1a2c-3d4e-7f00-8a00-0000000000a1';
const PACK_B = '019b1a2c-3d4e-7f00-8a00-0000000000b1';
const PACK_C = '019b1a2c-3d4e-7f00-8a00-0000000000c1';

const service = new CheckinService();

function monthly(overrides: Partial<EntryMembershipFacts> = {}): EntryMembershipFacts {
  return {
    id: PACK_A,
    startsOn: '2026-12-01',
    endsOn: '2027-01-15',
    visitsLeft: null,
    frozenUntil: null,
    cancelledAt: null,
    createdAt: new Date('2026-11-30T09:00:00Z'),
    ...overrides,
  };
}

function pack(visitsLeft: number, overrides: Partial<EntryMembershipFacts> = {}) {
  return monthly({ visitsLeft, ...overrides });
}

function facts(overrides: Partial<EntryFacts> = {}): EntryFacts {
  return {
    at: AT,
    today: TODAY,
    graceDays: GRACE_DAYS,
    code: 'valid',
    nearestAdmittedAt: null,
    memberships: [monthly()],
    override: false,
    ...overrides,
  };
}

const secondsBefore = (seconds: number) => new Date(AT.getTime() - seconds * 1000);
const secondsAfter = (seconds: number) => new Date(AT.getTime() + seconds * 1000);

describe('CheckinService.evaluate: one row per rule of the decision table', () => {
  it.each<[string, Partial<EntryFacts>, Partial<EntryEvaluation>]>([
    [
      '2 · a blocked card',
      { code: 'blocked' },
      { decision: { result: 'denied', reason: 'code_blocked' }, visit: null },
    ],
    [
      '3 · a QR outside the accepted steps',
      { code: 'expired' },
      { decision: { result: 'denied', reason: 'code_expired' }, visit: null },
    ],
    [
      '4 · admitted 60 s ago',
      { nearestAdmittedAt: secondsBefore(60), memberships: [pack(5)] },
      { decision: { result: 'repeat', reason: null }, visit: null, moves: [] },
    ],
    [
      '5 · nothing paid yet',
      { memberships: [] },
      { decision: { result: 'denied', reason: 'member_pending' }, visit: null },
    ],
    [
      '6 · frozen',
      { memberships: [monthly({ frozenUntil: '2027-01-05' })] },
      {
        decision: { result: 'denied', reason: 'membership_frozen', frozenUntil: '2027-01-05' },
        visit: null,
      },
    ],
    [
      '7 · past the end date and the grace days',
      { memberships: [monthly({ endsOn: '2026-12-20' })] },
      {
        decision: {
          result: 'denied',
          reason: 'membership_expired',
          daysOverdue: 4,
          endsOn: '2026-12-20',
        },
        visit: null,
      },
    ],
    [
      '8 · a visits pack with no visit left',
      { memberships: [pack(0)] },
      { decision: { result: 'denied', reason: 'no_visits_left' }, visit: null },
    ],
    [
      '9 · in the grace days',
      { memberships: [monthly({ endsOn: '2026-12-23' })] },
      {
        decision: {
          result: 'warn',
          reason: 'in_grace_period',
          daysOverdue: 1,
          graceDaysLeft: 2,
          endsOn: '2026-12-23',
        },
        visit: null,
      },
    ],
    [
      '10 · fewer than 7 days left',
      { memberships: [monthly({ endsOn: '2026-12-30' })] },
      {
        decision: { result: 'warn', reason: 'expiring_soon', daysLeft: 6, endsOn: '2026-12-30' },
        visit: null,
      },
    ],
    [
      '11 · 2 visits left after this entry',
      { memberships: [pack(3)] },
      {
        decision: { result: 'warn', reason: 'few_visits_left', daysLeft: 22, endsOn: '2027-01-15' },
        visit: { membershipId: PACK_A, visitsLeftAfter: 2 },
      },
    ],
    [
      '12 · everything in order',
      {},
      {
        decision: { result: 'ok', reason: 'active', daysLeft: 22, endsOn: '2027-01-15' },
        visit: null,
        moves: [],
      },
    ],
  ])('%s', (_rule, overrides, expected) => {
    expect(service.evaluate(facts(overrides))).toMatchObject(expected);
  });

  it('never stores a denied entry with a visit or a move', () => {
    const denied = service.evaluate(facts({ memberships: [pack(4, { endsOn: '2026-12-01' })] }));

    expect(denied).toEqual({
      decision: expect.objectContaining({ result: 'denied' }),
      visit: null,
      moves: [],
    });
  });
});

describe('CheckinService.evaluate: the first rule that matches wins', () => {
  it.each<[string, Partial<EntryFacts>, string | null]>([
    [
      'a blocked card on a frozen membership',
      { code: 'blocked', memberships: [monthly({ frozenUntil: '2027-01-05' })] },
      'code_blocked',
    ],
    [
      'a blocked card scanned twice',
      { code: 'blocked', nearestAdmittedAt: secondsBefore(30) },
      'code_blocked',
    ],
    [
      'an old QR scanned twice',
      { code: 'expired', nearestAdmittedAt: secondsBefore(30) },
      'code_expired',
    ],
    [
      'a repeat in the grace days',
      { nearestAdmittedAt: secondsBefore(30), memberships: [monthly({ endsOn: '2026-12-23' })] },
      null,
    ],
    ['a repeat with nothing paid', { nearestAdmittedAt: secondsBefore(30), memberships: [] }, null],
    [
      'frozen with no visits left',
      { memberships: [pack(0, { frozenUntil: '2027-01-05' })] },
      'membership_frozen',
    ],
    [
      'in the grace days with few visits',
      { memberships: [pack(2, { endsOn: '2026-12-22' })] },
      'in_grace_period',
    ],
    [
      'expiring with few visits',
      { memberships: [pack(2, { endsOn: '2026-12-26' })] },
      'expiring_soon',
    ],
  ])('%s', (_case, overrides, reason) => {
    expect(service.evaluate(facts(overrides)).decision.reason).toBe(reason);
  });
});

describe('CheckinService.evaluate: edges', () => {
  it.each<[string, Date, string]>([
    ['119 s after the last entry', secondsBefore(119), 'repeat'],
    ['exactly 120 s after the last entry', secondsBefore(120), 'ok'],
    ['an offline scan 60 s before an entry already synced', secondsAfter(60), 'repeat'],
    ['an offline scan 10 minutes before an entry already synced', secondsAfter(600), 'ok'],
  ])('%s', (_case, nearestAdmittedAt, result) => {
    expect(service.evaluate(facts({ nearestAdmittedAt })).decision.result).toBe(result);
  });

  it.each<[string, string, string, Partial<EntryEvaluation['decision']>]>([
    ['8 days left', '2027-01-01', 'active', { daysLeft: 8 }],
    ['7 days left', '2026-12-31', 'active', { daysLeft: 7 }],
    ['6 days left', '2026-12-30', 'expiring_soon', { daysLeft: 6 }],
    ['the last paid day', TODAY, 'expiring_soon', { daysLeft: 0 }],
    ['the first grace day', '2026-12-23', 'in_grace_period', { graceDaysLeft: 2 }],
    ['the last grace day', '2026-12-21', 'in_grace_period', { graceDaysLeft: 0, daysOverdue: 3 }],
    ['the day after the grace days', '2026-12-20', 'membership_expired', { daysOverdue: 4 }],
  ])('%s', (_case, endsOn, reason, details) => {
    const { decision } = service.evaluate(facts({ memberships: [monthly({ endsOn })] }));

    expect(decision).toMatchObject({ reason, ...details });
  });

  it('turns a member away the day after the last paid day when the gym gives no grace days', () => {
    const evaluation = service.evaluate(
      facts({ graceDays: 0, memberships: [monthly({ endsOn: '2026-12-23' })] }),
    );

    expect(evaluation.decision).toMatchObject({ reason: 'membership_expired', daysOverdue: 1 });
  });

  it('says no visits left, not expired, on the last day of a used-up pack with no grace days', () => {
    const evaluation = service.evaluate(
      facts({ graceDays: 0, memberships: [pack(0, { endsOn: TODAY })] }),
    );

    expect(evaluation.decision.reason).toBe('no_visits_left');
  });

  it.each<[number, string, number]>([
    [12, 'active', 11],
    [4, 'active', 3],
    [3, 'few_visits_left', 2],
    [1, 'few_visits_left', 0],
  ])('uses a visit from a pack with %i left', (visitsLeft, reason, visitsLeftAfter) => {
    const evaluation = service.evaluate(facts({ memberships: [pack(visitsLeft)] }));

    expect(evaluation).toMatchObject({
      decision: { reason },
      visit: { membershipId: PACK_A, visitsLeftAfter },
    });
  });

  it('uses no visit on a days plan', () => {
    expect(service.evaluate(facts()).visit).toBeNull();
  });

  it('uses no visit on a repeat', () => {
    const evaluation = service.evaluate(
      facts({ nearestAdmittedAt: secondsBefore(10), memberships: [pack(5)] }),
    );

    expect(evaluation.visit).toBeNull();
  });
});

describe('CheckinService.evaluate: a used-up pack starts the next paid pack today', () => {
  const usedUp = pack(0, { endsOn: '2026-12-31' });
  const next = pack(12, { id: PACK_B, startsOn: '2027-01-01', endsOn: '2027-01-30' });

  it('admits the member, starts the next pack today and takes the visit from it', () => {
    const evaluation = service.evaluate(facts({ memberships: [usedUp, next] }));

    expect(evaluation).toEqual({
      decision: { result: 'ok', reason: 'active', daysLeft: 29, endsOn: '2027-01-22' },
      visit: { membershipId: PACK_B, visitsLeftAfter: 11 },
      moves: [{ membershipId: PACK_B, startsOn: TODAY, endsOn: '2027-01-22' }],
    });
  });

  it('moves every later pack by the same number of days', () => {
    const third = monthly({ id: PACK_C, startsOn: '2027-01-31', endsOn: '2027-03-01' });

    const { moves } = service.evaluate(facts({ memberships: [usedUp, next, third] }));

    expect(moves).toEqual([
      { membershipId: PACK_B, startsOn: TODAY, endsOn: '2027-01-22' },
      { membershipId: PACK_C, startsOn: '2027-01-23', endsOn: '2027-02-21' },
    ]);
  });

  it('starts a paid pack today when nothing is in effect yet', () => {
    const future = monthly({ id: PACK_B, startsOn: '2026-12-28', endsOn: '2027-01-26' });

    const evaluation = service.evaluate(facts({ memberships: [future] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'ok', reason: 'active' },
      moves: [{ membershipId: PACK_B, startsOn: TODAY, endsOn: '2027-01-22' }],
    });
  });

  it('warns about few visits on the pack it just started when nothing else is paid', () => {
    const smallNext = { ...next, visitsLeft: 3 };

    const evaluation = service.evaluate(facts({ memberships: [usedUp, smallNext] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'warn', reason: 'few_visits_left' },
      visit: { membershipId: PACK_B, visitsLeftAfter: 2 },
    });
  });

  it('turns the member away when nothing else is paid', () => {
    const evaluation = service.evaluate(facts({ memberships: [usedUp] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'denied', reason: 'no_visits_left' },
      moves: [],
    });
  });

  it('keeps the next pack where it is while the current pack still has visits', () => {
    const evaluation = service.evaluate(
      facts({ memberships: [pack(3, { endsOn: '2026-12-31' }), next] }),
    );

    expect(evaluation).toEqual({
      decision: { result: 'ok', reason: 'active', daysLeft: 37, endsOn: '2027-01-30' },
      visit: { membershipId: PACK_A, visitsLeftAfter: 2 },
      moves: [],
    });
  });

  it('moves nothing when the next pack is frozen and the entry is denied', () => {
    const frozenNext = { ...next, frozenUntil: '2027-01-10' };

    const evaluation = service.evaluate(facts({ memberships: [usedUp, frozenNext] }));

    expect(evaluation).toMatchObject({
      decision: { reason: 'membership_frozen' },
      visit: null,
      moves: [],
    });
  });
});

describe('CheckinService.evaluate: staff override', () => {
  it.each<[string, Partial<EntryFacts>, EntryEvaluation['visit']]>([
    [
      'an expired days plan, which has no visit to use',
      { memberships: [monthly({ endsOn: '2026-12-01' })] },
      null,
    ],
    ['nothing paid yet', { memberships: [] }, null],
    ['a used-up pack', { memberships: [pack(0)] }, null],
    [
      'a frozen pack with visits left, which uses one',
      { memberships: [pack(5, { frozenUntil: '2027-01-05' })] },
      { membershipId: PACK_A, visitsLeftAfter: 4 },
    ],
    [
      'a blocked card on a pack with visits left',
      { code: 'blocked', memberships: [pack(5)] },
      { membershipId: PACK_A, visitsLeftAfter: 4 },
    ],
    [
      'a visits pack that ended past the grace days, whose visits are gone',
      { memberships: [pack(5, { endsOn: '2026-12-10' })] },
      null,
    ],
  ])('admits %s', (_case, overrides, visit) => {
    const evaluation = service.evaluate(facts({ ...overrides, override: true }));

    expect(evaluation).toEqual({
      decision: { result: 'ok', reason: 'staff_override' },
      visit,
      moves: [],
    });
  });

  it('takes the visit from the next paid pack, like a normal entry, when the current one is used up', () => {
    const next = pack(12, { id: PACK_B, startsOn: '2027-01-01', endsOn: '2027-01-30' });

    const evaluation = service.evaluate(
      facts({
        override: true,
        code: 'blocked',
        memberships: [pack(0, { endsOn: '2026-12-31' }), next],
      }),
    );

    expect(evaluation).toEqual({
      decision: { result: 'ok', reason: 'staff_override' },
      visit: { membershipId: PACK_B, visitsLeftAfter: 11 },
      moves: [{ membershipId: PACK_B, startsOn: TODAY, endsOn: '2027-01-22' }],
    });
  });

  it('never moves a pack while the member is frozen', () => {
    const frozenUsedUp = pack(0, { endsOn: '2026-12-31', frozenUntil: '2027-01-05' });
    const next = pack(12, { id: PACK_B, startsOn: '2027-01-01', endsOn: '2027-01-30' });

    const evaluation = service.evaluate(
      facts({ override: true, memberships: [frozenUsedUp, next] }),
    );

    expect(evaluation).toEqual({
      decision: { result: 'ok', reason: 'staff_override' },
      visit: null,
      moves: [],
    });
  });

  it('answers repeat inside the 120 s window, so an override never uses a second visit', () => {
    const evaluation = service.evaluate(
      facts({ override: true, nearestAdmittedAt: secondsBefore(30), memberships: [pack(5)] }),
    );

    expect(evaluation).toEqual({
      decision: { result: 'repeat', reason: null },
      visit: null,
      moves: [],
    });
  });
});

describe('CheckinService.evaluate: only the pack in effect today decides', () => {
  const future = pack(12, { id: PACK_B, startsOn: '2027-01-05', endsOn: '2027-02-03' });

  it('turns away a used-up pack in its grace days, which has nothing to use', () => {
    const evaluation = service.evaluate(
      facts({ memberships: [pack(0, { endsOn: '2026-12-23' })] }),
    );

    expect(evaluation).toEqual({
      decision: { result: 'denied', reason: 'no_visits_left', endsOn: '2026-12-23' },
      visit: null,
      moves: [],
    });
  });

  it('starts the paid pack today when the days plan before it ran out with a gap', () => {
    const ended = monthly({ endsOn: '2026-12-10' });

    const evaluation = service.evaluate(facts({ memberships: [ended, future] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'ok', reason: 'active' },
      visit: { membershipId: PACK_B, visitsLeftAfter: 11 },
      moves: [{ membershipId: PACK_B, startsOn: TODAY, endsOn: '2027-01-22' }],
    });
  });

  it('never takes a visit from a pack that ended past its grace days', () => {
    const ended = pack(5, { endsOn: '2026-12-10' });

    const evaluation = service.evaluate(facts({ memberships: [ended, future] }));

    expect(evaluation.visit).toEqual({ membershipId: PACK_B, visitsLeftAfter: 11 });
  });

  it('turns away a frozen current pack even when a later pack is paid', () => {
    const frozen = pack(5, { endsOn: '2026-12-31', frozenUntil: '2027-01-05' });

    const evaluation = service.evaluate(facts({ memberships: [frozen, future] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'denied', reason: 'membership_frozen', frozenUntil: '2027-01-05' },
      visit: null,
      moves: [],
    });
  });

  it('turns away and moves nothing when the pack that would start is frozen', () => {
    const frozenNext = { ...future, frozenUntil: '2027-01-10' };
    const third = monthly({ id: PACK_C, startsOn: '2027-02-04', endsOn: '2027-03-05' });

    const evaluation = service.evaluate(
      facts({ memberships: [pack(0, { endsOn: '2026-12-31' }), frozenNext, third] }),
    );

    expect(evaluation).toMatchObject({
      decision: { reason: 'membership_frozen' },
      visit: null,
      moves: [],
    });
  });

  it('turns away a member whose used-up pack is frozen, even with a later pack paid', () => {
    const frozenUsedUp = pack(0, { endsOn: '2026-12-31', frozenUntil: '2027-01-05' });

    const evaluation = service.evaluate(facts({ memberships: [frozenUsedUp, future] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'denied', reason: 'membership_frozen', frozenUntil: '2027-01-05' },
      visit: null,
      moves: [],
    });
  });

  it('turns away a member whose later pack is frozen while an earlier pack is in effect', () => {
    const current = pack(5, { endsOn: '2027-01-04' });
    const frozenLater = { ...future, frozenUntil: '2027-01-10' };

    const evaluation = service.evaluate(facts({ memberships: [current, frozenLater] }));

    expect(evaluation.decision).toMatchObject({
      result: 'denied',
      reason: 'membership_frozen',
      frozenUntil: '2027-01-10',
    });
  });

  it('admits again once every freeze has ended', () => {
    const thawed = pack(5, { frozenUntil: '2026-12-23' });

    expect(service.evaluate(facts({ memberships: [thawed] })).decision.result).toBe('ok');
  });

  it('starts the next pack when the used-up pack was frozen in the past', () => {
    const thawedUsedUp = pack(0, { endsOn: '2026-12-31', frozenUntil: '2026-12-15' });

    const evaluation = service.evaluate(facts({ memberships: [thawedUsedUp, future] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'ok' },
      moves: [{ membershipId: PACK_B, startsOn: TODAY }],
    });
  });

  it('names the latest freeze when two packs are frozen', () => {
    const current = pack(5, { endsOn: '2027-01-04', frozenUntil: '2027-01-10' });
    const later = { ...future, frozenUntil: '2027-01-06' };

    const evaluation = service.evaluate(facts({ memberships: [current, later] }));

    expect(evaluation.decision.frozenUntil).toBe('2027-01-10');
  });

  it('keeps the paid-until date of the current pack when a later pack ends before it', () => {
    const long = monthly({ endsOn: '2027-01-15' });
    const short = monthly({ id: PACK_B, startsOn: '2026-12-28', endsOn: '2027-01-05' });

    const evaluation = service.evaluate(facts({ memberships: [long, short] }));

    expect(evaluation.decision.endsOn).toBe('2027-01-15');
  });

  it('ignores a pack bought after the scan, so an offline scan replayed later stays denied', () => {
    const scannedAt = new Date('2026-12-20T17:00:00Z');
    const boughtLater = {
      ...future,
      startsOn: '2027-01-01',
      endsOn: '2027-01-30',
      createdAt: new Date('2026-12-22T10:00:00Z'),
    };

    const evaluation = service.evaluate(
      facts({
        at: scannedAt,
        today: '2026-12-20',
        memberships: [pack(0, { endsOn: '2026-12-31' }), boughtLater],
      }),
    );

    expect(evaluation).toMatchObject({
      decision: { result: 'denied', reason: 'no_visits_left' },
      visit: null,
      moves: [],
    });
  });

  it('warns about the grace days when the next pack leaves a gap', () => {
    const inGrace = monthly({ endsOn: '2026-12-22' });
    const afterGap = monthly({ id: PACK_C, startsOn: '2027-01-10', endsOn: '2027-02-08' });

    const evaluation = service.evaluate(facts({ memberships: [inGrace, afterGap] }));

    expect(evaluation.decision).toMatchObject({
      result: 'warn',
      reason: 'in_grace_period',
      endsOn: '2026-12-22',
    });
  });

  it('counts back-to-back packs as one paid period', () => {
    const current = monthly({ endsOn: '2026-12-26' });
    const next = monthly({ id: PACK_B, startsOn: '2026-12-27', endsOn: '2027-01-25' });

    expect(service.evaluate(facts({ memberships: [current, next] })).decision).toMatchObject({
      result: 'ok',
      reason: 'active',
      endsOn: '2027-01-25',
    });
  });

  it('admits on a days plan that is still valid when a visits pack that started later is used up', () => {
    const days = monthly({ startsOn: '2026-12-01', endsOn: '2027-01-15' });
    const usedUpPack = pack(0, { id: PACK_B, startsOn: '2026-12-10', endsOn: '2027-01-08' });

    const evaluation = service.evaluate(facts({ memberships: [days, usedUpPack] }));

    expect(evaluation).toMatchObject({ decision: { result: 'ok' }, visit: null });
  });

  it('ignores cancelled packs', () => {
    const cancelled = pack(10, { cancelledAt: new Date('2026-12-20T09:00:00Z') });

    expect(service.evaluate(facts({ memberships: [cancelled] })).decision.reason).toBe(
      'member_pending',
    );
    expect(service.evaluate(facts({ memberships: [cancelled, future] }))).toMatchObject({
      visit: { membershipId: PACK_B },
      moves: [{ membershipId: PACK_B, startsOn: TODAY }],
    });
  });

  it('treats a negative visit count as used up', () => {
    const evaluation = service.evaluate(facts({ memberships: [pack(-1)] }));

    expect(evaluation).toMatchObject({ decision: { reason: 'no_visits_left' }, visit: null });
  });

  it('gives the same answer whatever order the packs arrive in, and never moves one into the past', () => {
    const usedUp = pack(0, { endsOn: '2026-12-31' });
    const second = pack(12, { id: PACK_B, startsOn: '2027-01-01', endsOn: '2027-01-30' });
    const third = monthly({ id: PACK_C, startsOn: '2027-01-31', endsOn: '2027-03-01' });
    const orders = [
      [usedUp, second, third],
      [third, second, usedUp],
      [second, usedUp, third],
      [usedUp, third, second],
    ];

    const evaluations = orders.map((memberships) => service.evaluate(facts({ memberships })));

    for (const evaluation of evaluations) {
      expect(evaluation).toEqual(evaluations[0]);
      expect(evaluation.moves.every((move) => move.startsOn >= TODAY)).toBe(true);
    }
    expect(evaluations[0]?.moves).toHaveLength(2);
  });

  it('keeps the few-visits warning off when a later pack arrives first in the list', () => {
    const next = pack(12, { id: PACK_B, startsOn: '2027-01-01', endsOn: '2027-01-30' });

    const evaluation = service.evaluate(
      facts({ memberships: [next, pack(3, { endsOn: '2026-12-31' })] }),
    );

    expect(evaluation.decision.reason).toBe('active');
  });

  it('uses the gym day of an offline scan, so the next pack starts the day it was first used', () => {
    const yesterday = '2026-12-23';
    const next = pack(12, { id: PACK_B, startsOn: '2027-01-01', endsOn: '2027-01-30' });

    const evaluation = service.evaluate(
      facts({
        today: yesterday,
        at: new Date('2026-12-23T18:00:00Z'),
        memberships: [pack(0, { endsOn: '2026-12-31' }), next],
      }),
    );

    expect(evaluation.moves).toEqual([
      { membershipId: PACK_B, startsOn: yesterday, endsOn: '2027-01-21' },
    ]);
  });
});

describe('CheckinService.evaluate: two packs in effect at once', () => {
  const boughtToday = pack(12, { id: PACK_B, startsOn: TODAY, endsOn: '2027-02-21' });

  it('takes the visit from the pack that ends first, so leftover visits are used before they lapse', () => {
    const old = pack(2, { endsOn: '2027-01-10' });

    const evaluation = service.evaluate(facts({ memberships: [old, boughtToday] }));

    expect(evaluation).toEqual({
      decision: { result: 'ok', reason: 'active', daysLeft: 59, endsOn: '2027-02-21' },
      visit: { membershipId: PACK_A, visitsLeftAfter: 1 },
      moves: [],
    });
  });

  it('gives the same answer whatever order the two packs arrive in', () => {
    const old = pack(2, { endsOn: '2027-01-10' });

    expect(service.evaluate(facts({ memberships: [boughtToday, old] }))).toEqual(
      service.evaluate(facts({ memberships: [old, boughtToday] })),
    );
  });

  it('keeps the old visits for later when the new days plan ends first', () => {
    const old = pack(2, { endsOn: '2027-02-25' });
    const monthToday = monthly({ id: PACK_B, startsOn: TODAY, endsOn: '2027-01-22' });

    const evaluation = service.evaluate(facts({ memberships: [old, monthToday] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'ok', reason: 'active', endsOn: '2027-02-25' },
      visit: null,
    });
  });

  it('uses the old pack in its grace days without a grace warning when a new pack is paid', () => {
    const inGrace = pack(2, { endsOn: '2026-12-22' });

    const evaluation = service.evaluate(facts({ memberships: [inGrace, boughtToday] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'ok', reason: 'active', endsOn: '2027-02-21' },
      visit: { membershipId: PACK_A, visitsLeftAfter: 1 },
    });
  });

  it('moves on to the new pack once the old one is used up', () => {
    const usedUp = pack(0, { endsOn: '2027-01-10' });

    const evaluation = service.evaluate(facts({ memberships: [usedUp, boughtToday] }));

    expect(evaluation).toMatchObject({
      decision: { result: 'ok', reason: 'active' },
      visit: { membershipId: PACK_B, visitsLeftAfter: 11 },
      moves: [],
    });
  });
});

describe('memberStatusFrom: the status follows the packs the door uses', () => {
  const statusOf = (memberships: EntryMembershipFacts[], today = TODAY) =>
    memberStatusFrom({ at: AT, today, graceDays: GRACE_DAYS, memberships });

  it.each<[string, EntryMembershipFacts[], string]>([
    ['nothing paid', [], 'pending'],
    ['a running monthly', [monthly()], 'active'],
    ['a used-up pack with nothing after it', [pack(0)], 'unpaid'],
    [
      'a pack ending in 3 days with the renewal already paid',
      [
        monthly({ endsOn: '2026-12-27' }),
        monthly({ id: PACK_B, startsOn: '2026-12-28', endsOn: '2027-01-26' }),
      ],
      'active',
    ],
    [
      'a used-up pack with the next one paid, which the next scan starts',
      [pack(0), pack(12, { id: PACK_B, startsOn: '2027-01-16', endsOn: '2027-03-16' })],
      'active',
    ],
    [
      'a newer pack that ran out while the old one still has visits',
      [pack(2, { endsOn: '2027-02-02' }), pack(0, { id: PACK_B, startsOn: TODAY })],
      'active',
    ],
    ['a freeze on any pack', [monthly(), monthly({ id: PACK_B, frozenUntil: TODAY })], 'frozen'],
  ])('%s', (_case, memberships, status) => {
    expect(statusOf(memberships)).toBe(status);
  });

  it('stays active on the old pack after a newer, shorter one has ended', () => {
    const old = pack(1, { startsOn: '2026-11-20', endsOn: '2027-01-30' });
    const newer = monthly({ id: PACK_B, startsOn: '2026-11-25', endsOn: '2026-12-20' });

    expect(statusOf([old, newer])).toBe('active');
  });
});

describe('CheckinService.evaluate is pure', () => {
  it('gives the same answer for the same facts and leaves them untouched', () => {
    const memberships = Object.freeze([
      Object.freeze(pack(0, { endsOn: '2026-12-31' })),
      Object.freeze(pack(12, { id: PACK_B, startsOn: '2027-01-01', endsOn: '2027-01-30' })),
    ]) as EntryMembershipFacts[];
    const input = Object.freeze(facts({ memberships }));

    const first = service.evaluate(input);
    const second = service.evaluate(input);

    expect(second).toEqual(first);
    expect(memberships[1]?.startsOn).toBe('2027-01-01');
  });
});
