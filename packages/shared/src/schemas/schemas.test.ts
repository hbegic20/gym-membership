import { describe, expect, it } from 'vitest';
import {
  blockCredentialSchema,
  calendarDateSchema,
  checkinListQuerySchema,
  createDeviceSchema,
  entryDecisionSchema,
  issueCredentialSchema,
  manualCheckinSchema,
  overrideCheckinSchema,
  scanCheckinSchema,
  screenCheckinSchema,
  staticCodeSchema,
  syncCheckinsResultSchema,
  syncCheckinsSchema,
  updateMeSchema,
  signInCodeSchema,
  signInWithCodeSchema,
  createMemberSchema,
  createPlanSchema,
  emailSchema,
  feningaSchema,
  instantSchema,
  memberListQuerySchema,
  memberListSchema,
  pageQuerySchema,
  paymentListItemSchema,
  paymentListSchema,
  paymentSchema,
  phoneSchema,
  planListQuerySchema,
  priceFeningaSchema,
  recordPaymentSchema,
  registerMemberSchema,
  stornoPaymentSchema,
  updateMemberSchema,
  updatePlanSchema,
} from './index';

const ID = '019b1a2c-3d4e-7f00-8a00-000000000001';
const OTHER_ID = '019b1a2c-3d4e-7f00-8a00-000000000002';

describe('money', () => {
  it.each([5000, 0, -5000])('accepts the whole feninga amount %i', (value) => {
    expect(feningaSchema.safeParse(value).success).toBe(true);
  });

  it.each([50.5, 0.1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, '5000'])(
    'rejects %s as feninga',
    (value) => {
      expect(feningaSchema.safeParse(value).success).toBe(false);
    },
  );

  it.each([
    [0, true],
    [10_000_000, true],
    [10_000_001, false],
    [-1, false],
  ])('price %i accepted: %s', (value, ok) => {
    expect(priceFeningaSchema.safeParse(value).success).toBe(ok);
  });
});

describe('dates', () => {
  it.each([
    ['2026-12-24', true],
    ['2028-02-29', true],
    ['2026-02-30', false],
    ['2026-12-24T10:00:00Z', false],
    ['24. 12. 2026.', false],
  ])('calendar date %s accepted: %s', (value, ok) => {
    expect(calendarDateSchema.safeParse(value).success).toBe(ok);
  });

  it.each([
    ['2026-12-24T10:00:00Z', true],
    ['2026-12-24T10:00:00.123+01:00', true],
    ['2026-12-24T10:00:00', false],
    ['2026-12-24', false],
  ])('instant %s accepted: %s', (value, ok) => {
    expect(instantSchema.safeParse(value).success).toBe(ok);
  });
});

describe('contact details', () => {
  it('trims and lowercases an email', () => {
    expect(emailSchema.parse('  Ana.Member@Demo-Gym.TEST ')).toBe('ana.member@demo-gym.test');
  });

  it.each(['not-an-email', '', 'a@'])('rejects the email "%s"', (value) => {
    expect(emailSchema.safeParse(value).success).toBe(false);
  });

  it.each(['+387 61 123 456', '061/123-456', '(061) 123 456'])('accepts the phone %s', (value) => {
    expect(phoneSchema.safeParse(value).success).toBe(true);
  });

  it.each(['12345', 'call me', '+387 61 123 456 789 012 345 678 901'])(
    'rejects the phone "%s"',
    (value) => {
      expect(phoneSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('page queries', () => {
  it('coerces the limit from a query string and defaults it to 50', () => {
    expect(pageQuerySchema.parse({ limit: '20' })).toEqual({ limit: 20 });
    expect(pageQuerySchema.parse({})).toEqual({ limit: 50 });
  });

  it.each([{ limit: '0' }, { limit: '101' }, { limit: '2.5' }, { orgId: ID }])(
    'rejects %o',
    (query) => {
      expect(pageQuerySchema.safeParse(query).success).toBe(false);
    },
  );

  it('accepts a status filter and a trimmed search on member lists', () => {
    expect(memberListQuerySchema.parse({ status: 'unpaid', q: '  smith ' })).toEqual({
      status: 'unpaid',
      q: 'smith',
      limit: 50,
    });
  });
});

describe('inputs never accept fields the server owns', () => {
  it.each([
    ['createMemberSchema', createMemberSchema, { name: 'Alex Adams', orgId: OTHER_ID }],
    ['createMemberSchema', createMemberSchema, { name: 'Alex Adams', status: 'active' }],
    [
      'createPlanSchema',
      createPlanSchema,
      { name: 'Monthly', priceFeninga: 5000, type: 'days', length: 30, orgId: OTHER_ID },
    ],
    [
      'recordPaymentSchema',
      recordPaymentSchema,
      {
        memberId: ID,
        planId: ID,
        amountFeninga: 5000,
        method: 'cash',
        idempotencyKey: 'key-12345',
        takenBy: OTHER_ID,
      },
    ],
    [
      'recordPaymentSchema',
      recordPaymentSchema,
      {
        memberId: ID,
        planId: ID,
        amountFeninga: 5000,
        method: 'cash',
        idempotencyKey: 'key-12345',
        orgId: OTHER_ID,
      },
    ],
    [
      'stornoPaymentSchema',
      stornoPaymentSchema,
      { reason: 'Duplicate entry', idempotencyKey: 'key-12345', amountFeninga: -1 },
    ],
  ])('%s rejects an extra field', (_name, schema, input) => {
    expect(schema.safeParse(input).success).toBe(false);
  });
});

describe('members', () => {
  it('trims the name of a member added at the desk', () => {
    expect(createMemberSchema.parse({ name: '  Alex Adams ' })).toEqual({ name: 'Alex Adams' });
  });

  it.each([{ name: '' }, { name: '   ' }, { name: 'x'.repeat(121) }, {}])(
    'rejects the new member %o',
    (input) => {
      expect(createMemberSchema.safeParse(input).success).toBe(false);
    },
  );

  it('lets an update clear the phone number', () => {
    expect(updateMemberSchema.parse({ phone: null })).toEqual({ phone: null });
  });

  it('rejects an update that changes nothing', () => {
    expect(updateMemberSchema.safeParse({}).success).toBe(false);
  });

  it.each([{ status: 'active' }, { memberNumber: 7 }, { photoUrl: 'https://example.com/a.jpg' }])(
    'never lets an update set the server-owned field %o',
    (input) => {
      expect(updateMemberSchema.safeParse(input).success).toBe(false);
    },
  );

  it('marks the last page of a member list with a null cursor', () => {
    const member = {
      id: ID,
      memberNumber: 1,
      name: 'Alex Adams',
      phone: null,
      photoUrl: null,
      status: 'pending',
      paidUntil: null,
      hasLogin: false,
      createdAt: '2026-12-24T10:00:00.000Z',
    };

    expect(memberListSchema.parse({ items: [member], nextCursor: null }).nextCursor).toBeNull();
    expect(memberListSchema.safeParse({ items: [member] }).success).toBe(false);
  });

  it('requires accepting the gym rules to register', () => {
    const registration = { name: 'Alex Adams', email: 'Alex@Example.com', rulesVersion: 1 };

    expect(registerMemberSchema.safeParse({ ...registration, acceptsRules: false }).success).toBe(
      false,
    );
    expect(registerMemberSchema.parse({ ...registration, acceptsRules: true }).email).toBe(
      'alex@example.com',
    );
  });
});

describe('plans', () => {
  const plan = { name: 'Monthly', priceFeninga: 5000, type: 'days' as const, length: 30 };

  it.each([
    [{ type: 'days', length: 366 }, true],
    [{ type: 'days', length: 367 }, false],
    [{ type: 'visits', length: 100, validDays: 60 }, true],
    [{ type: 'visits', length: 101, validDays: 60 }, false],
    [{ type: 'visits', length: 12 }, false],
    [{ type: 'visits', length: 12, validDays: 366 }, true],
    [{ type: 'visits', length: 12, validDays: 367 }, false],
    [{ type: 'visits', length: 12, validDays: 0 }, false],
    [{ type: 'days', length: 30, validDays: 30 }, false],
    [{ length: 0 }, false],
    [{ priceFeninga: 49.99 }, false],
    [{ priceFeninga: 0 }, true],
    [{ type: 'weeks' }, false],
  ])('a plan with %o is accepted: %s', (overrides, ok) => {
    expect(createPlanSchema.safeParse({ ...plan, ...overrides }).success).toBe(ok);
  });

  it('allows changing only the name or the price', () => {
    expect(updatePlanSchema.parse({ priceFeninga: 5500 })).toEqual({ priceFeninga: 5500 });
    expect(updatePlanSchema.safeParse({ type: 'visits' }).success).toBe(false);
    expect(updatePlanSchema.safeParse({}).success).toBe(false);
  });

  it.each([
    [{}, false],
    [{ includeArchived: 'true' }, true],
    [{ includeArchived: 'false' }, false],
  ])('reads the list query %o as includeArchived %s', (query, includeArchived) => {
    expect(planListQuerySchema.parse(query)).toEqual({ includeArchived });
  });

  it('rejects an unknown list filter or a value that is not a boolean', () => {
    expect(planListQuerySchema.safeParse({ includeArchived: 'maybe' }).success).toBe(false);
    expect(planListQuerySchema.safeParse({ type: 'days' }).success).toBe(false);
  });
});

describe('payments', () => {
  const payment = {
    memberId: ID,
    planId: OTHER_ID,
    amountFeninga: 5000,
    method: 'cash' as const,
    idempotencyKey: '7b6f1c2e-0d3a-4d5e-9f00-1a2b3c4d5e6f',
  };

  it('accepts a payment and leaves the start date to the server', () => {
    expect(recordPaymentSchema.parse(payment)).toEqual(payment);
    expect(recordPaymentSchema.safeParse({ ...payment, startsOn: '2026-12-24' }).success).toBe(
      false,
    );
  });

  it.each([
    [{ amountFeninga: 0 }],
    [{ amountFeninga: -5000 }],
    [{ amountFeninga: 50.5 }],
    [{ amountFeninga: 10_000_001 }],
    [{ method: 'crypto' }],
    [{ memberId: 'member-1' }],
    [{ idempotencyKey: 'short' }],
  ])('rejects a payment with %o', (overrides) => {
    expect(recordPaymentSchema.safeParse({ ...payment, ...overrides }).success).toBe(false);
  });

  it.each([
    ['  Duplicate entry ', true],
    ['  ab  ', false],
    ['x'.repeat(501), false],
  ])('storno reason "%s" accepted: %s', (reason, ok) => {
    expect(
      stornoPaymentSchema.safeParse({ reason, idempotencyKey: payment.idempotencyKey }).success,
    ).toBe(ok);
  });

  it('describes a storno in a response with a negative amount', () => {
    const storno = {
      id: ID,
      memberId: OTHER_ID,
      membershipId: null,
      amountFeninga: -5000,
      method: 'cash',
      takenBy: OTHER_ID,
      shiftId: null,
      stornoOf: OTHER_ID,
      stornoReason: 'Duplicate entry',
      createdAt: '2026-12-24T08:20:00Z',
    };

    expect(paymentSchema.safeParse(storno).success).toBe(true);
  });

  describe('list items', () => {
    const item = {
      id: ID,
      memberId: OTHER_ID,
      membershipId: OTHER_ID,
      amountFeninga: 5000,
      method: 'cash',
      takenBy: OTHER_ID,
      shiftId: null,
      stornoOf: null,
      stornoReason: null,
      createdAt: '2026-12-24T08:20:00Z',
      planName: 'Monthly',
    };

    it.each([['Monthly'], [null]])('carries the plan name %s', (planName) => {
      expect(paymentListItemSchema.parse({ ...item, planName })).toEqual({ ...item, planName });
    });

    it('needs the plan name in every list item', () => {
      const { planName: _planName, ...withoutPlan } = item;

      expect(paymentListItemSchema.safeParse(withoutPlan).success).toBe(false);
      expect(paymentListSchema.safeParse({ items: [withoutPlan], nextCursor: null }).success).toBe(
        false,
      );
      expect(paymentListSchema.safeParse({ items: [item], nextCursor: null }).success).toBe(true);
    });

    it('keeps the plan name out of a recorded payment', () => {
      const { planName: _planName, ...payment } = item;

      expect(paymentSchema.parse(item)).toEqual(payment);
    });
  });
});

describe('sign-in', () => {
  it.each([
    ['123456', true],
    [' 123456 ', true],
    ['12345', false],
    ['1234567', false],
    ['12a456', false],
    ['', false],
  ])('code "%s" accepted: %s', (code, ok) => {
    expect(signInCodeSchema.safeParse(code).success).toBe(ok);
  });

  it('normalises the email of a sign-in', () => {
    expect(signInWithCodeSchema.parse({ email: ' Ana@Demo-Gym.TEST ', code: '123456' })).toEqual({
      email: 'ana@demo-gym.test',
      code: '123456',
    });
  });
});

describe('my account', () => {
  it.each([
    [{ locale: 'en' }, true],
    [{ locale: 'bs' }, true],
    [{ locale: 'de' }, false],
    [{}, false],
    [{ locale: 'en', role: 'owner' }, false],
  ])('an update of %o is accepted: %s', (input, ok) => {
    expect(updateMeSchema.safeParse(input).success).toBe(ok);
  });
});

describe('credentials', () => {
  it.each([
    ['  ab12-cd ', 'AB12-CD'],
    ['0004512345', '0004512345'],
  ])('reads the static code "%s" as %s', (value, code) => {
    expect(staticCodeSchema.parse(value)).toBe(code);
  });

  it.each(['abc', '   abc   ', 'x'.repeat(33), 'AB 12', 'AB_12', 'CAFÉ1', ''])(
    'rejects the static code "%s"',
    (value) => {
      expect(staticCodeSchema.safeParse(value).success).toBe(false);
    },
  );

  it.each(['Q1234', 'q12345678901', 'Q12345678901', 'Q1234567890112345678'])(
    'rejects "%s", which a scanner would read as a QR code',
    (value) => {
      expect(staticCodeSchema.safeParse(value).success).toBe(false);
    },
  );

  it.each(['Q-1234', 'QA12', '1234Q', 'TAG-Q123'])('accepts "%s", which is no QR code', (value) => {
    expect(staticCodeSchema.safeParse(value).success).toBe(true);
  });

  it('accepts codes of exactly the minimum and maximum length', () => {
    expect(staticCodeSchema.safeParse('A'.repeat(4)).success).toBe(true);
    expect(staticCodeSchema.safeParse('A'.repeat(32)).success).toBe(true);
  });

  it.each([
    [{ type: 'card', code: 'card-001' }, true],
    [{ type: 'tag', code: 'TAG-001' }, true],
    [{ type: 'qr', code: 'QR-0001' }, false],
    [{ type: 'card' }, false],
  ])('issuing %o is accepted: %s', (input, ok) => {
    expect(issueCredentialSchema.safeParse(input).success).toBe(ok);
  });

  it.each([
    ['  Lost card ', true],
    ['  ab  ', false],
    ['abc', true],
    ['x'.repeat(500), true],
    ['x'.repeat(501), false],
  ])('block reason "%s" accepted: %s', (reason, ok) => {
    expect(blockCredentialSchema.safeParse({ reason }).success).toBe(ok);
  });
});

describe('devices', () => {
  it('trims the name', () => {
    expect(createDeviceSchema.parse({ name: ' Front desk ', kind: 'reception_pc' })).toEqual({
      name: 'Front desk',
      kind: 'reception_pc',
    });
  });

  it.each([
    { name: 'Front desk', kind: 'tablet', pairThisBrowser: false },
    { name: '', kind: 'tablet' },
    { name: 'x'.repeat(61), kind: 'tablet' },
    { name: 'Door', kind: 'turnstile' },
  ])('rejects the device %o', (input) => {
    expect(createDeviceSchema.safeParse(input).success).toBe(false);
  });
});

describe('check-ins', () => {
  const key = '7b6f1c2e-0d3a-4d5e-9f00-1a2b3c4d5e6f';
  const scannedAt = '2026-12-24T10:00:00+01:00';

  it.each([
    ['scanCheckinSchema', scanCheckinSchema, { code: '12345678', idempotencyKey: key }],
    ['manualCheckinSchema', manualCheckinSchema, { memberId: ID, idempotencyKey: key }],
    ['screenCheckinSchema', screenCheckinSchema, { screenToken: 'token', idempotencyKey: key }],
    [
      'overrideCheckinSchema',
      overrideCheckinSchema,
      { reason: 'Paid in cash at the desk', idempotencyKey: key },
    ],
    ['createDeviceSchema', createDeviceSchema, { name: 'Front desk', kind: 'tablet' }],
    ['issueCredentialSchema', issueCredentialSchema, { type: 'card', code: 'CARD-001' }],
    ['blockCredentialSchema', blockCredentialSchema, { reason: 'Lost card' }],
  ])('%s accepts a valid input and rejects server-owned fields', (_name, schema, input) => {
    expect(schema.safeParse(input).success).toBe(true);
    for (const extra of [{ orgId: OTHER_ID }, { staffId: OTHER_ID }, { result: 'ok' }]) {
      expect(schema.safeParse({ ...input, ...extra }).success).toBe(false);
    }
  });

  it.each([
    [0, false],
    [64, true],
    [65, false],
  ])('a scanned code of length %i is accepted: %s', (length, ok) => {
    const code = 'x'.repeat(length);
    expect(scanCheckinSchema.safeParse({ code, idempotencyKey: key }).success).toBe(ok);
  });

  it.each([
    ['  Paid in cash ', true],
    ['  ab  ', false],
    ['abc', true],
    ['x'.repeat(500), true],
    ['x'.repeat(501), false],
  ])('override reason "%s" accepted: %s', (reason, ok) => {
    expect(overrideCheckinSchema.safeParse({ reason, idempotencyKey: key }).success).toBe(ok);
  });

  it('reads check-in list filters next to the page query', () => {
    expect(checkinListQuerySchema.parse({ date: '2026-12-24', result: 'denied' })).toEqual({
      date: '2026-12-24',
      result: 'denied',
      limit: 50,
    });
    expect(checkinListQuerySchema.safeParse({ result: 'repeat' }).success).toBe(false);
  });

  describe('offline sync', () => {
    const byCode = (index: number) => ({
      idempotencyKey: `${key}-${index}`,
      scannedAt,
      code: '12345678',
    });
    const byMember = { idempotencyKey: `${key}-m`, scannedAt, memberId: ID };

    it('accepts a batch that mixes scanned codes and members', () => {
      expect(syncCheckinsSchema.safeParse({ items: [byCode(1), byMember] }).success).toBe(true);
    });

    it.each([
      ['no items', 0, false],
      ['one item', 1, true],
      ['the maximum', 200, true],
      ['one more than the maximum', 201, false],
    ])('a batch with %s is accepted: %s', (_label, count, ok) => {
      const items = Array.from({ length: count }, (_, index) => byCode(index));
      expect(syncCheckinsSchema.safeParse({ items }).success).toBe(ok);
    });

    it.each([
      ['both a code and a member', { ...byCode(1), memberId: ID }],
      ['neither a code nor a member', { idempotencyKey: key, scannedAt }],
      ['a time without an offset', { ...byCode(1), scannedAt: '2026-12-24T10:00:00' }],
      ['a server-owned field', { ...byMember, orgId: OTHER_ID }],
    ])('rejects an item with %s', (_label, item) => {
      expect(syncCheckinsSchema.safeParse({ items: [item] }).success).toBe(false);
    });

    it('rejects extra fields on the batch itself', () => {
      expect(syncCheckinsSchema.safeParse({ items: [byMember], deviceId: ID }).success).toBe(false);
    });

    it('reports a result or a known error code per item', () => {
      const outcome = {
        items: [
          {
            idempotencyKey: key,
            outcome: { kind: 'error', code: 'SYNC_ITEM_TOO_OLD' },
          },
          {
            idempotencyKey: `${key}-2`,
            outcome: {
              kind: 'result',
              mismatch: true,
              result: {
                decision: {
                  result: 'denied',
                  reason: 'membership_expired',
                  daysOverdue: 3,
                },
                checkin: null,
                repeatOf: null,
                member: null,
                membership: null,
              },
            },
          },
        ],
      };

      expect(syncCheckinsResultSchema.safeParse(outcome).success).toBe(true);
      expect(
        syncCheckinsResultSchema.safeParse({
          items: [
            {
              idempotencyKey: key,
              outcome: { kind: 'error', code: 'SOMETHING_ELSE' },
            },
          ],
        }).success,
      ).toBe(false);
    });
  });

  it.each([
    [{ result: 'repeat', reason: null }, true],
    [{ result: 'ok', reason: 'active', daysLeft: 12, endsOn: '2027-01-05' }, true],
    [
      {
        result: 'warn',
        reason: 'in_grace_period',
        daysOverdue: 1,
        graceDaysLeft: 2,
      },
      true,
    ],
    [
      {
        result: 'denied',
        reason: 'membership_frozen',
        frozenUntil: '2027-01-10',
      },
      true,
    ],
    [{ result: 'maybe', reason: null }, false],
    [{ result: 'ok', reason: 'unknown_reason' }, false],
    [{ result: 'ok', reason: null, daysLeft: -1 }, false],
  ])('the entry decision %o is accepted: %s', (decision, ok) => {
    expect(entryDecisionSchema.safeParse(decision).success).toBe(ok);
  });
});
