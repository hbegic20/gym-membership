import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type Database, type DatabaseConnection } from '../src/client';
import { newId } from '../src/schema/columns';
import {
  auditLog,
  checkins,
  credentials,
  devices,
  membershipHistory,
  offlineScans,
} from '../src/schema';
import { PG, rejectionOf } from './database-error';
import { createFactories, type Factories } from './factories';

let connection: DatabaseConnection;
let make: Factories;

beforeAll(() => {
  connection = createDatabase(inject('databaseUrl'));
  make = createFactories(connection.db);
});

afterAll(async () => {
  await connection.close();
});

const db = () => connection.db;

type CheckinOverrides = Parameters<Factories['checkin']>[2];

async function gymWithDesk() {
  const gym = await make.gym();
  const orgId = gym.organization.id;
  const device = await make.device(orgId, gym.staff.id);
  const card = await make.card(orgId, gym.member.id);
  const scan = (overrides: CheckinOverrides = {}) =>
    make.checkin(orgId, gym.member.id, {
      method: 'card',
      credentialId: card.id,
      deviceId: device.id,
      ...overrides,
    });
  return { ...gym, orgId, device, card, scan };
}

describe('org isolation', () => {
  it('rejects a check-in for a member of another gym', async () => {
    const gymA = await gymWithDesk();
    const gymB = await make.gym();

    const error = await rejectionOf(
      make.checkin(gymA.orgId, gymB.member.id, { method: 'manual', staffId: gymA.staff.id }),
    );

    expect(error).toMatchObject({
      code: PG.foreignKeyViolation,
      constraint: 'checkins_member_same_org_fk',
    });
  });

  it('rejects a check-in recorded by a device of another gym', async () => {
    const gymA = await gymWithDesk();
    const gymB = await gymWithDesk();

    const error = await rejectionOf(gymA.scan({ deviceId: gymB.device.id }));

    expect(error).toMatchObject({ constraint: 'checkins_device_same_org_fk' });
  });

  it('rejects a check-in let in by staff of another gym', async () => {
    const gymA = await gymWithDesk();
    const gymB = await make.gym();

    const error = await rejectionOf(gymA.scan({ staffId: gymB.staff.id }));

    expect(error).toMatchObject({ constraint: 'checkins_staff_same_org_fk' });
  });

  it('rejects a credential for a member of another gym', async () => {
    const gymA = await make.gym();
    const gymB = await make.gym();

    const error = await rejectionOf(make.card(gymA.organization.id, gymB.member.id));

    expect(error).toMatchObject({ constraint: 'credentials_member_same_org_fk' });
  });

  it('rejects a device created by staff of another gym', async () => {
    const gymA = await make.gym();
    const gymB = await make.gym();

    const error = await rejectionOf(make.device(gymA.organization.id, gymB.staff.id));

    expect(error).toMatchObject({ constraint: 'devices_created_by_same_org_fk' });
  });

  it('rejects an audit entry made by a device of another gym', async () => {
    const gymA = await gymWithDesk();
    const gymB = await gymWithDesk();

    const error = await rejectionOf(
      db().insert(auditLog).values({
        orgId: gymA.orgId,
        actorDeviceId: gymB.device.id,
        action: 'checkin.created',
        entity: 'checkin',
        entityId: newId(),
      }),
    );

    expect(error).toMatchObject({ constraint: 'audit_log_actor_device_same_org_fk' });
  });

  it('rejects a membership change made by a device of another gym', async () => {
    const gymA = await gymWithDesk();
    const gymB = await gymWithDesk();

    const error = await rejectionOf(
      db().insert(membershipHistory).values({
        orgId: gymA.orgId,
        membershipId: gymA.membership.id,
        changedByDeviceId: gymB.device.id,
        change: 'visit_used',
        snapshot: {},
      }),
    );

    expect(error).toMatchObject({
      constraint: 'membership_history_changed_by_device_same_org_fk',
    });
  });
});

describe('a check-in belongs to one member', () => {
  it("rejects a check-in with another member's card", async () => {
    const gym = await gymWithDesk();
    const otherMember = await make.member(gym.orgId);

    const error = await rejectionOf(
      make.checkin(gym.orgId, otherMember.id, {
        method: 'card',
        credentialId: gym.card.id,
        deviceId: gym.device.id,
      }),
    );

    expect(error).toMatchObject({ constraint: 'checkins_credential_same_member_fk' });
  });

  it("rejects a check-in that uses another member's membership", async () => {
    const gym = await gymWithDesk();
    const otherMember = await make.member(gym.orgId);
    const otherMembership = await make.membership(gym.orgId, otherMember.id, gym.plan.id);

    const error = await rejectionOf(gym.scan({ membershipId: otherMembership.id }));

    expect(error).toMatchObject({ constraint: 'checkins_membership_same_member_fk' });
  });

  it('records a scan that uses a visit of the member', async () => {
    const gym = await gymWithDesk();

    const checkin = await gym.scan({ membershipId: gym.membership.id, visitsLeftAfter: 4 });

    expect(checkin).toMatchObject({ result: 'ok', visitsLeftAfter: 4, offline: false });
  });
});

describe('credential codes', () => {
  it('rejects the same card code twice in one gym', async () => {
    const gym = await make.gym();
    const otherMember = await make.member(gym.organization.id);
    await make.card(gym.organization.id, gym.member.id, { code: 'TAG-0001' });

    const error = await rejectionOf(
      make.card(gym.organization.id, otherMember.id, { code: 'TAG-0001' }),
    );

    expect(error).toMatchObject({
      code: PG.uniqueViolation,
      constraint: 'credentials_org_id_code_unique',
    });
  });

  it('never reuses a code, also after the card is blocked', async () => {
    const gym = await make.gym();
    const otherMember = await make.member(gym.organization.id);
    await make.card(gym.organization.id, gym.member.id, {
      code: 'TAG-0002',
      blockedAt: new Date(),
      blockedBy: gym.staff.id,
    });

    const error = await rejectionOf(
      make.card(gym.organization.id, otherMember.id, { code: 'TAG-0002' }),
    );

    expect(error).toMatchObject({ constraint: 'credentials_org_id_code_unique' });
  });

  it('rejects a key tag with the code of a card', async () => {
    const gym = await make.gym();
    await make.card(gym.organization.id, gym.member.id, { code: 'TAG-0003' });

    const error = await rejectionOf(
      make.card(gym.organization.id, gym.member.id, { type: 'tag', code: 'TAG-0003' }),
    );

    expect(error).toMatchObject({ constraint: 'credentials_org_id_code_unique' });
  });

  it('allows the same code in two gyms', async () => {
    const gymA = await make.gym();
    const gymB = await make.gym();
    await make.card(gymA.organization.id, gymA.member.id, { code: 'TAG-0004' });

    const card = await make.card(gymB.organization.id, gymB.member.id, { code: 'TAG-0004' });

    expect(card.code).toBe('TAG-0004');
  });

  it('rejects the same QR handle twice in one gym', async () => {
    const gym = await make.gym();
    const otherMember = await make.member(gym.organization.id);
    await make.qrCredential(gym.organization.id, gym.member.id, { qrHandle: '00000000001' });

    const error = await rejectionOf(
      make.qrCredential(gym.organization.id, otherMember.id, { qrHandle: '00000000001' }),
    );

    expect(error).toMatchObject({ constraint: 'credentials_org_id_qr_handle_unique' });
  });

  it.each(['tag-0001', 'TAG 0001', 'ABC', 'A'.repeat(33), 'TAG_0001'])(
    'rejects the code "%s"',
    async (code) => {
      const gym = await make.gym();

      const error = await rejectionOf(make.card(gym.organization.id, gym.member.id, { code }));

      expect(error).toMatchObject({
        code: PG.checkViolation,
        constraint: 'credentials_code_format',
      });
    },
  );

  it.each(['1234567890', '123456789012', 'Q1234567890'])(
    'rejects the QR handle "%s"',
    async (qrHandle) => {
      const gym = await make.gym();

      const error = await rejectionOf(
        make.qrCredential(gym.organization.id, gym.member.id, { qrHandle }),
      );

      expect(error).toMatchObject({ constraint: 'credentials_qr_handle_format' });
    },
  );

  it.each(['JBSWY3DPEHPK3PXP', 'v1.JBSWY3DPEHPK3PXP', 'v1.iv.ct', 'v1.iv.ct.tag.extra'])(
    'rejects the QR secret "%s", which is not in the encrypted format',
    async (qrSecret) => {
      const gym = await make.gym();

      const error = await rejectionOf(
        make.qrCredential(gym.organization.id, gym.member.id, { qrSecret }),
      );

      expect(error).toMatchObject({ constraint: 'credentials_qr_secret_format' });
    },
  );

  it('rejects a blocked card without the staff member who blocked it', async () => {
    const gym = await make.gym();

    const error = await rejectionOf(
      make.card(gym.organization.id, gym.member.id, { blockedAt: new Date() }),
    );

    expect(error).toMatchObject({ constraint: 'credentials_blocked_together' });
  });

  it.each([
    ['a QR with a printed code', { type: 'qr' as const, code: 'TAG-0005' }],
    ['a QR without a secret', { type: 'qr' as const, qrHandle: '00000000002', qrSecret: null }],
    ['a card without a code', { type: 'card' as const, code: null }],
    ['a card with a QR handle', { type: 'card' as const, qrHandle: '00000000003' }],
  ])('rejects %s', async (_case, overrides) => {
    const gym = await make.gym();

    const error = await rejectionOf(make.card(gym.organization.id, gym.member.id, overrides));

    expect(error).toMatchObject({ constraint: 'credentials_shape' });
  });
});

describe('one active credential per type', () => {
  it('rejects a second active card for the same member', async () => {
    const gym = await make.gym();
    await make.card(gym.organization.id, gym.member.id);

    const error = await rejectionOf(make.card(gym.organization.id, gym.member.id));

    expect(error).toMatchObject({ constraint: 'credentials_one_active_per_type' });
  });

  it('accepts a new card once the old one is blocked', async () => {
    const gym = await make.gym();
    await make.card(gym.organization.id, gym.member.id, {
      blockedAt: new Date(),
      blockedBy: gym.staff.id,
    });

    const card = await make.card(gym.organization.id, gym.member.id);

    expect(card.blockedAt).toBeNull();
  });

  it('accepts an active QR, card and key tag for the same member', async () => {
    const gym = await make.gym();

    await make.qrCredential(gym.organization.id, gym.member.id);
    await make.card(gym.organization.id, gym.member.id);
    await make.card(gym.organization.id, gym.member.id, { type: 'tag' });

    const rows = await db()
      .select()
      .from(credentials)
      .where(eq(credentials.memberId, gym.member.id));
    expect(rows).toHaveLength(3);
  });

  it('rejects a block reason on a card that is not blocked', async () => {
    const gym = await make.gym();

    const error = await rejectionOf(
      make.card(gym.organization.id, gym.member.id, { blockReason: 'Lost card' }),
    );

    expect(error).toMatchObject({ constraint: 'credentials_block_reason_shape' });
  });
});

describe('credentials cannot be changed after issue', () => {
  const blocked = (credentialId: string, staffId: string) =>
    db()
      .update(credentials)
      .set({ blockedAt: new Date(), blockedBy: staffId, blockReason: 'Lost card' })
      .where(eq(credentials.id, credentialId))
      .returning();

  it('blocks a card', async () => {
    const gym = await make.gym();
    const card = await make.card(gym.organization.id, gym.member.id);

    const [row] = await blocked(card.id, gym.staff.id);

    expect(row).toMatchObject({ blockReason: 'Lost card', blockedBy: gym.staff.id });
  });

  it('rejects unblocking a card', async () => {
    const gym = await make.gym();
    const card = await make.card(gym.organization.id, gym.member.id);
    await blocked(card.id, gym.staff.id);

    const error = await rejectionOf(
      db()
        .update(credentials)
        .set({ blockedAt: null, blockedBy: null, blockReason: null })
        .where(eq(credentials.id, card.id)),
    );

    expect(error.code).toBe(PG.credentialLocked);
  });

  it('rejects moving the block time of a blocked card', async () => {
    const gym = await make.gym();
    const card = await make.card(gym.organization.id, gym.member.id);
    await blocked(card.id, gym.staff.id);

    const error = await rejectionOf(
      db()
        .update(credentials)
        .set({ blockedAt: new Date('2030-01-01T00:00:00Z') })
        .where(eq(credentials.id, card.id)),
    );

    expect(error.code).toBe(PG.credentialLocked);
  });

  it.each([
    ['the code', () => ({ code: 'TAG-9999' })],
    ['the type', () => ({ type: 'tag' as const })],
  ])('rejects changing %s', async (_field, change) => {
    const gym = await make.gym();
    const card = await make.card(gym.organization.id, gym.member.id);

    const error = await rejectionOf(
      db().update(credentials).set(change()).where(eq(credentials.id, card.id)),
    );

    expect(error.code).toBe(PG.credentialLocked);
  });

  it('rejects moving a card to another member', async () => {
    const gym = await make.gym();
    const otherMember = await make.member(gym.organization.id);
    const card = await make.card(gym.organization.id, gym.member.id);

    const error = await rejectionOf(
      db().update(credentials).set({ memberId: otherMember.id }).where(eq(credentials.id, card.id)),
    );

    expect(error.code).toBe(PG.credentialLocked);
  });

  it('rejects changing the QR handle', async () => {
    const gym = await make.gym();
    const qr = await make.qrCredential(gym.organization.id, gym.member.id);

    const error = await rejectionOf(
      db().update(credentials).set({ qrHandle: '99999999999' }).where(eq(credentials.id, qr.id)),
    );

    expect(error.code).toBe(PG.credentialLocked);
  });

  it('re-encrypts a QR secret with a new key version', async () => {
    const gym = await make.gym();
    const qr = await make.qrCredential(gym.organization.id, gym.member.id);

    const [row] = await db()
      .update(credentials)
      .set({ qrSecret: 'v2.iv2.ciphertext2.tag2' })
      .where(eq(credentials.id, qr.id))
      .returning();

    expect(row?.qrSecret).toBe('v2.iv2.ciphertext2.tag2');
  });

  it('rejects a new QR secret under the same key version', async () => {
    const gym = await make.gym();
    const qr = await make.qrCredential(gym.organization.id, gym.member.id);

    const error = await rejectionOf(
      db()
        .update(credentials)
        .set({ qrSecret: 'v1.other.ciphertext.tag' })
        .where(eq(credentials.id, qr.id)),
    );

    expect(error.code).toBe(PG.credentialLocked);
  });

  it.each([
    ['its id', () => ({ id: newId() })],
    ['who issued it', (staffId: string) => ({ issuedBy: staffId })],
    ['when it was issued', () => ({ createdAt: new Date('2020-01-01T00:00:00Z') })],
  ])('rejects changing %s', async (_field, change) => {
    const gym = await make.gym();
    const card = await make.card(gym.organization.id, gym.member.id);

    const error = await rejectionOf(
      db().update(credentials).set(change(gym.staff.id)).where(eq(credentials.id, card.id)),
    );

    expect(error.code).toBe(PG.credentialLocked);
  });
});

describe('check-ins', () => {
  it('rejects the same idempotency key twice in one gym', async () => {
    const gym = await gymWithDesk();
    await gym.scan({ idempotencyKey: 'scan-key-0001' });

    const error = await rejectionOf(gym.scan({ idempotencyKey: 'scan-key-0001' }));

    expect(error).toMatchObject({
      code: PG.uniqueViolation,
      constraint: 'checkins_org_id_idempotency_key_unique',
    });
  });

  it('allows the same idempotency key in two gyms', async () => {
    const gymA = await gymWithDesk();
    const gymB = await gymWithDesk();
    await gymA.scan({ idempotencyKey: 'scan-key-0002' });

    const checkin = await gymB.scan({ idempotencyKey: 'scan-key-0002' });

    expect(checkin.idempotencyKey).toBe('scan-key-0002');
  });

  it.each([
    ['a card scan without the card', { credentialId: null }],
    ['a manual entry with a card', { method: 'manual' as const }],
    ['a manual entry without staff', { method: 'manual' as const, credentialId: null }],
    [
      'a screen entry without a device',
      { method: 'screen' as const, credentialId: null, deviceId: null },
    ],
    [
      'a denied entry that used a visit',
      { result: 'denied' as const, reason: 'membership_expired' as const, visitsLeftAfter: 3 },
    ],
    ['a card scan without a device or staff member', { deviceId: null, staffId: null }],
    ['a denied entry with an admitting reason', { result: 'denied' as const }],
    ['an admitted entry with a denying reason', { reason: 'code_blocked' as const }],
    ['a warning with the reason of a clean entry', { result: 'warn' as const }],
    ['a scan time far in the future', { at: new Date(Date.now() + 60 * 60 * 1000) }],
    ['a negative visit count', { visitsLeftAfter: -1 }],
    ['an idempotency key that is too short', { idempotencyKey: 'short' }],
    ['a staff override reason without an override', { reason: 'staff_override' as const }],
  ])('rejects %s', async (_case, overrides) => {
    const gym = await gymWithDesk();

    const error = await rejectionOf(gym.scan(overrides));

    expect(error.code).toBe(PG.checkViolation);
  });

  it('rejects a check-in without a reason', async () => {
    const gym = await gymWithDesk();

    const error = await rejectionOf(
      db().execute(
        sql`insert into checkins (id, org_id, member_id, credential_id, device_id, method, result, idempotency_key)
          values (${newId()}, ${gym.orgId}, ${gym.member.id}, ${gym.card.id}, ${gym.device.id}, 'card', 'ok', ${`key-${newId()}`})`,
      ),
    );

    expect(error.code).toBe(PG.notNullViolation);
  });

  it.each([
    ['in grace days', 'warn', 'in_grace_period'],
    ['with few visits left', 'warn', 'few_visits_left'],
    ['for a frozen membership', 'denied', 'membership_frozen'],
  ] as const)('records an entry %s', async (_case, result, reason) => {
    const gym = await gymWithDesk();

    const checkin = await gym.scan({ result, reason });

    expect(checkin).toMatchObject({ result, reason });
  });

  it('records an offline scan with the time it was scanned', async () => {
    const gym = await gymWithDesk();
    const scannedAt = new Date(Date.now() - 60 * 60 * 1000);

    const checkin = await gym.scan({ offline: true, at: scannedAt });

    expect(checkin.at.getTime()).toBe(scannedAt.getTime());
    expect(checkin.createdAt.getTime()).toBeGreaterThan(scannedAt.getTime());
  });
});

describe('staff override', () => {
  async function deniedEntry() {
    const gym = await gymWithDesk();
    const denied = await gym.scan({ result: 'denied', reason: 'membership_expired' });
    const override = (overrides: CheckinOverrides = {}) =>
      gym.scan({
        result: 'ok',
        reason: 'staff_override',
        staffId: gym.staff.id,
        overrideOf: denied.id,
        overrideReason: 'Pays tomorrow',
        ...overrides,
      });
    return { gym, denied, override };
  }

  it('records an override of a denied entry', async () => {
    const { denied, override } = await deniedEntry();

    const checkin = await override();

    expect(checkin).toMatchObject({ overrideOf: denied.id, reason: 'staff_override' });
  });

  it('rejects a second override of the same entry', async () => {
    const { override } = await deniedEntry();
    await override();

    const error = await rejectionOf(override());

    expect(error).toMatchObject({ constraint: 'checkins_one_override_per_checkin' });
  });

  it('rejects two overrides of the same entry sent at the same time', async () => {
    const { override } = await deniedEntry();

    const results = await Promise.allSettled([override(), override()]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  it('rejects an override of an entry that was let in', async () => {
    const gym = await gymWithDesk();
    const admitted = await gym.scan();

    const error = await rejectionOf(
      gym.scan({
        reason: 'staff_override',
        staffId: gym.staff.id,
        overrideOf: admitted.id,
        overrideReason: 'Pays tomorrow',
      }),
    );

    expect(error.code).toBe(PG.invalidOverride);
  });

  it("rejects an override of another member's entry", async () => {
    const { gym, denied } = await deniedEntry();
    const otherMember = await make.member(gym.orgId);

    const error = await rejectionOf(
      make.checkin(gym.orgId, otherMember.id, {
        method: 'manual',
        reason: 'staff_override',
        staffId: gym.staff.id,
        overrideOf: denied.id,
        overrideReason: 'Pays tomorrow',
      }),
    );

    expect(error.code).toBe(PG.invalidOverride);
  });

  it("rejects an override of another gym's entry", async () => {
    const { denied } = await deniedEntry();
    const otherGym = await gymWithDesk();

    const error = await rejectionOf(
      otherGym.scan({
        reason: 'staff_override',
        staffId: otherGym.staff.id,
        overrideOf: denied.id,
        overrideReason: 'Pays tomorrow',
      }),
    );

    expect(error.code).toBe(PG.invalidOverride);
  });

  it.each([
    ['a reason under 3 characters', { overrideReason: ' ok ' }],
    ['no reason', { overrideReason: null }],
    ['no staff member', { staffId: null }],
    ['a denied result', { result: 'denied' as const }],
    ['another reason code', { reason: 'active' as const }],
  ])('rejects an override with %s', async (_case, overrides) => {
    const { override } = await deniedEntry();

    const error = await rejectionOf(override(overrides));

    expect(error).toMatchObject({
      code: PG.checkViolation,
      constraint: 'checkins_override_shape',
    });
  });
});

describe('append-only check-ins', () => {
  it('rejects changing a check-in', async () => {
    const gym = await gymWithDesk();
    const checkin = await gym.scan();

    const error = await rejectionOf(
      db().update(checkins).set({ result: 'denied' }).where(eq(checkins.id, checkin.id)),
    );

    expect(error.code).toBe(PG.appendOnly);
  });

  it('rejects deleting a check-in', async () => {
    const gym = await gymWithDesk();
    const checkin = await gym.scan();

    const error = await rejectionOf(db().delete(checkins).where(eq(checkins.id, checkin.id)));

    expect(error.code).toBe(PG.appendOnly);
  });

  it('rejects truncating check-ins', async () => {
    const error = await rejectionOf(db().execute(sql`truncate checkins cascade`));

    expect(error.code).toBe(PG.appendOnly);
  });
});

describe('offline scans', () => {
  const HASH = 'a'.repeat(64);

  async function offlineScan(
    gym: Awaited<ReturnType<typeof gymWithDesk>>,
    overrides: Partial<typeof offlineScans.$inferInsert> = {},
  ) {
    const checkin = await gym.scan({ offline: true });
    const [row] = await db()
      .insert(offlineScans)
      .values({
        orgId: gym.orgId,
        deviceId: gym.device.id,
        idempotencyKey: newId(),
        scannedAt: new Date(),
        scannedCodeHash: HASH,
        memberId: gym.member.id,
        checkinId: checkin.id,
        shown: 'ok',
        outcome: 'ok',
        reason: 'active',
        mismatch: false,
        ...overrides,
      })
      .returning();
    if (!row) {
      throw new Error('The offline scan was not stored.');
    }
    return row;
  }

  it('rejects changing, deleting or truncating an offline scan', async () => {
    const gym = await gymWithDesk();
    const scan = await offlineScan(gym);

    for (const statement of [
      sql`update offline_scans set shown = 'denied' where id = ${scan.id}`,
      sql`delete from offline_scans where id = ${scan.id}`,
      sql`truncate offline_scans`,
    ]) {
      expect((await rejectionOf(db().execute(statement))).code).toBe(PG.appendOnly);
    }
  });

  it.each<[string, Partial<typeof offlineScans.$inferInsert>, string]>([
    ['a mismatch flag that disagrees', { mismatch: true }, 'offline_scans_mismatch_matches'],
    [
      'an unknown outcome with a member',
      { outcome: 'unknown', reason: null, checkinId: null, mismatch: true },
      'offline_scans_member_matches_outcome',
    ],
    [
      'a repeat with a check-in',
      { outcome: 'repeat', reason: null, mismatch: true },
      'offline_scans_checkin_matches_outcome',
    ],
    [
      'a code instead of a hash',
      { scannedCodeHash: 'CARD-0001' },
      'offline_scans_code_hash_format',
    ],
  ])('rejects %s', async (_case, overrides, constraint) => {
    const gym = await gymWithDesk();

    const error = await rejectionOf(offlineScan(gym, overrides));

    expect(error).toMatchObject({ code: PG.checkViolation, constraint });
  });

  it('rejects a device of another gym', async () => {
    const gymA = await gymWithDesk();
    const gymB = await gymWithDesk();

    const error = await rejectionOf(offlineScan(gymA, { deviceId: gymB.device.id }));

    expect(error).toMatchObject({
      code: PG.foreignKeyViolation,
      constraint: 'offline_scans_device_same_org_fk',
    });
  });
});

describe('devices', () => {
  it('rejects the same token hash in two gyms', async () => {
    const gymA = await gymWithDesk();
    const gymB = await make.gym();

    const error = await rejectionOf(
      make.device(gymB.organization.id, gymB.staff.id, { tokenHash: gymA.device.tokenHash }),
    );

    expect(error).toMatchObject({ constraint: 'devices_token_hash_unique' });
  });

  it.each(['plain-token', 'A'.repeat(64), 'a'.repeat(63)])(
    'rejects the token hash "%s"',
    async (tokenHash) => {
      const gym = await make.gym();

      const error = await rejectionOf(
        make.device(gym.organization.id, gym.staff.id, { tokenHash }),
      );

      expect(error).toMatchObject({ constraint: 'devices_token_hash_is_sha256_hex' });
    },
  );

  it.each(['', '   ', 'D'.repeat(61)])('rejects the device name "%s"', async (name) => {
    const gym = await make.gym();

    const error = await rejectionOf(make.device(gym.organization.id, gym.staff.id, { name }));

    expect(error).toMatchObject({ constraint: 'devices_name_length' });
  });

  const revoke = (deviceId: string, staffId: string) =>
    db()
      .update(devices)
      .set({ revokedAt: new Date(), revokedBy: staffId })
      .where(eq(devices.id, deviceId));

  it('renames, marks as seen and revokes a device', async () => {
    const gym = await gymWithDesk();

    await db()
      .update(devices)
      .set({ name: 'Back desk', lastSeenAt: new Date() })
      .where(eq(devices.id, gym.device.id));
    await revoke(gym.device.id, gym.staff.id);

    const [row] = await db().select().from(devices).where(eq(devices.id, gym.device.id));
    expect(row).toMatchObject({ name: 'Back desk', revokedBy: gym.staff.id });
  });

  it('rejects bringing a revoked device back', async () => {
    const gym = await gymWithDesk();
    await revoke(gym.device.id, gym.staff.id);

    const error = await rejectionOf(
      db()
        .update(devices)
        .set({ revokedAt: null, revokedBy: null })
        .where(eq(devices.id, gym.device.id)),
    );

    expect(error.code).toBe(PG.deviceLocked);
  });

  it('rejects giving a device a new token', async () => {
    const gym = await gymWithDesk();

    const error = await rejectionOf(
      db()
        .update(devices)
        .set({ tokenHash: 'f'.repeat(64) })
        .where(eq(devices.id, gym.device.id)),
    );

    expect(error.code).toBe(PG.deviceLocked);
  });

  it('rejects moving a device to another gym', async () => {
    const gymA = await gymWithDesk();
    const gymB = await make.gym();

    const error = await rejectionOf(
      db()
        .update(devices)
        .set({ orgId: gymB.organization.id, createdBy: gymB.staff.id })
        .where(eq(devices.id, gymA.device.id)),
    );

    expect(error.code).toBe(PG.deviceLocked);
  });

  it('rejects a revoked device without the staff member who revoked it', async () => {
    const gym = await make.gym();

    const error = await rejectionOf(
      make.device(gym.organization.id, gym.staff.id, { revokedAt: new Date() }),
    );

    expect(error).toMatchObject({ constraint: 'devices_revoked_together' });
  });
});

describe('the gym_app role used by the API', () => {
  const asApp = (
    work: (tx: Parameters<Parameters<Database['transaction']>[0]>[0]) => Promise<unknown>,
  ) =>
    db().transaction(async (tx) => {
      await tx.execute(sql`set local role gym_app`);
      return work(tx);
    });

  it.each([
    [
      'update check-ins',
      (ids: Ids) => sql`update checkins set offline = true where id = ${ids.checkin}`,
    ],
    ['delete check-ins', (ids: Ids) => sql`delete from checkins where id = ${ids.checkin}`],
    ['truncate check-ins', () => sql`truncate checkins`],
    ['update offline scans', () => sql`update offline_scans set mismatch = mismatch`],
    ['delete offline scans', () => sql`delete from offline_scans`],
    ['truncate offline scans', () => sql`truncate offline_scans`],
    ['delete credentials', (ids: Ids) => sql`delete from credentials where id = ${ids.card}`],
    ['truncate credentials', () => sql`truncate credentials`],
    ['delete devices', (ids: Ids) => sql`delete from devices where id = ${ids.device}`],
    ['truncate devices', () => sql`truncate devices`],
    ['disable the triggers of check-ins', () => sql`alter table checkins disable trigger user`],
  ])('cannot %s', async (_action, statement) => {
    const gym = await gymWithDesk();
    const checkin = await gym.scan();
    const ids = { checkin: checkin.id, card: gym.card.id, device: gym.device.id };

    const error = await rejectionOf(asApp((tx) => tx.execute(statement(ids))));

    expect(error.code).toBe(PG.insufficientPrivilege);
  });

  it('can record a check-in and an override, block a card and revoke a device', async () => {
    const gym = await gymWithDesk();
    const deniedId = newId();

    await asApp(async (tx) => {
      await tx.insert(checkins).values({
        id: deniedId,
        orgId: gym.orgId,
        memberId: gym.member.id,
        method: 'card',
        credentialId: gym.card.id,
        deviceId: gym.device.id,
        result: 'denied',
        reason: 'membership_expired',
        idempotencyKey: `key-${newId()}`,
      });
      await tx.insert(checkins).values({
        orgId: gym.orgId,
        memberId: gym.member.id,
        method: 'manual',
        staffId: gym.staff.id,
        result: 'ok',
        reason: 'staff_override',
        overrideOf: deniedId,
        overrideReason: 'Pays tomorrow',
        idempotencyKey: `key-${newId()}`,
      });
      await tx
        .update(credentials)
        .set({ blockedAt: sql`now()`, blockedBy: gym.staff.id, blockReason: 'Lost card' })
        .where(eq(credentials.id, gym.card.id));
      await tx
        .update(devices)
        .set({ revokedAt: sql`now()`, revokedBy: gym.staff.id })
        .where(eq(devices.id, gym.device.id));
    });

    const rows = await db().select().from(checkins).where(eq(checkins.memberId, gym.member.id));
    const [device] = await db().select().from(devices).where(eq(devices.id, gym.device.id));
    expect(rows).toHaveLength(2);
    expect(device?.revokedAt).not.toBeNull();
  });
});

interface Ids {
  checkin: string;
  card: string;
  device: string;
}
