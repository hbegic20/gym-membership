import {
  addDays,
  daysBetween,
  EXPIRING_WITHIN_DAYS,
  FEW_VISITS_LEFT,
  memberStatusOn,
  REPEAT_WINDOW_SECONDS,
  type CheckinReason,
  type EntryDecision,
  type MemberStatus,
  type StatusMembership,
} from '@gym/shared';

export type CodeCheck = 'none' | 'valid' | 'blocked' | 'expired';

export interface EntryMembershipFacts extends StatusMembership {
  id: string;
  cancelledAt: Date | null;
  createdAt: Date;
}

export interface EntryFacts {
  at: Date;
  today: string;
  graceDays: number;
  code: CodeCheck;
  nearestAdmittedAt: Date | null;
  memberships: readonly EntryMembershipFacts[];
  override: boolean;
}

export type PackFacts = Pick<EntryFacts, 'at' | 'today' | 'graceDays' | 'memberships'>;

export interface VisitUse {
  membershipId: string;
  visitsLeftAfter: number;
}

export interface MembershipMove {
  membershipId: string;
  startsOn: string;
  endsOn: string;
}

export interface EntryEvaluation {
  decision: EntryDecision;
  visit: VisitUse | null;
  moves: MembershipMove[];
}

interface MembershipsToday {
  deciding: EntryMembershipFacts | null;
  frozenUntil: string | null;
  paidUntil: string | null;
  laterPackPaid: boolean;
  moves: MembershipMove[];
}

const CODE_DENIALS: Record<CodeCheck, CheckinReason | null> = {
  none: null,
  valid: null,
  blocked: 'code_blocked',
  expired: 'code_expired',
};

const REPEAT_WINDOW_MS = REPEAT_WINDOW_SECONDS * 1000;

export class CheckinService {
  evaluate(facts: EntryFacts): EntryEvaluation {
    const codeDenial = facts.override ? null : CODE_DENIALS[facts.code];
    if (codeDenial) {
      return turnedAway({ result: 'denied', reason: codeDenial });
    }
    if (isRepeat(facts)) {
      return turnedAway({ result: 'repeat', reason: null });
    }

    const memberships = membershipsOn(facts);
    if (facts.override) {
      return {
        decision: { result: 'ok', reason: 'staff_override' },
        visit: isInEffect(memberships.deciding, facts) ? visitFrom(memberships.deciding) : null,
        moves: memberships.moves,
      };
    }
    const decision = decide(facts, memberships);
    if (decision.result === 'denied') {
      return turnedAway(decision);
    }
    return { decision, visit: visitFrom(memberships.deciding), moves: memberships.moves };
  }
}

export function memberStatusFrom(facts: PackFacts): MemberStatus {
  const { today, graceDays } = facts;
  return memberStatusOn({ today, graceDays, latest: entryPeriodOf(membershipsOn(facts)) });
}

function turnedAway(decision: EntryDecision): EntryEvaluation {
  return { decision, visit: null, moves: [] };
}

function isRepeat({ at, nearestAdmittedAt }: EntryFacts): boolean {
  return (
    nearestAdmittedAt !== null &&
    Math.abs(at.getTime() - nearestAdmittedAt.getTime()) < REPEAT_WINDOW_MS
  );
}

function membershipsOn(facts: PackFacts): MembershipsToday {
  const packs = facts.memberships
    .filter((membership) => membership.cancelledAt === null && membership.createdAt <= facts.at)
    .map(withoutNegativeVisits)
    .sort(byStartThenId);
  const frozenUntil = latestFreezeFrom(facts.today, packs);
  const started = packs.filter((membership) => membership.startsOn <= facts.today);
  const inEffect = started
    .filter((membership) => isInEffect(membership, facts))
    .sort(byEndThenStart);
  const current = inEffect[0] ?? started.at(-1) ?? null;
  const longest = inEffect.at(-1) ?? current;
  const later = packs.slice(started.length);
  const [next] = later;

  if (next && frozenUntil === null && !isInEffect(current, facts)) {
    const shift = daysBetween(facts.today, next.startsOn);
    const moved = later.map((membership) => ({
      ...membership,
      startsOn: addDays(membership.startsOn, -shift),
      endsOn: addDays(membership.endsOn, -shift),
    }));
    return {
      deciding: moved[0] ?? null,
      frozenUntil,
      paidUntil: paidUntilFrom(moved),
      laterPackPaid: moved.length > 1,
      moves: moved.map(({ id, startsOn, endsOn }) => ({ membershipId: id, startsOn, endsOn })),
    };
  }

  return {
    deciding: current,
    frozenUntil,
    paidUntil: longest ? paidUntilFrom([longest, ...later]) : null,
    laterPackPaid: later.length > 0 || inEffect.length > 1,
    moves: [],
  };
}

function latestFreezeFrom(today: string, packs: EntryMembershipFacts[]): string | null {
  const freezes = packs
    .map((membership) => membership.frozenUntil)
    .filter((frozenUntil): frozenUntil is string => frozenUntil !== null && frozenUntil >= today)
    .sort();
  return freezes.at(-1) ?? null;
}

function paidUntilFrom([first, ...following]: EntryMembershipFacts[]): string | null {
  if (!first) {
    return null;
  }
  let paidUntil = first.endsOn;
  for (const membership of following) {
    if (membership.startsOn > addDays(paidUntil, 1)) {
      break;
    }
    paidUntil = membership.endsOn > paidUntil ? membership.endsOn : paidUntil;
  }
  return paidUntil;
}

function isInEffect(
  membership: EntryMembershipFacts | null,
  { today, graceDays }: Pick<EntryFacts, 'today' | 'graceDays'>,
): membership is EntryMembershipFacts {
  return (
    membership !== null &&
    membership.startsOn <= today &&
    daysBetween(membership.endsOn, today) <= graceDays &&
    membership.visitsLeft !== 0
  );
}

function withoutNegativeVisits(membership: EntryMembershipFacts): EntryMembershipFacts {
  return membership.visitsLeft !== null && membership.visitsLeft < 0
    ? { ...membership, visitsLeft: 0 }
    : membership;
}

function byStartThenId(a: EntryMembershipFacts, b: EntryMembershipFacts): number {
  return a.startsOn.localeCompare(b.startsOn) || a.id.localeCompare(b.id);
}

function byEndThenStart(a: EntryMembershipFacts, b: EntryMembershipFacts): number {
  return a.endsOn.localeCompare(b.endsOn) || byStartThenId(a, b);
}

function entryPeriodOf({
  deciding,
  frozenUntil,
  paidUntil,
}: MembershipsToday): StatusMembership | null {
  return deciding && paidUntil ? { ...deciding, endsOn: paidUntil, frozenUntil } : null;
}

function decide({ today, graceDays }: EntryFacts, memberships: MembershipsToday): EntryDecision {
  const { deciding, laterPackPaid } = memberships;
  const entryPeriod = entryPeriodOf(memberships);
  const status = memberStatusOn({ today, graceDays, latest: entryPeriod });
  if (status === 'pending' || entryPeriod === null) {
    return { result: 'denied', reason: 'member_pending' };
  }
  if (status === 'frozen') {
    return {
      result: 'denied',
      reason: 'membership_frozen',
      ...(entryPeriod.frozenUntil ? { frozenUntil: entryPeriod.frozenUntil } : {}),
    };
  }

  const endsOn = entryPeriod.endsOn;
  const daysOverdue = daysBetween(endsOn, today);
  if (status === 'unpaid') {
    return daysOverdue > graceDays
      ? { result: 'denied', reason: 'membership_expired', daysOverdue, endsOn }
      : { result: 'denied', reason: 'no_visits_left', endsOn };
  }
  if (daysOverdue > 0) {
    return {
      result: 'warn',
      reason: 'in_grace_period',
      daysOverdue,
      graceDaysLeft: graceDays - daysOverdue,
      endsOn,
    };
  }

  const daysLeft = daysBetween(today, endsOn);
  if (daysLeft < EXPIRING_WITHIN_DAYS) {
    return { result: 'warn', reason: 'expiring_soon', daysLeft, endsOn };
  }
  const visit = visitFrom(deciding);
  if (visit && visit.visitsLeftAfter <= FEW_VISITS_LEFT && !laterPackPaid) {
    return { result: 'warn', reason: 'few_visits_left', daysLeft, endsOn };
  }
  return { result: 'ok', reason: 'active', daysLeft, endsOn };
}

function visitFrom(membership: EntryMembershipFacts | null): VisitUse | null {
  if (membership === null || membership.visitsLeft === null || membership.visitsLeft <= 0) {
    return null;
  }
  return { membershipId: membership.id, visitsLeftAfter: membership.visitsLeft - 1 };
}
