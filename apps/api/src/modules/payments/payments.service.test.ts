import type { Database, Transaction } from '@gym/db';
import type { Member, Membership, UserRole } from '@gym/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AuditEntity, AuditEntry, AuditLog } from '../../audit/audit-log';
import type { EntryMembershipFacts } from '../checkins/checkins.service';
import type { RequestContext } from '../../context/request-context';
import type { MembersRepository } from '../members/members.repository';
import type {
  NewMembership,
  NewPayment,
  PaymentsRepository,
  SalePlan,
  StoredPayment,
} from './payments.repository';
import { PaymentsService } from './payments.service';

const tx = {} as Transaction;
const TODAY = '2026-12-24';
const NOW = new Date('2026-12-24T10:00:00Z');
const MEMBER_ID = '019b1a2c-3d4e-7f00-8a00-000000000001';
const PLAN_ID = '019b1a2c-3d4e-7f00-8a00-000000000002';
const STAFF_ID = '019b1a2c-3d4e-7f00-8a00-000000000003';
const COLLEAGUE_ID = '019b1a2c-3d4e-7f00-8a00-000000000004';
const PAYMENT_ID = '019b1a2c-3d4e-7f00-8a00-000000000005';
const MEMBERSHIP_ID = '019b1a2c-3d4e-7f00-8a00-000000000006';
const KEY = 'key-0000-0001';

const member: Member = {
  id: MEMBER_ID,
  memberNumber: 1,
  name: 'Alex Adams',
  phone: null,
  photoUrl: null,
  status: 'pending',
  paidUntil: null,
  hasLogin: false,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const monthly: SalePlan = {
  id: PLAN_ID,
  priceFeninga: 5000,
  type: 'days',
  length: 30,
  validDays: null,
  archivedAt: null,
};

const twelveVisits: SalePlan = {
  ...monthly,
  priceFeninga: 4000,
  type: 'visits',
  length: 12,
  validDays: 60,
};

const input = {
  memberId: MEMBER_ID,
  planId: PLAN_ID,
  amountFeninga: 5000,
  method: 'cash' as const,
  idempotencyKey: KEY,
};

function membershipOf(overrides: Partial<Membership> = {}): Membership {
  return {
    id: MEMBERSHIP_ID,
    memberId: MEMBER_ID,
    planId: PLAN_ID,
    startsOn: '2026-12-01',
    endsOn: '2026-12-30',
    visitsLeft: null,
    frozenUntil: null,
    cancelledAt: null,
    ...overrides,
  };
}

function factsOf({
  id,
  startsOn,
  endsOn,
  visitsLeft,
  frozenUntil,
}: Membership): EntryMembershipFacts {
  return {
    id,
    startsOn,
    endsOn,
    visitsLeft,
    frozenUntil,
    cancelledAt: null,
    createdAt: new Date('2026-12-01T09:00:00Z'),
  };
}

function paymentOf(overrides: Partial<StoredPayment> = {}): StoredPayment {
  return {
    id: PAYMENT_ID,
    memberId: MEMBER_ID,
    membershipId: MEMBERSHIP_ID,
    amountFeninga: 5000,
    method: 'cash',
    takenBy: STAFF_ID,
    shiftId: null,
    stornoOf: null,
    stornoReason: null,
    createdAt: '2026-12-24T09:00:00.000Z',
    takenOn: TODAY,
    ...overrides,
  };
}

interface Setup {
  role?: UserRole;
  plan?: SalePlan | null;
  latest?: Membership | null;
  earlier?: StoredPayment | null;
  original?: StoredPayment | null;
  storno?: StoredPayment | null;
  graceDays?: number;
}

function setup(options: Setup = {}) {
  const { role = 'reception', graceDays = 3 } = options;
  const payments = {
    list: vi.fn(),
    clock: vi.fn(async () => ({ now: NOW, today: TODAY, graceDays })),
    find: vi.fn(async () => options.original ?? null),
    findByIdempotencyKey: vi.fn(async () => options.earlier ?? null),
    findStornoOf: vi.fn(async () => options.storno ?? null),
    planForSale: vi.fn(async () => (options.plan === undefined ? monthly : options.plan)),
    latestMembership: vi.fn(async () => options.latest ?? null),
    memberships: vi.fn(async (): Promise<EntryMembershipFacts[]> => []),
    findMembership: vi.fn(async () => options.latest ?? membershipOf()),
    insertMembership: vi.fn(async (_tx: Transaction, values: NewMembership) =>
      membershipOf({ ...values, id: 'new-membership' }),
    ),
    cancelMembership: vi.fn(async (_tx: Transaction, id: string) =>
      membershipOf({ ...options.latest, id, cancelledAt: '2026-12-24T10:00:00.000Z' }),
    ),
    recordHistory: vi.fn(async () => undefined),
    insertPayment: vi.fn(async (_tx: Transaction, values: NewPayment) =>
      paymentOf({
        ...values,
        id: 'new-payment',
        stornoOf: values.stornoOf ?? null,
        stornoReason: values.stornoReason ?? null,
      }),
    ),
  };
  payments.memberships.mockImplementation(async () => {
    if (payments.cancelMembership.mock.calls.length > 0) {
      return [];
    }
    const inserted = (await payments.insertMembership.mock.results.at(-1)?.value) as
      Membership | undefined;
    return [options.latest, inserted]
      .filter((membership): membership is Membership => Boolean(membership))
      .map(factsOf);
  });
  const members = {
    findForUpdate: vi.fn(async () => member),
    setStatus: vi.fn(async (_tx: Transaction, _id: string, status: Member['status']) => ({
      ...member,
      status,
    })),
  };
  const audit = {
    record: vi.fn(async (_tx: Transaction, _entry: AuditEntry<AuditEntity>) => undefined),
  };
  const db = { transaction: vi.fn(async (work: (tx: Transaction) => unknown) => work(tx)) };
  const context = { userId: STAFF_ID, role, orgId: 'gym' };
  const service = new PaymentsService(
    db as unknown as Database,
    payments as unknown as PaymentsRepository,
    members as unknown as MembersRepository,
    audit as unknown as AuditLog,
    context as unknown as RequestContext,
  );
  return { service, payments, members, audit };
}

describe('recording a payment', () => {
  it.each<[string, Membership | null, string, 'created' | 'renewed']>([
    ['a first payment starts today', null, TODAY, 'created'],
    [
      'an early renewal continues after the paid days',
      membershipOf({ endsOn: '2026-12-30' }),
      '2026-12-31',
      'renewed',
    ],
    [
      'a renewal on the last paid day continues tomorrow',
      membershipOf({ endsOn: TODAY }),
      '2026-12-25',
      'renewed',
    ],
    [
      'a renewal on the last grace day pays for the grace days',
      membershipOf({ endsOn: '2026-12-21' }),
      '2026-12-22',
      'renewed',
    ],
    [
      'a new pack after the visits ran out starts today',
      membershipOf({ endsOn: '2027-01-20', visitsLeft: 0 }),
      TODAY,
      'created',
    ],
    [
      'a new pack with two visits left on the old one starts today',
      membershipOf({ endsOn: '2027-01-20', visitsLeft: 2 }),
      TODAY,
      'created',
    ],
    [
      'a new pack with one visit left on the old one starts today',
      membershipOf({ endsOn: '2027-01-20', visitsLeft: 1 }),
      TODAY,
      'created',
    ],
    [
      'a new pack while three visits are left continues after the old one',
      membershipOf({ endsOn: '2027-01-20', visitsLeft: 3 }),
      '2027-01-21',
      'renewed',
    ],
    [
      'a new pack after a pack that has not started yet continues after it, whatever its visits',
      membershipOf({ startsOn: '2027-01-21', endsOn: '2027-03-21', visitsLeft: 1 }),
      '2027-03-22',
      'renewed',
    ],
    [
      'a renewal after the grace days starts today',
      membershipOf({ endsOn: '2026-12-20' }),
      TODAY,
      'created',
    ],
  ])('%s', async (_case, latest, startsOn, change) => {
    const { service, payments } = setup({ latest });

    const result = await service.record(input);

    expect(result.membership.startsOn).toBe(startsOn);
    expect(payments.recordHistory).toHaveBeenCalledWith(tx, result.membership, change);
  });

  it('starts a new visits pack today when the old pack has few visits left', async () => {
    const { service, payments } = setup({
      plan: twelveVisits,
      latest: membershipOf({ endsOn: '2027-01-20', visitsLeft: 2 }),
    });

    const result = await service.record({ ...input, amountFeninga: 4000 });

    expect(result.membership).toMatchObject({ startsOn: TODAY, visitsLeft: 12 });
    expect(payments.recordHistory).toHaveBeenCalledWith(tx, result.membership, 'created');
  });

  it('lasts the plan length for a days plan, counting the first day', async () => {
    const { service, payments } = setup();

    await service.record(input);

    expect(payments.insertMembership).toHaveBeenCalledWith(tx, {
      memberId: MEMBER_ID,
      planId: PLAN_ID,
      startsOn: TODAY,
      endsOn: '2027-01-22',
      visitsLeft: null,
    });
  });

  it('gives a visits plan its visits for its valid days', async () => {
    const { service, payments } = setup({ plan: twelveVisits });

    await service.record({ ...input, amountFeninga: 4000 });

    expect(payments.insertMembership).toHaveBeenCalledWith(tx, {
      memberId: MEMBER_ID,
      planId: PLAN_ID,
      startsOn: TODAY,
      endsOn: '2027-02-21',
      visitsLeft: 12,
    });
  });

  it('activates a pending member and audits payment, membership and status together', async () => {
    const { service, members, audit } = setup();

    const result = await service.record(input);

    expect(members.setStatus).toHaveBeenCalledWith(tx, MEMBER_ID, 'active');
    expect(result.member.status).toBe('active');
    expect(audit.record.mock.calls.map(([, entry]) => [entry.entity, entry.action])).toEqual([
      ['payment', 'create'],
      ['membership', 'create'],
      ['member', 'update'],
    ]);
  });

  it('does not audit the member when the status stays the same', async () => {
    const { service, members, audit } = setup({ latest: membershipOf({ endsOn: '2027-03-01' }) });
    members.findForUpdate.mockResolvedValue({ ...member, status: 'active' });

    await service.record(input);

    expect(members.setStatus).not.toHaveBeenCalled();
    expect(audit.record.mock.calls.map(([, entry]) => entry.entity)).toEqual([
      'payment',
      'membership',
    ]);
  });

  it.each<[string, Setup, object, string, number]>([
    ['an unknown plan', { plan: null }, {}, 'PLAN_NOT_FOUND', 404],
    [
      'an archived plan',
      { plan: { ...monthly, archivedAt: '2026-12-01T00:00:00.000Z' } },
      {},
      'PLAN_ARCHIVED',
      409,
    ],
    [
      'an amount that is not the price',
      {},
      { amountFeninga: 4500 },
      'PAYMENT_AMOUNT_MISMATCH',
      409,
    ],
  ])('refuses %s and writes nothing', async (_case, options, overrides, code, status) => {
    const { service, payments, audit } = setup(options);

    await expect(service.record({ ...input, ...overrides })).rejects.toMatchObject({
      code,
      status,
    });
    expect(payments.insertPayment).not.toHaveBeenCalled();
    expect(payments.insertMembership).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('tells the desk the current price when the amount is stale', async () => {
    const { service } = setup();

    await expect(service.record({ ...input, amountFeninga: 4500 })).rejects.toMatchObject({
      details: { priceFeninga: 5000 },
    });
  });

  it('answers a retry with the first result and writes nothing new', async () => {
    const earlier = paymentOf();
    const { service, payments, audit } = setup({ earlier, latest: membershipOf() });

    const result = await service.record(input);

    expect(result.payment.id).toBe(PAYMENT_ID);
    expect(result.payment).not.toHaveProperty('takenOn');
    expect(result.membership.id).toBe(MEMBERSHIP_ID);
    expect(payments.insertPayment).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<StoredPayment>, object]>([
    ['another amount', {}, { amountFeninga: 4000 }],
    ['another method', { method: 'card' }, {}],
    ['another member', { memberId: COLLEAGUE_ID }, {}],
    ['a storno', { stornoOf: COLLEAGUE_ID, amountFeninga: -5000 }, {}],
  ])('refuses a reused key for %s', async (_case, stored, overrides) => {
    const { service, payments } = setup({ earlier: paymentOf(stored), latest: membershipOf() });

    await expect(service.record({ ...input, ...overrides })).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
      status: 409,
    });
    expect(payments.insertPayment).not.toHaveBeenCalled();
  });

  it('refuses a reused key for another plan', async () => {
    const { service } = setup({
      earlier: paymentOf(),
      latest: membershipOf({ planId: COLLEAGUE_ID }),
    });

    await expect(service.record(input)).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('answers MEMBER_NOT_FOUND for a member that is missing or in another gym', async () => {
    const { service, members } = setup();
    members.findForUpdate.mockResolvedValue(null as never);

    await expect(service.record(input)).rejects.toMatchObject({
      code: 'MEMBER_NOT_FOUND',
      status: 404,
    });
  });
});

describe('storno', () => {
  const storno = { reason: 'Duplicate entry', idempotencyKey: 'storno-key-01' };

  it('reverses the payment, cancels its membership and audits all of it', async () => {
    const latest = membershipOf();
    const { service, payments, members, audit } = setup({ original: paymentOf(), latest });

    const result = await service.storno(PAYMENT_ID, storno);

    expect(payments.insertPayment).toHaveBeenCalledWith(tx, {
      memberId: MEMBER_ID,
      membershipId: MEMBERSHIP_ID,
      amountFeninga: -5000,
      method: 'cash',
      idempotencyKey: 'storno-key-01',
      stornoOf: PAYMENT_ID,
      stornoReason: 'Duplicate entry',
    });
    expect(payments.cancelMembership).toHaveBeenCalledWith(tx, MEMBERSHIP_ID);
    expect(payments.recordHistory).toHaveBeenCalledWith(tx, result.membership, 'cancelled');
    expect(members.setStatus).not.toHaveBeenCalled();
    expect(audit.record.mock.calls.map(([, entry]) => [entry.entity, entry.action])).toEqual([
      ['payment', 'storno'],
      ['membership', 'cancel'],
    ]);
    expect(audit.record.mock.calls[0]?.[1]).toMatchObject({
      entityId: PAYMENT_ID,
      before: expect.objectContaining({ id: PAYMENT_ID, amountFeninga: 5000 }),
      after: result.payment,
    });
  });

  it('moves an active member back when their only payment is reversed', async () => {
    const { service, members } = setup({ original: paymentOf(), latest: membershipOf() });
    members.findForUpdate.mockResolvedValue({ ...member, status: 'active' });

    const result = await service.storno(PAYMENT_ID, storno);

    expect(members.setStatus).toHaveBeenCalledWith(tx, MEMBER_ID, 'pending');
    expect(result.member.status).toBe('pending');
  });

  it.each<[string, UserRole, Partial<StoredPayment>, boolean]>([
    ['reception, own payment today', 'reception', {}, true],
    ['reception, a colleague’s payment', 'reception', { takenBy: COLLEAGUE_ID }, false],
    ['reception, own payment yesterday', 'reception', { takenOn: '2026-12-23' }, false],
    [
      'the owner, a colleague’s payment from last week',
      'owner',
      { takenBy: COLLEAGUE_ID, takenOn: '2026-12-17' },
      true,
    ],
  ])('%s: allowed %s', async (_case, role, stored, allowed) => {
    const { service, payments } = setup({
      role,
      original: paymentOf(stored),
      latest: membershipOf(),
    });

    const attempt = service.storno(PAYMENT_ID, storno);

    if (allowed) {
      await attempt;
      expect(payments.insertPayment).toHaveBeenCalled();
    } else {
      await expect(attempt).rejects.toMatchObject({ code: 'STORNO_NOT_ALLOWED', status: 403 });
      expect(payments.insertPayment).not.toHaveBeenCalled();
    }
  });

  it.each<[string, Setup, string, number]>([
    ['a missing payment', { original: null }, 'PAYMENT_NOT_FOUND', 404],
    [
      'a storno',
      { original: paymentOf({ stornoOf: COLLEAGUE_ID, amountFeninga: -5000 }) },
      'INVALID_STORNO',
      422,
    ],
    [
      'a payment that already has a storno',
      { original: paymentOf(), storno: paymentOf({ id: COLLEAGUE_ID, stornoOf: PAYMENT_ID }) },
      'PAYMENT_ALREADY_STORNOED',
      409,
    ],
    [
      'a payment with a later period after it',
      { original: paymentOf(), latest: membershipOf({ id: COLLEAGUE_ID }) },
      'STORNO_NOT_LATEST',
      409,
    ],
  ])('refuses %s', async (_case, options, code, status) => {
    const { service, payments } = setup({ latest: membershipOf(), ...options });

    await expect(service.storno(PAYMENT_ID, storno)).rejects.toMatchObject({ code, status });
    expect(payments.insertPayment).not.toHaveBeenCalled();
    expect(payments.cancelMembership).not.toHaveBeenCalled();
  });

  it('answers a retried storno with the first result', async () => {
    const earlier = paymentOf({
      id: COLLEAGUE_ID,
      amountFeninga: -5000,
      stornoOf: PAYMENT_ID,
      stornoReason: 'Duplicate entry',
    });
    const { service, payments } = setup({ original: paymentOf(), earlier, latest: membershipOf() });

    const result = await service.storno(PAYMENT_ID, storno);

    expect(result.payment.id).toBe(COLLEAGUE_ID);
    expect(payments.insertPayment).not.toHaveBeenCalled();
  });

  it('refuses a storno key that was used for something else', async () => {
    const { service } = setup({
      original: paymentOf(),
      earlier: paymentOf(),
      latest: membershipOf(),
    });

    await expect(service.storno(PAYMENT_ID, storno)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  });
});
