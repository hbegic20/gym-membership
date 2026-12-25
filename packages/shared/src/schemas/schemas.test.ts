import { describe, expect, it } from 'vitest';
import {
  calendarDateSchema,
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
