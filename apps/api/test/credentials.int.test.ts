import { auditLog, createDatabase, credentials, members, type DatabaseConnection } from '@gym/db';
import {
  base32Decode,
  totpAt,
  totpStep,
  verifyTotp,
  type Credential,
  type CredentialList,
  type Member,
  type MemberQrSecret,
} from '@gym/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { and, asc, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { signInAs } from './auth-helpers';
import { FakeEmailSender } from './fake-email-sender';
import { APP_URL, startApp, testConfig } from './test-app';
import { createTestGym, type TestGym } from './test-gym';

const inbox = new FakeEmailSender();
let app: NestExpressApplication;
let owner: DatabaseConnection;
let gym: TestGym;
let otherGym: TestGym;
let ownerCookie: string;
let receptionCookie: string;
let receptionId: string;
let trainerCookie: string;
let otherOwnerCookie: string;
let sequence = 0;

const server = () => app.getHttpServer();
const MISSING_ID = '019b1a2c-3d4e-7f00-8a00-0000000000ff';

const as = (cookie: string) => ({
  get: (path: string) => request(server()).get(`/api/v1${path}`).set('Cookie', cookie),
  post: (path: string, body?: object) =>
    request(server())
      .post(`/api/v1${path}`)
      .set('Cookie', cookie)
      .set('Origin', APP_URL)
      .send(body),
});

function uniqueCode(base = 'CARD'): string {
  sequence += 1;
  return `${base}-${sequence.toString().padStart(4, '0')}`;
}

async function createMember(cookie = ownerCookie): Promise<Member> {
  const response = await as(cookie).post('/members', { name: 'Alex Morgan' }).expect(201);
  return response.body as Member;
}

async function memberWithLogin(inGym = gym): Promise<{ member: Member; cookie: string }> {
  const signedIn = await signInAs(server(), inbox, inGym, 'member');
  const member = await createMember(inGym === gym ? ownerCookie : otherOwnerCookie);
  await owner.db.update(members).set({ userId: signedIn.id }).where(eq(members.id, member.id));
  return { member, cookie: signedIn.cookie };
}

async function issueCard(memberId: string, code = uniqueCode()): Promise<Credential> {
  const response = await as(receptionCookie)
    .post(`/members/${memberId}/credentials`, { type: 'card', code })
    .expect(201);
  return response.body as Credential;
}

async function rowsOf(memberId: string) {
  return owner.db
    .select()
    .from(credentials)
    .where(eq(credentials.memberId, memberId))
    .orderBy(asc(credentials.createdAt), asc(credentials.id));
}

async function auditOf(credentialId: string) {
  return owner.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'credential'), eq(auditLog.entityId, credentialId)))
    .orderBy(asc(auditLog.at), asc(auditLog.id));
}

beforeAll(async () => {
  app = await startApp(testConfig(), inbox);
  owner = createDatabase(inject('ownerDatabaseUrl'), { maxConnections: 2 });
  gym = await createTestGym();
  otherGym = await createTestGym('Other Gym');
  ownerCookie = (await signInAs(server(), inbox, gym, 'owner')).cookie;
  const reception = await signInAs(server(), inbox, gym, 'reception');
  receptionCookie = reception.cookie;
  receptionId = reception.id;
  trainerCookie = (await signInAs(server(), inbox, gym, 'trainer')).cookie;
  otherOwnerCookie = (await signInAs(server(), inbox, otherGym, 'owner')).cookie;
});

afterAll(async () => {
  await app.close();
  await owner.close();
});

describe('cards and tags', () => {
  it('issues a card, uppercased, and audits it with the receptionist as actor', async () => {
    const member = await createMember();

    const response = await as(receptionCookie)
      .post(`/members/${member.id}/credentials`, { type: 'card', code: ' card-0001x ' })
      .expect(201);

    expect(response.body).toEqual({
      id: expect.any(String),
      memberId: member.id,
      type: 'card',
      code: 'CARD-0001X',
      blockedAt: null,
      blockReason: null,
      createdAt: expect.any(String),
    });
    const [entry, ...rest] = await auditOf(response.body.id);
    expect(rest).toHaveLength(0);
    expect(entry).toMatchObject({ actorId: receptionId, action: 'create', after: response.body });
  });

  it('keeps one card and one tag per member, but not two active cards', async () => {
    const member = await createMember();
    await issueCard(member.id);
    await as(receptionCookie)
      .post(`/members/${member.id}/credentials`, { type: 'tag', code: uniqueCode('TAG') })
      .expect(201);

    const response = await as(receptionCookie)
      .post(`/members/${member.id}/credentials`, { type: 'card', code: uniqueCode() })
      .expect(409);

    expect(response.body.code).toBe('CREDENTIAL_TYPE_ACTIVE');
  });

  it('issues a new card once the old one is blocked', async () => {
    const member = await createMember();
    const old = await issueCard(member.id);
    await as(receptionCookie)
      .post(`/credentials/${old.id}/block`, { reason: 'Lost card' })
      .expect(200);

    await issueCard(member.id);

    const { items } = (
      await as(receptionCookie).get(`/members/${member.id}/credentials`).expect(200)
    ).body as CredentialList;
    expect(items.map((item) => [item.type, item.blockedAt === null])).toEqual([
      ['card', true],
      ['card', false],
    ]);
  });

  it('never reuses a code: not for another member, not after it is blocked', async () => {
    const first = await createMember();
    const second = await createMember();
    const code = uniqueCode();
    const card = await issueCard(first.id, code);

    const taken = await as(receptionCookie)
      .post(`/members/${second.id}/credentials`, { type: 'tag', code })
      .expect(409);
    await as(receptionCookie)
      .post(`/credentials/${card.id}/block`, { reason: 'Lost card' })
      .expect(200);
    const stillTaken = await as(receptionCookie)
      .post(`/members/${first.id}/credentials`, { type: 'card', code })
      .expect(409);

    expect(taken.body).toMatchObject({ code: 'CREDENTIAL_CODE_TAKEN', details: { field: 'code' } });
    expect(stillTaken.body.code).toBe('CREDENTIAL_CODE_TAKEN');
  });

  it('lets two receptionists issue a card to one member at once, but only one wins', async () => {
    const member = await createMember();

    const responses = await Promise.all([
      as(receptionCookie).post(`/members/${member.id}/credentials`, {
        type: 'card',
        code: uniqueCode(),
      }),
      as(ownerCookie).post(`/members/${member.id}/credentials`, {
        type: 'card',
        code: uniqueCode(),
      }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await rowsOf(member.id)).toHaveLength(1);
  });

  it.each([
    { type: 'qr', code: 'QR-0001' },
    { type: 'card', code: 'Q12345678901' },
    { type: 'card', code: 'AB' },
    { type: 'card', code: 'CARD-1', memberId: MISSING_ID },
  ])('refuses the credential %o', async (body) => {
    const member = await createMember();

    const response = await as(receptionCookie)
      .post(`/members/${member.id}/credentials`, body)
      .expect(400);

    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it('answers MEMBER_NOT_FOUND for an unknown member', async () => {
    await as(receptionCookie).get(`/members/${MISSING_ID}/credentials`).expect(404);
    const response = await as(receptionCookie)
      .post(`/members/${MISSING_ID}/credentials`, { type: 'card', code: uniqueCode() })
      .expect(404);

    expect(response.body.code).toBe('MEMBER_NOT_FOUND');
  });
});

describe('blocking', () => {
  it('blocks once with the first reason; a second block changes nothing', async () => {
    const card = await issueCard((await createMember()).id);

    const first = await as(receptionCookie)
      .post(`/credentials/${card.id}/block`, { reason: ' Lost card ' })
      .expect(200);
    const second = await as(ownerCookie)
      .post(`/credentials/${card.id}/block`, { reason: 'Stolen' })
      .expect(200);

    expect(first.body).toMatchObject({ blockedAt: expect.any(String), blockReason: 'Lost card' });
    expect(second.body).toEqual(first.body);
    const entries = await auditOf(card.id);
    expect(entries.map((entry) => entry.action)).toEqual(['create', 'block']);
    expect(entries[1]).toMatchObject({ actorId: receptionId, before: card, after: first.body });
  });

  it('answers CREDENTIAL_NOT_FOUND for an unknown credential', async () => {
    const response = await as(receptionCookie)
      .post(`/credentials/${MISSING_ID}/block`, { reason: 'Lost card' })
      .expect(404);

    expect(response.body.code).toBe('CREDENTIAL_NOT_FOUND');
  });

  it('requires a reason', async () => {
    const card = await issueCard((await createMember()).id);

    await as(receptionCookie).post(`/credentials/${card.id}/block`, { reason: 'ab' }).expect(400);
    await as(receptionCookie).post(`/credentials/${card.id}/block`, {}).expect(400);
  });
});

describe('my QR secret', () => {
  it('creates my first QR on the first call and returns the same one after', async () => {
    const { member, cookie } = await memberWithLogin();

    const first = await as(cookie).get('/me/qr-secret').expect(200);
    const second = await as(cookie).get('/me/qr-secret').expect(200);

    const secret = first.body as MemberQrSecret;
    expect(secret).toEqual({
      handle: expect.stringMatching(/^\d{11}$/),
      secret: expect.stringMatching(/^[A-Z2-7]{32}$/),
      digits: 8,
      period: 30,
      serverTime: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
    });
    expect(second.body).toMatchObject({ handle: secret.handle, secret: secret.secret });
    expect(first.headers['cache-control']).toBe('no-store');
    const rows = await rowsOf(member.id);
    expect(rows).toHaveLength(1);
    expect(await auditOf(rows[0]?.id ?? '')).toHaveLength(1);
  });

  it('gives a code computed on the phone that the server accepts', async () => {
    const { cookie } = await memberWithLogin();
    const { secret, serverTime } = (await as(cookie).get('/me/qr-secret').expect(200))
      .body as MemberQrSecret;
    const at = Date.parse(serverTime);

    const code = await totpAt(base32Decode(secret), totpStep(at));

    expect((await verifyTotp(base32Decode(secret), code, at)).valid).toBe(true);
  });

  it('stores only ciphertext and never puts the secret in the audit log or staff answers', async () => {
    const { member, cookie } = await memberWithLogin();
    const { secret, handle } = (await as(cookie).get('/me/qr-secret').expect(200))
      .body as MemberQrSecret;

    const [row] = await rowsOf(member.id);
    const listed = await as(receptionCookie).get(`/members/${member.id}/credentials`).expect(200);
    const audit = await auditOf(row?.id ?? '');

    expect(row?.qrSecret).toMatch(/^v1\./);
    expect(row?.qrHandle).toBe(handle);
    expect(row?.issuedBy).toBe(audit[0]?.actorId);
    for (const text of [JSON.stringify(row), JSON.stringify(listed.body), JSON.stringify(audit)]) {
      expect(text).not.toContain(secret);
    }
    expect(JSON.stringify(listed.body)).not.toContain(handle);
    expect(JSON.stringify(audit)).not.toContain(handle);
  });

  it('creates one QR when two tabs open the app at the same time', async () => {
    const { member, cookie } = await memberWithLogin();

    const [first, second] = await Promise.all([
      as(cookie).get('/me/qr-secret').expect(200),
      as(cookie).get('/me/qr-secret').expect(200),
    ]);

    expect(first.body.handle).toBe(second.body.handle);
    expect(await rowsOf(member.id)).toHaveLength(1);
  });

  it('does not replace a QR that staff blocked, until staff reissue it', async () => {
    const { member, cookie } = await memberWithLogin();
    await as(cookie).get('/me/qr-secret').expect(200);
    const [qr] = await rowsOf(member.id);
    await as(receptionCookie)
      .post(`/credentials/${qr?.id}/block`, { reason: 'Shared phone' })
      .expect(200);

    const refused = await as(cookie).get('/me/qr-secret').expect(409);
    expect(refused.body.code).toBe('QR_NOT_ISSUED');
    expect(await rowsOf(member.id)).toHaveLength(1);

    await as(receptionCookie)
      .post(`/members/${member.id}/qr/reissue`, { reason: 'New phone' })
      .expect(201);
    await as(cookie).get('/me/qr-secret').expect(200);
    expect(await rowsOf(member.id)).toHaveLength(2);
  });

  it('keeps the first block when a block and a reissue race', async () => {
    const { member, cookie } = await memberWithLogin();
    await as(cookie).get('/me/qr-secret').expect(200);
    const [qr] = await rowsOf(member.id);

    await Promise.all([
      as(ownerCookie).post(`/credentials/${qr?.id}/block`, { reason: 'Shared phone' }),
      as(receptionCookie).post(`/members/${member.id}/qr/reissue`, { reason: 'Lost phone' }),
    ]);

    const blocks = (await auditOf(qr?.id ?? '')).filter((entry) => entry.action === 'block');
    expect(blocks).toHaveLength(1);
    const [stored] = await rowsOf(member.id);
    expect(stored?.blockReason).toBe((blocks[0]?.after as Credential).blockReason);
  });

  it('answers MEMBER_NOT_FOUND to a member login with no member record', async () => {
    const signedIn = await signInAs(server(), inbox, gym, 'member');

    const response = await as(signedIn.cookie).get('/me/qr-secret').expect(404);

    expect(response.body.code).toBe('MEMBER_NOT_FOUND');
  });
});

describe('reissuing a QR', () => {
  it('blocks the old QR with the reason and gives the member a new secret', async () => {
    const { member, cookie } = await memberWithLogin();
    const before = (await as(cookie).get('/me/qr-secret').expect(200)).body as MemberQrSecret;

    const reissued = await as(receptionCookie)
      .post(`/members/${member.id}/qr/reissue`, { reason: 'Lost phone' })
      .expect(201);
    const after = (await as(cookie).get('/me/qr-secret').expect(200)).body as MemberQrSecret;

    expect(reissued.body).toMatchObject({
      memberId: member.id,
      type: 'qr',
      code: null,
      blockedAt: null,
    });
    expect(after.handle).not.toBe(before.handle);
    expect(after.secret).not.toBe(before.secret);
    const rows = await rowsOf(member.id);
    expect(rows.map((row) => [row.qrHandle, row.blockReason])).toEqual([
      [before.handle, 'Lost phone'],
      [after.handle, null],
    ]);
    expect(rows[1]?.issuedBy).toBe(receptionId);
  });

  it('creates a QR for a member who has none yet', async () => {
    const member = await createMember();

    await as(receptionCookie)
      .post(`/members/${member.id}/qr/reissue`, { reason: 'First phone' })
      .expect(201);

    expect(await rowsOf(member.id)).toHaveLength(1);
  });
});

describe('roles', () => {
  it.each([
    ['a trainer', async () => trainerCookie],
    ['a member', async () => (await memberWithLogin()).cookie],
  ])('refuses %s on every staff route', async (_name, cookieOf) => {
    const member = await createMember();
    const card = await issueCard(member.id);
    const cookie = await cookieOf();

    for (const call of [
      as(cookie).get(`/members/${member.id}/credentials`),
      as(cookie).post(`/members/${member.id}/credentials`, {
        type: 'tag',
        code: uniqueCode('TAG'),
      }),
      as(cookie).post(`/credentials/${card.id}/block`, { reason: 'Lost card' }),
      as(cookie).post(`/members/${member.id}/qr/reissue`, { reason: 'Lost phone' }),
    ]) {
      expect((await call.expect(403)).body.code).toBe('FORBIDDEN');
    }
    expect(await rowsOf(member.id)).toHaveLength(1);
  });

  it('refuses staff on the member QR route', async () => {
    for (const cookie of [ownerCookie, receptionCookie]) {
      await as(cookie).get('/me/qr-secret').expect(403);
    }
  });

  it('refuses requests without a session', async () => {
    await request(server()).get('/api/v1/me/qr-secret').expect(401);
    await request(server()).get(`/api/v1/members/${MISSING_ID}/credentials`).expect(401);
  });
});

describe('org isolation', () => {
  it('never shows or changes another gym members and credentials', async () => {
    const member = await createMember();
    const card = await issueCard(member.id);

    const calls = [
      as(otherOwnerCookie).get(`/members/${member.id}/credentials`),
      as(otherOwnerCookie).post(`/members/${member.id}/credentials`, {
        type: 'tag',
        code: uniqueCode('TAG'),
      }),
      as(otherOwnerCookie).post(`/members/${member.id}/qr/reissue`, { reason: 'Lost phone' }),
    ];
    for (const call of calls) {
      expect((await call.expect(404)).body.code).toBe('MEMBER_NOT_FOUND');
    }
    const blocked = await as(otherOwnerCookie)
      .post(`/credentials/${card.id}/block`, { reason: 'Lost card' })
      .expect(404);

    expect(blocked.body.code).toBe('CREDENTIAL_NOT_FOUND');
    const rows = await rowsOf(member.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.blockedAt).toBeNull();
  });

  it('lets two gyms use the same card code', async () => {
    const code = uniqueCode();
    await issueCard((await createMember()).id, code);
    const theirs = await createMember(otherOwnerCookie);

    await as(otherOwnerCookie)
      .post(`/members/${theirs.id}/credentials`, { type: 'card', code })
      .expect(201);
  });

  it('gives a member only the QR of their own gym record', async () => {
    const here = await memberWithLogin();
    const there = await memberWithLogin(otherGym);

    const mine = (await as(here.cookie).get('/me/qr-secret').expect(200)).body as MemberQrSecret;
    const theirs = (await as(there.cookie).get('/me/qr-secret').expect(200)).body as MemberQrSecret;

    expect(mine.handle).not.toBe(theirs.handle);
    expect((await rowsOf(here.member.id))[0]?.orgId).toBe(gym.id);
    expect((await rowsOf(there.member.id))[0]?.orgId).toBe(otherGym.id);
  });
});
